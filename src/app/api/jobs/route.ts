import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { SLOKA_DEFAULT_SCHOOL } from '@/lib/defaultData';
import { PublicVacancy } from '@/lib/types';
import { cleanGrades, segmentFromGrades } from '@/lib/grades';
import { assertSchoolActive, authErrorResponse, auditAsStaff, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM, isAdmin } from '@/lib/permissions';
import { cleanMode } from '@/lib/interviewMode';
import { readVacancyPay, withMonthlySalary } from '@/lib/vacancy';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const schoolId = searchParams.get('school_id');

    // Without school_id this is the public job board — no auth required.
    if (!schoolId) {
      return NextResponse.json({ jobs: db.getPublicJobs().map(withMonthlySalary) });
    }

    // With school_id this is a school's own vacancy list, which can include
    // drafts and closed postings — staff of that school only.
    const ctx = await requireSchoolAccess(schoolId);
    return NextResponse.json({ jobs: db.getJobsBySchool(ctx.schoolId).map(withMonthlySalary) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Failed to list vacancies' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);
    const school = db.getSchoolById(ctx.schoolId);

    // Exact grades, when given, decide the segment text so the two always agree.
    const grades = cleanGrades(body.grades);
    const segment = grades.length ? segmentFromGrades(grades) : body.segment;

    if (!body.title || !body.subject || !segment) {
      return NextResponse.json({ error: 'title, subject and grades are required' }, { status: 400 });
    }

    const pay = readVacancyPay(body);
    if (!pay.ok) return NextResponse.json({ error: pay.error }, { status: 400 });
    const postedAt = new Date().toISOString();

    const job: PublicVacancy = {
      // Reusing an id replaces that vacancy, which only the admin may do.
      id: (isAdmin(ctx.role) && body.id) || `job_${Date.now()}`,
      school_id: ctx.schoolId,
      school_name: body.school_name || school?.name || SLOKA_DEFAULT_SCHOOL.name,
      school_type: body.school_type || school?.curriculum_guidelines?.board,
      title: body.title,
      subject: body.subject,
      segment,
      ...(grades.length ? { grades } : {}),
      board: body.board,
      location: body.location || 'Hyderabad, Telangana',
      branch: body.branch,
      experience_required: body.experience_required || body.experience,
      salary_range: pay.patch.salary_range || body.salary_range,
      ...(pay.patch.salary_min_monthly ? { salary_min_monthly: pay.patch.salary_min_monthly } : {}),
      ...(pay.patch.salary_max_monthly ? { salary_max_monthly: pay.patch.salary_max_monthly } : {}),
      posted_date: postedAt,
      openings: pay.patch.openings ?? 1,
      description: body.description || body.summary || '',
      responsibilities: body.responsibilities,
      requirements: body.requirements,
      perks: body.perks,
      is_verified: true,
      is_urgent: Boolean(pay.patch.is_urgent),
      status: 'active',
      ...(cleanMode(body.interview_mode) ? { interview_mode: cleanMode(body.interview_mode) } : {}),
      created_at: postedAt
    };

    const saved = db.createJob(job);
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'JOB_POSTED',
      resource: `Vacancy: ${job.title}`,
      details: `Posted ${job.subject} / ${job.segment} at ${job.branch || 'unspecified branch'}.`
    });
    return NextResponse.json({ success: true, job: saved });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to save vacancy' }, { status: 500 });
  }
}
