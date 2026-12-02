import { NextRequest } from 'next/server';
import { auditAsStaff, requireSchoolAccess } from '@/lib/auth';
import { db } from '@/lib/db';
import { isPublic, sellingBooths } from '@/lib/fairs/rules';
import {
  chooseTicket, claimBoothPayment, decideApplicant, fairById, listFairs, onlineAvailable, saveBooth, schoolView, upiDetails,
} from '@/lib/fairs/service';
import { HIRING_TEAM } from '@/lib/permissions';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, readBody, withFairs } from '../_shared';

/**
 * A school's side of the fairs. A suspended school gets nothing; a school with
 * no hiring plan may still take a booth.
 *   GET   ?school_id=…[&id=…]   the fairs, or one with its booth and applicants
 *   POST  ?school_id=…          { id, action: 'ticket', package_id } | { id, action: 'claim', utr }  (school admin)
 *   PUT   ?school_id=…          { id, …booth page }
 *   PATCH ?school_id=…          { application_id, decision?, note? }
 */
async function school(req: NextRequest, anyOf = HIRING_TEAM) {
  const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf, managementView: req.method === 'GET' });
  const record = db.getSchoolById(ctx.schoolId);
  if (!record) throw new ApiError(404, 'School not found.');
  if (record.status === 'suspended') throw new ApiError(403, 'This school is suspended. Contact Edcruiter.');
  return ctx;
}

export async function GET(req: NextRequest) {
  return withFairs(async (store) => {
    const ctx = await school(req);
    const id = new URL(req.url).searchParams.get('id');
    if (id) {
      const fair = await fairById(store, id);
      const view = await schoolView(store, getTeacherStore(), fair, ctx.schoolId);
      if (!view.selling && !view.booth) throw new ApiError(404, 'Fair not found.');
      return json({ ...view, pay_to: upiDetails(), online: onlineAvailable(), can_pay: ctx.role === 'SCHOOL_ADMIN' || ctx.isSuperAdmin });
    }
    const mine = await store.list('booth', { school_id: ctx.schoolId });
    const now = new Date();
    return json({
      fairs: (await listFairs(store))
        .filter((f) => sellingBooths(f, now) || (isPublic(f) && mine.some((b) => b.fair_id === f.id)))
        .map((f) => {
          const booth = mine.find((b) => b.fair_id === f.id);
          return { id: f.id, slug: f.slug, name: f.name, city: f.city, starts_on: f.starts_on, ends_on: f.ends_on, payment: booth?.payment ?? null };
        }),
    });
  });
}

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    const ctx = await school(req, ['SCHOOL_ADMIN']);
    const body = await readBody(req);
    const fair = await fairById(store, body.id);
    const booth = body.action === 'claim'
      ? await claimBoothPayment(store, fair, ctx.schoolId, body.utr)
      : await chooseTicket(store, fair, ctx.schoolId, body.package_id);
    auditAsStaff(ctx, ctx.schoolId, {
      action: body.action === 'claim' ? 'FAIR_PAYMENT_SENT' : 'FAIR_BOOTH_CHOSEN',
      resource: `Hiring fair: ${fair.name}`,
      details: body.action === 'claim' ? `Reference ${booth.payment_ref}.` : `${booth.package.name}.`,
    });
    return json({ booth });
  });
}

export async function PUT(req: NextRequest) {
  return withFairs(async (store) => {
    const ctx = await school(req);
    const body = await readBody(req);
    return json({ booth: await saveBooth(store, await fairById(store, body.id), ctx.schoolId, body) });
  });
}

export async function PATCH(req: NextRequest) {
  return withFairs(async (store) => {
    const ctx = await school(req);
    const body = await readBody(req);
    await decideApplicant(store, ctx.schoolId, body.application_id, body.decision, body.note);
    return json({ ok: true });
  });
}
