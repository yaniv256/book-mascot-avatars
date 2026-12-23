/* speech-detector.js — Babel3 speech detector (open-source)
 *
 * Silero VAD v5 through ONNX Runtime Web (plan 2026-11-29-004, U1/U2/U4). Three pure parts, testable
 * without audio: `step` turns per-frame speech probabilities into start/end transitions, `resampler`
 * turns the worklet's mic samples into 16 kHz 512-sample frames, `levelStats`/`recordingSummary` give
 * the decision log its numbers. `load` fetches the pinned runtime and model and starts at page load, so the
 * mic tap never waits on the network. Every byte is checked: the two scripts by `integrity` (the runtime's
 * glue module through a modulepreload, which its import() then reuses), the wasm and model by sha256. The
 * glue cannot run from a blob: URL, since it resolves its own neighbours against import.meta.url.
 */
(function (root) {
'use strict';
var HC = root.HC = root.HC || {};
var CDN = 'https://cdn.jsdelivr.net/npm/';
var PINS = {
    ort: { url: CDN + 'onnxruntime-web@1.20.1/dist/ort.wasm.min.js',
        integrity: 'sha384-6hgW9I+eQKl5CrHLstudPd4L3E2eTYHm+qNKvf4pI+RZnfBJILOHAiaalHV+trgG' },
    mjs: { url: CDN + 'onnxruntime-web@1.20.1/dist/ort-wasm-simd-threaded.mjs',
        integrity: 'sha384-SyfqCcawqO3udRV2twBwYuuR4Wh7Nj/yfAxyfN6UltDOh5VTrJH4aT9HfEvthS02' },
    wasm: { url: CDN + 'onnxruntime-web@1.20.1/dist/ort-wasm-simd-threaded.wasm',
        sha256: '207d02be4591c156b0a98f024f3d58005b5b04c92274d759fb390338c63559ea' },
    model: { url: CDN + '@ricky0123/vad-web@0.0.24/dist/silero_vad_v5.onnx',
        sha256: '2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f' },
};
var RATE = 16000, FRAME = 512, CONTEXT = 64;
// vad-web's defaults except endWaitMs: 3 s, the silence limit recordings had before the detector (owner, 2026-11-30). One object so
// stage 2 can read and change them.
var SETTINGS = { startConfidence: 0.3, stopConfidence: 0.25, endWaitMs: 3000, minSpeechMs: 400 };

// (settings, state, probability, time) -> { state, transition: 'start' | 'end' | null, at }. A start needs
// minSpeechMs at or above startConfidence; an end needs endWaitMs below stopConfidence. Between the two
// confidences nothing changes (hysteresis). `at` is when the run began, so a recording can be backdated.
function step(s, st, p, t) {
    st = st || { speaking: false, since: null };
    var since = st.since, out = { state: { speaking: st.speaking, since: null }, transition: null, at: null };
    if (!st.speaking) {
        if (p >= s.startConfidence) since = since === null ? t : since;
        else if (p < s.stopConfidence) since = null;
        if (since !== null && t - since >= s.minSpeechMs) {
            out.state.speaking = true; out.transition = 'start'; out.at = since; since = null;
        }
    } else {
        since = p < s.stopConfidence ? (since === null ? t : since) : null;
        if (since !== null && t - since >= s.endWaitMs) {
            out.state.speaking = false; out.transition = 'end'; out.at = since; since = null;
        }
    }
    out.state.since = since;
    return out;
}

// Box-filter decimation from the context's rate to 16 kHz, carried across calls; at 16 kHz samples pass
// through. Returns a push(Float32Array) -> [Float32Array(512), ...]. It is also posted into the worklet as
// source (toString), so it must stay self-contained.
function resampler(inRate) {
    var ratio = inRate / 16000, acc = 0, cnt = 0, seen = 0, next = ratio, out = new Float32Array(512), n = 0;
    return function (input) {
        var frames = [];
        for (var i = 0; i < input.length; i++) {
            acc += input[i]; cnt++; seen++;
            if (seen >= next) {
                out[n++] = acc / cnt; acc = 0; cnt = 0; next += ratio;
                if (n === 512) { frames.push(out); out = new Float32Array(512); n = 0; }
            }
        }
        return frames;
    };
}

function pct(sorted, q) { return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null; }
function levelStats(values) {
    var v = values.slice().sort(function (a, b) { return a - b; });
    return { p10: pct(v, 0.1), p50: pct(v, 0.5), p90: pct(v, 0.9), max: v.length ? v[v.length - 1] : null };
}
// series: [{t, level, p}] (p optional). The room before (10 s), the recording, and 3 s after.
function recordingSummary(series, openAt, closeAt) {
    function within(a, b, k) { return series.filter(function (x) { return x.t >= a && x.t < b && x[k] !== undefined; }).map(function (x) { return x[k]; }); }
    var before = levelStats(within(openAt - 10000, openAt, 'level')), during = levelStats(within(openAt, closeAt, 'level'));
    var after = levelStats(within(closeAt, closeAt + 3000, 'level')), p = within(openAt, closeAt, 'p');
    return { before: { p50: before.p50, p90: before.p90 }, during: during, after: { p50: after.p50 },
        speech: { mean: p.length ? p.reduce(function (a, b) { return a + b; }, 0) / p.length : null, max: levelStats(p).max } };
}

// The mic-level slider sets the start confidence (saved as speech_confidence); the stop confidence follows
// 0.05 below it. Anything but a number (nothing saved yet) is the default.
function setConfidence(s, c) {
    s.startConfidence = typeof c === 'number' && isFinite(c) ? Math.min(0.95, Math.max(0.05, c)) : 0.3;
    s.stopConfidence = Math.max(0.01, s.startConfidence - 0.05);
    return s;
}

// The decision log's lines (U4). A window with no samples reads '-', never 0.
function num(v, digits) { return v === null || v === undefined ? '-' : v.toFixed(digits || 0); }
function closedLine(series, openAt, closeAt, reason, s) {
    var m = recordingSummary(series, openAt, closeAt), d = m.during;
    return '[VAD] recording closed (' + reason + '): ' + ((closeAt - openAt) / 1000).toFixed(1) + ' s; level before p50 ' +
        num(m.before.p50) + ' p90 ' + num(m.before.p90) + ', during p10 ' + num(d.p10) + ' p50 ' + num(d.p50) + ' p90 ' +
        num(d.p90) + ' max ' + num(d.max) + ', after p50 ' + num(m.after.p50) + '; speech p mean ' + num(m.speech.mean, 2) +
        ' max ' + num(m.speech.max, 2) + '; start ' + num(s.startConfidence, 2) + ' stop ' + num(s.stopConfidence, 2) +
        ' end wait ' + s.endWaitMs + ' ms min speech ' + s.minSpeechMs + ' ms';
}
// One minute of listening: loudness p50/p90, the share of frames at or above the start confidence, and the
// short sounds the detector did not record.
function backgroundLine(series, s, rejected) {
    var level = levelStats(series.filter(function (x) { return x.level !== undefined; }).map(function (x) { return x.level; }));
    var p = series.filter(function (x) { return x.p !== undefined; });
    var share = p.length ? 100 * p.filter(function (x) { return x.p >= s.startConfidence; }).length / p.length : null;
    return '[VAD] background: level p50 ' + num(level.p50) + ' p90 ' + num(level.p90) + ', ' + num(share) +
        '% of frames at or above start ' + num(s.startConfidence, 2) + ', ' + rejected + ' short sounds not recorded';
}

function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }

// ── The frame track (plan 2026-12-17-005 U2, KTD5): per 32 ms frame the detector's p and the frame's RMS dBFS, for the
// silence cut (silence-cut.js) on the page and in the daemon (silence_cut.rs). One byte each: p * 255 rounded, and
// -dBFS in half-dB steps (0..240). Digital silence is TRACK_DB_MIN, never -Infinity. ──
var TRACK_DB_MIN = -120;
function frameDb(x) {
    var s = 0;
    for (var i = 0; i < x.length; i++) s += x[i] * x[i];
    var rms = x.length ? Math.sqrt(s / x.length) : 0;
    return rms > 0 ? Math.max(TRACK_DB_MIN, 20 * Math.log10(rms)) : TRACK_DB_MIN;
}
var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
        var n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
        out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
    }
    return out;
}
function unb64(s) {
    var clean = String(s || '').replace(/=+$/, ''), out = [], bits = 0, acc = 0;
    for (var i = 0; i < clean.length; i++) {
        var v = B64.indexOf(clean[i]);
        if (v < 0) throw new Error('track: bad base64');
        acc = (acc << 6) | v; bits += 6;
        if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); }
    }
    return out;
}
// frames [{p, db}] in time order, the first startMs after the recording's start -> {v, frame_ms, start_ms, p, db}.
function encodeTrack(frames, startMs) {
    var p = new Array(frames.length), db = new Array(frames.length);
    for (var i = 0; i < frames.length; i++) {
        p[i] = Math.max(0, Math.min(255, Math.round(frames[i].p * 255)));
        var d = typeof frames[i].db === 'number' && isFinite(frames[i].db) ? frames[i].db : TRACK_DB_MIN;
        db[i] = Math.max(0, Math.min(-2 * TRACK_DB_MIN, Math.round(-2 * d)));
    }
    return { v: 1, frame_ms: FRAME * 1000 / RATE, start_ms: Math.max(0, Math.round(startMs || 0)), p: b64(p), db: b64(db) };
}
function decodeTrack(t) {
    if (!t || t.v !== 1) return null;
    var p = unb64(t.p).map(function (b) { return b / 255; }), db = unb64(t.db).map(function (b) { return -b / 2; });
    if (p.length !== db.length) return null;
    return { frame_ms: t.frame_ms, start_ms: t.start_ms, p: p, db: db };
}
async function fetchVerified(env, name) {
    var pin = PINS[name], r = await env.fetch(pin.url);
    if (!r.ok) throw new Error('speech detector: ' + name + ' download failed (HTTP ' + r.status + ')');
    var bytes = await r.arrayBuffer(), got = hex(await env.digest(bytes));
    if (got !== pin.sha256) throw new Error('speech detector: ' + name + ' hash mismatch (' + got.slice(0, 12) + ')');
    return bytes;
}
function loadScript(url, integrity, rel) {
    return new Promise(function (ok, fail) {
        var s = document.createElement(rel ? 'link' : 'script');
        if (rel) { s.rel = rel; s.href = url; } else s.src = url;
        s.integrity = integrity; s.crossOrigin = 'anonymous';
        s.onload = ok; s.onerror = function () { fail(new Error('speech detector: ' + url.split('/').pop() + ' refused or unreachable')); };
        document.head.appendChild(s);
    });
}
function browserEnv() {
    return { fetch: root.fetch.bind(root), digest: function (b) { return root.crypto.subtle.digest('SHA-256', b); },
        loadScript: loadScript, ort: function () { return root.ort; } };
}

// Resolves to a detector: frame(Float32Array(512)) -> Promise<probability>, reset(). Silero's recurrent state
// and its 64-sample context carry between frames and are cleared by reset() when listening restarts.
async function create(env) {
    var t0 = Date.now(), files = await Promise.all([fetchVerified(env, 'wasm'), fetchVerified(env, 'model'),
        env.loadScript(PINS.ort.url, PINS.ort.integrity), env.loadScript(PINS.mjs.url, PINS.mjs.integrity, 'modulepreload')]);
    var ort = env.ort();
    if (!ort) throw new Error('speech detector: runtime did not load');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = files[0];
    ort.env.wasm.wasmPaths = { mjs: PINS.mjs.url };
    var session = await ort.InferenceSession.create(new Uint8Array(files[1]));
    // The runtime is compiled and the model is in the session: let the 13 MB of bytes go (the iPhone tab also holds the
    // phone voice engine; investigation 2026-12-08 phone-tts-crashes-iphone-safari, F3).
    ort.env.wasm.wasmBinary = undefined;
    files = null;
    var sr = new ort.Tensor('int64', [BigInt(RATE)]), state, context;
    function reset() { state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]); context = new Float32Array(CONTEXT); }
    reset();
    var queue = Promise.resolve();
    function frame(samples) {
        var run = queue.then(async function () {
            var input = new Float32Array(CONTEXT + FRAME);
            input.set(context); input.set(samples, CONTEXT);
            context = samples.slice(FRAME - CONTEXT);
            var r = await session.run({ input: new ort.Tensor('float32', input, [1, CONTEXT + FRAME]), state: state, sr: sr });
            state = r.stateN;
            return r.output.data[0];
        });
        queue = run.catch(function () {});
        return run;
    }
    return { frame: frame, reset: reset, loadMs: Date.now() - t0, model: PINS.model.sha256.slice(0, 12), runtime: 'onnxruntime-web@1.20.1' };
}

var loading = null;
// Started once; the mic start awaits it, and a failed load fails the mic start (no fallback detector).
function load(env) {
    if (!loading) loading = create(env || browserEnv());
    return loading;
}

HC.speechDetector = { SETTINGS: SETTINGS, PINS: PINS, step: step, resampler: resampler, levelStats: levelStats,
    recordingSummary: recordingSummary, setConfidence: setConfidence, closedLine: closedLine,
    backgroundLine: backgroundLine, load: load, _create: create,
    TRACK_DB_MIN: TRACK_DB_MIN, frameDb: frameDb, encodeTrack: encodeTrack, decodeTrack: decodeTrack };
if (root.document && root.fetch && root.crypto && root.crypto.subtle) {
    load().then(function (d) { if (HC.log) HC.log('[VAD] speech detector ready: ' + d.runtime + ', Silero v5 ' + d.model + ', loaded in ' + d.loadMs + ' ms'); },
        function (e) { if (HC.log) HC.log('[VAD] speech detector failed to load: ' + e.message); });
}
})(typeof window !== 'undefined' ? window : globalThis);
