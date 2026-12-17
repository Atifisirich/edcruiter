/**
 * Background verification of a teacher before the offer or before joining.
 * The school chooses when (School.background_check_mode, off by default).
 * HR ticks a checklist; each tick records who and when. The teacher's consent
 * is recorded by HR. This is a record-keeping aid, not legal advice: the
 * school should confirm its wording with a lawyer.
 */

import type { Candidate, School } from './types';

export type BackgroundCheckMode = 'off' | 'before_offer' | 'before_joining';
export type BackgroundCheckData = NonNullable<Candidate['background_check']>;
export type BackgroundItem = BackgroundCheckData['items'][number];

export const BACKGROUND_ITEMS: { key: string; label: string; required: boolean }[] = [
  { key: 'identity', label: 'Identity proof (Aadhaar/PAN) checked', required: true },
  { key: 'education', label: 'Educational certificates verified', required: true },
  { key: 'reference', label: 'Previous school or employer reference checked', required: true },
  { key: 'police', label: 'Police verification (optional)', required: false },
  { key: 'address', label: 'Address verified', required: true },
];

export const CONSENT_MODES = ['verbal', 'written', 'WhatsApp'] as const;

export const MODE_LABELS: Record<BackgroundCheckMode, string> = {
  off: 'Off: no background check step',
  before_offer: 'Required before the offer is sent',
  before_joining: 'Required before a teacher is marked joined',
};

export function modeOf(school: Pick<School, 'background_check_mode'> | null | undefined): BackgroundCheckMode {
  const m = school?.background_check_mode;
  return m === 'before_offer' || m === 'before_joining' ? m : 'off';
}

export function parseMode(v: unknown): BackgroundCheckMode {
  return v === 'before_offer' || v === 'before_joining' ? v : 'off';
}

/** The checklist with every default item present, in order, plus any extra saved items. */
export function itemsOf(bc: BackgroundCheckData | undefined): BackgroundItem[] {
  const saved = new Map((bc?.items ?? []).map((i) => [i.key, i]));
  return BACKGROUND_ITEMS.map((d) => ({ ...(saved.get(d.key) ?? { done: false }), key: d.key, label: d.label, done: saved.get(d.key)?.done === true }));
}

export function requiredMissing(bc: BackgroundCheckData | undefined): string[] {
  const items = itemsOf(bc);
  return BACKGROUND_ITEMS.filter((d) => d.required && !items.find((i) => i.key === d.key)?.done).map((d) => d.label);
}

export function isComplete(bc: BackgroundCheckData | undefined): boolean {
  return requiredMissing(bc).length === 0 && !!bc?.consent_at;
}

/** Why an action is refused, or null when it may go ahead. */
export function backgroundGate(
  school: Pick<School, 'background_check_mode'> | null | undefined,
  candidate: Pick<Candidate, 'background_check'>,
  action: 'offer' | 'joined'
): string | null {
  const mode = modeOf(school);
  const applies = (mode === 'before_offer' && action === 'offer') || (mode === 'before_joining' && action === 'joined');
  if (!applies) return null;
  const missing = requiredMissing(candidate.background_check);
  const noConsent = !candidate.background_check?.consent_at;
  if (!missing.length && !noConsent) return null;
  const what = action === 'offer' ? 'the offer can be sent' : 'this teacher can be marked joined';
  const parts = [...missing.map((m) => m.toLowerCase())];
  if (noConsent) parts.push("the teacher's consent date");
  return `Background verification is not finished, so ${what} only after it is. Still to do: ${parts.join('; ')}. Open the Background verification section on the candidate's page.`;
}

export interface TickInput { key: string; done: boolean; note?: string }

/** Applies one tick (or un-tick) and returns the new record. Unknown keys are refused. */
export function applyTick(
  current: BackgroundCheckData | undefined,
  input: TickInput,
  by: { id: string; name: string },
  nowIso: string
): { ok: true; value: BackgroundCheckData } | { ok: false; error: string } {
  if (!BACKGROUND_ITEMS.some((d) => d.key === input.key)) return { ok: false, error: 'Unknown checklist item.' };
  const note = (input.note ?? '').trim().slice(0, 300);
  const items = itemsOf(current).map((i) =>
    i.key === input.key
      ? { ...i, done: input.done, note: note || undefined, by: input.done ? by : i.by, at: input.done ? nowIso : i.at }
      : i
  );
  return { ok: true, value: finish({ ...(current ?? { items: [] }), items }, nowIso) };
}

export function applyConsent(
  current: BackgroundCheckData | undefined,
  input: { consent_at?: string; mode?: string },
  nowIso: string
): { ok: true; value: BackgroundCheckData } | { ok: false; error: string } {
  if (input.consent_at === '' || input.consent_at === null) {
    return { ok: true, value: finish({ ...(current ?? { items: itemsOf(current) }), consent_at: undefined }, nowIso) };
  }
  const t = new Date(String(input.consent_at)).getTime();
  if (!Number.isFinite(t)) return { ok: false, error: 'Enter the date the teacher gave consent.' };
  if (t > Date.parse(nowIso) + 24 * 3600_000) return { ok: false, error: 'The consent date cannot be in the future.' };
  const how = input.mode && (CONSENT_MODES as readonly string[]).includes(input.mode) ? input.mode : undefined;
  const value = finish({ ...(current ?? { items: itemsOf(current) }), consent_at: new Date(t).toISOString(), consent_mode: how } as BackgroundCheckData, nowIso);
  return { ok: true, value };
}

function finish(bc: BackgroundCheckData, nowIso: string): BackgroundCheckData {
  const next = { ...bc };
  if (isComplete(next)) next.completed_at = next.completed_at ?? nowIso;
  else delete next.completed_at;
  return next;
}
