/**
 * A teacher's messages.
 *   GET   the inbox | ?thread=… one conversation (marks it read)
 *   POST  { thread, text } reply | { handle, text } to a connected teacher | { school_id, text } to a school
 */
import { NextRequest } from 'next/server';
import { inbox, openThread, schoolParty, sendMessage, teacherParty } from '@/lib/network/messages';
import type { Party } from '@/lib/network/types';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const me = await requireTeacher(req, teachers);
    const thread = new URL(req.url).searchParams.get('thread');
    if (thread) return json(await openThread(net, teacherParty(me.id), thread));
    return json({ threads: await inbox(net, teachers, pages, teacherParty(me.id)) });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    limit(req, 'message', 120, 60 * 60_000);
    const me = await requireTeacher(req, teachers);
    const body = await readBody(req);
    const from = teacherParty(me.id);
    let to: Party;
    if (typeof body.thread === 'string') {
      const t = await openThread(net, from, body.thread);
      to = t.other;
    } else if (typeof body.handle === 'string') {
      const page = await pages.byHandle(body.handle.toLowerCase());
      if (!page || page.visibility === 'hidden') throw new ApiError(404, 'Teacher not found.');
      to = teacherParty(page.teacher_id);
    } else if (typeof body.school_id === 'string') {
      to = schoolParty(body.school_id);
    } else {
      throw new ApiError(400, 'Who is the message for?');
    }
    const message = await sendMessage(net, teachers, from, to, body.text, me.name);
    const thread = typeof body.thread === 'string' ? body.thread : (await inbox(net, teachers, pages, from)).find((t) => t.with.party === to)?.id;
    return json({ ok: true, thread, message: { id: message.id } });
  });
}
