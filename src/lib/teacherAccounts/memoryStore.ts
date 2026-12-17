/**
 * Teacher accounts kept in memory, for development and tests. Given a file, it
 * reads the file before each operation and writes it after each change, so
 * several copies of this module (Next dev reloads) never overwrite each other.
 */
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { phoneKey } from '../leadLists';
import {
  DuplicateTeacherError,
  type Teacher,
  type TeacherApplicationLink,
  type TeacherConsent,
  type TeacherProfile,
  type TeacherStore,
} from './types';

export const emailValue = (email: string | null | undefined): string | null => (email || '').trim().toLowerCase() || null;
export const phoneValue = (phone: string | null | undefined): string | null => phoneKey(phone ?? undefined) || null;

type TeacherPatch = Parameters<TeacherStore['updateTeacher']>[1];

/** Only the fields that may change, with email and phone in their stored form. */
export function cleanPatch(patch: TeacherPatch): TeacherPatch {
  const out: TeacherPatch = {};
  if (patch.name !== undefined) out.name = patch.name;
  if (patch.email !== undefined) out.email = emailValue(patch.email);
  if (patch.phone !== undefined) out.phone = phoneValue(patch.phone);
  if (patch.password_hash !== undefined) out.password_hash = patch.password_hash;
  if (patch.email_verified_at !== undefined) out.email_verified_at = patch.email_verified_at;
  if (patch.last_login_at !== undefined) out.last_login_at = patch.last_login_at;
  return out;
}

/** Exactly the profile's own fields, so nothing extra is ever stored. */
export function cleanProfile(p: TeacherProfile): TeacherProfile {
  return {
    teacher_id: p.teacher_id,
    location: p.location,
    subjects: [...p.subjects],
    grades: [...p.grades],
    boards: [...p.boards],
    languages: [...p.languages],
    qualification: p.qualification,
    experience_band: p.experience_band,
    current_employer: p.current_employer,
    expected_salary_monthly: p.expected_salary_monthly,
    notice_period: p.notice_period,
    about: p.about,
    updated_at: p.updated_at,
  };
}

interface Data {
  teachers: Teacher[];
  profiles: TeacherProfile[];
  applications: TeacherApplicationLink[];
  consents: TeacherConsent[];
}

const empty = (): Data => ({ teachers: [], profiles: [], applications: [], consents: [] });

export function memoryTeacherStore(file?: string): TeacherStore {
  let data = empty();

  function load(): Data {
    if (!file) return data;
    let raw: string;
    try {
      raw = fs.readFileSync(file, 'utf-8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return (data = empty());
    }
    try {
      data = { ...empty(), ...(JSON.parse(raw) as Partial<Data>) };
    } catch {
      // Never overwrite a file we could not read: set it aside.
      fs.renameSync(file, `${file}.unreadable.${Date.now()}`);
      data = empty();
    }
    return data;
  }

  function save(): void {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp.${randomUUID()}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, file);
  }

  function assertFree(d: Data, email: string | null | undefined, phone: string | null | undefined, selfId?: string): void {
    const others = d.teachers.filter((t) => t.id !== selfId);
    if (email && others.some((t) => t.email === email)) throw new DuplicateTeacherError('email');
    if (phone && others.some((t) => t.phone === phone)) throw new DuplicateTeacherError('phone');
  }

  function assertTeacher(d: Data, id: string): void {
    if (!d.teachers.some((t) => t.id === id)) throw new Error('No such teacher account.');
  }

  /** Callers get copies, so changing a result never changes the store. */
  const copy = <T>(value: T | undefined): T | null => (value === undefined ? null : structuredClone(value));

  return {
    async createTeacher(input) {
      const d = load();
      const email = emailValue(input.email);
      const phone = phoneValue(input.phone);
      assertFree(d, email, phone);
      const teacher: Teacher = {
        id: randomUUID(),
        name: input.name,
        email,
        phone,
        password_hash: input.password_hash,
        email_verified_at: input.email_verified_at ?? null,
        created_at: new Date().toISOString(),
        last_login_at: null,
      };
      d.teachers.push(teacher);
      save();
      return structuredClone(teacher);
    },

    async teacherCreatedDates() {
      return load().teachers.map((t) => t.created_at);
    },

    async getTeacherById(id) {
      return copy(load().teachers.find((t) => t.id === id));
    },

    async getTeacherByEmail(email) {
      const key = emailValue(email);
      return key ? copy(load().teachers.find((t) => t.email === key)) : null;
    },

    async getTeacherByPhone(phone) {
      const key = phoneValue(phone);
      return key ? copy(load().teachers.find((t) => t.phone === key)) : null;
    },

    async updateTeacher(id, patch) {
      const d = load();
      const teacher = d.teachers.find((t) => t.id === id);
      if (!teacher) return null;
      const changes = cleanPatch(patch);
      assertFree(d, changes.email, changes.phone, id);
      Object.assign(teacher, changes);
      save();
      return structuredClone(teacher);
    },

    async deleteTeacher(id) {
      const d = load();
      d.teachers = d.teachers.filter((t) => t.id !== id);
      d.profiles = d.profiles.filter((p) => p.teacher_id !== id);
      d.applications = d.applications.filter((a) => a.teacher_id !== id);
      d.consents = d.consents.filter((c) => c.teacher_id !== id);
      save();
    },

    async getProfile(teacherId) {
      return copy(load().profiles.find((p) => p.teacher_id === teacherId));
    },

    async saveProfile(profile) {
      const d = load();
      assertTeacher(d, profile.teacher_id);
      const row = cleanProfile(profile);
      d.profiles = [...d.profiles.filter((p) => p.teacher_id !== row.teacher_id), row];
      save();
      return structuredClone(row);
    },

    async linkApplication(link) {
      const d = load();
      const existing = d.applications.find((a) => a.candidate_id === link.candidate_id);
      if (existing) return existing.teacher_id === link.teacher_id;
      assertTeacher(d, link.teacher_id);
      d.applications.push({
        teacher_id: link.teacher_id,
        candidate_id: link.candidate_id,
        school_id: link.school_id,
        source: link.source,
        linked_at: new Date().toISOString(),
      });
      save();
      return true;
    },

    async listApplications(teacherId) {
      return structuredClone(load().applications.filter((a) => a.teacher_id === teacherId));
    },

    async linkedCandidateIds(schoolId, candidateIds) {
      const wanted = new Set(candidateIds);
      return load().applications.filter((a) => a.school_id === schoolId && wanted.has(a.candidate_id)).map((a) => a.candidate_id);
    },

    async addConsent(consent) {
      const d = load();
      assertTeacher(d, consent.teacher_id);
      // The first grant of a version is the record; a repeat adds nothing.
      if (d.consents.some((c) => c.teacher_id === consent.teacher_id && c.kind === consent.kind && c.version === consent.version)) return;
      d.consents.push({ teacher_id: consent.teacher_id, kind: consent.kind, version: consent.version, granted_at: new Date().toISOString() });
      save();
    },
  };
}
