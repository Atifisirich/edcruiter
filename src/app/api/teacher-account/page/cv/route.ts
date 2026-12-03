/**
 * POST { file: base64 PDF } → suggestions for the teacher's page, read from their CV.
 * Nothing is saved: the teacher checks the suggestions and saves them.
 */
import { NextRequest } from 'next/server';
import { MAX_CV_BYTES, suggestFromCv } from '@/lib/network/cvImport';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withStore } from '../../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'page-cv', 5, 60 * 60_000);
    await requireTeacher(req, store);
    const { file } = await readBody(req);
    if (typeof file !== 'string' || !file || file.length > Math.ceil(MAX_CV_BYTES * 1.4)) {
      throw new ApiError(400, 'Choose a PDF of your CV under 5 MB.');
    }
    const bytes = new Uint8Array(Buffer.from(file.replace(/^data:[^,]*,/, ''), 'base64'));
    return json({ suggestion: await suggestFromCv(bytes) });
  });
}
