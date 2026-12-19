// Registers the Babel3 avatar voices with DeepInfra, offline, from samples on this machine (they are not public over HTTP and are
// never committed here). For each non-bounce voice in server/voices.json: sha256(<dir>/<voice>.wav) must equal its pinned
// sample_sha256, then POST /v1/voices/add under its pinned deepinfra_name, unless a voice with that exact name already exists.
// DeepInfra's chatterbox-turbo fails speech ('inference error') on references under 5 s, so a voice whose entry has a "reference"
// mentioning x2 is registered from its sample repeated twice with 0.25 s of silence between: <dir>/x2/<voice>.wav if present,
// otherwise built here from the PCM WAV. The ORIGINAL sample's sha256 is always checked first.
// The live server only looks these names up; it never registers.
//   DEEPINFRA_API_KEY=... node tools/register-voices.mjs <dir with <voice>.wav>     (use the same account as the live server)
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = process.argv[2], key = process.env.DEEPINFRA_API_KEY, base = process.env.DEEPINFRA_URL || 'https://api.deepinfra.com';
if (!dir || !key) { console.error('usage: DEEPINFRA_API_KEY=... node tools/register-voices.mjs <samples dir>'); process.exit(2); }
const voices = JSON.parse(readFileSync(new URL('../server/voices.json', import.meta.url), 'utf8')).voices, auth = { authorization: 'Bearer ' + key };
const r = await fetch(base + '/v1/voices', { headers: auth }); if (!r.ok) throw new Error('list voices: ' + r.status);
const have = new Set(((await r.json()).voices || []).map((v) => v.name));
// Doubles a PCM WAV: sample + 0.25 s silence + sample (same format; chunks other than fmt/data are dropped).
function doubled(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV');
  let fmt, data;
  for (let o = 12; o + 8 <= buf.length;) { const id = buf.toString('ascii', o, o + 4), n = buf.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = buf.subarray(o + 8, o + 8 + n); else if (id === 'data') data = buf.subarray(o + 8, Math.min(buf.length, o + 8 + n));
    o += 8 + n + (n & 1); }
  if (!fmt || !data || fmt.readUInt16LE(0) !== 1) throw new Error('not a PCM WAV');
  const align = fmt.readUInt16LE(12), gap = Buffer.alloc(Math.round(fmt.readUInt32LE(4) * 0.25) * align);
  const pcm = Buffer.concat([data, gap, data]), h = Buffer.alloc(12 + 8 + fmt.length + 8);
  h.write('RIFF', 0); h.writeUInt32LE(h.length - 8 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(fmt.length, 16);
  fmt.copy(h, 20); h.write('data', 20 + fmt.length); h.writeUInt32LE(pcm.length, 24 + fmt.length);
  return Buffer.concat([h, pcm]);
}
let bad = 0;
for (const [voice, e] of Object.entries(voices)) {
  if (voice === 'bounce') continue;
  if (have.has(e.deepinfra_name)) { console.log(`${voice}: ${e.deepinfra_name} already registered`); continue; }
  const p = `${dir}/${voice}.wav`; if (!existsSync(p)) { console.log(`${voice}: no sample at ${p}`); bad++; continue; }
  const bytes = readFileSync(p);
  if (createHash('sha256').update(bytes).digest('hex') !== e.sample_sha256) { console.log(`${voice}: sample does not match its pinned sha256, not registered`); bad++; continue; }
  let ref = bytes;
  if (/x2/.test(e.reference || '')) { const q = `${dir}/x2/${voice}.wav`; ref = existsSync(q) ? readFileSync(q) : doubled(bytes); console.log(`${voice}: reference x2 (${existsSync(q) ? q : 'built here'})`); }
  const fd = new FormData(); fd.append('files', new Blob([ref], { type: 'audio/wav' }), voice + '.wav');   // field is 'files'
  fd.append('name', e.deepinfra_name); fd.append('description', `Babel3 avatar voice ${voice} (${e.avatar}, sample ${e.sample_sha256.slice(0, 12)})`);
  const a = await fetch(base + '/v1/voices/add', { method: 'POST', headers: auth, body: fd }); const d = await a.json().catch(() => ({}));
  if (!a.ok || !d.voice_id) { console.log(`${voice}: add failed ${a.status}`); bad++; continue; }
  console.log(`${voice}: registered as ${e.deepinfra_name}`);
}
process.exit(bad ? 1 : 0);
