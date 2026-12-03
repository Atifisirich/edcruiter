/**
 * Where network records are kept. Server only. Same rule as teacher accounts:
 *   - SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set: Supabase.
 *   - not set, outside production: a local file, data/network.dev.json.
 *   - not set, in production: null, and the network is off.
 * Table: supabase/migrations/20261204100000_network_records.sql
 */
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NetFilter, NetKind, NetOf, NetworkRecord, NetworkStore } from './types';

const FILTERS = ['teacher_id', 'school_id', 'ref_id'] as const;
const field = (r: NetworkRecord, f: (typeof FILTERS)[number]) => (r as unknown as Record<string, string | undefined>)[f];

export function memoryNetworkStore(file?: string): NetworkStore {
  let records: NetworkRecord[] = [];

  function load(): NetworkRecord[] {
    if (!file) return records;
    try {
      records = JSON.parse(fs.readFileSync(file, 'utf-8')) as NetworkRecord[];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable.${Date.now()}`);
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

  const matching = (kind: NetKind, filter: NetFilter = {}) =>
    load().filter((r) => r.kind === kind && FILTERS.every((f) => filter[f] === undefined || field(r, f) === filter[f]));

  return {
    async get<K extends NetKind>(kind: K, id: string) {
      const found = load().find((r) => r.kind === kind && r.id === id);
      return found ? (structuredClone(found) as NetOf<K>) : null;
    },
    async list<K extends NetKind>(kind: K, filter: NetFilter = {}, limit = 1000) {
      const rows = matching(kind, filter).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
      return structuredClone(rows.slice(0, limit)) as NetOf<K>[];
    },
    async count(kind, filter = {}) {
      return matching(kind, filter).length;
    },
    async insert(record) {
      if (load().some((r) => r.id === record.id)) return false;
      records.push(structuredClone(record));
      save();
      return true;
    },
    async update<K extends NetKind>(kind: K, id: string, patch: Partial<NetOf<K>>) {
      const found = load().find((r) => r.kind === kind && r.id === id);
      if (!found) return null;
      Object.assign(found, structuredClone(patch), { kind, id });
      save();
      return structuredClone(found) as NetOf<K>;
    },
    async remove(id) {
      records = load().filter((r) => r.id !== id);
      save();
    },
  };
}

const PAGE = 1000;

export function supabaseNetworkStore(url: string, serviceRoleKey: string, fetchImpl?: typeof fetch): NetworkStore {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/network_records`;

  async function request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'HEAD', query: Record<string, string>, body?: unknown, prefer?: string) {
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
    const text = method === 'HEAD' ? '' : await res.text();
    if (!res.ok) {
      // Only the code is kept: the details can hold row values.
      let code = '';
      try { code = JSON.parse(text)?.code ?? ''; } catch { /* a gateway page */ }
      throw Object.assign(new Error(`Network database error (${res.status} ${code})`), { code });
    }
    return { rows: text ? (JSON.parse(text) as { data: NetworkRecord }[]) : [], res };
  }

  const row = (r: NetworkRecord) => ({
    id: r.id,
    kind: r.kind,
    teacher_id: field(r, 'teacher_id') ?? null,
    school_id: field(r, 'school_id') ?? null,
    ref_id: field(r, 'ref_id') ?? null,
    data: r,
    created_at: r.created_at,
  });

  const where = (kind: NetKind, filter: NetFilter) => {
    const query: Record<string, string> = { kind: `eq.${kind}` };
    for (const f of FILTERS) if (filter[f] !== undefined) query[f] = `eq.${filter[f]}`;
    return query;
  };

  async function get<K extends NetKind>(kind: K, id: string): Promise<NetOf<K> | null> {
    const { rows } = await request('GET', { select: 'data', id: `eq.${id}`, kind: `eq.${kind}`, limit: '1' });
    return rows[0] ? (rows[0].data as NetOf<K>) : null;
  }

  return {
    get,
    async list<K extends NetKind>(kind: K, filter: NetFilter = {}, limit = 1000) {
      const out: NetOf<K>[] = [];
      for (let offset = 0; out.length < limit; offset += PAGE) {
        const take = Math.min(PAGE, limit - out.length);
        const { rows } = await request('GET', { select: 'data', ...where(kind, filter), order: 'created_at.desc,id.desc', limit: String(take), offset: String(offset) });
        out.push(...rows.map((r) => r.data as NetOf<K>));
        if (rows.length < take) break;
      }
      return out;
    },
    async count(kind, filter = {}) {
      const { res } = await request('HEAD', { select: 'id', ...where(kind, filter) }, undefined, 'count=exact');
      return Number(res.headers.get('content-range')?.split('/')[1] ?? 0) || 0;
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
    async update<K extends NetKind>(kind: K, id: string, patch: Partial<NetOf<K>>) {
      const current = await get(kind, id);
      if (!current) return null;
      const next = { ...current, ...patch, kind, id } as NetOf<K>;
      await request('PATCH', { id: `eq.${id}` }, row(next), 'return=minimal');
      return next;
    },
    async remove(id) {
      await request('DELETE', { id: `eq.${id}` }, undefined, 'return=minimal');
    },
  };
}

let override: NetworkStore | null | undefined;
let local: { file: string; store: NetworkStore } | undefined;

export function getNetworkStore(): NetworkStore | null {
  if (override !== undefined) return override;
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) return supabaseNetworkStore(url, key);
  if (process.env.NODE_ENV === 'production') return null;
  const file = path.join(process.cwd(), 'data', 'network.dev.json');
  if (local?.file !== file) local = { file, store: memoryNetworkStore(file) };
  return local.store;
}

export function setNetworkStoreForTests(store: NetworkStore | null | undefined): void {
  override = store;
}
