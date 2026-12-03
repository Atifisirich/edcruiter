/**
 * Jobs for the signed-in teacher.
 *   GET   ?q=&subject=&city=&saved=1   promoted, jobs for you, and matching open jobs
 *   POST  { action: 'save', job_id, on } | { action: 'clicked', job_id }   (clicked: a promoted card was opened)
 */
import { NextRequest } from 'next/server';
import { boostClicked, saveJob, teacherJobs } from '@/lib/network/jobs';
import { json, limit, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers }) => {
    const me = await requireTeacher(req, teachers);
    const p = new URL(req.url).searchParams;
    return json(await teacherJobs(net, teachers, me.id, { q: p.get('q'), subject: p.get('subject'), city: p.get('city'), saved: p.get('saved') }));
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers }) => {
    const me = await requireTeacher(req, teachers);
    const body = await readBody(req);
    if (body.action === 'save') {
      limit(req, 'save-job', 200, 60 * 60_000);
      return json({ saved: await saveJob(net, me, body.job_id, body.on === true) });
    }
    if (body.action === 'clicked') {
      limit(req, 'boost-click', 100, 60 * 60_000);
      await boostClicked(net, body.job_id);
      return json({ ok: true });
    }
    return json({ error: 'Unknown action.' }, 400);
  });
}
