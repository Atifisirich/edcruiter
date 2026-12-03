'use client';

/** One course: lessons to watch and tick off, then the quiz. */

import React, { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, CheckCircle2, Circle, Loader2 } from 'lucide-react';
import { buttonClass, ProgressBar } from '@/components/admin/ui';
import { netApi, NetApiError } from '@/components/network/api';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';
import { videoEmbedUrl } from '@/lib/network/page';

interface Lesson { id: string; title: string; video_url: string; notes: string }
interface Course {
  slug: string; title: string; summary: string; lessons: Lesson[]; pass_mark: number; quiz: { q: string; options: string[] }[];
  progress: { done_lessons: string[]; best_score: number | null; passed: boolean; certificate_id: string } | null;
}
interface Result { score: number; right: number; total: number; passed: boolean; pass_mark: number; certificate_id: string }

export default function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [course, setCourse] = useState<Course | null>(null);
  const [open, setOpen] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needSignIn, setNeedSignIn] = useState(false);

  const take = useCallback((c: Course) => { setCourse(c); setAnswers((a) => (a.length === c.quiz.length ? a : c.quiz.map(() => null))); }, []);
  useEffect(() => { netApi<Course>(`/api/network/courses?slug=${encodeURIComponent(slug)}`).then(take).catch((e) => setError(e.message)); }, [slug, take]);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      return await netApi<unknown>('/api/network/courses', 'POST', { slug, ...body });
    } catch (e) {
      if (e instanceof NetApiError && e.status === 401) setNeedSignIn(true);
      else setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (!course) return <div className="max-w-3xl mx-auto px-4 py-10">{error ? <ErrorNote>{error}</ErrorNote> : <p className="text-slate-500">Loading…</p>}</div>;
  const done = new Set(course.progress?.done_lessons ?? []);
  const lesson = course.lessons[open];
  const embed = lesson?.video_url ? videoEmbedUrl(lesson.video_url) : null;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-5">
      <Link href="/courses" className="text-sm text-indigo-700 font-semibold">All courses</Link>
      <header className="space-y-2">
        <h1 className="text-3xl font-black text-slate-900">{course.title}</h1>
        {course.summary && <p className="text-slate-600">{course.summary}</p>}
        <ProgressBar percent={Math.round((done.size / Math.max(1, course.lessons.length)) * 100)} />
      </header>
      {needSignIn && <ErrorNote>Sign in to save progress and take the quiz. <Link href="/teacher/account" className="underline font-semibold">Sign in</Link></ErrorNote>}
      {error && <ErrorNote>{error}</ErrorNote>}
      {course.progress?.passed && (
        <OkNote>You passed this course. <Link href={`/certificates/${course.progress.certificate_id}`} className="underline font-semibold">See your certificate</Link></OkNote>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-5">
        <ol className="bg-white border border-slate-200 rounded-2xl p-3 space-y-1 lg:self-start">
          {course.lessons.map((l, i) => (
            <li key={l.id}>
              <button type="button" onClick={() => setOpen(i)} className={`w-full flex items-center gap-2 text-left text-sm px-2 py-2 rounded-lg ${open === i ? 'bg-indigo-50 text-indigo-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                {done.has(l.id) ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <Circle className="w-4 h-4 text-slate-300 shrink-0" />}
                {i + 1}. {l.title}
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setOpen(course.lessons.length)} className={`w-full flex items-center gap-2 text-left text-sm px-2 py-2 rounded-lg ${open === course.lessons.length ? 'bg-indigo-50 text-indigo-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
              <Award className="w-4 h-4 shrink-0" /> Quiz
            </button>
          </li>
        </ol>

        {lesson ? (
          <article className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 min-w-0">
            <h2 className="text-xl font-bold text-slate-900">{lesson.title}</h2>
            {embed && (
              <div className="aspect-video rounded-xl overflow-hidden bg-slate-900">
                <iframe src={embed} title={lesson.title} className="w-full h-full" allow="encrypted-media; picture-in-picture; fullscreen" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
              </div>
            )}
            {lesson.video_url && !embed && <a href={lesson.video_url} target="_blank" rel="noopener noreferrer" className="text-indigo-700 font-semibold underline">Watch the video</a>}
            {lesson.notes && <p className="text-slate-700 whitespace-pre-line">{lesson.notes}</p>}
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                className={buttonClass(done.has(lesson.id) ? 'secondary' : 'primary')}
                disabled={busy}
                onClick={async () => {
                  const c = (await send({ action: 'lesson', lesson_id: lesson.id, done: !done.has(lesson.id) })) as Course | null;
                  if (c) { take(c); if (!done.has(lesson.id)) setOpen(open + 1); }
                }}
              >
                {done.has(lesson.id) ? 'Mark as not done' : 'Done, next'}
              </button>
            </div>
          </article>
        ) : (
          <form
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 min-w-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = (await send({ action: 'quiz', answers })) as { result: Result; course: Course } | null;
              if (r) { setResult(r.result); take(r.course); }
            }}
          >
            <h2 className="text-xl font-bold text-slate-900">Quiz</h2>
            <p className="text-sm text-slate-600">Get {course.pass_mark}% or more to pass. You can try again.{course.progress?.best_score != null ? ` Your best so far: ${course.progress.best_score}%.` : ''}</p>
            {result && (result.passed
              ? <OkNote>You got {result.right} of {result.total} ({result.score}%). You passed! <Link href={`/certificates/${result.certificate_id}`} className="underline font-semibold">See your certificate</Link></OkNote>
              : <ErrorNote>You got {result.right} of {result.total} ({result.score}%). You need {result.pass_mark}%. Look at the lessons again and try once more.</ErrorNote>)}
            {course.quiz.map((q, i) => (
              <fieldset key={i} className="space-y-2">
                <legend className="font-semibold text-slate-900">{i + 1}. {q.q}</legend>
                {q.options.map((o, j) => (
                  <label key={j} className="flex items-start gap-2 text-slate-700">
                    <input type="radio" name={`q${i}`} checked={answers[i] === j} onChange={() => setAnswers(answers.map((a, k) => (k === i ? j : a)))} className="mt-1" />
                    {o}
                  </label>
                ))}
              </fieldset>
            ))}
            <button type="submit" className={buttonClass('primary')} disabled={busy || answers.some((a) => a === null)}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Submit answers
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
