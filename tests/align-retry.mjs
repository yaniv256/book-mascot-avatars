// Known answer: after the voice API restarts it answers 401 unknown_token for the cached token; the server must mint a new token and
// succeed on the retry (it failed every request instead, 2026-12-18). Fakes: Babel3 token exchange, voice API, DeepInfra.
// Run: node tests/align-retry.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import assert from 'node:assert';
const wav = Buffer.alloc(44 + 4800); wav.write('RIFF', 0); wav.write('WAVE', 8); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
let minted = 0, aligns = 0, restarted = false;
const fake = createServer(async (req, res) => {
  for await (const _ of req);
  const j = (c, o, h = {}) => { res.writeHead(c, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
  if (req.url === '/api/v1/token') { minted++; return j(200, { token: 'tok' + minted, expires_at: new Date(Date.now() + 300000).toISOString(), base_url: 'http://127.0.0.1:18911', path: '/v1/audio/alignments', model: 'forced-aligner' }); }
  if (req.url === '/v1/audio/alignments') { aligns++; const auth = req.headers.authorization;
    if (restarted && auth === 'Bearer tok1') return j(401, { error: { code: 'unknown_token' } });
    return j(200, { words: [{ word: 'hi', start: 0, end: 0.2, phonemes: [] }], cost_usd: 3.3e-5 }); }
  if (req.url === '/v1/voices') return j(200, { voices: [{ name: 'bounce-avatar-voice', voice_id: 'v1' }] });
  if (req.url === '/v1/openai/audio/speech') { res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(wav); }
  j(404, {});
}).listen(18911);
const env = { ...process.env, BOUNCE_PORT: '18912', BOUNCE_VOICE: 'hosted', B3_API_URL: 'http://127.0.0.1:18911', B3_API_SECRET: 'x', DEEPINFRA_API_KEY: 'x', DEEPINFRA_URL: 'http://127.0.0.1:18911' };
const srv = spawn('node', ['server/bounce-voice.mjs'], { env, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 800));
const speak = () => fetch('http://127.0.0.1:18912/speak?via=api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"text":"hi"}' }).then(async (r) => [r.status, await r.json()]);
try {
  let [c, d] = await speak(); assert.equal(c, 200, 'first speak'); assert.equal(minted, 1);
  assert.equal(d.cost.align_measured, true, 'reported cost used');
  restarted = true;                                   // the voice API forgets tok1
  [c, d] = await speak(); assert.equal(c, 200, 'speak after voice API restart: ' + JSON.stringify(d)); assert.equal(minted, 2, 'minted a new token');
  console.log('PASS align-retry: 401 unknown_token -> new token -> 200; reported cost used');
} finally { srv.kill(); fake.close(); }
