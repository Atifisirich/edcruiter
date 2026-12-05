'use client';

import React, { useState } from 'react';
import { Card, CardHeader, SaveBar, inputClass } from './ui';
import { useAdmin } from './adminContext';
import type { OfferEmailSetting } from '@/lib/types';

/**
 * Who offer letters emailed from Edcruiter come from: the HR person who sends
 * each one, or one school address. Set by the school admin.
 */
export default function OfferEmailCard() {
  const { school, schoolId, setSchool, toast, user } = useAdmin();
  const saved: OfferEmailSetting = school?.offer_email ?? { sender: 'hr_person' };
  const [draft, setDraft] = useState<OfferEmailSetting | null>(null);
  const [saving, setSaving] = useState(false);
  const form = draft ?? saved;
  const schoolName = school?.name || 'your school';
  const dirty = draft !== null && JSON.stringify({ ...draft, updated_at: 0, updated_by: 0 }) !== JSON.stringify({ ...saved, updated_at: 0, updated_by: 0 });

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/schools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: school?.id || schoolId, updates: { offer_email: form } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.school) { toast(data.error || 'Could not save.', 'error'); return; }
      setSchool(data.school);
      setDraft(null);
      toast('Offer email sender saved.', 'success');
    } catch {
      toast('Could not reach the server. Check your connection and try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const option = (value: OfferEmailSetting['sender'], title: string, example: string) => (
    <label className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer ${form.sender === value ? 'border-indigo-400 bg-indigo-50/50' : 'border-slate-200'}`}>
      <input type="radio" name="offer-sender" checked={form.sender === value} onChange={() => setDraft({ ...form, sender: value })} className="mt-1 h-4 w-4" />
      <span>
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="block text-sm text-slate-500">{example}</span>
      </span>
    </label>
  );

  const hrName = user?.name?.split(/\s+/)[0] || 'Priya';
  return (
    <Card>
      <div id="offer-emails" className="scroll-mt-24" />
      <CardHeader title="Offer letter emails" description="When HR emails an offer letter from Edcruiter, who should it come from, and where should the teacher's reply go?" />
      <div className="space-y-2.5">
        {option('hr_person', 'The HR person who sends it', `Shown as “${hrName} at ${schoolName}”. The teacher's reply goes to that person's own email.`)}
        {option('school_address', 'One school email address', `Shown as “${form.name || 'HR'} at ${schoolName}”. Every reply goes to the address you type.`)}
        {form.sender === 'school_address' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-7">
            <label className="block text-sm font-medium text-slate-700">Email for replies
              <input type="email" value={form.address ?? ''} maxLength={254} onChange={(e) => setDraft({ ...form, address: e.target.value })} placeholder="hr@yourschool.com" className={`${inputClass} mt-1`} />
            </label>
            <label className="block text-sm font-medium text-slate-700">Name shown (optional)
              <input value={form.name ?? ''} maxLength={30} onChange={(e) => setDraft({ ...form, name: e.target.value })} placeholder="HR team" className={`${inputClass} mt-1`} />
            </label>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        The email itself is sent from Edcruiter&apos;s address, because only checked addresses can send email. The teacher sees the name above, and pressing Reply writes to the email above.
      </p>
      <SaveBar onSave={() => void save()} saving={saving} dirty={dirty} />
    </Card>
  );
}
