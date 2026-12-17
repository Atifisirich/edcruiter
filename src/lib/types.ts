import type { AnswerBehaviour } from './answerBehaviour';
import type { ShortlistBand } from './shortlistBands';
import type { HrPolicyAnswers } from './hrPolicyTemplate';
import type { ReportSettings } from './teachingProfile';
import type { CandidateEducation } from './teacherProfile';

/**
 * Access levels. REPORTING_MANAGER, INSTITUTE_HEAD and FINAL_DECISION_MAKER all
 * carry reviewer access now (see permissions.ts); which candidates a reviewer
 * decides on comes from the school's review rounds, not from the level.
 */
export type UserRole =
  | 'SUPER_ADMIN'
  | 'SCHOOL_ADMIN'
  | 'HR'
  | 'REPORTING_MANAGER'
  | 'INSTITUTE_HEAD'
  | 'FINAL_DECISION_MAKER';

export type StageKey = 
  | 'hiring_ad_leads'
  | 'whatsapp_invite'
  | 'identity_verification'
  | 'written_theory'
  | 'micro_teaching_demo'
  | 'situational_scenario'
  | 'hr_policy_briefing'
  // Legacy aliases, kept so historical StageResult records created before
  // the current 5-stage pipeline still deserialize and score correctly
  // (see the weights table in db.ts#calculateCandidateTotalScore). Do not
  // configure a new stage against one of these — use the current key above.
  | 'self_video_intro'
  | 'subject_quiz'
  | 'behavioural_assessment'
  | 'subject_interview'
  | 'lesson_plan'
  | 'lesson_demo'
  | 'tech_round'
  | 'hr_policy_check'
  | 'reporting_manager_review'
  | 'institute_head_review'
  | 'final_decision';

export interface StageConfig {
  key: StageKey;
  name: string;
  phase: 1 | 2 | 3 | 4;
  required: boolean;
  order: number;
  description: string;
  timeLimitSeconds?: number;
}

export interface RubricDimension {
  id: string;
  name: string;
  description: string;
  weight: number;
}

export interface RubricTemplate {
  id: string;
  school_id: string;
  stage_key: StageKey;
  role_type: string;
  subject: string;
  segment: string;
  dimensions: RubricDimension[];
}

export interface QuestionnaireItem {
  id: string;
  school_id: string;
  stage_key: StageKey;
  subject: string; // 'Physics', 'Math', 'ALL'
  segment: string; // 'Secondary Grade 9 – 10', 'ALL'
  type: 'mcq' | 'case_study' | 'video_prompt';
  question_text: string;
  options?: string[];
  correct_option?: string;
  rubric_hint?: string;
  created_at: string;
}

export interface HRPolicyDocument {
  id: string;
  school_id: string;
  title: string;
  content: string;
  uploaded_at: string;
  updated_at?: string;
  category: 'code_of_conduct' | 'leave_policy' | 'safeguarding' | 'compensation' | 'general';
  /**
   * Whether a candidate must explicitly acknowledge this policy before
   * completing stage 5 (hr_policy_briefing). Defaults to true when absent —
   * every policy created before this field existed represented content the
   * school genuinely wanted acknowledged, so absence should read as
   * "required", not "optional".
   */
  required?: boolean;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  location: string;
}

export interface CurriculumGuidelines {
  board: string; // 'CBSE' | 'Cambridge IGCSE' | 'ICSE' | 'IB' | 'State Board'
  pedagogical_philosophy: string;
  focus_areas: string[];
  custom_syllabus_notes?: string;
}

/**
 * What a school has paid for. A school with no `billing` record predates plans
 * and is treated as complimentary; a self-signup starts on `none` and the
 * platform owner sets its plan once payment is received.
 */
export interface SchoolBilling {
  plan: 'none' | 'trial' | 'starter' | 'growth' | 'complimentary';
  /** ISO date the paid period ends; absent means no end date. */
  valid_until?: string;
  /** Payment reference or note entered by the platform owner. */
  note?: string;
  updated_at: string;
}

/** A job title a school gives its team (for example "Science HOD"), and the access it carries. */
export interface RoleDef {
  id: string;
  name: string;
  level: UserRole;
}

export type CallPaymentMode = 'prepaid' | 'postpaid';

/** How the platform is paid and what its invoices say. One record for the whole platform. */
export interface PlatformBilling {
  business_name: string;
  address: string;
  gstin?: string;
  /** none: no GST on invoices. added: 18% on top of the price. included: the price already contains it. */
  gst: 'none' | 'added' | 'included';
  sac_code?: string;
  upi_id: string;
  /** The payment QR code as a data: URL. */
  qr_image?: string;
  /** Minute packs a school can buy. */
  packs: number[];
}

/** Minutes bought by (or given to) a school. */
export interface CallTopup {
  id: string;
  school_id: string;
  source: 'purchase' | 'grant';
  minutes: number;
  rate_inr: number;
  list_rate_inr: number;
  /** Before GST. */
  subtotal_inr: number;
  gst_inr: number;
  total_inr: number;
  status: 'pending' | 'paid' | 'rejected';
  /** The UPI reference the school typed, or Razorpay's payment id. */
  utr?: string;
  /** Paid through Razorpay and confirmed automatically. */
  online?: boolean;
  requested_by: string;
  requested_at: string;
  decided_at?: string;
  note?: string;
  invoice_no?: string;
  /** Copied when approved, so the invoice never changes afterwards. */
  seller?: { business_name: string; address: string; gstin?: string; sac_code?: string };
  buyer?: { name: string; contact: string; email: string };
}

/** One attempt to pay through Razorpay; its id is Razorpay's order id. */
export interface OnlineOrder {
  id: string;
  school_id: string;
  kind: 'topup' | 'bill';
  /** The pack being bought, priced when the order was made. */
  quote?: { minutes: number; rate_inr: number; subtotal_inr: number; gst_inr: number; total_inr: number };
  bill_id?: string;
  amount_paise: number;
  status: 'created' | 'paid';
  payment_id?: string;
  paid_at?: string;
  /** Payments that arrived but bought nothing: to be refunded. */
  extra_payment_ids?: string[];
  requested_by: string;
  created_at: string;
}

export interface CallBillingPlan {
  /** 'days': a bill every `days` days. 'month': a bill for each calendar month. */
  every: 'days' | 'month';
  days: number;
  /** The India date (YYYY-MM-DD) the cycle is counted from. */
  start_on?: string;
}

/** One charged AI call, kept for billing even after the call record is deleted. */
export interface CallCharge {
  call_id: string;
  school_id: string;
  candidate_id: string;
  at: string;
  duration_sec: number;
  minutes: number;
  rate_inr: number;
  amount_inr: number;
  /** How it is paid for, fixed when the call ended. Absent: made before billing was set up, so it is free. */
  pay?: CallPaymentMode;
  /** Set once the charge is on a bill. */
  bill_id?: string;
}

export interface CallBillLine {
  rate_inr: number;
  calls: number;
  minutes: number;
  amount_inr: number;
}

/** What a school owes for one billing cycle. Its figures never change once raised. */
export interface CallBill {
  id: string;
  school_id: string;
  number: string;
  /** India dates: the first day of the cycle, and the day after its last. */
  period_start: string;
  period_end: string;
  created_at: string;
  lines: CallBillLine[];
  calls: number;
  minutes: number;
  amount_inr: number;
  status: 'due' | 'paid';
  paid_at?: string;
  payment_note?: string;
  /** Raised by the platform owner for earlier calls, outside the billing cycles. */
  past?: boolean;
  /** Fixed the first time the invoice is made; it never changes afterwards. */
  invoice?: CallBillInvoice;
  /** The school says it has paid; waiting for the platform owner to confirm. */
  claim?: { utr: string; by: string; at: string };
  /** Why the last "I have paid" was not accepted. */
  claim_rejected?: string;
}

export interface CallBillInvoice {
  no: string;
  issued_at: string;
  subtotal_inr: number;
  gst_inr: number;
  total_inr: number;
  seller: { business_name: string; address: string; gstin?: string; sac_code?: string };
  buyer: { name: string; contact: string; email: string };
}

export interface School {
  id: string;
  name: string;
  code: string;
  logo_url?: string;
  primary_contact: {
    name: string;
    email: string;
    phone: string;
  };
  branches: Branch[];
  subjects: string[];
  segments: string[];
  curricula: string[];
  stages_config: StageConfig[];
  curriculum_guidelines?: CurriculumGuidelines;
  created_at: string;
  status: 'active' | 'onboarding' | 'suspended';
  billing?: SchoolBilling;
  /** Configurable AI shortlist colour bands (0–100 overall score). */
  shortlist_bands?: ShortlistBand[];
  /** Structured HR answers used to generate the teacher-facing policy pack. */
  hr_policy_answers?: HrPolicyAnswers;
  /** Hiring WhatsApp line used to send assessment invites to teachers. */
  whatsapp_hiring?: WhatsAppHiringConfig;
  /** The Google account the school connected so interviews get real Google Meet links and calendar invites. See googleCalendar.ts. */
  google_calendar?: GoogleCalendarConnection;
  /** Which video observations appear in the teaching profile. See teachingProfile.ts. */
  report_settings?: ReportSettings;
  /** The school's own role names. Absent means the standard roles. See roles.ts. */
  roles?: RoleDef[];
  /** How many people of each kind the school may have, set by the platform owner. Absent means the standard seats. See seats.ts. */
  seat_limits?: Partial<Record<UserRole, number>>;
  /** A video explaining the school's policies, shown to candidates in stage 5 before the policy questions. See policyVideo.ts. */
  policy_video?: PolicyVideo;
  /** The "Do you agree…?" questions asked after the policy video. Absent means the starter set. See policyVideo.ts. */
  policy_questions?: PolicyQuestion[];
  /** The school admin has allowed HR to propose changes to the school policies. Each change still needs the admin's approval. */
  hr_can_edit_policies?: boolean;
  /** Extra things the school admin has let management do (see capabilities.ts). */
  management_grants?: string[];
  /**
   * When candidates are suggested for "Not responding". HR still confirms each one; nothing moves on its own.
   * Off unless enabled. See notResponding.ts.
   */
  not_responding_rule?: NotRespondingRule;
  /** The school's onboarding checklist, used for every teacher who joins. See onboarding.ts. */
  onboarding_template?: OnboardingTemplate;
  /** The AI screening phone call: the school's questions and whether new applicants are called automatically. See screeningCall.ts. */
  screening_call?: ScreeningCallSettings;
  /** What the school pays per started minute of an answered AI screening call, in rupees. Set by the platform owner; absent means the standard rate. */
  screening_call_price_per_min_inr?: number;
  /** The most a school may spend on AI calls in a month, in rupees, set by the platform owner. Absent or 0: no owner limit. */
  screening_call_owner_cap_inr?: number;
  /** How often the school is billed for AI calls, set by the platform owner. Absent means every 2 weeks. See callBilling.ts. */
  call_billing?: CallBillingPlan;
  /** How the school pays for AI calls, set by the platform owner. Absent: not set up, so nothing is billed or blocked. */
  call_payment_mode?: CallPaymentMode;
  /** The platform owner's last "please pay" reminder. Shown to the school only while something is owed. */
  payment_reminder?: { sent_at: string; by: string; message?: string };
  /** Bookkeeping for the call automation, so a summary or an alert goes out once. */
  screening_call_state?: { digest_on?: string; cap_alert_month?: string };
  /** Screening setups HR saved to reuse on the next lead list. */
  screening_templates?: ScreeningTemplate[];
  /** The interview rounds after the shortlist, in order. Absent means the standard three. See reviewRounds.ts. */
  review_rounds?: ReviewRound[];
  /** Whether a B.Ed or a master's degree is mandatory when a CV is read. Absent means neither is. See hiringRequirements.ts. */
  hiring_requirements?: { require_bed?: boolean; require_masters?: boolean };
  /** A campus's own review rounds, by branch id. A teacher who applied to that campus follows these instead of review_rounds. See reviewRounds.ts. */
  branch_review_rounds?: Record<string, ReviewRound[]>;
  /** What an hour of an HR person's time costs the school, in rupees. Used to estimate the money Edcruiter saved. See managementReport.ts. */
  hr_hourly_cost_inr?: number;
  /** What management lets the final decision-maker offer, by job role. See payGuide.ts. */
  pay_guide?: PayGuide;
  /** The school's own offer letter templates, next to the standard letter. See offerTemplates.ts. */
  offer_letter_templates?: OfferLetterTemplate[];
  /**
   * The school's logo as uploaded, a data URL (PNG, JPEG or WebP). Never sent to a browser as is:
   * logo_url then points at /api/schools/<id>/logo, which serves it. See schoolLogo.ts.
   */
  logo_data?: string;
  /** Who an offer letter emailed from the app seems to come from, and where the teacher's reply goes. Set by the school admin. See offerSending.ts. */
  offer_email?: OfferEmailSetting;
  /** Hand new candidates to recruiters one by one, equal share. See autoAssign.ts. */
  auto_assign?: { enabled: boolean; user_ids: string[]; paused_ids?: string[]; last_index?: number };
  /** Background verification: 'off', or required 'before_offer' / 'before_joining'. See backgroundCheck.ts. */
  background_check_mode?: 'off' | 'before_offer' | 'before_joining';
  /** The experience bands the school pays by (years), used to build the Pay Guide table. */
  pay_bands?: { from_years: number; to_years: number | null }[];
}

/** Who offer letter emails come from. Absent means 'hr_person'. */
export interface OfferEmailSetting {
  /** 'hr_person': the HR person who sends it, with their own email for replies. 'school_address': one school address for every offer. */
  sender: 'hr_person' | 'school_address';
  /** For 'school_address': where replies go, e.g. hr@school.com. */
  address?: string;
  /** For 'school_address': the name shown before "at <School>", e.g. "HR team". */
  name?: string;
  updated_by?: string;
  updated_at?: string;
}

/** How an offer letter reached the teacher. */
export type OfferSendChannel = 'app_email' | 'own_email' | 'whatsapp' | 'in_person' | 'other';

/** One time the offer letter went to the teacher, and how. See offerSending.ts. */
export interface OfferSendRecord {
  channel: OfferSendChannel;
  at: string;
  by_id: string;
  by_name: string;
  /** The email address or phone number it went to. */
  to?: string;
  /** Emailed from the app: the name the teacher saw it from, and where their reply goes. */
  from_name?: string;
  reply_to?: string;
  /** In HR's words, for 'other' (or anything worth noting). */
  note?: string;
}

/** One experience band of a job role, with the monthly gross pay it may be offered. */
export interface PayTier {
  id: string;
  from_years: number;
  /** Null means "and above". */
  to_years: number | null;
  min: number;
  ideal: number;
  max: number;
  label?: string;
}

/** A job role in the Pay Guide: the grades (and subjects) it covers, who takes the final call, and what may be offered. */
export interface PayRole {
  id: string;
  name: string;
  /** Grade ids this role teaches (see grades.ts). */
  grades: string[];
  /** Subjects it covers. Empty means any subject. */
  subjects: string[];
  /** The campus this job is for. Absent means every campus. */
  branch_id?: string;
  /** The one person who takes the final call for this role. Absent: the school admin. */
  decider_user_id?: string;
  tiers: PayTier[];
  /** Tiers for one campus, by branch id, when it pays differently. */
  branch_tiers?: Record<string, PayTier[]>;
  /** Rupees a month added to every tier for a B.Ed, and for a master's degree. */
  bed_topup?: number;
  masters_topup?: number;
  /** How many posts and how much a month in total. */
  pot?: { positions: number; monthly_budget: number };
}

export interface PayGuide {
  roles: PayRole[];
  /** Who takes the final call at each campus (user id by branch id), unless a job names someone else. */
  campus_deciders?: Record<string, string>;
}

/** The final call on one candidate: the salary offered, against the Pay Guide, and who approved it. */
export interface FinalOffer {
  role_id: string;
  role_name: string;
  monthly: number;
  tier_label: string;
  range: { min: number; ideal: number; max: number };
  years: number;
  over_range: boolean;
  over_pot: boolean;
  /** Why the decision-maker wants to go outside the range or pot. */
  reason?: string;
  status: 'approved' | 'pending_approval' | 'refused';
  decided_by_id: string;
  decided_by: string;
  decided_at: string;
  approved_by?: string;
  approved_at?: string;
  approval_note?: string;
  /** What the teacher said back, kept for the record. */
  counters?: { at: string; by: string; note: string; amount?: number }[];
  /** Earlier figures, so a change is never silent. */
  history?: { at: string; by: string; monthly: number; status: string }[];
}

/**
 * The school's policy video. Stored as numbered pieces (data/uploads/pv_<id>_<n>.part),
 * because the live server takes uploads of about 30 MB at most; it is played
 * back from the pieces too, so any length of video works.
 */
export interface PolicyVideo {
  id: string;
  title: string;
  mime: string;
  size: number;
  chunk_size: number;
  chunks: number;
  uploaded_at: string;
  uploaded_by: string;
}

/**
 * What to do with the candidate after a screening call. `suggest_decline`
 * never messages anyone on its own: HR sees a "Send the decline" button and
 * the polite decline goes out only when they press it.
 */
export type ScreeningAction = 'send_link' | 'hold' | 'flag' | 'suggest_decline';

/** How the school wants call results turned into action (the test link going out on its own). See screeningFlow.ts. */
export interface ScreeningRules {
  /** Off: results are only shown; nobody is messaged automatically. */
  enabled: boolean;
  on_proceed: ScreeningAction;
  on_maybe: ScreeningAction;
  on_not_suitable: ScreeningAction;
  /** When the candidate says on the call they are no longer interested: mark them withdrawn (no message), or treat it as Not suitable. */
  on_not_interested: 'withdraw' | 'as_not_suitable';
  /** Days a result may wait for HR before something happens (0: wait for ever). */
  hold_days: number;
  /** After `hold_days`: email HR a reminder, or (for "Wait for HR" results only) send the test link anyway. */
  after_hold: 'remind' | 'send_link';
  /** Extra calls when the candidate does not pick up or the line is busy. */
  retries: number;
  retry_gap_hours: number;
  /** After the last retry: send the test link, or flag for HR. */
  after_no_answer: 'send_link' | 'flag';
  /** When the call could not be placed or connected (for example a Do Not Disturb number). */
  after_failed: 'send_link' | 'flag';
  /** After a missed call, tell the candidate by email (and WhatsApp when a chat is open) that the school tried to reach them. */
  missed_call_message: boolean;
  /** When the candidate asks to be called at another time, ring them then. At most this many times per candidate (0: never). */
  max_callbacks: number;
  /** Calls (including retries) only happen between these hours, India time. */
  window_start_hour: number;
  window_end_hour: number;
  /** No automatic calls on Sundays. */
  skip_sundays: boolean;
}

/** The kinds of post a school hires for, each of which may have its own call questions. */
export type ScreeningGroup = 'pre_primary' | 'primary' | 'middle' | 'secondary' | 'senior_secondary' | 'non_teaching';

/** How much a question's answer matters: rules the candidate out, sends them to HR, or is only asked. */
export type QuestionImportance = 'must' | 'prefer' | 'ask';

/** A list of call questions with, for each, how much it matters and what answer the school wants. */
export interface ScreeningQuestionSet {
  questions: string[];
  /** What the school wants to hear, per question (same order). Empty for "just ask". */
  requirements: string[];
  importance: QuestionImportance[];
}

export type ScreeningLanguage = 'auto' | 'English' | 'Hindi' | 'Telugu';

/** Where a lead stands on their list. */
export type LeadStatus = 'waiting' | 'calling' | 'good_fit' | 'needs_look' | 'set_aside' | 'moved';

export interface LeadState {
  list_id: string;
  status: LeadStatus;
  /** Why they were set aside or need a look, in a few words ("No B.Ed", "No answer after 3 tries"). */
  reason?: string;
  /** The short tag the reason is counted under in the list's report. */
  reason_key?: string;
  updated_at: string;
  /** When they were moved into Candidates, and whether the test link went out. */
  moved_at?: string;
  invited?: boolean;
  /** Every other column of the uploaded sheet: the lead form's questions and answers ("Do you have B.Ed?": "Yes"). */
  answers?: { q: string; a: string }[];
}

/** What HR wants to find out on the call, made from her own words and edited by her. */
export interface LeadScreeningSetup extends ScreeningQuestionSet {
  language: ScreeningLanguage;
  /** One plain line: who counts as a good fit. Shown at the top of the list. */
  good_fit: string;
  /** Things HR asked for that were left out, and why (for example a question about age). */
  left_out?: string[];
  generated_at?: string;
}

/**
 * A batch of people a school uploaded to screen by AI phone call (for example
 * 400 leads from a job portal), kept apart from the school's candidates until
 * they are worth moving over.
 */
export interface LeadList {
  id: string;
  school_id: string;
  name: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** HR's own words for who she is looking for. */
  brief?: string;
  setup?: LeadScreeningSetup;
  /** setup: being set up. running: calling. paused: stopped by HR. done: everyone has a result. */
  status: 'setup' | 'running' | 'paused' | 'done';
  /** What happens to a good fit: moved into Candidates and sent the test link, or only moved. */
  on_good_fit: 'move_and_invite' | 'move';
  /** The test a moved good fit takes. Missing means the five-stage test. */
  interview_mode?: InterviewMode;
  started_at?: string;
  finished_at?: string;
  /** Why calling stopped on its own, such as the monthly limit being reached. */
  note?: string;
  /** Lists merged into this one, for the record. */
  merged_from?: string[];
}

/** A screening setup saved to reuse. */
export interface ScreeningTemplate {
  id: string;
  name: string;
  brief: string;
  setup: LeadScreeningSetup;
  created_at: string;
}

export interface ScreeningCallSettings {
  /** The main questions, used for every post without its own set. */
  questions: string[];
  /** A must-have for each question (same order as `questions`), written in words, e.g. "Notice period of 60 days or less". Empty means none. */
  requirements?: string[];
  /** How much each main question matters. Absent (older settings): a question with a requirement is a must-have. */
  importance?: QuestionImportance[];
  /** Posts with their own questions. A group not listed uses the main questions. */
  sets?: Partial<Record<ScreeningGroup, ScreeningQuestionSet>>;
  /** Posts (as written in the candidate's "subject") that count as non-teaching, such as "Front office" or "Accountant". */
  non_teaching_roles?: string[];
  auto_call_on_apply: boolean;
  /** Who is called automatically, and how soon. */
  auto_call?: {
    /** Minutes to wait after someone applies before ringing (0: straight away, inside calling hours). */
    delay_min: number;
    /** Tell the candidate a call is coming (email, and WhatsApp when a chat is open). */
    heads_up: boolean;
    /** Only call when the CV fit score (1–10) is at least this. 0: everyone. A CV not read yet does not stop the call. */
    min_cv_score: number;
    /** Only these kinds of post are called. Empty: every post. */
    groups: ScreeningGroup[];
  };
  /** The language the AI speaks. "auto" follows the languages the candidate gave. */
  language?: ScreeningLanguage;
  /** The school's own spending limits (0: no limit). */
  limits?: { monthly_cap_inr: number; daily_max_calls: number };
  /** Who at the school is told what. */
  notify?: { emails: string[]; good_fit_now: boolean; daily_digest: boolean };
  rules?: ScreeningRules;
  /** The school's own call script and variables. Absent: the standard script. See callScript.ts. */
  script?: CallScript;
}

export type CallTone = 'warm' | 'formal' | 'friendly';

/** How the AI caller sounds and what it says, written by the school. Any text may use {{variables}}. */
export interface CallScript {
  /** The name the AI caller gives, e.g. "Priya". */
  agent_name: string;
  tone: CallTone;
  /** The first thing said on the call. */
  greeting: string;
  /** The last thing said before hanging up. */
  closing: string;
  /** Facts the AI may share if the candidate asks: timings, salary range, address, transport. */
  school_info: string;
  /** Extra rules for the AI caller, e.g. "Never promise a salary". */
  instructions: string;
  /** The AI wraps up after about this many minutes. */
  max_minutes: number;
  /** The school's own details (a "fact" the school fills in once), used in texts as {{key}}. */
  variables: CallVariable[];
  /** Ready-made rules the school ticked (see RULE_PRESETS in callScript.ts). */
  rule_flags?: string[];
}

export interface CallVariable {
  key: string;
  /** The name the school sees, e.g. "Salary range". Absent: made from the key. */
  label?: string;
  value: string;
  /** May the AI tell a candidate this if they ask? Absent: yes. */
  share?: boolean;
}

/** A request for help sent to the Edcruiter team from the help bot. */
export interface SupportMessage {
  id: string;
  /** The school it came from; null for a candidate whose school is unknown or a platform user. */
  school_id: string | null;
  school_name?: string;
  from: { kind: 'staff' | 'candidate'; name: string; email?: string; role?: string };
  /** The page the person was on. */
  page: string;
  /** What the person wants help with, in their words or the bot's summary. */
  summary: string;
  transcript: { role: 'user' | 'assistant'; text: string }[];
  status: 'new' | 'resolved';
  created_at: string;
  resolved_at?: string;
  /** A note the team keeps, such as how it was solved. */
  note?: string;
}

export interface ScreeningCheck {
  question: string;
  requirement: string;
  result: 'met' | 'not_met' | 'unclear';
  note?: string;
  /** Absent (older calls): a must-have. */
  importance?: 'must' | 'prefer';
}

/** What was done after a call, so HR can see it. */
export interface ScreeningDecision {
  action:
    | 'link_sent' | 'would_send_link' | 'held' | 'flagged' | 'retry_scheduled' | 'none'
    | 'callback_scheduled' | 'decline_suggested' | 'declined' | 'withdrawn';
  at: string;
  detail: string;
  channels?: string[];
  retry_at?: string;
  /** When HR was last reminded about a result waiting for them. */
  reminded_at?: string;
}

/** scheduled: waiting for its time (calling hours, a delay, a call-back). skipped: never placed (for example the monthly limit was reached). */
export type ScreeningCallStatus = 'scheduled' | 'calling' | 'completed' | 'no_answer' | 'busy' | 'failed' | 'skipped';

/** One AI screening phone call to a candidate. */
export interface ScreeningCall {
  id: string;
  school_id: string;
  candidate_id: string;
  /** live: a real phone call through Sarvam. demo: no call was made; a sample conversation for showing the feature. */
  mode: 'live' | 'demo';
  status: ScreeningCallStatus;
  /** Sarvam's id for the call attempt (live calls), or Vobiz's call id when `engine` is vobiz. */
  attempt_id?: string;
  /** Who ran the conversation: Sarvam's hosted agent (absent) or our own pipeline over Vobiz. */
  engine?: 'sarvam' | 'vobiz';
  /** Own pipeline: when the candidate picked up. */
  connected_at?: string;
  /** Own pipeline: the call's instructions as filled in when it was placed, read by the voice server. */
  phone_vars?: Record<string, string>;
  /** Own pipeline: what the call used, measured by the voice server. */
  usage?: { stt_sec: number; tts_chars: number; llm_in: number; llm_out: number; llm_cached: number; stream_sec: number };
  /** The school's questions as they were when the call was placed. */
  questions: string[];
  requested_by: string;
  /** campaign: placed by a lead list's calling queue. */
  trigger: 'manual' | 'auto' | 'retry' | 'callback' | 'campaign';
  /** When a scheduled call is due. */
  scheduled_for?: string;
  /** The kind of post whose questions were asked. Absent: the main questions. */
  group?: ScreeningGroup;
  /** How much each question mattered, as it was when the call was placed. */
  importance?: QuestionImportance[];
  /** The language the AI was asked to speak. */
  language?: string;
  /** How many times this candidate has already been called back at a time they asked for. */
  callback_count?: number;
  /** What the candidate said about carrying on with the application. */
  interest?: 'interested' | 'not_interested' | 'unclear';
  /** The candidate asked to be called at another time instead of finishing the call. */
  callback?: { when_text: string; at: string };
  /** Which try this is for the candidate: 1 for the first call, 2 for the first retry, and so on. */
  attempt?: number;
  /** A must-have for each question, as it was when the call was placed. */
  requirements?: string[];
  checks?: ScreeningCheck[];
  decision?: ScreeningDecision;
  started_at: string;
  ended_at?: string;
  duration_sec?: number;
  transcript?: { role: 'agent' | 'user'; text: string }[];
  answers?: { question: string; answer: string }[];
  summary?: string;
  recommendation?: 'proceed' | 'maybe' | 'not_suitable';
  failure_reason?: string;
  /** What the school is charged for this call: started minutes × its rate (answered calls only). */
  price_inr?: number;
  /** What the call cost the platform (Sarvam minutes plus the phone line), for the owner. */
  cost_inr?: number;
}

/** One "Do you agree…?" question after the policy video. */
export interface PolicyQuestion {
  id: string;
  text: string;
}

/** A candidate's answer to one policy question, with the question as they saw it. */
export interface PolicyAnswer {
  question_id: string;
  question: string;
  agreed: boolean;
  /** Why not, when they did not agree. */
  reason?: string;
}

/** One review round a shortlisted teacher goes through. The last round is the final yes or no. */
export interface ReviewRound {
  id: string;
  name: string;
  /** Ids of the school's roles (RoleDef.id) whose holders may review this round. */
  role_ids: string[];
  /** What the reviewer rates this teacher on, one to five stars each. Absent means the ready-made list for the round. See roundReview.ts. */
  rubric?: RubricItem[];
}

/** One thing a reviewer rates. */
export interface RubricItem {
  key: string;
  label: string;
}

/** HR gave this teacher to a reviewer for one round. */
export interface RoundAssignment {
  user_id: string;
  user_name: string;
  assigned_at: string;
  assigned_by_name: string;
}

/**
 * A reviewer's report card for one round: a rating on each item, an overall
 * approve or do not approve, and their opinion. It never moves the teacher on
 * or stops them; HR reads it and decides.
 */
export interface RoundReview {
  reviewer_id: string;
  reviewer_name: string;
  recommendation: 'approve' | 'not_approve';
  ratings: { key: string; label: string; score: number }[];
  /** The ratings as a percentage, 0 to 100. */
  average: number;
  opinion: string;
  submitted_at: string;
}

/** Questions suggested to the person interviewing, kept so they are made once. */
export interface RoundQuestions {
  subject: string[];
  other: string[];
  generated_at: string;
  source: 'ai' | 'standard';
}

/** What a reviewer decided at one round. */
export interface RoundResult {
  status: 'cleared' | 'rejected';
  notes: string;
  reviewer_id?: string;
  reviewer_name?: string;
  completed_at: string;
  gmeet_link?: string;
}

export interface WhatsAppHiringConfig {
  display_number: string;
  e164: string;
  display_name: string;
  /** Which WhatsApp Business Account actually sends: ours, or the school's own. */
  provider: 'platform_shared' | 'school_waba';
  waba_id?: string;
  phone_number_id?: string;
  /**
   * The System User access token, encrypted at rest with AES-256-GCM under
   * WHATSAPP_TOKEN_KEY (see src/lib/secrets.ts) — never the plaintext token.
   * A deployment with a real secret manager (GCP Secret Manager, etc.) should
   * swap this for a reference key; call sites only ever go through
   * getSchoolWhatsAppToken(), so that swap touches one function.
   */
  token_encrypted?: string;
  /**
   * `credentials_saved` — school pasted values, nothing verified yet.
   * `verified`          — Graph API confirmed the phone number ID resolves.
   * `live`               — a real delivery receipt has been observed on the webhook.
   * `restricted`         — Meta has restricted the number (quality or policy).
   */
  status: 'not_connected' | 'credentials_saved' | 'verified' | 'live' | 'restricted';
  quality_rating?: 'GREEN' | 'YELLOW' | 'RED' | 'UNKNOWN';
  messaging_tier?: number;
  verified_at?: string;
  last_error?: { code: number; title: string; at: string };
  saved_at?: string;
}

export type WhatsAppMessageStatus =
  | 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'skipped_no_consent'
  /** An inbound message from the teacher. */
  | 'received';

export interface WhatsAppMessageLog {
  id: string;
  school_id: string;
  candidate_id?: string;
  to_e164: string;
  template_name: string;
  template_vars: string[];
  wa_message_id?: string;
  status: WhatsAppMessageStatus;
  error_code?: number;
  error_title?: string;
  attempts: number;
  created_at: string;
  updated_at: string;
  /** Set when the recipient replies — free-form sends are allowed until this passes. */
  window_expires_at?: string;
  /**
   * 'in' for a message the teacher sent us; missing or 'out' for one we sent.
   * For an inbound message `to_e164` holds the teacher's number (the other
   * side of the chat), so a chat is always "every row with this to_e164".
   */
  direction?: 'out' | 'in';
  /** The words as the teacher sees them: typed text, or the filled-in template. */
  text?: string;
  /** Who on the hiring team sent it, for messages sent from the inbox. */
  sender?: { id: string; name: string };
  /** The name on the teacher's WhatsApp profile, from an inbound message. */
  contact_name?: string;
  /** A photo, document, voice note or video the teacher sent. Downloaded on demand through /api/whatsapp/media. */
  media?: { kind: 'image' | 'document' | 'audio' | 'video' | 'sticker'; media_id: string; mime?: string; filename?: string; caption?: string };
  /** When someone on the hiring team opened the chat after this inbound message arrived. */
  staff_read_at?: string;
}

/**
 * Written at upload time so /api/media can authorize a just-uploaded file
 * immediately — before it is attached to a stage result or the candidate
 * record, which is when the school_id/media_url match in
 * findCandidateByMediaUrl would otherwise start working.
 */
export interface UploadOwner {
  filename: string;
  candidate_id: string;
  school_id: string;
  created_at: string;
}

/** Tracks the 24-hour window WhatsApp opens after a candidate replies. */
export interface MessageWindow {
  school_id: string;
  candidate_id: string;
  channel: 'whatsapp';
  expires_at: string;
}

export interface MessagingConsent {
  candidate_id: string;
  channel: 'whatsapp' | 'email';
  granted: boolean;
  source: 'apply_form' | 'school_attested' | 'reply';
  wording_version: string;
  granted_at: string;
  revoked_at?: string;
}

/**
 * A right-to-erasure request from /api/account/delete-request. Deliberately
 * durable rather than instant: the requester is identified only by an email
 * address they typed into a public, unauthenticated form, so honouring it
 * immediately would let anyone delete another candidate's application data
 * just by knowing their email. `matched_candidates` lists every candidate
 * record found with that email, across every school — each entry is
 * fulfilled independently by staff at the owning school (or a super admin),
 * removing it from the list; the request moves to 'completed' once none remain.
 */
export interface DeletionRequest {
  id: string;
  email: string;
  reason?: string;
  status: 'pending' | 'completed' | 'no_match';
  matched_candidates: { candidate_id: string; school_id: string; fulfilled_at?: string }[];
  requested_at: string;
  resolved_at?: string;
}

export interface User {
  id: string;
  school_id: string | null; // null for Super Admin
  name: string;
  email: string;
  role: UserRole;
  department?: string;
  branch_id?: string;
  /** Which of the school's own role names this person holds. `role` is the permission level behind it. */
  role_id?: string;
  /** Set when a school admin added this person, before they have ever signed in. */
  invited_at?: string;
  invited_by?: string;
  /** Stamped on every successful sign-in, by password or Google. Absent means never signed in. */
  last_login_at?: string;
  /**
   * A school admin who is also the school's management (final decision), so a
   * small school can run with one person. Only an admin sets it, on an admin.
   * Uses the admin seat only. See actsAsManagement in permissions.ts.
   */
  also_management?: boolean;
}

/**
 * Proof of identity for someone who signs in with an email and password. It is
 * deliberately separate from `User`, which says which school someone belongs to
 * and in what role: an Account can exist before it belongs to any school (a new
 * sign-up on its way to the setup wizard), and a User can exist before it has an
 * Account (a colleague just invited). Both are matched by email.
 */
export interface Account {
  id: string;
  /** Always lower-case. */
  email: string;
  name: string;
  /** scrypt hash, see password.ts. Never sent to a browser. */
  password_hash: string;
  email_verified_at: string;
  created_at: string;
  password_changed_at?: string;
}

export interface ResumeCareerGap {
  period: string; // e.g. "Jun 2021 – Aug 2022"
  duration_months: number;
  description: string;
  flagged: boolean;
}

export interface ResumeTrajectory {
  trend: 'Upward' | 'Lateral' | 'Downward' | 'Volatile';
  summary: string;
  milestones: string[];
}

export interface ResumeAnalysisReport {
  overall_fitment_score: number; // 1-10
  career_stability_index: 'High' | 'Moderate' | 'Volatile';
  total_experience_years: number;
  average_tenure_years: number;
  job_hopping_risk: 'Low' | 'Moderate' | 'High';
  career_gaps: ResumeCareerGap[];
  career_trajectory: ResumeTrajectory;
  qualifications_match: {
    degrees_found: string[];
    alignment_with_subject: string;
    b_ed_status: string;
    ctet_tet_status: string;
  };
  pedagogical_highlights: string[];
  red_flags: string[];
  green_flags: string[];
  recommended_interview_probes: string[];
  analyzed_at: string;
  eligibility_verdict?: 'eligible' | 'not_eligible' | 'needs_review';
  eligibility_summary?: string;
  name_on_cv?: string;
  form_vs_cv_discrepancies?: string[];
}

export interface NotResponding {
  at: string;
  by_id: string;
  by_name: string;
}

export interface Candidate {
  id: string;
  school_id: string;
  invite_code?: string;
  /** An online applicant of a school that calls new applicants: the call waits for stage 1, then is queued once. */
  call_after_details?: 'waiting' | 'queued';
  name: string;
  email: string;
  phone: string;
  dob: string;
  age?: number;
  qualification: string; // Grade 10, Grade 12, Graduation, Masters, Other Certificate
  experience_band: string; // Fresher, 1-2 years, 2-4 years, 4-6 years, 6+ years
  prior_org: string;
  current_salary: string;
  expected_salary: string;
  /** Rupees a month, typed as digits (0 = not working now). Older records only have the text above. See salary.ts. */
  current_salary_monthly?: number;
  /** Rupees a month, typed as digits. Older records only have the text above. See salary.ts. */
  expected_salary_monthly?: number;
  current_location: string;
  relocation_branches: string[]; // Manneguda, Tukkuguda, Vikarabad
  languages: string[];
  notice_period: string; // Immediate, 7 days, 15 days, 1 month, 2 months, 3 months
  applied_segment: string; // Level and grades, such as "Primary (Grades 1, 2 and 5)". See grades.ts.
  /** The exact grades they would teach (ids from grades.ts, such as "1", "5", "lkg"). */
  applied_grades?: string[];
  applied_subject: string; // 16 subjects
  /** Boards they have taught, each its own entry ("CBSE", "IB DP", …). See teacherProfile.ts. */
  boards_taught?: string[];
  /** Degrees and teacher training, kept apart. `qualification` holds a one-line summary of these. */
  education?: CandidateEducation;
  target_branch_id: string;
  /** The vacancy this person applied through, when they came from the job board. */
  job_id?: string;
  video_intro_url?: string;
  reading_passage_text?: string;
  reading_passage_score?: number;
  resume_url?: string;
  resume_text?: string;
  resume_analysis?: ResumeAnalysisReport;
  /** The optional spoken AI interview. See aiInterview.ts. */
  ai_interview?: AiInterview;
  /** What this candidate goes through, copied from the vacancy they applied for. Missing means the five-stage test. */
  interview_mode?: InterviewMode;
  /**
   * Set when this person came in through a lead list (a bulk upload to be AI-screened).
   * While `status` is anything but "moved", they are a lead: kept out of the candidate
   * list, counts and dashboards, and shown only on their list. See leadLists.ts.
   */
  lead?: LeadState;
  /**
   * Set when HR or the admin moved this person to "Not responding" (no reply, no
   * pick-up, never started). They are kept out of the main list, its counts and
   * the dashboard, and nothing automatic is sent to them, until moved back.
   * Nothing is deleted. See notResponding.ts.
   */
  not_responding?: NotResponding | null;
  status: 'in_progress' | 'passed' | 'rejected' | 'hired';
  shortlist_status?: 'pending' | 'shortlisted' | 'rejected' | 'hold';
  /** Why HR put this candidate on hold (required when holding). */
  hold_reason?: { key?: string; text: string; at: string; by: { id: string; name: string } };
  /** Why HR rejected, picked from a list plus a note. rejected_by_school_reason keeps the combined text. */
  reject_reason_key?: string;
  /** Kept for the future: not hired now, may be contacted again from `available_from` (ISO date). */
  talent_pool?: { available_from: string; reason: string; at: string; by: { id: string; name: string }; reminded_at?: string };
  /** HR shortlisted this person without them finishing the test stages (for example after a direct interview). */
  shortlisted_direct?: { reason: string; at: string; by: { id: string; name: string }; stages_done: number };
  /** Where this person came from. Missing on older records. */
  source?: 'applied_online' | 'added_by_school' | 'lead_screening' | 'hiring_fair' | 'meta_ads' | 'google_ads' | 'job_portal' | 'referral' | 'other';
  /** A named tracking source (an apply link label such as "Naukri" or "Newspaper"). */
  source_label?: string;
  /** Background verification done by the school's HR. See backgroundCheck.ts. */
  background_check?: { items: { key: string; label: string; done: boolean; note?: string; by?: { id: string; name: string }; at?: string }[]; consent_at?: string; consent_mode?: string; completed_at?: string };
  /** The teacher has not chosen a subject; set while it needs resolving. Never the text "not stated". */
  needs_subject?: boolean;
  /** Other subjects they can teach, beside the main one in applied_subject (chosen on a general vacancy). */
  other_subjects?: string[];
  /** When the teacher was last asked to choose their subject, so nobody is asked twice in a day. */
  subject_asked_at?: string;
  total_ai_score?: number; // 0 - 100 aggregate score
  /** When the school marked this teacher selected / hired */
  selected_at?: string;
  /** When an offer letter was sent */
  offer_letter_sent_at?: string;
  /** The letter that was sent, as filled in, so it can be opened and printed again. */
  offer_letter?: SentOfferLetter;
  /** Each time the offer went to the teacher: how, to where, when and by whom. Older offers have none. */
  offer_sends?: OfferSendRecord[];
  /** School rejected the candidate */
  rejected_by_school_at?: string;
  /** When the candidate was told their application was declined (sent at most once). */
  outcome_notified_at?: string;
  /** When the WhatsApp test invite was last sent, so a bulk send never double-messages. */
  whatsapp_invite_sent_at?: string;
  rejected_by_school_reason?: string;
  /** Candidate declined the role / offer */
  rejected_by_candidate_at?: string;
  rejected_by_candidate_reason?: string;
  /** The reason picked from the list (see OFFER_DECLINE_REASONS in offerResponse.ts): 'salary', 'location', 'other_offer', … */
  rejected_by_candidate_reason_key?: string;
  /** Who recorded the decline: the teacher on their offer link, or staff on their behalf. */
  rejected_by_candidate_via?: 'link' | 'staff';
  /** The private link the teacher answers the offer on (/offer/<token>). Made when the offer is marked sent. */
  offer_token?: string;
  /** The teacher accepted the offer on their link (or staff recorded it). */
  offer_accepted_at?: string;
  offer_accepted_via?: 'link' | 'staff';
  /** The teacher actually came and joined the school. Different from selected. */
  joined_at?: string;
  joined_marked_by?: { id: string; name: string };
  /** Selected (and often accepted) but did not turn up. */
  not_joined_at?: string;
  not_joined_reason?: string;
  /** The onboarding checklist for this teacher, made when they are marked joined. See onboarding.ts. */
  onboarding?: CandidateOnboarding;
  rm_clearance?: {
    status: 'cleared' | 'rejected' | 'pending';
    rating?: number; // 1-5, only when an interviewer actually gave one
    notes: string;
    gmeet_link?: string;
    completed_at?: string;
    reviewer_name?: string;
  };
  ih_clearance?: {
    status: 'cleared' | 'rejected' | 'pending';
    rating?: number; // 1-5, only when an interviewer actually gave one
    notes: string;
    gmeet_link?: string;
    completed_at?: string;
    reviewer_name?: string;
  };
  coo_clearance?: {
    status: 'cleared' | 'rejected' | 'pending';
    decision?: 'offer_issued' | 'rejected' | 'hold';
    notes: string;
    gmeet_link?: string;
    completed_at?: string;
    reviewer_name?: string;
    offer_letter?: OfferLetterDetails;
  };
  current_stage_key: StageKey;
  /** Taken in stage 1. Later stages are compared with it to notice a different person taking the test. */
  face_reference?: FaceReference;
  /** Extra goes at a stage that the school allowed, by stage. */
  extra_attempts?: Partial<Record<StageKey, number>>;
  /** The questions drawn for this candidate from the platform bank, so the same test is served and marked every time. */
  test_set?: { subject: string; ids: string[]; drawn_at: string };
  /** Worked out when the list is served (how many of the five test stages are done); never stored. */
  stages_completed?: number;
  interview_decisions?: InterviewDecision[];
  /** Each review round's outcome, by round id. Older candidates also carry rm/ih/coo_clearance; see reviewRounds.ts. */
  round_results?: Record<string, RoundResult>;
  /** Who HR gave this teacher to, by round id. */
  round_assignments?: Record<string, RoundAssignment>;
  /** What the reviewer said at each round, by round id. */
  round_reviews?: Record<string, RoundReview>;
  /** Suggested interview questions, by round id. */
  round_questions?: Record<string, RoundQuestions>;
  offer_terms?: OfferTerms;
  /** The salary the decision-maker offered at the final round. See payGuide.ts. */
  final_offer?: FinalOffer;
  created_at: string;
  updated_at: string;
}

/** A review round id (ReviewRound.id). The standard three are 'subject_lead', 'principal' and 'management'. */
export type InterviewRound = string;

export interface InterviewDecision {
  round: InterviewRound;
  round_label: string;
  /** The signed-in staff member who actually recorded this — never a typed name. */
  reviewer_id: string;
  reviewer_name: string;
  decision: 'accepted' | 'rejected';
  reason: string;
  decided_at: string;
}

export type ScheduledInterviewStatus = 'scheduled' | 'completed' | 'cancelled';

/**
 * A real, HR-allotted interview slot: a specific candidate meets a specific
 * staff member at a specific time over a specific link. Distinct from
 * InterviewDecision, which records the outcome after the interview happens —
 * a ScheduledInterview is what gets a candidate and a reviewer to the same
 * (virtual) room in the first place.
 */
export interface GoogleCalendarConnection {
  /** The Google account the events are created in. */
  email: string;
  /** Google's refresh token, encrypted at rest (secrets.ts). */
  refresh_token_encrypted: string;
  connected_at: string;
  connected_by_name: string;
}

/** A time a reviewer says they are free for an interview. HR books a candidate into it. */
export interface AvailabilitySlot {
  id: string;
  school_id: string;
  user_id: string;
  user_name: string;
  start: string; // ISO
  end: string; // ISO
  status: 'open' | 'booked';
  interview_id?: string;
  created_at: string;
}

/** A notice shown inside the app (the bell), never sent on WhatsApp or by email. */
export interface AppNotification {
  id: string;
  school_id: string;
  user_id: string;
  kind: 'access_request' | 'access_decided' | 'interview_scheduled' | 'interview_cancelled' | 'review_allocated' | 'review_submitted' | 'pay_approval' | 'pay_decided'
    | 'note_mention' | 'handover_request' | 'handover_decided' | 'candidate_assigned' | 'follow_up_due' | 'test_missing' | 'offer_answered'
    | 'whatsapp_reply' | 'talent_pool_due' | 'interview_reminder';
  title: string;
  body: string;
  /** Where the notice takes them. */
  href?: string;
  created_at: string;
  read_at?: string;
}

// --- The candidate workspace: shared notes, who owns the candidate, and follow-ups. See workspace.ts. ---

export type NoteKind = 'call' | 'callback' | 'request' | 'availability' | 'objection' | 'info' | 'plan' | 'decision' | 'discussion' | 'correction';

/** A person as written into a record, so the record still reads right if they are renamed or leave. */
export interface WorkspacePerson { id: string; name: string; role: UserRole | string }

/**
 * One note on a candidate. Notes are never edited or deleted: there is no route that does either.
 * A mistake is put right with a new note that points back (`corrects`). Each note carries a hash
 * of the one before it for the same candidate, so a change made behind the app's back shows up.
 */
export interface CandidateNote {
  id: string;
  school_id: string;
  candidate_id: string;
  /** 1, 2, 3 … for this candidate, in the order written. */
  seq: number;
  kind: NoteKind;
  body: string;
  author: WorkspacePerson;
  created_at: string;
  /** The note this one answers, for a thread. */
  reply_to?: string;
  /** The note this one puts right. */
  corrects?: string;
  mentions?: { id: string; name: string }[];
  /** The follow-up that was set together with this note. */
  follow_up_id?: string;
  prev_hash: string;
  hash: string;
}

/** A thing to do about a candidate at a time. Unlike a note it is worked on, so it changes, and every change is kept. */
export interface FollowUp {
  id: string;
  school_id: string;
  candidate_id: string;
  note_id?: string;
  owner: { id: string; name: string };
  set_by: { id: string; name: string };
  due_at: string;
  text: string;
  status: 'open' | 'done' | 'cancelled';
  done_at?: string;
  /** The note written when this was marked done. */
  outcome_note_id?: string;
  /** When the owner was told it is due (once). */
  notified_at?: string;
  created_at: string;
  history: { at: string; by: string; action: 'created' | 'rescheduled' | 'done' | 'cancelled' | 'moved' | 'reopened'; detail?: string }[];
}

/** Who a candidate belongs to at the school: one HR (or the admin) is responsible at a time. */
export interface CandidateOwnership {
  candidate_id: string;
  school_id: string;
  owner?: { id: string; name: string; since: string };
  /** Waiting for a yes: the owner giving the candidate away ('give'), or someone asking to take over ('ask'). */
  handover?: {
    id: string;
    kind: 'give' | 'ask';
    from: { id: string; name: string };
    to: { id: string; name: string };
    requested_by: { id: string; name: string };
    /** The person who must answer: the one receiving ('give') or the current owner ('ask'). */
    responder_id: string;
    note: string;
    requested_at: string;
    expires_at: string;
  };
}

/** Things that happened to a candidate's ownership, kept as a permanent line in the timeline. */
export interface WorkspaceEvent {
  id: string;
  school_id: string;
  candidate_id: string;
  kind: 'taken' | 'assigned' | 'handover_requested' | 'handover_accepted' | 'handover_declined' | 'handover_cancelled' | 'handover_expired' | 'admin_reassigned' | 'released';
  by: WorkspacePerson;
  from?: { id: string; name: string };
  to?: { id: string; name: string };
  text?: string;
  created_at: string;
}

export interface ScheduledInterview {
  id: string;
  school_id: string;
  candidate_id: string;
  round: InterviewRound;
  assigned_user_id: string;
  assigned_user_name: string;
  scheduled_at: string; // ISO
  duration_minutes: number;
  meeting_link: string;
  status: ScheduledInterviewStatus;
  notes?: string;
  scheduled_by_id: string;
  scheduled_by_name: string;
  /** google_meet: made in the school's Google Calendar. pasted: HR's own link. jitsi: the free fallback room. Absent (older): pasted or jitsi. */
  meeting_provider?: 'google_meet' | 'pasted' | 'jitsi';
  /** The Google Calendar event, so a reschedule or cancel updates it. */
  calendar_event_id?: string;
  /** Who was told about it, for the HR screen. */
  /** When the 5-minute reminder went to the staff involved (sent once). */
  reminded_at?: string;
  notified?: { candidate_whatsapp: boolean; candidate_email: boolean; staff: string[]; problems?: string[] };
  created_at: string;
  updated_at: string;
}

export interface AssessmentPack {
  id: string;
  school_id: string;
  title: string;
  subject: string;
  segment: string;
  board: string;
  status: 'draft' | 'active' | 'archived';
  mcqs: {
    id: string;
    question_text: string;
    options: string[];
    correct_option: string;
    explanation?: string;
    /** subject = content depth; pedagogy = teaching practice */
    category?: 'subject' | 'pedagogy';
  }[];
  pedagogy_mcqs?: {
    id: string;
    question_text: string;
    options: string[];
    correct_option: string;
    explanation?: string;
    category?: 'pedagogy';
  }[];
  lesson_prompt: string;
  lesson_rubric: string;
  demo_prompt: string;
  demo_rubric: string;
  scenario_prompt: string;
  scenario_rubric: string;
  /**
   * True when candidates take this test's own questions (in their own shuffled order)
   * instead of a draw from Edcruiter's question bank. Set by a school that has edited the questions.
   */
  use_own_questions?: boolean;
  /** When someone at the school last changed this test by hand. */
  edited_at?: string;
  created_at: string;
}

export interface AIScoreDimension {
  dimension: string;
  score: number; // 1-10
  justification: string;
  pedagogical_benchmark?: string; // e.g. 'Danielson 3b: Questioning & Discussion'
}

export interface AIScoringContract {
  stage: string;
  scores: AIScoreDimension[];
  overall_flag: 'none' | 'needs_review' | 'strong_candidate';
  evidence_reference: string;
  // Advanced 5-Pillar Evaluation Enhancements
  pedagogical_framework?: string;
  blooms_taxonomy_level?: 'Remembering' | 'Understanding' | 'Applying' | 'Analyzing' | 'Evaluating' | 'Creating';
  evidence_quote?: string;
  identified_gaps?: string[];
  plagiarism_risk?: 'low' | 'moderate' | 'high';
  plagiarism_reason?: string;
  discrepancy_alert?: string;
  multimodal_video_analyzed?: boolean;
  /** gemini = live model; deterministic_fallback = offline/heuristic when Gemini unavailable */
  scoring_mode?: 'gemini' | 'deterministic_fallback';
  /** Video stages: whether the answer sounded spoken in the candidate's own words or read out. Never changes a score. */
  delivery_check?: DeliveryCheck;
}

/** The AI's view of how a recorded answer was delivered. A signal for the reviewer, not proof. */
export interface DeliveryCheck {
  verdict: 'spontaneous' | 'possibly_read' | 'likely_read' | 'unclear';
  /** 0-100: how sure the AI is of the verdict. */
  confidence: number;
  /** Plain reasons, for example "almost no fillers or restarts". */
  reasons: string[];
  /** Moments in the video worth watching, with a time such as "1:05". */
  moments: { time: string; note: string }[];
  /** Estimates from listening, not measurements. */
  fillers_per_minute?: number;
  start_delay_seconds?: number;
  pace?: 'natural' | 'very_even';
  wording?: 'own_words' | 'mixed' | 'textbook_or_ai';
  /** Whether the spoken wording matches how the candidate writes in their written answers. */
  matches_written_style?: 'yes' | 'no' | 'unknown';
  /** Things seen or heard in the room: a phone, another voice, light from a second screen. */
  room_notes?: string[];
}

export interface HumanOverride {
  original_ai_score: number;
  overridden_score: number;
  justification_note: string;
  reviewer_id: string;
  reviewer_name: string;
  timestamp: string;
}

export interface StageResult {
  id: string;
  school_id: string;
  candidate_id: string;
  stage_key: StageKey;
  stage_name: string;
  ai_scores?: AIScoringContract;
  /** 'pending' while the AI is still scoring a saved submission; absent on older results. */
  scoring_status?: 'pending' | 'done' | 'failed';
  human_override?: HumanOverride;
  reviewer_notes?: string;
  reviewer_decision?: 'pass' | 'reject' | 'hire' | 'hold';
  reviewer_id?: string;
  reviewer_name?: string;
  transcript?: string;
  written_submission?: string;
  media_url?: string;
  /** The task wording this candidate was shown (it differs when a stage was restarted). */
  task_prompt?: string;
  /** Which go at the stage this answer came from. */
  attempt_number?: number;
  /** How the written answers were produced (typing pattern, answer pace). For the reviewer; never changes a score. */
  behaviour?: AnswerBehaviour;
  /** Stage 5: the answers to the school's policy questions. */
  policy_answers?: PolicyAnswer[];
  /** Stage 5: the policy video the candidate was shown, and whether it played to the end. */
  policy_video?: { id: string; title: string; watched_to_end: boolean };
  completed_at: string;
}

export type ProctoringEventType = 
  | 'TAB_SWITCH'
  | 'FULLSCREEN_EXIT'
  | 'TIMEOUT'
  | 'WEBCAM_SNAPSHOT'
  | 'COPY_PASTE_ATTEMPT'
  | 'GAZE_OFF_SCREEN'
  | 'LOOKING_DOWN_AT_DEVICE'
  | 'PHONE_DETECTED'
  | 'READING_TELEPROMPTER_SUSPECTED'
  | 'VOICE_PROCTOR_WARNING'
  | 'MULTI_FACE_DETECTED'
  | 'FACE_NOT_DETECTED'
  | 'OBJECT_DETECTED'
  | 'FOCUS_LOST'
  | 'MULTIPLE_DISPLAYS'
  | 'CAMERA_LOST'
  | 'RECALIBRATED'
  | 'TYPING_ANOMALY'
  /** The face on camera did not match the photo taken at the start. */
  | 'IDENTITY_MISMATCH'
  /** A stage was left unfinished and started again, with new questions. */
  | 'STAGE_RESTARTED'
  /** The candidate spoke aloud while the question was on screen, before recording (for example reading it to a phone). */
  | 'SPEECH_DURING_PREP'
  /** A summary of one answer: how much of the speaking time the eyes were down, and how often a glance down led into speech. */
  | 'READING_PATTERN'
  /** The candidate opened the hidden question again while answering. Noted, not penalised. */
  | 'QUESTION_REVIEWED'
  /** The microphone was refused or unavailable, so the voice checks could not run. */
  | 'MIC_OFF'
  /** An AI look at a camera picture found something: a phone, another person, or light from a second screen. */
  | 'AI_SNAPSHOT_FLAG';

export interface ProctoringEvent {
  id: string;
  school_id: string;
  candidate_id: string;
  stage_key: StageKey;
  event_type: ProctoringEventType;
  details: string;
  /** A small picture kept as evidence for the reviewer (for example the face that did not match). */
  snapshot_url?: string;
  /** Measured numbers behind the event, for example eyes_away_speaking_pct on a READING_PATTERN. */
  metrics?: Record<string, number>;
  timestamp: string;
}

/** One go at one stage. A stage left half done is closed and the next go gets new questions. */
export interface StageAttempt {
  id: string;
  school_id: string;
  candidate_id: string;
  stage_key: StageKey;
  /** 1 for the first go. */
  number: number;
  status: 'open' | 'submitted' | 'abandoned';
  started_at: string;
  /** Last time the page said it was still open. */
  last_seen_at: string;
  ended_at?: string;
  /** Bank question ids shown in this go (the subject test only). */
  test_ids?: string[];
  /**
   * The questions of a school's own test, exactly as shown in this go, with the answer key.
   * Kept so a later edit to the test never changes how a go already given is marked. Never sent to a browser.
   */
  own_questions?: {
    id: string;
    question_text: string;
    options: string[];
    correct_option: string;
    explanation?: string;
    category: 'subject' | 'pedagogy';
  }[];
  /** The task wording shown in this go (lesson plan, demo or scenario). */
  prompt?: string;
}

/** The photo and face measurements taken when the candidate began. */
export interface FaceReference {
  photo_url: string;
  descriptors: number[][];
  captured_at: string;
  /** Set on the copy sent to a browser, which never receives the measurements themselves. */
  measured?: boolean;
}

export interface AuditLogEntry {
  id: string;
  school_id: string | null;
  actor_id: string;
  actor_name: string;
  actor_role: UserRole;
  action: string;
  resource: string;
  details: string;
  timestamp: string;
}

export interface EvaluationRecord {
  id: string;
  school_id: string;
  candidate_id: string;
  reviewer_id: string;
  reviewer_name: string;
  reviewer_role: UserRole;
  decision: 'approve' | 'reject' | 'hire' | 'hold';
  notes: string;
  feedback_video_url?: string;
  recommended_branch_id?: string;
  offered_salary?: string;
  joining_date?: string;
  timestamp: string;
}

/** A school's own offer letter: plain text with {tags} filled in for each teacher. See offerTemplates.ts. */
export interface OfferLetterTemplate {
  id: string;
  name: string;
  body: string;
  updated_at: string;
  updated_by?: string;
}

/** Agreed along with the salary. See offerTerms.ts. */
export interface OfferTerms {
  accommodation: 'yes' | 'no' | '';
  accommodation_note: string;
  pf: 'yes' | 'no' | '';
  pf_note: string;
  other: string;
  /** Whether the teacher sees these in the offer letter. */
  include_in_letter: boolean;
  updated_by: string;
  updated_at: string;
}

/** The offer letter as it went to the teacher. */
export interface SentOfferLetter {
  /** Unset for the standard Edcruiter letter. */
  template_id?: string;
  template_name: string;
  details: OfferLetterDetails;
  /** The filled-in text of a school template. The standard letter is drawn from `details`. */
  text?: string;
  sent_at: string;
  sent_by: string;
}

export interface OfferLetterDetails {
  candidate_id: string;
  candidate_name: string;
  candidate_email: string;
  candidate_phone: string;
  school_id: string;
  school_name: string;
  designation: string;
  subject: string;
  grade_segment: string;
  branch_name: string;
  branch_location: string;
  annual_ctc: string;
  monthly_salary: string;
  probation_period: string;
  notice_period: string;
  joining_date: string;
  reporting_authority: string;
  issue_date: string;
  /** Agreed conditions printed in the letter, when the school chose to. */
  terms?: string[];
}

export interface PublicVacancy {
  id: string;
  school_id: string;
  school_name: string;
  school_type?: string;
  title: string;
  subject: string;
  segment: string;
  /** The exact grades this vacancy is for. `segment` carries the same grades as text. */
  grades?: string[];
  board: string;
  location: string;
  branch: string;
  /**
   * The real Branch.id this posting is for, so an applicant can be tagged
   * to the correct campus at apply time. Optional because older postings
   * (and any created before this field existed) only ever captured the
   * branch as free display text.
   */
  target_branch_id?: string;
  experience_required: string;
  /** What the vacancy pays, as text, always a month ("₹40,000 – ₹55,000 / month"). Older ones may say LPA; see salaryLabel in vacancy.ts. */
  salary_range: string;
  /** Rupees a month, lowest and highest. */
  salary_min_monthly?: number;
  salary_max_monthly?: number;
  /** The date it was posted (ISO). Older vacancies said "Just now"; show it with postedLabel in vacancy.ts. */
  posted_date: string;
  /** How many people the school wants for this vacancy. Missing means one. */
  openings?: number;
  description: string;
  responsibilities?: string[];
  requirements?: string[];
  perks?: string[];
  is_verified?: boolean;
  is_urgent?: boolean;
  status: 'active' | 'closed';
  /** What applicants to this vacancy go through. Missing means the five-stage test. */
  interview_mode?: InterviewMode;
  created_at: string;
}

/** One topic of the AI interview: the question asked and what a strong answer shows. */
export interface InterviewTopic {
  key: string;
  name: string;
  question: string;
  looks_for: string;
  /** Follow-up questions the interviewer can use to dig deeper. */
  probes?: string[];
  /** Answers that should worry an interviewer. */
  watch_for?: string[];
}

export interface AiInterviewReport {
  summary: string;
  recommendation: 'strong' | 'good' | 'mixed' | 'weak';
  /** 0 to 100, from the topic scores. Meaningless when scored is false. */
  overall: number;
  /** False when there was too little to score; no numbers are then shown. */
  scored: boolean;
  topics: { key: string; name: string; score: number; evidence: string[]; note: string }[];
  strengths: string[];
  concerns: string[];
  flags: string[];
  followups: string[];
  /** How far the interviewer got past rehearsed answers: shallow, adequate or deep. */
  depth?: 'shallow' | 'adequate' | 'deep';
  /** What the interview showed about claims on the CV and form: confirmed, contradicted or left unchecked. */
  cv_checks?: string[];
}

export interface AiInterview {
  id: string;
  /** invited: the school sent it. in_progress: started. completed: report ready or being made. */
  status: 'invited' | 'in_progress' | 'completed' | 'abandoned';
  /** live: a real conversation. sample: a made-up conversation for showing the report, never a candidate's own words. */
  mode: 'live' | 'sample';
  /** True when a member of the school ran it (a demo), not the candidate. */
  by_staff?: boolean;
  language: string;
  invited_at?: string;
  started_at?: string;
  ended_at?: string;
  duration_sec?: number;
  plan: InterviewTopic[];
  transcript: { role: 'agent' | 'user'; text: string }[];
  /** sarvam: read back from Sarvam. browser: what the candidate's browser reported, not verified. server: written by our own voice pipeline as it happened. */
  transcript_source?: 'sarvam' | 'browser' | 'sample' | 'server';
  report?: AiInterviewReport;
  /** own: our pipeline (Sarvam speech-to-text, chat and voice, joined on our server). sarvam_agent: Sarvam's hosted voice agent. Absent: the hosted agent. */
  engine?: 'own' | 'sarvam_agent';
  /** What the own pipeline used and what it cost the platform, in rupees before GST. */
  usage?: {
    stt_sec: number;
    tts_chars: number;
    /** Characters played from saved audio, so not paid for again. */
    tts_cached_chars: number;
    llm_in: number;
    llm_out: number;
    llm_cached: number;
    turns: number;
    cost_inr: number;
  };
  /** Silences in a row with no answer, so the interviewer can close a dead session. */
  silent_turns?: number;
}

/** five_stage: the five-stage test. ai: details and CV, a spoken AI interview, then the school policies. both: the five stages, then the AI interview. */
export type InterviewMode = 'five_stage' | 'ai' | 'both';

/** Management asking the school admin for something it cannot do yet. */
export interface AccessRequest {
  id: string;
  school_id: string;
  capability: string;
  /** Why management wants it, in their words. */
  reason?: string;
  requested_by: { id: string; name: string };
  requested_at: string;
  status: 'pending' | 'approved' | 'declined';
  decided_by?: { id: string; name: string };
  decided_at?: string;
  note?: string;
}

export type PolicyChangeKind = 'structured' | 'document_create' | 'document_update' | 'document_delete';

/** A change to the school policies that HR has proposed and the school admin has yet to decide. */
export interface PolicyChangeRequest {
  id: string;
  school_id: string;
  kind: PolicyChangeKind;
  /** One plain line saying what it is, such as "Edit the policy: Dress code". */
  summary: string;
  /** The change itself, checked on the way in. */
  payload: Record<string, unknown>;
  /** For an edit or removal: what the policy said when it was proposed, so the admin sees before and after. */
  before?: { title: string; content: string; required: boolean };
  requested_by: { id: string; name: string };
  requested_at: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  decided_by?: { id: string; name: string };
  decided_at?: string;
  /** The admin's reason, shown to HR. */
  note?: string;
}

/** Suggests candidates for "Not responding". HR confirms; nothing moves on its own. */
export interface NotRespondingRule {
  enabled: boolean;
  /** Invited (or applied) this many days ago and never started the test. 0 means not used. */
  days_without_start: number;
  /** This many AI or logged calls in a row went unanswered. 0 means not used. */
  missed_calls: number;
}

/** Who usually does an onboarding step. */
export type OnboardingOwner = 'SCHOOL_ADMIN' | 'HR' | 'IT' | 'ACCOUNTS' | 'PRINCIPAL' | 'TEACHER' | 'OTHER';

/** One step of a school's onboarding checklist. */
export interface OnboardingStep {
  id: string;
  title: string;
  description?: string;
  owner: OnboardingOwner;
  /** Due this many days after the joining day (0 = on the day). */
  due_days: number;
  /** Something to record when it is done: none, a short text (e.g. the email ID given), or a file (e.g. ID card photo). */
  capture: 'none' | 'text' | 'file';
  capture_label?: string;
}

/** The school's onboarding process: what they wrote, and the checklist made from it. */
export interface OnboardingTemplate {
  /** The process in the school's own words, as typed for the AI. */
  prompt?: string;
  steps: OnboardingStep[];
  updated_at: string;
  updated_by?: { id: string; name: string };
}

/** One step for one teacher. Copied from the template when they join, so later template edits do not change it. */
export interface CandidateOnboardingStep extends OnboardingStep {
  due_at: string;
  done_at?: string;
  done_by?: { id: string; name: string };
  value?: string;
  file_url?: string;
  note?: string;
}

export interface CandidateOnboarding {
  started_at: string;
  steps: CandidateOnboardingStep[];
  /** Set when every step is done. */
  completed_at?: string;
}
