/**
 * The signed-in teacher's bell: notifications, unread messages and connection requests.
 *   GET   ?full=1 the list too. Also who I am, for the top bar.
 *   POST  { action: 'read_all' }
 */
import { NextRequest } from 'next/server';
import { markAllRead, myNotifications, unreadNotifications } from '@/lib/network/notifications';
import { teacherParty, unreadMessages } from '@/lib/network/messages';
import { json, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const me = await requireTeacher(req, teachers);
    const page = await pages.byTeacher(me.id);
    const full = new URL(req.url).searchParams.get('full') === '1';
    const requests = (await net.list('connection', { ref_id: me.id })).filter((c) => c.status === 'pending').length;
    return json({
      unread: await unreadNotifications(net, me.id),
      messages: await unreadMessages(net, teacherParty(me.id)),
      requests,
      me: { name: me.name, handle: page && page.visibility !== 'hidden' ? page.handle : null, photo: page?.photo ?? '' },
      ...(full ? { notifications: await myNotifications(net, me.id) } : {}),
    });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers }) => {
    const me = await requireTeacher(req, teachers);
    const body = await readBody(req);
    if (body.action === 'read_all') await markAllRead(net, me.id);
    return json({ ok: true });
  });
}
