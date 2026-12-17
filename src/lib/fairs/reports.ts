/**
 * The after-fair summary and spreadsheet files: one per school (only its own
 * applicants, contacts only while the school may still see them) and one for
 * the platform owner (every booth, and every registered teacher). Server only.
 */
import { db } from '../db';
import type { TeacherStore } from '../teacherAccounts/types';
import { contactsVisible, indiaDateTime } from './rules';
import { DECISION_LABEL, tally, toCsv, yesNo } from './report';
import type { Fair, FairStore } from './types';

const when = (iso: string | null | undefined) => (iso ? indiaDateTime(iso) : '');

export async function schoolReport(store: FairStore, teachers: TeacherStore, fair: Fair, schoolId: string, now: Date = new Date()) {
  const mine = { fair_id: fair.id, school_id: schoolId };
  const [applications, bookings, registrations] = await Promise.all([
    store.list('application', mine), store.list('booking', mine), store.list('registration', { fair_id: fair.id }),
  ]);
  const checkedIn = new Set(registrations.filter((r) => r.checked_in_at).map((r) => r.teacher_id));
  const showContacts = contactsVisible(fair, now);
  const rows = [];
  for (const a of applications.sort((x, y) => x.created_at.localeCompare(y.created_at))) {
    const t = await teachers.getTeacherById(a.teacher_id);
    if (!t) continue;
    rows.push({
      name: t.name, email: showContacts ? t.email : '', phone: showContacts ? t.phone : '',
      vacancy: a.vacancy_title, checked_in: checkedIn.has(a.teacher_id),
      interview_booked: bookings.filter((b) => b.teacher_id === a.teacher_id).map((b) => when(b.starts_at)).join('; '),
      interviewed_at: a.interviewed_at ?? null, decision: a.decision, note: a.note, moved: !!a.candidate_id, teacher_id: a.teacher_id,
    });
  }
  const stats = tally(rows.map((r) => ({
    teacher_id: r.teacher_id, decision: r.decision, checked_in: r.checked_in, interviewed: !!r.interviewed_at, moved: r.moved,
  })));
  const csv = toCsv(
    ['Name', 'Email', 'Phone', 'Vacancy', 'Checked in', 'Interview booked', 'Interviewed', 'Decision', 'Note', 'Added to Candidates'],
    rows.map((r) => [r.name, r.email, r.phone, r.vacancy, yesNo(r.checked_in), r.interview_booked, when(r.interviewed_at), DECISION_LABEL[r.decision], r.note, yesNo(r.moved)]),
  );
  return {
    fair: { name: fair.name, city: fair.city, starts_on: fair.starts_on, ends_on: fair.ends_on },
    contacts_visible: showContacts, bookings: bookings.length, stats,
    rows: rows.map((r) => ({ ...r, teacher_id: undefined })), csv,
  };
}

export async function ownerReport(store: FairStore, teachers: TeacherStore | null, fair: Fair) {
  const [booths, registrations, applications, bookings] = await Promise.all([
    store.list('booth', { fair_id: fair.id }), store.list('registration', { fair_id: fair.id }),
    store.list('application', { fair_id: fair.id }), store.list('booking', { fair_id: fair.id }),
  ]);
  const checkedIn = new Set(registrations.filter((r) => r.checked_in_at).map((r) => r.teacher_id));
  const schools = booths.filter((b) => b.payment === 'paid').map((b) => {
    const mine = applications.filter((a) => a.booth_id === b.id);
    const stats = tally(mine.map((a) => ({
      teacher_id: a.teacher_id, decision: a.decision, checked_in: checkedIn.has(a.teacher_id), interviewed: !!a.interviewed_at, moved: !!a.candidate_id,
    })));
    return { school_name: db.getSchoolById(b.school_id)?.name ?? 'Unknown school', package_name: b.package.name, vacancies: b.vacancies.length, bookings: bookings.filter((x) => x.booth_id === b.id).length, ...stats };
  }).sort((a, b) => a.school_name.localeCompare(b.school_name));

  const totals = {
    registered: registrations.length,
    checked_in: registrations.filter((r) => r.checked_in_at).length,
    teachers_applied: new Set(applications.map((a) => a.teacher_id)).size,
    applications: applications.length,
    interviews_booked: bookings.length,
    interviewed: applications.filter((a) => a.interviewed_at).length,
    shortlisted: applications.filter((a) => a.decision === 'shortlisted').length,
    moved_to_candidates: applications.filter((a) => a.candidate_id).length,
  };
  const schoolsCsv = toCsv(
    ['School', 'Package', 'Vacancies', 'Teachers applied', 'Applications', 'Checked in', 'Interviews booked', 'Interviewed', 'Shortlisted', 'Maybe', 'Not selected', 'Not decided', 'Added to Candidates'],
    schools.map((s) => [s.school_name, s.package_name, s.vacancies, s.teachers, s.applications, s.checked_in, s.bookings, s.interviewed, s.shortlisted, s.maybe, s.not_selected, s.not_decided, s.moved_to_candidates]),
  );
  const rows = [];
  for (const r of registrations.sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const t = await teachers?.getTeacherById(r.teacher_id);
    rows.push([t?.name ?? 'Deleted account', t?.email ?? '', t?.phone ?? '', r.source || 'direct', yesNo(!!r.checked_in_at), when(r.checked_in_at),
      applications.filter((a) => a.teacher_id === r.teacher_id).length, r.pass]);
  }
  const teachersCsv = toCsv(['Name', 'Email', 'Phone', 'Source', 'Checked in', 'Checked in at', 'Applications', 'Pass'], rows);
  return { fair: { name: fair.name, city: fair.city, starts_on: fair.starts_on, ends_on: fair.ends_on }, totals, schools, schools_csv: schoolsCsv, teachers_csv: teachersCsv };
}
