import { describe, expect, it } from 'vitest';
import { answerXml, ownCallsOn, phoneToken, phoneTokenOk, screeningPrompt, statusFromHangup, vobizEnv } from './phoneCall';

const full = { VOBIZ_AUTH_ID: 'MA_X', VOBIZ_AUTH_TOKEN: 't', VOBIZ_FROM_NUMBER: '+918064270747', VOICE_SERVER_URL: 'wss://voice.example/ws' };

describe('own phone calls', () => {
  it('switches on only with every key and CALL_ENGINE=vobiz', () => {
    expect(vobizEnv(full)).not.toBeNull();
    expect(vobizEnv({ ...full, VOBIZ_AUTH_TOKEN: '' })).toBeNull();
    expect(ownCallsOn(full)).toBe(false);
    expect(ownCallsOn({ ...full, CALL_ENGINE: 'vobiz' })).toBe(true);
    // The owner's switch wins over the server setting, but never without the keys.
    expect(ownCallsOn(full, 'vobiz')).toBe(true);
    expect(ownCallsOn({ ...full, CALL_ENGINE: 'vobiz' }, 'sarvam')).toBe(false);
    expect(ownCallsOn({ ...full, VOBIZ_AUTH_TOKEN: '' }, 'vobiz')).toBe(false);
  });

  it('signs each call link for that call alone', () => {
    expect(phoneTokenOk('c1', phoneToken('c1'))).toBe(true);
    expect(phoneTokenOk('c2', phoneToken('c1'))).toBe(false);
    expect(phoneTokenOk('c1', '')).toBe(false);
  });

  it('streams the answered call both ways to the voice server, with the call in the link', () => {
    const xml = answerXml({ voiceUrl: full.VOICE_SERVER_URL }, 'c1', 'https://edcruiter.com/');
    expect(xml).toContain('bidirectional="true"');
    expect(xml).toContain('keepCallAlive="true"');
    expect(xml).toContain('audio/x-l16;rate=16000');
    expect(xml).toContain(`wss://voice.example/ws?call=c1&amp;token=${phoneToken('c1')}`);
    expect(xml).toContain('https://edcruiter.com/api/phone/stream-status?call=c1');
  });

  it('reads how an unanswered call ended', () => {
    expect(statusFromHangup({ HangupCause: 'USER_BUSY' })).toBe('busy');
    expect(statusFromHangup({ HangupCause: 'NO_ANSWER' })).toBe('no_answer');
    expect(statusFromHangup({ HangupCause: 'NORMAL_CLEARING', BillDuration: '42' })).toBe('completed');
    expect(statusFromHangup({ HangupCause: 'CALL_REJECTED' })).toBe('failed');
  });

  it('writes the caller instructions from the call variables', () => {
    const p = screeningPrompt({ agent_name: 'Asha', school_name: 'Sunrise School', candidate_name: 'Priya', role: 'Maths TGT', language: 'Hindi', tone: 'Warm.', greeting: 'Namaste Priya.', question_count: '2', questions: '1. B.Ed?\n2. Notice period?', school_info: 'None', instructions: 'None.', max_minutes: '4', closing: 'Thank you.' });
    expect(p).toContain('Speak Hindi');
    expect(p).toContain('1. B.Ed?\n2. Notice period?');
    expect(p).toContain('[END]');
  });
});
