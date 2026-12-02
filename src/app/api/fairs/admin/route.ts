import { NextRequest } from 'next/server';
import { auditAsStaff, requireSchoolAccess, requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { createFair, decideBooth, decidePass, fairById, giveBooth, listFairs, ownerView, updateFair, upiDetails, onlineAvailable } from '@/lib/fairs/service';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { json, readBody, withFairs } from '../_shared';

/**
 * The platform owner's fair controls.
 *   GET            every fair, and whether payments and teacher accounts are set up
 *   GET   ?id=…    one fair with its booths, pass payments and report
 *   POST           create a fair
 *   PATCH          { id, fair } | { id, booth_id, action, note } |
 *                  { id, school_id, package_id } (free booth) | { id, registration_id, approve }
 */
export async function GET(req: NextRequest) {
  return withFairs(async (store) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const id = new URL(req.url).searchParams.get('id');
    if (id) return json(await ownerView(store, getTeacherStore(), await fairById(store, id)));
    return json({
      fairs: await listFairs(store),
      schools: db.getSchools().map((s) => ({ id: s.id, name: s.name })),
      setup: { teacher_accounts: !!getTeacherStore(), upi: !!upiDetails(), online: !!onlineAvailable() },
    });
  });
}

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    return json({ fair: await createFair(store, await readBody(req)) });
  });
}

export async function PATCH(req: NextRequest) {
  return withFairs(async (store) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const body = await readBody(req);
    const fair = await fairById(store, body.id);
    if (body.fair && typeof body.fair === 'object') {
      return json({ fair: await updateFair(store, fair.id, body.fair as Record<string, unknown>) });
    }
    if (body.registration_id) {
      await decidePass(store, fair, body.registration_id, body.approve === true);
      return json({ ok: true });
    }
    const booth = body.booth_id
      ? await decideBooth(store, fair, body.booth_id, body.action, body.note)
      : await giveBooth(store, fair, body.school_id, body.package_id);
    const ctx = await requireSchoolAccess(booth.school_id);
    auditAsStaff(ctx, booth.school_id, {
      action: 'FAIR_BOOTH_CHANGED',
      resource: `Hiring fair: ${fair.name}`,
      details: body.booth_id ? `Booth ${String(body.action)}.` : `Free ${booth.package.name} given.`,
    });
    return json({ ok: true });
  });
}
