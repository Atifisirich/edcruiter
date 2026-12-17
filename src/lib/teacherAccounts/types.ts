/**
 * Teacher accounts: one account per teacher, across schools. The account, its
 * profile and the links to applications live in Supabase (Postgres); the
 * applications themselves stay the schools' candidate records.
 *
 * Privacy rules every part must keep:
 *   - a school never sees another school's applications, scores or notes;
 *   - a teacher never sees scores or staff notes;
 *   - an application is linked to an account only by proof: the person opened
 *     that application's own link, applied while signed in, or verified the
 *     email address it carries. Never by a matching phone number alone.
 */

export interface Teacher {
  id: string;
  name: string;
  /** Lower-case, or null for a teacher who signs in with a phone number. */
  email: string | null;
  /** Ten digits (see phoneKey), or null. */
  phone: string | null;
  /** From password.ts hashPassword. Never sent to a browser. */
  password_hash: string;
  email_verified_at: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface TeacherProfile {
  teacher_id: string;
  location: string;
  subjects: string[];
  grades: string[];
  boards: string[];
  languages: string[];
  qualification: string;
  experience_band: string;
  current_employer: string;
  expected_salary_monthly: number | null;
  notice_period: string;
  about: string;
  updated_at: string;
}

export type ApplicationSource = 'invite' | 'job_board' | 'email_match';

export interface TeacherApplicationLink {
  teacher_id: string;
  candidate_id: string;
  school_id: string;
  source: ApplicationSource;
  linked_at: string;
}

export interface TeacherConsent {
  teacher_id: string;
  kind: 'account_terms';
  version: string;
  granted_at: string;
}

export type NewTeacher = Pick<Teacher, 'name' | 'email' | 'phone' | 'password_hash'> & { email_verified_at?: string | null };

/** Thrown by createTeacher or updateTeacher when the email or phone already belongs to an account. */
export class DuplicateTeacherError extends Error {
  constructor(readonly field: 'email' | 'phone') {
    super(`An account with this ${field} already exists.`);
    this.name = 'DuplicateTeacherError';
  }
}

export interface TeacherStore {
  createTeacher(input: NewTeacher): Promise<Teacher>;
  getTeacherById(id: string): Promise<Teacher | null>;
  getTeacherByEmail(email: string): Promise<Teacher | null>;
  getTeacherByPhone(phone: string): Promise<Teacher | null>;
  updateTeacher(id: string, patch: Partial<Pick<Teacher, 'name' | 'email' | 'phone' | 'password_hash' | 'email_verified_at' | 'last_login_at'>>): Promise<Teacher | null>;
  /** Removes the account, its profile, links and consents. */
  deleteTeacher(id: string): Promise<void>;
  /** When each account was created, for platform counts. Optional so older stores keep working. */
  teacherCreatedDates?(): Promise<string[]>;

  getProfile(teacherId: string): Promise<TeacherProfile | null>;
  saveProfile(profile: TeacherProfile): Promise<TeacherProfile>;

  /** One account per application: linking a candidate already linked to someone else returns false. Linking twice to the same teacher returns true. */
  linkApplication(link: Omit<TeacherApplicationLink, 'linked_at'>): Promise<boolean>;
  listApplications(teacherId: string): Promise<TeacherApplicationLink[]>;
  /** Which of these candidates at this school have an account. */
  linkedCandidateIds(schoolId: string, candidateIds: string[]): Promise<string[]>;

  addConsent(consent: Omit<TeacherConsent, 'granted_at'>): Promise<void>;
}
