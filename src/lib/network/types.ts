/**
 * Records of the teacher network (phases 2 and 3). Safe to import in the
 * browser: types only. Kept in the network_records table, one row each.
 */

interface Base {
  id: string;
  created_at: string;
}

// ---------------------------------------------------------------- phase 2: schools and jobs

/** A school's public page, written by its admin. id = school id. */
export interface SchoolPage extends Base {
  kind: 'school_page';
  school_id: string;
  tagline: string;
  about: string;
  website: string;
  /** Why teachers should join: short points. */
  why_join: string[];
  /** Up to four square JPEG data URLs. */
  photos: string[];
  salary_note: string;
  updated_at: string;
}

/** A teacher following a school. id = follow_<teacher>_<school>. */
export interface Follow extends Base {
  kind: 'follow';
  teacher_id: string;
  school_id: string;
}

/** What jobs a teacher wants to hear about. id = alert_<teacher>. */
export interface AlertPref extends Base {
  kind: 'alert_pref';
  teacher_id: string;
  /** Email new jobs at followed schools. */
  followed: boolean;
  /** Also email new jobs anywhere that match these subjects (and city, when set). */
  subjects: string[];
  city: string;
  /** Also send alerts on WhatsApp (needs the job_alert template approved by Meta). */
  whatsapp?: boolean;
  updated_at: string;
}

/** A job already sent to a teacher, so it is sent once. id = sent_<teacher>_<job>. */
export interface AlertSent extends Base {
  kind: 'alert_sent';
  teacher_id: string;
  ref_id: string;
}

/** A school inviting a teacher it found in search. id = tinv_<school>_<teacher>_<yyyy-mm>. */
export interface TalentInvite extends Base {
  kind: 'talent_invite';
  school_id: string;
  teacher_id: string;
  /** The vacancy, or '' for a general invitation. */
  ref_id: string;
  vacancy_title: string;
  message: string;
  month: string;
}

/** How many teachers a school may invite each month. id = quota_<school>. */
export interface SchoolQuota extends Base {
  kind: 'school_quota';
  school_id: string;
  invites_per_month: number;
  updated_at: string;
}

// ---------------------------------------------------------------- phase 3: community

export interface Post extends Base {
  kind: 'post';
  /** The teacher who wrote it, or '' for a school's post. */
  teacher_id: string;
  /** Set when a school posted it. */
  school_id?: string;
  /** The group it was posted in, or '' for the main feed. */
  ref_id: string;
  text: string;
  link: string;
  hidden: boolean;
}

export interface Comment extends Base {
  kind: 'comment';
  teacher_id: string;
  /** The post. */
  ref_id: string;
  text: string;
  hidden: boolean;
}

/** "Helpful" on a post. id = react_<post>_<teacher>. */
export interface Reaction extends Base {
  kind: 'reaction';
  teacher_id: string;
  ref_id: string;
}

/** id = gm_<group>_<teacher>. */
export interface GroupMember extends Base {
  kind: 'group_member';
  teacher_id: string;
  ref_id: string;
}

/** One teacher vouching for one skill of another. id = end_<to>_<from>_<skill key>. teacher_id = who is endorsed. */
export interface Endorsement extends Base {
  kind: 'endorsement';
  teacher_id: string;
  /** Who endorsed. */
  ref_id: string;
  skill: string;
}

/** A written recommendation. Shown only once the teacher it is about accepts it. teacher_id = who it is about. */
export interface Recommendation extends Base {
  kind: 'recommendation';
  teacher_id: string;
  /** Who wrote it. */
  ref_id: string;
  relationship: string;
  text: string;
  status: 'pending' | 'shown' | 'declined' | 'hidden';
}

export interface Lesson {
  id: string;
  title: string;
  video_url: string;
  notes: string;
}

export interface CourseQuestion {
  q: string;
  options: string[];
  answer: number;
}

/** A short training course. id = course_<slug>. */
export interface Course extends Base {
  kind: 'course';
  slug: string;
  title: string;
  summary: string;
  lessons: Lesson[];
  quiz: CourseQuestion[];
  pass_mark: number;
  published: boolean;
  updated_at: string;
}

/** id = enr_<course>_<teacher>. */
export interface Enrolment extends Base {
  kind: 'enrolment';
  teacher_id: string;
  ref_id: string;
  done_lessons: string[];
  best_score: number | null;
  passed_at: string | null;
  certificate_id: string;
}

export type ReportTarget = 'post' | 'comment' | 'recommendation' | 'page';

export interface Report extends Base {
  kind: 'report';
  /** Who reported: a teacher id, or '' for school staff. */
  teacher_id: string;
  school_id: string;
  /** The reported thing's id (a post, comment, recommendation, or a page handle). */
  ref_id: string;
  target: ReportTarget;
  /** Whose content it is. */
  about_teacher: string;
  reason: string;
  status: 'open' | 'closed';
  closed_note: string;
}

/** A teacher stopped from posting, commenting, endorsing and recommending. id = block_<teacher>. */
export interface Block extends Base {
  kind: 'block';
  teacher_id: string;
  reason: string;
}

// ---------------------------------------------------------------- connections, messages, notifications

/** Two teachers connected, or one asking. id = conn_<lower id>_<higher id>. teacher_id asked, ref_id was asked. */
export interface Connection extends Base {
  kind: 'connection';
  teacher_id: string;
  ref_id: string;
  status: 'pending' | 'accepted';
  accepted_at: string | null;
}

/** Who takes part in a conversation: a teacher, or a school's hiring team. */
export type Party = `t:${string}` | `s:${string}`;

/**
 * A conversation. id = tt_<lower>_<higher> between two teachers, st_<school>_<teacher> with a school.
 * teacher_id is a teacher in it; ref_id is the other teacher, or '' with a school (school_id set).
 */
export interface Thread extends Base {
  kind: 'thread';
  teacher_id: string;
  ref_id: string;
  school_id?: string;
  last_text: string;
  last_at: string;
  last_from: Party;
  /** Messages each party has not read yet. */
  unread: Record<string, number>;
}

/** One message. ref_id = the thread. */
export interface Message extends Base {
  kind: 'message';
  ref_id: string;
  from: Party;
  /** For a school's message: the staff member's name. */
  from_name: string;
  text: string;
}

export type NotificationType = 'connection_request' | 'connection_accepted' | 'endorsement' | 'recommendation' | 'comment' | 'school_invite' | 'certificate';

/** For one teacher. teacher_id = who it is for. */
export interface Notification extends Base {
  kind: 'notification';
  teacher_id: string;
  type: NotificationType;
  text: string;
  link: string;
  read: boolean;
}

/** A school paying attention to one job: shown as a promoted card in teachers' feeds and at the top of Jobs. id = boost_<job>. */
export interface JobBoost extends Base {
  kind: 'job_boost';
  school_id: string;
  /** The job. */
  ref_id: string;
  ends_at: string;
  /** Teachers who opened the job from the promoted card. */
  clicks: number;
  /** Times the promoted card was shown. */
  views: number;
  updated_at: string;
}

/** A job a teacher saved for later. id = saved_<teacher>_<job>. */
export interface SavedJob extends Base {
  kind: 'saved_job';
  teacher_id: string;
  ref_id: string;
}

export type NetworkRecord =
  | SchoolPage | Follow | AlertPref | AlertSent | TalentInvite | SchoolQuota
  | Post | Comment | Reaction | GroupMember | Endorsement | Recommendation
  | Course | Enrolment | Report | Block
  | Connection | Thread | Message | Notification
  | JobBoost | SavedJob;

export type NetKind = NetworkRecord['kind'];
export type NetOf<K extends NetKind> = Extract<NetworkRecord, { kind: K }>;
export type NetFilter = { teacher_id?: string; school_id?: string; ref_id?: string };

export interface NetworkStore {
  get<K extends NetKind>(kind: K, id: string): Promise<NetOf<K> | null>;
  /** Newest first. */
  list<K extends NetKind>(kind: K, filter?: NetFilter, limit?: number): Promise<NetOf<K>[]>;
  count(kind: NetKind, filter?: NetFilter): Promise<number>;
  /** False when the id is taken. */
  insert(record: NetworkRecord): Promise<boolean>;
  update<K extends NetKind>(kind: K, id: string, patch: Partial<NetOf<K>>): Promise<NetOf<K> | null>;
  remove(id: string): Promise<void>;
}
