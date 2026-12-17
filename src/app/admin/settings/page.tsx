'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, MapPin, Plus, Trash2 } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { MAX_RUBRIC_ITEMS, rubricFor } from '@/lib/roundReview';
import { Badge, Card, CardHeader, PageHeader, SaveBar, buttonClass, inputClass, selectClass } from '@/components/admin/ui';
import type { ReviewRound, RoleDef } from '@/lib/types';
import { accessOf } from '@/lib/permissions';
import { DEFAULT_SHORTLIST_BANDS, normalizeBands, type ShortlistBand } from '@/lib/shortlistBands';
import { reportSettingsOf } from '@/lib/teachingProfile';
import ScreeningCallSettingsCard from '@/components/admin/ScreeningCallSettingsCard';
import GoogleMeetCard from '@/components/admin/GoogleMeetCard';
import NotRespondingRuleCard from '@/components/admin/NotRespondingRuleCard';
import SchoolLogoCard from '@/components/admin/SchoolLogoCard';
import { MODE_LABELS, modeOf, type BackgroundCheckMode } from '@/lib/backgroundCheck';
import OfferEmailCard from '@/components/admin/OfferEmailCard';

const BAND_STYLE: Record<ShortlistBand['tone'], { box: string; name: string }> = {
  danger: { box: 'border-rose-200 bg-rose-50/60', name: 'Needs work' },
  warning: { box: 'border-amber-200 bg-amber-50/60', name: 'Borderline' },
  success: { box: 'border-emerald-200 bg-emerald-50/60', name: 'Strong' },
};

/** Returns a plain-language problem with the bands, or null when they are fine. */
function bandProblem(bands: ShortlistBand[]): string | null {
  for (const b of bands) {
    if (!Number.isFinite(b.min) || !Number.isFinite(b.max) || b.min < 0 || b.max > 100) return 'Scores must be between 0 and 100.';
    if (b.min > b.max) return 'In each colour, the first number must not be higher than the second.';
  }
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].min <= sorted[i - 1].max) return 'The colours must not overlap.';
  }
  return null;
}

interface Level { level: RoleDef['level']; label: string; help: string }

/** The school's own role names. Each one sits on one of the five seat types (seats.ts). */
function RolesCard() {
  const { schoolId, toast } = useAdmin();
  const [roles, setRoles] = useState<RoleDef[] | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [max, setMax] = useState(25);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/roles?school_id=${schoolId}`);
        const data = await res.json();
        if (cancelled || !res.ok) return;
        setRoles(data.roles);
        setLevels(data.levels);
        setMax(data.max);
      } catch { /* the card stays empty */ }
    })();
    return () => { cancelled = true; };
  }, [schoolId]);

  const update = (id: string, patch: Partial<RoleDef>) => {
    setRoles((rs) => (rs ? rs.map((r) => (r.id === id ? { ...r, ...patch } : r)) : rs));
    setDirty(true);
  };
  const add = () => {
    setRoles((rs) => [...(rs ?? []), { id: `new_${Date.now()}`, name: '', level: 'REPORTING_MANAGER' }]);
    setDirty(true);
  };
  const remove = (id: string) => {
    setRoles((rs) => (rs ? rs.filter((r) => r.id !== id) : rs));
    setDirty(true);
  };

  const save = async () => {
    if (!roles) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/roles?school_id=${schoolId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // A role added here has a temporary id; the server gives it a real one.
        body: JSON.stringify({ roles: roles.map((r) => (r.id.startsWith('new_') ? { name: r.name, level: r.level } : r)) }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not save the roles.', 'error');
        return;
      }
      setRoles(data.roles);
      setDirty(false);
      toast('Role names saved.', 'success');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Role names"
        description="Names only, not people. Give roles your school's own names, such as Maths Coordinator or Vice Principal, and choose which seat each one uses. How many people you can have of each seat is shown on the Team page."
      />
      {!roles ? (
        <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
      ) : (
        <div className="space-y-3">
          {roles.map((r) => (
            <div key={r.id} className="grid grid-cols-1 sm:grid-cols-[1fr_16rem_auto] gap-2 items-center">
              <input
                value={r.name}
                onChange={(e) => update(r.id, { name: e.target.value })}
                placeholder="e.g. Science HOD"
                aria-label="Role name"
                maxLength={40}
                className={inputClass}
              />
              <select
                value={r.level}
                onChange={(e) => update(r.id, { level: e.target.value as RoleDef['level'] })}
                aria-label="Seat type"
                className={`${selectClass} w-full`}
              >
                {levels.map((l) => <option key={l.level} value={l.level}>{l.label}</option>)}
              </select>
              <button type="button" onClick={() => remove(r.id)} aria-label={`Remove ${r.name || 'role'}`} className={buttonClass('ghost', 'sm')}>
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button type="button" onClick={add} disabled={roles.length >= max} className={buttonClass('secondary', 'sm')}>
              <Plus className="w-4 h-4" /> Add a role
            </button>
            <p className="text-sm text-slate-500">{roles.length} of {max} role names (names, not people)</p>
          </div>
          <p className="text-sm text-slate-500">
            {levels.map((l) => (
              <span key={l.level} className="block"><strong className="text-slate-700">{l.label}:</strong> {l.help}</span>
            ))}
          </p>
          <SaveBar onSave={save} saving={saving} dirty={dirty} />
        </div>
      )}
    </Card>
  );
}

/**
 * The review rounds after the shortlist: their names, their order, and which
 * roles give the yes or no in each. The last round is the final decision.
 */
function RoundsCard() {
  const { schoolId, toast } = useAdmin();
  const [rounds, setRounds] = useState<ReviewRound[] | null>(null);
  // The school's standard flow, each campus's own flow, and which one is open for editing ('' is the standard flow).
  const [baseRounds, setBaseRounds] = useState<ReviewRound[]>([]);
  const [branchRounds, setBranchRounds] = useState<Record<string, ReviewRound[]>>({});
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [scope, setScope] = useState('');
  const [roles, setRoles] = useState<RoleDef[]>([]);
  const [max, setMax] = useState(6);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/review-rounds?school_id=${schoolId}`);
        const data = await res.json();
        if (cancelled || !res.ok) return;
        setRounds(data.rounds);
        setBaseRounds(data.rounds);
        setBranchRounds(data.branch_rounds ?? {});
        setBranches(data.branches ?? []);
        setRoles(data.roles);
        setMax(data.max);
      } catch { /* the card stays empty */ }
    })();
    return () => { cancelled = true; };
  }, [schoolId]);

  const reviewerRoles = roles.filter((r) => accessOf(r.level) === 'reviewer');

  const change = (next: ReviewRound[]) => { setRounds(next); setDirty(true); };
  const update = (id: string, patch: Partial<ReviewRound>) => rounds && change(rounds.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const toggleRole = (round: ReviewRound, roleId: string) =>
    update(round.id, { role_ids: round.role_ids.includes(roleId) ? round.role_ids.filter((x) => x !== roleId) : [...round.role_ids, roleId] });
  // What the reviewer rates in a round. Until the admin edits it, the ready-made list for the round is used.
  const setRubric = (round: ReviewRound, items: { key: string; label: string }[] | undefined) => update(round.id, { rubric: items });
  const editRubric = (round: ReviewRound, at: number, label: string) =>
    setRubric(round, rubricFor(round).map((it, i) => (i === at ? { ...it, label } : it)));
  const move = (index: number, by: -1 | 1) => {
    if (!rounds) return;
    const next = [...rounds];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    change(next);
  };

  const campusName = branches.find((b) => b.id === scope)?.name;
  const ownFlow = !!scope && !!branchRounds[scope]?.length;

  const pickScope = (next: string) => {
    if (dirty && !window.confirm('You have unsaved changes to these rounds. Switch anyway?')) return;
    setScope(next);
    setRounds((next ? branchRounds[next] : undefined)?.map((r) => ({ ...r })) ?? baseRounds.map((r) => ({ ...r })));
    setDirty(false);
  };

  const followStandard = async () => {
    if (!scope || !window.confirm(`${campusName} will follow the school's standard review rounds. Teachers already part-way through keep the rounds they have cleared.`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/review-rounds?school_id=${schoolId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_id: scope, reset: true }),
      });
      const data = await res.json();
      if (!res.ok) { toast(data.error || 'Could not save.', 'error'); return; }
      setBranchRounds(data.branch_rounds ?? {});
      setRounds(baseRounds.map((r) => ({ ...r })));
      setDirty(false);
      toast(`${campusName} follows the standard rounds.`, 'success');
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!rounds) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/review-rounds?school_id=${schoolId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // A round added here has a temporary id; the server gives it a real one.
        body: JSON.stringify({ ...(scope ? { branch_id: scope } : {}), rounds: rounds.map((r) => (r.id.startsWith('new_') ? { name: r.name, role_ids: r.role_ids, rubric: r.rubric } : r)) }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not save the review rounds.', 'error');
        return;
      }
      setRounds(data.rounds);
      if (scope) setBranchRounds(data.branch_rounds ?? {});
      else setBaseRounds(data.rounds);
      setDirty(false);
      toast(scope ? `Review rounds for ${campusName} saved.` : 'Review rounds saved.', 'success');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Review rounds"
        description="After HR shortlists a teacher, they go through these rounds in order. Add, remove or reorder rounds, and tick who gives the yes or no in each. Skip a round by removing it. The last round is the final decision."
      />
      {branches.length > 1 && (
        <div className="mb-4 space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="rounds-scope">These rounds apply to</label>
          <div className="flex flex-wrap items-center gap-2">
            <select id="rounds-scope" value={scope} onChange={(e) => pickScope(e.target.value)} className={selectClass}>
              <option value="">Every campus (the standard flow)</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{branchRounds[b.id]?.length ? ' (own flow)' : ''}</option>)}
            </select>
            {ownFlow && <button type="button" onClick={() => void followStandard()} disabled={saving} className={buttonClass('ghost', 'sm')}>Use the standard flow here</button>}
          </div>
          <p className="text-sm text-slate-500">
            {scope
              ? ownFlow
                ? `Teachers who applied to ${campusName} follow this flow.`
                : `${campusName} follows the standard flow. Change and save here to give it its own.`
              : 'Campuses without their own flow follow this one.'}
          </p>
        </div>
      )}
      {!rounds ? (
        <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
      ) : (
        <div className="space-y-3">
          {reviewerRoles.length === 0 && (
            <p className="text-sm text-amber-700">No role has reviewer access yet. Add one under Role names first.</p>
          )}
          {rounds.map((r, i) => (
            <div key={r.id} className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-7 h-7 rounded-full bg-indigo-50 text-indigo-700 text-sm font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                <input
                  value={r.name}
                  onChange={(e) => update(r.id, { name: e.target.value })}
                  placeholder="e.g. Subject lead"
                  aria-label={`Round ${i + 1} name`}
                  maxLength={40}
                  className={`${inputClass} flex-1 min-w-[10rem]`}
                />
                <div className="flex gap-1">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move earlier" className={buttonClass('ghost', 'sm')}>↑</button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rounds.length - 1} aria-label="Move later" className={buttonClass('ghost', 'sm')}>↓</button>
                  <button type="button" onClick={() => change(rounds.filter((x) => x.id !== r.id))} disabled={rounds.length === 1} aria-label={`Remove ${r.name || 'round'}`} className={buttonClass('ghost', 'sm')}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <fieldset>
                <legend className="text-sm text-slate-500 mb-1.5">
                  Who gives the yes or no{i === rounds.length - 1 ? ' (final decision)' : ''}:
                </legend>
                <div className="flex flex-wrap gap-2">
                  {reviewerRoles.map((role) => (
                    <label key={role.id} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${r.role_ids.includes(role.id) ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600'}`}>
                      <input type="checkbox" checked={r.role_ids.includes(role.id)} onChange={() => toggleRole(r, role.id)} className="accent-indigo-600" />
                      {role.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <details className="rounded-lg border border-slate-200 bg-slate-50">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700">
                  What the reviewer rates ({rubricFor(r).length}) {r.rubric?.length ? <span className="text-indigo-700">· your own list</span> : <span className="text-slate-400">· ready-made list</span>}
                </summary>
                <div className="px-3 pb-3 space-y-2">
                  <p className="text-sm text-slate-500">The reviewer gives each one from 1 to 5 stars, then approves or does not approve this teacher. HR reads it and decides.</p>
                  {rubricFor(r).map((it, at) => (
                    <div key={`${it.key}-${at}`} className="flex items-center gap-2">
                      <input value={it.label} onChange={(e) => editRubric(r, at, e.target.value)} maxLength={80} aria-label={`${r.name || 'Round'} item ${at + 1}`} className={`${inputClass} flex-1`} />
                      <button type="button" onClick={() => setRubric(r, rubricFor(r).filter((_, i) => i !== at))} disabled={rubricFor(r).length <= 1} aria-label={`Remove ${it.label}`} className={buttonClass('ghost', 'sm')}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setRubric(r, [...rubricFor(r), { key: `item_${Date.now().toString(36)}`, label: '' }])} disabled={rubricFor(r).length >= MAX_RUBRIC_ITEMS} className={buttonClass('secondary', 'sm')}>
                      <Plus className="w-4 h-4" /> Add something to rate
                    </button>
                    {r.rubric?.length ? <button type="button" onClick={() => setRubric(r, undefined)} className={buttonClass('ghost', 'sm')}>Use the ready-made list</button> : null}
                  </div>
                </div>
              </details>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => change([...rounds, { id: `new_${Date.now()}`, name: '', role_ids: [] }])}
              disabled={rounds.length >= max}
              className={buttonClass('secondary', 'sm')}
            >
              <Plus className="w-4 h-4" /> Add a round
            </button>
            <p className="text-sm text-slate-500">{rounds.length} of {max} rounds</p>
          </div>
          <p className="text-sm text-slate-500">The school admin can always give the yes or no in any round. Teachers already part-way through keep the rounds they have cleared.</p>
          <SaveBar onSave={save} saving={saving} dirty={dirty} />
        </div>
      )}
    </Card>
  );
}

export default function SettingsPage() {
  const { school, schoolId, setSchool, toast } = useAdmin();

  // Edits are kept until saved; nothing is copied from the school into state in an effect.
  const [draft, setDraft] = useState<ShortlistBand[] | null>(null);
  const bands = draft ?? normalizeBands(school?.shortlist_bands);
  const [savingBands, setSavingBands] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [savingReq, setSavingReq] = useState(false);
  const report = reportSettingsOf(school?.report_settings);

  const save = async (updates: Record<string, unknown>) => {
    const res = await fetch('/api/schools', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: school?.id || schoolId, updates }),
    });
    const data = await res.json();
    if (!res.ok || !data.school) throw new Error(data.error || 'Could not save');
    setSchool(data.school);
  };

  const saveBands = async () => {
    const problem = bandProblem(bands);
    if (problem) {
      toast(problem, 'error');
      return;
    }
    setSavingBands(true);
    try {
      await save({ shortlist_bands: normalizeBands(bands) });
      setDraft(null);
      toast('Score colours saved.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      setSavingBands(false);
    }
  };

  const saveReport = async (next: { delivery: boolean; appearance: boolean }) => {
    setSavingReport(true);
    try {
      await save({ report_settings: { delivery_observations: next.delivery, appearance_observations: next.appearance } });
      toast('Report settings saved.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      setSavingReport(false);
    }
  };

  const [savingBg, setSavingBg] = useState(false);
  const saveBackgroundMode = async (mode: BackgroundCheckMode) => {
    setSavingBg(true);
    try {
      await save({ background_check_mode: mode });
      toast('Background verification setting saved.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      setSavingBg(false);
    }
  };

  const saveRequirements = async (next: { require_bed?: boolean; require_masters?: boolean }) => {
    setSavingReq(true);
    try {
      await save({ hiring_requirements: next });
      toast('CV requirements saved.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      setSavingReq(false);
    }
  };

  const setBand = (key: ShortlistBand['key'], field: 'min' | 'max', value: string) =>
    setDraft(bands.map((b) => (b.key === key ? { ...b, [field]: value === '' ? NaN : Number(value) } : b)));

  const dirty = draft !== null;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Settings" description="How your school’s reports and scores look." />

      <Card>
        <CardHeader title="Your school" description="Set when your school was created." />
        <div className="flex items-center gap-3 mb-4">
          <span className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Building2 className="w-5 h-5" /></span>
          <div>
            <p className="font-semibold text-slate-900">{school?.name || 'Your school'}</p>
            <p className="text-sm text-slate-500">{school?.curricula?.length ? school.curricula.join(' · ') : 'No boards listed'}</p>
          </div>
        </div>
        {school?.branches?.length ? (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {school.branches.map((b) => (
              <li key={b.id} className="flex items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="font-medium text-slate-800">{b.name}</span>
                {b.location && <span className="text-slate-500 truncate">· {b.location}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No campuses are set up yet.</p>
        )}
        <p className="mt-4 text-sm text-slate-500">
          Need to change a campus or board? Write to{' '}
          <a href="mailto:edcruiterofficial@gmail.com" className="font-semibold text-indigo-600 hover:underline">edcruiterofficial@gmail.com</a>.
        </p>
      </Card>

      <Card>
        <CardHeader
          title="Score colours"
          description="Candidates are shown in a colour by their AI score. Set where each colour starts and ends."
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {bands.map((b) => (
            <div key={b.key} className={`rounded-xl border p-4 space-y-3 ${BAND_STYLE[b.tone].box}`}>
              <div className="flex items-center justify-between gap-2">
                <Badge tone={b.tone === 'danger' ? 'rose' : b.tone === 'warning' ? 'amber' : 'emerald'}>{BAND_STYLE[b.tone].name}</Badge>
              </div>
              <div className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="number" min={0} max={100} aria-label={`${BAND_STYLE[b.tone].name} from`}
                  value={Number.isFinite(b.min) ? b.min : ''}
                  onChange={(e) => setBand(b.key, 'min', e.target.value)}
                  className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-900"
                />
                <span>to</span>
                <input
                  type="number" min={0} max={100} aria-label={`${BAND_STYLE[b.tone].name} to`}
                  value={Number.isFinite(b.max) ? b.max : ''}
                  onChange={(e) => setBand(b.key, 'max', e.target.value)}
                  className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-900"
                />
              </div>
            </div>
          ))}
        </div>
        <SaveBar onSave={saveBands} saving={savingBands} dirty={dirty}>
          <button type="button" onClick={() => setDraft(DEFAULT_SHORTLIST_BANDS.map((b) => ({ ...b })))} className={buttonClass('secondary', 'sm')}>Use the standard</button>
          {dirty && <button type="button" onClick={() => setDraft(null)} className={buttonClass('ghost', 'sm')}>Undo</button>}
        </SaveBar>
      </Card>

      <Card>
        <CardHeader
          title="What a CV must show"
          description="Choose whether a B.Ed or a master’s degree is mandatory. When it is not, a teacher without it is still read on their subject and experience, and the report only notes it."
        />
        <div className="space-y-4">
          {([
            ['require_bed', 'B.Ed (teacher training) is mandatory', 'A CV without a B.Ed, D.El.Ed or similar is marked not eligible. Off by default.'],
            ['require_masters', 'A master’s degree is mandatory', 'A CV without a master’s degree is marked not eligible. Off by default: it is open to anyone, with or without one.'],
          ] as const).map(([key, title, help]) => (
            <label key={key} className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={school?.hiring_requirements?.[key] === true}
                disabled={savingReq}
                onChange={(e) => void saveRequirements({ ...school?.hiring_requirements, [key]: e.target.checked })}
                className="mt-1 w-4 h-4 accent-indigo-600"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{title}</span>
                <span className="block text-sm text-slate-500">{help}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-500">This applies to CVs read from now on. Open a candidate and press re-analyse to read an earlier CV again.</p>
      </Card>

      <Card>
        <CardHeader
          title="Background verification"
          description="HR ticks a checklist (identity, certificates, references, address, police verification if you want it) and records the teacher’s consent. Choose when it must be finished. Off by default."
        />
        <select
          className={selectClass}
          value={modeOf(school)}
          disabled={savingBg}
          onChange={(e) => void saveBackgroundMode(e.target.value as BackgroundCheckMode)}
        >
          {(Object.keys(MODE_LABELS) as BackgroundCheckMode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
        </select>
        <p className="mt-3 text-sm text-slate-400">Please confirm the wording and what you may check with your lawyer.</p>
      </Card>

      <Card>
        <CardHeader
          title="Candidate reports"
          description="Choose which video impressions appear in each candidate’s report. They are indicative only and never change the overall score."
        />
        <div className="space-y-4">
          {([
            ['delivery', 'Delivery on video', 'Eye contact, body language, facial expression, energy and voice. On by default.'],
            ['appearance', 'Presentation on video', 'Attire and grooming (neat and classroom-suitable). Religious and cultural dress is never marked down. Off by default.'],
          ] as const).map(([key, title, help]) => (
            <label key={key} className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={report[key]}
                disabled={savingReport}
                onChange={(e) => void saveReport({ ...report, [key]: e.target.checked })}
                className="mt-1 w-4 h-4 accent-indigo-600"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{title}</span>
                <span className="block text-sm text-slate-500">{help}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-400">Applies to profiles written from now on. Use Refresh on a candidate to rewrite an existing one.</p>
      </Card>

      <ScreeningCallSettingsCard />

      <NotRespondingRuleCard />

      <SchoolLogoCard />

      <OfferEmailCard />

      <RolesCard />

      <RoundsCard />

      <GoogleMeetCard />

      <Card>
        <CardHeader title="More" />
        <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm font-medium">
          {[
            { href: '/admin/team', label: 'Your team' },
            { href: '/admin/policies', label: 'School policies' },
            { href: '/admin/whatsapp', label: 'WhatsApp number' },
          ].map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="block rounded-xl border border-slate-200 px-4 py-3 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 transition-colors">
                {l.label} →
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
