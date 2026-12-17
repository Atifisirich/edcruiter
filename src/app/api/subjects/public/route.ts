import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { matchSubject, subjectListFor } from '@/lib/subjectCatalog';

/**
 * GET ?school_id=…&subject=…  The subjects an applicant can choose from, for a school that is open to applications.
 * `general` is true when the vacancy's own subject is not one real subject ("General", "All subjects"), so the applicant must choose theirs.
 * Public: the job page needs it before anyone has signed in. Nothing but subject names is returned.
 */
export async function GET(req: NextRequest) {
  const schoolId = new URL(req.url).searchParams.get('school_id') || '';
  if (!schoolId || !db.isSchoolActive(schoolId)) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
  const subjects = subjectListFor(db.getSchoolById(schoolId)?.subjects);
  const vacancySubject = new URL(req.url).searchParams.get('subject') || '';
  return NextResponse.json({ subjects, general: !matchSubject(vacancySubject, subjects) });
}
