// Pretend app + pretend Vobiz, for testing the voice server locally.
// Usage: node smoke-test.mjs <folder with a0.wav a1.wav a2.wav: 16 kHz mono caller answers>
import http from 'node:http';
import { WebSocket } from 'ws';
let result = null;
const app = http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/phone/session')) {
    res.end(JSON.stringify({ language: 'English', max_minutes: 4, hints: ['Priya', 'Sunrise School'], system: `You are Asha, calling on behalf of Sunrise School through Edcruiter. Short screening call with Priya, who applied for Maths teacher.
Speak English (Indian English). Phone call: plain short sentences, at most two then ONE question.
Start: Hello Priya, this is Asha calling from Sunrise School about your Maths teacher application.
Then ask if this is a good time to talk for about 4 minutes.
Ask these 2 questions in order:
1. Do you have a B.Ed?
2. What is your notice period?
Ending: thank them, say the school team will get back, then write [END].` }));
    return;
  }
  if (req.url.startsWith('/api/phone/result')) {
    let b = ''; for await (const c of req) b += c; result = JSON.parse(b); res.end('{"ok":true}'); return;
  }
  res.writeHead(404); res.end();
}).listen(4011);

import fs from 'node:fs';
function clip(file) {
  let buf = fs.readFileSync(file).subarray(44);
  const be = Buffer.alloc(buf.length); for (let i = 0; i + 1 < buf.length; i += 2) be.writeInt16BE(buf.readInt16LE(i), i);
  return be;
}
const silence = Buffer.alloc(640);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function stream(ws, audio) {
  for (let i = 0; i < audio.length; i += 640) { ws.send(JSON.stringify({ event: 'media', media: { track: 'inbound', payload: audio.subarray(i, i + 640).toString('base64') } })); await sleep(20); }
}
async function quiet(ws, ms) { for (let t = 0; t < ms; t += 20) { ws.send(JSON.stringify({ event: 'media', media: { payload: silence.toString('base64') } })); await sleep(20); } }

const t0 = Date.now();
const ws = new WebSocket('ws://localhost:4012/ws?call=c1&token=t1');
let played = 0, firstAudioAt = 0, checkpoints = 0;
ws.on('message', (m) => { const j = JSON.parse(m); if (j.event === 'playAudio') { played++; firstAudioAt ||= Date.now(); } if (j.event === 'checkpoint') checkpoints++; if (j.event === 'stop') console.log('AI hung up'); });
await new Promise((r) => ws.on('open', r));
ws.send(JSON.stringify({ event: 'start', start: { streamId: 's1', callId: 'c1', mediaFormat: { encoding: 'audio/x-l16', sampleRate: 16000 } } }));
const dir = process.argv[2];
const answers = [0, 1, 2].map((i) => clip(dir + '/a' + i + '.wav'));
await quiet(ws, 9000);
console.log('first AI audio after', firstAudioAt ? firstAudioAt - t0 : 'none', 'ms; chunks', played);
for (const a of answers) { await stream(ws, a); await quiet(ws, 8000); }
await quiet(ws, 4000);
ws.close();
await sleep(3000);
console.log(JSON.stringify(result, null, 1));
process.exit(0);
