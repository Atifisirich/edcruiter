/**
 * Where teacher profile pages are kept. Server only. Same rule as teacher accounts:
 *   - SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set: Supabase.
 *   - not set, outside production: a local file, data/teacher-pages.dev.json.
 *   - not set, in production: null, and pages are off.
 * Table: supabase/migrations/20261204000000_teacher_pages.sql
 */
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { TeacherPage, Visibility } from './page';

export interface PageStore {
  byTeacher(teacherId: string): Promise<TeacherPage | null>;
  byHandle(handle: string): Promise<TeacherPage | null>;
  /** False when the handle belongs to another teacher. */
  save(page: TeacherPage): Promise<boolean>;
  list(filter: { visibility?: Visibility[]; open_to_work?: boolean }): Promise<TeacherPage[]>;
  remove(teacherId: string): Promise<void>;
}

/** Fills in fields added after a page was saved. */
function withDefaults(p: TeacherPage): TeacherPage {
  return {
    ...p,
    headline: p.headline ?? '',
    photo: p.photo ?? '',
    demo_video_url: p.demo_video_url ?? '',
    experience: p.experience ?? [],
    education: p.education ?? [],
    certificates: p.certificates ?? [],
    skills: p.skills ?? [],
  };
}

export function memoryPageStore(file?: string): PageStore {
  let pages: TeacherPage[] = [];

  function load(): TeacherPage[] {
    if (!file) return pages;
    try {
      pages = JSON.parse(fs.readFileSync(file, 'utf-8')) as TeacherPage[];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable.${Date.now()}`);
      pages = [];
    }
    return pages;
  }

  function write(): void {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp.${randomUUID()}`;
    fs.writeFileSync(tmp, JSON.stringify(pages, null, 2), 'utf-8');
    fs.renameSync(tmp, file);
  }

  const copy = (p: TeacherPage | undefined) => (p ? withDefaults(structuredClone(p)) : null);

  return {
    async byTeacher(teacherId) {
      return copy(load().find((p) => p.teacher_id === teacherId));
    },
    async byHandle(handle) {
      return copy(load().find((p) => p.handle === handle));
    },
    async save(page) {
      const all = load();
      if (all.some((p) => p.handle === page.handle && p.teacher_id !== page.teacher_id)) return false;
      pages = [...all.filter((p) => p.teacher_id !== page.teacher_id), structuredClone(page)];
      write();
      return true;
    },
    async list(filter) {
      return load()
        .filter((p) => (!filter.visibility || filter.visibility.includes(p.visibility)) && (filter.open_to_work === undefined || p.open_to_work === filter.open_to_work))
        .map((p) => withDefaults(structuredClone(p)));
    },
    async remove(teacherId) {
      pages = load().filter((p) => p.teacher_id !== teacherId);
      write();
    },
  };
}

const PAGE = 1000;

export function supabasePageStore(url: string, serviceRoleKey: string, fetchImpl?: typeof fetch): PageStore {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/teacher_pages`;

  async function request(method: 'GET' | 'POST' | 'DELETE', query: Record<string, string>, body?: unknown, prefer?: string) {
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
      // Only the code and constraint are kept: the details can hold row values.
      let code = '';
      let message = '';
      try { ({ code = '', message = '' } = JSON.parse(text) ?? {}); } catch { /* a gateway page */ }
      throw Object.assign(new Error(`Teacher page database error (${res.status} ${code})`), { code, handleTaken: message.includes('teacher_pages_handle_key') });
    }
    return text ? (JSON.parse(text) as { data: TeacherPage }[]) : [];
  }

  const one = async (query: Record<string, string>) => {
    const rows = await request('GET', { select: 'data', limit: '1', ...query });
    return rows[0] ? withDefaults(rows[0].data) : null;
  };

  return {
    byTeacher: (teacherId) => one({ teacher_id: `eq.${teacherId}` }),
    byHandle: (handle) => one({ handle: `eq.${handle}` }),
    async save(page) {
      try {
        await request('POST', { on_conflict: 'teacher_id' }, {
          teacher_id: page.teacher_id,
          handle: page.handle,
          visibility: page.visibility,
          open_to_work: page.open_to_work,
          data: page,
          updated_at: page.updated_at,
        }, 'resolution=merge-duplicates,return=minimal');
        return true;
      } catch (e) {
        if ((e as { handleTaken?: boolean }).handleTaken) return false;
        throw e;
      }
    },
    async list(filter) {
      const query: Record<string, string> = { select: 'data', order: 'updated_at.desc', limit: String(PAGE) };
      if (filter.visibility) query.visibility = `in.(${filter.visibility.join(',')})`;
      if (filter.open_to_work !== undefined) query.open_to_work = `eq.${filter.open_to_work}`;
      const out: TeacherPage[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const rows = await request('GET', { ...query, offset: String(offset) });
        out.push(...rows.map((r) => withDefaults(r.data)));
        if (rows.length < PAGE) return out;
      }
    },
    async remove(teacherId) {
      await request('DELETE', { teacher_id: `eq.${teacherId}` }, undefined, 'return=minimal');
    },
  };
}

let override: PageStore | null | undefined;
let local: { file: string; store: PageStore } | undefined;

export function getPageStore(): PageStore | null {
  if (override !== undefined) return override;
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) return supabasePageStore(url, key);
  if (process.env.NODE_ENV === 'production') return null;
  const file = path.join(process.cwd(), 'data', 'teacher-pages.dev.json');
  if (local?.file !== file) local = { file, store: memoryPageStore(file) };
  return local.store;
}

export function setPageStoreForTests(store: PageStore | null | undefined): void {
  override = store;
}
