/**
 * Where lead-source records are kept. Server only. A small file of its own
 * (data/lead-sources.json) next to the main store, so types.ts and the main
 * database stay small. Holds three things per school:
 *   - tracked apply sources (name, kind, link token);
 *   - the Facebook/Instagram page it connected (page id, optional form id);
 *   - its inbound-webhook secret key and the list those leads go into.
 */

import { randomBytes, randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { cleanSourceName, cleanToken, kindOf, makeToken } from './leadSources';

export interface TrackedSource { id: string; school_id: string; name: string; kind: string; token: string; created_at: string; archived?: boolean }
export interface MetaConnection { school_id: string; page_id: string; form_id?: string; connected_at: string }
export interface IntakeConfig { school_id: string; secret: string; list_id?: string; created_at: string }

interface Shape { sources: TrackedSource[]; meta: MetaConnection[]; intake: IntakeConfig[] }

const FILE = path.join(process.cwd(), 'data', 'lead-sources.json');

let cache: Shape | null = null;

function load(): Shape {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf-8')) as Partial<Shape>;
    cache = { sources: raw.sources ?? [], meta: raw.meta ?? [], intake: raw.intake ?? [] };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      try { fs.renameSync(FILE, `${FILE}.unreadable.${Date.now()}`); } catch { /* best effort */ }
    }
    cache = { sources: [], meta: [], intake: [] };
  }
  return cache;
}

function save(): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp.${randomUUID()}`;
  fs.writeFileSync(tmp, JSON.stringify(load(), null, 2), 'utf-8');
  fs.renameSync(tmp, FILE);
}

export function listSources(schoolId: string): TrackedSource[] {
  return load().sources.filter((s) => s.school_id === schoolId && !s.archived);
}

export function addSource(schoolId: string, rawName: string, kindKey: string): TrackedSource | { error: string } {
  const kind = kindOf(kindKey);
  const name = cleanSourceName(rawName) || kind.label;
  if (listSources(schoolId).some((s) => s.name.toLowerCase() === name.toLowerCase())) return { error: `You already have a source called "${name}".` };
  const d = load();
  let token = makeToken();
  while (d.sources.some((s) => s.token === token)) token = makeToken();
  const source: TrackedSource = { id: `src_${Date.now().toString(36)}_${token}`, school_id: schoolId, name, kind: kind.key, token, created_at: new Date().toISOString() };
  d.sources.push(source);
  save();
  return source;
}

export function archiveSource(schoolId: string, id: string): boolean {
  const s = load().sources.find((x) => x.school_id === schoolId && x.id === id);
  if (!s) return false;
  // Archived sources stop being offered, but their link keeps tagging applicants.
  s.archived = true;
  save();
  return true;
}

/** The source behind a link token, archived or not. Null when the token is unknown. */
export function sourceByToken(raw: unknown): TrackedSource | null {
  const t = cleanToken(raw);
  return t ? load().sources.find((s) => s.token === t) ?? null : null;
}

export function getMeta(schoolId: string): MetaConnection | undefined {
  return load().meta.find((m) => m.school_id === schoolId);
}

export function metaForPage(pageId: string, formId?: string): MetaConnection | undefined {
  const matches = load().meta.filter((m) => m.page_id === pageId);
  return matches.find((m) => m.form_id && m.form_id === formId) ?? matches.find((m) => !m.form_id);
}

export function setMeta(schoolId: string, pageId: string, formId?: string): MetaConnection | { error: string } {
  const page = pageId.replace(/\D/g, '').slice(0, 32);
  if (!page) return { error: 'Enter the Facebook Page ID (numbers only).' };
  const form = (formId ?? '').replace(/\D/g, '').slice(0, 32) || undefined;
  const d = load();
  if (d.meta.some((m) => m.page_id === page && (m.form_id ?? '') === (form ?? '') && m.school_id !== schoolId)) {
    return { error: 'That page is already connected to another school.' };
  }
  d.meta = d.meta.filter((m) => m.school_id !== schoolId);
  const conn: MetaConnection = { school_id: schoolId, page_id: page, ...(form ? { form_id: form } : {}), connected_at: new Date().toISOString() };
  d.meta.push(conn);
  save();
  return conn;
}

export function clearMeta(schoolId: string): void {
  const d = load();
  d.meta = d.meta.filter((m) => m.school_id !== schoolId);
  save();
}

export function getIntake(schoolId: string): IntakeConfig | undefined {
  return load().intake.find((i) => i.school_id === schoolId);
}

export function intakeBySecret(secret: unknown): IntakeConfig | undefined {
  const s = typeof secret === 'string' ? secret.trim() : '';
  if (s.length < 20) return undefined;
  return load().intake.find((i) => i.secret === s);
}

/** Makes the school's key, or replaces it (the old one stops working at once). */
export function rotateIntake(schoolId: string): IntakeConfig {
  const d = load();
  const existing = d.intake.find((i) => i.school_id === schoolId);
  const secret = randomBytes(24).toString('hex');
  if (existing) existing.secret = secret;
  else d.intake.push({ school_id: schoolId, secret, created_at: new Date().toISOString() });
  save();
  return d.intake.find((i) => i.school_id === schoolId)!;
}

export function setIntakeList(schoolId: string, listId: string): void {
  const i = load().intake.find((x) => x.school_id === schoolId);
  if (i) { i.list_id = listId; save(); }
}
