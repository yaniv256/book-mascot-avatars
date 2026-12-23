// host.js: the page logic of index.html (same as host.html's inline script): drives frame.html over postMessage (see PROTOCOL.md).

const f = document.getElementById('b'), send = (m) => f.contentWindow.postMessage(m, '*'), log = (s) => document.getElementById('log').textContent = s;
const { voice = 'bounce', speechBase = '', soundBase = 'bounce/assets/' } = document.body.dataset;
const sounds = Object.create(null);
const download = document.getElementById('download-clip');
let renderedClip = null;
function keepClip(text, audio, words, duration) {
  renderedClip = { gestures: window.appliedGestureRules, format: 'bounce-clip/1', text, audio, durationMs: Math.round(duration * 1000),
    segments: [{ text, startMs: 0, pieces: words.map(w => ({ ...w, kind: 'word' })) }] };
  if (download) download.disabled = false;
}
async function exportClip(clip) {
  const get = async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Could not load ' + url);
    return r;
  };
  const dataUrl = async r => {
    const blob = await r.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
    });
  };
  const [script, frame, ...effects] = await Promise.all([
    get(speechBase + 'player.js').then(r => r.text()), get(f.src).then(dataUrl),
    ...(voice === 'bounce' ? ['land', 'dots-b'].map(async name => [name, await get(soundBase + name + '.wav').then(dataUrl)]) : [])
  ]);
  const title = voice === 'bailey' ? 'Bailey the Beaver' : 'Bounce';
  const packet = JSON.stringify({ clip, frame, title, effects: Object.fromEntries(effects) }).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — playable clip</title>
<main style="max-width:44rem;margin:auto"><div id="clip"></div><p>Character art: Dan McCreary, book-mascots (CC BY-NC-SA 4.0). Player code: Apache-2.0.</p></main>
<script id="clip-data" type="application/json">${packet}</script>
<script>${script.replace(/<\/script/gi, '<\\/script')}</script>
<script>const p=JSON.parse(document.getElementById('clip-data').textContent); BouncePlayer.mount(document.getElementById('clip'),{frame:p.frame,title:p.title,embeddedSounds:p.effects,gestures:p.clip.gestures}).load(p.clip);</script></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const link = document.createElement('a'); link.href = url; link.download = voice + '-clip.html';
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
if (download) download.onclick = async () => {
  download.disabled = true;
  try { await exportClip(renderedClip); } catch (e) { log('Export failed: ' + e.message); }
  finally { download.disabled = !renderedClip; }
}; // his sound effects, loaded on demand from assets/
addEventListener('message', (e) => { const d = e.data || {}; if (e.source !== f.contentWindow) return;
  if (d.b3plugin === 'hello') { initFrame(); log('Ready'); }
  if (d.b3plugin === 'sfx' && typeof d.name === 'string' && /^[a-z0-9-]+$/i.test(d.name)) { const a = sounds[d.name] || (sounds[d.name] = new Audio(soundBase + d.name + '.wav')); setTimeout(() => { a.currentTime = 0; a.play().catch(() => {}); }, Math.max(0, (d.at ?? performance.now()) - performance.now())); } });
function initFrame() { send({ b3plugin: 'init', timeOrigin: performance.timeOrigin }); }
f.addEventListener('load', initFrame);
initFrame();
// With server/bounce-voice.mjs behind this page, Speak asks it for real speech and its measured word/phoneme times; without it,
// the made-up times below drive the mouth silently.
async function speakReal(text, via) {
  const r = await fetch(speechBase + 'speak?via=' + (via || 'api'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, voice }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  const d = await r.json(), a = new Audio('data:audio/wav;base64,' + d.wav);
  await new Promise((ok) => { a.oncanplaythrough = ok; a.load(); });
  const t0 = performance.now() + 120, words = d.words || [];
  if (!d.words) {   // no alignment (worker down): spread made-up word times over the real audio, so the mouth still moves
    const ws = [...text.matchAll(/[A-Za-z']+/g)], span = a.duration * 1000, each = span / Math.max(1, ws.length);
    ws.forEach((m, i) => words.push({ text: m[0], startMs: i * each, endMs: i * each + each * 0.8 }));
  }
  keepClip(text, a.src, words, a.duration);
  const pieces = words.map((w) => ({ text: w.text, kind: 'word', startMs: t0 + w.startMs, endMs: t0 + w.endMs, phonemes: (w.phonemes || []).map((p) => ({ p: p.p, startMs: t0 + p.startMs, endMs: t0 + p.endMs })) }));
  send({ b3plugin: 'timeline', value: { segments: [{ text, startMs: t0, endMs: t0 + a.duration * 1000, pieces }] } });
  setTimeout(() => a.play(), 120);
  const c = d.cost, fmt = (x) => (x < 0.001 ? x.toExponential(1) : String(x)) + '¢';
  log('speaking with his voice (' + (d.words ? words.length + ' words aligned' : 'no lip-sync timings: ' + (d.align_unavailable || 'unavailable') + ', times from the text') + ')' + (c ? '. ' + (c.align_measured ? 'Cost' : 'Estimated cost') + ': ' + fmt(c.total_cents) + ' (speech ' + fmt(c.speech_cents) + ' for ' + c.chars + ' characters, lip sync ' + fmt(c.align_cents) + ' for ' + c.audio_seconds + ' s of audio)' : ''));
}
let device = false;
async function playWithTimes(text, wavBuf, words) {
  const url = URL.createObjectURL(new Blob([wavBuf], { type: 'audio/wav' })), a = new Audio(url);
  await new Promise((ok) => { a.oncanplaythrough = ok; a.load(); });
  if (download) keepClip(text, await new Promise((ok, fail) => {
    const reader = new FileReader(); reader.onload = () => ok(reader.result); reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(new Blob([wavBuf], { type: 'audio/wav' }));
  }), words, a.duration);
  const t0 = performance.now() + 120;
  const pieces = words.map((w) => ({ text: w.text, kind: 'word', startMs: t0 + w.startMs, endMs: t0 + w.endMs, phonemes: (w.phonemes || []).map((p) => ({ p: p.p, startMs: t0 + p.startMs, endMs: t0 + p.endMs })) }));
  send({ b3plugin: 'timeline', value: { segments: [{ text, startMs: t0, endMs: t0 + a.duration * 1000, pieces }] } });
  setTimeout(() => a.play(), 120);
}
// enable the sources this server offers
// the server says which sources it offers, and why any is off (its config: BOUNCE_SOURCES, BOUNCE_OFF_<SOURCE>)
const voiceSourceReady = fetch(speechBase + 'health').then((r) => r.json()).then((h) => {
  if (h.sources?.includes('local')) {
    for (const el of document.querySelectorAll('#via input')) { el.disabled = el.value !== 'local'; el.checked = el.value === 'local'; if(el.value !== 'local') { el.parentElement.hidden = true; if(el.parentElement.nextElementSibling?.tagName === 'BR') el.parentElement.nextElementSibling.hidden = true; } }
    document.getElementById('local-source').hidden = false;
  }
  for (const s of h.sources || []) { const el = document.querySelector('input[name=via][value=' + s + ']'); if (el && !el.parentElement.hidden) { el.disabled = false; const n = el.parentElement.querySelector('.soon'); if (n) n.remove(); } }
  for (const [s, why] of Object.entries(h.off || {})) { const el = document.querySelector('input[name=via][value=' + s + ']'), n = el && el.parentElement.querySelector('.soon i'); if (n) n.textContent = 'Turned off on this site by its host: ' + why + '.'; }
}).catch(() => {});
const via = () => (document.querySelector('input[name=via]:checked') || {}).value || 'api';
async function deviceReady() {
  if (device) return;
  if (!window.BounceDevice || !BounceDevice.supported()) throw new Error('this browser has no WebGPU');
  log('loading the voice model (about 500 MB the first time)...');
  await BounceDevice.prepare((s) => log('voice model: ' + s.status + (s.pct != null ? ' ' + Math.round(s.pct) + '%' : '') + (s.reason ? ' (' + s.reason + ')' : '')));
  device = true;
}
document.getElementById('go').onclick = async () => {
  await voiceSourceReady;
  const text = document.getElementById('t').value, v = via();
  if (v === 'local') { try { log('Generating on this computer…'); await speakReal(text, v); } catch (e) { log('Local speech unavailable: ' + e.message); } return; }
  if (v === 'device') { try { await deviceReady(); log('speaking on this device...'); const t = performance.now(); const r = await BounceDevice.speak(text); await playWithTimes(text, r.wav, r.words);
      log('spoken on this device in ' + ((performance.now() - t) / 1000).toFixed(1) + ' s (' + r.words.length + ' words aligned)'); return; } catch (e) { log('on-device voice failed: ' + e.message); return; } }
  if (v === 'api' || v === 'host') { try { log(v === 'api' ? 'asking the API...' : 'asking our host...'); await speakReal(text, v); return; } catch (e) { if (voice !== 'bounce') { log('Speech unavailable: ' + e.message); return; } log((v === 'api' ? 'API' : 'Host') + ' voice failed (' + e.message + '): made-up times, no sound'); } }
  const t0 = performance.now() + 300, pieces = []; let t = t0;
  for (const m of text.matchAll(/[A-Za-z']+/g)) { const ms = 180 + 45 * m[0].length; pieces.push({ text: m[0], kind: 'word', startMs: t, endMs: t + ms, charStart: m.index, charEnd: m.index + m[0].length }); t += ms + 70; }
  send({ b3plugin: 'timeline', value: { segments: [{ text, startMs: t0, endMs: t + 200, pieces }] } });
  const iv = setInterval(() => { const now = performance.now(), on = pieces.some((p) => now >= p.startMs && now <= p.endMs); send({ b3plugin: 'level', value: on ? 0.5 : 0 }); if (now > t + 400) clearInterval(iv); }, 33);
  log('speaking ' + pieces.length + ' words (made-up times)');
};
