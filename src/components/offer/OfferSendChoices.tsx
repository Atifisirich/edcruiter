'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { OFFER_CHANNELS, type OfferSender } from '@/lib/offerSending';
import type { OfferSendChannel } from '@/lib/types';

export type SendState = Record<OfferSendChannel, { on: boolean; to: string; note: string }>;

const blank = (): SendState => ({
  app_email: { on: false, to: '', note: '' },
  own_email: { on: false, to: '', note: '' },
  whatsapp: { on: false, to: '', note: '' },
  in_person: { on: false, to: '', note: '' },
  other: { on: false, to: '', note: '' },
});

/** What is sent to the server: the ways ticked, with the address, number or note typed. */
export function choicesOf(s: SendState): { channel: OfferSendChannel; to?: string; note?: string }[] {
  return OFFER_CHANNELS.filter((c) => s[c.channel].on).map(({ channel }) => ({
    channel,
    ...(s[channel].to.trim() ? { to: s[channel].to.trim() } : {}),
    ...(s[channel].note.trim() ? { note: s[channel].note.trim() } : {}),
  }));
}

interface EmailInfo { email_on: boolean; sender: OfferSender; sender_setting: 'hr_person' | 'school_address'; teacher_email: string }

/**
 * "How does the teacher get the letter?" Tick one way or more. Emailing from
 * Edcruiter sends it now; the other ways record how HR sent it themselves.
 * Shows who the email will seem to come from and where the reply goes.
 */
export function useSendChoices(candidateId: string, phone: string | undefined, allowAppEmail: boolean, enabled = true) {
  const [state, setState] = useState<SendState>(() => ({ ...blank(), whatsapp: { on: false, to: phone ?? '', note: '' } }));
  const [info, setInfo] = useState<EmailInfo | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(`/api/candidates/${encodeURIComponent(candidateId)}/offer-email`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: EmailInfo | null) => {
        if (cancelled || !d) return;
        setInfo(d);
        setState((s) => ({
          ...s,
          app_email: { ...s.app_email, to: s.app_email.to || d.teacher_email, on: s.app_email.on || (allowAppEmail && d.email_on && !!d.teacher_email) },
          own_email: { ...s.own_email, to: s.own_email.to || d.teacher_email },
        }));
      })
      .catch(() => { /* email from here stays unavailable */ });
    return () => { cancelled = true; };
  }, [candidateId, allowAppEmail, enabled]);

  return { state, setState, info, choices: choicesOf(state) };
}

export default function OfferSendChoices({
  state,
  setState,
  info,
  allowAppEmail,
}: {
  state: SendState;
  setState: (next: SendState) => void;
  info: EmailInfo | null;
  allowAppEmail: boolean;
}) {
  const set = (ch: OfferSendChannel, patch: Partial<SendState[OfferSendChannel]>) => setState({ ...state, [ch]: { ...state[ch], ...patch } });
  const field = 'mt-1 w-full p-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900';
  const appEmailBlocked = !allowAppEmail ? 'There is no saved copy of the letter to email.'
    : info && !info.email_on ? 'Email is not switched on for this site yet.'
    : '';

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-bold text-slate-900">How does the teacher get the letter?</legend>
      <p className="text-xs text-slate-500">Tick every way you use. It is kept on the teacher&apos;s record.</p>
      {OFFER_CHANNELS.map((c) => {
        const blocked = c.channel === 'app_email' ? appEmailBlocked : '';
        const s = state[c.channel];
        return (
          <div key={c.channel} className={`rounded-xl border p-3 ${s.on ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200 bg-white'}`}>
            <label className={`flex items-start gap-2.5 text-sm ${blocked ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="checkbox" checked={s.on && !blocked} disabled={!!blocked} onChange={(e) => set(c.channel, { on: e.target.checked })} className="mt-0.5 h-4 w-4" />
              <span>
                <span className="font-semibold text-slate-900">{c.label}</span>
                <span className="block text-xs text-slate-500">{blocked || c.help}</span>
              </span>
            </label>
            {s.on && !blocked && (c.channel === 'app_email' || c.channel === 'own_email') && (
              <div className="mt-2 pl-6 space-y-1">
                <label className="block text-xs font-bold text-slate-700">Teacher&apos;s email
                  <input type="email" value={s.to} onChange={(e) => set(c.channel, { to: e.target.value })} placeholder="name@example.com" className={field} />
                </label>
                {c.channel === 'app_email' && info && (
                  <p className="text-xs text-slate-600">
                    The teacher sees it from <strong>{info.sender.fromName}</strong>
                    {info.sender.replyTo ? <>, and replies go to <strong>{info.sender.replyTo}</strong>.</> : '.'}
                    {info.sender.note ? ` ${info.sender.note}` : ''}{' '}
                    <Link href="/admin/settings#offer-emails" className="text-indigo-700 hover:underline">The school admin sets this in Settings.</Link>
                  </p>
                )}
              </div>
            )}
            {s.on && c.channel === 'whatsapp' && (
              <label className="mt-2 pl-6 block text-xs font-bold text-slate-700">WhatsApp number
                <input type="tel" value={s.to} onChange={(e) => set('whatsapp', { to: e.target.value })} placeholder="98765 43210" className={field} />
              </label>
            )}
            {s.on && c.channel === 'other' && (
              <label className="mt-2 pl-6 block text-xs font-bold text-slate-700">How was it sent?
                <input value={s.note} maxLength={200} onChange={(e) => set('other', { note: e.target.value })} placeholder="e.g. by post, through the principal" className={field} />
              </label>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
