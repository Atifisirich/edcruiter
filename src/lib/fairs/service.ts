/**
 * What fairs do. The API routes only check who is asking and pass it here.
 * Server only. The privacy rules are in types.ts.
 */
import { money } from '../callBilling';
import { cleanUtr, gstSplit } from '../callTopups';
import { platformBilling } from '../callTopupService';
import { db } from '../db';
import { captureRazorpayPayment, createRazorpayOrder, fetchRazorpayPayment, razorpayEnv } from '../razorpay';
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherProfile, TeacherStore } from '../teacherAccounts/types';
import {
  addDays, boothLimits, chooseAddons, cleanBooth, cleanFair, contactsVisible, couponCode, earlyBirdOn, FAIR_CONSENT_VERSION, indiaDay, isPublic,
  liveNow, overlaps, priceBooth, sellingBooths, slotTimes, slugOf, takingApplications, text,
} from './rules';
import { tally } from './report';
import type { Booking, Booth, Coupon, Decision, Fair, FairApplication, FairPackage, FairStore, Registration } from './types';

const bad = (message: string) => new ApiError(400, message);
const missing = (what: string) => new ApiError(404, `${what} not found.`);

// ---------------------------------------------------------------- payments, shared

/** Whether Checkout can be offered. Needs keys and a seller name for the records. */
export function onlineAvailable(): { test: boolean } | null {
  const env = razorpayEnv();
  return env && platformBilling().business_name ? { test: env.test } : null;
}

/** Where to send money by UPI, when that is set up. */
export function upiDetails() {
  const s = platformBilling();
  return s.business_name && (s.upi_id || s.qr_image) ? { business_name: s.business_name, upi_id: s.upi_id, qr_image: s.qr_image ?? null } : null;
}

function utrOf(input: unknown): string {
  const utr = cleanUtr(input);
  if (!utr) throw bad('Enter the UPI or bank reference number of your payment.');
  return utr;
}

// ---------------------------------------------------------------- the owner

export async function listFairs(store: FairStore): Promise<Fair[]> {
  return (await store.list('fair')).sort((a, b) => b.starts_on.localeCompare(a.starts_on));
}

export async function fairById(store: FairStore, id: unknown): Promise<Fair> {
  const fair = typeof id === 'string' ? await store.get('fair', id) : null;
  if (!fair) throw missing('Fair');
  return fair;
}

export async function createFair(store: FairStore, raw: Record<string, unknown>, now: Date = new Date()): Promise<Fair> {
  const cleaned = cleanFair(raw);
  if (!cleaned.ok) throw bad(cleaned.error);
  const slug = slugOf(cleaned.value.name);
  const id = `fair_${slug}`;
  const fair: Fair = { kind: 'fair', id, fair_id: id, slug, created_at: now.toISOString(), ...cleaned.value };
  if (!(await store.insert(fair))) throw new ApiError(409, 'There is already a fair with this name.');
  return fair;
}

export async function updateFair(store: FairStore, id: unknown, raw: Record<string, unknown>): Promise<Fair> {
  const current = await fairById(store, id);
  const cleaned = cleanFair({ ...current, ...raw });
  if (!cleaned.ok) throw bad(cleaned.error);
  // The web address stays what it was, so shared links and ads keep working.
  return (await store.update('fair', current.id, cleaned.value))!;
}

export type BoothAction = 'confirm' | 'reject' | 'hide' | 'show' | 'addon';

export async function decideBooth(
  store: FairStore, fair: Fair, boothId: unknown, action: unknown, note: unknown, now: Date = new Date(), addonId?: unknown,
): Promise<Booth> {
  const booth = typeof boothId === 'string' ? await store.get('booth', boothId) : null;
  if (!booth || booth.fair_id !== fair.id) throw missing('Booth');
  let patch: Partial<Booth>;
  if (action === 'addon') {
    // An add-on the owner gives, for example one a school paid for separately.
    const addon = fair.addons.find((a) => a.id === addonId);
    if (!addon) throw bad('Choose an add-on.');
    const has = booth.addons.find((a) => a.id === addon.id);
    patch = { addons: has ? booth.addons.map((a) => (a.id === addon.id ? { ...a, qty: a.qty + 1 } : a)) : [...booth.addons, { ...addon, qty: 1 }] };
  } else if (action === 'confirm') patch = { payment: 'paid', paid_at: now.toISOString(), payment_note: '' };
  else if (action === 'reject') {
    if (booth.payment !== 'claimed') throw bad('There is no payment waiting for this school.');
    patch = { payment: 'unpaid', payment_ref: '', payment_note: text(note, 200) || 'We could not find this payment.' };
  } else if (action === 'hide' || action === 'show') patch = { hidden: action === 'hide' };
  else throw bad('Unknown action.');
  return (await store.update('booth', booth.id, patch))!;
}

export async function decidePass(store: FairStore, fair: Fair, registrationId: unknown, approve: boolean): Promise<Registration> {
  const reg = typeof registrationId === 'string' ? await store.get('registration', registrationId) : null;
  if (!reg || reg.fair_id !== fair.id || reg.pass !== 'claimed') throw missing('Payment');
  return (await store.update('registration', reg.id, approve ? { pass: 'paid' } : { pass: 'unpaid', pass_ref: '', pass_amount_inr: 0 }))!;
}

function newBooth(fair: Fair, schoolId: string, pack: FairPackage, now: Date): Booth {
  const school = db.getSchoolById(schoolId);
  return {
    kind: 'booth', id: `booth_${fair.slug}_${schoolId}`, fair_id: fair.id, school_id: schoolId, package: pack,
    addons: [], list_price_inr: 0, discount_inr: 0, coupon_code: '', talks: [], desk_open: false,
    price_inr: 0, gst_inr: 0, total_inr: 0, payment: 'unpaid', payment_ref: '', payment_note: '', paid_at: null, hidden: false,
    headline: '', about: '', benefits: '', location: school?.branches?.[0]?.location ?? '', video_url: '',
    room_links: [], vacancies: [], windows: [], created_at: now.toISOString(),
  };
}

const packageOf = (fair: Fair, id: unknown): FairPackage => {
  const pack = fair.packages.find((p) => p.id === id);
  if (!pack) throw bad('Choose a booth package.');
  return pack;
};

/** The owner gives a school a booth at no charge. */
export async function giveBooth(store: FairStore, fair: Fair, schoolId: unknown, packageId: unknown, now: Date = new Date()): Promise<Booth> {
  const school = typeof schoolId === 'string' ? db.getSchoolById(schoolId) : undefined;
  if (!school) throw missing('School');
  const pack = packageOf(fair, packageId);
  const free = {
    package: pack, list_price_inr: pack.price_inr, discount_inr: pack.price_inr, coupon_code: '', price_inr: 0, gst_inr: 0, total_inr: 0,
    payment: 'paid' as const, paid_at: now.toISOString(), payment_note: 'Free booth',
  };
  const booth = { ...newBooth(fair, school.id, pack, now), ...free };
  if (await store.insert(booth)) return booth;
  const existing = (await store.get('booth', booth.id))!;
  if (existing.payment === 'paid') throw new ApiError(409, 'This school already has a booth.');
  return (await store.update('booth', booth.id, free))!;
}

export async function ownerView(store: FairStore, teachers: TeacherStore | null, fair: Fair) {
  const [booths, registrations, applications, bookings, orders] = await Promise.all([
    store.list('booth', { fair_id: fair.id }),
    store.list('registration', { fair_id: fair.id }),
    store.list('application', { fair_id: fair.id }),
    store.list('booking', { fair_id: fair.id }),
    store.list('order', { fair_id: fair.id }),
  ]);
  const count = <T>(items: T[], key: (item: T) => string) =>
    items.reduce<Record<string, number>>((all, item) => ({ ...all, [key(item)]: (all[key(item)] ?? 0) + 1 }), {});
  const paidBooths = booths.filter((b) => b.payment === 'paid');
  const boothMoney = money(paidBooths.reduce((sum, b) => sum + b.price_inr, 0));
  // The pass price includes GST.
  const passMoney = money(registrations.filter((r) => r.pass === 'paid').reduce((sum, r) => sum + r.pass_amount_inr, 0) / 1.18);
  const sponsorMoney = money(fair.sponsors.reduce((sum, x) => sum + x.amount_inr, 0));
  const profit = money(boothMoney + passMoney + sponsorMoney - fair.ad_spend_inr - fair.other_costs_inr);
  // The booth guarantee counts different teachers, not applications.
  const teachersPerBooth: Record<string, Set<string>> = {};
  for (const a of applications) (teachersPerBooth[a.booth_id] ??= new Set()).add(a.teacher_id);
  const coupons = await store.list('coupon');
  const applicationsPerBooth = count(applications, (a) => a.booth_id);
  const bookingsPerBooth = count(bookings, (b) => b.booth_id);

  const passHolders = [];
  for (const r of registrations.filter((r) => r.pass !== 'unpaid')) {
    const t = await teachers?.getTeacherById(r.teacher_id);
    passHolders.push({ id: r.id, name: t?.name ?? 'Deleted account', email: t?.email ?? '', phone: t?.phone ?? '', pass: r.pass, ref: r.pass_ref, amount_inr: r.pass_amount_inr });
  }

  return {
    fair,
    booths: booths
      .map((b) => ({
        id: b.id, school_id: b.school_id, school_name: db.getSchoolById(b.school_id)?.name ?? 'Unknown school', package_name: b.package.name,
        price_inr: b.price_inr, total_inr: b.total_inr, payment: b.payment, payment_ref: b.payment_ref, payment_note: b.payment_note,
        hidden: b.hidden, vacancies: b.vacancies.length, applications: applicationsPerBooth[b.id] ?? 0, bookings: bookingsPerBooth[b.id] ?? 0,
        addons: b.addons.map((a) => `${a.qty} × ${a.name}`), coupon_code: b.coupon_code, discount_inr: b.discount_inr,
        teachers: teachersPerBooth[b.id]?.size ?? 0,
        below_guarantee: fair.guarantee_min > 0 && b.payment === 'paid' && (teachersPerBooth[b.id]?.size ?? 0) < fair.guarantee_min,
        guarantee_coupon: coupons.find((c) => c.school_id === b.school_id && c.note === guaranteeNote(fair))?.id ?? null,
      }))
      .sort((a, b) => a.school_name.localeCompare(b.school_name)),
    pass_holders: passHolders,
    refunds: orders.flatMap((o) => o.extra_payment_ids.map((payment_id) => ({ payment_id, amount_inr: o.amount_paise / 100 }))),
    report: {
      paid_booths: paidBooths.length,
      waiting_payments: booths.filter((b) => b.payment === 'claimed').length,
      registrations: registrations.length,
      applications: applications.length,
      interviews: bookings.length,
      booth_money_inr: boothMoney,
      pass_money_inr: passMoney,
      sponsor_money_inr: sponsorMoney,
      fair_over: indiaDay(new Date()) > fair.ends_on,
      profit_inr: profit,
      cost_per_registration_inr: registrations.length ? money(fair.ad_spend_inr / registrations.length) : null,
      sources: count(registrations, (r) => r.source || 'direct'),
    },
  };
}

// ---------------------------------------------------------------- coupons

export async function listCoupons(store: FairStore) {
  const [coupons, booths] = await Promise.all([store.list('coupon'), store.list('booth')]);
  return coupons
    .map((c) => ({ ...c, used: booths.filter((b) => b.coupon_code === c.id).length, school_name: c.school_id ? db.getSchoolById(c.school_id)?.name ?? '' : '' }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function saveCoupon(store: FairStore, raw: Record<string, unknown>, now: Date = new Date()): Promise<Coupon> {
  const id = couponCode(raw.code);
  if (id.length < 3) throw bad('A code needs at least 3 letters or numbers.');
  const percent = Math.round(Number(raw.percent_off) || 0);
  const amount = Math.round(Number(raw.amount_off_inr) || 0);
  if (percent < 0 || percent > 100 || amount < 0) throw bad('Check the discount.');
  if (!percent && !amount) throw bad('Give a percent or an amount off.');
  const until = text(raw.until, 10);
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw bad('Check the last day.');
  const fairId = text(raw.fair_id, 80) || 'all';
  if (fairId !== 'all' && !(await store.get('fair', fairId))) throw missing('Fair');
  const schoolId = text(raw.school_id, 80);
  if (schoolId && !db.getSchoolById(schoolId)) throw missing('School');
  const coupon: Coupon = {
    kind: 'coupon', id, fair_id: fairId, ...(schoolId ? { school_id: schoolId } : {}), percent_off: percent, amount_off_inr: amount,
    max_uses: Math.max(1, Math.min(10_000, Math.round(Number(raw.max_uses) || 1))), until, note: text(raw.note, 120), created_at: now.toISOString(),
  };
  if (await store.insert(coupon)) return coupon;
  const { kind: _k, id: _i, created_at: _c, ...patch } = coupon;
  void _k; void _i; void _c;
  return (await store.update('coupon', id, { school_id: undefined, ...patch }))!;
}

export async function deleteCoupon(store: FairStore, code: unknown): Promise<void> {
  const id = couponCode(code);
  if ((await store.list('booth')).some((b) => b.coupon_code === id && b.payment !== 'unpaid')) throw bad('A school has paid with this code. Set its uses to what is used instead.');
  await store.remove(id);
}

const guaranteeNote = (fair: Fair) => `Booth guarantee: ${fair.name}`;

/** Half off the school's next booth, when this fair brought it fewer teachers than promised. */
export async function giveGuaranteeCoupon(store: FairStore, fair: Fair, boothId: unknown, now: Date = new Date()): Promise<Coupon> {
  const booth = typeof boothId === 'string' ? await store.get('booth', boothId) : null;
  if (!booth || booth.fair_id !== fair.id) throw missing('Booth');
  const existing = (await store.list('coupon')).find((c) => c.school_id === booth.school_id && c.note === guaranteeNote(fair));
  if (existing) return existing;
  const school = db.getSchoolById(booth.school_id);
  const code = `HALF-${(school?.code || booth.school_id).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  return saveCoupon(store, { code, percent_off: 50, max_uses: 1, school_id: booth.school_id, fair_id: 'all', until: addDays(indiaDay(now), 365), note: guaranteeNote(fair) }, now);
}

async function couponFor(store: FairStore, fair: Fair, schoolId: string, raw: unknown, boothId: string, now: Date): Promise<Coupon | null> {
  const code = couponCode(raw);
  if (!code) return null;
  const coupon = await store.get('coupon', code);
  if (!coupon || (coupon.fair_id !== 'all' && coupon.fair_id !== fair.id) || (coupon.school_id && coupon.school_id !== schoolId)) throw bad('That code is not valid.');
  if (coupon.until && indiaDay(now) > coupon.until) throw bad('That code has expired.');
  const used = (await store.list('booth')).filter((b) => b.coupon_code === code && b.id !== boothId).length;
  if (used >= coupon.max_uses) throw bad('That code has been used up.');
  return coupon;
}

// ---------------------------------------------------------------- a school

async function boothOfSchool(store: FairStore, fair: Fair, schoolId: string): Promise<Booth | null> {
  return store.get('booth', `booth_${fair.slug}_${schoolId}`);
}

/** Chooses (or changes, while unpaid) the school's booth package, add-ons and discount code. */
export async function chooseTicket(
  store: FairStore, fair: Fair, schoolId: string, packageId: unknown, now: Date = new Date(), addonsRaw: unknown = {}, codeRaw: unknown = '',
): Promise<Booth> {
  if (!sellingBooths(fair, now)) throw bad('Booths for this fair are not on sale.');
  const pack = packageOf(fair, packageId);
  const addons = chooseAddons(fair, addonsRaw);
  if (!addons.ok) throw bad(addons.error);
  const existing = await boothOfSchool(store, fair, schoolId);
  if (existing && existing.payment !== 'unpaid') throw bad('You have already paid or sent a payment for this fair. Contact Edcruiter to change it.');
  const coupon = await couponFor(store, fair, schoolId, codeRaw, `booth_${fair.slug}_${schoolId}`, now);
  const priced = priceBooth(fair, pack, addons.value, coupon, now);
  const price = gstSplit(priced.price_inr, platformBilling().gst);
  const patch: Partial<Booth> = {
    package: pack, addons: addons.value, list_price_inr: priced.list_inr, discount_inr: priced.early_bird_inr + priced.coupon_inr,
    coupon_code: coupon?.id ?? '', price_inr: price.subtotal_inr, gst_inr: price.gst_inr, total_inr: price.total_inr,
    ...(price.total_inr === 0 ? { payment: 'paid' as const, paid_at: now.toISOString() } : {}),
  };
  if (existing) return (await store.update('booth', existing.id, patch))!;
  const booth = { ...newBooth(fair, schoolId, pack, now), ...patch };
  if (!(await store.insert(booth))) throw new ApiError(409, 'Your booth was just changed. Refresh and try again.');
  return booth;
}

export async function claimBoothPayment(store: FairStore, fair: Fair, schoolId: string, utrInput: unknown): Promise<Booth> {
  const booth = await boothOfSchool(store, fair, schoolId);
  if (!booth) throw bad('Choose a booth package first.');
  if (booth.payment !== 'unpaid') throw bad('A payment for this booth is already recorded.');
  if (!upiDetails()) throw bad('Payments are not set up yet. Contact Edcruiter.');
  return (await store.update('booth', booth.id, { payment: 'claimed', payment_ref: utrOf(utrInput), payment_note: '' }))!;
}

export async function saveBooth(store: FairStore, fair: Fair, schoolId: string, raw: Record<string, unknown>): Promise<Booth> {
  const booth = await boothOfSchool(store, fair, schoolId);
  if (!booth) throw bad('Choose a booth package first.');
  const cleaned = cleanBooth(raw, fair, boothLimits(booth.package, booth.addons));
  if (!cleaned.ok) throw bad(cleaned.error);
  const bookings = (await store.list('booking', { fair_id: fair.id, school_id: schoolId })).filter((b) => b.booth_id === booth.id);
  if (bookings.length) {
    const times = new Set(slotTimes(cleaned.value.windows).map((s) => s.starts_at));
    if (bookings.some((b) => !times.has(b.starts_at) || b.room >= cleaned.value.room_links.length)) {
      throw bad('Teachers have already booked interviews. Keep those times and rooms.');
    }
  }
  return (await store.update('booth', booth.id, cleaned.value))!;
}

export async function schoolView(store: FairStore, teachers: TeacherStore | null, fair: Fair, schoolId: string, now: Date = new Date()) {
  const booth = await boothOfSchool(store, fair, schoolId);
  const applicants = [];
  let rawApplications: FairApplication[] = [];
  let checkedInIds = new Set<string>();
  if (booth && booth.payment === 'paid' && teachers) {
    const mine = { fair_id: fair.id, school_id: schoolId };
    const [applications, bookings] = await Promise.all([store.list('application', mine), store.list('booking', mine)]);
    rawApplications = applications;
    const showContacts = contactsVisible(fair, now);
    const badges = await testBadges(store, fair);
    const checkedIn = new Set((await store.list('registration', { fair_id: fair.id })).filter((r) => r.checked_in_at).map((r) => r.teacher_id));
    checkedInIds = checkedIn;
    const people = new Map<string, { teacher: Teacher | null; profile: TeacherProfile | null }>();
    for (const a of applications.sort((x, y) => x.created_at.localeCompare(y.created_at))) {
      if (!people.has(a.teacher_id)) {
        people.set(a.teacher_id, { teacher: await teachers.getTeacherById(a.teacher_id), profile: await teachers.getProfile(a.teacher_id) });
      }
      const { teacher, profile } = people.get(a.teacher_id)!;
      if (!teacher) continue;
      applicants.push({
        id: a.id, vacancy_title: a.vacancy_title, decision: a.decision, note: a.note, applied_at: a.created_at,
        checked_in: checkedIn.has(a.teacher_id), interviewed_at: a.interviewed_at ?? null, candidate_id: a.candidate_id ?? null,
        name: teacher.name,
        email: showContacts ? teacher.email : null,
        phone: showContacts ? teacher.phone : null,
        profile: profile && {
          location: profile.location, subjects: profile.subjects, grades: profile.grades, boards: profile.boards, languages: profile.languages,
          qualification: profile.qualification, experience_band: profile.experience_band, current_employer: profile.current_employer,
          expected_salary_monthly: profile.expected_salary_monthly, notice_period: profile.notice_period, about: profile.about,
        },
        interviews: bookings.filter((b) => b.teacher_id === a.teacher_id).map((b) => ({ starts_at: b.starts_at, room_link: booth.room_links[b.room] ?? '' })),
        badge: badges.get(a.teacher_id) ?? null,
      });
    }
  }
  const stats = tally(rawApplications.map((a) => ({
    teacher_id: a.teacher_id, decision: a.decision, checked_in: checkedInIds.has(a.teacher_id), interviewed: !!a.interviewed_at, moved: !!a.candidate_id,
  })));
  return {
    fair, booth, applicants, stats, selling: sellingBooths(fair, now), contacts_visible: contactsVisible(fair, now),
    limits: booth ? boothLimits(booth.package, booth.addons) : null, early_bird: earlyBirdOn(fair, now), live: liveNow(fair, now),
    invites_used: booth ? (await store.list('invite', { fair_id: fair.id, school_id: schoolId })).length : 0,
  };
}

const DECISIONS: Decision[] = ['new', 'shortlisted', 'maybe', 'not_selected'];

export async function decideApplicant(
  store: FairStore, schoolId: string, applicationId: unknown, decision: unknown, note: unknown, interviewed?: unknown, now: Date = new Date(),
): Promise<FairApplication> {
  const application = typeof applicationId === 'string' ? await store.get('application', applicationId) : null;
  if (!application || application.school_id !== schoolId) throw missing('Applicant');
  const patch: Partial<FairApplication> = {};
  if (decision !== undefined) {
    if (!DECISIONS.includes(decision as Decision)) throw bad('Unknown choice.');
    patch.decision = decision as Decision;
  }
  if (note !== undefined) patch.note = text(note, 1000);
  if (interviewed === true && !application.interviewed_at) patch.interviewed_at = now.toISOString();
  if (interviewed === false) patch.interviewed_at = null;
  return (await store.update('application', application.id, patch))!;
}

// ---------------------------------------------------------------- teachers and the public

export async function publicFair(store: FairStore, slug: unknown): Promise<Fair> {
  const fair = typeof slug === 'string' ? await store.get('fair', `fair_${slug}`) : null;
  if (!fair || !isPublic(fair)) throw missing('Fair');
  return fair;
}

const boothIsPublic = (booth: Booth): boolean => {
  const school = db.getSchoolById(booth.school_id);
  return booth.payment === 'paid' && !booth.hidden && !!school && school.status !== 'suspended';
};

async function openBooth(store: FairStore, fair: Fair, boothId: unknown, now: Date): Promise<Booth> {
  if (!takingApplications(fair, now)) throw bad('This fair is not taking applications.');
  const booth = typeof boothId === 'string' ? await store.get('booth', boothId) : null;
  if (!booth || booth.fair_id !== fair.id || !boothIsPublic(booth)) throw missing('School');
  return booth;
}

const publicSummary = (f: Fair) => ({
  slug: f.slug, name: f.name, city: f.city, about: f.about, starts_on: f.starts_on, ends_on: f.ends_on,
  day_start: f.day_start, day_end: f.day_end, status: f.status,
});

export async function publicList(store: FairStore) {
  return (await listFairs(store)).filter((f) => f.status === 'open' || f.status === 'live').map(publicSummary);
}

/** The fair page: booths for everyone, plus the signed-in teacher's own state. */
export async function publicView(store: FairStore, fair: Fair, teacherId: string | null, now: Date = new Date()) {
  const [allBooths, bookings] = await Promise.all([store.list('booth', { fair_id: fair.id }), store.list('booking', { fair_id: fair.id })]);
  const booths = allBooths.filter(boothIsPublic);
  const open = takingApplications(fair, now);
  const taken = new Map<string, number>();
  for (const b of bookings) taken.set(`${b.booth_id} ${b.starts_at}`, (taken.get(`${b.booth_id} ${b.starts_at}`) ?? 0) + 1);

  let me = null;
  let registration: Registration | null = null;
  if (teacherId) {
    registration = await store.get('registration', `reg_${fair.slug}_${teacherId}`);
    const [applications, invites] = registration
      ? await Promise.all([store.list('application', { fair_id: fair.id, teacher_id: teacherId }), store.list('invite', { fair_id: fair.id, teacher_id: teacherId })])
      : [[], []];
    me = {
      registered: !!registration,
      blocked: !!registration?.blocked,
      open_to_invites: !!registration?.open_to_invites,
      whatsapp_ok: !!registration?.whatsapp_ok,
      pass: registration?.pass ?? 'unpaid',
      applications: applications.map((a) => ({ booth_id: a.booth_id, vacancy_id: a.vacancy_id })),
      invites: invites
        .filter((i) => booths.some((b) => b.id === i.booth_id))
        .map((i) => ({ booth_id: i.booth_id, vacancy_id: i.vacancy_id, vacancy_title: i.vacancy_title, message: i.message, school_name: db.getSchoolById(i.school_id)?.name ?? '' })),
      interviews: bookings
        .filter((b) => b.teacher_id === teacherId)
        .map((b) => {
          const booth = allBooths.find((x) => x.id === b.booth_id);
          return {
            id: b.id, booth_id: b.booth_id, starts_at: b.starts_at, minutes: b.minutes,
            school_name: db.getSchoolById(b.school_id)?.name ?? '', room_link: booth?.room_links[b.room] ?? '',
          };
        })
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    };
  }

  // Talk links only for teachers who registered.
  const showLinks = !!registration && !registration.blocked;
  const talks = [
    ...fair.talks.map((t) => ({ ...t, by: 'Edcruiter' })),
    ...booths.flatMap((b) => b.talks.map((t) => ({ ...t, by: db.getSchoolById(b.school_id)?.name ?? '' }))),
  ]
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .map((t) => ({ id: t.id, title: t.title, starts_at: t.starts_at, minutes: t.minutes, by: t.by, link: showLinks ? t.link : '' }));

  return {
    fair: { ...publicSummary(fair), pass_price_inr: fair.pass_price_inr, pass_includes: fair.pass_includes },
    taking_applications: open,
    live: liveNow(fair, now),
    talks,
    sponsors: fair.sponsors.map((x) => ({ id: x.id, name: x.name, tier: x.tier, link: x.link, logo_url: x.logo_url })),
    booths: booths
      .map((b) => ({
        id: b.id,
        school_name: db.getSchoolById(b.school_id)?.name ?? '',
        featured: b.package.featured,
        headline: b.headline, about: b.about, benefits: b.benefits, location: b.location, video_url: b.video_url,
        vacancies: [...b.vacancies].sort((x, y) => Number(!!y.featured) - Number(!!x.featured)),
        slots: open
          ? slotTimes(b.windows).filter((s) => Date.parse(s.starts_at) > now.getTime() && (taken.get(`${b.id} ${s.starts_at}`) ?? 0) < b.room_links.length)
          : [],
      }))
      .sort((a, b) => Number(b.featured) - Number(a.featured) || a.school_name.localeCompare(b.school_name)),
    me,
  };
}

export async function register(store: FairStore, fair: Fair, teacherId: string, body: Record<string, unknown>, now: Date = new Date()): Promise<void> {
  if (!takingApplications(fair, now)) throw bad('This fair is not taking registrations.');
  if (body.consent !== true) throw bad('Tick the box to agree how your details are shared.');
  // Registering twice changes nothing.
  await store.insert({
    kind: 'registration', id: `reg_${fair.slug}_${teacherId}`, fair_id: fair.id, teacher_id: teacherId,
    source: text(body.source, 60).replace(/[^\w .-]/g, ''), consent_at: now.toISOString(), consent_version: FAIR_CONSENT_VERSION,
    pass: 'unpaid', pass_amount_inr: 0, pass_ref: '', open_to_invites: body.open_to_invites === true, whatsapp_ok: body.whatsapp_ok === true,
    blocked: false, created_at: now.toISOString(),
  });
}

export async function registrationOf(store: FairStore, fair: Fair, teacherId: string): Promise<Registration> {
  const reg = await store.get('registration', `reg_${fair.slug}_${teacherId}`);
  if (!reg) throw bad('Register for the fair first.');
  if (reg.blocked) throw new ApiError(403, 'Your place at this fair was removed. Contact Edcruiter if you think this is a mistake.');
  return reg;
}

/** The teacher's choices about being found by schools and getting WhatsApp reminders. */
export async function savePrefs(store: FairStore, fair: Fair, teacherId: string, body: Record<string, unknown>): Promise<void> {
  const reg = await registrationOf(store, fair, teacherId);
  const patch: Partial<Registration> = {};
  if (typeof body.open_to_invites === 'boolean') patch.open_to_invites = body.open_to_invites;
  if (typeof body.whatsapp_ok === 'boolean') patch.whatsapp_ok = body.whatsapp_ok;
  await store.update('registration', reg.id, patch);
}

/** "Maths test 80%" for each teacher who passed a subject test at this fair. */
export async function testBadges(store: FairStore, fair: Fair): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const c of await store.list('career', { fair_id: fair.id })) {
    const best = c.tests.filter((t) => t.score !== null && t.score >= PASS_MARK).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    if (best) out.set(c.teacher_id, `${best.subject} test ${best.score}%`);
  }
  return out;
}

/** A subject test score at or above this earns the badge. */
export const PASS_MARK = 70;

export async function apply(
  store: FairStore, teachers: TeacherStore, fair: Fair, teacherId: string, boothId: unknown, vacancyId: unknown, now: Date = new Date(),
): Promise<void> {
  await registrationOf(store, fair, teacherId);
  const booth = await openBooth(store, fair, boothId, now);
  const vacancy = booth.vacancies.find((v) => v.id === vacancyId);
  if (!vacancy) throw missing('Vacancy');
  const profile = await teachers.getProfile(teacherId);
  if (!profile?.subjects.length || !profile.location) throw bad('Add your subjects and location to your profile first.');
  await store.insert({
    kind: 'application', id: `app_${booth.id}_${vacancy.id}_${teacherId}`, fair_id: fair.id, booth_id: booth.id, school_id: booth.school_id,
    teacher_id: teacherId, vacancy_id: vacancy.id, vacancy_title: vacancy.title, decision: 'new', note: '', created_at: now.toISOString(),
  });
}

/** One interview per school per teacher, never two at the same time. */
export async function book(store: FairStore, fair: Fair, teacherId: string, boothId: unknown, startsAt: unknown, now: Date = new Date()): Promise<Booking> {
  await registrationOf(store, fair, teacherId);
  const booth = await openBooth(store, fair, boothId, now);
  const slot = slotTimes(booth.windows).find((s) => s.starts_at === startsAt);
  if (!slot || Date.parse(slot.starts_at) <= now.getTime()) throw bad('That time is no longer offered.');
  const applied = (await store.list('application', { fair_id: fair.id, teacher_id: teacherId })).some((a) => a.booth_id === booth.id);
  if (!applied) throw bad('Apply to a vacancy at this school first.');
  const mine = await store.list('booking', { fair_id: fair.id, teacher_id: teacherId });
  if (mine.some((b) => b.booth_id === booth.id)) throw bad('You already have an interview with this school. Cancel it to pick another time.');
  if (mine.some((b) => overlaps(b, slot))) throw bad('You have another interview at that time.');
  for (let room = 0; room < booth.room_links.length; room++) {
    const booking: Booking = {
      kind: 'booking', id: `slot_${booth.id}_${slot.starts_at}_${room}`, fair_id: fair.id, booth_id: booth.id, school_id: booth.school_id,
      teacher_id: teacherId, starts_at: slot.starts_at, minutes: slot.minutes, room,
    };
    if (await store.insert(booking)) return booking;
  }
  throw new ApiError(409, 'Someone just took that time. Pick another.');
}

export async function cancelBooking(store: FairStore, teacherId: string, bookingId: unknown): Promise<void> {
  const booking = typeof bookingId === 'string' ? await store.get('booking', bookingId) : null;
  if (!booking || booking.teacher_id !== teacherId) throw missing('Interview');
  await store.remove(booking.id);
}

export async function claimPassPayment(store: FairStore, fair: Fair, teacherId: string, utrInput: unknown, now: Date = new Date()): Promise<void> {
  const reg = await registrationOf(store, fair, teacherId);
  if (!fair.pass_price_inr || !takingApplications(fair, now)) throw bad('The pass is not on sale.');
  if (reg.pass !== 'unpaid') throw bad('A payment for your pass is already recorded.');
  if (!upiDetails()) throw bad('Payments are not set up yet.');
  await store.update('registration', reg.id, { pass: 'claimed', pass_ref: utrOf(utrInput), pass_amount_inr: fair.pass_price_inr });
}

/** When a teacher deletes their account, everything they did at fairs goes too. */
export async function removeTeacher(store: FairStore, teacherId: string): Promise<void> {
  for (const kind of ['booking', 'application', 'registration', 'invite', 'queue', 'message', 'career', 'report'] as const) {
    for (const record of await store.list(kind, { teacher_id: teacherId })) await store.remove(record.id);
  }
}

// ---------------------------------------------------------------- online payment

export interface StartedPayment {
  key_id: string;
  order_id: string;
  amount: number;
  description: string;
}

async function startOrder(
  store: FairStore, fair: Fair, target: { id: string; school_id?: string; teacher_id?: string }, totalInr: number, description: string,
): Promise<StartedPayment> {
  if (!onlineAvailable()) throw bad('Online payment is not set up yet.');
  const amount = Math.round(totalInr * 100);
  if (amount < 100) throw bad('This amount is too small to pay online.');
  const created = await createRazorpayOrder(amount, `fair_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, { for: description, app: 'edcruiter' });
  await store.insert({
    kind: 'order', id: created.id, fair_id: fair.id, school_id: target.school_id, teacher_id: target.teacher_id, target_id: target.id,
    amount_paise: amount, status: 'created', payment_id: '', extra_payment_ids: [],
  });
  return { key_id: razorpayEnv()!.keyId, order_id: created.id, amount, description };
}

export async function startBoothPayment(store: FairStore, fair: Fair, schoolId: string): Promise<StartedPayment> {
  const booth = await boothOfSchool(store, fair, schoolId);
  if (!booth) throw bad('Choose a booth package first.');
  if (booth.payment !== 'unpaid') throw bad('A payment for this booth is already recorded.');
  return startOrder(store, fair, { id: booth.id, school_id: schoolId }, booth.total_inr, `${booth.package.name}, ${fair.name}`);
}

export async function startPassPayment(store: FairStore, fair: Fair, teacherId: string, now: Date = new Date()): Promise<StartedPayment> {
  const reg = await registrationOf(store, fair, teacherId);
  if (!fair.pass_price_inr || !takingApplications(fair, now)) throw bad('The pass is not on sale.');
  if (reg.pass !== 'unpaid') throw bad('A payment for your pass is already recorded.');
  return startOrder(store, fair, { id: reg.id, teacher_id: teacherId }, fair.pass_price_inr, `Career pass, ${fair.name}`);
}

/**
 * Credits a fair order once Razorpay says the money was captured. The browser
 * and the webhook may both call this, so doing it twice must change nothing.
 */
export async function settleFairPayment(store: FairStore, orderId: string, paymentId: string, now: Date = new Date()): Promise<{ pending: boolean }> {
  const order = await store.get('order', orderId);
  if (!order) throw missing('Payment order');
  let payment = await fetchRazorpayPayment(paymentId);
  if (payment.order_id !== orderId || payment.amount !== order.amount_paise || payment.currency !== 'INR') throw bad('This payment does not match the order.');
  if (payment.status === 'authorized') {
    await captureRazorpayPayment(paymentId, order.amount_paise).catch(() => null);
    payment = await fetchRazorpayPayment(paymentId);
  }
  if (payment.status !== 'captured') return { pending: true };

  const latest = (await store.get('order', orderId))!;
  if (latest.status === 'paid' && latest.payment_id === paymentId) return { pending: false };

  const booth = order.school_id ? await store.get('booth', order.target_id) : null;
  const reg = order.teacher_id ? await store.get('registration', order.target_id) : null;
  const state = booth?.payment ?? reg?.pass;
  const due = booth ? Math.round(booth.total_inr * 100) : order.amount_paise;
  // Paid already by another route, a changed package, or a deleted record: the money is owed back.
  const wasted = latest.status === 'paid' || !state || state === 'paid' || due !== order.amount_paise;

  if (!wasted && booth) await store.update('booth', booth.id, { payment: 'paid', payment_ref: paymentId, payment_note: '', paid_at: now.toISOString() });
  if (!wasted && reg) await store.update('registration', reg.id, { pass: 'paid', pass_ref: paymentId, pass_amount_inr: order.amount_paise / 100 });
  await store.update('order', order.id, {
    status: 'paid',
    payment_id: latest.payment_id || paymentId,
    extra_payment_ids: wasted ? [...new Set([...latest.extra_payment_ids, paymentId])] : latest.extra_payment_ids,
  });
  return { pending: false };
}
