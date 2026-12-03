/**
 * The signed-in teacher's own profile page.
 *   GET  the page, how complete it is, and badges
 *   PUT  { handle?, visibility?, open_to_work?, headline?, photo?, demo_video_url?, experience?, education?, certificates?, skills? }
 */
import { NextRequest } from 'next/server';
import { editorView, savePage } from '@/lib/network/service';
import { getPageStore } from '@/lib/network/store';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withStore } from '../_shared';

function pages() {
  const store = getPageStore();
  if (!store) throw new ApiError(503, 'Profile pages are not available right now.');
  return store;
}

export async function GET(req: NextRequest) {
  return withStore(async (store) => {
    const teacher = await requireTeacher(req, store);
    return json(await editorView(pages(), store, teacher));
  });
}

export async function PUT(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'page', 60, 15 * 60_000);
    const teacher = await requireTeacher(req, store);
    const body = await readBody(req);
    await savePage(pages(), teacher, body);
    return json(await editorView(pages(), store, teacher));
  });
}
