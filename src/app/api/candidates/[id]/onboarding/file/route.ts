import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rateLimit';
import { ensureUploadsDir, extensionForMime, mediaUrlFor, randomUploadFilename, safeUploadPath } from '@/lib/uploads';

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * A file for an onboarding step (ID card photo, signed policy): a PDF, JPG or PNG
 * up to 10 MB, saved with the teacher as owner so only the school's staff (and
 * the teacher) can open it through /api/media. Returns { url }; the page then
 * saves it on the step with PATCH /api/candidates/[id]/onboarding.
 *   POST multipart { school_id, file }
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const form = await req.formData();
    const ctx = await requireSchoolAccess(String(form.get('school_id') ?? ''), { anyOf: HIRING_TEAM, managementView: true });
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Teacher not found.' }, { status: 404 });
    const rl = checkRateLimit(req, 'onboarding-file', { max: 60, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many uploads this hour. Paste a link instead, or try later.' }, { status: 429 });

    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file.' }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'That file is over 10 MB.' }, { status: 413 });
    const base = file.type.split(';')[0].trim().toLowerCase();
    const ext = base === 'application/pdf' ? extensionForMime(base, 'resume') : base.startsWith('image/') ? extensionForMime(base, 'media') : null;
    if (!ext) return NextResponse.json({ error: 'Use a PDF, JPG or PNG.' }, { status: 415 });

    ensureUploadsDir();
    const filename = randomUploadFilename('onb', ext);
    const absPath = safeUploadPath(filename);
    if (!absPath) return NextResponse.json({ error: 'Could not save the file.' }, { status: 500 });
    fs.writeFileSync(absPath, Buffer.from(await file.arrayBuffer()));
    db.recordUploadOwner({ filename, candidate_id: candidate.id, school_id: ctx.schoolId, created_at: new Date().toISOString() });
    return NextResponse.json({ url: mediaUrlFor(filename) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not upload the file.' }, { status: 500 });
  }
}
