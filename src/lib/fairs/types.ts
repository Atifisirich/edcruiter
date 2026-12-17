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
  /** Registered teachers the school may invite to apply. 0 means the school cannot search teachers. */
  invites: number;
  /** Live talks the school may hold during the fair. */
  talks: number;
  includes: string;
}

/** Something extra a school can buy with its booth. Each one adds `amount` of `adds`. */
export type AddonKind = 'room' | 'vacancies' | 'invites' | 'featured_vacancy';

export interface FairAddon {
  id: string;
  name: string;
  /** Before GST, for one. */
  price_inr: number;
  adds: AddonKind;
  amount: number;
  max_qty: number;
}

export interface ChosenAddon extends FairAddon {
  qty: number;
}

/** A talk at the fair: a school's, or one the owner sets up. The link is shown only to registered teachers. */
export interface Talk {
  id: string;
  title: string;
  starts_at: string;
  minutes: number;
  link: string;
}

export interface Sponsor {
  id: string;
  name: string;
  tier: string;
  link: string;
  logo_url: string;
  /** What they paid, before GST. Counted in the fair's money. */
  amount_inr: number;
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
  /** A recorded masterclass, shown only to teachers with the pass. */
  pass_masterclass_url: string;
  /** Booths chosen up to and including this day (India time) get the early-bird discount. Empty: none. */
  early_bird_until: string;
  early_bird_percent: number;
  addons: FairAddon[];
  sponsors: Sponsor[];
  /** Talks the owner runs, such as a welcome or a sponsor's session. */
  talks: Talk[];
  /** A paid booth with fewer teachers applying than this is owed a discount next time. 0: no promise. */
  guarantee_min: number;
  /** Send WhatsApp interview reminders. Needs the fair_interview_reminder template approved by Meta. */
  whatsapp_reminders: boolean;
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
  /** Shown first, with a mark. Limited by the featured vacancies the school bought. */
  featured?: boolean;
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
  addons: ChosenAddon[];
  /** Package and add-ons before any discount, before GST. */
  list_price_inr: number;
  discount_inr: number;
  coupon_code: string;
  /** After discounts, before GST. */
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
  talks: Talk[];
  /** The school is at its desk now and takes teachers from the queue. */
  desk_open: boolean;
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
  /** Schools at this fair may find the profile (without name or contacts) and invite the teacher. */
  open_to_invites: boolean;
  /** Interview reminders on WhatsApp. */
  whatsapp_ok: boolean;
  /** Taken out of the fair by the owner after a report. */
  blocked: boolean;
  /** The code on the teacher's QR pass. Made when first asked for. */
  checkin_code?: string;
  /** When fair staff scanned the pass at the venue. Empty until then. */
  checked_in_at?: string | null;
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
  /** When the school spoke to this teacher (set when the queue entry is finished, or by hand). */
  interviewed_at?: string | null;
  /** The school's own candidate made from this application after the fair, so it is never added twice. */
  candidate_id?: string | null;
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
  /** Reminders already sent: 'day' (the day before) and 'soon' (two hours before). */
  reminded?: string[];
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

/** A discount code. fair_id 'all' works at any fair. school_id, when set, limits it to that school. */
export interface Coupon {
  kind: 'coupon';
  /** The code, upper case. */
  id: string;
  fair_id: string;
  school_id?: string;
  percent_off: number;
  amount_off_inr: number;
  max_uses: number;
  /** Last day it works, India time. Empty: no end. */
  until: string;
  note: string;
  created_at: string;
}

/** A school asking a registered teacher to apply. */
export interface Invite {
  kind: 'invite';
  id: string;
  fair_id: string;
  booth_id: string;
  school_id: string;
  teacher_id: string;
  vacancy_id: string;
  vacancy_title: string;
  message: string;
  created_at: string;
}

/** A teacher waiting at a school's desk on fair day. */
export interface QueueEntry {
  kind: 'queue';
  id: string;
  fair_id: string;
  booth_id: string;
  school_id: string;
  teacher_id: string;
  status: 'waiting' | 'called' | 'done' | 'left';
  joined_at: string;
  called_at: string | null;
  room: number;
  /** The number the teacher is told when joining: 1, 2, 3 ... for this desk. */
  ticket?: number;
}

export interface ChatMessage {
  kind: 'message';
  id: string;
  fair_id: string;
  booth_id: string;
  school_id: string;
  teacher_id: string;
  from: 'school' | 'teacher';
  text: string;
  at: string;
}

export interface Report {
  kind: 'report';
  id: string;
  fair_id: string;
  school_id: string;
  teacher_id: string;
  /** Who complained: a teacher about a school, or a school about a teacher. */
  by: 'school' | 'teacher';
  reason: string;
  status: 'open' | 'closed';
  at: string;
}

export interface PracticeRound {
  at: string;
  questions: string[];
  answers: string[];
  feedback: { question: string; score: number; comment: string }[];
  summary: string;
}

export interface TestAttempt {
  started_at: string;
  finished_at: string | null;
  subject: string;
  answers: number[];
  score: number | null;
}

export interface CvFeedback {
  at: string;
  strengths: string[];
  fixes: string[];
  summary: string;
}

/** What a teacher with the career pass has done with it. */
export interface Career {
  kind: 'career';
  id: string;
  fair_id: string;
  teacher_id: string;
  /** Questions handed out and not yet answered. */
  practice_open: string[];
  practice: PracticeRound[];
  tests: TestAttempt[];
  cv: CvFeedback[];
}

export interface QuizQuestion {
  q: string;
  options: string[];
  answer: number;
}

/** One subject test for a fair, the same for every teacher of that subject. */
export interface Quiz {
  kind: 'quiz';
  id: string;
  fair_id: string;
  subject: string;
  questions: QuizQuestion[];
}

export type FairRecord =
  | Fair | Booth | Registration | FairApplication | Booking | FairOrder
  | Coupon | Invite | QueueEntry | ChatMessage | Report | Career | Quiz;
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
