'use client';

/** The platform owner's network controls: reports, blocked teachers, school invite limits and courses. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Trash2 } from 'lucide-react';
import { Badge, buttonClass, Card, CardHeader, inputClass, PageHeader } from '@/components/admin/ui';
import { netApi } from '@/components/network/api';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import type { Course } from '@/lib/network/types';

const API = '/api/network/admin';

interface View {
  reports: {
    id: string; target: string; ref_id: string; reason: string; status: 'open' | 'closed'; closed_note: string; created_at: string;
    reporter: string; about: string; about_teacher: string; content: { text: string; hidden: boolean } | null;
  }[];
  blocks: { teacher_id: string; name: string; reason: string; created_at: string }[];
  schools: { id: string; name: string; invites_per_month: number; used: number }[];
  counts: Record<string, number>;
  courses: (Course & { enrolled: number })[];
}

type Draft = Pick<Course, 'slug' | 'title' | 'summary' | 'lessons' | 'quiz' | 'pass_mark' | 'published'>;
const blankCourse = (): Draft => ({ slug: '', title: '', summary: '', lessons: [], quiz: [], pass_mark: 70, published: false });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function NetworkAdminPage() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => { netApi<View>(API).then(setView).catch((e) => setError(e.message)); }, []);

  const act = async (body: Record<string, unknown>, done: string) => {
    setError('');
    setOk('');
    try {
      setView(await netApi<View>(API, 'POST', body));
      setOk(done);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  if (!view) return <div className="max-w-6xl mx-auto p-6">{error ? <ErrorNote>{error}</ErrorNote> : 'Loading…'}</div>;
  const reports = view.reports.filter((r) => showClosed || r.status === 'open');
  const blocked = new Set(view.blocks.map((b) => b.teacher_id));

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <Link href="/superadmin" className="text-sm text-indigo-700 font-semibold">Back to super admin</Link>
      <PageHeader title="Teacher network" description="Reports, blocked teachers, how many teachers each school may invite, and courses." />
      {error && <ErrorNote>{error}</ErrorNote>}
      {ok && <OkNote>{ok}</OkNote>}

      <div className="flex flex-wrap gap-2">
        {Object.entries(view.counts).map(([k, v]) => <Badge key={k} tone="slate">{k.replace('_', ' ')}: {v}</Badge>)}
      </div>

      <Card>
        <CardHeader
          title={`Reports (${view.reports.filter((r) => r.status === 'open').length} open)`}
          action={<label className="text-sm text-slate-600 inline-flex items-center gap-2"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed</label>}
        />
        {reports.length === 0 ? <p className="text-sm text-slate-500">Nothing to look at.</p> : (
          <ul className="divide-y divide-slate-100">
            {reports.map((r) => (
              <li key={r.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={r.status === 'open' ? 'amber' : 'slate'}>{r.status}</Badge>
                  <span className="font-semibold text-slate-900">{r.target}</span>
                  <span className="text-slate-500">by {r.about || 'unknown'} · reported by {r.reporter} · {day(r.created_at)}</span>
                  {r.content?.hidden && <Badge tone="rose">hidden</Badge>}
                </div>
                <p className="text-sm text-slate-700"><span className="font-semibold">Reason:</span> {r.reason}</p>
                {r.content ? <blockquote className="text-sm text-slate-700 bg-slate-50 rounded-lg p-3 whitespace-pre-line break-words">{r.content.text}</blockquote> : <p className="text-sm text-slate-400">The item was deleted.</p>}
                {r.target === 'page' && <a href={`/t/${r.ref_id}`} target="_blank" rel="noopener noreferrer" className="text-sm text-indigo-700 font-semibold">Open the page</a>}
                {r.status === 'closed' ? <p className="text-xs text-slate-500">Closed: {r.closed_note}</p> : (
                  <div className="flex flex-wrap gap-2">
                    {r.content && <button type="button" className={buttonClass('danger', 'sm')} onClick={() => act({ action: 'close_report', id: r.id, hide: true }, 'Hidden and closed.')}>Hide it</button>}
                    <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => act({ action: 'close_report', id: r.id, hide: false }, 'Closed with no action.')}>Nothing wrong</button>
                    {r.about_teacher && !blocked.has(r.about_teacher) && (
                      <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => { const reason = window.prompt(`Why block ${r.about}?`); if (reason) void act({ action: 'block', teacher_id: r.about_teacher, reason }, `${r.about} is blocked.`); }}>Block {r.about}</button>
                    )}
                  </div>
                )}
                {r.status === 'closed' && r.content?.hidden && r.target !== 'page' && (
                  <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => act({ action: 'unhide', target: r.target, id: r.ref_id }, 'Shown again.')}>Show it again</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Blocked teachers" description="They can read but cannot post, comment, endorse or recommend." />
        {view.blocks.length === 0 ? <p className="text-sm text-slate-500">Nobody is blocked.</p> : (
          <ul className="divide-y divide-slate-100">
            {view.blocks.map((b) => (
              <li key={b.teacher_id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm"><span className="font-semibold">{b.name}</span> <span className="text-slate-500">· {b.reason} · {day(b.created_at)}</span></p>
                <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => act({ action: 'unblock', teacher_id: b.teacher_id }, `${b.name} is unblocked.`)}>Unblock</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Teacher invitations a month" description="How many teachers each school may invite from Find teachers. Used is this month." />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th className="py-2 pr-3 font-medium">School</th><th className="py-2 pr-3 font-medium">Used</th><th className="py-2 font-medium">A month</th></tr></thead>
            <tbody>
              {view.schools.map((s) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="py-2 pr-3">{s.name}</td>
                  <td className="py-2 pr-3">{s.used}</td>
                  <td className="py-2">
                    <input
                      type="number" min={0} max={10000} defaultValue={s.invites_per_month} aria-label={`Invitations a month for ${s.name}`}
                      className={`${inputClass} w-28`}
                      onBlur={(e) => { const n = Number(e.target.value); if (n !== s.invites_per_month) void act({ action: 'quota', school_id: s.id, invites_per_month: n }, `${s.name}: ${n} a month.`); }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader title="Courses" action={!draft && <button type="button" className={buttonClass('primary', 'sm')} onClick={() => setDraft(blankCourse())}><Plus className="w-4 h-4" /> New course</button>} />
        {draft ? (
          <CourseEditor
            draft={draft}
            isNew={!view.courses.some((c) => c.slug === draft.slug)}
            onChange={setDraft}
            onCancel={() => setDraft(null)}
            onSave={async () => { if (await act({ action: 'save_course', course: draft }, 'Course saved.')) setDraft(null); }}
          />
        ) : view.courses.length === 0 ? <p className="text-sm text-slate-500">No courses yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {view.courses.map((c) => (
              <li key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">{c.title} {c.published ? <Badge tone="emerald">Published</Badge> : <Badge tone="slate">Draft</Badge>}</p>
                  <p className="text-sm text-slate-500">/courses/{c.slug} · {c.lessons.length} lessons · {c.quiz.length} questions · {c.enrolled} started</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setDraft({ slug: c.slug, title: c.title, summary: c.summary, lessons: c.lessons, quiz: c.quiz, pass_mark: c.pass_mark, published: c.published })}>Edit</button>
                  {c.enrolled === 0 && <button type="button" className={buttonClass('ghost', 'sm')} aria-label={`Delete ${c.title}`} onClick={() => window.confirm(`Delete ${c.title}?`) && act({ action: 'delete_course', slug: c.slug }, 'Course deleted.')}><Trash2 className="w-4 h-4" /></button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function CourseEditor({ draft, isNew, onChange, onCancel, onSave }: { draft: Draft; isNew: boolean; onChange: (d: Draft) => void; onCancel: () => void; onSave: () => void }) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block"><span className={labelClass}>Title</span><input className={`${inputClass} mt-1`} value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label className="block"><span className={labelClass}>Web name {isNew ? '' : '(cannot change)'}</span><input className={`${inputClass} mt-1`} value={draft.slug} disabled={!isNew} onChange={(e) => set({ slug: e.target.value })} placeholder="classroom-management-basics" /></label>
      </div>
      <label className="block"><span className={labelClass}>Summary</span><textarea className={`${inputClass} mt-1`} value={draft.summary} onChange={(e) => set({ summary: e.target.value })} /></label>

      <section className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-semibold">Lessons</h3><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => set({ lessons: [...draft.lessons, { id: '', title: '', video_url: '', notes: '' }] })}><Plus className="w-4 h-4" /> Lesson</button></div>
        {draft.lessons.map((l, i) => {
          const upd = (patch: Partial<typeof l>) => set({ lessons: draft.lessons.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div key={i} className="border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex gap-2">
                <input className={inputClass} aria-label={`Lesson ${i + 1} title`} placeholder={`Lesson ${i + 1} title`} value={l.title} onChange={(e) => upd({ title: e.target.value })} />
                <button type="button" className={buttonClass('ghost', 'sm')} aria-label={`Remove lesson ${i + 1}`} onClick={() => set({ lessons: draft.lessons.filter((_, j) => j !== i) })}><Trash2 className="w-4 h-4" /></button>
              </div>
              <input className={inputClass} aria-label={`Lesson ${i + 1} video`} placeholder="YouTube, Google Drive or Vimeo link (optional)" value={l.video_url} onChange={(e) => upd({ video_url: e.target.value })} />
              <textarea className={inputClass} aria-label={`Lesson ${i + 1} notes`} placeholder="Notes" value={l.notes} onChange={(e) => upd({ notes: e.target.value })} />
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-semibold">Quiz</h3><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => set({ quiz: [...draft.quiz, { q: '', options: ['', ''], answer: 0 }] })}><Plus className="w-4 h-4" /> Question</button></div>
        {draft.quiz.map((q, i) => {
          const upd = (patch: Partial<typeof q>) => set({ quiz: draft.quiz.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div key={i} className="border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex gap-2">
                <input className={inputClass} aria-label={`Question ${i + 1}`} placeholder={`Question ${i + 1}`} value={q.q} onChange={(e) => upd({ q: e.target.value })} />
                <button type="button" className={buttonClass('ghost', 'sm')} aria-label={`Remove question ${i + 1}`} onClick={() => set({ quiz: draft.quiz.filter((_, j) => j !== i) })}><Trash2 className="w-4 h-4" /></button>
              </div>
              {q.options.map((o, j) => (
                <label key={j} className="flex items-center gap-2">
                  <input type="radio" name={`answer${i}`} checked={q.answer === j} onChange={() => upd({ answer: j })} aria-label={`Answer ${j + 1} is right`} />
                  <input className={inputClass} placeholder={`Answer ${j + 1}`} value={o} onChange={(e) => upd({ options: q.options.map((x, k) => (k === j ? e.target.value : x)) })} />
                </label>
              ))}
              {q.options.length < 6 && <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => upd({ options: [...q.options, ''] })}><Plus className="w-4 h-4" /> Answer</button>}
              <p className="text-xs text-slate-500">Pick the circle next to the right answer.</p>
            </div>
          );
        })}
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center gap-2 text-sm"><span className={labelClass}>Pass mark %</span><input type="number" min={1} max={100} className={`${inputClass} w-24`} value={draft.pass_mark} onChange={(e) => set({ pass_mark: Number(e.target.value) })} /></label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.published} onChange={(e) => set({ published: e.target.checked })} /> Published (teachers can see it)</label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass('secondary')} onClick={onCancel}>Cancel</button>
        <button type="button" className={buttonClass('primary')} onClick={onSave}>Save course</button>
      </div>
    </div>
  );
}
