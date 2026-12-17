import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { pendingCount, whenIdle } from '@/lib/background';
import { db } from '@/lib/db';
import { releaseUnplacedOnce, runLeadCampaigns, runScreeningSweep } from '@/lib/screeningCallService';
import { runFairReminders } from '@/lib/fairs/reminders';
import { getFairStore } from '@/lib/fairs/store';
import { runJobAlerts } from '@/lib/network/schools';
import { getNetworkStore } from '@/lib/network/records';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { runTalentPoolReminders } from '@/lib/talentPoolReminders';
import { sendInterviewReminders } from '@/lib/interviewNotify';

export const dynamic = 'force-dynamic';

/**
 * Called once a minute by Cloud Scheduler (job "edcruiter-tick"), with the
 * header x-cron-secret set to CRON_SECRET.
 *
 * The server runs with request-based billing, so it has CPU only while a
 * request is open. This call runs the jobs that used to sit on in-app timers,
 * then waits for any work left over from earlier requests (saves, scoring,
 * messages) to finish.
 */

const g = globalThis as unknown as { __cronLastRun?: Record<string, number> };
const lastRun = (g.__cronLastRun ??= {});

/** True when the job has not run in the last `everyMs`; marks it as run. */
function due(job: string, everyMs: number, now: number): boolean {
  if (now - (lastRun[job] ?? 0) < everyMs - 5_000) return false;
  lastRun[job] = now;
  return true;
}

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get('x-cron-secret');
  if (!secret || !given) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const warn = (job: string) => (e: unknown) => console.warn(`[cron] ${job} failed:`, e instanceof Error ? e.message : e);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });
  const started = Date.now();
  const ran: string[] = [];

  releaseUnplacedOnce();

  try { sendInterviewReminders(new Date()); } catch (e) { warn('interview reminders')(e); }

  if (due('talent-pool', 60 * 60_000, started)) {
    ran.push('talent-pool');
    try { runTalentPoolReminders(); } catch (e) { warn('talent pool reminders')(e); }
  }

  if (due('screening-sweep', 5 * 60_000, started)) {
    ran.push('screening-sweep');
    await runScreeningSweep().catch(warn('screening sweep'));
  }

  const teachers = getTeacherStore();
  const fairs = getFairStore();
  if (fairs && teachers && due('fair-reminders', 10 * 60_000, started)) {
    ran.push('fair-reminders');
    await runFairReminders(fairs, teachers).catch(warn('fair reminders'));
  }

  const net = getNetworkStore();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (net && teachers && appUrl && due('job-alerts', 30 * 60_000, started)) {
    ran.push('job-alerts');
    await runJobAlerts(net, teachers, appUrl).catch(warn('job alerts'));
  }

  // The calling queue used to move every 20 seconds. While a list is running,
  // keep that pace for this minute; otherwise one check is enough.
  let placed = 0;
  for (let round = 0; round < 3; round++) {
    if (round > 0) {
      if (!db.getLeadLists().some((l) => l.status === 'running')) break;
      await sleep(20_000);
    }
    placed += await runLeadCampaigns().catch((e) => { warn('lead campaigns')(e); return 0; });
  }

  const idle = await whenIdle(Math.max(5_000, 55_000 - (Date.now() - started)));
  return NextResponse.json({ ok: true, ran, placed, idle, still_running: pendingCount(), ms: Date.now() - started });
}
