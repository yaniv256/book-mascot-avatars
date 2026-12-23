// bounce-voice.mjs: Bounce's voice for a plain web page. POST /speak {text, voice?} -> {wav (base64), sampleRate, words: [{text, startMs, endMs, phonemes}]}
// The page plays the wav and sends the words to frame.html as its timeline (see ../host.html). Node 20+, no dependencies.
//
// Two ways to make the speech, chosen by BOUNCE_VOICE in .env (see .env.example):
//   hosted  speech from DeepInfra (Chatterbox Turbo, cloned from ../voice.wav once, the voice id cached in .voice-id in the state dir: stateDir()),
//           word and phoneme times from the Babel3 voice API's aligner (/v1/audio/alignments).
//   local   a speech server on this machine that answers both at once (once.js service/bounce_voice_server.py: Chatterbox Turbo
//           on a GPU + the forced aligner), at BOUNCE_LOCAL_URL.
// A third way, on the visitor's own device (Chatterbox Turbo ONNX + a wasm aligner in the browser), needs no server: see README.
//
//   node server/bounce-voice.mjs            serves the repo's page and /speak on BOUNCE_PORT (default 8787)
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, createReadStream, statSync, mkdirSync } from 'node:fs';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
function loadEnv(p) { if (!existsSync(p)) return; for (const l of readFileSync(p, 'utf8').split('\n')) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(l); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } }
loadEnv(join(ROOT, 'server', '.env'));
const E = process.env, MODE = E.BOUNCE_VOICE || 'hosted', PORT = Number(E.BOUNCE_PORT || 8787), MAX_CHARS = Number(E.BOUNCE_MAX_CHARS || 400);
const need = (k) => { if (!E[k]) throw new Error(`${k} is not set (server/.env)`); return E[k]; };

// Where the voice-id caches live: BOUNCE_STATE_DIR, else systemd's StateDirectory= (STATE_DIRECTORY, first path if several), else
// server/ in the checkout (local dev). Under systemd the code directory is read-only, so writing next to the code fails with EROFS.
function stateDir() {
  const d = E.BOUNCE_STATE_DIR || (E.STATE_DIRECTORY || '').split(':')[0] || join(ROOT, 'server');
  mkdirSync(d, { recursive: true }); return d;
}
// ---- hosted: DeepInfra speech + Babel3 alignment
async function deepinfraVoiceId() {
  const cache = join(stateDir(), '.voice-id'); if (existsSync(cache)) return readFileSync(cache, 'utf8').trim();
  const auth = { authorization: 'Bearer ' + need('DEEPINFRA_API_KEY') }, NAME = 'bounce-avatar-voice';
  // reuse the voice if this account already registered it (a restart without the cache must not register a second copy)
  const known = await fetch((E.DEEPINFRA_URL || 'https://api.deepinfra.com') + '/v1/voices', { headers: auth }).then((r) => r.ok ? r.json() : {}).catch(() => ({}));
  const hit = (known.voices || []).find((v) => v.name === NAME); if (hit && hit.voice_id) { writeFileSync(cache, hit.voice_id); return hit.voice_id; }
  const fd = new FormData(); fd.append('files', new Blob([readFileSync(join(ROOT, 'voice.wav'))], { type: 'audio/wav' }), 'voice.wav');   // field is 'files' (422 with 'audio')
  fd.append('name', NAME); fd.append('description', "Bounce (Dan McCreary's mascot), from the bounce-avatar repo");
  const r = await fetch((E.DEEPINFRA_URL || 'https://api.deepinfra.com') + '/v1/voices/add', { method: 'POST', headers: { authorization: 'Bearer ' + need('DEEPINFRA_API_KEY') }, body: fd });
  const d = await r.json(); if (!r.ok || !d.voice_id) throw new Error('deepinfra voice add: ' + r.status + ' ' + JSON.stringify(d).slice(0, 200));
  writeFileSync(cache, d.voice_id); return d.voice_id;
}
// ---- per-avatar voices (the Babel3 avatar standard: each avatar speaks in its own voice). server/voices.json pins the Babel3 avatar
// voices (library release 168): avatar id, sample sha256 and the DeepInfra voice name the sample was registered under, offline, by
// tools/register-voices.mjs. This server never downloads or registers a sample: it finds the id by that exact name in the account.
// The request's voice is only a key into the table. The deploy installs only this file, so the table is copied here (tests/voices.mjs
// checks it equals server/voices.json); BOUNCE_VOICES_FILE lets an operator (and the tests) use another file of the same shape.
const VOICES = E.BOUNCE_VOICES_FILE ? JSON.parse(readFileSync(E.BOUNCE_VOICES_FILE, 'utf8')).voices : {"botanist":{"sample_sha256":"c9563563d9031b142331390c4c835df81abc12463b992db564103c1edfb752cb","deepinfra_name":"b3-avatar-botanist-c9563563"},"bounce":{"sample_sha256":"d18844d012f7d4d3e584616f46d221dbb90ffecb60968250d530dc1c1197c502","deepinfra_name":"bounce-avatar-voice"},"comedian":{"sample_sha256":"b275d65fe039c239a8efa325125e831d2184c3a1f35fb7271d5a990cc7c45f49","deepinfra_name":"b3-avatar-comedian-b275d65f"},"editor":{"sample_sha256":"f33e42b7b91f0c7e305ef193be0c34ac2288fd232741dec22d807949e9854a94","deepinfra_name":"b3-avatar-editor-f33e42b7-x2","reference":"sample x2 (0.25 s gap): DeepInfra chatterbox-turbo fails on references under 5 s"},"firefighter":{"sample_sha256":"f953721f4fd90787aec97c3ff380e3e96a920f24356455e4ec9cbecc011ea309","deepinfra_name":"b3-avatar-firefighter-f953721f"},"gamedev":{"sample_sha256":"65405de9e7a07f7184a8d6ac63316dc0991419c97f7cae81143faffa57c9ccb6","deepinfra_name":"b3-avatar-gamedev-65405de9"},"listener":{"sample_sha256":"1edcd37b906af91d0001774101db77d77598eef50f9335b758ad04d3450a3c40","deepinfra_name":"b3-avatar-listener-1edcd37b-x2","reference":"sample x2 (0.25 s gap): DeepInfra chatterbox-turbo fails on references under 5 s"},"mathematician":{"sample_sha256":"b95a2d2977e553886bbbe4a09f7119b15895e1d059eefedb023e248cf2765322","deepinfra_name":"b3-avatar-mathematician-b95a2d29"},"philosopher":{"sample_sha256":"bd7d45e83df722789016e3570e958901606ab5b4fe3a5a52ae7f9ac3efb53823","deepinfra_name":"b3-avatar-philosopher-bd7d45e8"},"poet":{"sample_sha256":"7296d7f092ae903b8389cf79221e72ecd8c5f87e3a4f3a6e3312465cc807ca58","deepinfra_name":"b3-avatar-poet-7296d7f0"},"professor":{"sample_sha256":"cb4dd657540b462a7f93a295194c541a3827f8b54c5a9a2ae9a72342bdd4b210","deepinfra_name":"b3-avatar-professor-cb4dd657-x2","reference":"sample x2 (0.25 s gap): DeepInfra chatterbox-turbo fails on references under 5 s"},"singer":{"sample_sha256":"8e06212a19b6b9eebfcf83f1e9f67c1ad9fb088d7b4f7b318670fd7941b4c054","deepinfra_name":"b3-avatar-singer-8e06212a-x2","reference":"sample x2 (0.25 s gap): DeepInfra chatterbox-turbo fails on references under 5 s"},"violinist":{"sample_sha256":"9be320f3ad9c8597efaf0fdee9658ec6e448ef88de986481f528c42235c4ec8b","deepinfra_name":"b3-avatar-violinist-9be320f3"},"bailey":{"sample_sha256":"7d5269799f942363d3f8bcb55fc7ed59d4fba906bc240e5c35b5a59e22cfa5b4","deepinfra_name":"b3-avatar-bailey-7d526979"}};
const pending = new Map();
function voiceUnavailable(why) { const e = new Error('voice unavailable: ' + why); e.code = 503; return e; }
async function avatarVoiceId(name) {
  const dir = join(stateDir(), '.voice-ids'), cache = join(dir, name);
  if (existsSync(cache)) return readFileSync(cache, 'utf8').trim();
  const r = await fetch((E.DEEPINFRA_URL || 'https://api.deepinfra.com') + '/v1/voices', { headers: { authorization: 'Bearer ' + need('DEEPINFRA_API_KEY') } });
  if (!r.ok) throw voiceUnavailable('deepinfra voices: ' + r.status);
  const hit = ((await r.json()).voices || []).find((v) => v.name === name);
  if (!hit || !hit.voice_id) throw voiceUnavailable(name + ' is not registered in this DeepInfra account (tools/register-voices.mjs)');
  mkdirSync(dir, { recursive: true }); writeFileSync(cache, hit.voice_id); return hit.voice_id;
}
function voiceId(voice) {
  if (voice === 'bounce') return deepinfraVoiceId();
  const name = VOICES[voice].deepinfra_name;
  if (!pending.has(name)) pending.set(name, avatarVoiceId(name).finally(() => pending.delete(name)));
  return pending.get(name);
}
async function hostedSpeech(text, name = 'bounce') {
  const voice = await voiceId(name);   // only ids from DeepInfra or our own caches reach the speech call, never the request's string
  const r = await fetch((E.DEEPINFRA_URL || 'https://api.deepinfra.com') + '/v1/openai/audio/speech', { method: 'POST', headers: { authorization: 'Bearer ' + need('DEEPINFRA_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'ResembleAI/chatterbox-turbo', input: text, voice, response_format: 'wav' }) });
  if (!r.ok) {   // an upstream failure for a known voice (e.g. DeepInfra 'inference error'): 503 voice_unavailable so the page can caption it;
    const detail = 'deepinfra speech (' + name + '): ' + r.status + ' ' + (await r.text()).slice(0, 200);   // a 502 here would reach Cloudflare and lose its body
    if (r.status >= 400) throw voiceUnavailable(detail);
    throw new Error(detail);
  }
  return Buffer.from(await r.arrayBuffer());
}
// Babel3 API secret (b3sk_...; contract: Babel3 open-source/docs/api-secrets.md: POST /api/v1/token -> {token, expires_at, base_url, path, model}): exchanged for a short-lived scoped
// voice-api token, reused until 30 s before it expires. Kept in this one function so the exchange can change without touching the rest.
let tok = null, lastAlignUsd;
async function babel3Token() {
  if (tok && Date.now() < tok.until) return tok;
  const r = await fetch((E.B3_API_URL || 'https://babel3.com') + '/api/v1/token', { method: 'POST', headers: { authorization: 'Bearer ' + need('B3_API_SECRET'), 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'voice:alignments' }) });
  const d = await r.json().catch(() => ({})); if (!r.ok || !d.token) throw new Error('babel3 token: ' + r.status + ' ' + (d.error?.code || d.error || d.code || ''));   // 401 invalid_secret/secret_revoked, 402 insufficient_credits/secret_spending_limit, 429, 503 api_secrets_disabled
  tok = { token: d.token, url: (E.B3_VOICE_API_URL || d.base_url || 'https://voice-api.babel3.com').replace(/\/$/, ''), path: d.path || '/v1/audio/alignments', model: d.model || 'forced-aligner', until: new Date(d.expires_at).getTime() - 30000 };
  return tok;
}
async function babel3Align(wav, text, retried) {
  const t = await babel3Token();
  const fd = new FormData(); fd.append('model', t.model); fd.append('text', text); fd.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  const r = await fetch(t.url + t.path, { method: 'POST', headers: { authorization: 'Bearer ' + t.token }, body: fd });
  const d = await r.json().catch(() => ({}));
  // a voice API restart forgets the tokens it minted (401 unknown_token): mint a new one and try once more
  if (r.status === 401 && !retried) { tok = null; return babel3Align(wav, text, true); }
  if (!r.ok) throw new Error('babel3 align: ' + r.status + ' ' + JSON.stringify(d).slice(0, 200));
  // seconds -> ms, the shape frame.html reads: {text, startMs, endMs, phonemes: [{p, startMs, endMs}]}
  const ms = (s) => Math.round(s * 1000);
  lastAlignUsd = typeof d.cost_usd === 'number' ? d.cost_usd : (Number(r.headers.get('x-b3-cost-usd')) || undefined);
  return (d.words || []).map((w) => ({ text: w.word ?? w.text, startMs: ms(w.start), endMs: ms(w.end),
    phonemes: (w.phonemes || []).map((p) => ({ p: p.p ?? p.phoneme, startMs: ms(p.start), endMs: ms(p.end) })) }));
}
// ---- local: one call does both
async function localSpeak(text) {
  const r = await fetch((E.BOUNCE_LOCAL_URL || 'http://127.0.0.1:18790') + '/speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  const d = await r.json(); if (!r.ok || d.error) throw new Error('local voice: ' + (d.error || r.status));
  return { wav: d.wav, sampleRate: d.sampleRate, words: d.words };
}
// The page names the source it wants (?via=api|host); BOUNCE_SOURCES lists the ones this server offers (default: its BOUNCE_VOICE).
const SOURCES = (E.BOUNCE_SOURCES || (MODE === 'local' ? 'host' : 'api')).split(',').map((x) => x.trim());
// Why a source is off on this site, shown on the page: BOUNCE_OFF_<SOURCE>="reason" (e.g. BOUNCE_OFF_HOST="this server has no GPU").
const OFF = Object.fromEntries(['api', 'host', 'device'].filter((k) => !SOURCES.includes(k) && E['BOUNCE_OFF_' + k.toUpperCase()]).map((k) => [k, E['BOUNCE_OFF_' + k.toUpperCase()]]));
// What one API generation cost, in US cents, from the published prices (computed, not read back from a bill):
// speech: DeepInfra Chatterbox Turbo, $1 per million characters (DEEPINFRA_USD_PER_CHAR to override);
// alignment: Babel3 charges the aligner's MEASURED CPU time x $0.0752/h per 2 vCPUs x3, plus a 10% markup. Measured: a 9.04 s clip took
// 1.06 CPU-s, so the estimate is 0.2 CPU-s per call + 0.12 per audio second (Babel3, 2026-12-18). When the voice API reports the job's
// own charge (cost_usd), that number is used instead.
function cost(text, seconds, alignUsdReported) {
  const speechUsd = text.length * Number(E.DEEPINFRA_USD_PER_CHAR || 1e-6);
  const alignUsd = typeof alignUsdReported === 'number' ? alignUsdReported * 1.1 : (0.2 + 0.12 * seconds) * (0.0752 / 3600 / 2) * 3 * 1.1;
  const c = (usd) => Number((usd * 100).toPrecision(3));
  return { speech_cents: c(speechUsd), align_cents: c(alignUsd), total_cents: c(speechUsd + alignUsd), chars: text.length, audio_seconds: Number(seconds.toFixed(2)), align_measured: typeof alignUsdReported === 'number' };
}
async function speak(text, via, voice = 'bounce') {
  via = via || (MODE === 'local' ? 'host' : 'api');
  if (!SOURCES.includes(via)) { const e = new Error('source ' + via + ' not offered here'); e.code = 409; throw e; }
  if (via === 'host') { if (voice !== 'bounce') { const e = new Error('the local source speaks only bounce'); e.code = 409; throw e; } return localSpeak(text); }
  const wav = await hostedSpeech(text, voice);
  // Alignment can be unavailable (the voice API answers 503 alignment_unavailable when its worker is down): the voice
  // still plays, and the page times the mouth from the text instead (words: null, align_unavailable says why).
  let words = null, alignWhy = null;
  try { words = await babel3Align(wav, text); } catch (e) { alignWhy = e.message; lastAlignUsd = 0; console.error(e.message); }
  const seconds = (wav.length - 44) / (wav.readUInt32LE(28) || 48000);   // PCM bytes / byte rate
  return { wav: wav.toString('base64'), sampleRate: wav.readUInt32LE(24), words, ...(alignWhy ? { align_unavailable: alignWhy } : {}), cost: cost(text, seconds, alignWhy ? 0 : lastAlignUsd) };
}

// ---- HTTP: the repo's files + /speak (rate-limited per IP: a public page must not be a free speech API)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.md': 'text/plain' };
const PUBLIC = /^\/(index\.html|host\.js|rules\.js|device\.js|host\.html|frame\.html|manifest\.json|voice\.wav|assets\/[\w.-]+\.wav|LICENSE-(ART|CODE)|vendor\/babel3\/[\w.-]+\.js|device\/api\/avatars\/library\.json|device\/api\/avatars\/bounce\/[0-9a-f]{64}\.json)?$/;
const hits = new Map(), PER_MIN = Number(E.BOUNCE_PER_MINUTE || 6);
createServer(async (req, res) => { try {
  const send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let u; try { u = new URL(req.url, 'http://x'); } catch { return send(400, { error: 'bad url' }); }   // a request for '//' crashed the first version
  if (req.method === 'POST' && u.pathname === '/speak') {
    if (E.BOUNCE_REQUIRE_CLIENT === '1' && !req.headers['x-bounce-client']) return send(403, { error: 'only through the proxy' });
    const ip = req.headers['x-bounce-client'] || req.socket.remoteAddress   /* set by the proxy (nginx: the visitor's address as Cloudflare saw it); never a header the visitor can write */, now = Date.now();
    const h = (hits.get(ip) || []).filter((t) => now - t < 60000); if (h.length >= PER_MIN) return send(429, { error: 'too many requests' }); h.push(now); hits.set(ip, h);
    let body = ''; for await (const c of req) { body += c; if (body.length > 4096) return send(413, { error: 'too long' }); }
    let text = '', voice = 'bounce'; try { const j = JSON.parse(body); text = String(j.text || '').trim(); if (j.voice !== undefined && j.voice !== null) voice = String(j.voice); } catch { return send(400, { error: 'bad json' }); }
    if (!Object.hasOwn(VOICES, voice)) return send(400, { error: 'unknown_voice' });
    if (!text || text.length > MAX_CHARS) return send(400, { error: `text 1..${MAX_CHARS} characters` });
    try { return send(200, { voice, ...(await speak(text, u.searchParams.get('via'), voice)) }); } catch (e) { if (e.code === 409) return send(409, { error: e.message }); if (e.code === 503) { console.error(e.message); return send(503, { error: 'voice_unavailable' }); } console.error(e.message); return send(502, { error: 'voice unavailable' }); }
  }
  if (req.method === 'GET' && u.pathname === '/health') return send(200, { ok: true, voice: MODE, sources: SOURCES, off: OFF });
  if (req.method !== 'GET' || !PUBLIC.test(u.pathname)) return send(404, { error: 'not found' });
  const p = normalize(join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname)); if (!p.startsWith(ROOT) || !existsSync(p)) return send(404, { error: 'not found' });
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'content-length': statSync(p).size }); createReadStream(p).pipe(res);
} catch (e) { console.error(e.message); if (!res.headersSent) { res.writeHead(500); res.end(); } } }).listen(PORT, E.BOUNCE_HOST || '127.0.0.1', () => console.log(`bounce-voice (${MODE}) on ${E.BOUNCE_HOST || '127.0.0.1'}:${PORT}`));
