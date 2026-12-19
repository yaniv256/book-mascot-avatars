// Known answer: when the voice API answers 503 alignment_unavailable (its alignment worker is down), /speak must still return the
// voice (200, words: null, align_unavailable set, no alignment cost) so the page can time the mouth from the text. Before this,
// any alignment failure failed the whole request (502 'voice unavailable', no sound). Fakes: token exchange, voice API, DeepInfra.
// Run: node tests/align-unavailable.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import assert from 'node:assert';
const wav = Buffer.alloc(44 + 4800); wav.write('RIFF', 0); wav.write('WAVE', 8); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
let down = true;
const fake = createServer(async (req, res) => {
  for await (const _ of req);
  const j = (c, o, h = {}) => { res.writeHead(c, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
  if (req.url === '/api/v1/token') return j(200, { token: 'tok', expires_at: new Date(Date.now() + 300000).toISOString(), base_url: 'http://127.0.0.1:18921', path: '/v1/audio/alignments', model: 'forced-aligner' });
  if (req.url === '/v1/audio/alignments') return down ? j(503, { error: 'alignment_unavailable', reason: 'no_worker' }, { 'retry-after': '30' })
    : j(200, { words: [{ word: 'hi', start: 0, end: 0.2, phonemes: [] }], cost_usd: 3.3e-5 });
  if (req.url === '/v1/voices') return j(200, { voices: [{ name: 'bounce-avatar-voice', voice_id: 'v1' }] });
  if (req.url === '/v1/openai/audio/speech') { res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(wav); }
  j(404, {});
}).listen(18921);
const env = { ...process.env, BOUNCE_PORT: '18922', BOUNCE_VOICE: 'hosted', B3_API_URL: 'http://127.0.0.1:18921', B3_API_SECRET: 'x', DEEPINFRA_API_KEY: 'x', DEEPINFRA_URL: 'http://127.0.0.1:18921' };
const srv = spawn('node', ['server/bounce-voice.mjs'], { env, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const speak = () => fetch('http://127.0.0.1:18922/speak?via=api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"text":"hi"}' }).then(async (r) => [r.status, await r.json()]);
try {
  let [c, d] = await speak();
  assert.equal(c, 200, 'voice still served while alignment is down: ' + JSON.stringify(d).slice(0, 200));
  assert.ok(d.wav && d.words === null && /503/.test(d.align_unavailable), 'words null, reason given');
  assert.equal(d.cost.align_cents, 0, 'no alignment charge');
  down = false;
  [c, d] = await speak();
  assert.equal(c, 200); assert.equal(d.words.length, 1, 'aligned again once the worker is back'); assert.ok(!d.align_unavailable);
  console.log('PASS align-unavailable: 503 -> voice without timings (no charge); back up -> aligned');
} finally { srv.kill(); fake.close(); }
