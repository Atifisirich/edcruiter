import type { AuditLogEntry, CandidateNote, CandidateOwnership, FollowUp, ScreeningCall, WhatsAppMessageLog, WorkspaceEvent } from './types';

/**
 * Recruiter MIS: what each recruiter did in a period, worked out from the school's own records
 * (assignments, WhatsApp, notes, follow-ups, the activity log). Pure: the caller passes the records in.
 *
 * Active time is an ESTIMATE from activity: a work session is a run of actions with gaps under
 * SESSION_GAP_MIN minutes; its length is first to last action, at least MIN_SESSION_MIN minute.
 */

export const SESSION_GAP_MIN = 30;
export const MIN_SESSION_MIN = 1;
const IST_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export type Period = 'today' | '7' | '30' | 'all' | 'range';

export interface Window { from: string | null; to: string }

export interface Person { id: string; name: string; role?: string }

export interface ReportInput {
  staff: Person[];
  candidates: { id: string; name: string; status: string; shortlist_status?: string; phone?: string }[];
  ownerships: Pick<CandidateOwnership, 'candidate_id' | 'owner'>[];
  events: WorkspaceEvent[];
  notes: CandidateNote[];
  followUps: FollowUp[];
  messages: WhatsAppMessageLog[];
  calls: Pick<ScreeningCall, 'candidate_id' | 'requested_by' | 'trigger' | 'started_at' | 'status'>[];
  audit: AuditLogEntry[];
  window: Window;
  now?: Date;
}

export interface ReplyItem { at: string; candidateId: string; candidateName: string; text: string; wroteAt: string | null }

export interface DayRow {
  day: string; // YYYY-MM-DD, India time
  notes: number;
  replies: number;
  messages: number;
  calls: number;
  decisions: number;
  followUpsDone: number;
  activeMinutes: number;
}

export interface RecruiterRow {
  id: string;
  name: string;
  assigned: number;
  open: number;
  replies: number;
  messages: number;
  calls: number;
  notes: number;
  followUpsCreated: number;
  followUpsDone: number;
  followUpsOverdue: number;
  shortlisted: number;
  rejected: number;
  held: number;
  offers: number;
  medianFirstResponseMin: number | null;
  activeMinutes: number;
  activeDays: number;
}

export interface RecruiterDetail { days: DayRow[]; replyList: ReplyItem[] }

export const istDay = (iso: string): string => new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 10);

/** Start of the India-time day that holds `d`, as an ISO instant. */
export function startOfIstDay(d: Date): string {
  const t = d.getTime() + IST_MS;
  return new Date(t - (((t % DAY_MS) + DAY_MS) % DAY_MS) - IST_MS).toISOString();
}

export function resolveWindow(period: Period, opts: { from?: string | null; to?: string | null; now?: Date } = {}): Window {
  const now = opts.now ?? new Date();
  if (period === 'all') return { from: null, to: now.toISOString() };
  if (period === 'range') {
    const ok = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    const f = ok(opts.from);
    const t = ok(opts.to);
    const from = f ? new Date(`${f}T00:00:00+05:30`).toISOString() : null;
    const to = t ? new Date(new Date(`${t}T00:00:00+05:30`).getTime() + DAY_MS - 1).toISOString() : now.toISOString();
    return { from, to };
  }
  const today = startOfIstDay(now);
  const days = period === 'today' ? 0 : period === '7' ? 6 : 29;
  return { from: new Date(new Date(today).getTime() - days * DAY_MS).toISOString(), to: now.toISOString() };
}

const inWindow = (iso: string | undefined, w: Window): boolean => !!iso && (!w.from || iso >= w.from) && iso <= w.to;

/** Estimated minutes of work in each day, from the moments the person did something. */
export function activeMinutesByDay(timestamps: string[]): Record<string, number> {
  const ts = timestamps.map((t) => new Date(t).getTime()).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const out: Record<string, number> = {};
  const close = (start: number, end: number) => {
    const day = istDay(new Date(start).toISOString());
    out[day] = (out[day] ?? 0) + Math.max(MIN_SESSION_MIN, (end - start) / 60_000);
  };
  let start = 0;
  let prev = 0;
  ts.forEach((t, i) => {
    if (i === 0) { start = t; prev = t; return; }
    if ((t - prev) / 60_000 >= SESSION_GAP_MIN || istDay(new Date(t).toISOString()) !== istDay(new Date(start).toISOString())) {
      close(start, prev);
      start = t;
    }
    prev = t;
  });
  if (ts.length) close(start, prev);
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]);
  return out;
}

export function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

const DECISION: Record<string, 'shortlisted' | 'rejected' | 'held' | 'offers'> = {
  DECISION_SHORTLIST: 'shortlisted', DECISION_REJECT: 'rejected', DECISION_HOLD: 'held', DECISION_OFFER_SENT: 'offers',
};
const ASSIGN_KINDS = new Set<WorkspaceEvent['kind']>(['assigned', 'admin_reassigned', 'taken', 'handover_accepted']);

const digits = (s?: string) => (s ?? '').replace(/\D/g, '').slice(-10);

/** Outbound free-form messages by this person to candidates who had written in before. */
export function repliesBy(personId: string, messages: WhatsAppMessageLog[], w: Window, nameOf: (phone: string) => { id: string; name: string } | null): ReplyItem[] {
  const firstIn = new Map<string, string[]>();
  for (const m of messages) {
    if (m.direction === 'in') {
      const k = digits(m.to_e164);
      (firstIn.get(k) ?? firstIn.set(k, []).get(k)!).push(m.created_at);
    }
  }
  const out: ReplyItem[] = [];
  for (const m of messages) {
    if (m.direction === 'in' || m.sender?.id !== personId || !inWindow(m.created_at, w)) continue;
    const wrote = (firstIn.get(digits(m.to_e164)) ?? []).filter((t) => t < m.created_at).sort().pop();
    if (!wrote) continue;
    const c = m.candidate_id ? { id: m.candidate_id, name: nameOf(m.candidate_id)?.name } : null;
    const person = nameOf(digits(m.to_e164));
    out.push({
      at: m.created_at,
      candidateId: c?.id ?? person?.id ?? '',
      candidateName: c?.name ?? person?.name ?? m.to_e164,
      text: m.text ?? '',
      wroteAt: wrote,
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

interface Acts { audit: string[]; notes: string[]; messages: string[]; replies: string[]; calls: string[]; fuDone: string[]; decisions: string[] }

function actsOf(p: Person, input: ReportInput, nameOf: (k: string) => { id: string; name: string } | null): Acts {
  const w = input.window;
  const pick = (iso: string[]) => iso.filter((t) => inWindow(t, w));
  return {
    audit: pick(input.audit.filter((a) => a.actor_id === p.id).map((a) => a.timestamp)),
    notes: pick(input.notes.filter((n) => n.author.id === p.id).map((n) => n.created_at)),
    messages: pick(input.messages.filter((m) => m.direction !== 'in' && m.sender?.id === p.id).map((m) => m.created_at)),
    replies: repliesBy(p.id, input.messages, w, nameOf).map((r) => r.at),
    calls: pick(input.calls.filter((c) => c.trigger === 'manual' && c.requested_by === p.name).map((c) => c.started_at)),
    fuDone: pick(input.followUps.filter((f) => f.status === 'done' && f.owner.id === p.id && f.done_at).map((f) => f.done_at as string)),
    decisions: pick(input.audit.filter((a) => a.actor_id === p.id && DECISION[a.action]).map((a) => a.timestamp)),
  };
}

function lookup(input: ReportInput) {
  const byId = new Map(input.candidates.map((c) => [c.id, c]));
  const byPhone = new Map(input.candidates.filter((c) => c.phone).map((c) => [digits(c.phone), c]));
  return (k: string) => { const c = byId.get(k) ?? byPhone.get(k); return c ? { id: c.id, name: c.name } : null; };
}

export function buildRecruiterRows(input: ReportInput): RecruiterRow[] {
  const now = (input.now ?? new Date()).toISOString();
  const w = input.window;
  const nameOf = lookup(input);
  const openIds = new Set(input.candidates.filter((c) => c.status !== 'hired' && c.status !== 'rejected' && c.shortlist_status !== 'rejected').map((c) => c.id));
  return input.staff.map((p) => {
    const a = actsOf(p, input, nameOf);
    const mine = input.events.filter((e) => ASSIGN_KINDS.has(e.kind) && e.to?.id === p.id && inWindow(e.created_at, w));
    const response: number[] = [];
    for (const e of mine) {
      const after = [
        ...input.notes.filter((n) => n.candidate_id === e.candidate_id && n.author.id === p.id).map((n) => n.created_at),
        ...input.messages.filter((m) => m.candidate_id === e.candidate_id && m.direction !== 'in' && m.sender?.id === p.id).map((m) => m.created_at),
        ...input.calls.filter((c) => c.candidate_id === e.candidate_id && c.trigger === 'manual' && c.requested_by === p.name).map((c) => c.started_at),
      ].filter((t) => t >= e.created_at).sort();
      if (after[0]) response.push(Math.max(0, Math.round((new Date(after[0]).getTime() - new Date(e.created_at).getTime()) / 60_000)));
    }
    const decisions = { shortlisted: 0, rejected: 0, held: 0, offers: 0 };
    for (const l of input.audit) if (l.actor_id === p.id && DECISION[l.action] && inWindow(l.timestamp, w)) decisions[DECISION[l.action]]++;
    const minutes = activeMinutesByDay([...a.audit, ...a.notes, ...a.messages, ...a.calls, ...a.fuDone]);
    const mineFu = input.followUps.filter((f) => f.owner.id === p.id);
    return {
      id: p.id,
      name: p.name,
      assigned: mine.length,
      open: input.ownerships.filter((o) => o.owner?.id === p.id && openIds.has(o.candidate_id)).length,
      replies: a.replies.length,
      messages: a.messages.length,
      calls: a.calls.length,
      notes: a.notes.length,
      followUpsCreated: mineFu.filter((f) => inWindow(f.created_at, w)).length,
      followUpsDone: a.fuDone.length,
      followUpsOverdue: mineFu.filter((f) => f.status === 'open' && f.due_at < now).length,
      ...decisions,
      medianFirstResponseMin: median(response),
      activeMinutes: Object.values(minutes).reduce((s, n) => s + n, 0),
      activeDays: Object.keys(minutes).length,
    };
  });
}

export function buildRecruiterDetail(input: ReportInput, personId: string): RecruiterDetail {
  const p = input.staff.find((s) => s.id === personId);
  if (!p) return { days: [], replyList: [] };
  const nameOf = lookup(input);
  const a = actsOf(p, input, nameOf);
  const days = new Map<string, DayRow>();
  const row = (iso: string) => {
    const day = istDay(iso);
    return days.get(day) ?? days.set(day, { day, notes: 0, replies: 0, messages: 0, calls: 0, decisions: 0, followUpsDone: 0, activeMinutes: 0 }).get(day)!;
  };
  a.notes.forEach((t) => row(t).notes++);
  a.replies.forEach((t) => row(t).replies++);
  a.messages.forEach((t) => row(t).messages++);
  a.calls.forEach((t) => row(t).calls++);
  a.decisions.forEach((t) => row(t).decisions++);
  a.fuDone.forEach((t) => row(t).followUpsDone++);
  const minutes = activeMinutesByDay([...a.audit, ...a.notes, ...a.messages, ...a.calls, ...a.fuDone]);
  for (const [day, m] of Object.entries(minutes)) row(`${day}T12:00:00+05:30`).activeMinutes = m;
  return { days: [...days.values()].sort((x, y) => y.day.localeCompare(x.day)), replyList: repliesBy(personId, input.messages, input.window, nameOf) };
}

export function formatMinutes(min: number | null): string {
  if (min === null) return 'No data';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} min`;
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function rowsToCsv(rows: RecruiterRow[]): string {
  const head = ['Recruiter', 'Assigned', 'Open now', 'WhatsApp replies', 'WhatsApp sent', 'Calls', 'Notes', 'Follow-ups created', 'Follow-ups done', 'Follow-ups overdue', 'Shortlisted', 'Rejected', 'On hold', 'Offers', 'Median first response (min)', 'Estimated active minutes', 'Active days'];
  const lines = rows.map((r) => [r.name, r.assigned, r.open, r.replies, r.messages, r.calls, r.notes, r.followUpsCreated, r.followUpsDone, r.followUpsOverdue, r.shortlisted, r.rejected, r.held, r.offers, r.medianFirstResponseMin, r.activeMinutes, r.activeDays].map(csvCell).join(','));
  return [head.map(csvCell).join(','), ...lines].join('\r\n');
}
