import { NextRequest, NextResponse } from 'next/server';
import { auditAsStaff, requireSchoolAccess, requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { checkIn, checkinDesk, undoCheckIn } from '@/lib/fairs/checkin';
import { ownerReport } from '@/lib/fairs/reports';
import { blockTeacher, closeReport, ownerLive } from '@/lib/fairs/live';
import {
  createFair, decideBooth, decidePass, deleteCoupon, fairById, giveBooth, giveGuaranteeCoupon, listCoupons, listFairs, onlineAvailable, ownerView,
  saveCoupon, updateFair, upiDetails,
} from '@/lib/fairs/service';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { json, readBody, withFairs } from '../_shared';

/**
 * The platform owner's fair controls.
 *   GET              every fair, the discount codes, and whether payments and teacher accounts are set up
 *   GET    ?id=…     one fair with its booths, pass payments, report and fair-day room
 *   POST             create a fair | { coupon: {…} } save a discount code
 *   GET    ?id=…&part=checkin | report | report_csv&file=schools|teachers   the check-in desk, the after-fair summary, its spreadsheets
 *   DELETE ?code=…   delete a discount code nobody has paid with
 *   PATCH            { id, fair } | { id, booth_id, action, note, addon_id } | { id, school_id, package_id } (free booth)
 *                    | { id, registration_id, approve } | { id, report_id } (close) | { id, teacher_id, block }
 */
export async function GET(req: NextRequest) {
  return withFairs(async (store) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const params = new URL(req.url).searchParams;
    const id = params.get('id');
    if (id && params.get('part') === 'checkin') return json(await checkinDesk(store, getTeacherStore(), await fairById(store, id)));
    if (id && (params.get('part') === 'report' || params.get('part') === 'report_csv')) {
      const report = await ownerReport(store, getTeacherStore(), await fairById(store, id));
      if (params.get('part') === 'report') return json({ ...report, schools_csv: undefined, teachers_csv: undefined });
      const teachersFile = params.get('file') === 'teachers';
      return new NextResponse(teachersFile ? report.teachers_csv : report.schools_csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="${report.fair.name.replace(/[^\w-]+/g, '-').slice(0, 40)}-${teachersFile ? 'teachers' : 'schools'}.csv"`,
        },
      });
    }
    if (id) {
      const fair = await fairById(store, id);
      const teachers = getTeacherStore();
      return json({ ...(await ownerView(store, teachers, fair)), live: await ownerLive(store, teachers, fair) });
    }
    return json({
      fairs: await listFairs(store),
      coupons: await listCoupons(store),
      schools: db.getSchools().map((s) => ({ id: s.id, name: s.name })),
      setup: { teacher_accounts: !!getTeacherStore(), upi: !!upiDetails(), online: !!onlineAvailable() },
    });
  });
}

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const body = await readBody(req);
    if (body.coupon && typeof body.coupon === 'object') return json({ coupon: await saveCoupon(store, body.coupon as Record<string, unknown>) });
    return json({ fair: await createFair(store, body) });
  });
}

export async function DELETE(req: NextRequest) {
  return withFairs(async (store) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    await deleteCoupon(store, new URL(req.url).searchParams.get('code'));
    return json({ ok: true });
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
    if (body.action === 'checkin') return json({ checkin: await checkIn(store, getTeacherStore(), fair, body.code) });
    if (body.action === 'undo_checkin') {
      await undoCheckIn(store, fair, body.registration_id);
      return json({ ok: true });
    }
    if (body.registration_id) {
      await decidePass(store, fair, body.registration_id, body.approve === true);
      return json({ ok: true });
    }
    if (body.report_id) {
      await closeReport(store, fair, body.report_id);
      return json({ ok: true });
    }
    if (body.teacher_id) {
      await blockTeacher(store, fair, body.teacher_id, body.block === true);
      return json({ ok: true });
    }
    if (body.booth_id && body.action === 'guarantee') {
      return json({ coupon: await giveGuaranteeCoupon(store, fair, body.booth_id) });
    }
    const booth = body.booth_id
      ? await decideBooth(store, fair, body.booth_id, body.action, body.note, new Date(), body.addon_id)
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
