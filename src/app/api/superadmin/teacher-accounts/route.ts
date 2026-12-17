/** GET the platform's teacher account counts: total, last 7 days, last 30 days. Platform owner only. */
import { NextResponse } from 'next/server';
import { authErrorResponse, requireStaff } from '@/lib/auth';
import { teacherAccountStats } from '@/lib/teacherAccounts/stats';
import { getTeacherStore } from '@/lib/teacherAccounts/store';

export async function GET() {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const store = getTeacherStore();
    const stats = store ? await teacherAccountStats(store) : null;
    return NextResponse.json({ stats }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const auth = authErrorResponse(error);
    if (auth) return auth;
    console.error('[superadmin] teacher account counts failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not count teacher accounts.' }, { status: 500 });
  }
}
