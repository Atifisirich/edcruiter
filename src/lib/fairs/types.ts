/**
 * Online hiring fairs: the platform owner sets a fair up, schools buy a booth,
 * teachers (with their teacher account) apply and book interview times.
 *
 * Privacy rules every part must keep:
 *   - a school sees a teacher only after that teacher applied to its own booth;
 *   - a teacher is never shown a school's decision notes;
 *   - an interview room link is shown only to the teacher who booked it;
 *   - paying for anything never changes who a school sees or hires.
 */

/** draft: only the owner. selling: schools can buy. open and live: public. closed: over. */
export type FairStatus = 'draft' | 'selling' | 'open' | 'live' | 'closed';

export interface FairPackage {
  id: string;
  name: string;
  /** Before GST. */
  price_inr: number;
  max_vacancies: number;
  /** Interviews the school can hold at the same time. */
  rooms: number;
  featured: boolean;
  includes: string;
}

export interface Fair {
  kind: 'fair';
  id: string;
  fair_id: string;
  slug: string;
  name: string;
  city: string;
  about: string;
  /** YYYY-MM-DD, India time. */
  starts_on: string;
  ends_on: string;
  /** HH:MM, India time. Interviews are booked inside these hours. */
  day_start: string;
  day_end: string;
  status: FairStatus;
  packages: FairPackage[];
  /** An optional extra for teachers. 0 means it is not offered. GST included. */
  pass_price_inr: number;
  pass_includes: string;
  apply_days_after: number;
  school_access_days_after: number;
  ad_spend_inr: number;
  other_costs_inr: number;
  created_at: string;
}

export interface Vacancy {
  id: string;
  title: string;
  subject: string;
  grades: string;
  salary_min: number | null;
  salary_max: number | null;
  openings: number;
}

export interface InterviewWindow {
  date: string;
  from: string;
  to: string;
  minutes: number;
}

export type PayState = 'unpaid' | 'claimed' | 'paid';

export interface Booth {
  kind: 'booth';
  id: string;
  fair_id: string;
  school_id: string;
  /** The package as it was when chosen, so later price changes do not touch it. */
  package: FairPackage;
  price_inr: number;
  gst_inr: number;
  total_inr: number;
  payment: PayState;
  payment_ref: string;
  payment_note: string;
  paid_at: string | null;
  hidden: boolean;
  headline: string;
  about: string;
  benefits: string;
  location: string;
  video_url: string;
  room_links: string[];
  vacancies: Vacancy[];
  windows: InterviewWindow[];
  created_at: string;
}

export interface Registration {
  kind: 'registration';
  id: string;
  fair_id: string;
  teacher_id: string;
  /** Which ad or link brought them. */
  source: string;
  consent_at: string;
  consent_version: string;
  pass: PayState;
  pass_amount_inr: number;
  pass_ref: string;
  created_at: string;
}

export type Decision = 'new' | 'shortlisted' | 'maybe' | 'not_selected';

export interface FairApplication {
  kind: 'application';
  id: string;
  fair_id: string;
  booth_id: string;
  school_id: string;
  teacher_id: string;
  vacancy_id: string;
  vacancy_title: string;
  decision: Decision;
  note: string;
  created_at: string;
}

export interface Booking {
  kind: 'booking';
  id: string;
  fair_id: string;
  booth_id: string;
  school_id: string;
  teacher_id: string;
  starts_at: string;
  minutes: number;
  room: number;
}

export interface FairOrder {
  kind: 'order';
  /** Razorpay's order id. */
  id: string;
  fair_id: string;
  school_id?: string;
  teacher_id?: string;
  /** The booth or registration being paid for. */
  target_id: string;
  amount_paise: number;
  status: 'created' | 'paid';
  payment_id: string;
  /** Money that paid for nothing, to be refunded. */
  extra_payment_ids: string[];
}

export type FairRecord = Fair | Booth | Registration | FairApplication | Booking | FairOrder;
export type RecordKind = FairRecord['kind'];
export type RecordOf<K extends RecordKind> = Extract<FairRecord, { kind: K }>;

export interface RecordFilter {
  fair_id?: string;
  school_id?: string;
  teacher_id?: string;
}

export interface FairStore {
  get<K extends RecordKind>(kind: K, id: string): Promise<RecordOf<K> | null>;
  list<K extends RecordKind>(kind: K, filter?: RecordFilter): Promise<RecordOf<K>[]>;
  /** False when the id is already taken. This is what stops two people booking one slot. */
  insert(record: FairRecord): Promise<boolean>;
  update<K extends RecordKind>(kind: K, id: string, patch: Partial<RecordOf<K>>): Promise<RecordOf<K> | null>;
  remove(id: string): Promise<void>;
}
