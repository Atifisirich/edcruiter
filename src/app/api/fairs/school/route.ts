import { NextRequest, NextResponse } from 'next/server';
import { auditAsStaff, requireSchoolAccess } from '@/lib/auth';
import { db } from '@/lib/db';
import { isPublic, sellingBooths } from '@/lib/fairs/rules';
import {
  chooseTicket, claimBoothPayment, decideApplicant, fairById, listFairs, onlineAvailable, saveBooth, schoolView, upiDetails,
} from '@/lib/fairs/service';
import { checkIn } from '@/lib/fairs/checkin';
import { moveToCandidates } from '@/lib/fairs/followup';
import { schoolReport } from '@/lib/fairs/reports';
import { inviteTeacher, searchTeachers } from '@/lib/fairs/invites';
import { callNext, finishQueueEntry, reportTeacher, schoolLive, sendMessage, setDesk } from '@/lib/fairs/live';
import { HIRING_TEAM } from '@/lib/permissions';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { ApiError } from '@/lib/teacherAccounts/service';
import { appUrlOf, json, readBody, withFairs } from '../_shared';

/**
 * A school's side of the fairs. A suspended school gets nothing; a school with
 * no hiring plan may still take a booth.
 *   GET   ?school_id=…[&id=…]   the fairs, or one with its booth and applicants
 *   GET   …&id=…&part=live      the fair-day desk: queue and conversations
 *   GET   …&id=…&part=teachers&subject=&location=&grade=   registered teachers open to invitations
 *   POST  ?school_id=…          { id, action: 'ticket', package_id, addons, coupon } | { id, action: 'claim', utr }  (school admin)
 *                               { id, action: 'desk', open } | 'call_next' { room } | 'finish' { entry_id } | 'message' { teacher_id, text }
 *                               | 'report' { application_id, reason } | 'invite' { registration_id, vacancy_id, message }  (hiring team)
 *   PUT   ?school_id=…          { id, …booth page }
 *   GET   …&id=…&part=report    the after-fair summary; part=report_csv gives it as a spreadsheet
 *   POST  …  { id, action: 'checkin', code }  scan or type a teacher's pass at the desk (hiring team)
 *            { id, action: 'followup', decisions?, application_ids?, send_test? }  add liked teachers to Candidates (hiring team)
 *   PATCH ?school_id=…          { application_id, decision?, note?, interviewed? }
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
    const params = new URL(req.url).searchParams;
    const id = params.get('id');
    const teachers = getTeacherStore();
    if (id && params.get('part') === 'live') {
      if (!teachers) throw new ApiError(503, 'Teacher accounts are switched off.');
      return json(await schoolLive(store, teachers, await fairById(store, id), ctx.schoolId));
    }
    if (id && params.get('part') === 'teachers') {
      if (!teachers) throw new ApiError(503, 'Teacher accounts are switched off.');
      return json(await searchTeachers(store, teachers, await fairById(store, id), ctx.schoolId, {
        subject: params.get('subject'), location: params.get('location'), grade: params.get('grade'),
      }));
    }
    if (id && (params.get('part') === 'report' || params.get('part') === 'report_csv')) {
      if (!teachers) throw new ApiError(503, 'Teacher accounts are switched off.');
      const report = await schoolReport(store, teachers, await fairById(store, id), ctx.schoolId);
      if (params.get('part') === 'report') return json(report);
      return new NextResponse(report.csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="${report.fair.name.replace(/[^\w-]+/g, '-').slice(0, 40)}-results.csv"`,
        },
      });
    }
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

const TEAM_ACTIONS = ['desk', 'call_next', 'finish', 'message', 'report', 'invite', 'checkin', 'followup'];

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    const body = await readBody(req);
    if (TEAM_ACTIONS.includes(String(body.action))) {
      const ctx = await school(req);
      const fair = await fairById(store, body.id);
      const teachers = getTeacherStore();
      if (body.action === 'desk') await setDesk(store, fair, ctx.schoolId, body.open === true);
      else if (body.action === 'call_next') return json({ called: await callNext(store, fair, ctx.schoolId, body.room) });
      else if (body.action === 'checkin') return json({ checkin: await checkIn(store, getTeacherStore(), fair, body.code) });
      else if (body.action === 'followup') {
        if (!teachers) throw new ApiError(503, 'Teacher accounts are switched off.');
        const result = await moveToCandidates(store, teachers, fair, ctx.schoolId, { decisions: body.decisions, applicationIds: body.application_ids, sendTest: body.send_test });
        auditAsStaff(ctx, ctx.schoolId, {
          action: 'FAIR_FOLLOW_UP', resource: `Hiring fair: ${fair.name}`,
          details: `${result.moved} added to Candidates, ${result.already} already there, ${result.sent} test links sent.`,
        });
        return json({ result });
      }
      else if (body.action === 'finish') await finishQueueEntry(store, ctx.schoolId, body.entry_id);
      else if (body.action === 'message') await sendMessage(store, fair, 'school', ctx.schoolId, `booth_${fair.slug}_${ctx.schoolId}`, body.teacher_id, body.text);
      else if (body.action === 'report') await reportTeacher(store, fair, ctx.schoolId, body.application_id, body.reason);
      else {
        if (!teachers) throw new ApiError(503, 'Teacher accounts are switched off.');
        await inviteTeacher(store, teachers, fair, ctx.schoolId, body.registration_id, body.vacancy_id, body.message, appUrlOf(req));
      }
      return json({ ok: true });
    }
    const ctx = await school(req, ['SCHOOL_ADMIN']);
    const fair = await fairById(store, body.id);
    const booth = body.action === 'claim'
      ? await claimBoothPayment(store, fair, ctx.schoolId, body.utr)
      : await chooseTicket(store, fair, ctx.schoolId, body.package_id, new Date(), body.addons, body.coupon);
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
    await decideApplicant(store, ctx.schoolId, body.application_id, body.decision, body.note, body.interviewed);
    return json({ ok: true });
  });
}
