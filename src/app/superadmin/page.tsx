'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Shield, Building2, Plus, FileText, Trash2, LifeBuoy } from 'lucide-react';
import { enterSupportMode } from '@/lib/supportMode';
import { SEAT_TYPES, seatLimitsOf } from '@/lib/seats';
import SupportInbox from '@/components/admin/SupportInbox';
import CallBillingAdmin from '@/components/admin/callSpend/CallBillingAdmin';
import CallEngineSwitch from '@/components/admin/CallEngineSwitch';
import { School, SchoolBilling, AuditLogEntry, DeletionRequest } from '@/lib/types';
import { workspaceBlockReason } from '@/lib/schoolStatus';

function PlanControls({ school, onActivate }: {
  school: School;
  onActivate: (school: School, plan: SchoolBilling['plan'], months: number, note: string) => void;
}) {
  const [plan, setPlan] = useState<SchoolBilling['plan']>('trial');
  const [months, setMonths] = useState(12);
  const [note, setNote] = useState('');
  const field = 'px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={plan} onChange={e => setPlan(e.target.value as SchoolBilling['plan'])} className={field}>
        <option value="trial">Trial (14 days)</option>
        <option value="starter">Starter</option>
        <option value="growth">Growth</option>
        <option value="complimentary">Complimentary</option>
      </select>
      {plan !== 'trial' && (
        <label className="flex items-center gap-1 text-slate-600">
          <input type="number" min={0} max={60} value={months} onChange={e => setMonths(Number(e.target.value))} className={`${field} w-16`} />
          months
        </label>
      )}
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Payment ref / note" className={`${field} w-full sm:w-40`} />
      <button
        type="button"
        onClick={() => onActivate(school, plan, months, note)}
        className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 text-white cursor-pointer hover:bg-emerald-700"
      >
        {school.status === 'active' ? 'Update plan' : 'Approve & activate'}
      </button>
    </div>
  );
}

/** The platform owner's per-school team seats: how many admins, principals, subject heads, recruiters and management. */
function SeatControls({ school, onSaved }: { school: School; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, number>>(() => seatLimitsOf(school));
  const [saving, setSaving] = useState(false);
  const current = seatLimitsOf(school);
  const total = Object.values(current).reduce((a, b) => a + b, 0);
  const field = 'w-16 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800';

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/schools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: school.id, updates: { seat_limits: values } })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save the seats');
      setOpen(false);
      onSaved();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not save the seats');
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { setValues(seatLimitsOf(school)); setOpen(true); }}
        className="px-3.5 py-1.5 rounded-xl text-xs font-bold border border-slate-300 text-slate-700 cursor-pointer hover:bg-slate-50"
        title={SEAT_TYPES.map((t) => `${t.label}: ${current[t.level]}`).join(', ')}
      >
        Team seats ({total})
      </button>
    );
  }
  return (
    <div className="w-full flex flex-wrap items-end gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
      {SEAT_TYPES.map((t) => (
        <label key={t.level} className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
          {t.label}
          <input
            type="number"
            min={t.level === 'SCHOOL_ADMIN' ? 1 : 0}
            max={100}
            value={values[t.level]}
            onChange={(e) => setValues((v) => ({ ...v, [t.level]: Number(e.target.value) }))}
            className={field}
          />
        </label>
      ))}
      <button type="button" onClick={save} disabled={saving} className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white cursor-pointer hover:bg-indigo-700 disabled:opacity-50">
        {saving ? 'Saving…' : 'Save seats'}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 cursor-pointer hover:bg-slate-100">
        Cancel
      </button>
    </div>
  );
}

function billingLabel(school: School): string {
  const b = school.billing;
  if (!b) return 'No plan record (open)';
  const until = b.valid_until ? ` until ${new Date(b.valid_until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
  return b.plan === 'none' ? 'No plan yet' : `${b.plan}${until}`;
}

export default function SuperAdminPage() {
  const [schools, setSchools] = useState<School[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<DeletionRequest[]>([]);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [teacherStats, setTeacherStats] = useState<{ total: number; last_7_days: number; last_30_days: number } | null>(null);

  // New School Form State
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newSchoolCode, setNewSchoolCode] = useState('');

  useEffect(() => {
    fetchSuperAdminData();
  }, []);

  const fetchSuperAdminData = async () => {
    try {
      const [schRes, auditRes, delRes] = await Promise.all([
        fetch('/api/schools'),
        fetch('/api/audit-logs'),
        fetch('/api/account/delete-request')
      ]);
      const schData = await schRes.json();
      const auditData = await auditRes.json();
      const delData = await delRes.json();

      if (schData.schools) setSchools(schData.schools);
      if (auditData.auditLogs) setAuditLogs(auditData.auditLogs);
      if (delData.requests) setDeletionRequests(delData.requests);
      // Not part of the main load: if it fails the card is simply left out.
      fetch('/api/superadmin/teacher-accounts').then((r) => (r.ok ? r.json() : null)).then((d) => setTeacherStats(d?.stats ?? null)).catch(() => {});
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const setSchoolStatus = async (schoolId: string, name: string, status: 'active' | 'suspended') => {
    const verb = status === 'active' ? 'Approve' : 'Suspend';
    if (!window.confirm(`${verb} "${name}"?${status === 'active' ? ' It can then use AI scoring, WhatsApp and public applications.' : ' Its AI features, messaging and public applications will stop.'}`)) return;
    try {
      const res = await fetch('/api/schools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: schoolId, updates: { status } })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not change the school status');
      await fetchSuperAdminData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not change the school status');
    }
  };

  // Approves the school and records what it has paid for in one step. A
  // school only gets in once the platform owner has received payment.
  const activatePlan = async (school: School, plan: SchoolBilling['plan'], months: number, note: string) => {
    const days = plan === 'trial' ? 14 : Math.round(months * 30.44);
    const validUntil = plan === 'complimentary' && !months
      ? undefined
      : new Date(Date.now() + days * 86_400_000).toISOString();
    const summary = plan === 'trial' ? '14-day trial' : `${plan} plan${months ? ` for ${months} month(s)` : ' with no end date'}`;
    if (!window.confirm(`Activate "${school.name}" on the ${summary}?`)) return;
    try {
      const res = await fetch('/api/schools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: school.id,
          updates: {
            status: 'active',
            billing: { plan, valid_until: validUntil, note: note.trim() || undefined, updated_at: new Date().toISOString() }
          }
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not set the plan');
      await fetchSuperAdminData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not set the plan');
    }
  };

  const confirmDeletion = async (requestId: string, candidateId: string, email: string) => {
    if (!window.confirm(`Permanently delete this candidate's application (${email})? This removes their record, stage results, recordings, resume, and message history. This cannot be undone.`)) {
      return;
    }
    setConfirmingId(candidateId);
    try {
      const res = await fetch('/api/account/delete-request/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: requestId, candidate_id: candidateId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      fetchSuperAdminData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to fulfil deletion request');
    } finally {
      setConfirmingId(null);
    }
  };

  // Support mode: open this school's own hiring dashboard, recorded in its activity log.
  const openWorkspace = async (school: School) => {
    if (!window.confirm(`Open ${school.name}'s workspace in support mode? This is recorded in the school's activity log, and anything you change there is done as Edcruiter support.`)) return;
    setOpeningId(school.id);
    try {
      await enterSupportMode(school.id);
      window.location.href = '/admin';
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not open the workspace');
      setOpeningId(null);
    }
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSchoolName || !newSchoolCode) return;

    try {
      const res = await fetch('/api/schools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newSchoolName,
          code: newSchoolCode,
          branches: [
            { id: 'b1', name: 'Main Campus', code: `${newSchoolCode}-MAIN`, location: 'City Center' }
          ]
        })
      });
      const data = await res.json();
      if (data.school) {
        setNewSchoolName('');
        setNewSchoolCode('');
        fetchSuperAdminData();
      }
    } catch (err) {
      alert('Failed to onboard school');
    }
  };

  if (loading) {
    return <div className="p-12 text-center text-slate-500 font-medium">Loading platform administration...</div>;
  }

  return (
    <div className="space-y-8">
      {/* Platform Admin Banner */}
      <div className="glass-card rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-xl shadow-indigo-500/5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="w-6 h-6 text-indigo-600" />
            <h1 className="text-2xl font-extrabold text-slate-900">Platform Super Admin Portal</h1>
          </div>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Manage multi-tenant school onboarding, billing statuses, and platform-wide security audit trails.
          </p>
        </div>

        <Link href="/superadmin/fairs" className="px-4 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-700">
          Hiring fairs
        </Link>
        <Link href="/superadmin/network" className="px-4 py-2.5 rounded-xl text-sm font-bold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50">
          Teacher network
        </Link>

        {/* Support mode lives on each school below: "Open workspace". */}
        <div className="flex items-start gap-2.5 bg-amber-50 p-3.5 rounded-2xl border border-amber-200 max-w-sm">
          <LifeBuoy className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="text-[11px] text-amber-900 font-medium">
            <strong className="block font-bold">Support mode</strong>
            You see no school&apos;s candidates by default. Use <strong>Open workspace</strong> on a school to work inside its dashboard; each visit is logged in that school&apos;s activity.
          </p>
        </div>
      </div>

      {teacherStats && (
        <div className="glass-card rounded-3xl p-4 sm:p-6 border border-slate-200/80 shadow-sm">
          <h2 className="text-sm font-extrabold text-slate-900 mb-3">Teacher accounts on Edcruiter</h2>
          <div className="grid grid-cols-3 gap-3 text-center">
            {([['Total', teacherStats.total], ['Created in the last 7 days', teacherStats.last_7_days], ['Created in the last 30 days', teacherStats.last_30_days]] as const).map(([label, n]) => (
              <div key={label} className="rounded-2xl bg-white border border-slate-200 p-4">
                <div className="text-2xl sm:text-3xl font-black font-mono text-indigo-600">{n}</div>
                <div className="text-[11px] text-slate-500 font-medium mt-1">{label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Onboard New School Tenant */}
      <div className="glass-card rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <Building2 className="w-5 h-5 text-indigo-600" /> Onboard New School Tenant
        </h2>

        <form onSubmit={handleCreateSchool} className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-medium">
          <input
            type="text"
            required
            placeholder="School Name (e.g. Oakridge International)"
            value={newSchoolName}
            onChange={e => setNewSchoolName(e.target.value)}
            className="p-3 rounded-xl border border-slate-200 bg-white"
          />
          <input
            type="text"
            required
            placeholder="Short Code (e.g. OAK)"
            value={newSchoolCode}
            onChange={e => setNewSchoolCode(e.target.value)}
            className="p-3 rounded-xl border border-slate-200 bg-white"
          />
          <button
            type="submit"
            className="gradient-btn py-3 font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-md"
          >
            <Plus className="w-4 h-4" /> Onboard Tenant
          </button>
        </form>
      </div>

      {/* Tenants Table */}
      <div className="glass-card rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900">
          Tenant Schools ({schools.length})
          {schools.filter(sc => sc.status === 'onboarding').length > 0 && (
            <span className="ml-3 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
              {schools.filter(sc => sc.status === 'onboarding').length} waiting for approval
            </span>
          )}
        </h2>
        <div className="divide-y divide-slate-100">
          {schools.map(sch => (
            <div key={sch.id} className="py-4 flex flex-wrap items-center justify-between gap-4 text-xs font-medium">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h4 className="font-extrabold text-slate-900 text-sm">{sch.name}</h4>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-indigo-50 text-indigo-700 font-mono font-bold border border-indigo-200">
                    {sch.code}
                  </span>
                </div>
                <p className="text-slate-500">{sch.primary_contact.name} • {sch.primary_contact.email}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
                <span className={`px-3 py-1 rounded-full text-xs font-bold border ${
                  sch.status === 'active' ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : sch.status === 'suspended' ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : 'bg-amber-50 text-amber-800 border-amber-300'
                }`}>
                  {sch.status === 'onboarding' ? 'WAITING FOR APPROVAL' : sch.status.toUpperCase()}
                </span>
                <span className={`px-3 py-1 rounded-full text-xs font-bold border ${
                  workspaceBlockReason(sch) ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}>
                  Plan: {billingLabel(sch)}
                </span>
                <span className="text-slate-600 font-semibold">{sch.branches.length} Campuses</span>
                <PlanControls school={sch} onActivate={activatePlan} />
                <SeatControls school={sch} onSaved={fetchSuperAdminData} />
                <button
                  type="button"
                  onClick={() => openWorkspace(sch)}
                  disabled={openingId === sch.id}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-600 text-white cursor-pointer hover:bg-amber-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <LifeBuoy className="w-3.5 h-3.5" /> {openingId === sch.id ? 'Opening…' : 'Open workspace'}
                </button>
                {sch.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => setSchoolStatus(sch.id, sch.name, 'suspended')}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold border border-slate-300 text-slate-600 cursor-pointer hover:bg-slate-50"
                  >
                    Suspend
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Keyed so a newly added school appears in the billing list at once. */}
      <CallEngineSwitch />
      <CallBillingAdmin key={schools.length} />

      <SupportInbox />

      {/* Pending Right-to-Erasure Requests */}
      <div className="glass-card rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <Trash2 className="w-5 h-5 text-rose-600" /> Data Deletion Requests ({deletionRequests.length})
        </h2>
        <p className="text-xs text-slate-500">
          A candidate submitted these through the public &ldquo;Delete my data&rdquo; form. Each one is only a request —
          nothing is removed until you confirm it here, per matched application.
        </p>

        {deletionRequests.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No pending requests.</p>
        ) : (
          <div className="space-y-3">
            {deletionRequests.map((req) => (
              <div key={req.id} className="p-3.5 bg-rose-50/60 rounded-xl border border-rose-200 space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-bold text-slate-900">{req.email}</span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Requested {new Date(req.requested_at).toLocaleString()}
                  </span>
                </div>
                {req.reason && <p className="text-[11px] text-slate-600 italic">&ldquo;{req.reason}&rdquo;</p>}
                <div className="space-y-1.5">
                  {req.matched_candidates.filter((m) => !m.fulfilled_at).map((m) => (
                    <div key={m.candidate_id} className="flex items-center justify-between gap-3 p-2 bg-white rounded-lg border border-rose-100 text-[11px]">
                      <span className="font-mono text-slate-600">{m.candidate_id} · {m.school_id}</span>
                      <button
                        onClick={() => confirmDeletion(req.id, m.candidate_id, req.email)}
                        disabled={confirmingId === m.candidate_id}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3 h-3" />
                        {confirmingId === m.candidate_id ? 'Deleting…' : 'Confirm & delete'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Platform-Wide Audit Log */}
      <div className="glass-card rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <FileText className="w-5 h-5 text-indigo-600" /> Platform Security Audit Trail
        </h2>

        <div className="space-y-2 text-xs font-medium">
          {auditLogs.map(log => (
            <div key={log.id} className="p-3.5 bg-slate-50/80 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1 sm:gap-4">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 font-bold text-slate-900">
                  <span>{log.action}</span>
                  <span className="text-slate-500 font-semibold">• {log.actor_name} ({log.actor_role})</span>
                </div>
                <p className="text-slate-600 text-[11px] break-words">{log.details}</p>
              </div>
              <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
                {new Date(log.timestamp).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
