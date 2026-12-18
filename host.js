// host.js: the page logic of index.html (same as host.html's inline script): drives frame.html over postMessage (see PROTOCOL.md).

const f = document.getElementById('b'), send = (m) => f.contentWindow.postMessage(m, '*'), log = (s) => document.getElementById('log').textContent = s;
const sounds = {}; // his sound effects, loaded on demand from assets/
addEventListener('message', (e) => { const d = e.data || {}; if (e.source !== f.contentWindow) return;
  if (d.b3plugin === 'hello') log('Bounce says hello: ' + JSON.stringify(d));
  if (d.b3plugin === 'sfx') { const a = sounds[d.name] || (sounds[d.name] = new Audio('assets/' + d.name + '.wav')); setTimeout(() => { a.currentTime = 0; a.play().catch(() => {}); }, Math.max(0, (d.at ?? performance.now()) - performance.now())); } });
f.onload = () => send({ b3plugin: 'init', timeOrigin: performance.timeOrigin });
// With server/bounce-voice.mjs behind this page, Speak asks it for real speech and its measured word/phoneme times; without it,
// the made-up times below drive the mouth silently.
async function speakReal(text) {
  const r = await fetch('speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  const d = await r.json(), a = new Audio('data:audio/wav;base64,' + d.wav);
  await new Promise((ok) => { a.oncanplaythrough = ok; a.load(); });
  const t0 = performance.now() + 120, words = d.words || [];
  const pieces = words.map((w) => ({ text: w.text, kind: 'word', startMs: t0 + w.startMs, endMs: t0 + w.endMs, phonemes: (w.phonemes || []).map((p) => ({ p: p.p, startMs: t0 + p.startMs, endMs: t0 + p.endMs })) }));
  send({ b3plugin: 'timeline', value: { segments: [{ text, startMs: t0, endMs: t0 + a.duration * 1000, pieces }] } });
  setTimeout(() => a.play(), 120); log('speaking with his voice (' + words.length + ' words aligned)');
}
document.getElementById('go').onclick = async () => {
  try { await speakReal(document.getElementById('t').value); return; } catch (e) { log('no voice server (' + e.message + '): made-up times, no sound'); }
  const text = document.getElementById('t').value, t0 = performance.now() + 300, pieces = []; let t = t0;
  for (const m of text.matchAll(/[A-Za-z']+/g)) { const ms = 180 + 45 * m[0].length; pieces.push({ text: m[0], kind: 'word', startMs: t, endMs: t + ms, charStart: m.index, charEnd: m.index + m[0].length }); t += ms + 70; }
  send({ b3plugin: 'timeline', value: { segments: [{ text, startMs: t0, endMs: t + 200, pieces }] } });
  const iv = setInterval(() => { const now = performance.now(), on = pieces.some((p) => now >= p.startMs && now <= p.endMs); send({ b3plugin: 'level', value: on ? 0.5 : 0 }); if (now > t + 400) clearInterval(iv); }, 33);
  log('speaking ' + pieces.length + ' words (made-up times)');
};
