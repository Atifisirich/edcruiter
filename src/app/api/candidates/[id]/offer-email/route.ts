import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { emailIsConfigured } from '@/lib/emailClient';
import { offerSender } from '@/lib/offerSending';
import { isRealEmail } from '@/lib/offerTemplates';

/**
 * Before HR sends an offer: whether it can be emailed from here, the name the
 * teacher will see it from and where their reply will go (as the school admin
 * set in Settings), and the teacher's email when they have a real one.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const found = db.getCandidateByIdPublic(id);
    if (!found) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    const ctx = await requireSchoolAccess(found.school_id, { anyOf: HIRING_TEAM });
    const school = db.getSchoolById(ctx.schoolId);
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!school || !candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    return NextResponse.json({
      email_on: emailIsConfigured(),
      sender: offerSender(school.offer_email, ctx.user, school),
      sender_setting: school.offer_email?.sender ?? 'hr_person',
      teacher_email: isRealEmail(candidate.email) ? candidate.email : '',
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the email details.' }, { status: 500 });
  }
}
