import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sourceByToken } from '@/lib/leadSourceStore';

/**
 * A tracked apply link. Public. /api/lead-sources/go?t=<token>[&job=<vacancy id>]
 * sends the person to that school's vacancy with ?src=<token>, so the apply form
 * can tag them. Without a vacancy, the school's only open vacancy is used, or
 * the jobs list when there are several.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const source = sourceByToken(sp.get('t'));
  const base = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!source) return NextResponse.redirect(new URL('/jobs', base));
  const jobParam = sp.get('job');
  const open = db.getJobsBySchool(source.school_id).filter((j) => j.status !== 'closed');
  const job = (jobParam && open.find((j) => j.id === jobParam)) || (open.length === 1 ? open[0] : undefined);
  const target = job ? `/jobs/${encodeURIComponent(job.id)}?src=${source.token}` : `/jobs?src=${source.token}`;
  return NextResponse.redirect(new URL(target, base));
}
