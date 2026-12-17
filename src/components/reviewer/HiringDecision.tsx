'use client';

import { WITHDRAWAL_REASONS, withdrawalNote } from '@/lib/withdrawalReasons';
import React, { useState } from 'react';
import Link from 'next/link';
import { Check, CheckCircle2, Loader2, Pause, RotateCcw, ThumbsUp, X, XCircle, CalendarClock, Copy, MessageCircle, Bookmark } from 'lucide-react';
import { OFFER_DECLINE_REASONS, MAX_DECLINE_TEXT, declineReasonText, offerAnswer, offerWhatsAppLink } from '@/lib/offerResponse';
import type { Candidate } from '@/lib/types';
import { mayTake, type DecisionAction } from '@/lib/hiringDecision';
import { currentRound, isSelected, roundResultOf, roundsForCandidate } from '@/lib/reviewRounds';
import { isHiringTeam } from '@/lib/permissions';
import { useReviewAccess } from './useReviewAccess';
import OfferDispatch from './OfferDispatch';
import OfferLetterModal, { offerLink } from './OfferLetterModal';
import OfferSendChoices, { useSendChoices } from '@/components/offer/OfferSendChoices';
import { sendHistory } from '@/lib/offerSending';
import { HOLD_REASONS, REJECT_REASONS, TALENT_POOL_LABEL, monthsFromNow, checkHoldReason, checkRejectReason } from '@/lib/decisionReasons';
import { stepsOf } from '@/lib/candidateProgress';

type Panel = 'reject' | 'hold' | 'pool' | 'direct' | 'stop' | 'declined' | 'offer_declined' | 'joined' | 'not_joined' | 'already_sent' | 'resend' | null;

const shortDay = (iso: string) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The letter's joining date (written out, e.g. "15 December 2026") as YYYY-MM-DD for a date box. Today when it cannot be read. */
const letterJoinIso = (text?: string) => {
  const t = text ? Date.parse(text) : NaN;
  if (Number.isNaN(t)) return todayIso();
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * What the school does after reading a candidate's report: HR shortlists, holds
 * or turns down; then each review round's reviewers give their yes or no with
 * their opinion, in the order the school set; then HR sends the offer. Each
 * person sees only the buttons their role allows (the server checks again),
 * and every result shows on the page rather than in a pop-up.
 */
export default function HiringDecision({
  candidate,
  onChanged,
}: {
  candidate: Candidate;
  onChanged: (next: Candidate) => void;
}) {
  const access = useReviewAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [viewLetter, setViewLetter] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState('');
  const [withdrawKind, setWithdrawKind] = useState('');
  const [notify, setNotify] = useState(true);
  const [reasonKey, setReasonKey] = useState('');
  const [availableFrom, setAvailableFrom] = useState('');
  const [joinDate, setJoinDate] = useState('');
  const [copied, setCopied] = useState(false);

  const rounds = roundsForCandidate(access?.rounds ?? [], access?.branch_rounds, candidate);
  const me = access?.me;
  const roleName = (id: string) => access?.roles.find((r) => r.id === id)?.name ?? id;
  const can = (action: DecisionAction) => !!me && mayTake(action, me);
  const hiringTeam = !!me && isHiringTeam(me.role);

  const closed = candidate.status === 'rejected' || !!candidate.rejected_by_school_at || !!candidate.rejected_by_candidate_at;
  const selected = isSelected(candidate, rounds);
  const shortlisted = !closed && (candidate.shortlist_status === 'shortlisted' || candidate.status === 'passed');
  const onHold = !closed && !shortlisted && candidate.shortlist_status === 'hold';
  const round = rounds.length ? currentRound(candidate, rounds) : null;
  const offerSent = !!candidate.offer_letter_sent_at;
  // How the offer goes (or went) to the teacher: when marking an offer sent outside the app, and when sending it again.
  const sentOutside = useSendChoices(candidate.id, candidate.phone, false, panel === 'already_sent');
  const canEmailAgain = !!candidate.offer_letter && !!candidate.offer_token;
  const sendAgain = useSendChoices(candidate.id, candidate.phone, canEmailAgain, panel === 'resend');

  const send = async (action: DecisionAction | 'offer_send', extra: { round?: string; note?: string; reason_key?: string; date?: string; available_from?: string; sending?: unknown } = {}) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/candidates/${candidate.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, notify_candidate: notify, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'That could not be saved. Please try again.');
        // The test is not finished: the server wants a reason before it shortlists them.
        if (action === 'shortlist' && /without finishing the test/i.test(data.error || '')) setPanel('direct');
        return;
      }
      onChanged(data.candidate);
      const told = data.candidate_notified && (data.candidate_notified.whatsapp || data.candidate_notified.email)
        ? ' The candidate has been told.'
        : '';
      setMessage(`${data.message}${told}`);
      setPanel(null);
      setNote('');
      setWithdrawKind('');
      setReasonKey('');
      setAvailableFrom('');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const answer = offerAnswer(candidate);
  const statusLabel = closed
    ? candidate.rejected_by_candidate_at ? (offerSent ? 'Declined offer' : 'The teacher withdrew') : 'Rejected'
    : candidate.joined_at ? 'Joined'
    : candidate.not_joined_at ? 'Did not join'
    : offerSent && answer === 'accepted' ? 'Offer accepted'
    : offerSent ? 'Offer sent'
    : selected ? 'Selected'
    : shortlisted ? (round ? `Shortlisted · ${round.name} round next` : 'Shortlisted')
    : candidate.talent_pool ? TALENT_POOL_LABEL
    : onHold ? 'On hold'
    : 'Waiting for the shortlist';
  const statusTone = closed ? 'bg-rose-50 text-rose-800 border-rose-200'
    : selected ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : shortlisted ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
    : 'bg-amber-50 text-amber-900 border-amber-200';

  // A teacher who pulls out at any step after the shortlist: a reason from a list, plus a note.
  const withdrawBox = () => (
    <div className="space-y-2 p-3.5 rounded-2xl border border-amber-200 bg-amber-50/60">
      <p className="text-sm font-bold text-amber-950">The teacher no longer wants to join</p>
      <p className="text-xs text-slate-600">This closes their application and cancels any interview booked for them. Only the school admin can reopen it.</p>
      <select value={withdrawKind} onChange={(e) => setWithdrawKind(e.target.value)} className="w-full text-sm p-2.5 rounded-xl border border-slate-200 bg-white">
        <option value="">Why did they withdraw?</option>
        {WITHDRAWAL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Anything worth remembering (optional, except for Other)" className="w-full text-sm p-2.5 rounded-xl border border-slate-200 bg-white focus:border-indigo-500 focus:outline-none" />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => {
          const built = withdrawalNote(withdrawKind, note);
          if (!built.ok) { setError(built.error); return; }
          void send('candidate_declined', { note: built.note });
        }} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Record the withdrawal</button>
        <button type="button" disabled={busy} onClick={() => { setPanel(null); setNote(''); setWithdrawKind(''); setError(''); }} className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">Cancel</button>
      </div>
    </div>
  );

  // After the offer: the teacher's private link, their answer, and whether they joined.
  const offerAnswerBox = () => {
    const link = candidate.offer_token ? offerLink(candidate.offer_token) : '';
    const schoolName = candidate.offer_letter?.details.school_name || '';
    const hr = can('offer_sent');
    const joined = !!candidate.joined_at;
    const notJoined = !!candidate.not_joined_at;
    const btn = 'px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5';
    const field = 'w-full text-sm p-2.5 rounded-xl border border-slate-200 bg-white';
    const cancel = (
      <button type="button" disabled={busy} onClick={() => { setPanel(null); setNote(''); setReasonKey(''); setError(''); }} className={`${btn} bg-white border border-slate-200 text-slate-700`}>Cancel</button>
    );
    return (
      <div className="space-y-3 p-4 rounded-2xl border border-slate-200 bg-slate-50/60">
        <div className="space-y-1">
          <p className="text-xs font-bold text-slate-700">How the offer was sent</p>
          <ul className="space-y-0.5">
            {sendHistory(candidate).map((line, i) => <li key={i} className="text-xs text-slate-700">{line}</li>)}
          </ul>
          {hr && panel !== 'resend' && (
            <button type="button" disabled={busy} onClick={() => { setPanel('resend'); setError(''); }} className={`${btn} mt-1 bg-white border border-slate-300 text-slate-800`}>
              Send again or record another way
            </button>
          )}
        </div>
        {hr && panel === 'resend' && (
          <div className="space-y-3 p-3 rounded-xl border border-slate-200 bg-white">
            <OfferSendChoices state={sendAgain.state} setState={sendAgain.setState} info={sendAgain.info} allowAppEmail={canEmailAgain} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || sendAgain.choices.length === 0} onClick={() => send('offer_send', { sending: sendAgain.choices })} className={`${btn} bg-emerald-600 text-white`}>
                {sendAgain.choices.some((c) => c.channel === 'app_email') ? 'Email it now' : 'Save'}
              </button>
              {cancel}
            </div>
          </div>
        )}
        {link ? (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-slate-700">Offer link for the teacher to accept or decline</p>
            <p className="text-xs font-mono break-all text-slate-900 bg-white border border-slate-200 rounded-xl p-2">{link}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => { void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => setError('Could not copy. Select the link and copy it by hand.')); }}
                className={`${btn} bg-white border border-slate-300 text-slate-800`}
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy link'}
              </button>
              <a href={offerWhatsAppLink(candidate.phone, candidate.name, schoolName, link)} target="_blank" rel="noopener noreferrer" className={`${btn} bg-emerald-600 text-white`}>
                <MessageCircle className="w-3.5 h-3.5" /> Send on WhatsApp
              </a>
            </div>
          </div>
        ) : hr ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-slate-600">This offer has no link for the teacher yet.</p>
            <button type="button" disabled={busy} onClick={() => send('offer_link')} className={`${btn} bg-white border border-slate-300 text-slate-800`}>Make the offer link</button>
          </div>
        ) : null}

        <p className="text-sm font-bold text-slate-900">
          {joined ? `Joined on ${shortDay(candidate.joined_at as string)}${candidate.joined_marked_by ? ` · marked by ${candidate.joined_marked_by.name}` : ''}`
            : notJoined ? `Did not join — ${candidate.not_joined_reason || 'no reason written'}`
            : answer === 'accepted' ? `Accepted on ${shortDay(candidate.offer_accepted_at as string)}${candidate.offer_accepted_via === 'link' ? ' (by the teacher, on their link)' : ' (recorded by the school)'}`
            : 'Waiting for the teacher to reply'}
        </p>

        {hr && !joined && !notJoined && panel !== 'offer_declined' && panel !== 'joined' && panel !== 'not_joined' && (
          <div className="flex flex-wrap gap-2">
            {answer === 'pending' && (
              <>
                <button type="button" disabled={busy} onClick={() => send('offer_accepted')} className={`${btn} bg-white border border-emerald-300 text-emerald-800`}>Record accepted</button>
                <button type="button" disabled={busy} onClick={() => { setPanel('offer_declined'); setError(''); }} className={`${btn} bg-white border border-amber-300 text-amber-900`}>Record declined</button>
              </>
            )}
            <button type="button" disabled={busy} onClick={() => { setJoinDate(letterJoinIso(candidate.offer_letter?.details.joining_date)); setPanel('joined'); setError(''); }} className={`${btn} bg-emerald-600 text-white`}>Mark joined</button>
            <button type="button" disabled={busy} onClick={() => { setPanel('not_joined'); setError(''); }} className={`${btn} bg-white border border-rose-300 text-rose-800`}>Did not join</button>
          </div>
        )}

        {panel === 'offer_declined' && (
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-900">Why did the teacher decline?</p>
            <select value={reasonKey} onChange={(e) => setReasonKey(e.target.value)} className={field}>
              <option value="">Choose a reason</option>
              {OFFER_DECLINE_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            <textarea value={note} maxLength={MAX_DECLINE_TEXT} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={reasonKey === 'other' ? 'Write the reason' : 'Their words (optional)'} className={field} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => { if (!reasonKey) { setError('Choose a reason.'); return; } void send('candidate_declined', { reason_key: reasonKey, note }); }} className={`${btn} bg-rose-600 text-white`}>Record declined</button>
              {cancel}
            </div>
          </div>
        )}

        {panel === 'joined' && (
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              The day they joined
              <input type="date" value={joinDate} onChange={(e) => setJoinDate(e.target.value)} className={`mt-1 ${field}`} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !joinDate} onClick={() => send('joined', { date: joinDate })} className={`${btn} bg-emerald-600 text-white`}>Mark joined</button>
              {cancel}
            </div>
          </div>
        )}

        {panel === 'not_joined' && (
          <div className="space-y-2">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Why did they not join? For example: did not come on the joining day." className={field} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => send('not_joined', { note })} className={`${btn} bg-rose-600 text-white`}>Mark did not join</button>
              {cancel}
            </div>
          </div>
        )}

        {(joined || notJoined) && can('undo_joined') && (
          <button type="button" disabled={busy} onClick={() => send('undo_joined')} className={`${btn} bg-white border border-slate-300 text-slate-800`}>
            <RotateCcw className="w-3.5 h-3.5" /> Undo {joined ? 'joined' : 'did not join'}
          </button>
        )}
      </div>
    );
  };

  const stepsNow = stepsOf(candidate as Parameters<typeof stepsOf>[0]);
  const testDone = stepsNow.done >= stepsNow.total;
  const resetPanel = () => { setPanel(null); setNote(''); setReasonKey(''); setAvailableFrom(''); setError(''); };
  const field = 'w-full text-sm p-2.5 rounded-xl border border-slate-200 bg-white focus:border-indigo-500 focus:outline-none';
  const box = 'space-y-2 p-3.5 rounded-2xl border border-slate-200 bg-slate-50';
  const cancelBtn = (
    <button type="button" disabled={busy} onClick={resetPanel} className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">Cancel</button>
  );

  // Reject: a reason from the list plus a note. Hold: the same with its own list.
  const pickedReasonBox = (kind: 'reject' | 'hold') => {
    const list = kind === 'reject' ? REJECT_REASONS : HOLD_REASONS;
    const check = kind === 'reject' ? checkRejectReason : checkHoldReason;
    return (
      <div className={box}>
        <select value={reasonKey} onChange={(e) => setReasonKey(e.target.value)} className={field} aria-label={kind === 'reject' ? 'Reason for rejecting' : 'Reason for the hold'}>
          <option value="">{kind === 'reject' ? 'Why are you rejecting?' : 'Why is this on hold?'}</option>
          {list.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={reasonKey === 'other' ? 'Write the reason. Only your school sees this.' : kind === 'reject' ? 'A short note, for example: could not explain fractions in the demo. Only your school sees this.' : 'A short comment, for example: documents promised by Friday.'} className={field} />
        {kind === 'reject' && (
          <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 accent-indigo-600" />
            <span>Tell the candidate kindly that we will not be moving ahead. They do not see your reason.</span>
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => {
            const r = check(reasonKey, note);
            if (!r.ok) { setError(r.error); return; }
            void send(kind, { reason_key: reasonKey, note });
          }} className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${kind === 'reject' ? 'bg-rose-600' : 'bg-slate-800'}`}>
            {kind === 'reject' ? 'Confirm: reject' : 'Confirm: put on hold'}
          </button>
          {cancelBtn}
        </div>
      </div>
    );
  };

  // Keep for the future: when they are available, and why.
  const poolBox = () => (
    <div className={box}>
      <p className="text-sm font-bold text-slate-900">{TALENT_POOL_LABEL}</p>
      <p className="text-xs text-slate-600">Not hired now, not rejected. You get a reminder on the day they are available.</p>
      <div className="flex flex-wrap gap-2">
        {[1, 3, 6, 12].map((m) => (
          <button key={m} type="button" onClick={() => setAvailableFrom(monthsFromNow(m, new Date().toISOString()))} className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-800 cursor-pointer">
            {m === 1 ? 'In 1 month' : `In ${m} months`}
          </button>
        ))}
      </div>
      <label className="block text-xs font-bold text-slate-700">
        Available from
        <input type="date" min={todayIso()} value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} className={`mt-1 ${field}`} />
      </label>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Why keep them for later? For example: good teacher, no vacancy until next session." className={field} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => {
          if (!availableFrom) { setError('Choose when they will be available.'); return; }
          if (note.trim().length < 3) { setError('Please write why you are keeping them for later.'); return; }
          void send('talent_pool', { available_from: availableFrom, note });
        }} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Keep in talent pool</button>
        {cancelBtn}
      </div>
    </div>
  );

  // Shortlisting someone who has not finished the test: HR says why, and it is marked as direct.
  const directBox = () => (
    <div className="space-y-2 p-3.5 rounded-2xl border border-amber-200 bg-amber-50/60">
      <p className="text-sm font-bold text-amber-950">Shortlist without the test?</p>
      <p className="text-xs text-slate-700">This will be marked &lsquo;Shortlisted by HR &ndash; direct&rsquo;. {stepsNow.done} of {stepsNow.total} test steps are done.</p>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Why? For example: met them at a hiring fair and the principal liked the demo." className={field} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => {
          if (note.trim().length < 3) { setError('Please say why you are shortlisting without the test.'); return; }
          void send('shortlist', { note });
        }} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Yes, shortlist without the test</button>
        {cancelBtn}
      </div>
    </div>
  );

  const reasonBox = (placeholder: string, confirmLabel: string, action: DecisionAction, extra: { round?: string } = {}, tellsCandidate = false) => (
    <div className="space-y-2 p-3.5 rounded-2xl border border-slate-200 bg-slate-50">
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder={placeholder}
        className="w-full text-sm p-2.5 rounded-xl border border-slate-200 bg-white focus:border-indigo-500 focus:outline-none"
      />
      {tellsCandidate && (
        <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 accent-indigo-600" />
          <span>Tell the candidate kindly that we will not be moving ahead. They do not see your reason.</span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => send(action, { ...extra, note })} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">
          {confirmLabel}
        </button>
        <button type="button" disabled={busy} onClick={() => { setPanel(null); setNote(''); setError(''); }} className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <section className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-black text-slate-900">Decision</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {me ? `Signed in as ${me.name} · ${me.role_name}` : 'Read the report, then choose what happens to this teacher next.'}
          </p>
        </div>
        <span className={`px-3 py-1.5 rounded-full border text-xs font-black ${statusTone}`}>{statusLabel}</span>
      </div>

      {/* Where they are */}
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-[11px] font-bold">
        {[
          { label: 'Shortlist', done: shortlisted || selected || closed, active: !shortlisted && !selected && !closed },
          ...rounds.map((r) => ({ label: r.name, done: roundResultOf(candidate, r.id)?.status === 'cleared', active: shortlisted && !selected && round?.id === r.id })),
          { label: 'Selected', done: selected, active: false },
        ].map((s, i, all) => (
          <React.Fragment key={`${s.label}-${i}`}>
            <li className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border ${s.done ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : s.active ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
              {s.done && <Check className="w-3 h-3" />} {s.label}
            </li>
            {i < all.length - 1 && <span className="text-slate-300" aria-hidden="true">›</span>}
          </React.Fragment>
        ))}
      </ol>

      {message && <p role="status" className="flex items-start gap-2 text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-2xl p-3"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" /> {message}</p>}
      {error && <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-rose-900 bg-rose-50 border border-rose-200 rounded-2xl p-3"><XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" /> {error}</p>}

      {/* Not shortlisted yet, or on hold */}
      {!closed && !shortlisted && !selected && (
        can('shortlist') ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => { if (testDone) void send('shortlist'); else { setPanel('direct'); setError(''); } }} className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />} Shortlist for review
              </button>
              {!onHold && (
                <button type="button" disabled={busy} onClick={() => { setPanel('hold'); setReasonKey(''); setNote(''); setError(''); }} className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
                  <Pause className="w-4 h-4" /> Put on hold
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => { setPanel('reject'); setError(''); }} className="px-4 py-2.5 rounded-xl bg-white border border-rose-300 text-rose-800 text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
                <X className="w-4 h-4" /> Reject
              </button>
              {!candidate.talent_pool && (
                <button type="button" disabled={busy} onClick={() => { setPanel('pool'); setReasonKey(''); setNote(''); setAvailableFrom(''); setError(''); }} className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
                  <Bookmark className="w-4 h-4" /> Keep for future
                </button>
              )}
            </div>
            {candidate.hold_reason && onHold && (
              <p className="text-xs text-slate-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">On hold: {candidate.hold_reason.text} ({candidate.hold_reason.by.name}, {shortDay(candidate.hold_reason.at)})</p>
            )}
            {candidate.talent_pool && (
              <div className="text-xs text-slate-700 bg-indigo-50 border border-indigo-200 rounded-xl p-2.5 space-y-1.5">
                <p><strong>{TALENT_POOL_LABEL}.</strong> From {shortDay(candidate.talent_pool.available_from)}: {candidate.talent_pool.reason}</p>
                <button type="button" disabled={busy} onClick={() => send('remove_from_pool')} className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-800 cursor-pointer disabled:opacity-50">Back in the active list</button>
              </div>
            )}
            {panel === 'reject' && pickedReasonBox('reject')}
            {panel === 'hold' && pickedReasonBox('hold')}
            {panel === 'pool' && poolBox()}
            {panel === 'direct' && directBox()}
          </div>
        ) : (
          me && <p className="text-xs text-slate-500">HR shortlists teachers for review. Once this teacher is shortlisted, the review rounds appear here.</p>
        )
      )}

      {/* Review rounds */}
      {shortlisted && (
        <div className="space-y-3">
          {rounds.map((r, i) => {
            const result = roundResultOf(candidate, r.id);
            const cleared = result?.status === 'cleared';
            const isCurrent = !selected && round?.id === r.id;
            const last = i === rounds.length - 1;
            return (
              <div key={r.id} className={`p-4 rounded-2xl border space-y-2.5 ${cleared ? 'border-emerald-200 bg-emerald-50/40' : isCurrent ? 'border-indigo-300 bg-white ring-2 ring-indigo-100' : 'border-slate-200 bg-slate-50/60'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-black text-slate-900">{i + 1}. {r.name}{last ? ' · final yes or no' : ''}</p>
                    <p className="text-[11px] text-slate-500">Reviewed by {r.role_ids.map(roleName).join(', ')}</p>
                  </div>
                  <span className={`text-[11px] font-black ${cleared ? 'text-emerald-700' : isCurrent ? 'text-indigo-700' : 'text-slate-400'}`}>{cleared ? 'Yes' : isCurrent ? 'Up next' : 'Waiting'}</span>
                </div>
                {result && (
                  <p className="text-xs text-slate-600">
                    {result.reviewer_name ? <strong>{result.reviewer_name}: </strong> : null}
                    {result.notes}
                  </p>
                )}
                {isCurrent && (
                  <p className="text-xs text-slate-600">
                    {candidate.round_reviews?.[r.id]
                      ? `${candidate.round_reviews[r.id].reviewer_name}'s review is in. HR passes the teacher on from the card at the top of the page.`
                      : candidate.round_assignments?.[r.id]
                      ? `With ${candidate.round_assignments[r.id].user_name}, waiting for their rating and opinion.`
                      : 'Not allocated yet. HR gives the teacher to a reviewer from the card at the top of the page.'}
                  </p>
                )}
              </div>
            );
          })}
          {hiringTeam && !selected && (
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/admin/interviews" className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 hover:underline">
                <CalendarClock className="w-3.5 h-3.5" /> Schedule an interview
              </Link>
              <button type="button" disabled={busy} onClick={() => { setPanel('declined'); setError(''); }} className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50">
                The teacher withdrew
              </button>
            </div>
          )}
        </div>
      )}

      {/* Selected */}
      {(selected || offerSent) && !closed && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">
            {offerSent
              ? `The offer letter was sent on ${new Date(candidate.offer_letter_sent_at as string).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.`
              : hiringTeam ? 'This teacher has the final yes. Send the offer letter next.' : 'This teacher has the final yes. HR sends the offer letter.'}
          </p>
          {offerSent && candidate.offer_letter && (
            <button type="button" onClick={() => setViewLetter(true)} className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold cursor-pointer">
              View the sent offer letter ({candidate.offer_letter.template_name})
            </button>
          )}
          {offerSent && !candidate.offer_letter && (
            <div className="space-y-2 p-3.5 rounded-2xl border border-amber-200 bg-amber-50">
              <p className="text-sm text-amber-950">
                No copy of this offer letter was saved when it was marked sent.
                {can('offer_sent') ? ' Add the salary, campus and joining date from it, and it can be viewed and printed here.' : ' HR can add its details so it can be viewed here.'}
              </p>
              {can('offer_sent') && (
                <OfferDispatch
                  candidate={candidate}
                  recordSentAt={candidate.offer_letter_sent_at}
                  onSent={(next) => { if (next) onChanged(next); setMessage('Copy of the offer letter saved.'); }}
                />
              )}
            </div>
          )}
          {viewLetter && candidate.offer_letter && (
            <OfferLetterModal
              candidate={candidate}
              school={null}
              details={candidate.offer_letter.details}
              sentText={candidate.offer_letter.text}
              template={candidate.offer_letter.text ? { name: candidate.offer_letter.template_name, body: '' } : null}
              onClose={() => setViewLetter(false)}
            />
          )}
          {can('offer_sent') && (
            <div className="flex flex-wrap gap-2">
              {!offerSent && (
                <OfferDispatch
                  candidate={candidate}
                  onSent={(next, said) => { if (next) onChanged(next); setMessage(said || 'Offer letter sent.'); }}
                />
              )}
              {!offerSent && panel !== 'already_sent' && (
                <button type="button" disabled={busy} onClick={() => { setPanel('already_sent'); setError(''); }} className="px-4 py-2.5 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-sm font-bold cursor-pointer disabled:opacity-50">
                  Offer already sent
                </button>
              )}
              {!offerSent && (
                <button type="button" disabled={busy} onClick={() => { setPanel('declined'); setError(''); }} className="px-4 py-2.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-sm font-bold cursor-pointer disabled:opacity-50">
                  The teacher declined
                </button>
              )}
            </div>
          )}
          {!offerSent && panel === 'already_sent' && can('offer_sent') && (
            <div className="space-y-3 p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40">
              <p className="text-xs text-slate-600">You sent the offer outside Edcruiter. Say how, so the team can see it.</p>
              <OfferSendChoices state={sentOutside.state} setState={sentOutside.setState} info={sentOutside.info} allowAppEmail={false} />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || sentOutside.choices.length === 0} onClick={() => send('offer_sent', { sending: sentOutside.choices })} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Mark offer as sent</button>
                <button type="button" disabled={busy} onClick={() => { setPanel(null); setError(''); }} className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">Cancel</button>
              </div>
            </div>
          )}
          {offerSent && offerAnswerBox()}
        </div>
      )}

      {panel === 'declined' && !closed && withdrawBox()}

      {/* Closed: who closed it, and why, told apart clearly */}
      {closed && (
        <div className="space-y-3">
          {candidate.rejected_by_candidate_at ? (
            <div className="p-3.5 rounded-2xl border border-amber-200 bg-amber-50">
              <p className="text-sm font-bold text-amber-950">
                {offerSent ? 'Declined by candidate' : 'Withdrew'} — {declineReasonText(candidate)}
              </p>
              <p className="text-xs text-amber-900/80 mt-0.5">
                On {shortDay(candidate.rejected_by_candidate_at)}
                {candidate.rejected_by_candidate_via === 'link' ? ', answered by the teacher on their offer link' : candidate.rejected_by_candidate_via === 'staff' ? ', recorded by the school' : ''}.
              </p>
            </div>
          ) : (candidate.rejected_by_school_at || candidate.rejected_by_school_reason) ? (
            <div className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50">
              <p className="text-sm font-bold text-rose-900">Rejected — {candidate.rejected_by_school_reason || 'no reason written'}</p>
              {candidate.rejected_by_school_at && <p className="text-xs text-rose-900/80 mt-0.5">On {shortDay(candidate.rejected_by_school_at)}.</p>}
            </div>
          ) : null}
          {can('reopen') ? (
            <button type="button" disabled={busy} onClick={() => send('reopen')} className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
              <RotateCcw className="w-4 h-4" /> Reopen and review again
            </button>
          ) : (
            me && <p className="text-xs text-slate-500">Only the school admin can reopen this decision.</p>
          )}
        </div>
      )}
    </section>
  );
}
