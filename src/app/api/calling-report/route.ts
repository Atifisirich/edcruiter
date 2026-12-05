import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { buildCallingReport, CALLING_RANGES, rangeBounds, type CallingRange } from '@/lib/callingReport';
import { pricePerMinuteOf } from '@/lib/screeningCall';

/**
 * The AI calling report: what screening calls cost and what came of them.
 * For the school admin, management and the recruiters who do the screening.
 * Bills, top-ups and invoices stay on the admin's AI calling spend page.
 *
 *   GET ?school_id=…&range=month|last_month|7|30|90|all&source=<list id | _other>
 */
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const ctx = await requireSchoolAccess(q.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const wanted = q.get('range') as CallingRange | null;
    const range: CallingRange = wanted === '7' || CALLING_RANGES.some((r) => r.key === wanted) ? wanted! : 'month';
    const { since, until } = rangeBounds(range, new Date());
    const source = q.get('source') || undefined;

    const people = db.getCandidatesBySchool(ctx.schoolId, { leads: 'include', notResponding: 'include' });
    const tookTest = new Set(db.getStageResultsBySchool(ctx.schoolId).map((r) => r.candidate_id));
    for (const c of people) {
      if (c.ai_interview && c.ai_interview.status !== 'invited' && c.ai_interview.mode === 'live') tookTest.add(c.id);
    }
    const report = buildCallingReport({
      calls: db.getScreeningCallsBySchool(ctx.schoolId),
      people,
      lists: db.getLeadLists(ctx.schoolId),
      tookTest,
      since,
      until,
      source,
    });
    return NextResponse.json({ range, price_per_min_inr: pricePerMinuteOf(db.getSchoolById(ctx.schoolId)), report });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not make the report.' }, { status: 500 });
  }
}
