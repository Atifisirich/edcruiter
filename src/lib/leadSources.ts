/**
 * Lead sources: where candidates and leads come from (Naukri, a Facebook ad, a
 * newspaper advert...). Pure rules only: kinds, tokens, the Candidate.source a
 * kind maps to, and the per-source numbers on the dashboard. The stored
 * records are in leadSourceStore.ts; creating leads is in leadIntake.ts.
 */

import { candidateState } from './candidateProgress';
import type { Candidate } from './types';

export type CandidateSource = NonNullable<Candidate['source']>;

export interface SourceKind { key: string; label: string; source: CandidateSource }

/** The kinds a school can pick, and the Candidate.source each one is stored as. */
export const SOURCE_KINDS: SourceKind[] = [
  { key: 'naukri', label: 'Naukri', source: 'job_portal' },
  { key: 'indeed', label: 'Indeed', source: 'job_portal' },
  { key: 'shine', label: 'Shine', source: 'job_portal' },
  { key: 'facebook_ad', label: 'Facebook ad', source: 'meta_ads' },
  { key: 'instagram_ad', label: 'Instagram ad', source: 'meta_ads' },
  { key: 'google_ad', label: 'Google ad', source: 'google_ads' },
  { key: 'newspaper', label: 'Newspaper', source: 'other' },
  { key: 'whatsapp_group', label: 'WhatsApp group', source: 'other' },
  { key: 'referral', label: 'Referral', source: 'referral' },
  { key: 'other', label: 'Other', source: 'other' },
];

export function kindOf(key: string | undefined): SourceKind {
  return SOURCE_KINDS.find((k) => k.key === key) ?? SOURCE_KINDS[SOURCE_KINDS.length - 1];
}

const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A short, hard-to-guess link code, like "k7m2qx9d". `rand` is injectable for tests. */
export function makeToken(rand: () => number = Math.random, length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) out += TOKEN_ALPHABET[Math.floor(rand() * TOKEN_ALPHABET.length)];
  return out;
}

export function cleanToken(raw: unknown): string {
  const t = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-z0-9]{4,24}$/.test(t) ? t : '';
}

export function cleanSourceName(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** The Candidate.source for what a webhook caller said ("naukri", "Facebook", "google ads"...). */
export function sourceFromText(raw: unknown): { source: CandidateSource; label: string } {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const t = text.toLowerCase();
  if (!t) return { source: 'other', label: 'Inbound lead' };
  if (/naukri|indeed|shine|monster|apna|foundit|job ?portal/.test(t)) return { source: 'job_portal', label: text };
  if (/facebook|instagram|meta|fb\b|\big\b/.test(t)) return { source: 'meta_ads', label: text };
  if (/google/.test(t)) return { source: 'google_ads', label: text };
  if (/refer/.test(t)) return { source: 'referral', label: text };
  return { source: 'other', label: text };
}

export const SOURCE_LABEL: Record<CandidateSource, string> = {
  applied_online: 'Applied online',
  added_by_school: 'Added by the school',
  lead_screening: 'Lead screening',
  hiring_fair: 'Hiring fair',
  meta_ads: 'Facebook / Instagram ads',
  google_ads: 'Google ads',
  job_portal: 'Job portal',
  referral: 'Referral',
  other: 'Other',
};

/** The name a candidate is grouped under on the dashboard. */
export function sourceName(c: Pick<Candidate, 'source' | 'source_label'>): string {
  if (c.source_label?.trim()) return c.source_label.trim();
  return c.source ? SOURCE_LABEL[c.source] : 'Not recorded';
}

export interface SourceRow {
  name: string;
  /** People still on a lead list (not yet moved into Candidates). */
  leads: number;
  /** People in Candidates. */
  candidates: number;
  /** Started the test (finished at least the first stage, or got further). */
  tested: number;
  shortlisted: number;
  joined: number;
  /** Joined as a share of everyone from this source, in percent. */
  joinedPercent: number;
}

/** Numbers per source. Sorted with the most people first. */
export function sourceStats(people: Candidate[]): SourceRow[] {
  const rows = new Map<string, SourceRow>();
  for (const c of people) {
    const name = sourceName(c);
    const row = rows.get(name) ?? { name, leads: 0, candidates: 0, tested: 0, shortlisted: 0, joined: 0, joinedPercent: 0 };
    rows.set(name, row);
    if (c.lead && c.lead.status !== 'moved') { row.leads += 1; continue; }
    row.candidates += 1;
    const state = candidateState(c);
    if (state.stagesDone > 0 || state.tab !== 'in_progress') row.tested += 1;
    if (state.tab === 'shortlisted' || state.tab === 'selected' || c.shortlist_status === 'shortlisted' || c.selected_at || c.joined_at) row.shortlisted += 1;
    if (c.joined_at) row.joined += 1;
  }
  for (const r of rows.values()) {
    const all = r.leads + r.candidates;
    r.joinedPercent = all ? Math.round((r.joined / all) * 100) : 0;
  }
  return [...rows.values()].sort((a, b) => (b.leads + b.candidates) - (a.leads + a.candidates) || a.name.localeCompare(b.name));
}

/** The apply link for a source: opens the school's vacancy and tags whoever applies. */
export function applyLink(origin: string, token: string, jobId?: string): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/api/lead-sources/go?t=${encodeURIComponent(token)}${jobId ? `&job=${encodeURIComponent(jobId)}` : ''}`;
}

/** Facebook / Instagram form answers become a lead. Field names vary with the form's questions. */
export interface MetaFieldData { name?: string; values?: string[] }

export function leadFromMetaFields(fields: MetaFieldData[]): { name: string; email: string; phone: string; subject: string; answers: { q: string; a: string }[] } {
  const out = { name: '', email: '', phone: '', subject: '', answers: [] as { q: string; a: string }[] };
  for (const f of fields) {
    const key = String(f?.name ?? '').toLowerCase();
    const value = String(f?.values?.[0] ?? '').replace(/\s+/g, ' ').trim();
    if (!key || !value) continue;
    if (key === 'full_name' || key === 'name') out.name = value;
    else if (key === 'first_name' && !out.name) out.name = value;
    else if (key === 'last_name') out.name = out.name ? `${out.name} ${value}` : value;
    else if (key === 'email' || key === 'work_email') out.email = value.toLowerCase();
    else if (key === 'phone_number' || key === 'phone' || key === 'mobile') out.phone = value;
    else if (/subject/.test(key)) { out.subject = value.replace(/_/g, ' '); out.answers.push({ q: 'Subject', a: out.subject }); }
    else out.answers.push({ q: key.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase()), a: value.replace(/_/g, ' ') });
  }
  return out;
}
