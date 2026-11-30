/**
 * The calling service refusing calls (out of credit, too many requests) must
 * never count against the people on a list.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

const cwd = process.cwd();
let tmp = '';

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'edc-down-'));
  process.chdir(tmp);
  for (const k of ['SARVAM_API_KEY', 'SARVAM_ORG_ID', 'SARVAM_WORKSPACE_ID', 'SARVAM_APP_ID', 'SARVAM_CONNECTION_ID', 'SARVAM_AGENT_NUMBER']) vi.stubEnv(k, 'test');
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  process.chdir(cwd);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left for the OS */ }
});

const answer = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

async function setup(id: string, people: number) {
  const { db } = await import('./db');
  const { importLeads } = await import('./leadActions');
  const school = db.getSchools()[0];
  db.updateSchool(school.id, { screening_call: { questions: ['Are you interested in this job?'], auto_call_on_apply: false, rules: { enabled: false, window_start_hour: 0, window_end_hour: 24, skip_sundays: false } as never } });
  const now = new Date().toISOString();
  const list = db.addLeadList({
    id, school_id: school.id, name: id, created_by: 'HR', created_at: now, updated_at: now, status: 'running', on_good_fit: 'move',
    setup: { questions: ['Are you still interested?'], requirements: [''], importance: ['ask'], language: 'English', good_fit: 'Keen' },
  });
  const seed = id.length * 100;
  importLeads(list, Array.from({ length: people }, (_, i) => ({ name: `${id} ${i}`, phone: String(9000000000 + seed + i) })), undefined);
  return { db, school, list, leads: () => db.getLeadsOfList(school.id, id), now: () => db.getLeadList(school.id, id)! };
}

describe('when the calling service refuses calls', () => {
  it('pauses an out-of-credit list after one try and keeps everyone waiting', async () => {
    const { runLeadCampaigns } = await import('./screeningCallService');
    const { leadListView } = await import('./leadListView');
    const t = await setup('credit', 5);
    const fetchMock = answer(402);
    vi.stubGlobal('fetch', fetchMock);
    await runLeadCampaigns();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(t.leads().every((c) => c.lead!.status === 'waiting')).toBe(true);
    expect(t.now().status).toBe('paused');
    expect(t.now().note).toContain('Nobody was skipped');
    const view = leadListView(t.school.id, t.now());
    expect(view.report).toMatchObject({ progress: 0, called: 0, set_aside: 0 });
  });

  it('waits a minute when the service is busy, without pausing the list', async () => {
    const { runLeadCampaigns } = await import('./screeningCallService');
    const t = await setup('toomany', 4);
    const fetchMock = answer(429);
    vi.stubGlobal('fetch', fetchMock);
    const start = new Date();
    await runLeadCampaigns(start);
    await runLeadCampaigns(new Date(start.getTime() + 20_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(t.now().status).toBe('running');
    expect(t.leads().every((c) => c.lead!.status === 'waiting')).toBe(true);
    const ok = answer(200, { attempt_id: 'a1' });
    vi.stubGlobal('fetch', ok);
    await runLeadCampaigns(new Date(start.getTime() + 61_000));
    expect(ok).toHaveBeenCalled();
    t.db.updateLeadList(t.school.id, 'toomany', { status: 'paused' });
  });

  it('puts people an older version set aside back in the queue, once', async () => {
    const { releaseUnplacedLeads } = await import('./screeningCallService');
    const { setLead } = await import('./leadActions');
    const { screenedPercent } = await import('./leadLists');
    const t = await setup('old', 3);
    const [a, b, c] = t.leads();
    setLead(a, 'set_aside', { text: 'Could not be called: Sarvam did not place the call (402)', key: 'call failed' });
    setLead(b, 'set_aside', { text: 'Could not be called: Sarvam did not place the call (429)', key: 'call failed' });
    setLead(c, 'set_aside', { text: 'Not interested', key: 'not interested' });
    t.db.addScreeningCall({ id: 'old1', school_id: t.school.id, candidate_id: a.id, mode: 'live', status: 'failed', failure_reason: 'Sarvam did not place the call (402)', questions: [], requested_by: 'x', trigger: 'campaign', started_at: new Date().toISOString() });
    t.db.updateLeadList(t.school.id, 'old', { status: 'done' });
    expect(screenedPercent(t.leads())).toBe(33);

    expect(releaseUnplacedLeads()).toBe(2);
    expect(t.leads().map((x) => x.lead!.status).sort()).toEqual(['set_aside', 'waiting', 'waiting']);
    expect(t.db.getScreeningCall('old1')!.status).toBe('skipped');
    expect(t.now().status).toBe('paused');
    expect(releaseUnplacedLeads()).toBe(0);
  });
});
