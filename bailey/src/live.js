// Bailey as a live Babel3 avatar (b3plugin/0): the host sends the words and their sounds with times, he says them.
// Mouth from the sounds only: no sound times, no moving mouth. Words without sounds are spelled into rough ones.
const ID = 'bailey', VERSION = '0.6.1', cv = document.getElementById('c'), G = cv.getContext('2d'), plate = new Image();
const D = { version: VERSION, phones: 0, guessed: 0, acked: 0, hops: 0, last_error: null }; window.__diag = D;
const post = (b3plugin, o) => { try { parent.postMessage({ b3plugin, ...o }, '*'); } catch (_) { /* no host */ } };
const L = { S: [], loud: [], ends: [], ask: [], joy: [], said: [] };   // seconds on this page's clock
let delta = 0, ready = false, first = false, boxed = false, nextBlink = 1.5, blink = -9, hop = -9, lastHop = -99, smile = 0, tilt = 0; const held = [];
const now = () => (typeof window.__t === 'number' ? window.__t : performance.now()) / 1000;
const TWO = { th: 'DH', sh: 'SH', ch: 'CH', ee: 'IY', ea: 'IY', oo: 'UW', ou: 'AW', ow: 'OW', ai: 'EY', ay: 'EY', oi: 'OY', er: 'ER', ph: 'F', qu: 'K' };
const ONE = { a: 'AE', b: 'B', c: 'K', d: 'D', e: 'EH', f: 'F', g: 'G', h: 'HH', i: 'IH', j: 'JH', k: 'K', l: 'L', m: 'M', n: 'N', o: 'AA', p: 'P', q: 'K', r: 'R', s: 'S', t: 'T', u: 'AH', v: 'V', w: 'W', x: 'K', y: 'IY', z: 'Z' };
function guess(w) { const s = String(w.text || '').toLowerCase().replace(/[^a-z]/g, ''), o = []; if (!s || !(w.endMs > w.startMs)) return [];
  for (let i = 0; i < s.length;) { const t = s.substr(i, 2); if (TWO[t]) { o.push(TWO[t]); i += 2; } else { if (!(s[i] === 'e' && i === s.length - 1 && s.length > 2)) o.push(ONE[s[i]]); i++; } }
  const d = (w.endMs - w.startMs) / o.length; D.guessed++; return o.map((p, k) => ({ p, startMs: w.startMs + k * d, endMs: w.startMs + (k + 1) * d })); }
function timeline(v) { const N = { S: [], loud: [], ends: [], ask: [], joy: [], said: [] }, sec = (ms) => (ms + delta) / 1000; let a = Infinity, b = -Infinity;
  for (const g of (v && v.segments) || []) { const words = (g.pieces || []).filter((w) => w && w.endMs > w.startMs && (w.kind || 'word') === 'word'); if (!words.length) continue;
    words.forEach((w, i) => { N.said.push([sec(w.startMs), String(w.text || '').toLowerCase().replace(/[^a-z]/g, '')]); const given = Array.isArray(w.phonemes) && w.phonemes.length, ph = given ? w.phonemes : guess(w); let long = null;
      for (const p of ph) { const k = String(p.p || '').replace(/[0-9]/g, '').toUpperCase(), s = OF[k]; if (!s || !(p.endMs >= p.startMs)) continue; let x = sec(p.startMs) - .045, y = sec(p.endMs) - .045;
        if ((s === 'm' || s === 'fv') && y - x < .1) { const c = (x + y) / 2; x = c - .05; y = c + .05; } N.S.push({ a: x, b: y, s }); a = Math.min(a, x); b = Math.max(b, y);
        if (/^[AEIOU]/.test(k) && p.endMs - p.startMs > 95 && (!long || p.endMs - p.startMs > long.endMs - long.startMs)) long = p; }
      if (long && String(w.text).length > 3) N.loud.push(sec(long.startMs)); const n = words[i + 1]; if (!n || n.startMs - w.endMs > 260) N.ends.push(sec(w.endMs)); });
    const end = String(g.text || words[words.length - 1].text || '').trim().slice(-1), s0 = sec(words[0].startMs), s1 = sec(words[words.length - 1].endMs); if (end === '?') N.ask.push([s0, s1]); if (end === '!') N.joy.push(s0); }
  if (a === Infinity) return; const at = { S: (x) => x.a, loud: (x) => x, ends: (x) => x, ask: (x) => x[0], joy: (x) => x, said: (x) => x[0] }, old = now() - 5;
  for (const k of Object.keys(L)) L[k] = L[k].filter((x) => { const t = at[k](x); return t > old && (t < a - .001 || t > b); }).concat(N[k]).sort((x, y) => at[k](x) - at[k](y));   // a timeline replaces only its own stretch of time
  D.phones = L.S.length; }
function ack(m) { if (!ready) { held.push(m); return; } post('phonemes.ack', { msg: m.msg, chunk: m.chunk }); D.acked++; }
const gesturePoses = GestureRules.defaults.bailey.map(g => g.name);
let gestureMatch = GestureRules.compile(GestureRules.defaults.bailey, gesturePoses);
addEventListener('message', (e) => { const m = e.data; if (!m || typeof m.b3plugin !== 'string') return; try {
  if (m.b3plugin === 'init') { delta = (Number(m.timeOrigin) || performance.timeOrigin) - performance.timeOrigin; if (!boxed && (!m.features || m.features.includes('box'))) { boxed = true; post('box', { aspect: +(cv.width / cv.height).toFixed(4), ms: 400 }); } }
  else if (e.source === parent && m.b3plugin === 'library') {
    try { gestureMatch=GestureRules.compile(m.value,gesturePoses); post('library-applied',{count:m.value.length,poses:gesturePoses,errors:[]}); }
    catch(err) { post('library-applied',{poses:gesturePoses,errors:[err.message]}); }
  }
  else if (m.b3plugin === 'timeline') timeline(m.value); else if (m.b3plugin === 'phonemes') { if (m.value) timeline(m.value); ack(m); }
  } catch (x) { D.last_error = String((x && x.stack) || x); } });
let PLAY = null; const played = new Set();
function gesture(t) { // starts a quarter second before its word; a word that fell into another gesture is dropped, not queued
  if (PLAY && t >= PLAY.at + span(PLAY.g)) PLAY = null; if (!PLAY && !(t > hop - .3 && t < hop + .7)) for (const [w, word] of L.said) { if (w - .25 > t || t > w + .15 || played.has(w)) continue; const g = GESTURES.find((g) => g.name === gestureMatch(word)); if (g) { PLAY = { g, at: t }; played.add(w); D.gestures = (D.gestures || 0) + 1; D.last = g.name; break; } }
  if (window.__g) { const g = GESTURES.find((g) => g.name === window.__g); return { ...gestureAt(g, window.__gu), g }; } if (!PLAY) return null; const p = gestureAt(PLAY.g, t - PLAY.at); return p && { ...p, g: PLAY.g }; }
function live(t) { const ge = gesture(t); const cues = L.said.map(([w,text])=>[w,gestureMatch(text)]); let nod = 0; for (const w of L.loud) nod += bump(t,w-.10,w+.04,w+.08,w+.34);
  if (t > nextBlink) { blink = t; nextBlink = t + 2.2 + Math.random() * 3.2 + (Math.random() < .12 ? -2 : 0); } for (const e of L.ends) if (t >= e + .05 && t < e + .15 && t - blink > 1.2) { blink = t; nextBlink = t + 2.4 + Math.random() * 3; }
  for (const [j,name] of cues) if (name==='hop' && !PLAY && t >= j - .16 && t < j + .1 && t - lastHop > 9) {   // no hop where a gesture is about to start: the hop would swallow it
    hop = j; lastHop = t; D.hops++; }
  const h = t > hop - .16 && t < hop + .46 ? Math.sin(Math.PI * Math.min(1, Math.max(0, (t - hop + .02) / .44))) : 0, squash = bump(t, hop - .20, hop - .08, hop - .04, hop + .03) + bump(t, hop + .40, hop + .45, hop + .47, hop + .62), happy = bump(t, hop + .05, hop + .14, hop + .75, hop + .92);
  const grin=cues.some(([w,name])=>name==='smile' && w-.1 <= t && t <= w+.75); smile += ((happy > .1 || grin ? 1 : 0) - smile) * .08;
  const laugh = ge && ge.g.eyes === 'laugh' && ge.eyes > .5 ? 1 : 0, sly = ge && ge.g.eyes === 'sly' ? ge.eyes : 0, wink = bump(t, blink, blink + .07, blink + .10, blink + .20);
  return { torso: ge ? ge.f : null, nod: Math.min(1.2, nod), lid: Math.max(laugh > .1 ? 0 : wink, happy, laugh), sly: sly * (1 - Math.max(wink, happy)), happy: happy > .3 || laugh > .3, hop: h, squash, smile, tilt: .026 * Math.sin(t * 1.15) + .012 * Math.sin(t * 2.7 + 1), breath: Math.sin(t * 2.1) }; }
function frame() { try { const t = now(); compose(G, plate, mouthAt(L, t), live(t)); } catch (x) { D.last_error = String((x && x.stack) || x); }
  if (!first) { first = true; ready = true; for (const m of held.splice(0)) ack(m); post('first-frame'); } }
window.__frame = frame; cv.width = W + 2 * PADX; cv.height = H + PADT + PADB;
plate.onload = () => { frame(); const go = () => { if (typeof window.__t !== 'number') frame(); requestAnimationFrame(go); }; go(); };
post('hello', { id: ID, takes: ['phonemes', 'phonemes.ack'] }); plate.src = PLATE;
