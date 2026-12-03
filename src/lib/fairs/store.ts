/**
 * Where fair records are kept. Server only. Same rule as teacher accounts:
 *   - SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set: Supabase.
 *   - not set, outside production: a local file, data/fairs.dev.json.
 *   - not set, in production: null, and fairs are off.
 * Tables: supabase/migrations/20261201000000_fairs.sql
 */
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { withDefaults } from './rules';
import type { FairRecord, FairStore, RecordFilter, RecordKind, RecordOf } from './types';

const FILTERS = ['fair_id', 'school_id', 'teacher_id'] as const;

export function memoryFairStore(file?: string): FairStore {
  let records: FairRecord[] = [];

  function load(): FairRecord[] {
    if (!file) return records;
    try {
      records = JSON.parse(fs.readFileSync(file, 'utf-8')) as FairRecord[];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        // Never overwrite a file we could not read: set it aside.
        fs.renameSync(file, `${file}.unreadable.${Date.now()}`);
      }
      records = [];
    }
    return records;
  }

  function save(): void {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp.${randomUUID()}`;
    fs.writeFileSync(tmp, JSON.stringify(records, null, 2), 'utf-8');
    fs.renameSync(tmp, file);
  }

  const find = (kind: RecordKind, id: string) => load().find((r) => r.kind === kind && r.id === id);

  return {
    async get<K extends RecordKind>(kind: K, id: string) {
      const found = find(kind, id);
      return found ? withDefaults(structuredClone(found) as RecordOf<K>) : null;
    },
    async list<K extends RecordKind>(kind: K, filter: RecordFilter = {}) {
      const rows = load().filter(
        (r) => r.kind === kind && FILTERS.every((f) => filter[f] === undefined || (r as RecordFilter)[f] === filter[f]),
      );
      return (structuredClone(rows) as RecordOf<K>[]).map(withDefaults);
    },
    async insert(record) {
      if (load().some((r) => r.id === record.id)) return false;
      records.push(structuredClone(record));
      save();
      return true;
    },
    async update<K extends RecordKind>(kind: K, id: string, patch: Partial<RecordOf<K>>) {
      const found = find(kind, id);
      if (!found) return null;
      Object.assign(found, structuredClone(patch), { kind, id });
      save();
      return withDefaults(structuredClone(found) as RecordOf<K>);
    },
    async remove(id) {
      records = load().filter((r) => r.id !== id);
      save();
    },
  };
}

const PAGE = 1000;

export function supabaseFairStore(url: string, serviceRoleKey: string, fetchImpl?: typeof fetch): FairStore {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/fair_records`;

  async function request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', query: Record<string, string>, body?: unknown, prefer?: string) {
    const headers: Record<string, string> = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const res = await (fetchImpl ?? fetch)(`${base}?${new URLSearchParams(query)}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (!res.ok) {
      // Only the code is kept: the details can hold row values.
      let code = '';
      try { code = JSON.parse(text)?.code ?? ''; } catch { /* a gateway page */ }
      throw Object.assign(new Error(`Fair database error (${res.status} ${code})`), { code });
    }
    return text ? (JSON.parse(text) as { data: FairRecord }[]) : [];
  }

  const row = (r: FairRecord) => ({
    id: r.id,
    kind: r.kind,
    fair_id: r.fair_id,
    school_id: (r as RecordFilter).school_id ?? null,
    teacher_id: (r as RecordFilter).teacher_id ?? null,
    data: r,
  });

  async function get<K extends RecordKind>(kind: K, id: string): Promise<RecordOf<K> | null> {
    const rows = await request('GET', { select: 'data', id: `eq.${id}`, kind: `eq.${kind}`, limit: '1' });
    return rows[0] ? withDefaults(rows[0].data as RecordOf<K>) : null;
  }

  return {
    get,
    async list<K extends RecordKind>(kind: K, filter: RecordFilter = {}) {
      const query: Record<string, string> = { select: 'data', kind: `eq.${kind}`, order: 'id', limit: String(PAGE) };
      for (const f of FILTERS) if (filter[f] !== undefined) query[f] = `eq.${filter[f]}`;
      const out: RecordOf<K>[] = [];
      // Supabase hands back at most a page at a time.
      for (let offset = 0; ; offset += PAGE) {
        const rows = await request('GET', { ...query, offset: String(offset) });
        out.push(...rows.map((r) => withDefaults(r.data as RecordOf<K>)));
        if (rows.length < PAGE) return out;
      }
    },
    async insert(record) {
      try {
        await request('POST', {}, row(record), 'return=minimal');
        return true;
      } catch (e) {
        if ((e as { code?: string }).code === '23505') return false;
        throw e;
      }
    },
    async update<K extends RecordKind>(kind: K, id: string, patch: Partial<RecordOf<K>>) {
      const current = await get(kind, id);
      if (!current) return null;
      const next = { ...current, ...patch, kind, id } as RecordOf<K>;
      await request('PATCH', { id: `eq.${id}` }, row(next), 'return=minimal');
      return next;
    },
    async remove(id) {
      await request('DELETE', { id: `eq.${id}` }, undefined, 'return=minimal');
    },
  };
}

let override: FairStore | null | undefined;
let local: { file: string; store: FairStore } | undefined;

export function getFairStore(): FairStore | null {
  if (override !== undefined) return override;
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) return supabaseFairStore(url, key);
  if (process.env.NODE_ENV === 'production') return null;
  const file = path.join(process.cwd(), 'data', 'fairs.dev.json');
  if (local?.file !== file) local = { file, store: memoryFairStore(file) };
  return local.store;
}

export function setFairStoreForTests(store: FairStore | null | undefined): void {
  override = store;
}
