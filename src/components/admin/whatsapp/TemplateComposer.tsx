'use client';

/**
 * Choosing an approved WhatsApp template and filling its blanks. The fixed
 * words were approved by Meta and cannot change; the blanks ({{1}}, {{2}}, …)
 * are filled from the teacher's record and can be edited before sending.
 */

import React, { useMemo, useState } from 'react';
import { Loader2, Send, X } from 'lucide-react';
import { buttonClass, inputClass, selectClass } from '../ui';
import type { WaTemplate } from '@/lib/whatsappTemplates';

export interface FillValues {
  name: string;
  first_name: string;
  school: string;
  subject: string;
  application_id: string;
  test_link: string;
  link_code: string;
}

const CHIPS: { key: keyof FillValues; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'first_name', label: 'First name' },
  { key: 'school', label: 'School' },
  { key: 'subject', label: 'Subject' },
  { key: 'application_id', label: 'Application ID' },
  { key: 'test_link', label: 'Test link' },
];

/** The blanks of Edcruiter's own templates, in the order their approved wording uses. */
const KNOWN_ORDER: Record<string, (keyof FillValues)[]> = {
  assessment_invite: ['name', 'school', 'subject', 'application_id'],
  application_outcome: ['name', 'school', 'subject'],
  stage_reminder: ['name', 'school', 'subject'],
  shortlisted: ['name', 'school', 'subject'],
};

function fill(text: string, values: string[]): string {
  return text.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => values[Number(n) - 1]?.trim() || `[${n}]`);
}

function defaultsFor(t: WaTemplate, v: FillValues | null): { body: string[]; header: string[]; buttons: Record<number, string> } {
  const order = KNOWN_ORDER[t.name];
  const body = Array.from({ length: t.bodyVars }, (_, i) => (v ? (order?.[i] ? v[order[i]] : i === 0 ? v.name : '') : ''));
  const header = Array.from({ length: t.headerVars }, () => '');
  const buttons: Record<number, string> = {};
  t.buttons.forEach((b, i) => { if (b.urlHasVar) buttons[i] = v && KNOWN_ORDER[t.name] ? v.link_code : ''; });
  return { body, header, buttons };
}

export default function TemplateComposer({ templates, values, needsConsent, onSend, onClose, loadError }: {
  templates: WaTemplate[];
  values: FillValues | null;
  needsConsent: boolean;
  loadError?: string | null;
  onSend: (payload: { name: string; language: string; body_vars: string[]; header_vars: string[]; button_vars: { index: number; text: string }[] }, consentConfirmed: boolean) => Promise<boolean>;
  onClose?: () => void;
}) {
  const sendable = useMemo(() => templates.filter((t) => t.sendable), [templates]);
  const [key, setKey] = useState('');
  const chosen = sendable.find((t) => `${t.name}|${t.language}` === key) ?? null;
  const [body, setBody] = useState<string[]>([]);
  const [header, setHeader] = useState<string[]>([]);
  const [buttons, setButtons] = useState<Record<number, string>>({});
  const [focus, setFocus] = useState<{ part: 'body' | 'header'; i: number } | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const choose = (k: string) => {
    setKey(k);
    const t = sendable.find((x) => `${x.name}|${x.language}` === k);
    if (!t) return;
    const d = defaultsFor(t, values);
    setBody(d.body); setHeader(d.header); setButtons(d.buttons);
    setFocus(t.bodyVars ? { part: 'body', i: 0 } : null);
  };

  const insert = (text: string) => {
    if (!focus) return;
    if (focus.part === 'body') setBody((b) => b.map((x, i) => (i === focus.i ? text : x)));
    else setHeader((h) => h.map((x, i) => (i === focus.i ? text : x)));
  };

  const missing = chosen
    ? body.some((x) => !x.trim()) || header.some((x) => !x.trim()) || chosen.buttons.some((b, i) => b.urlHasVar && !buttons[i]?.trim())
    : true;

  const send = async () => {
    if (!chosen) return;
    setBusy(true);
    const ok = await onSend({
      name: chosen.name,
      language: chosen.language,
      body_vars: body,
      header_vars: header,
      button_vars: Object.entries(buttons).map(([i, text]) => ({ index: Number(i), text })),
    }, consent);
    setBusy(false);
    if (ok) { setKey(''); setConsent(false); }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-2">
        <select value={key} onChange={(e) => choose(e.target.value)} className={`${selectClass} flex-1`} aria-label="Template">
          <option value="">{sendable.length ? 'Choose a template…' : 'No approved templates on this number'}</option>
          {sendable.map((t) => (
            <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
              {t.name.replace(/_/g, ' ')} · {t.language} · {t.category.toLowerCase()}
            </option>
          ))}
        </select>
        {onClose && <button type="button" onClick={onClose} aria-label="Close templates" className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button>}
      </div>
      {loadError && <p className="text-xs text-rose-700">{loadError}</p>}

      {chosen && (
        <>
          {values && (chosen.bodyVars > 0 || chosen.headerVars > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500">Put into the selected blank:</span>
              {CHIPS.map((c) => (
                <button key={c.key} type="button" onClick={() => insert(values[c.key])} className="rounded-full border border-slate-200 px-2 py-0.5 font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50">
                  {c.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            {header.map((v, i) => (
              <label key={`h${i}`} className="text-xs font-semibold text-slate-600">
                Heading blank
                <input value={v} onFocus={() => setFocus({ part: 'header', i })} onChange={(e) => setHeader((h) => h.map((x, j) => (j === i ? e.target.value : x)))} className={`${inputClass} mt-1 w-full`} />
              </label>
            ))}
            {body.map((v, i) => (
              <label key={`b${i}`} className="text-xs font-semibold text-slate-600">
                Blank {`{{${i + 1}}}`}
                <input
                  value={v}
                  placeholder={chosen.examples[i] ? `e.g. ${chosen.examples[i]}` : ''}
                  onFocus={() => setFocus({ part: 'body', i })}
                  onChange={(e) => setBody((b) => b.map((x, j) => (j === i ? e.target.value : x)))}
                  className={`${inputClass} mt-1 w-full ${focus?.part === 'body' && focus.i === i ? 'ring-2 ring-indigo-200' : ''}`}
                />
              </label>
            ))}
            {chosen.buttons.map((b, i) => b.urlHasVar ? (
              <label key={`u${i}`} className="text-xs font-semibold text-slate-600 sm:col-span-2">
                End of the link for the “{b.text}” button
                <span className="block font-normal text-slate-400">{(b.url || '').replace(/\{\{\s*1\s*\}\}/, '…')}</span>
                <input value={buttons[i] ?? ''} onChange={(e) => setButtons((x) => ({ ...x, [i]: e.target.value }))} className={`${inputClass} mt-1 w-full`} />
              </label>
            ) : null)}
          </div>

          <div className="rounded-2xl bg-[#e7f8dc] p-3 text-sm text-slate-900 shadow-inner">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-800">What the teacher will see</p>
            {chosen.header?.format === 'TEXT' && chosen.header.text && <p className="font-bold">{fill(chosen.header.text, header)}</p>}
            <p className="whitespace-pre-wrap">{fill(chosen.body, body)}</p>
            {chosen.footer && <p className="mt-1 text-xs text-slate-500">{chosen.footer}</p>}
            {chosen.buttons.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {chosen.buttons.map((b, i) => <span key={i} className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-sky-700">{b.text}</span>)}
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500">Only the blanks can change. Meta approved the rest word for word. For different wording, add a new template.</p>

          {needsConsent && (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 accent-indigo-600" />
              This teacher agreed to get WhatsApp messages from our school (for example, they applied or shared their number with us).
            </label>
          )}

          <button type="button" onClick={() => void send()} disabled={busy || missing || (needsConsent && !consent)} className={buttonClass('primary')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send template
          </button>
        </>
      )}
    </div>
  );
}
