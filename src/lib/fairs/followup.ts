/**
 * After the fair: one click to move the teachers a school liked into that
 * school's own Candidates (source "hiring_fair") and send them the test link.
 * Only teachers who applied to the school's booth can be moved, and only while
 * the school can still see their contacts. Moving the same application twice
 * does nothing. Server only.
 */
import { sendApplicationLinks } from '../assessmentInvite';
import { db } from '../db';
import { cleanGrades, segmentFromGrades } from '../grades';
import { makeInviteCode } from '../inviteCode';
import { schoolSubject } from '../subjectAssign';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import type { Candidate } from '../types';
import { contactsVisible } from './rules';
import type { Decision, Fair, FairStore } from './types';

const MOVABLE: Decision[] = ['shortlisted', 'maybe'];

export interface FollowUpResult {
  moved: number;
  already: number;
  skipped: { name: string; why: string }[];
  /** Test links that went out: one per candidate, by WhatsApp or email. */
  sent: number;
}

const newCandidateId = () => `cand_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

/** `decisions` picks who: shortlisted, maybe, or both. `applicationIds` limits it to those applications. */
export async function moveToCandidates(
  store: FairStore, teachers: TeacherStore, fair: Fair, schoolId: string,
  options: { decisions?: unknown; applicationIds?: unknown; sendTest?: unknown }, now: Date = new Date(),
): Promise<FollowUpResult> {
  if (!contactsVisible(fair, now)) throw new ApiError(400, 'The time to follow up on this fair is over. The teachers\' contact details are no longer shared.');
  const booth = await store.get('booth', `booth_${fair.slug}_${schoolId}`);
  if (!booth || booth.payment !== 'paid') throw new ApiError(400, 'Your school has no paid booth at this fair.');
  const school = db.getSchoolById(schoolId);
  if (!school) throw new ApiError(404, 'School not found.');

  const wanted = (Array.isArray(options.decisions) ? options.decisions : MOVABLE).filter((d): d is Decision => MOVABLE.includes(d as Decision));
  const only = Array.isArray(options.applicationIds) ? new Set(options.applicationIds.map(String)) : null;
  const applications = (await store.list('application', { fair_id: fair.id, school_id: schoolId }))
    .filter((a) => wanted.includes(a.decision) && (!only || only.has(a.id)))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const out: FollowUpResult = { moved: 0, already: 0, skipped: [], sent: 0 };
  // One teacher with two shortlisted vacancies is one candidate.
  const madeFor = new Map<string, string>();

  for (const app of applications) {
    if (app.candidate_id) { out.already++; continue; }
    const teacher = await teachers.getTeacherById(app.teacher_id);
    if (!teacher) { out.skipped.push({ name: 'Deleted account', why: 'The teacher deleted their account.' }); continue; }
    if (madeFor.has(teacher.id)) {
      await store.update('application', app.id, { candidate_id: madeFor.get(teacher.id)! });
      out.already++;
      continue;
    }
    const profile = await teachers.getProfile(teacher.id);
    const reg = await store.get('registration', `reg_${fair.slug}_${teacher.id}`);

    // Someone the school already has (same email or phone) is linked, not added a second time.
    const existing = [teacher.email, teacher.phone].filter((x): x is string => !!x)
      .map((id) => db.findCandidateByIdentifier(id, schoolId)).find(Boolean);
    if (existing) {
      madeFor.set(teacher.id, existing.id);
      await store.update('application', app.id, { candidate_id: existing.id });
      out.already++;
      continue;
    }

    const subject = schoolSubject(schoolId, profile?.subjects[0] ?? app.vacancy_title);
    const vacancy = booth.vacancies.find((v) => v.id === app.vacancy_id);
    const grades = cleanGrades(profile?.grades ?? []);
    const stamp = now.toISOString();
    const candidate: Candidate = {
      id: newCandidateId(),
      school_id: schoolId,
      name: teacher.name,
      email: teacher.email || '',
      phone: teacher.phone || '',
      dob: '',
      qualification: profile?.qualification || '',
      experience_band: profile?.experience_band || '',
      prior_org: profile?.current_employer || '',
      current_salary: '',
      expected_salary: '',
      ...(profile?.expected_salary_monthly ? { expected_salary_monthly: profile.expected_salary_monthly } : {}),
      current_location: profile?.location || '',
      relocation_branches: [],
      languages: profile?.languages ?? [],
      notice_period: profile?.notice_period || '',
      applied_segment: grades.length ? segmentFromGrades(grades) : (vacancy?.grades || 'Secondary (Grades 9-10)'),
      ...(grades.length ? { applied_grades: grades } : {}),
      // With no subject the school recognises, HR or the teacher chooses one before any test is sent.
      applied_subject: subject,
      ...(subject ? {} : { needs_subject: true }),
      ...(profile?.boards.length ? { boards_taught: profile.boards } : {}),
      target_branch_id: school.branches?.[0]?.id ?? '',
      video_intro_url: '',
      status: 'in_progress',
      current_stage_key: 'identity_verification',
      source: 'hiring_fair',
      source_label: fair.name,
      invite_code: makeInviteCode(subject || undefined),
      created_at: stamp,
      updated_at: stamp,
    };
    db.createCandidate(candidate);
    // WhatsApp only if the teacher ticked the WhatsApp box when registering. Email needs no tick: they agreed to share details with schools.
    db.setConsent({
      candidate_id: candidate.id, channel: 'whatsapp', granted: !!reg?.whatsapp_ok, source: 'apply_form',
      wording_version: 'fair-registration-v1', granted_at: reg?.consent_at ?? stamp,
    });
    madeFor.set(teacher.id, candidate.id);
    await store.update('application', app.id, { candidate_id: candidate.id });
    out.moved++;

    if (options.sendTest === true) {
      const result = await sendApplicationLinks(school, candidate).catch(() => ({ whatsapp: false, email: false }));
      if (result.whatsapp || result.email) out.sent++;
      else out.skipped.push({ name: teacher.name, why: 'Added, but the test link could not be sent. Send it from Candidates.' });
    }
  }
  return out;
}
