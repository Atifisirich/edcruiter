/**
 * Edcruiter's phone voice server. Vobiz streams each answered screening call
 * here over a WebSocket (16 kHz, 16-bit audio both ways). For every call this
 * server listens (Sarvam speech-to-text), thinks (Sarvam chat) and talks
 * (Sarvam voice), then posts the conversation back to the app.
 *
 * It keeps no data of its own: the call's instructions come from the app
 * (/api/phone/session) and the result goes back to it (/api/phone/result).
 *
 * Env: APP_URL, VOICE_SERVER_SECRET, SARVAM_API_KEY (or SARVAM_PLATFORM_API_KEY),
 * optional VOICE_LLM_MODEL, VOICE_STT_MODEL, VOICE_TTS_MODEL, VOICE_TTS_SPEAKER_<LANGUAGE>.
 */

import http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { chunkPcm, durationMs, pcmToBytes, rms, type Pcm } from '../../src/lib/voice/audio';
import type { ChatMessage, TokenUsage } from '../../src/lib/voice/providers';
import { SarvamChat, SarvamStt, SarvamTts } from '../../src/lib/voice/sarvam';
import { TurnDetector } from '../../src/lib/voice/vad';

const PORT = Number(process.env.PORT || 8080);
const APP_URL = (process.env.APP_URL || 'https://edcruiter.com').replace(/\/$/, '');
const SECRET = process.env.VOICE_SERVER_SECRET || '';
const KEY = process.env.SARVAM_PLATFORM_API_KEY || process.env.SARVAM_API_KEY || '';

const stt = new SarvamStt({ apiKey: KEY, model: process.env.VOICE_STT_MODEL || 'saarika:v2.5', timeoutMs: 15_000 });
const tts = new SarvamTts({ apiKey: KEY, model: process.env.VOICE_TTS_MODEL || 'bulbul:v4-flash', timeoutMs: 15_000 });
const chat = new SarvamChat({ apiKey: KEY, model: process.env.VOICE_LLM_MODEL || 'sarvam-105b', temperature: 0.4, maxTokens: 250, timeoutMs: 15_000 });

const LANG_CODE: Record<string, string> = { English: 'en-IN', Hindi: 'hi-IN', Telugu: 'te-IN' };
const VOICE: Record<string, string> = { English: 'aparna_en_edtech', Hindi: 'sanchita_hi_interview', Telugu: 'kavitha_te_narration' };
const SORRY: Record<string, string> = { English: 'Sorry, could you say that again?', Hindi: 'माफ़ कीजिए, क्या आप फिर से कह सकते हैं?', Telugu: 'క్షమించండి, మళ్ళీ చెప్పగలరా?' };
const BYE: Record<string, string> = {
  English: 'Thank you for your time. The school team will get back to you. Goodbye.',
  Hindi: 'आपके समय के लिए धन्यवाद। स्कूल की टीम आपसे संपर्क करेगी। नमस्ते।',
  Telugu: 'మీ సమయానికి ధన్యవాదాలు. పాఠశాల బృందం మిమ్మల్ని సంప్రదిస్తుంది.',
};
/** After the AI stops talking, this much silence from the caller gets a gentle nudge. */
const NUDGE_AFTER_MS = 9_000;

interface Session { system: string; language: string; max_minutes: number; hints: string[] }

const log = (callId: string, ...a: unknown[]) => console.log(new Date().toISOString(), callId.slice(0, 12), ...a);

async function app(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${APP_URL}${path}`, { ...init, headers: { ...(init?.headers || {}), 'x-voice-secret': SECRET, 'Content-Type': 'application/json' } });
}

// --- Writing to speech: whole sentences as the model writes them ------------------

const SENTENCE_END = /([.!?।]["')\]]?)(\s+|$)/;
function takeSentences(buffer: string, final: boolean): { sentences: string[]; rest: string; ended: boolean } {
  let rest = buffer;
  let ended = false;
  if (/\[END\]/i.test(rest)) { ended = true; rest = rest.replace(/\[END\]/gi, ' '); }
  const sentences: string[] = [];
  for (;;) {
    const m = rest.match(SENTENCE_END);
    if (!m) break;
    const at = (m.index ?? 0) + m[1].length;
    const s = rest.slice(0, at).trim();
    rest = rest.slice(at).replace(/^\s+/, '');
    if (s) sentences.push(s);
  }
  if (!final && /\[[A-Z]{0,2}$/i.test(rest)) return { sentences: tidy(sentences), rest, ended };
  if (final && rest.trim()) { sentences.push(rest.trim()); rest = ''; }
  return { sentences: tidy(sentences), rest, ended };
}
const tidy = (l: string[]) => l.map((s) => s.replace(/[*_#`[\]]/g, '').trim()).filter(Boolean);

/** Vobiz documents 16-bit samples as big-endian; `bigEndian` is checked on the live audio rather than trusted. */
function samplesFromWire(b64: string, bigEndian: boolean): Pcm {
  const bytes = Buffer.from(b64, 'base64');
  const out = new Int16Array(bytes.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = bigEndian ? bytes.readInt16BE(i * 2) : bytes.readInt16LE(i * 2);
  return out;
}

/**
 * Which byte order the call audio really uses. Read the wrong way round, quiet
 * audio turns into loud noise, so the reading with the lower average level is
 * the right one.
 */
class ByteOrder {
  private be = 0;
  private le = 0;
  private frames = 0;
  decided: boolean | null = null;
  look(b64: string): void {
    if (this.decided !== null) return;
    const bytes = Buffer.from(b64, 'base64');
    for (let i = 0; i + 1 < bytes.length; i += 2) { this.be += Math.abs(bytes.readInt16BE(i)); this.le += Math.abs(bytes.readInt16LE(i)); }
    if (++this.frames >= 25) this.decided = this.be <= this.le;
  }
  get bigEndian(): boolean { return this.decided ?? this.be <= this.le; }
}

// --- One call -------------------------------------------------------------------

function runCall(ws: WebSocket, callId: string, token: string) {
  const startedAt = Date.now();
  let session: Session | null = null;
  let streamId = '';
  let rate = 16_000;
  let contentType = 'audio/x-l16';
  const history: { role: 'agent' | 'user'; text: string }[] = [];
  const usage = { stt_sec: 0, tts_chars: 0, llm_in: 0, llm_out: 0, llm_cached: 0, stream_sec: 0 };
  let vad: TurnDetector | null = null;
  const order = new ByteOrder();
  let turn: AbortController | null = null;
  let speakingUntil = 0;
  let checkpoint = 0;
  let ending = false;
  let closed = false;
  let lastHeardAt = Date.now();
  let nudged = false;
  let lastSorryAt = 0;
  const q = `call=${encodeURIComponent(callId)}&token=${encodeURIComponent(token)}`;

  const send = (o: unknown) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(o)); };
  const botSpeaking = () => Date.now() < speakingUntil;

  /** Plays samples on the call in 20 ms pieces, so a barge-in can cut it off quickly. */
  const play = (pcm: Pcm) => {
    for (const piece of chunkPcm(pcm, rate, 20)) {
      send({ event: 'playAudio', media: { contentType, sampleRate: rate, payload: pcmToBytes(piece).toString('base64') } });
    }
    const now = Date.now();
    speakingUntil = Math.max(speakingUntil, now) + durationMs(pcm.length, rate);
    send({ event: 'checkpoint', streamId, name: `s${++checkpoint}` });
  };

  const stopTalking = () => {
    if (!botSpeaking()) return;
    send({ event: 'clearAudio', streamId });
    speakingUntil = 0;
  };

  const voice = (lang: string) => process.env[`VOICE_TTS_SPEAKER_${lang.toUpperCase()}`] || VOICE[lang] || VOICE.English;

  const clock = () => {
    if (!session) return '';
    const used = (Date.now() - startedAt) / 60_000;
    const m = Math.round(used);
    if (used >= session.max_minutes) return `(Clock: ${m} of ${session.max_minutes} minutes used. Time is up: close the call now and write [END].)`;
    if (used >= session.max_minutes - 1) return `(Clock: ${m} of ${session.max_minutes} minutes used. Wrap up soon.)`;
    return `(Clock: ${m} of ${session.max_minutes} minutes used.)`;
  };

  const hangUpAfterSpeech = () => {
    ending = true;
    const wait = Math.max(0, speakingUntil - Date.now()) + 800;
    setTimeout(() => send({ event: 'stop', streamId }), wait);
  };

  /** One reply from the AI: think, and speak each sentence as soon as it is written. */
  const reply = async (userNote: string, fromCaller = false) => {
    if (!session || ending) return;
    turn?.abort();
    const ctrl = new AbortController();
    turn = ctrl;
    const s = session;
    const lang = s.language;
    const messages: ChatMessage[] = [
      { role: 'system', content: s.system },
      ...history.map((h): ChatMessage => ({ role: h.role === 'agent' ? 'assistant' : 'user', content: h.text })),
      { role: 'user', content: `${userNote}\n${clock()}` },
    ];
    if (fromCaller) history.push({ role: 'user', text: userNote });
    // The conversation must start with the caller: an opening line is folded into the instructions.
    while (messages.length > 1 && messages[1].role === 'assistant') {
      messages[0] = { ...messages[0], content: `${messages[0].content}\n\nYou already said: "${messages[1].content}"` };
      messages.splice(1, 1);
    }

    let chain = Promise.resolve();
    let spoke = 0;
    let ended = false;
    let buffer = '';
    const say = (text: string) => {
      spoke++;
      const audio = tts.synthesize(text, { language: LANG_CODE[lang] || 'en-IN', speaker: voice(lang), rate }, ctrl.signal);
      audio.catch(() => undefined);
      chain = chain.then(async () => {
        const pcm = await audio;
        if (ctrl.signal.aborted) return;
        usage.tts_chars += text.length;
        const last = history[history.length - 1];
        if (last?.role === 'agent') last.text += ` ${text}`; else history.push({ role: 'agent', text });
        play(pcm);
      });
    };
    const take = (final: boolean) => {
      const r = takeSentences(buffer, final);
      buffer = r.rest;
      if (r.ended) ended = true;
      r.sentences.forEach(say);
    };
    try {
      const used: TokenUsage[] = [];
      for await (const d of chat.stream(messages, ctrl.signal)) {
        if (d.usage) { used.push(d.usage); continue; }
        if (d.text) { buffer += d.text; take(false); }
      }
      take(true);
      for (const u of used) { usage.llm_in += u.input; usage.llm_out += u.output; usage.llm_cached += u.cached ?? 0; }
      if (!spoke) say(SORRY[lang] || SORRY.English);
      await chain;
    } catch (e) {
      if (ctrl.signal.aborted) return;
      log(callId, 'reply failed:', e instanceof Error ? e.message : e);
      if (!spoke) { say(SORRY[lang] || SORRY.English); await chain.catch(() => undefined); }
    }
    if (ctrl.signal.aborted) return;
    if (turn === ctrl) turn = null;
    const over = (Date.now() - startedAt) / 60_000 >= s.max_minutes + 2;
    if (over && !ended) { say(BYE[lang] || BYE.English); await chain.catch(() => undefined); ended = true; }
    if (ended) hangUpAfterSpeech();
    lastHeardAt = Date.now();
    nudged = false;
  };

  /** The caller finished saying something. */
  const heard = async (pcm: Pcm) => {
    if (!session || ending) return;
    lastHeardAt = Date.now();
    usage.stt_sec += pcm.length / rate;
    let text = '';
    try {
      const r = await stt.transcribe(pcm, rate, { language: LANG_CODE[session.language] || 'en-IN', hints: session.hints });
      text = r.text;
    } catch (e) {
      log(callId, 'speech-to-text failed:', e instanceof Error ? e.message : e);
    }
    log(callId, `utterance ${(pcm.length / rate).toFixed(1)}s level ${Math.round(rms(pcm))} noise ${Math.round(vad?.noise ?? 0)} -> "${text}"`);
    if (!text) {
      // Nothing clear: a short "sorry, again?" without asking the AI, at most once every 8 seconds.
      if (!turn && !botSpeaking() && Date.now() - lastSorryAt > 8_000) {
        lastSorryAt = Date.now();
        const lang = session.language;
        const line = SORRY[lang] || SORRY.English;
        tts.synthesize(line, { language: LANG_CODE[lang] || 'en-IN', speaker: voice(lang), rate })
          .then((a) => { usage.tts_chars += line.length; play(a); }).catch(() => undefined);
      }
      return;
    }
    log(callId, 'heard:', text);
    // If they spoke again before the AI answered, both parts are one message.
    const last = history[history.length - 1];
    if (last?.role === 'user' && turn) { history.pop(); text = `${last.text} ${text}`; }
    void reply(text, true);
  };

  const nudgeTimer = setInterval(() => {
    if (!session || ending || turn || botSpeaking() || vad?.speaking) return;
    if (Date.now() - Math.max(lastHeardAt, speakingUntil) < NUDGE_AFTER_MS) return;
    lastHeardAt = Date.now();
    if (nudged) { void reply('(The caller has said nothing again for a while. Say you will try them another time, say goodbye, and write [END].)'); return; }
    nudged = true;
    void reply('(The caller has said nothing for a while. Check briefly that they can hear you, and repeat or rephrase your last question.)');
  }, 1_000);

  ws.on('message', async (raw) => {
    let msg: { event?: string; start?: { streamId?: string; mediaFormat?: { encoding?: string; sampleRate?: number } }; media?: { payload?: string; track?: string } };
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.event === 'start') {
      streamId = msg.start?.streamId || '';
      rate = Number(msg.start?.mediaFormat?.sampleRate) || 16_000;
      contentType = msg.start?.mediaFormat?.encoding || 'audio/x-l16';
      vad = new TurnDetector({ rate, minSpeechMs: 400 });
      log(callId, 'stream started', rate, contentType);
      if (session) return; // a reconnect: carry on where we were
      const res = await app(`/api/phone/session?${q}`).catch(() => null);
      if (!res?.ok) { log(callId, 'no session', res?.status); send({ event: 'stop', streamId }); return; }
      session = await res.json() as Session;
      void reply('(The call has just been answered. Open the call now.)');
      return;
    }
    if (msg.event === 'media' && msg.media?.payload && vad) {
      const was = order.decided;
      order.look(msg.media.payload);
      if (was === null && order.decided !== null) log(callId, 'audio byte order:', order.decided ? 'big-endian' : 'little-endian');
      const frame = samplesFromWire(msg.media.payload, order.bigEndian);
      // While the AI talks, a caller needs a slightly longer run of speech to interrupt it.
      vad.startMsOverride = botSpeaking() ? 250 : null;
      for (const ev of vad.push(frame)) {
        if (ev.type === 'speech_start' && botSpeaking() && !ending) { stopTalking(); turn?.abort(); turn = null; }
        if (ev.type === 'speech_end') void heard(ev.pcm);
      }
    }
  });

  const finish = async () => {
    if (closed) return;
    closed = true;
    clearInterval(nudgeTimer);
    turn?.abort();
    const duration = (Date.now() - startedAt) / 1000;
    usage.stream_sec = Math.round(duration);
    log(callId, 'ended after', Math.round(duration), 's,', history.length, 'turns');
    if (!session) return;
    for (let i = 0; i < 3; i++) {
      const res = await app(`/api/phone/result?${q}`, { method: 'POST', body: JSON.stringify({ transcript: history, duration_sec: duration, usage }) }).catch(() => null);
      if (res?.ok) return;
      await new Promise((r) => setTimeout(r, 2_000 * (i + 1)));
    }
    log(callId, 'could not post the result');
  };
  ws.on('close', () => void finish());
  ws.on('error', () => void finish());
}

// --- Server -----------------------------------------------------------------------

const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  res.writeHead(404); res.end();
});
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', 'http://x');
  const callId = url.searchParams.get('call') || '';
  const token = url.searchParams.get('token') || '';
  if (url.pathname !== '/ws' || !callId || !token) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => runCall(ws, callId, token));
});
server.listen(PORT, () => console.log(`voice server on ${PORT}, app ${APP_URL}${KEY ? '' : ' (NO SARVAM KEY)'}`));
