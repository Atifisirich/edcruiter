'use client';

import React, { use, useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { OFFER_DECLINE_REASONS, MAX_DECLINE_TEXT } from '@/lib/offerResponse';
import type { OfferLetterDetails } from '@/lib/types';
import OfferLetterDocument from '@/components/offer/OfferLetterDocument';

interface OfferView {
  name: string;
  school_name: string;
  school_logo: string | null;
  role: string;
  subject: string;
  grades: string;
  campus: string;
  monthly_salary: string;
  joining_date: string;
  offer_sent_at: string | null;
  status: 'pending' | 'accepted' | 'declined';
  answered_at: string | null;
  reason: string | null;
  letter: { details: OfferLetterDetails; text: string | null } | null;
  reply_to: string | null;
  closed: boolean;
}

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

/** Joining dates come as typed in the letter; show YYYY-MM-DD nicely, anything else as is. */
const joinDay = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? day(`${s}T00:00:00`) : s);

export default function OfferAnswerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [offer, setOffer] = useState<OfferView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reasonKey, setReasonKey] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLetter, setShowLetter] = useState(false);

  useEffect(() => {
    fetch(`/api/offer/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Could not open this offer.');
        setOffer(data.offer);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [token]);

  const answer = async (action: 'accept' | 'decline') => {
    setError(null);
    if (action === 'decline') {
      if (!reasonKey) return setError('Please choose a reason.');
      if (reasonKey === 'other' && reason.trim().length < 3) return setError('Please write the reason in a few words.');
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/offer/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'accept' ? { action } : { action, reason_key: reasonKey, reason }),
      });
      const data = await r.json().catch(() => ({}));
      if (data.offer) setOffer(data.offer);
      if (!r.ok) setError(data.error || 'Could not save your answer. Please try again.');
    } catch {
      setError('Could not reach the school. Check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <Shell>
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
          <XCircle className="mx-auto h-10 w-10 text-rose-500" />
          <p className="mt-3 text-base font-semibold text-slate-900">{loadError}</p>
        </div>
      </Shell>
    );
  }
  if (!offer) {
    return (
      <Shell>
        <div className="flex justify-center py-16 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      </Shell>
    );
  }

  const rows: [string, string][] = [
    ['Role', [offer.role, offer.subject].filter(Boolean).join(' · ')],
    ['Classes', offer.grades],
    ['Campus', offer.campus],
    ['Monthly salary', offer.monthly_salary],
    ['Joining date', joinDay(offer.joining_date)],
  ].filter(([, v]) => !!v) as [string, string][];

  return (
    <Shell>
      <header className="mb-5 flex items-center gap-3">
        {offer.school_logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={offer.school_logo} alt="" className="h-12 w-12 rounded-xl bg-white object-contain p-1 shadow-sm" />
        ) : null}
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Job offer from</p>
          <h1 className="text-xl font-bold text-slate-900">{offer.school_name}</h1>
        </div>
      </header>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <p className="text-base text-slate-800">
          Dear {offer.name}, we are happy to offer you this job.
        </p>
        <dl className="mt-4 divide-y divide-slate-100">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5 text-sm">
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-right font-semibold text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
        {offer.offer_sent_at ? <p className="mt-3 text-xs text-slate-400">Offer sent on {day(offer.offer_sent_at)}</p> : null}
        {offer.letter ? (
          <button type="button" onClick={() => setShowLetter((v) => !v)} className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 active:bg-slate-50">
            {showLetter ? 'Hide the offer letter' : 'Read the full offer letter'}
          </button>
        ) : null}
        {offer.reply_to ? (
          <p className="mt-3 text-xs text-slate-500">Questions? Write to <a href={`mailto:${offer.reply_to}`} className="font-semibold text-slate-800 underline">{offer.reply_to}</a></p>
        ) : null}
      </section>

      {showLetter && offer.letter ? (
        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
          <OfferLetterDocument
            details={offer.letter.details}
            logoUrl={offer.school_logo}
            parts={offer.letter.text !== null ? [{ text: offer.letter.text }] : undefined}
          />
          <button type="button" onClick={() => window.print()} className="mt-5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 print:hidden">
            Print or save as PDF
          </button>
        </section>
      ) : null}

      {offer.status === 'accepted' ? (
        <Result tone="good" title="You accepted this offer" detail={`On ${day(offer.answered_at)}. ${offer.school_name} has been told. They will contact you about the next steps.`} />
      ) : offer.status === 'declined' ? (
        <Result tone="bad" title="You declined this offer" detail={`On ${day(offer.answered_at)}. Reason: ${offer.reason}. ${offer.school_name} has been told. Thank you for letting them know.`} />
      ) : offer.closed ? (
        <Result tone="bad" title="This offer is no longer open" detail="Please contact the school if you have a question." />
      ) : !declining ? (
        <div className="mt-5 space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => answer('accept')}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-4 text-lg font-semibold text-white shadow-sm active:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
            Accept the offer
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => { setDeclining(true); setError(null); }}
            className="w-full rounded-2xl border border-slate-300 bg-white px-5 py-4 text-lg font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-60"
          >
            Decline
          </button>
        </div>
      ) : (
        <section className="mt-5 rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Why are you saying no?</h2>
          <p className="mt-1 text-sm text-slate-500">This helps the school. Only they will see it.</p>
          <div className="mt-4 space-y-2">
            {OFFER_DECLINE_REASONS.map((r) => (
              <label
                key={r.key}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm ${reasonKey === r.key ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}
              >
                <input type="radio" name="reason" value={r.key} checked={reasonKey === r.key} onChange={() => setReasonKey(r.key)} className="h-4 w-4" />
                <span className="text-slate-800">{r.label}</span>
              </label>
            ))}
          </div>
          <label className="mt-4 block text-sm font-medium text-slate-700" htmlFor="reason-text">
            {reasonKey === 'other' ? 'Please tell us the reason' : 'Anything you want to add (optional)'}
          </label>
          <textarea
            id="reason-text"
            value={reason}
            maxLength={MAX_DECLINE_TEXT}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-base"
          />
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => { setDeclining(false); setError(null); }}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-3 font-semibold text-slate-700"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => answer('decline')}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 font-semibold text-white disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Decline the offer
            </button>
          </div>
        </section>
      )}

      {error ? <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto w-full max-w-md">{children}</div>
    </main>
  );
}

function Result({ tone, title, detail }: { tone: 'good' | 'bad'; title: string; detail: string }) {
  const good = tone === 'good';
  return (
    <div className={`mt-5 rounded-2xl p-5 ${good ? 'bg-emerald-50' : 'bg-slate-100'}`}>
      <div className="flex items-center gap-2">
        {good ? <CheckCircle2 className="h-6 w-6 text-emerald-600" /> : <XCircle className="h-6 w-6 text-slate-500" />}
        <p className={`text-base font-semibold ${good ? 'text-emerald-900' : 'text-slate-900'}`}>{title}</p>
      </div>
      <p className="mt-2 text-sm text-slate-700">{detail}</p>
    </div>
  );
}
