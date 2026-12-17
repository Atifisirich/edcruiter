import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { upcomingFor } from '@/lib/interviewReminder';
import { sendInterviewReminders } from '@/lib/interviewNotify';

export const dynamic = 'force-dynamic';

/**
 * GET ?school_id=…&minutes=10  Only the signed-in person's own booked interviews
 * that start within the next few minutes (the ones they take or booked). Light enough to poll.
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const ctx = await requireSchoolAccess(url.searchParams.get('school_id'));
    const minutes = Math.min(60, Math.max(1, Number(url.searchParams.get('minutes')) || 10));
    const now = new Date();
    // Keeps the bell notice coming even if the scheduler is not running.
    sendInterviewReminders(now);
    const mine = upcomingFor(db.getScheduledInterviewsBySchool(ctx.schoolId), ctx.user.id, now, minutes);
    return NextResponse.json({
      interviews: mine.map((i) => ({
        id: i.id,
        candidate_name: db.getCandidateById(ctx.schoolId, i.candidate_id)?.name ?? 'the candidate',
        round: i.round,
        scheduled_at: i.scheduled_at,
        meeting_link: i.meeting_link,
      })),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load upcoming interviews.' }, { status: 500 });
  }
}
