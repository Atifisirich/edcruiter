'use client';

/**
 * Find teachers all year: search the profiles teachers let schools see, and
 * invite them to apply. Contact details stay hidden; the teacher gets an email.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Loader2, MapPin, MessageSquare, Search, Send } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Badge, buttonClass, Card, EmptyState, inputClass, PageHeader, selectClass } from '@/components/admin/ui';
import { netApi } from '@/components/network/api';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';

interface Person {
  handle: string; name: string; headline: string; photo: string; open_to_work: boolean; location: string;
  subjects: string[]; grades: string[]; boards: string[]; qualification: string; experience_band: string; invited: boolean;
}
interface Quota { limit: number; used: number; left: number; month: string }
interface Result { teachers: Person[]; quota: Quota; vacancies: { id: string; title: string }[] }

const BLANK = { q: '', subject: '', city: '', grade: '', board: '', open_to_work: true };

export default function TalentPage() {
  const { schoolId } = useAdmin();
  const [filters, setFilters] = useState(BLANK);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [inviting, setInviting] = useState<Person | null>(null);

  const fetchResult = useCallback((f: typeof BLANK) => {
    const p = new URLSearchParams({ school_id: schoolId, q: f.q, subject: f.subject, city: f.city, grade: f.grade, board: f.board, open_to_work: String(f.open_to_work) });
    return netApi<Result>(`/api/network/talent?${p}`);
  }, [schoolId]);

  const search = async (f: typeof BLANK) => {
    setLoading(true);
    setError('');
    try {
      setResult(await fetchResult(f));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchResult(BLANK).then((r) => { if (!cancelled) setResult(r); }).catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [fetchResult]);

  const field = (key: 'q' | 'subject' | 'city' | 'grade' | 'board', label: string, placeholder: string) => (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <input className={`${inputClass} mt-1`} value={filters[key]} placeholder={placeholder} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Find teachers"
        description="Teachers who made their Edcruiter page visible to schools. Invite the ones you like: they get an email from your school and decide whether to apply. Their phone and email stay private."
        badge={result && <Badge tone={result.quota.left > 0 ? 'indigo' : 'rose'}>{result.quota.left} of {result.quota.limit} invitations left this month</Badge>}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {ok && <OkNote>{ok}</OkNote>}

      <Card>
        <form className="grid grid-cols-1 sm:grid-cols-3 gap-3" onSubmit={(e) => { e.preventDefault(); void search(filters); }}>
          {field('q', 'Keywords', 'Name, skill, past school')}
          {field('subject', 'Subject', 'Mathematics')}
          {field('city', 'City', 'Pune')}
          {field('grade', 'Grade', '9')}
          {field('board', 'Board', 'CBSE')}
          <div className="flex flex-col justify-end gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={filters.open_to_work} onChange={(e) => setFilters({ ...filters, open_to_work: e.target.checked })} />
              Only teachers looking for work
            </label>
            <button type="submit" className={buttonClass('primary')} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Search
            </button>
          </div>
        </form>
      </Card>

      {result && result.teachers.length === 0 && (
        <EmptyState Icon={Search} title="No teachers match yet" description="Try fewer filters. More teachers join every week." />
      )}

      {result && result.teachers.length > 0 && (
        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {result.teachers.map((t) => (
            <li key={t.handle} className="bg-white border border-slate-200 rounded-2xl p-5 flex gap-4">
              <div className="w-14 h-14 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-xl font-bold overflow-hidden shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {t.photo ? <img src={t.photo} alt="" className="w-full h-full object-cover" /> : t.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-slate-900 break-words">{t.name}</p>
                  {t.open_to_work && <Badge tone="emerald">Open to work</Badge>}
                </div>
                {t.headline && <p className="text-sm text-slate-700">{t.headline}</p>}
                <p className="text-xs text-slate-500">
                  {[t.subjects.join(', '), t.grades.length ? `Grades ${t.grades.join(', ')}` : '', t.boards.join(', '), t.experience_band, t.qualification].filter(Boolean).join(' · ')}
                </p>
                {t.location && <p className="text-xs text-slate-500 inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{t.location}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  <a href={`/t/${t.handle}`} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'sm')}>See profile <ExternalLink className="w-3.5 h-3.5" /></a>
                  {t.invited
                    ? <><Badge tone="slate">Invited</Badge><Link href={`/admin/messages?to=${encodeURIComponent(t.handle)}&name=${encodeURIComponent(t.name)}`} className={buttonClass('secondary', 'sm')}><MessageSquare className="w-3.5 h-3.5" /> Message</Link></>
                    : <button type="button" className={buttonClass('primary', 'sm')} disabled={result.quota.left <= 0} onClick={() => { setInviting(t); setOk(''); }}><Send className="w-3.5 h-3.5" /> Invite to apply</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {inviting && result && (
        <InviteDialog
          person={inviting}
          vacancies={result.vacancies}
          onClose={() => setInviting(null)}
          onSend={async (vacancyId, message) => {
            await netApi(`/api/network/talent?school_id=${schoolId}`, 'POST', { handle: inviting.handle, vacancy_id: vacancyId, message });
            setInviting(null);
            setOk(`Invitation sent to ${inviting.name}.`);
            await search(filters);
          }}
        />
      )}
    </div>
  );
}

function InviteDialog({ person, vacancies, onClose, onSend }: {
  person: Person; vacancies: { id: string; title: string }[]; onClose: () => void; onSend: (vacancyId: string, message: string) => Promise<void>;
}) {
  const [vacancy, setVacancy] = useState(vacancies[0]?.id ?? '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="invite-title" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4">
        <h2 id="invite-title" className="text-lg font-bold text-slate-900">Invite {person.name}</h2>
        {error && <ErrorNote>{error}</ErrorNote>}
        <label className="block">
          <span className={labelClass}>For which job</span>
          <select className={`${selectClass} w-full mt-1`} value={vacancy} onChange={(e) => setVacancy(e.target.value)}>
            {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
            <option value="">No particular job: look at our school</option>
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>A short message (optional)</span>
          <textarea className={`${inputClass} mt-1 min-h-24`} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="We liked your demo lesson and think you would fit our Class 9 team." />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass('secondary')} onClick={onClose} disabled={busy}>Cancel</button>
          <button
            type="button"
            className={buttonClass('primary')}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try { await onSend(vacancy, message); } catch (e) { setError((e as Error).message); setBusy(false); }
            }}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send invitation
          </button>
        </div>
      </div>
    </div>
  );
}
