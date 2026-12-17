import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { addSubject, ownSubjects, subjectListFor } from '@/lib/subjectCatalog';
import { subjectChoices } from '@/lib/testGate';
import { normalizeSubject } from '@/lib/subjectMatch';

/**
 * The school's subjects, which every form and test uses.
 *   GET     ?school_id=…   each subject, whether it is the school's own, and the grade levels that have an active test
 *   POST    ?school_id=…   { name }  add a subject once; it then appears everywhere
 *   DELETE  ?school_id=…   { name }  take away one the school added (the standard ones stay)
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const school = db.getSchoolById(ctx.schoolId);
    const own = new Set(ownSubjects(school?.subjects).map(normalizeSubject));
    const ready = subjectChoices(ctx.schoolId);
    const subjects = subjectListFor(school?.subjects).map((name) => ({
      name,
      own: own.has(normalizeSubject(name)),
      tests: ready.find((r) => normalizeSubject(r.subject) === normalizeSubject(name))?.segments ?? [],
    }));
    return NextResponse.json({ subjects });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the subjects.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const body = await req.json().catch(() => ({}));
    const school = db.getSchoolById(ctx.schoolId);
    const current = ownSubjects(school?.subjects);
    const added = addSubject(current, body.name);
    if (!added.ok) return NextResponse.json({ error: added.error }, { status: 400 });
    if (!added.existed) {
      db.updateSchool(ctx.schoolId, { subjects: [...current, added.subject] });
      auditAsStaff(ctx, ctx.schoolId, { action: 'SUBJECT_ADDED', resource: `Subject: ${added.subject}`, details: `Added ${added.subject} to the school's subjects.` });
    }
    return NextResponse.json({ subject: added.subject, existed: added.existed });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not add the subject.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const body = await req.json().catch(() => ({}));
    const school = db.getSchoolById(ctx.schoolId);
    const current = ownSubjects(school?.subjects);
    const key = normalizeSubject(String(body.name ?? ''));
    const next = current.filter((s) => normalizeSubject(s) !== key);
    if (next.length === current.length) return NextResponse.json({ error: 'That is not one of your own subjects.' }, { status: 400 });
    // A subject someone is already being tested in stays; only the list entry goes.
    db.updateSchool(ctx.schoolId, { subjects: next });
    auditAsStaff(ctx, ctx.schoolId, { action: 'SUBJECT_REMOVED', resource: `Subject: ${String(body.name)}`, details: `Removed ${String(body.name)} from the school's own subjects.` });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not remove the subject.' }, { status: 500 });
  }
}
