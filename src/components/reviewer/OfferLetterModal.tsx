'use client';

import React, { useState } from 'react';
import { Printer, Send, X, Award } from 'lucide-react';
import type { Candidate, OfferLetterDetails, OfferLetterTemplate, School } from '@/lib/types';
import { fillTemplateParts } from '@/lib/offerTemplates';
import OfferLetterDocument from '@/components/offer/OfferLetterDocument';
import OfferSendChoices, { useSendChoices } from '@/components/offer/OfferSendChoices';

/** The full link to the teacher's offer answer page, on this site. */
export const offerLink = (token: string) =>
  `${typeof window !== 'undefined' ? window.location.origin : ''}/offer/${token}`;

interface OfferLetterModalProps {
  candidate: Candidate;
  school: Pick<School, 'name' | 'primary_contact' | 'logo_url'> | null;
  /** What the letter says: teacher, school, campus, salary, joining date. */
  details: OfferLetterDetails;
  /** The school's own letter, or null for the standard one. */
  template?: Pick<OfferLetterTemplate, 'name' | 'body'> | null;
  /** The filled-in text of a letter that was already sent. */
  sentText?: string;
  /** Set when the letter can be marked sent from here; left out to only view and print a sent letter. */
  send?: { monthly: number; joining_iso: string; campus: string; template_id?: string };
  /** The offer already went out: save a copy instead of marking it sent. */
  recordOnly?: boolean;
  onClose: () => void;
  onDispatched?: (candidate?: Candidate, message?: string) => void;
}

export default function OfferLetterModal({
  candidate,
  school,
  details,
  template,
  sentText,
  send,
  recordOnly = false,
  onClose,
  onDispatched
}: OfferLetterModalProps) {
  const [dispatched, setDispatched] = useState(false);
  const [error, setError] = useState('');
  const sending = !!send && !recordOnly;
  const how = useSendChoices(candidate.id, candidate.phone, true, sending);

  // This document is what actually goes to a hired candidate: it never prints
  // a name or a salary nobody entered. A missing figure shows as missing.
  const shown: OfferLetterDetails = { ...details, school_name: details.school_name || school?.name || '', reporting_authority: details.reporting_authority || school?.primary_contact?.name || '' };
  const parts = sentText !== undefined ? [{ text: sentText }] : template ? fillTemplateParts(template.body, shown) : undefined;
  const missing = parts ? [...new Set(parts.flatMap((p) => ('missing' in p ? [p.label] : [])))] : [];
  // The school's logo; a school that has none gets its first letter instead (the picture fails to load).
  const logo = school?.logo_url || (shown.school_id ? `/api/schools/${encodeURIComponent(shown.school_id)}/logo` : null);

  const salaryValid = !send || send.monthly >= 1000;
  const problems = [
    !shown.school_name && 'School details haven’t loaded. Close this and open it again.',
    !salaryValid && 'Type the offered salary as rupees a month.',
    !shown.branch_name && 'Choose the campus.',
    !shown.joining_date && 'Choose the joining date.',
    missing.length > 0 && `This letter uses something that is not set yet: ${missing.join(', ').toLowerCase()}.`,
    sending && how.choices.length === 0 && 'Choose how the teacher gets the letter.',
  ].filter(Boolean) as string[];
  const canIssue = !!send && problems.length === 0;
  const emailing = sending && how.choices.some((c) => c.channel === 'app_email');

  const handlePrint = () => {
    if (typeof window !== 'undefined') window.print();
  };

  const handleDispatch = async () => {
    if (!canIssue || !send) return; // the button is also disabled, but never trust the click alone for something this consequential
    setDispatched(true);
    setError('');
    try {
      // Recorded as a decision, so it is checked (HR or admin, after the final
      // yes) and appears in the team's activity. The server builds and keeps the letter,
      // emails it when that was chosen, and keeps how it was sent.
      const res = await fetch(`/api/candidates/${candidate.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: recordOnly ? 'offer_record' : 'offer_sent', letter: send, ...(sending ? { sending: how.choices } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDispatched(false);
        setError(data.error || (recordOnly ? 'Could not save the copy.' : 'Could not mark the offer as sent.'));
        return;
      }
      onDispatched?.(data.candidate, data.message);
    } catch {
      setDispatched(false);
      setError('Could not reach the server. Check your connection and try again.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/70 backdrop-blur-sm overflow-y-auto flex justify-center p-4 sm:p-6">
      <div className="bg-white text-zinc-900 max-w-3xl w-full rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden flex flex-col my-auto">

        {/* Action Header Bar */}
        <div className="bg-slate-50 p-4 sm:px-6 border-b border-slate-200 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-orange-600" />
            <span className="font-bold text-zinc-900 text-sm">{send ? 'Preview: the letter as the teacher sees it' : 'Offer letter'}{template ? ` · ${template.name}` : ''}</span>
          </div>

          <div className="flex items-center gap-2">
            {send && (
              <button
                onClick={handleDispatch}
                disabled={dispatched || !canIssue}
                title={!canIssue ? 'Fix the issue below before this offer can be marked sent.' : undefined}
                className="brand-primary-btn px-4 py-1.5 rounded-xl text-xs font-bold shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5 mr-1" />
                <span>{dispatched ? (emailing ? 'Sending…' : 'Saving…') : recordOnly ? 'Save this copy' : emailing ? 'Email it and mark as sent' : 'Mark offer as sent'}</span>
              </button>
            )}
            <button
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-zinc-700 border border-slate-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </button>
            <button
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-xl border border-slate-200 text-zinc-400 hover:text-zinc-700 hover:bg-slate-100 transition-colors ml-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {send && problems.length > 0 && (
          <div className="mx-4 sm:mx-6 mt-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold print:hidden space-y-1">
            <p>Before this offer can be {recordOnly ? 'saved' : 'sent'}:</p>
            <ul className="list-disc pl-4 space-y-0.5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}
        {error && <p role="alert" className="mx-4 sm:mx-6 mt-4 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold print:hidden">{error}</p>}
        {send && <p className="mx-4 sm:mx-6 mt-3 text-[11px] text-slate-500 print:hidden">{recordOnly ? 'Check this matches the letter you sent, then save the copy.' : 'This is exactly what the teacher gets. Print it or save it as a PDF if you hand it over. The letter is kept on their record.'}</p>}

        {sending && (
          <div className="mx-4 sm:mx-6 mt-4 print:hidden">
            <OfferSendChoices state={how.state} setState={how.setState} info={how.info} allowAppEmail />
          </div>
        )}

        {/* Printable Offer Document Body */}
        <div className="p-8 sm:p-12 print:p-0">
          <OfferLetterDocument
            id="printable-offer"
            details={shown}
            logoUrl={logo}
            parts={parts}
            offerUrl={candidate.offer_token ? offerLink(candidate.offer_token) : undefined}
          />
        </div>

      </div>
    </div>
  );
}
