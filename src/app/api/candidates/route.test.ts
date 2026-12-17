import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const setConsent = vi.fn();
const createCandidate = vi.fn();
let school: Record<string, unknown> | undefined;
let vacancies: Record<string, { id: string; school_id: string; status: string; interview_mode?: string }> = {};
vi.mock('@/lib/db', () => ({
  db: {
    createCandidate: (...a: unknown[]) => createCandidate(...a),
    setConsent: (...a: unknown[]) => setConsent(...a),
    addAuditLog: () => undefined,
    getSchoolById: () => school,
    getJobById: (id: string) => vacancies[id],
    getAssessmentPacksBySchool: () => [],
  },
}));

let staff: { user: { id: string; name: string; branch_id?: string }; role: string } | null = null;
vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth');
  return {
    ...actual,
    getStaffContext: async () => staff,
    resolveSchoolId: () => 's1',
    assertSchoolActive: () => undefined,
    auditAsStaff: () => undefined,
  };
});
vi.mock('@/lib/ensurePack', () => ({ warmPack: async () => undefined }));
vi.mock('@/lib/testGate', () => ({ notifyIfNoTest: () => undefined }));
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: () => ({ allowed: true }) }));
vi.mock('@/lib/session', () => ({ CANDIDATE_COOKIE: 'c', createCandidateToken: () => 'tok' }));

const sendAssessmentInvite = vi.fn();
vi.mock('@/lib/assessmentInvite', () => ({
  sendAssessmentInvite: (...a: unknown[]) => sendAssessmentInvite(...a),
  sendApplicationLinks: async () => undefined,
}));
vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server');
  return { ...actual, after: () => undefined };
});

import { POST } from './route';

const connected = { id: 's1', name: 'Green Valley', whatsapp_hiring: { status: 'connected' } };
const lead = { school_id: 's1', name: 'Priya', email: 'p@x.in', phone: '+91 98765 43210', applied_subject: 'Biology', applied_segment: 'Secondary' };

const post = (body: object) =>
  POST(new NextRequest('http://localhost/api/candidates', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  vacancies = {};
  school = connected;
  staff = { user: { id: 'u1', name: 'Admin' }, role: 'SCHOOL_ADMIN' };
  sendAssessmentInvite.mockResolvedValue({ ok: true, waMessageId: 'wamid.1' });
});

describe('a subject is always required', () => {
  it.each(['', 'General', 'Not stated', 'Subject pending', 'Underwater basket weaving'])('refuses %j as the subject', async (subject) => {
    const res = await post({ ...lead, applied_subject: subject });
    expect(res.status).toBe(400);
    expect(createCandidate).not.toHaveBeenCalled();
  });

  it('keeps the other subjects a teacher can teach, from the school list only', async () => {
    const res = await post({ ...lead, applied_subject: 'Biology', other_subjects: ['Physics', 'Biology', 'General', 'Nonsense'] });
    expect(res.status).toBe(201);
    expect(createCandidate).toHaveBeenCalledWith(expect.objectContaining({ applied_subject: 'Biology', other_subjects: ['Physics'] }));
  });
});

describe('a school adding a lead by hand', () => {
  it('lets HR add a candidate, but not a reviewer', async () => {
    staff = { user: { id: 'u2', name: 'Priya' }, role: 'HR' };
    expect((await post({ ...lead, school_attested: true })).status).toBe(201);
    staff = { user: { id: 'u3', name: 'Dr Rao' }, role: 'REPORTING_MANAGER' };
    expect((await post({ ...lead, school_attested: true })).status).toBe(403);
    expect(createCandidate).toHaveBeenCalledTimes(1);
  });

  it('records the school\'s permission and sends the approved invite straight away', async () => {
    const res = await post({ ...lead, school_attested: true, send_invite: true });
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(setConsent).toHaveBeenCalledWith(expect.objectContaining({ granted: true, source: 'school_attested', wording_version: 'staff-add-v1' }));
    expect(sendAssessmentInvite).toHaveBeenCalledTimes(1);
    expect(body.invite).toEqual({ sent: true });
  });

  it('adds the candidate but sends nothing when the school did not confirm permission', async () => {
    const res = await post({ ...lead, send_invite: true });
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(setConsent).toHaveBeenCalledWith(expect.objectContaining({ granted: false }));
    expect(sendAssessmentInvite).not.toHaveBeenCalled();
    expect(body.invite).toEqual({ sent: false, reason: 'no_consent' });
  });

  it('says so when the WhatsApp number is not connected', async () => {
    school = { id: 's1', name: 'Green Valley', whatsapp_hiring: { status: 'not_connected' } };
    const body = await (await post({ ...lead, school_attested: true, send_invite: true })).json();
    expect(sendAssessmentInvite).not.toHaveBeenCalled();
    expect(body.invite).toEqual({ sent: false, reason: 'not_connected' });
  });

  it('says so when there is no phone number', async () => {
    const body = await (await post({ ...lead, phone: '', school_attested: true, send_invite: true })).json();
    expect(sendAssessmentInvite).not.toHaveBeenCalled();
    expect(body.invite).toEqual({ sent: false, reason: 'no_phone' });
  });

  it('keeps the candidate and reports why when WhatsApp refuses the send', async () => {
    sendAssessmentInvite.mockResolvedValue({ ok: false, reason: 'rate_limited', detail: 'daily cap' });
    const res = await post({ ...lead, school_attested: true, send_invite: true });
    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.candidate.name).toBe('Priya');
    expect(body.invite).toMatchObject({ sent: false, reason: 'rate_limited' });
  });

  it('does not touch WhatsApp when no invite was asked for', async () => {
    const body = await (await post({ ...lead, school_attested: true })).json();
    expect(sendAssessmentInvite).not.toHaveBeenCalled();
    expect(body.invite).toBeUndefined();
    expect(setConsent).toHaveBeenCalledWith(expect.objectContaining({ granted: true, source: 'school_attested' }));
  });
});

describe('a teacher applying on the job board', () => {
  it('never gets an automatic school invite, and keeps their own consent choice', async () => {
    staff = null;
    const res = await post({ ...lead, school_attested: true, send_invite: true, whatsapp_consent: false });
    const body = await res.json();
    expect(res.status).toBe(201);
    expect(sendAssessmentInvite).not.toHaveBeenCalled();
    expect(body.invite).toBeUndefined();
    expect(setConsent).toHaveBeenCalledWith(expect.objectContaining({ granted: false, source: 'apply_form' }));
  });
});

describe('someone applying from a public vacancy page', () => {
  it('is turned away, with a clear message, when no school is given, instead of landing in a default school', async () => {
    staff = null;
    const { school_id, ...noSchool } = lead;
    void school_id;
    const res = await post(noSchool);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/which school/);
    expect(createCandidate).not.toHaveBeenCalled();
  });

  it('is placed with the school that posted the vacancy, with the exact grades', async () => {
    staff = null;
    const res = await post({ ...lead, applied_grades: ['1', '2', '5'] });
    expect(res.status).toBe(201);
    const saved = createCandidate.mock.calls[0][0];
    expect(saved.school_id).toBe('s1');
    expect(saved.applied_grades).toEqual(['1', '2', '5']);
  });
});

describe('the vacancy an applicant came through', () => {
  it('is kept on the candidate when it is one of the own school vacancies', async () => {
    vacancies = { job_1: { id: 'job_1', school_id: 's1', status: 'active' } };
    staff = null;
    expect((await post({ ...lead, job_id: 'job_1' })).status).toBe(201);
    expect(createCandidate.mock.calls[0][0].job_id).toBe('job_1');
  });
  it('is dropped when it belongs to another school or does not exist', async () => {
    vacancies = { job_other: { id: 'job_other', school_id: 's9', status: 'active' } };
    staff = null;
    await post({ ...lead, job_id: 'job_other' });
    await post({ ...lead, job_id: 'job_missing' });
    expect(createCandidate.mock.calls[0][0].job_id).toBeUndefined();
    expect(createCandidate.mock.calls[1][0].job_id).toBeUndefined();
  });
  it('turns an applicant away from a closed vacancy, but not staff adding someone by hand', async () => {
    vacancies = { job_1: { id: 'job_1', school_id: 's1', status: 'closed' } };
    staff = null;
    expect((await post({ ...lead, job_id: 'job_1' })).status).toBe(410);
    expect(createCandidate).not.toHaveBeenCalled();
    staff = { user: { id: 'u1', name: 'Admin' }, role: 'SCHOOL_ADMIN' };
    expect((await post({ ...lead, job_id: 'job_1', school_attested: true })).status).toBe(201);
  });
});

describe('what an applicant goes through', () => {
  it('follows the vacancy: the AI path invites them to the interview straight away', async () => {
    vacancies = { job_1: { id: 'job_1', school_id: 's1', status: 'active', interview_mode: 'ai' } };
    staff = null;
    await post({ ...lead, job_id: 'job_1' });
    const made = createCandidate.mock.calls[0][0];
    expect(made.interview_mode).toBe('ai');
    expect(made.ai_interview.status).toBe('invited');
  });
  it('is the usual test, with no interview invitation, when the vacancy chose that or nothing', async () => {
    vacancies = { job_1: { id: 'job_1', school_id: 's1', status: 'active', interview_mode: 'five_stage' }, job_2: { id: 'job_2', school_id: 's1', status: 'active' } };
    staff = null;
    await post({ ...lead, job_id: 'job_1' });
    await post({ ...lead, job_id: 'job_2' });
    for (const call of createCandidate.mock.calls) {
      expect(call[0].interview_mode).toBeUndefined();
      expect(call[0].ai_interview).toBeUndefined();
    }
  });
  it('cannot be chosen by the applicant', async () => {
    staff = null;
    await post({ ...lead, interview_mode: 'ai' });
    expect(createCandidate.mock.calls[0][0].interview_mode).toBeUndefined();
  });
});

describe('a school choosing the interview for someone it adds by hand', () => {
  it('gives them the AI interview and invites them to it', async () => {
    staff = { user: { id: 'u1', name: 'Admin' }, role: 'SCHOOL_ADMIN' };
    await post({ ...lead, school_attested: true, interview_mode: 'ai' });
    const made = createCandidate.mock.calls[0][0];
    expect(made.interview_mode).toBe('ai');
    expect(made.ai_interview.status).toBe('invited');
  });
  it('keeps the usual test when they choose it, or choose nothing', async () => {
    staff = { user: { id: 'u1', name: 'Admin' }, role: 'SCHOOL_ADMIN' };
    await post({ ...lead, school_attested: true, interview_mode: 'five_stage' });
    await post({ ...lead, school_attested: true });
    for (const call of createCandidate.mock.calls) {
      expect(call[0].interview_mode).toBeUndefined();
      expect(call[0].ai_interview).toBeUndefined();
    }
  });
  it('their own choice wins over the vacancy they were added under', async () => {
    vacancies = { job_1: { id: 'job_1', school_id: 's1', status: 'active', interview_mode: 'ai' } };
    staff = { user: { id: 'u1', name: 'Admin' }, role: 'SCHOOL_ADMIN' };
    await post({ ...lead, school_attested: true, job_id: 'job_1', interview_mode: 'both' });
    expect(createCandidate.mock.calls[0][0].interview_mode).toBe('both');
  });
});
