import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, auditAsStaff, requireSchoolAccess } from '@/lib/auth';
import { CAPABILITIES, capabilityOf, isCapabilityId } from '@/lib/capabilities';
import { isAdmin, isManagement } from '@/lib/permissions';
import type { AccessRequest } from '@/lib/types';

/**
 * Management asking the school admin for something it cannot do yet, and the
 * admin's answer.
 *   GET    ?school_id=…   admin: every request and what management may do.
 *                         management: their own requests and what they may do.
 *   POST   { capability, reason? }          management asks (one open ask per thing)
 *   PATCH  { id, decision: 'approve'|'decline', note? } | { revoke: capability }   school admin
 */

const newId = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const clean = (v: unknown, max = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const schoolIdParam = (req: NextRequest) => new URL(req.url).searchParams.get('school_id');

function tell(schoolId: string, userId: string, kind: 'access_request' | 'access_decided', title: string, body: string, href: string) {
  db.addNotification({ id: newId('ntf'), school_id: schoolId, user_id: userId, kind, title, body, href, created_at: new Date().toISOString() });
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(schoolIdParam(req), { anyOf: ['SCHOOL_ADMIN', 'FINAL_DECISION_MAKER'] });
    const school = db.getSchoolById(ctx.schoolId);
    const all = db.getAccessRequests(ctx.schoolId);
    const requests = (isAdmin(ctx.role) ? all : all.filter((r) => r.requested_by.id === ctx.user.id))
      .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.requested_at.localeCompare(a.requested_at))
      .slice(0, 60);
    return NextResponse.json({
      capabilities: CAPABILITIES,
      granted: school?.management_grants ?? [],
      requests,
      can_decide: isAdmin(ctx.role),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load permission requests.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(schoolIdParam(req), { anyOf: ['FINAL_DECISION_MAKER'] });
    if (!isManagement(ctx.role)) return NextResponse.json({ error: 'Only management asks for permission.' }, { status: 403 });
    if (!isCapabilityId(body.capability)) return NextResponse.json({ error: 'Choose what you need permission for.' }, { status: 400 });
    const cap = capabilityOf(body.capability)!;
    const school = db.getSchoolById(ctx.schoolId);
    if (school?.management_grants?.includes(cap.id)) return NextResponse.json({ error: `You already have permission for "${cap.label}".` }, { status: 409 });
    const open = db.getAccessRequests(ctx.schoolId).find((r) => r.status === 'pending' && r.capability === cap.id && r.requested_by.id === ctx.user.id);
    if (open) return NextResponse.json({ request: open, already_asked: true });

    const request: AccessRequest = {
      id: newId('acc'),
      school_id: ctx.schoolId,
      capability: cap.id,
      reason: clean(body.reason) || undefined,
      requested_by: { id: ctx.user.id, name: ctx.user.name },
      requested_at: new Date().toISOString(),
      status: 'pending',
    };
    db.addAccessRequest(request);
    auditAsStaff(ctx, ctx.schoolId, { action: 'ACCESS_REQUESTED', resource: `Permission: ${cap.label}`, details: `${ctx.user.name} (management) asked the school admin for permission: ${cap.label}.${request.reason ? ` Reason: ${request.reason}` : ''}` });
    for (const admin of db.getUsersBySchool(ctx.schoolId).filter((u) => u.role === 'SCHOOL_ADMIN')) {
      tell(ctx.schoolId, admin.id, 'access_request', `${ctx.user.name} needs your permission`, `Management asked to be allowed: ${cap.label}. ${cap.allows}`, '/admin/access-requests');
    }
    return NextResponse.json({ request });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send your request.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(schoolIdParam(req), { anyOf: ['SCHOOL_ADMIN'] });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    const grants = new Set(school.management_grants ?? []);
    const who = { id: ctx.user.id, name: ctx.user.name };

    if (body.revoke !== undefined) {
      if (!isCapabilityId(body.revoke)) return NextResponse.json({ error: 'Unknown permission.' }, { status: 400 });
      grants.delete(body.revoke);
      db.updateSchool(ctx.schoolId, { management_grants: [...grants] });
      auditAsStaff(ctx, ctx.schoolId, { action: 'ACCESS_REVOKED', resource: `Permission: ${capabilityOf(body.revoke)!.label}`, details: `${ctx.user.name} took back management's permission: ${capabilityOf(body.revoke)!.label}.` });
      return NextResponse.json({ granted: [...grants] });
    }

    const request = typeof body.id === 'string' ? db.getAccessRequest(body.id) : undefined;
    if (!request || request.school_id !== ctx.schoolId) return NextResponse.json({ error: 'Request not found.' }, { status: 404 });
    if (request.status !== 'pending') return NextResponse.json({ error: 'This request was already decided.' }, { status: 409 });
    if (body.decision !== 'approve' && body.decision !== 'decline') return NextResponse.json({ error: 'Approve or decline.' }, { status: 400 });
    const cap = capabilityOf(request.capability);
    const approve = body.decision === 'approve';

    db.updateAccessRequest(request.id, { status: approve ? 'approved' : 'declined', decided_by: who, decided_at: new Date().toISOString(), note: clean(body.note) || undefined });
    if (approve) {
      grants.add(request.capability);
      db.updateSchool(ctx.schoolId, { management_grants: [...grants] });
    }
    auditAsStaff(ctx, ctx.schoolId, {
      action: approve ? 'ACCESS_GRANTED' : 'ACCESS_DECLINED',
      resource: `Permission: ${cap?.label ?? request.capability}`,
      details: `${ctx.user.name} ${approve ? 'allowed' : 'declined'} management's request: ${cap?.label ?? request.capability}.`,
    });
    tell(ctx.schoolId, request.requested_by.id, 'access_decided', approve ? 'Your request was approved' : 'Your request was declined',
      `${ctx.user.name} ${approve ? 'allowed you to' : 'did not allow you to'} use: ${cap?.label ?? request.capability}.${body.note ? ` "${clean(body.note)}"` : ''}`, '/admin/access-requests');
    return NextResponse.json({ request: db.getAccessRequest(request.id), granted: [...grants] });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save your decision.' }, { status: 500 });
  }
}
