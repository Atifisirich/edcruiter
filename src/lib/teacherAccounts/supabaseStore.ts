/**
 * Teacher accounts in Supabase, through its REST API (PostgREST) with fetch.
 * Server only: it holds the service role key, which bypasses row level security.
 * Tables: supabase/migrations/20261130000000_teacher_accounts.sql
 */
import { cleanPatch, cleanProfile, emailValue, phoneValue } from './memoryStore';
import {
  DuplicateTeacherError,
  type Teacher,
  type TeacherApplicationLink,
  type TeacherProfile,
  type TeacherStore,
} from './types';

const TIMEOUT_MS = 10_000;
/** Ids per request in an `in.(...)` filter, to keep the address a safe length. */
const CHUNK = 100;

/** A refused request. Carries no row values: PostgREST's `details` can hold emails and phones. */
class SupabaseError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(`Teacher account database error (${status}${code ? ` ${code}` : ''})${message ? `: ${message}` : ''}`);
    this.name = 'SupabaseError';
  }
}

const isUniqueViolation = (e: unknown): e is SupabaseError => e instanceof SupabaseError && e.code === '23505';

/** Postgres returns "+00:00" offsets and microseconds; the app uses toISOString form. */
const iso = (value: string): string => new Date(value).toISOString();
const isoOrNull = (value: string | null): string | null => (value ? iso(value) : null);

const toTeacher = (row: Teacher): Teacher => ({
  ...row,
  email_verified_at: isoOrNull(row.email_verified_at),
  created_at: iso(row.created_at),
  last_login_at: isoOrNull(row.last_login_at),
});
const toProfile = (row: TeacherProfile): TeacherProfile => ({ ...row, updated_at: iso(row.updated_at) });

function teacherError(e: unknown): unknown {
  if (!isUniqueViolation(e)) return e;
  if (e.message.includes('teachers_email_key')) return new DuplicateTeacherError('email');
  if (e.message.includes('teachers_phone_key')) return new DuplicateTeacherError('phone');
  return e;
}

export function supabaseTeacherStore(url: string, serviceRoleKey: string, fetchImpl?: typeof fetch): TeacherStore {
  const base = `${url.replace(/\/+$/, '')}/rest/v1`;

  async function request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    table: string,
    query: Record<string, string>,
    body?: unknown,
    prefer?: string,
  ): Promise<T[]> {
    const search = new URLSearchParams(query).toString();
    const headers: Record<string, string> = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const res = await (fetchImpl ?? fetch)(`${base}/${table}${search ? `?${search}` : ''}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) {
      let error: { code?: string; message?: string } = {};
      try { error = JSON.parse(text) ?? {}; } catch { /* not JSON, e.g. a gateway page */ }
      throw new SupabaseError(res.status, error.code ?? '', error.message ?? '');
    }
    return text ? (JSON.parse(text) as T[]) : [];
  }

  async function findTeacher(column: 'id' | 'email' | 'phone', value: string | null): Promise<Teacher | null> {
    if (!value) return null;
    const rows = await request<Teacher>('GET', 'teachers', { select: '*', [column]: `eq.${value}`, limit: '1' });
    return rows[0] ? toTeacher(rows[0]) : null;
  }

  return {
    async createTeacher(input) {
      try {
        const rows = await request<Teacher>('POST', 'teachers', {}, {
          name: input.name,
          email: emailValue(input.email),
          phone: phoneValue(input.phone),
          password_hash: input.password_hash,
          email_verified_at: input.email_verified_at ?? null,
        }, 'return=representation');
        return toTeacher(rows[0]);
      } catch (e) {
        throw teacherError(e);
      }
    },

    async teacherCreatedDates() {
      const dates: string[] = [];
      const PAGE = 1000;
      for (let offset = 0; ; offset += PAGE) {
        const rows = await request<{ created_at: string }>('GET', 'teachers', { select: 'created_at', order: 'created_at.asc', limit: String(PAGE), offset: String(offset) });
        dates.push(...rows.map((r) => iso(r.created_at)));
        if (rows.length < PAGE) return dates;
      }
    },

    getTeacherById: (id) => findTeacher('id', id),
    getTeacherByEmail: (email) => findTeacher('email', emailValue(email)),
    getTeacherByPhone: (phone) => findTeacher('phone', phoneValue(phone)),

    async updateTeacher(id, patch) {
      const changes = cleanPatch(patch);
      if (Object.keys(changes).length === 0) return findTeacher('id', id);
      try {
        const rows = await request<Teacher>('PATCH', 'teachers', { id: `eq.${id}` }, changes, 'return=representation');
        return rows[0] ? toTeacher(rows[0]) : null;
      } catch (e) {
        throw teacherError(e);
      }
    },

    // Profile, links and consents go with it (on delete cascade).
    async deleteTeacher(id) {
      await request('DELETE', 'teachers', { id: `eq.${id}` }, undefined, 'return=minimal');
    },

    async getProfile(teacherId) {
      const rows = await request<TeacherProfile>('GET', 'teacher_profiles', { select: '*', teacher_id: `eq.${teacherId}`, limit: '1' });
      return rows[0] ? toProfile(rows[0]) : null;
    },

    async saveProfile(profile) {
      const rows = await request<TeacherProfile>(
        'POST', 'teacher_profiles', { on_conflict: 'teacher_id' }, cleanProfile(profile),
        'resolution=merge-duplicates,return=representation',
      );
      return toProfile(rows[0]);
    },

    async linkApplication(link) {
      try {
        await request('POST', 'teacher_applications', {}, {
          teacher_id: link.teacher_id,
          candidate_id: link.candidate_id,
          school_id: link.school_id,
          source: link.source,
        }, 'return=minimal');
        return true;
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const rows = await request<TeacherApplicationLink>('GET', 'teacher_applications', {
          select: 'teacher_id', candidate_id: `eq.${link.candidate_id}`, limit: '1',
        });
        return rows[0]?.teacher_id === link.teacher_id;
      }
    },

    async listApplications(teacherId) {
      const rows = await request<TeacherApplicationLink>('GET', 'teacher_applications', {
        select: '*', teacher_id: `eq.${teacherId}`, order: 'linked_at.asc',
      });
      return rows.map((row) => ({ ...row, linked_at: iso(row.linked_at) }));
    },

    async linkedCandidateIds(schoolId, candidateIds) {
      const ids = [...new Set(candidateIds)];
      const found: string[] = [];
      for (let i = 0; i < ids.length; i += CHUNK) {
        const list = ids.slice(i, i + CHUNK).map((id) => `"${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',');
        const rows = await request<{ candidate_id: string }>('GET', 'teacher_applications', {
          select: 'candidate_id', school_id: `eq.${schoolId}`, candidate_id: `in.(${list})`,
        });
        found.push(...rows.map((row) => row.candidate_id));
      }
      return found;
    },

    // The first grant of a version is the record; a repeat adds nothing.
    async addConsent(consent) {
      await request(
        'POST', 'teacher_consents', { on_conflict: 'teacher_id,kind,version' },
        { teacher_id: consent.teacher_id, kind: consent.kind, version: consent.version },
        'resolution=ignore-duplicates,return=minimal',
      );
    },
  };
}
