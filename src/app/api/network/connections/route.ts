/**
 * Teachers connecting and finding each other.
 *   GET   my connections, requests, and teachers I may know | ?q=&subject=&city= search public pages
 *   POST  { action: 'connect', handle } | { action: 'accept' | 'remove', teacher_id }
 */
import { NextRequest } from 'next/server';
import { connect, myNetwork, respond, searchPeople, suggestions } from '@/lib/network/connections';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const me = await requireTeacher(req, teachers);
    const p = new URL(req.url).searchParams;
    if (p.has('q') || p.has('subject') || p.has('city')) {
      limit(req, 'people-search', 120, 15 * 60_000);
      return json({ people: await searchPeople(net, teachers, pages, me.id, { q: p.get('q'), subject: p.get('subject'), city: p.get('city') }) });
    }
    return json({ ...(await myNetwork(net, teachers, pages, me.id)), suggestions: await suggestions(net, teachers, pages, me.id) });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const me = await requireTeacher(req, teachers);
    const body = await readBody(req);
    if (body.action === 'connect') {
      limit(req, 'connect', 60, 60 * 60_000);
      return json({ state: await connect(net, pages, me, body.handle) });
    }
    if (body.action === 'accept' || body.action === 'remove') {
      return json({ state: await respond(net, me, body.teacher_id, body.action === 'accept') });
    }
    throw new ApiError(400, 'Unknown action.');
  });
}
