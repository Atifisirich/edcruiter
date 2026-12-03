/**
 * A school's messages with teachers it invited (or who wrote to it).
 *   GET   ?school_id=…            the inbox
 *   GET   ?school_id=…&thread=…   one conversation (marks it read for the school)
 *   POST  ?school_id=…            { thread, text } | { handle, text }
 */
import { NextRequest } from 'next/server';
import { requireSchoolAccess } from '@/lib/auth';
import { inbox, openThread, schoolParty, sendMessage, teacherParty } from '@/lib/network/messages';
import { HIRING_TEAM } from '@/lib/permissions';
import type { Party } from '@/lib/network/types';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, withNetwork } from '../_shared';

const schoolOf = (req: NextRequest) => requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const ctx = await schoolOf(req);
    const thread = new URL(req.url).searchParams.get('thread');
    const me = schoolParty(ctx.schoolId);
    if (thread) return json(await openThread(net, me, thread));
    return json({ threads: await inbox(net, teachers, pages, me) });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    limit(req, 'school-message', 200, 60 * 60_000);
    const ctx = await schoolOf(req);
    const me = schoolParty(ctx.schoolId);
    const body = await readBody(req);
    let to: Party;
    if (typeof body.thread === 'string') {
      to = (await openThread(net, me, body.thread)).other;
    } else if (typeof body.handle === 'string') {
      const page = await pages.byHandle(body.handle.toLowerCase());
      if (!page || page.visibility === 'hidden') throw new ApiError(404, 'Teacher not found.');
      to = teacherParty(page.teacher_id);
    } else {
      throw new ApiError(400, 'Who is the message for?');
    }
    await sendMessage(net, teachers, me, to, body.text, ctx.user.name ?? '');
    const thread = typeof body.thread === 'string' ? body.thread : (await inbox(net, teachers, pages, me)).find((t) => t.with.party === to)?.id;
    return json({ ok: true, thread });
  });
}
