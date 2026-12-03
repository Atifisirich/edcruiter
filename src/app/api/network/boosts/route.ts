/**
 * A school boosting its jobs in teachers' feeds.
 *   GET   ?school_id=…   its jobs, each with its boost
 *   POST  ?school_id=…   { action: 'boost' | 'stop', job_id }
 */
import { NextRequest } from 'next/server';
import { requireSchoolAccess } from '@/lib/auth';
import { boostJob, schoolBoosts, stopBoost } from '@/lib/network/jobs';
import { json, limit, readBody, withNetwork } from '../_shared';

const schoolOf = (req: NextRequest, write: boolean) =>
  requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN', 'HR'], managementView: !write });

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    const ctx = await schoolOf(req, false);
    return json(await schoolBoosts(net, ctx.schoolId));
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    limit(req, 'boost', 30, 60 * 60_000);
    const ctx = await schoolOf(req, true);
    const body = await readBody(req);
    if (body.action === 'stop') await stopBoost(net, ctx.schoolId, body.job_id);
    else await boostJob(net, ctx.schoolId, body.job_id);
    return json(await schoolBoosts(net, ctx.schoolId));
  });
}
