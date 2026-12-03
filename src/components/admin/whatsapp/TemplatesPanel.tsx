'use client';

/**
 * The templates on the school's WhatsApp number, as Meta has them, and a form
 * to write a new one and send it to Meta for approval.
 */

import React, { useState } from 'react';
import { Loader2, Plus, RefreshCw } from 'lucide-react';
import { Badge, buttonClass, inputClass, selectClass } from '../ui';
import type { WaTemplate } from '@/lib/whatsappTemplates';

const TONE: Record<string, 'emerald' | 'amber' | 'rose' | 'slate'> = { APPROVED: 'emerald', PENDING: 'amber', REJECTED: 'rose', PAUSED: 'rose', DISABLED: 'rose' };

function countVars(text: string): number {
  let max = 0;
  for (const m of text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

export default function TemplatesPanel({ schoolId, templates, canCreate, error, onReload }: {
  schoolId: string;
  templates: WaTemplate[];
  canCreate: boolean;
  error?: string | null;
  onReload: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<'UTILITY' | 'MARKETING'>('UTILITY');
  const [language, setLanguage] = useState('en');
  const [body, setBody] = useState('');
  const [footer, setFooter] = useState('');
  const [examples, setExamples] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const vars = countVars(body);

  const addBlank = () => setBody((b) => `${b}{{${vars + 1}}}`);

  const submit = async () => {
    setBusy(true); setResult(null);
    try {
      const res = await fetch('/api/whatsapp/templates', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: schoolId, label, category, language, body, footer, examples: examples.slice(0, vars) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Meta did not accept the template.');
      setResult({ ok: true, text: `Sent to Meta as “${d.name}”. It shows as Pending until Meta approves it, usually within minutes, sometimes up to a day.` });
      setLabel(''); setBody(''); setFooter(''); setExamples([]);
      await onReload();
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : 'Meta did not accept the template.' });
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={async () => { setReloading(true); await onReload(); setReloading(false); }} className={buttonClass('secondary', 'sm')}>
          {reloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Check Meta again
        </button>
        {canCreate && <button type="button" onClick={() => setOpen((o) => !o)} className={buttonClass('primary', 'sm')}><Plus className="h-4 w-4" /> New template</button>}
        {!canCreate && <p className="text-xs text-slate-500">Your school sends from Edcruiter&apos;s shared number, whose templates every school shares. Connect your own number to add your own.</p>}
      </div>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">{error}</p>}

      {open && canCreate && (
        <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">Name
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. demo class reminder" className={`${inputClass} mt-1 w-full`} />
            </label>
            <label className="text-xs font-semibold text-slate-600">Kind
              <select value={category} onChange={(e) => setCategory(e.target.value as 'UTILITY' | 'MARKETING')} className={`${selectClass} mt-1 w-full`}>
                <option value="UTILITY">Update about their application (cheaper)</option>
                <option value="MARKETING">Promotion or job advert (costs more)</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Language
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className={`${selectClass} mt-1 w-full`}>
                <option value="en">English</option>
                <option value="en_US">English (US)</option>
                <option value="hi">Hindi</option>
                <option value="te">Telugu</option>
                <option value="ur">Urdu</option>
              </select>
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-600">Message
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} placeholder={'Hello {{1}}, your demo class at {{2}} is tomorrow at 10 am. Reply here if you have any questions.'} className={`${inputClass} mt-1 w-full`} />
          </label>
          <button type="button" onClick={addBlank} className={buttonClass('secondary', 'sm')}>Add a blank {`{{${vars + 1}}}`}</button>
          {vars > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {Array.from({ length: vars }, (_, i) => (
                <label key={i} className="text-xs font-semibold text-slate-600">Sample for {`{{${i + 1}}}`} (Meta needs one)
                  <input value={examples[i] ?? ''} onChange={(e) => setExamples((x) => { const n = [...x]; n[i] = e.target.value; return n; })} placeholder={i === 0 ? 'Priya' : ''} className={`${inputClass} mt-1 w-full`} />
                </label>
              ))}
            </div>
          )}
          <label className="block text-xs font-semibold text-slate-600">Footer (optional, up to 60 characters)
            <input value={footer} onChange={(e) => setFooter(e.target.value)} placeholder="Reply STOP to opt out" className={`${inputClass} mt-1 w-full`} />
          </label>
          <p className="text-xs text-slate-500">Meta&apos;s rules: don&apos;t start or end the message with a blank, and don&apos;t put two blanks side by side.</p>
          <button type="button" onClick={() => void submit()} disabled={busy || !label.trim() || !body.trim()} className={buttonClass('primary')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send to Meta for approval
          </button>
        </div>
      )}
      {result && <p role="status" className={`text-sm font-semibold ${result.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{result.text}</p>}

      <div className="grid gap-3 md:grid-cols-2">
        {templates.map((t) => (
          <div key={`${t.name}|${t.language}`} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold text-slate-900">{t.name.replace(/_/g, ' ')}</p>
              <Badge tone={TONE[t.status] ?? 'slate'}>{t.status.toLowerCase()}</Badge>
              <span className="text-xs text-slate-500">{t.language} · {t.category.toLowerCase()}</span>
            </div>
            {t.header?.text && <p className="text-sm font-semibold text-slate-800">{t.header.text}</p>}
            {t.header && t.header.format !== 'TEXT' && <p className="text-xs text-amber-700">Has a {t.header.format.toLowerCase()} heading: send it from WhatsApp Manager for now.</p>}
            <p className="whitespace-pre-wrap text-sm text-slate-700">{t.body}</p>
            {t.footer && <p className="text-xs text-slate-500">{t.footer}</p>}
            {t.buttons.length > 0 && <p className="text-xs text-slate-500">Buttons: {t.buttons.map((b) => b.text).join(', ')}</p>}
          </div>
        ))}
        {!templates.length && !error && <p className="text-sm text-slate-500">No templates on this number yet.</p>}
      </div>
    </div>
  );
}
