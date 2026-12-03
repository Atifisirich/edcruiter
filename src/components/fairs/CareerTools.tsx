'use client';

/** What the career pass gives a teacher: masterclass, practice interview, subject test, CV feedback and a certificate. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, buttonClass, Card, CardHeader } from '@/components/admin/ui';
import { inputClass } from '@/components/auth/AuthShell';
import { fairApi } from '@/components/fairs/api';
import { errorText } from '@/components/teacherAccounts/api';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import type { CvFeedback, PracticeRound } from '@/lib/fairs/types';

interface CareerState {
  ai: boolean;
  subjects: string[];
  masterclass_url: string;
  practice_open: string[];
  practice: PracticeRound[];
  practice_left: number;
  tests: { subject: string; score: number | null; at: string | null }[];
  tests_left: number;
  open_test: null | { subject: string; ends_at: string; questions: { q: string; options: string[] }[] };
  pass_mark: number;
  cv: CvFeedback[];
  cv_left: number;
}

export default function CareerTools({ slug }: { slug: string }) {
  const url = `/api/fairs/public/career?slug=${encodeURIComponent(slug)}`;
  const [state, setState] = useState<CareerState | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await fairApi<CareerState>(url));
    } catch (e) {
      setError(errorText(e));
    }
  }, [url]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const run = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await fairApi(url, 'POST', body);
      setDone(message);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <Card><p className="text-sm text-slate-500">{error || 'Loading your career pass…'}</p></Card>;

  return (
    <Card className="space-y-5">
      <CardHeader
        title="Your career pass"
        description="Practice, a subject badge and CV feedback. None of this changes which schools see you or in what order."
        action={<Link href={`/fairs/${slug}/certificate`} className={buttonClass('secondary', 'sm')}>Certificate</Link>}
      />
      <div aria-live="polite" className="space-y-2">
        <ErrorNote>{error}</ErrorNote>
        <OkNote>{done}</OkNote>
      </div>
      {!state.ai && <p className="text-sm text-amber-800">The AI parts of the pass are not switched on yet. They will appear here soon.</p>}

      {state.masterclass_url && (
        <section className="space-y-1">
          <h3 className="font-semibold text-slate-900">Masterclass</h3>
          <a href={state.masterclass_url} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>Watch the recorded masterclass</a>
        </section>
      )}

      <Practice state={state} busy={busy} run={run} />
      <SubjectTest state={state} busy={busy} run={run} />
      <CvReview state={state} busy={busy} run={run} />
    </Card>
  );
}

type Run = (body: Record<string, unknown>, message: string) => Promise<void>;

function Practice({ state, busy, run }: { state: CareerState; busy: boolean; run: Run }) {
  const [answers, setAnswers] = useState<string[]>([]);
  const last = state.practice[state.practice.length - 1];
  return (
    <section className="space-y-3 pt-4 border-t border-slate-200">
      <h3 className="font-semibold text-slate-900">Practice interview <span className="font-normal text-slate-500">({state.practice_left} left)</span></h3>
      {state.practice_open.length > 0 ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run({ action: 'practice_submit', answers }, 'Here is your feedback.').then(() => setAnswers([])); }}>
          <p className="text-sm text-slate-600">Answer as you would in a real interview. A few sentences each.</p>
          {state.practice_open.map((q, i) => (
            <label key={i} className={labelClass}>
              {i + 1}. {q}
              <textarea rows={3} value={answers[i] ?? ''} onChange={(e) => setAnswers(Object.assign([...answers], { [i]: e.target.value }))} className={`${inputClass} mt-1`} />
            </label>
          ))}
          <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>{busy ? 'Marking…' : 'Get feedback'}</button>
        </form>
      ) : state.practice_left > 0 && state.ai && (
        <button type="button" disabled={busy} className={buttonClass('primary', 'sm')} onClick={() => void run({ action: 'practice_start' }, 'Your questions are ready.')}>
          {busy ? 'Writing questions…' : 'Start a practice interview'}
        </button>
      )}
      {last && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-indigo-700">Feedback on your last practice</summary>
          <div className="mt-2 space-y-2 text-sm text-slate-700">
            <p className="whitespace-pre-line">{last.summary}</p>
            {last.feedback.map((f, i) => (
              <div key={i} className="p-2 rounded-lg bg-slate-50 break-words">
                <p className="font-medium">{f.question} <Badge tone={f.score >= 7 ? 'emerald' : f.score >= 4 ? 'amber' : 'rose'}>{f.score}/10</Badge></p>
                <p>{f.comment}</p>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

function SubjectTest({ state, busy, run }: { state: CareerState; busy: boolean; run: Run }) {
  const [subject, setSubject] = useState(state.subjects[0] ?? '');
  const [answers, setAnswers] = useState<number[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const test = state.open_test;
  useEffect(() => {
    if (!test) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [test]);
  const left = test ? Math.max(0, Math.round((Date.parse(test.ends_at) - now) / 1000)) : 0;
  const best = state.tests.filter((t) => t.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];

  return (
    <section className="space-y-3 pt-4 border-t border-slate-200">
      <h3 className="font-semibold text-slate-900">Subject test <span className="font-normal text-slate-500">({state.tests_left} attempts left)</span></h3>
      <p className="text-sm text-slate-600">10 questions in 15 minutes. Score {state.pass_mark}% or more for a badge that schools see next to your name.</p>
      {best && <p className="text-sm">Best so far: <Badge tone={(best.score ?? 0) >= state.pass_mark ? 'emerald' : 'slate'}>{best.subject} {best.score}%</Badge></p>}
      {test ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run({ action: 'test_submit', answers }, 'Test marked.').then(() => setAnswers([])); }}>
          <p className="text-sm font-semibold text-slate-900">{test.subject} · {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left</p>
          {test.questions.map((q, i) => (
            <fieldset key={i} className="space-y-1">
              <legend className="text-sm font-medium text-slate-900">{i + 1}. {q.q}</legend>
              {q.options.map((o, n) => (
                <label key={n} className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="radio" name={`q${i}`} checked={answers[i] === n} onChange={() => setAnswers(Object.assign([...answers], { [i]: n }))} className="mt-0.5 accent-indigo-600" />
                  <span>{o}</span>
                </label>
              ))}
            </fieldset>
          ))}
          <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>Submit answers</button>
        </form>
      ) : state.tests_left > 0 && state.ai && (
        state.subjects.length ? (
          <div className="flex flex-wrap items-end gap-2">
            <label className={labelClass}>
              Subject
              <select value={subject} onChange={(e) => setSubject(e.target.value)} className={`${inputClass} mt-1`}>
                {state.subjects.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
            <button type="button" disabled={busy || !subject} className={buttonClass('primary', 'sm')} onClick={() => void run({ action: 'test_start', subject }, 'The test has started. The clock is running.')}>
              {busy ? 'Getting the test…' : 'Start the test'}
            </button>
          </div>
        ) : <p className="text-sm text-amber-800">Add your subjects to your profile to take a test.</p>
      )}
    </section>
  );
}

function CvReview({ state, busy, run }: { state: CareerState; busy: boolean; run: Run }) {
  const [error, setError] = useState('');
  const last = state.cv[state.cv.length - 1];
  const pick = async (file: File | undefined) => {
    setError('');
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return setError('The PDF is larger than 3 MB.');
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('Could not read the file.'));
      r.readAsDataURL(file);
    }).catch((e: Error) => { setError(e.message); return ''; });
    if (data) await run({ action: 'cv', pdf: data }, 'Here is the feedback on your CV.');
  };
  return (
    <section className="space-y-3 pt-4 border-t border-slate-200">
      <h3 className="font-semibold text-slate-900">CV feedback <span className="font-normal text-slate-500">({state.cv_left} left)</span></h3>
      <ErrorNote>{error}</ErrorNote>
      {state.cv_left > 0 && state.ai && (
        <label className={labelClass}>
          {busy ? 'Reading your CV…' : 'Choose your CV (PDF, up to 3 MB)'}
          <input type="file" accept="application/pdf" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} className="mt-1 block text-sm" />
        </label>
      )}
      {last && (
        <div className="space-y-2 text-sm text-slate-700 break-words">
          <p className="font-medium text-slate-900">What works</p>
          <ul className="list-disc pl-5">{last.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul>
          <p className="font-medium text-slate-900">What to change</p>
          <ul className="list-disc pl-5">{last.fixes.map((x, i) => <li key={i}>{x}</li>)}</ul>
          <p className="font-medium text-slate-900">A summary you could use at the top</p>
          <p className="p-2 rounded-lg bg-slate-50 whitespace-pre-line">{last.summary}</p>
        </div>
      )}
    </section>
  );
}
