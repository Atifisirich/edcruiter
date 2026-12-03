/**
 * Phase 3: the teacher community. Server only.
 *   - posts, comments and "Helpful", in the main feed or a group;
 *   - groups by subject, school level, board and city;
 *   - skill endorsements and written recommendations (shown only once the
 *     teacher they are about accepts them);
 *   - reports, which the super admin reviews.
 *
 * Only signed-in teachers read the feed and groups. A blocked teacher can read
 * but not post, comment, endorse or recommend.
 */
import { randomBytes } from 'crypto';
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import type { PageStore } from './store';
import type { Comment, NetworkStore, Post, Recommendation, Report, ReportTarget } from './types';

const bad = (message: string) => new ApiError(400, message);
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const para = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${randomBytes(5).toString('hex')}`;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const LIMITS = { post: 2000, comment: 600, recommendation: 1200, reason: 300 };

// ---------------------------------------------------------------- groups

export interface Group {
  id: string;
  name: string;
  type: 'subject' | 'level' | 'board' | 'city' | 'topic';
}

const SUBJECTS = [
  'Mathematics', 'Science', 'Physics', 'Chemistry', 'Biology', 'English', 'Hindi', 'Social Studies', 'History', 'Geography',
  'Economics', 'Accountancy', 'Business Studies', 'Computer Science', 'Sanskrit', 'Marathi', 'French', 'Art', 'Music',
  'Physical Education', 'Psychology', 'Special Education',
];
const LEVELS = ['Pre-primary', 'Primary', 'Middle school', 'Secondary', 'Senior secondary'];
const BOARDS = ['CBSE', 'ICSE', 'IB', 'Cambridge (IGCSE)', 'State board'];
const CITIES = ['Mumbai', 'Pune', 'Delhi NCR', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Lucknow'];
const TOPICS = ['New teachers', 'School leaders', 'Classroom tech and AI', 'Job hunting'];

export const GROUPS: Group[] = [
  ...SUBJECTS.map((n) => ({ id: `subject-${slug(n)}`, name: `${n} teachers`, type: 'subject' as const })),
  ...LEVELS.map((n) => ({ id: `level-${slug(n)}`, name: `${n} teachers`, type: 'level' as const })),
  ...BOARDS.map((n) => ({ id: `board-${slug(n)}`, name: `${n} teachers`, type: 'board' as const })),
  ...CITIES.map((n) => ({ id: `city-${slug(n)}`, name: `Teachers in ${n}`, type: 'city' as const })),
  ...TOPICS.map((n) => ({ id: `topic-${slug(n)}`, name: n, type: 'topic' as const })),
];
const GROUP_BY_ID = new Map(GROUPS.map((g) => [g.id, g]));
export const groupById = (id: string) => GROUP_BY_ID.get(id) ?? null;

/** Groups that fit what the teacher wrote in their profile. */
export function suggestedGroups(profile: { subjects: string[]; boards: string[]; location: string } | null): string[] {
  if (!profile) return [];
  const hay = (s: string) => s.toLowerCase();
  const out = new Set<string>();
  for (const g of GROUPS) {
    const key = hay(g.name.replace(/ teachers$|^Teachers in /g, ''));
    if (g.type === 'subject' && profile.subjects.some((s) => hay(s).includes(key) || key.includes(hay(s)))) out.add(g.id);
    if (g.type === 'board' && profile.boards.some((b) => hay(b).includes(key.split(' ')[0]))) out.add(g.id);
    if (g.type === 'city' && hay(profile.location).includes(key.split(' ')[0])) out.add(g.id);
  }
  return [...out].slice(0, 6);
}

export async function myGroups(net: NetworkStore, teacherId: string): Promise<string[]> {
  return (await net.list('group_member', { teacher_id: teacherId })).map((m) => m.ref_id).filter((id) => GROUP_BY_ID.has(id));
}

export async function setMembership(net: NetworkStore, teacher: Teacher, groupId: unknown, on: boolean, now = new Date()) {
  if (typeof groupId !== 'string' || !GROUP_BY_ID.has(groupId)) throw new ApiError(404, 'Group not found.');
  const id = `gm_${groupId}_${teacher.id}`;
  if (on) await net.insert({ kind: 'group_member', id, teacher_id: teacher.id, ref_id: groupId, created_at: now.toISOString() });
  else await net.remove(id);
}

// ---------------------------------------------------------------- who wrote it

export interface Author {
  name: string;
  /** Only when the author's page is not hidden. */
  handle: string | null;
  photo: string;
  headline: string;
}

/** Looks people up once per request. */
export function authorCache(teachers: TeacherStore, pages: PageStore) {
  const seen = new Map<string, Promise<Author>>();
  return (teacherId: string): Promise<Author> => {
    if (!seen.has(teacherId)) {
      seen.set(teacherId, (async () => {
        const [t, page] = await Promise.all([teachers.getTeacherById(teacherId), pages.byTeacher(teacherId)]);
        const visible = page && page.visibility !== 'hidden';
        return {
          name: t?.name ?? 'Former member',
          handle: visible ? page.handle : null,
          photo: visible ? page.photo : '',
          headline: visible ? page.headline : '',
        };
      })());
    }
    return seen.get(teacherId)!;
  };
}

async function notBlocked(net: NetworkStore, teacherId: string) {
  if (await net.get('block', `block_${teacherId}`)) throw new ApiError(403, 'Your account cannot post right now. Write to Edcruiter if you think this is a mistake.');
}

// ---------------------------------------------------------------- posts

function cleanLink(v: unknown): string {
  const raw = line(v, 300);
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') throw new Error();
    return u.toString();
  } catch {
    throw bad('A link must start with https://');
  }
}

export async function createPost(net: NetworkStore, teacher: Teacher, raw: Record<string, unknown>, now = new Date()): Promise<Post> {
  await notBlocked(net, teacher.id);
  const text = para(raw.text, LIMITS.post);
  if (text.length < 2) throw bad('Write something first.');
  const group = typeof raw.group === 'string' && raw.group ? raw.group : '';
  if (group && !GROUP_BY_ID.has(group)) throw new ApiError(404, 'Group not found.');
  const post: Post = { kind: 'post', id: newId('post'), teacher_id: teacher.id, ref_id: group, text, link: cleanLink(raw.link), hidden: false, created_at: now.toISOString() };
  await net.insert(post);
  return post;
}

export async function addComment(net: NetworkStore, teacher: Teacher, postId: unknown, textRaw: unknown, now = new Date()): Promise<Comment> {
  await notBlocked(net, teacher.id);
  const post = typeof postId === 'string' ? await net.get('post', postId) : null;
  if (!post || post.hidden) throw new ApiError(404, 'Post not found.');
  const text = para(textRaw, LIMITS.comment);
  if (text.length < 1) throw bad('Write a comment first.');
  const comment: Comment = { kind: 'comment', id: newId('cmt'), teacher_id: teacher.id, ref_id: post.id, text, hidden: false, created_at: now.toISOString() };
  await net.insert(comment);
  return comment;
}

export async function setHelpful(net: NetworkStore, teacher: Teacher, postId: unknown, on: boolean, now = new Date()) {
  const post = typeof postId === 'string' ? await net.get('post', postId) : null;
  if (!post || post.hidden) throw new ApiError(404, 'Post not found.');
  const id = `react_${post.id}_${teacher.id}`;
  if (on) await net.insert({ kind: 'reaction', id, teacher_id: teacher.id, ref_id: post.id, created_at: now.toISOString() });
  else await net.remove(id);
}

/** The writer deletes their own post or comment. */
export async function deleteOwn(net: NetworkStore, teacher: Teacher, kind: unknown, id: unknown) {
  if ((kind !== 'post' && kind !== 'comment') || typeof id !== 'string') throw bad('Nothing to delete.');
  const item = await net.get(kind, id);
  if (!item || item.teacher_id !== teacher.id) throw new ApiError(404, 'Not found.');
  if (kind === 'post') {
    for (const c of await net.list('comment', { ref_id: id })) await net.remove(c.id);
    for (const r of await net.list('reaction', { ref_id: id })) await net.remove(r.id);
  }
  await net.remove(id);
}

export interface FeedPost {
  id: string;
  group: Group | null;
  author: Author;
  mine: boolean;
  text: string;
  link: string;
  created_at: string;
  helpful: number;
  i_found_helpful: boolean;
  comments: { id: string; author: Author; mine: boolean; text: string; created_at: string }[];
}

const PAGE_SIZE = 20;

/** Newest first. `group` '' is everything; a group id is that group only. `before` pages back. */
export async function feed(
  net: NetworkStore, teachers: TeacherStore, pages: PageStore, viewerId: string, opts: { group?: string; before?: string } = {},
): Promise<{ posts: FeedPost[]; more: boolean }> {
  const group = opts.group && GROUP_BY_ID.has(opts.group) ? opts.group : '';
  const all = await net.list('post', group ? { ref_id: group } : {}, 500);
  const blocked = new Set((await net.list('block')).map((b) => b.teacher_id));
  const visible = all.filter((p) => !p.hidden && !blocked.has(p.teacher_id) && (!opts.before || p.created_at < opts.before));
  const slice = visible.slice(0, PAGE_SIZE);
  const author = authorCache(teachers, pages);
  const posts: FeedPost[] = [];
  for (const p of slice) {
    const [comments, reactions] = await Promise.all([net.list('comment', { ref_id: p.id }, 200), net.list('reaction', { ref_id: p.id })]);
    posts.push({
      id: p.id,
      group: p.ref_id ? groupById(p.ref_id) : null,
      author: await author(p.teacher_id),
      mine: p.teacher_id === viewerId,
      text: p.text,
      link: p.link,
      created_at: p.created_at,
      helpful: reactions.length,
      i_found_helpful: reactions.some((r) => r.teacher_id === viewerId),
      comments: await Promise.all(
        comments.filter((c) => !c.hidden && !blocked.has(c.teacher_id)).reverse()
          .map(async (c) => ({ id: c.id, author: await author(c.teacher_id), mine: c.teacher_id === viewerId, text: c.text, created_at: c.created_at })),
      ),
    });
  }
  return { posts, more: visible.length > PAGE_SIZE };
}

// ---------------------------------------------------------------- endorsements and recommendations

async function targetPage(pages: PageStore, net: NetworkStore, handle: unknown, from: Teacher) {
  const page = typeof handle === 'string' ? await pages.byHandle(handle.toLowerCase()) : null;
  if (!page || page.visibility === 'hidden') throw new ApiError(404, 'Teacher not found.');
  if (page.teacher_id === from.id) throw bad('You cannot do this for your own page.');
  if (await net.get('block', `block_${page.teacher_id}`)) throw new ApiError(404, 'Teacher not found.');
  return page;
}

const skillKey = (s: string) => slug(s).slice(0, 40);

export async function endorse(net: NetworkStore, pages: PageStore, from: Teacher, handle: unknown, skillRaw: unknown, on: boolean, now = new Date()) {
  await notBlocked(net, from.id);
  const page = await targetPage(pages, net, handle, from);
  const skill = page.skills.find((s) => s.toLowerCase() === line(skillRaw, 60).toLowerCase());
  if (!skill) throw bad('That skill is not on their page.');
  const id = `end_${page.teacher_id}_${from.id}_${skillKey(skill)}`;
  if (on) await net.insert({ kind: 'endorsement', id, teacher_id: page.teacher_id, ref_id: from.id, skill, created_at: now.toISOString() });
  else await net.remove(id);
}

export async function recommend(net: NetworkStore, pages: PageStore, from: Teacher, raw: Record<string, unknown>, now = new Date()): Promise<Recommendation> {
  await notBlocked(net, from.id);
  const page = await targetPage(pages, net, raw.handle, from);
  const relationship = line(raw.relationship, 100);
  const text = para(raw.text, LIMITS.recommendation);
  if (!relationship) throw bad('Say how you know them, for example "Worked together at DPS Pune".');
  if (text.length < 30) throw bad('Write at least a few sentences.');
  const existing = (await net.list('recommendation', { teacher_id: page.teacher_id })).find((r) => r.ref_id === from.id && r.status !== 'declined');
  if (existing) throw bad('You have already written them a recommendation.');
  const rec: Recommendation = { kind: 'recommendation', id: newId('rec'), teacher_id: page.teacher_id, ref_id: from.id, relationship, text, status: 'pending', created_at: now.toISOString() };
  await net.insert(rec);
  return rec;
}

/** The teacher a recommendation is about shows, declines or later hides it. */
export async function decideRecommendation(net: NetworkStore, teacher: Teacher, id: unknown, decision: unknown) {
  const rec = typeof id === 'string' ? await net.get('recommendation', id) : null;
  if (!rec || rec.teacher_id !== teacher.id) throw new ApiError(404, 'Recommendation not found.');
  if (decision !== 'shown' && decision !== 'declined') throw bad('Choose show or decline.');
  // One hidden by Edcruiter stays hidden.
  if (rec.status === 'hidden') throw bad('This recommendation was removed by Edcruiter.');
  await net.update('recommendation', rec.id, { status: decision });
}

/** For the teacher's own account: recommendations waiting for them, and those shown. */
export async function myRecommendations(net: NetworkStore, teachers: TeacherStore, pages: PageStore, teacherId: string) {
  const author = authorCache(teachers, pages);
  const recs = (await net.list('recommendation', { teacher_id: teacherId })).filter((r) => r.status === 'pending' || r.status === 'shown');
  return Promise.all(recs.map(async (r) => ({ id: r.id, status: r.status, relationship: r.relationship, text: r.text, created_at: r.created_at, author: await author(r.ref_id) })));
}

/** Endorsements and shown recommendations for a page. `viewerId` is a signed-in teacher, to mark what they endorsed. */
export async function peopleSay(net: NetworkStore, teachers: TeacherStore, pages: PageStore, teacherId: string, viewerId: string | null) {
  const blocked = new Set((await net.list('block')).map((b) => b.teacher_id));
  const ends = (await net.list('endorsement', { teacher_id: teacherId })).filter((e) => !blocked.has(e.ref_id));
  const bySkill = new Map<string, { count: number; mine: boolean }>();
  for (const e of ends) {
    const cur = bySkill.get(e.skill) ?? { count: 0, mine: false };
    cur.count++;
    if (e.ref_id === viewerId) cur.mine = true;
    bySkill.set(e.skill, cur);
  }
  const author = authorCache(teachers, pages);
  const recs = (await net.list('recommendation', { teacher_id: teacherId })).filter((r) => r.status === 'shown' && !blocked.has(r.ref_id));
  return {
    endorsements: Object.fromEntries(bySkill),
    recommendations: await Promise.all(recs.map(async (r) => ({ id: r.id, relationship: r.relationship, text: r.text, created_at: r.created_at, author: await author(r.ref_id) }))),
    i_recommended: !!viewerId && (await net.list('recommendation', { teacher_id: teacherId })).some((r) => r.ref_id === viewerId && r.status !== 'declined'),
  };
}

// ---------------------------------------------------------------- reports

const TARGETS: ReportTarget[] = ['post', 'comment', 'recommendation', 'page'];

/** A teacher (or school staff, with teacherId '') reports something. */
export async function report(
  net: NetworkStore, pages: PageStore, reporter: { teacherId: string; schoolId: string }, raw: Record<string, unknown>, now = new Date(),
): Promise<Report> {
  const target = raw.target as ReportTarget;
  if (!TARGETS.includes(target) || typeof raw.id !== 'string') throw bad('Nothing to report.');
  const reason = line(raw.reason, LIMITS.reason);
  if (reason.length < 3) throw bad('Say briefly what is wrong.');
  let about = '';
  if (target === 'page') {
    const page = await pages.byHandle(raw.id.toLowerCase());
    if (!page) throw new ApiError(404, 'Not found.');
    about = page.teacher_id;
  } else {
    const item = await net.get(target, raw.id);
    if (!item) throw new ApiError(404, 'Not found.');
    about = target === 'recommendation' ? (item as Recommendation).ref_id : item.teacher_id;
  }
  const open = await net.list('report', { ref_id: raw.id });
  const mine = open.find((r) => r.status === 'open' && r.teacher_id === reporter.teacherId && r.school_id === reporter.schoolId);
  if (mine) return mine;
  const rec: Report = {
    kind: 'report', id: newId('rep'), teacher_id: reporter.teacherId, school_id: reporter.schoolId, ref_id: raw.id, target,
    about_teacher: about, reason, status: 'open', closed_note: '', created_at: now.toISOString(),
  };
  await net.insert(rec);
  return rec;
}
