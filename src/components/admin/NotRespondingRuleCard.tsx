'use client';

import React, { useState } from 'react';
import { useAdmin } from './adminContext';
import { Card, CardHeader, buttonClass, inputClass } from './ui';
import { MAX_RULE_CALLS, MAX_RULE_DAYS, ruleOf } from '@/lib/notResponding';
import { isAdmin } from '@/lib/permissions';
import type { NotRespondingRule } from '@/lib/types';

/**
 * Settings: when to suggest candidates for "Not responding". Suggestions only:
 * HR confirms each one on the Candidates page. The school admin edits; others read.
 */
export default function NotRespondingRuleCard() {
  const { school, schoolId, setSchool, toast, user } = useAdmin();
  const canChange = isAdmin(user?.role);
  const saved = ruleOf(school?.not_responding_rule);
  // Edits are kept until saved.
  const [draft, setDraft] = useState<NotRespondingRule | null>(null);
  const rule = draft ?? saved;
  const [saving, setSaving] = useState(false);

  const patch = (p: Partial<NotRespondingRule>) => setDraft({ ...rule, ...p });

  const save = async () => {
    const next = ruleOf(rule);
    if (next.enabled && next.days_without_start === 0 && next.missed_calls === 0) {
      toast('Set at least one of the two numbers, or turn suggestions off.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/schools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: school?.id || schoolId, updates: { not_responding_rule: next } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.school) throw new Error(data.error || 'Could not save.');
      setSchool(data.school);
      setDraft(null);
      toast('Not responding suggestions saved.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const num = (value: number, max: number, onChange: (n: number) => void, label: string) => (
    <input
      type="number"
      min={0}
      max={max}
      value={Number.isFinite(value) ? value : ''}
      disabled={!canChange || !rule.enabled}
      onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
      aria-label={label}
      className={`${inputClass} w-20! inline-block mx-1.5 py-1.5! text-center`}
    />
  );

  return (
    <Card>
      <CardHeader
        title="Not responding suggestions"
        description="Point out candidates who seem to have gone quiet, so HR can move them out of the main list."
      />
      <div className="space-y-4">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={rule.enabled}
            disabled={!canChange}
            onChange={(e) => patch({ enabled: e.target.checked })}
            className="mt-1 w-4 h-4 accent-indigo-600"
          />
          <span className="block text-sm font-semibold text-slate-900">Suggest candidates who are not responding</span>
        </label>
        <div className={`space-y-3 text-sm text-slate-700 ${rule.enabled ? '' : 'opacity-60'}`}>
          <p>
            Suggest when invited and not started after
            {num(rule.days_without_start, MAX_RULE_DAYS, (n) => patch({ days_without_start: n }), 'Days after the invite')}
            days
          </p>
          <p>
            Suggest after
            {num(rule.missed_calls, MAX_RULE_CALLS, (n) => patch({ missed_calls: n }), 'Unanswered calls in a row')}
            unanswered calls in a row
          </p>
          <p className="text-xs text-slate-500">Set a number to 0 to not use that check.</p>
        </div>
        <p className="text-sm text-slate-500">Nothing is moved on its own. HR confirms each one.</p>
        {canChange ? (
          draft && (
            <div className="flex gap-2">
              <button type="button" disabled={saving} onClick={() => void save()} className={buttonClass('primary', 'sm')}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button type="button" disabled={saving} onClick={() => setDraft(null)} className={buttonClass('ghost', 'sm')}>Cancel</button>
            </div>
          )
        ) : (
          <p className="text-xs text-slate-400">Only the school admin can change this.</p>
        )}
      </div>
    </Card>
  );
}
