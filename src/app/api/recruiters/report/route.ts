import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { buildRecruiterDetail, buildRecruiterRows, resolveWindow, rowsToCsv, type Period, type ReportInput } from '@/lib/recruiterReport';
import { canOwn } from '@/lib/workspace';

/**
 * Recruiter performance report. The school admin, management and the principal read it all;
 * a recruiter (HR) sees only their own row. Read only.
 * Query: period=today|7|30|all|range, from/to (YYYY-MM-DD) for range, recruiter=<id> for the day-by-day view, format=csv.
 */

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const ctx = await requireSchoolAccess(url.searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN', 'HR', 'FINAL_DECISION_MAKER', 'INSTITUTE_HEAD'], managementView: true });
    const schoolId = ctx.schoolId;
    const ownOnly = ctx.role === 'HR';

    const p = url.searchParams.get('period');
    const period: Period = p === 'today' || p === '7' || p === '30' || p === 'all' || p === 'range' ? p : '7';
    const window = resolveWindow(period, { from: url.searchParams.get('from'), to: url.searchParams.get('to') });

    const users = db.getUsersBySchool(schoolId).filter((u) => canOwn(u.role));
    const staff = users.filter((u) => !ownOnly || u.id === ctx.user.id).map((u) => ({ id: u.id, name: u.name, role: u.role }));
    const input: ReportInput = {
      staff,
      candidates: db.getCandidatesBySchool(schoolId, { leads: 'include', notResponding: 'include' }).map((c) => ({ id: c.id, name: c.name, status: c.status, shortlist_status: c.shortlist_status, phone: c.phone })),
      ownerships: db.getOwnerships(schoolId),
      events: db.getSchoolWorkspaceEvents(schoolId),
      notes: db.getSchoolNotes(schoolId),
      followUps: db.getFollowUps(schoolId),
      messages: db.getWhatsAppMessagesBySchool(schoolId),
      calls: db.getScreeningCallsBySchool(schoolId),
      audit: db.getAuditLogs(schoolId),
      window,
    };

    const rows = buildRecruiterRows(input);
    if (url.searchParams.get('format') === 'csv') {
      return new NextResponse(rowsToCsv(rows), {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="recruiter-report-${period}.csv"` },
      });
    }
    const wanted = url.searchParams.get('recruiter');
    const detail = wanted && staff.some((s) => s.id === wanted) ? buildRecruiterDetail(input, wanted) : null;
    return NextResponse.json({ period, window, rows, detail, ownOnly });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not build the report.' }, { status: 500 });
  }
}
