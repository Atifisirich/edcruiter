/**
 * A school's posts in the teacher community.
 *   GET    ?school_id=…   its recent posts
 *   POST   ?school_id=…   { text, link? }
 *   DELETE ?school_id=…&id=…
 */
import { NextRequest } from 'next/server';
import { requireSchoolAccess } from '@/lib/auth';
import { createSchoolPost, deleteSchoolPost, schoolPosts } from '@/lib/network/community';
import { json, limit, readBody, withNetwork } from '../_shared';

const schoolOf = (req: NextRequest, write: boolean) =>
  requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN', 'HR'], managementView: !write });

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    const ctx = await schoolOf(req, false);
    return json({ posts: await schoolPosts(net, ctx.schoolId) });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    limit(req, 'school-post', 20, 60 * 60_000);
    const ctx = await schoolOf(req, true);
    await createSchoolPost(net, ctx.schoolId, await readBody(req));
    return json({ posts: await schoolPosts(net, ctx.schoolId) });
  });
}

export async function DELETE(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    const ctx = await schoolOf(req, true);
    await deleteSchoolPost(net, ctx.schoolId, new URL(req.url).searchParams.get('id'));
    return json({ posts: await schoolPosts(net, ctx.schoolId) });
  });
}
