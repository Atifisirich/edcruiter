import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Candidate, School, User } from './types';
import { checkNewTemplate, countVars, fillTemplate, normalizeTemplate } from './whatsappTemplates';

describe('template words', () => {
  it('counts and fills blanks, leaving an empty one visible', () => {
    expect(countVars('Hi {{1}}, see you at {{3}} on {{2}}.')).toBe(3);
    expect(fillTemplate('Hi {{1}}, from {{2}}.', ['Asha'])).toBe('Hi Asha, from [2].');
  });

  it('reads Meta\'s template, and only sends text-heading ones', () => {
    const t = normalizeTemplate({
      id: '1', name: 'assessment_invite', language: 'en', status: 'APPROVED', category: 'UTILITY',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'Hello {{1}}' },
        { type: 'BODY', text: 'Dear {{1}}, {{2}} invites you.', example: { body_text: [['Asha', 'Sloka']] } },
        { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Open', url: 'https://x.in/c/{{1}}' }, { type: 'QUICK_REPLY', text: 'Stop' }] },
      ],
    });
    expect(t).toMatchObject({ bodyVars: 2, headerVars: 1, examples: ['Asha', 'Sloka'], sendable: true });
    expect(t.buttons[0].urlHasVar).toBe(true);
    expect(t.buttons[1].urlHasVar).toBe(false);
    const withImage = normalizeTemplate({ id: '2', name: 'p', language: 'en', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'x' }] });
    expect(withImage.sendable).toBe(false);
  });

  it('catches what Meta refuses before sending it', () => {
    const ok = { name: 'demo', body: 'Hello {{1}}, your demo is at {{2}} tomorrow.', examples: ['Asha', '10 am'] };
    expect(checkNewTemplate(ok)).toBeNull();
    expect(checkNewTemplate({ ...ok, body: '{{1}} your demo is tomorrow.' })).toMatch(/starts or ends/);
    expect(checkNewTemplate({ ...ok, body: 'Hello {{1}} {{2}} tomorrow.' })).toMatch(/next to each other/);
    expect(checkNewTemplate({ ...ok, body: 'Hello {{2}} there.' })).toMatch(/\{\{1\}\} is missing/);
    expect(checkNewTemplate({ ...ok, examples: ['Asha'] })).toMatch(/sample value for \{\{2\}\}/);
  });
});

describe('the WhatsApp inbox', () => {
  const cwd = process.cwd();
  const env = { ...process.env };
  let dir = '';
  let db: typeof import('./db').db;
  let inbox: typeof import('./whatsappInbox');
  const fetchMock = vi.fn();

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'));
    process.chdir(dir);
    process.env.WHATSAPP_TOKEN = 'platform-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = 'shared-pnid';
    process.env.WHATSAPP_WABA_ID = 'shared-waba';
    process.env.META_APP_SECRET = 'app-secret';
    vi.resetModules();
    vi.stubGlobal('fetch', fetchMock);
    ({ db } = await import('./db'));
    inbox = await import('./whatsappInbox');
    db.createSchool({ id: 's_own', name: 'Own School', code: 'OWN', primary_contact: { name: 'A', email: 'a@x.in', phone: '' },
      whatsapp_hiring: { display_number: '+91 90000 00001', e164: '919000000001', display_name: 'Own', provider: 'school_waba', waba_id: 'own-waba', phone_number_id: 'own-pnid', status: 'live' } } as School);
    db.createSchool({ id: 's_shared', name: 'Shared School', code: 'SHR', primary_contact: { name: 'B', email: 'b@x.in', phone: '' },
      whatsapp_hiring: { display_number: '', e164: '', display_name: 'Shared', provider: 'platform_shared', status: 'verified' } } as School);
    db.createUser({ id: 'u_hr', school_id: 's_own', name: 'Hina HR', email: 'hr@x.in', role: 'HR' } as User);
    db.createUser({ id: 'u_hr2', school_id: 's_own', name: 'Ravi HR', email: 'hr2@x.in', role: 'HR' } as User);
    db.createCandidate({ id: 'c_asha', school_id: 's_own', name: 'Asha Rao', phone: '98480 12345', applied_subject: 'Physics', applied_segment: 'Secondary' } as Candidate);
    db.createCandidate({ id: 'c_ben', school_id: 's_shared', name: 'Ben', phone: '+91 97000 11111', applied_subject: 'English', applied_segment: 'Primary' } as Candidate);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    process.env = env;
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('finds the school of a reply: its own number, or the shared school that last wrote to the teacher', () => {
    expect(inbox.schoolForInbound('own-pnid', 'own-waba', '919848012345')?.id).toBe('s_own');
    expect(inbox.schoolForInbound('shared-pnid', 'shared-waba', '919700011111')?.id).toBe('s_shared');
    expect(inbox.schoolForInbound('shared-pnid', 'shared-waba', '910000000000')).toBeUndefined();
  });

  it('does not let a typed message out before the teacher has written', () => {
    expect(inbox.sendBlockReason('s_own', '919848012345', 'c_asha', { kind: 'text', text: 'Hello' })).toMatch(/Send a template/);
  });

  it('saves a reply once, links it to the teacher, opens 24 hours, and tells the team once per burst', () => {
    const school = db.getSchoolById('s_own')!;
    const at = new Date().toISOString();
    const first = inbox.recordInbound(school, { wa_message_id: 'wamid.in1', from: '919848012345', at, profile_name: 'Asha', text: 'Is the test today?' });
    expect(first).toMatchObject({ candidate_id: 'c_asha', direction: 'in', status: 'received', to_e164: '919848012345' });
    expect(inbox.recordInbound(school, { wa_message_id: 'wamid.in1', from: '919848012345', at, text: 'Is the test today?' })).toBeUndefined();
    inbox.recordInbound(school, { wa_message_id: 'wamid.in2', from: '919848012345', at, text: 'Please tell me' });

    const notes = db.getNotificationsForUser('s_own', 'u_hr').filter((n) => n.kind === 'whatsapp_reply');
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe('Asha Rao replied on WhatsApp');
    expect(notes[0].href).toBe('/admin/chats?contact=919848012345');

    const [chat] = inbox.listChats('s_own');
    expect(chat).toMatchObject({ contact: '919848012345', name: 'Asha Rao', unread: 2 });
    expect(chat.window_expires_at).not.toBeNull();
    expect(inbox.sendBlockReason('s_own', '919848012345', 'c_asha', { kind: 'text', text: 'Yes, at 4 pm' })).toBeNull();

    inbox.markChatRead('s_own', '919848012345');
    expect(inbox.listChats('s_own')[0].unread).toBe(0);
  });

  it('closes the window 24 hours after the last reply', () => {
    const later = Date.now() + 25 * 60 * 60_000;
    expect(inbox.windowExpiry('s_own', '919848012345', undefined, later)).toBeNull();
  });

  it('only owners hear about replies from their own teachers', () => {
    db.saveOwnership({ candidate_id: 'c_asha', school_id: 's_own', owner: { id: 'u_hr2', name: 'Ravi HR', since: 'x' } });
    inbox.markChatRead('s_own', '919848012345');
    inbox.recordInbound(db.getSchoolById('s_own')!, { wa_message_id: 'wamid.in3', from: '919848012345', at: new Date().toISOString(), text: 'Hello again' });
    expect(db.getNotificationsForUser('s_own', 'u_hr2').filter((n) => n.kind === 'whatsapp_reply')).toHaveLength(2);
    expect(db.getNotificationsForUser('s_own', 'u_hr').filter((n) => n.kind === 'whatsapp_reply')).toHaveLength(1);
  });

  it('sends a typed reply from the school number and records who sent it', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: 'wamid.out1' }] }), { status: 200 }));
    const res = await inbox.sendInboxMessage({ school: db.getSchoolById('s_own')!, contact: '919848012345', candidateId: 'c_asha', sender: { id: 'u_hr', name: 'Hina HR' }, send: { kind: 'text', text: ' Yes, 4 pm. ' } });
    expect(res.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toContain('/own-pnid/messages');
    expect(init.headers.Authorization).toBe('Bearer platform-token');
    expect(JSON.parse(init.body)).toMatchObject({ to: '919848012345', type: 'text', text: { body: 'Yes, 4 pm.' } });
    if (res.ok) expect(res.message).toMatchObject({ direction: 'out', text: 'Yes, 4 pm.', sender: { name: 'Hina HR' }, status: 'sent', wa_message_id: 'wamid.out1' });
  });

  const template = normalizeTemplate({
    id: 't', name: 'demo_reminder', language: 'en', status: 'APPROVED', category: 'UTILITY',
    components: [{ type: 'BODY', text: 'Hello {{1}}, your demo at {{2}} is tomorrow.' }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Open', url: 'https://x.in/c/{{1}}' }] }],
  });

  it('asks for consent before a template to a teacher with none on file, then records it', async () => {
    const send = { kind: 'template' as const, template, bodyVars: ['Asha', 'Own School'], headerVars: [], buttonVars: [{ index: 0, text: 'tok123' }] };
    const blocked = await inbox.sendInboxMessage({ school: db.getSchoolById('s_own')!, contact: '919848012345', candidateId: 'c_asha', sender: { id: 'u_hr', name: 'Hina HR' }, send });
    expect(blocked).toMatchObject({ ok: false, consentNeeded: true });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: 'wamid.out2' }] }), { status: 200 }));
    const sent = await inbox.sendInboxMessage({ school: db.getSchoolById('s_own')!, contact: '919848012345', candidateId: 'c_asha', sender: { id: 'u_hr', name: 'Hina HR' }, send, consentConfirmed: true });
    expect(sent.ok).toBe(true);
    expect(db.getConsent('c_asha', 'whatsapp')).toMatchObject({ granted: true, source: 'school_attested' });
    const body = JSON.parse(fetchMock.mock.calls.at(-1)![1].body);
    expect(body.template).toMatchObject({ name: 'demo_reminder', language: { code: 'en' } });
    expect(body.template.components).toEqual([
      { type: 'body', parameters: [{ type: 'text', text: 'Asha' }, { type: 'text', text: 'Own School' }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'tok123' }] },
    ]);
    if (sent.ok) expect(sent.message.text).toBe('Hello Asha, your demo at Own School is tomorrow.');
  });

  it('refuses a template with an empty blank', () => {
    const r = inbox.sendBlockReason('s_own', '919848012345', 'c_asha', { kind: 'template', template, bodyVars: ['Asha', ' '], headerVars: [], buttonVars: [{ index: 0, text: 't' }] });
    expect(r).toMatch(/Fill blank \{\{2\}\}/);
  });

  it('turns a STOP reply into a block on every message, through the webhook', async () => {
    const { POST } = await import('../app/api/whatsapp/webhook/route');
    const payload = JSON.stringify({ entry: [{ id: 'own-waba', changes: [{ value: {
      metadata: { phone_number_id: 'own-pnid' },
      contacts: [{ wa_id: '919848012345', profile: { name: 'Asha' } }],
      messages: [{ id: 'wamid.stop', from: '919848012345', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'STOP' } }],
    } }] }] });
    const sig = 'sha256=' + createHmac('sha256', 'app-secret').update(payload).digest('hex');
    const { NextRequest } = await import('next/server');
    const res = await POST(new NextRequest('http://x/api/whatsapp/webhook', { method: 'POST', body: payload, headers: { 'x-hub-signature-256': sig } }));
    expect(res.status).toBe(200);
    expect(db.getWhatsAppMessageByWaId('wamid.stop')).toMatchObject({ direction: 'in', text: 'STOP' });
    expect(inbox.optedOut('c_asha')).toBe(true);
    expect(inbox.sendBlockReason('s_own', '919848012345', 'c_asha', { kind: 'text', text: 'ok' })).toMatch(/STOP/);
  });

  it('saves a document a teacher sends, and refuses a forged webhook', async () => {
    const { POST } = await import('../app/api/whatsapp/webhook/route');
    const { NextRequest } = await import('next/server');
    const payload = JSON.stringify({ entry: [{ id: 'shared-waba', changes: [{ value: {
      metadata: { phone_number_id: 'shared-pnid' },
      messages: [{ id: 'wamid.doc', from: '919700011111', type: 'document', document: { id: 'media-1', mime_type: 'application/pdf', filename: 'cv.pdf' } }],
    } }] }] });
    const forged = await POST(new NextRequest('http://x/api/whatsapp/webhook', { method: 'POST', body: payload, headers: { 'x-hub-signature-256': 'sha256=bad' } }));
    expect(forged.status).toBe(401);
    expect(db.getWhatsAppMessageByWaId('wamid.doc')).toBeUndefined();
    const sig = 'sha256=' + createHmac('sha256', 'app-secret').update(payload).digest('hex');
    await POST(new NextRequest('http://x/api/whatsapp/webhook', { method: 'POST', body: payload, headers: { 'x-hub-signature-256': sig } }));
    expect(db.getWhatsAppMessageByWaId('wamid.doc')).toMatchObject({ school_id: 's_shared', candidate_id: 'c_ben', media: { kind: 'document', media_id: 'media-1', filename: 'cv.pdf' } });
    expect(inbox.messageText(db.getWhatsAppMessageByWaId('wamid.doc')!)).toBe('cv.pdf');
  });
});
