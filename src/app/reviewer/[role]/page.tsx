'use client';

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Video, CheckCircle2, XCircle, Clock, Sparkles, Calendar, ExternalLink, Loader2, ClipboardCheck,
  History, RefreshCw, Search, LogOut, Globe, ChevronDown, AlertCircle,
} from 'lucide-react';
import { Candidate, ScheduledInterview } from '@/lib/types';
import { SLOKA_SCHOOL_ID } from '@/lib/defaultData';
import { allRoundsOf, canDecideRound, currentRound, roundsForCandidate } from '@/lib/reviewRounds';
import CandidateProfileModal from '@/components/reviewer/CandidateProfileModal';
import { useReviewAccess } from '@/components/reviewer/useReviewAccess';
import BrandMark from '@/components/shared/BrandMark';
import NotificationBell from '@/components/shared/NotificationBell';
import AvailabilityCard from '@/components/reviewer/AvailabilityCard';
import { BUCKET_LABEL, BUCKET_ORDER, SCHEDULE_LABEL, WAITING_LONG_DAYS, groupWaiting, interviewsToday, outcomeOf, scheduleOf } from '@/lib/reviewerDesk';
import { AdminContext } from '@/components/admin/adminContext';
import { Badge, Card, EmptyState, PageHeader, buttonClass, inputClass } from '@/components/admin/ui';

/**
 * A reviewer's home. The rounds they review are set by the school admin in
 * Settings, so this shows the teachers waiting for this person's yes or no,
 * the interviews HR has scheduled with them, and what they have already
 * decided. The old /reviewer/rm, /ih and /coo addresses all land here.
 */

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** "Starts in 20 min", "Today", "Tomorrow" — what a reviewer wants to know at a glance. */
function startsIn(iso: string): { text: string; tone: 'amber' | 'indigo' | 'slate' | 'rose' } {
  const mins = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (mins < -60) return { text: 'Time has passed', tone: 'rose' };
  if (mins <= 0) return { text: 'Happening now', tone: 'amber' };
  if (mins < 60) return { text: `Starts in ${mins} min`, tone: 'amber' };
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return { text: 'Today', tone: 'indigo' };
  if (d.toDateString() === new Date(Date.now() + 86_400_000).toDateString()) return { text: 'Tomorrow', tone: 'indigo' };
  return { text: whenLabel(iso).split(',')[0], tone: 'slate' };
}

export default function ReviewerHomePage() {
  const access = useReviewAccess();
  // Inside the dashboard frame the side panel and top bar are already there.
  const inShell = useContext(AdminContext) !== null;
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reportId, setReportId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [deskTab, setDeskTab] = useState<'waiting' | 'done'>('waiting');
  const [doneFilter, setDoneFilter] = useState<'all' | 'yes' | 'no'>('all');
  const workRef = useRef<HTMLElement>(null);
  const scheduleRef = useRef<HTMLElement>(null);
  const [email, setEmail] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);

  // HR-scheduled interviews assigned to whoever is signed in right now.
  const [myInterviews, setMyInterviews] = useState<ScheduledInterview[]>([]);

  const schoolId =
    (typeof window !== 'undefined' && localStorage.getItem('edcruiter_school_id')) || SLOKA_SCHOOL_ID;

  const load = useCallback(async () => {
    try {
      const [candRes, intvRes] = await Promise.all([
        fetch(`/api/candidates?school_id=${schoolId}`),
        fetch(`/api/interviews?mine=1&school_id=${schoolId}`),
      ]);
      const candData = await candRes.json().catch(() => ({}));
      const intvData = await intvRes.json().catch(() => ({}));
      if (!candRes.ok) throw new Error(candData.error || 'Could not load the teachers.');
      setCandidates(candData.candidates || []);
      // Every interview with this person: past ones say who is due a review.
      setMyInterviews(intvData.interviews || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  const refresh = () => { setLoading(true); setLoadError(''); load(); };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on arrival; state is set after the fetch resolves
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    fetch('/api/auth/me').then((r) => (r.ok ? r.json() : null)).then((m) => { if (m?.email) setEmail(m.email); }).catch(() => {});
  }, []);

  // Close the account menu when clicking elsewhere.
  useEffect(() => {
    if (!accountOpen) return;
    const close = (e: MouseEvent) => { if (!accountRef.current?.contains(e.target as Node)) setAccountOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [accountOpen]);

  const me = access?.me;
  const rounds = useMemo(() => access?.rounds ?? [], [access]);
  const everyRound = useMemo(() => allRoundsOf(rounds, access?.branch_rounds), [rounds, access]);
  const myRounds = me ? everyRound.filter((r) => canDecideRound(me, r)) : [];

  const waiting = useMemo(() => {
    if (!me) return [];
    const mine = candidates
      .filter((c) => c.status !== 'rejected' && !c.rejected_by_school_at && !c.selected_at && (c.shortlist_status === 'shortlisted' || c.status === 'passed'))
      .map((c) => ({ c, round: currentRound(c, roundsForCandidate(rounds, access?.branch_rounds, c)) }))
      // Only the teachers HR gave to this person, for the round they are on, who still need a review.
      .filter((x) => x.round && canDecideRound(me, x.round) && x.c.round_assignments?.[x.round.id]?.user_id === me.id && !x.c.round_reviews?.[x.round.id]);
    return groupWaiting(mine.map((x) => ({ c: x.c, roundId: x.round!.id })), myInterviews);
  }, [candidates, rounds, access, me, myInterviews]);

  const filteredWaiting = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return waiting;
    return waiting.filter(({ c }) => `${c.name} ${c.applied_subject} ${c.applied_segment}`.toLowerCase().includes(q));
  }, [waiting, search]);

  // Everything this reviewer has said: report cards, and the older yes or no answers.
  const decidedByMe = useMemo(() => {
    if (!me) return [];
    type Row = { key: string; c: Candidate; round: string; approved: boolean; opinion: string; at: string; score?: number };
    const rows: Row[] = [];
    for (const c of candidates) {
      for (const [roundId, rv] of Object.entries(c.round_reviews ?? {})) {
        if (rv.reviewer_id === me.id) rows.push({ key: `${c.id}-${roundId}`, c, round: roundId, approved: rv.recommendation === 'approve', opinion: rv.opinion, at: rv.submitted_at, score: rv.average });
      }
      for (const d of c.interview_decisions ?? []) {
        if (d.reviewer_id === me.id) rows.push({ key: `${c.id}-${d.decided_at}`, c, round: d.round, approved: d.decision === 'accepted', opinion: d.reason, at: d.decided_at });
      }
    }
    return rows.sort((x, y) => y.at.localeCompare(x.at));
  }, [candidates, me]);

  const schedule = useMemo(() => scheduleOf(myInterviews), [myInterviews]);
  const todayCount = useMemo(() => interviewsToday(myInterviews), [myInterviews]);
  const dueCount = waiting.filter((w) => w.bucket === 'review_due').length;
  // On a phone, an interview starting within the hour comes before the lists.
  const nextIsSoon = !!schedule.next && startsIn(schedule.next.scheduled_at).tone === 'amber';
  const shownDone = doneFilter === 'all' ? decidedByMe : decidedByMe.filter((r) => r.approved === (doneFilter === 'yes'));

  const candidateFor = (id: string) => candidates.find((c) => c.id === id);
  const roundName = (id: string) => everyRound.find((r) => r.id === id)?.name ?? id;

  const initial = (me?.name || email || 'R').trim().charAt(0).toUpperCase();

  const topBar = (
    <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size="md" />
          {me && <Badge tone="indigo" className="hidden sm:inline-flex">{me.role_name}</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={refresh} disabled={loading} className={buttonClass('ghost', 'sm')} aria-label="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> <span className="hidden sm:inline">Refresh</span>
          </button>
          <NotificationBell schoolId={schoolId} />
          <div className="relative" ref={accountRef}>
            <button
              type="button"
              aria-label="Account"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen((o) => !o)}
              className="flex items-center gap-1 pl-1 pr-2 py-1 rounded-full hover:bg-slate-100 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-full bg-slate-800 text-white text-sm font-semibold flex items-center justify-center">{initial}</span>
              <ChevronDown className="w-4 h-4 text-slate-400 hidden sm:block" />
            </button>
            {accountOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white shadow-xl p-1.5 z-50">
                <div className="px-3 py-2.5 border-b border-slate-100">
                  <p className="text-sm font-semibold text-slate-900 truncate">{me?.name || 'Signed in'}</p>
                  {email && <p className="text-xs text-slate-500 truncate">{email}</p>}
                </div>
                <Link href="/" className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50">
                  <Globe className="w-4 h-4 text-slate-400" /> Visit the website
                </Link>
                <a href="/api/auth/logout" className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-50">
                  <LogOut className="w-4 h-4 text-slate-400" /> Log out
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );

  const shell = (body: React.ReactNode) => inShell ? <div className="space-y-6">{body}</div> : (
    <div className="min-h-screen bg-slate-50">
      {topBar}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">{body}</main>
    </div>
  );

  if (loading && !access && !candidates.length) {
    return shell(<div className="h-48 flex items-center justify-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>);
  }

  if (loadError) {
    return shell(
      <Card>
        <EmptyState
          Icon={AlertCircle}
          title="We could not load your reviews"
          description={loadError}
          action={<button type="button" onClick={refresh} className={buttonClass('primary')}><RefreshCw className="w-4 h-4" /> Try again</button>}
        />
      </Card>
    );
  }

  if (!access) {
    // The sign-in details have not arrived (or the session ended).
    return shell(
      <Card>
        <EmptyState
          Icon={AlertCircle}
          title="Checking who you are…"
          description="If this stays here, your session may have ended. Log in again to continue."
          action={<a href="/login?next=/reviewer/ih" className={buttonClass('primary')}>Log in again</a>}
        />
      </Card>
    );
  }

  return shell(
    <>
      <PageHeader
        title={`Welcome, ${(me?.name || '').split(' ')[0] || 'reviewer'}`}
        description={
          myRounds.length
            ? `You give the yes or no in: ${myRounds.map((r) => r.name).join(', ')}.`
            : 'You are not assigned to a review round yet. The school admin chooses who reviews each round in Settings.'
        }
      />

      {/* The three numbers, each a way into its list */}
      <div className="grid grid-cols-3 gap-3">
        <DeskStat
          label="To review"
          value={waiting.length}
          hint={dueCount ? `${dueCount} review${dueCount === 1 ? '' : 's'} due` : waiting.length ? 'Waiting for you' : 'All caught up'}
          tone={dueCount ? 'rose' : 'amber'}
          Icon={ClipboardCheck}
          onClick={() => { setDeskTab('waiting'); workRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
        />
        <DeskStat
          label="Interviews today"
          value={todayCount}
          hint={schedule.next ? `Next: ${startsIn(schedule.next.scheduled_at).text}` : 'Nothing booked'}
          tone="indigo"
          Icon={Calendar}
          onClick={() => scheduleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        />
        <DeskStat
          label="Reviews given"
          value={decidedByMe.length}
          hint="See what happened next"
          tone="emerald"
          Icon={CheckCircle2}
          onClick={() => { setDeskTab('done'); workRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
        />
      </div>

      {/* Two halves that fit the screen: the work on the left, the schedule on the right. Each scrolls on its own. */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 lg:h-[calc(100dvh-21rem)] lg:min-h-[20rem]">
        {/* LEFT: my work */}
        <section ref={workRef} aria-label="My work" className="lg:col-span-3 min-h-0 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs scroll-mt-20">
          <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="tablist" aria-label="My work" className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-sm font-semibold">
                {([['waiting', `Waiting for me (${waiting.length})`], ['done', `Done by me (${decidedByMe.length})`]] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={deskTab === k}
                    onClick={() => setDeskTab(k)}
                    className={`px-3 py-1.5 rounded-[10px] cursor-pointer transition-colors ${deskTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {deskTab === 'done' && decidedByMe.length > 0 && (
                <div role="group" aria-label="Show" className="inline-flex gap-1 text-xs font-semibold">
                  {([['all', 'All'], ['yes', 'I said yes'], ['no', 'I said no']] as const).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={doneFilter === k}
                      onClick={() => setDoneFilter(k)}
                      className={`px-2.5 py-1 rounded-full border cursor-pointer ${doneFilter === k ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {deskTab === 'waiting' && waiting.length > 4 && (
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or subject"
                  aria-label="Search teachers waiting for you"
                  className={`${inputClass} pl-9`}
                />
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-2">
            {deskTab === 'waiting' ? (
              waiting.length === 0 ? (
                <EmptyState Icon={ClipboardCheck} title="You are all caught up" description="No teachers are allocated to you right now. When HR gives you one, you are told in the bell and it shows here." />
              ) : filteredWaiting.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No one matches “{search}”.</p>
              ) : (
                BUCKET_ORDER.map((b) => {
                  const rows = filteredWaiting.filter((w) => w.bucket === b);
                  if (rows.length === 0) return null;
                  return (
                    <div key={b} className="py-2">
                      <p className={`text-[11px] font-bold uppercase tracking-wide mb-1 ${b === 'review_due' ? 'text-rose-700' : 'text-slate-500'}`}>
                        {BUCKET_LABEL[b]} ({rows.length})
                      </p>
                      <ul className="divide-y divide-slate-100">
                        {rows.map((w) => (
                          <li key={w.c.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">{w.c.name}</p>
                              <p className="text-xs text-slate-500 truncate">{[w.c.applied_subject, w.c.applied_segment].filter(Boolean).join(' · ')}</p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <Badge tone="slate">{roundName(w.roundId)}</Badge>
                                {w.waitingDays !== null && (
                                  <Badge tone={w.waitingDays >= WAITING_LONG_DAYS ? 'amber' : 'slate'}>
                                    {w.waitingDays === 0 ? 'Given today' : `Waiting ${w.waitingDays} day${w.waitingDays === 1 ? '' : 's'}`}
                                  </Badge>
                                )}
                                {w.nextInterview && (
                                  <span className="text-xs text-indigo-700 inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {whenLabel(w.nextInterview.scheduled_at)}</span>
                                )}
                              </div>
                            </div>
                            <button type="button" onClick={() => setReportId(w.c.id)} className={buttonClass(b === 'booked' ? 'secondary' : 'primary', 'sm')}>
                              <Sparkles className="w-4 h-4" /> {b === 'review_due' ? 'Give your review' : b === 'booked' ? 'Read the report' : 'Open report and review'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })
              )
            ) : decidedByMe.length === 0 ? (
              <EmptyState Icon={History} title="No reviews yet" description="Once you send a review, it is kept here with what happened next." />
            ) : shownDone.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">None here.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {shownDone.map((row) => {
                  const next = outcomeOf(row.c);
                  return (
                    <li key={row.key} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button type="button" onClick={() => setReportId(row.c.id)} className="text-left text-sm font-semibold text-slate-900 hover:text-indigo-700 cursor-pointer">
                          {row.c.name} <span className="font-normal text-slate-500">· {roundName(row.round)}{row.score !== undefined ? ` · ${row.score}/100` : ''}</span>
                        </button>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {row.approved
                            ? <Badge tone="emerald"><CheckCircle2 className="w-3.5 h-3.5" /> You said yes</Badge>
                            : <Badge tone="rose"><XCircle className="w-3.5 h-3.5" /> You said no</Badge>}
                          <Badge tone={next.tone}>Now: {next.label}</Badge>
                        </span>
                      </div>
                      {row.opinion && <p className="text-sm text-slate-600 mt-1 line-clamp-2">{row.opinion}</p>}
                      <p className="text-xs text-slate-400 mt-1">{whenLabel(row.at)}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* RIGHT: my schedule */}
        <section ref={scheduleRef} aria-label="My schedule" className={`lg:col-span-2 min-h-0 flex flex-col gap-3 scroll-mt-20 ${nextIsSoon ? 'order-first lg:order-none' : ''}`}>
          <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100">
              <p className="text-base font-semibold text-slate-900">My schedule ({schedule.total})</p>
              <p className="text-xs text-slate-500">Interviews HR booked with you.</p>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3 space-y-4">
              {!schedule.next ? (
                <div className="py-6 text-center">
                  <Calendar className="w-6 h-6 text-slate-300 mx-auto" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">Nothing booked with you</p>
                  <p className="text-xs text-slate-500">Add your free times below and HR books into them.</p>
                </div>
              ) : (
                <>
                  {(() => {
                    const intv = schedule.next;
                    const c = candidateFor(intv.candidate_id);
                    const soon = startsIn(intv.scheduled_at);
                    return (
                      <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">Next interview</p>
                          <Badge tone={soon.tone}>{soon.text}</Badge>
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{c?.name || 'Candidate'} <span className="font-normal text-slate-500">· {roundName(intv.round)}</span></p>
                          <p className="text-xs text-slate-500">{[c?.applied_subject, c?.applied_segment].filter(Boolean).join(' · ')}</p>
                          <p className="text-xs text-slate-600 inline-flex items-center gap-1.5 mt-1"><Clock className="w-3.5 h-3.5 text-slate-400" /> {whenLabel(intv.scheduled_at)} · {intv.duration_minutes} min</p>
                        </div>
                        {intv.notes && <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-3 py-2">Note from HR: {intv.notes}</p>}
                        <div className="flex flex-wrap gap-2">
                          <a href={intv.meeting_link} target="_blank" rel="noreferrer" className={buttonClass('primary', 'sm')}>
                            <Video className="w-4 h-4" /> Join meeting <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          {c && (
                            <button type="button" onClick={() => setReportId(c.id)} className={buttonClass('secondary', 'sm')}>
                              <Sparkles className="w-4 h-4" /> Report
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  {schedule.groups.map((g) => g.items.length > 0 && (
                    <div key={g.key}>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">{SCHEDULE_LABEL[g.key]} ({g.items.length})</p>
                      <ul className="divide-y divide-slate-100">
                        {g.items.map((intv) => {
                          const c = candidateFor(intv.candidate_id);
                          return (
                            <li key={intv.id} className="py-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 truncate">{c?.name || 'Candidate'}</p>
                                <p className="text-xs text-slate-500 truncate">{whenLabel(intv.scheduled_at)} · {roundName(intv.round)}</p>
                              </div>
                              <span className="flex items-center gap-1 shrink-0">
                                {c && (
                                  <button type="button" onClick={() => setReportId(c.id)} className={`${buttonClass('ghost', 'sm')} px-2!`} aria-label={`Report for ${c.name}`} title="Report">
                                    <Sparkles className="w-4 h-4" />
                                  </button>
                                )}
                                <a href={intv.meeting_link} target="_blank" rel="noreferrer" className={`${buttonClass('ghost', 'sm')} px-2!`} aria-label="Join meeting" title="Join meeting">
                                  <Video className="w-4 h-4" />
                                </a>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
          <AvailabilityCard schoolId={schoolId} compact />
        </section>
      </div>

      {reportId && (
        <CandidateProfileModal
          isOpen={!!reportId}
          candidateId={reportId}
          onClose={() => setReportId(null)}
          onCandidateUpdated={(updated: Candidate) => {
            setCandidates((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
        />
      )}
    </>
  );
}

/** A number at the top of the desk that opens its list. */
function DeskStat({ label, value, hint, tone, Icon, onClick }: {
  label: string; value: number; hint: string; tone: 'amber' | 'rose' | 'indigo' | 'emerald'; Icon: React.ComponentType<{ className?: string }>; onClick: () => void;
}) {
  const box = { amber: 'bg-amber-50 text-amber-700', rose: 'bg-rose-50 text-rose-700', indigo: 'bg-indigo-50 text-indigo-700', emerald: 'bg-emerald-50 text-emerald-700' }[tone];
  return (
    <button type="button" onClick={onClick} className="text-left bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-xs flex items-center justify-between gap-3 hover:border-indigo-300 cursor-pointer transition-colors">
      <span className="min-w-0">
        <span className="block text-xs sm:text-sm font-medium text-slate-500 truncate">{label}</span>
        <span className="block text-2xl font-bold tracking-tight text-slate-900">{value}</span>
        <span className={`block text-[11px] truncate ${tone === 'rose' ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>{hint}</span>
      </span>
      <span className={`hidden sm:flex w-9 h-9 rounded-xl items-center justify-center shrink-0 ${box}`}><Icon className="w-5 h-5" /></span>
    </button>
  );
}
