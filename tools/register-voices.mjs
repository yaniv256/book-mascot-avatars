// Registers the Babel3 avatar voices with DeepInfra, offline, from samples on this machine (they are not public over HTTP and are
// never committed here). For each non-bounce voice in server/voices.json: sha256(<dir>/<voice>.wav) must equal its pinned
// sample_sha256, then POST /v1/voices/add under its pinned deepinfra_name, unless a voice with that exact name already exists.
// The live server only looks these names up; it never registers.
//   DEEPINFRA_API_KEY=... node tools/register-voices.mjs <dir with <voice>.wav>     (use the same account as the live server)
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = process.argv[2], key = process.env.DEEPINFRA_API_KEY, base = process.env.DEEPINFRA_URL || 'https://api.deepinfra.com';
if (!dir || !key) { console.error('usage: DEEPINFRA_API_KEY=... node tools/register-voices.mjs <samples dir>'); process.exit(2); }
const voices = JSON.parse(readFileSync(new URL('../server/voices.json', import.meta.url), 'utf8')).voices, auth = { authorization: 'Bearer ' + key };
const r = await fetch(base + '/v1/voices', { headers: auth }); if (!r.ok) throw new Error('list voices: ' + r.status);
const have = new Set(((await r.json()).voices || []).map((v) => v.name));
let bad = 0;
for (const [voice, e] of Object.entries(voices)) {
  if (voice === 'bounce') continue;
  if (have.has(e.deepinfra_name)) { console.log(`${voice}: ${e.deepinfra_name} already registered`); continue; }
  const p = `${dir}/${voice}.wav`; if (!existsSync(p)) { console.log(`${voice}: no sample at ${p}`); bad++; continue; }
  const bytes = readFileSync(p);
  if (createHash('sha256').update(bytes).digest('hex') !== e.sample_sha256) { console.log(`${voice}: sample does not match its pinned sha256, not registered`); bad++; continue; }
  const fd = new FormData(); fd.append('files', new Blob([bytes], { type: 'audio/wav' }), voice + '.wav');   // field is 'files'
  fd.append('name', e.deepinfra_name); fd.append('description', `Babel3 avatar voice ${voice} (${e.avatar}, sample ${e.sample_sha256.slice(0, 12)})`);
  const a = await fetch(base + '/v1/voices/add', { method: 'POST', headers: auth, body: fd }); const d = await a.json().catch(() => ({}));
  if (!a.ok || !d.voice_id) { console.log(`${voice}: add failed ${a.status}`); bad++; continue; }
  console.log(`${voice}: registered as ${e.deepinfra_name}`);
}
process.exit(bad ? 1 : 0);
