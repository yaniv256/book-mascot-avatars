// The voice-id caches go to the state directory, never next to the code. Under systemd the code directory is read-only, so the old
// caches (server/.voice-id, server/.voice-ids/) failed with EROFS and every hosted /speak failed (b3dev, 2026-12; hotfixed by hand).
// Order: BOUNCE_STATE_DIR, then systemd's STATE_DIRECTORY (first path if colon-separated), then server/ in the checkout (local dev).
// Each case runs a copy of server/bounce-voice.mjs from a temp ROOT against a fake DeepInfra + Babel3 on 127.0.0.1.
// Run: node tests/state-dir.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, chmodSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert';
const repo = new URL('..', import.meta.url).pathname;
const prof = 'b3-avatar-professor-cb4dd657-x2';
const wav = Buffer.alloc(44 + 4800); wav.write('RIFF', 0); wav.write('WAVE', 8); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
const fake = createServer(async (req, res) => {
  for await (const _ of req);
  const j = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/api/v1/token') return j(200, { token: 't', expires_at: new Date(Date.now() + 300000).toISOString(), base_url: 'http://127.0.0.1:18931', path: '/v1/audio/alignments', model: 'forced-aligner' });
  if (req.url === '/v1/audio/alignments') return j(200, { words: [{ word: 'hi', start: 0, end: 0.2, phonemes: [] }], cost_usd: 3e-5 });
  if (req.url === '/v1/voices') return j(200, { voices: [{ name: 'bounce-avatar-voice', voice_id: 'v-bounce' }, { name: prof, voice_id: 'id-prof' }] });
  if (req.url === '/v1/openai/audio/speech') { res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(wav); }
  j(404, {});
}).listen(18931);

const tmp = mkdtempSync(join(tmpdir(), 'bounce-state-'));
function makeRoot(name, readOnly) {   // a checkout with only what the hosted path reads: the server and voice.wav
  const root = join(tmp, name); mkdirSync(join(root, 'server'), { recursive: true });
  copyFileSync(join(repo, 'server/bounce-voice.mjs'), join(root, 'server/bounce-voice.mjs')); copyFileSync(join(repo, 'bounce', 'voice.wav'), join(root, 'voice.wav'));
  if (readOnly) { chmodSync(join(root, 'server'), 0o555); chmodSync(root, 0o555); }
  return root;
}
const list = (d) => readdirSync(d, { recursive: true }).sort();
async function run(root, port, extra) {
  const env = { ...process.env, BOUNCE_PORT: String(port), BOUNCE_VOICE: 'hosted', BOUNCE_PER_MINUTE: '100', B3_API_URL: 'http://127.0.0.1:18931', B3_API_SECRET: 'x',
    DEEPINFRA_API_KEY: 'x', DEEPINFRA_URL: 'http://127.0.0.1:18931', ...extra };
  for (const k of ['BOUNCE_STATE_DIR', 'STATE_DIRECTORY']) if (!(k in extra)) delete env[k];
  const srv = spawn('node', [join(root, 'server/bounce-voice.mjs')], { env, stdio: 'inherit', cwd: tmp });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const speak = (o) => fetch(`http://127.0.0.1:${port}/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) }).then(async (r) => [r.status, await r.json().catch(() => ({}))]);
    let [c, d] = await speak({ text: 'hi' }); assert.equal(c, 200, 'default (bounce) voice: ' + JSON.stringify(d));
    [c, d] = await speak({ text: 'hi', voice: 'professor' }); assert.equal(c, 200, 'professor voice: ' + JSON.stringify(d));
  } finally { srv.kill(); }
}
try {
  // 1. systemd: read-only code, StateDirectory= given (two paths: the first one is used)
  let root = makeRoot('ro', true); const before = list(root), st = join(tmp, 'state'), other = join(tmp, 'other');
  await run(root, 18932, { STATE_DIRECTORY: st + ':' + other });
  assert.equal(readFileSync(join(st, '.voice-id'), 'utf8'), 'v-bounce'); assert.equal(readFileSync(join(st, '.voice-ids', prof), 'utf8'), 'id-prof');
  assert.ok(!existsSync(other), 'only the first STATE_DIRECTORY path is used'); assert.deepEqual(list(root), before, 'nothing written under ROOT');

  // 2. BOUNCE_STATE_DIR wins over STATE_DIRECTORY, and is created if missing
  const mine = join(tmp, 'mine', 'deep'), st2 = join(tmp, 'state2');
  await run(root, 18933, { BOUNCE_STATE_DIR: mine, STATE_DIRECTORY: st2 });
  assert.equal(readFileSync(join(mine, '.voice-id'), 'utf8'), 'v-bounce'); assert.equal(readFileSync(join(mine, '.voice-ids', prof), 'utf8'), 'id-prof');
  assert.ok(!existsSync(st2), 'STATE_DIRECTORY unused when BOUNCE_STATE_DIR is set'); assert.deepEqual(list(root), before, 'nothing written under ROOT');

  // 3. local dev: no state dir in the environment, writable checkout -> the old place, server/
  root = makeRoot('dev', false);
  await run(root, 18934, {});
  assert.equal(readFileSync(join(root, 'server/.voice-id'), 'utf8'), 'v-bounce'); assert.equal(readFileSync(join(root, 'server/.voice-ids', prof), 'utf8'), 'id-prof');
  console.log('PASS state-dir: caches in STATE_DIRECTORY (first path) with read-only code, BOUNCE_STATE_DIR wins, server/ for local dev; nothing written under a read-only ROOT');
} finally {
  fake.close();
  for (const d of ['ro', 'ro/server']) { try { chmodSync(join(tmp, d), 0o755); } catch {} }
  rmSync(tmp, { recursive: true, force: true });
}
