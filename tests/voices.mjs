// Per-avatar voices: POST /speak {text, voice}. Fakes: Babel3 (token, aligner) and DeepInfra.
// Checks: the table in the server equals server/voices.json; the default voice is unchanged; a known voice resolves its DeepInfra id by
// name once, then uses its cache; an unknown voice is 400; a voice not registered in the account is 503 with no speech call; a speech call
// that fails upstream (DeepInfra 'inference error') is 503 voice_unavailable; the server
// never registers anything; DeepInfra only ever sees mapped voice ids.
// Run: node tests/voices.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { rmSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert';
const root = new URL('..', import.meta.url).pathname, ids = root + 'server/.voice-ids';
const wav = Buffer.alloc(44 + 4800); wav.write('RIFF', 0); wav.write('WAVE', 8); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
const pinned = JSON.parse(readFileSync(root + 'server/voices.json', 'utf8'));
const inServer = JSON.parse(/\.voices : (\{.*\});/.exec(readFileSync(root + 'server/bounce-voice.mjs', 'utf8'))[1]);
assert.deepEqual(inServer, Object.fromEntries(Object.entries(pinned.voices).map(([k, v]) => [k, { sample_sha256: v.sample_sha256, deepinfra_name: v.deepinfra_name, ...(v.reference ? { reference: v.reference } : {}) }])), 'server table == voices.json');
assert.equal(Object.keys(inServer).length, 14);
assert.equal(createHash('sha256').update(readFileSync(root + 'bounce/voice.wav')).digest('hex'), inServer.bounce.sample_sha256, 'voice.wav is the pinned bounce sample');
for (const [v, e] of Object.entries(inServer)) if (v !== 'bounce') assert.equal(e.deepinfra_name, `b3-avatar-${v}-${e.sample_sha256.slice(0, 8)}` + (e.reference ? '-x2' : ''));
for (const v of ['professor', 'singer', 'listener', 'editor']) assert.match(inServer[v].reference || '', /x2/, v + ' uses the doubled sample (under 5 s)');

const prof = inServer.professor.deepinfra_name;
let speech = [], adds = 0, lists = 0;
const registered = new Map([['bounce-avatar-voice', 'v-bounce'], [prof, 'id-prof'], [inServer.bailey.deepinfra_name, 'id-bailey'], [inServer.botanist.deepinfra_name, 'id-bot']]);
const fake = createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks);
  const j = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/api/v1/token') return j(200, { token: 't', expires_at: new Date(Date.now() + 300000).toISOString(), base_url: 'http://127.0.0.1:18921', path: '/v1/audio/alignments', model: 'forced-aligner' });
  if (req.url === '/v1/audio/alignments') return j(200, { words: [{ word: 'hi', start: 0, end: 0.2, phonemes: [] }], cost_usd: 3e-5 });
  if (req.url === '/v1/voices') { lists++; return j(200, { voices: [...registered].map(([name, voice_id]) => ({ name, voice_id })) }); }
  if (req.url === '/v1/voices/add') { adds++; return j(200, { voice_id: 'added' }); }
  if (req.url === '/v1/openai/audio/speech') { const sv = JSON.parse(body).voice; speech.push(sv); if (sv === 'id-bot') return j(500, { detail: { error: 'inference error' } }); res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(wav); }
  j(404, {});
}).listen(18921);
rmSync(ids, { recursive: true, force: true }); rmSync(root + 'server/.voice-id', { force: true });   // the other tests leave a cached bounce id
const env = { ...process.env, BOUNCE_PORT: '18922', BOUNCE_VOICE: 'hosted', BOUNCE_PER_MINUTE: '100', B3_API_URL: 'http://127.0.0.1:18921', B3_API_SECRET: 'x', DEEPINFRA_API_KEY: 'x', DEEPINFRA_URL: 'http://127.0.0.1:18921' };
const srv = spawn('node', ['server/bounce-voice.mjs'], { env, stdio: 'inherit', cwd: root });
await new Promise((r) => setTimeout(r, 800));
const speak = (o) => fetch('http://127.0.0.1:18922/speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) }).then(async (r) => [r.status, await r.json()]);
try {
  let [c, d] = await speak({ text: 'hi' }); assert.equal(c, 200); assert.equal(d.voice, 'bounce'); assert.equal(speech.at(-1), 'v-bounce', 'default voice unchanged');
  [c, d] = await speak({ text: 'hi', voice: 'bounce' }); assert.equal(c, 200); assert.equal(speech.at(-1), 'v-bounce');

  const l0 = lists;
  [c, d] = await speak({ text: 'hi', voice: 'professor' }); assert.equal(c, 200, JSON.stringify(d)); assert.equal(d.voice, 'professor'); assert.equal(speech.at(-1), 'id-prof');
  assert.equal(readFileSync(ids + '/' + prof, 'utf8'), 'id-prof'); assert.equal(lists, l0 + 1, 'resolved by name once');
  [c] = await speak({ text: 'hi', voice: 'professor' }); assert.equal(c, 200); assert.equal(speech.at(-1), 'id-prof'); assert.equal(lists, l0 + 1, 'then the cache');

  [c, d] = await speak({ text: 'A dam makes a wetland.', voice: 'bailey' }); assert.equal(c, 200); assert.equal(d.voice, 'bailey'); assert.equal(speech.at(-1), 'id-bailey');
  assert.equal(createHash('sha256').update(readFileSync(root + 'bailey/voice.wav')).digest('hex'), inServer.bailey.sample_sha256);

  const before = speech.length;
  [c, d] = await speak({ text: 'hi', voice: 'poet' }); assert.equal(c, 503); assert.equal(d.error, 'voice_unavailable');
  assert.equal(speech.length, before, 'no speech call when the voice is not registered'); assert.ok(!existsSync(ids + '/' + inServer.poet.deepinfra_name));

  [c, d] = await speak({ text: 'hi', voice: 'botanist' }); assert.equal(c, 503, 'upstream inference error -> 503, not a 502 Cloudflare would swallow'); assert.equal(d.error, 'voice_unavailable');
  assert.equal(speech.at(-1), 'id-bot', 'its own voice was tried, nothing substituted');
  for (const v of ['nobody', '__proto__', 'constructor', prof, 'PROFESSOR', 7]) { [c, d] = await speak({ text: 'hi', voice: v }); assert.equal(c, 400, String(v)); assert.equal(d.error, 'unknown_voice'); }
  assert.equal(adds, 0, 'the server never registers a voice');
  for (const v of speech) assert.ok(v === 'v-bounce' || v === 'id-prof' || v === 'id-bot' || v === 'id-bailey', 'only mapped ids reach DeepInfra: ' + v);
  console.log('PASS voices: table pinned; default unchanged; name resolved once then cached; unregistered 503 without speech; upstream speech failure 503; unknown 400; never registers');
} finally { srv.kill(); fake.close(); rmSync(ids, { recursive: true, force: true }); rmSync(root + 'server/.voice-id', { force: true }); }
