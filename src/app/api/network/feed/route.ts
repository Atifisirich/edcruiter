/**
 * The community feed and groups, for signed-in teachers.
 *   GET   ?group=…&before=…   posts, the group list, my groups and suggested ones
 *   POST  { action: 'post', text, link?, group? } | { action: 'comment', post_id, text }
 *         | { action: 'helpful', post_id, on } | { action: 'delete', kind, id }
 *         | { action: 'join' | 'leave', group } | { action: 'report', target, id, reason }
 */
import { NextRequest } from 'next/server';
import {
  addComment, createPost, deleteOwn, feed, GROUPS, myGroups, report, setHelpful, setMembership, suggestedGroups,
} from '@/lib/network/community';
import { suggestions } from '@/lib/network/connections';
import { jobsForYou, promotedFor } from '@/lib/network/jobs';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const teacher = await requireTeacher(req, teachers);
    const p = new URL(req.url).searchParams;
    // The side column and the promoted job come with the first page only.
    const first = !p.get('before');
    const [result, mine, profile, page, promoted, jobs, people] = await Promise.all([
      feed(net, teachers, pages, teacher.id, { group: p.get('group') ?? '', before: p.get('before') ?? undefined }),
      myGroups(net, teacher.id),
      teachers.getProfile(teacher.id),
      pages.byTeacher(teacher.id),
      first ? promotedFor(net, teachers, teacher.id, 1) : Promise.resolve([]),
      first ? jobsForYou(net, teachers, teacher.id, 3) : Promise.resolve([]),
      first ? suggestions(net, teachers, pages, teacher.id).then((l) => l.slice(0, 3)) : Promise.resolve([]),
    ]);
    return json({
      ...result,
      groups: GROUPS,
      my_groups: mine,
      suggested: suggestedGroups(profile).filter((g) => !mine.includes(g)),
      me: {
        name: teacher.name, handle: page && page.visibility !== 'hidden' ? page.handle : null, verified: !!teacher.email_verified_at,
        photo: page?.photo ?? '', headline: page?.headline ?? '', location: profile?.location ?? '',
      },
      promoted: promoted[0] ?? null,
      jobs_for_you: jobs,
      people,
    });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const teacher = await requireTeacher(req, teachers);
    const body = await readBody(req);
    switch (body.action) {
      case 'post':
        limit(req, 'post', 10, 60 * 60_000);
        return json({ post: await createPost(net, teacher, body) });
      case 'comment':
        limit(req, 'comment', 40, 60 * 60_000);
        return json({ comment: await addComment(net, teacher, body.post_id, body.text) });
      case 'helpful':
        limit(req, 'helpful', 200, 60 * 60_000);
        await setHelpful(net, teacher, body.post_id, body.on === true);
        return json({ ok: true });
      case 'delete':
        await deleteOwn(net, teacher, body.kind, body.id);
        return json({ ok: true });
      case 'join':
      case 'leave':
        limit(req, 'group', 60, 60 * 60_000);
        await setMembership(net, teacher, body.group, body.action === 'join');
        return json({ ok: true, my_groups: await myGroups(net, teacher.id) });
      case 'report':
        limit(req, 'report', 20, 60 * 60_000);
        await report(net, pages, { teacherId: teacher.id, schoolId: '' }, body);
        return json({ ok: true });
      default:
        throw new ApiError(400, 'Unknown action.');
    }
  });
}
