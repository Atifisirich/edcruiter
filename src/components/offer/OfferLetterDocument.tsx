'use client';

import React, { useState } from 'react';
import type { OfferLetterDetails } from '@/lib/types';
import { isRealEmail, monthlyOf, offerRef, salarySplit, type LetterPart } from '@/lib/offerTemplates';

/**
 * The offer letter as the teacher sees it: the school's letterhead (logo,
 * name, campus, reference and date), then the letter. Used everywhere a letter
 * is shown: the preview while a template is written, the preview before an
 * offer is sent, the copy of a sent letter, the teacher's own offer page and
 * the printout. A school's letter comes as filled-in pieces; anything that
 * could not be filled is marked, never shown as a {tag}. Without pieces, the
 * standard letter is drawn from the details.
 */
export default function OfferLetterDocument({
  details,
  logoUrl,
  parts,
  offerUrl,
  id,
}: {
  details: OfferLetterDetails;
  /** The school's logo link, or nothing for a plain letterhead. */
  logoUrl?: string | null;
  /** A school's own letter, filled in. Left out for the standard letter. */
  parts?: LetterPart[];
  /** The teacher's private link to accept or decline, once there is one. */
  offerUrl?: string;
  id?: string;
}) {
  const school = details.school_name || 'School name not set';
  return (
    <div id={id} className="bg-white text-zinc-800 text-sm leading-relaxed space-y-8">
      <Letterhead details={details} logoUrl={logoUrl} />
      {parts ? <SchoolLetter parts={parts} /> : <StandardLetter details={details} school={school} />}
      {offerUrl && (
        <p className="pt-4 border-t border-zinc-200 text-xs text-zinc-600">
          Accept or decline this offer here: <span className="font-mono text-zinc-900 break-all">{offerUrl}</span>
        </p>
      )}
    </div>
  );
}

function Letterhead({ details, logoUrl }: { details: OfferLetterDetails; logoUrl?: string | null }) {
  const [broken, setBroken] = useState(false);
  const school = details.school_name || 'School name not set';
  const showLogo = !!logoUrl && !broken;
  return (
    <div className="flex items-start justify-between gap-4 border-b-2 border-orange-600 pb-5">
      <div className="flex items-center gap-3 min-w-0">
        {showLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl as string} alt={`${school} logo`} onError={() => setBroken(true)} className="h-14 w-auto max-w-[9rem] object-contain shrink-0" />
        ) : (
          <span aria-hidden className="w-11 h-11 rounded-xl bg-orange-600 text-white font-black flex items-center justify-center text-lg shrink-0">
            {(details.school_name || '?').trim().charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-xl font-black text-zinc-900 tracking-tight">{school}</h2>
          {details.branch_name && <p className="text-xs text-zinc-500">{[details.branch_name, details.branch_location].filter(Boolean).join(', ')}</p>}
        </div>
      </div>
      <div className="text-right text-xs text-zinc-500 space-y-0.5 shrink-0">
        <div><strong>Ref:</strong> {offerRef(details)}</div>
        <div><strong>Date:</strong> {details.issue_date}</div>
      </div>
    </div>
  );
}

/** Splits filled pieces into paragraphs at blank lines, keeping single line breaks. */
function paragraphs(parts: LetterPart[]): LetterPart[][] {
  const out: LetterPart[][] = [[]];
  for (const p of parts) {
    if (!('text' in p)) { out[out.length - 1].push(p); continue; }
    p.text.split(/\n[ \t]*\n+/).forEach((chunk, i) => {
      if (i > 0) out.push([]);
      if (chunk) out[out.length - 1].push({ text: chunk });
    });
  }
  return out.filter((para) => para.some((p) => !('text' in p) || p.text.trim()));
}

function SchoolLetter({ parts }: { parts: LetterPart[] }) {
  return (
    <div className="space-y-4">
      {paragraphs(parts).map((para, i) => (
        <p key={i} className="whitespace-pre-line">
          {para.map((p, j) => 'text' in p ? <React.Fragment key={j}>{p.text}</React.Fragment>
            : 'missing' in p ? <mark key={j} className="rounded px-1 bg-amber-100 text-amber-900 ring-1 ring-amber-300 font-semibold">{p.label}: not filled in</mark>
            : <mark key={j} className="rounded px-1 bg-rose-100 text-rose-900 ring-1 ring-rose-300 font-semibold">Unknown item “{p.unknown.replace(/_/g, ' ')}”</mark>)}
        </p>
      ))}
    </div>
  );
}

function StandardLetter({ details: d, school }: { details: OfferLetterDetails; school: string }) {
  const s = salarySplit(monthlyOf(d));
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  const contact = [isRealEmail(d.candidate_email) ? `Email: ${d.candidate_email}` : '', d.candidate_phone ? `Phone: ${d.candidate_phone}` : ''].filter(Boolean).join(' | ');
  const missing = (label: string) => <mark className="rounded px-1 bg-amber-100 text-amber-900 ring-1 ring-amber-300 font-semibold">{label}: not filled in</mark>;
  return (
    <>
      <div className="space-y-1 text-xs">
        <div className="font-bold text-zinc-900">To,</div>
        <div className="text-sm font-black text-zinc-900">{d.candidate_name}</div>
        {contact && <div className="text-zinc-600">{contact}</div>}
        <div className="text-zinc-600">Designation: {d.designation}{d.grade_segment ? ` (${d.grade_segment})` : ''}</div>
        <div className="text-zinc-600">Campus: {d.branch_name || missing('Campus')}</div>
      </div>

      <div className="space-y-3">
        <div className="font-bold text-zinc-900 text-xs border-l-4 border-orange-600 pl-3 py-0.5 bg-orange-50/50">
          Subject: Letter of appointment for the position of {d.designation}
        </div>
        <p>Dear <strong>{d.candidate_name}</strong>,</p>
        <p>
          On behalf of <strong>{school}</strong>, we are pleased to offer you the position of <strong>{d.designation}</strong>
          {d.grade_segment ? ` (${d.grade_segment})` : ''}. This offer follows your assessment, your teaching demonstration and your interviews with us.
        </p>
      </div>

      <div className="space-y-3">
        <h4 className="font-bold text-zinc-900 uppercase text-xs tracking-wider">1. Salary</h4>
        {s.total >= 1000 ? (
          <div className="rounded-2xl border border-zinc-200 overflow-hidden bg-slate-50 text-xs">
            <table className="w-full text-left">
              <thead className="bg-slate-100 text-zinc-700 font-bold border-b border-zinc-200">
                <tr><th className="p-3">Part of salary</th><th className="p-3">Monthly</th><th className="p-3">Yearly</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 text-zinc-800">
                <tr><td className="p-3">Basic salary (50%)</td><td className="p-3 font-mono">{inr(s.basic)}</td><td className="p-3 font-mono">{inr(s.basic * 12)}</td></tr>
                <tr><td className="p-3">House rent allowance (25%)</td><td className="p-3 font-mono">{inr(s.hra)}</td><td className="p-3 font-mono">{inr(s.hra * 12)}</td></tr>
                <tr><td className="p-3">Special allowance</td><td className="p-3 font-mono">{inr(s.special)}</td><td className="p-3 font-mono">{inr(s.special * 12)}</td></tr>
                <tr className="bg-orange-50 font-bold text-orange-950"><td className="p-3">Total</td><td className="p-3 font-mono">{inr(s.total)} a month</td><td className="p-3 font-mono text-orange-700">{inr(s.total * 12)} a year</td></tr>
              </tbody>
            </table>
          </div>
        ) : <p>{missing('Monthly salary')}</p>}
      </div>

      <div className="space-y-3">
        <h4 className="font-bold text-zinc-900 uppercase text-xs tracking-wider">2. Joining and terms</h4>
        <ul className="list-disc pl-5 space-y-1.5 text-zinc-700">
          <li><strong>Joining date:</strong> {d.joining_date || missing('Joining date')}.</li>
          {d.terms?.map((t) => <li key={t}>{t}.</li>)}
          <li><strong>Probation, working hours and notice period:</strong> as set out in {school}&apos;s HR policies, which you accepted during your assessment.</li>
          <li><strong>Child safeguarding:</strong> you are expected to follow the school&apos;s child safeguarding code at all times.</li>
        </ul>
      </div>

      <div className="pt-8 grid grid-cols-2 gap-8 border-t border-zinc-200">
        <div className="space-y-4">
          <div className="font-serif italic text-base text-zinc-800">{d.reporting_authority || '________________'}</div>
          <div className="text-xs text-zinc-600">
            <strong>{d.reporting_authority || missing('Signed by')}</strong><br />
            {school}
          </div>
        </div>
        <div className="space-y-4 text-right">
          <div className="font-serif italic text-base text-zinc-400">Accepted and confirmed</div>
          <div className="text-xs text-zinc-600">
            <strong>{d.candidate_name}</strong><br />
            Teacher&apos;s signature<br />
            Date: ________________
          </div>
        </div>
      </div>
    </>
  );
}
