import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { isUnresolvedSubject, subjectListFor } from '@/lib/subjectCatalog';
import { assignSubject } from '@/lib/subjectAssign';
import { countBySource, suggestAll, type SuggestInput } from '@/lib/subjectSuggest';

/**
 * Subject suggestions for teachers who have none.
 *   GET   ?school_id=…   suggestions only; nothing is changed
 *   POST  ?school_id=…   { items: [{ id, subject }] }  apply the ones HR accepted
 * Applying goes through assignSubject, so a teacher who already took the written
 * test (subject locked) or who has a subject by now is skipped, never overwritten.
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const school = db.getSchoolById(ctx.schoolId);
    const list = subjectListFor(school?.subjects);
    const calls = db.getScreeningCallsBySchool(ctx.schoolId);
    const inputs: SuggestInput[] = db.getCandidatesBySchool(ctx.schoolId).map((c) => ({
      id: c.id,
      name: c.name,
      applied_subject: c.applied_subject,
      vacancy_subject: c.job_id ? db.getJobById(c.job_id)?.subject : undefined,
      qualification: [c.qualification, c.education ? JSON.stringify(c.education) : ''].join(' '),
      prior_org: c.prior_org,
      resume_text: c.resume_text,
      call_texts: calls.filter((k) => k.candidate_id === c.id).flatMap((k) => [k.summary ?? '', ...(k.answers ?? []).map((a) => a.answer)]),
      lead_texts: (c.lead?.answers ?? []).map((a) => a.a),
    }));
    const { suggestions, without, total } = suggestAll(inputs, list);
    return NextResponse.json({ suggestions, without_suggestion: without, unresolved_total: total, by_source: countBySource(suggestions) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not work out the suggestions.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const body = await req.json().catch(() => ({}));
    const items: { id: string; subject: string }[] = (Array.isArray(body.items) ? body.items : [])
      .filter((i: unknown): i is { id: string; subject: string } => !!i && typeof (i as { id?: unknown }).id === 'string' && typeof (i as { subject?: unknown }).subject === 'string')
      .slice(0, 500);
    if (!items.length) return NextResponse.json({ error: 'Choose at least one suggestion to apply.' }, { status: 400 });
    let applied = 0;
    const skipped: { id: string; why: string }[] = [];
    for (const item of items) {
      const before = db.getCandidateById(ctx.schoolId, item.id);
      if (!before) { skipped.push({ id: item.id, why: 'Candidate not found.' }); continue; }
      if (!isUnresolvedSubject(before.applied_subject)) { skipped.push({ id: item.id, why: `${before.name} already has a subject.` }); continue; }
      const r = assignSubject(ctx.schoolId, item.id, { subject: item.subject });
      if (r.ok) applied++;
      else skipped.push({ id: item.id, why: r.error });
    }
    if (applied) auditAsStaff(ctx, ctx.schoolId, { action: 'CANDIDATE_SUBJECT_SET', resource: `${applied} candidates`, details: `Applied ${applied} suggested subjects.` });
    return NextResponse.json({ applied, skipped: skipped.length, first_problem: skipped[0]?.why ?? null });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not apply the suggestions.' }, { status: 500 });
  }
}
