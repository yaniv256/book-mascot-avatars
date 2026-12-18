/* phone-tts.js — Chatterbox Turbo on this phone: HC.phoneTts (open-source)
 *
 * Plan 2026-12-08-001 (Turbo on this phone), U4. The page's handle on the on-device engine:
 *   status()            {status: off|unsupported|downloading|loading|ready|error, pct, reason}; every change fires
 *                       the window event 'b3-phone-tts-status' with that object as detail.
 *   prepare(voice?)     download (verified, cached), load, one warm-up sentence (warmup_ms logged), then ready. A failed
 *                       load is retried only by the next prepare() (the option picked again, or the next page load).
 *   voiceData(voice)    the voice's four encoder tensors, from library.json's turbo_phone_sha256; null if it has none.
 *   generate(sentence, voice, signal) -> {wav: ArrayBuffer (16-bit WAV, 24 kHz), genMs, audioMs}
 * The engine runs in a module worker (phone-tts-worker.js). If the worker has no WebGPU with shader-f16 but the page
 * does, it runs on the main thread instead (KTD). The engine itself is phone-tts-core.js.
 */
(function (root) {
'use strict';
var HC = root.HC = root.HC || {};
var LIBRARY_TTL_MS = 60000, WARMUP_TEXT = 'Hello there.';
// While a load runs, its stage is kept in localStorage: on iPhone Safari the tab was killed seconds into loading, and
// every reply started the load again (investigation 2026-12-08 phone-tts-crashes-iphone-safari). A page that starts
// with the mark knows the last load ended the page: it says so, and loads only when the option is picked again.
var LOADING_KEY = 'b3-phone-tts-loading';
var SCRIPT_SRC = root.document && root.document.currentScript ? root.document.currentScript.src : '';

function core() { return HC.phoneTtsCore; }
function log(msg) { if (HC.log) HC.log('[PhoneTTS] ' + msg); else if (root.console) root.console.log('[PhoneTTS] ' + msg); }

// The world, replaceable by tests (_setEnv).
var env = {
    hasWebGPU: function () { return !!(root.navigator && root.navigator.gpu); },
    mainThreadF16: async function () {
        try { var a = await root.navigator.gpu.requestAdapter(); return !!(a && a.features && a.features.has('shader-f16')); }
        catch (_) { return false; }
    },
    createWorker: function () {
        // Same folder and cache-busting query as this script (?v=VERSION).
        var url = SCRIPT_SRC ? SCRIPT_SRC.replace(/phone-tts\.js(\?|$)/, 'phone-tts-worker.js$1') : '/static/open/js/phone-tts-worker.js';
        return new root.Worker(url, { type: 'module' });
    },
    mainEngineEnv: function () { return core().browserEnv(root); },
    persist: function () {
        var s = root.navigator && root.navigator.storage;
        return s && s.persist ? s.persist() : Promise.resolve(null);
    },
    fetch: function (u, i) { return root.fetch(u, i); },
    digest: function (b) { return root.crypto.subtle.digest('SHA-256', b); },
    now: function () { return root.performance && root.performance.now ? root.performance.now() : Date.now(); },
    store: {
        get: function (k) { try { return root.localStorage.getItem(k); } catch (_) { return null; } },
        set: function (k, v) { try { root.localStorage.setItem(k, v); } catch (_) {} },
        remove: function (k) { try { root.localStorage.removeItem(k); } catch (_) {} },
    },
};
function markStage(stage) { log('loading stage ' + stage); env.store.set(LOADING_KEY, JSON.stringify({ stage: stage, at: Date.now() })); }
function clearStage() { env.store.remove(LOADING_KEY); }

// ---- status ----
var state = { status: 'off', pct: null, reason: null };
function setStatus(status, pct, reason) {
    pct = pct === undefined ? null : pct; reason = reason === undefined ? null : reason;
    if (state.status === status && state.pct === pct && state.reason === reason) return;
    state = { status: status, pct: pct, reason: reason };
    if (status !== 'downloading') log('status ' + status + (reason ? ' (' + reason + ')' : ''));
    if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('b3-phone-tts-status', { detail: { status: status, pct: pct, reason: reason } }));
    }
}
function status() { return { status: state.status, pct: state.pct, reason: state.reason }; }
(function lastLoadEndedThePage() {
    var text = env.store.get(LOADING_KEY);
    if (!text) return;
    var stage = 'loading';
    try { stage = JSON.parse(text).stage || stage; } catch (_) {}
    state = { status: 'error', pct: null, reason: 'the page closed while loading it (' + stage + ')' };
    log('the last load ended the page during ' + stage + ': not loading again until the option is picked');
})();

// ---- the engine client: requests over a port (worker or in-page pair) ----
var client = null;
function makeClient(port) {
    var seq = 0, pending = new Map(), queue = [], ready = false, dead = null;
    port.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === 'hello') { ready = true; queue.splice(0).forEach(function (q) { port.postMessage(q[0], q[1]); }); return; }
        var p = pending.get(m.id);
        if (!p) return;
        if (m.event) { if (p.onEvent) p.onEvent(m.event); return; }
        pending.delete(m.id);
        if (m.ok) p.resolve(m.result);
        else { var err = new Error(m.error); err.name = m.name || 'Error'; err.unsupported = m.unsupported; p.reject(err); }
    };
    port.onerror = function (e) {
        dead = new Error('phone tts: engine failed (' + (e && e.message || 'worker error') + ')');
        pending.forEach(function (p) { p.reject(dead); }); pending.clear();
    };
    function send(msg, transfer) { if (ready) port.postMessage(msg, transfer); else queue.push([msg, transfer]); }
    return {
        port: port,
        request: function (msg, onEvent, transfer) {
            if (dead) return Promise.reject(dead);
            var id = ++seq;
            msg.id = id;
            var pr = new Promise(function (resolve, reject) { pending.set(id, { resolve: resolve, reject: reject, onEvent: onEvent }); });
            pr.id = id;
            send(msg, transfer);
            return pr;
        },
        abort: function (id) { send({ type: 'abort', target: id }); },
        close: function () { if (port.terminate) port.terminate(); pending.forEach(function (p) { p.reject(new Error('phone tts: engine closed')); }); pending.clear(); },
    };
}
function inPagePort() {
    var C = core(), inside = {}, outside = {};
    inside.postMessage = function (m) { Promise.resolve().then(function () { if (outside.onmessage) outside.onmessage({ data: m }); }); };
    outside.postMessage = function (m) { Promise.resolve().then(function () { if (inside.onmessage) inside.onmessage({ data: m }); }); };
    C.serveEngine(C.createEngine(env.mainEngineEnv()), inside);
    return outside;
}
function dropClient() { if (client) client.close(); client = null; API._worker = null; }

async function loadEngine() {
    function onEvent(ev) {
        if (ev.type === 'progress') setStatus('downloading', Math.min(100, Math.floor(ev.loaded * 100 / ev.total)));
        else if (ev.type === 'loading') setStatus('loading');
        else if (ev.type === 'stage') markStage(ev.name);
    }
    client = makeClient(env.createWorker());
    API._worker = client.port;
    try {
        return await client.request({ type: 'load' }, onEvent);
    } catch (e) {
        if (!e.unsupported || !(await env.mainThreadF16())) throw e;
        log('worker has ' + e.unsupported + '; the page has shader-f16, so the engine runs on the main thread');
        dropClient();
        client = makeClient(inPagePort());
        return client.request({ type: 'load' }, onEvent);
    }
}

// ---- voice data ----
var library = null, libraryAt = 0, voices = new Map(), sentVoices = new Set();
function base() { return (HC.EC2_BASE || '').replace(/\/$/, ''); }
async function libraryEntry(voice) {
    if (!library || env.now() - libraryAt > LIBRARY_TTL_MS) {
        var r = await env.fetch(base() + '/api/avatars/library.json', { cache: 'no-store' });
        if (!r || !r.ok) throw new Error('library.json HTTP ' + (r ? r.status : '?'));
        var body = await r.json();
        library = Array.isArray(body) ? body : (body && body.avatars) || [];
        libraryAt = env.now();
    }
    for (var i = 0; i < library.length; i++) if (library[i] && library[i].voice === voice) return library[i];
    return null;
}
async function voiceData(voice) {
    var e = await libraryEntry(voice), sha = e && e.turbo_phone_sha256;
    if (!sha || !/^[0-9a-f]{64}$/.test(sha)) return null;
    if (!voices.has(sha)) {
        var p = (async function () {
            var r = await env.fetch(base() + '/api/avatars/' + encodeURIComponent(voice) + '/' + sha + '.json');
            if (!r || !r.ok) throw new Error('voice data HTTP ' + (r ? r.status : '?'));
            var bytes = await r.arrayBuffer(), got = core().hex(await env.digest(bytes));
            if (got !== sha) throw new Error('voice data hash mismatch (' + got.slice(0, 12) + ')');
            var v = core().decodeVoice(JSON.parse(new TextDecoder().decode(bytes)));
            v.key = sha;
            return v;
        })();
        voices.set(sha, p);
        p.catch(function () { voices.delete(sha); });
    }
    return voices.get(sha);
}
async function firstPhoneVoice() {
    await libraryEntry('');
    for (var i = 0; i < library.length; i++) if (library[i] && library[i].turbo_phone_sha256) return library[i].voice;
    return null;
}

// ---- generation: one at a time ----
var chain = Promise.resolve();
function run(text, v, signal) {
    var job = chain.then(async function () {
        if (signal && signal.aborted) { var a = new Error('phone tts: aborted'); a.name = 'AbortError'; throw a; }
        var tensors = null;
        if (!sentVoices.has(v.key)) tensors = { cond_emb: v.cond_emb, prompt_token: v.prompt_token, speaker_embeddings: v.speaker_embeddings, speaker_features: v.speaker_features };
        var t0 = env.now(), req = client.request({ type: 'generate', text: text, voiceKey: v.key, voice: tensors });
        sentVoices.add(v.key);
        var onAbort = function () { client.abort(req.id); };
        if (signal && signal.addEventListener) signal.addEventListener('abort', onAbort, { once: true });
        try {
            var r = await req;
            var genMs = Math.round(env.now() - t0), wav = core().encodeWav(r.samples, core().SAMPLE_RATE);
            return { wav: wav, genMs: genMs, audioMs: Math.round(r.samples.length * 1000 / core().SAMPLE_RATE), steps: r.steps, stopped: r.stopped };
        } catch (err) { if (!err || err.name !== 'AbortError') sentVoices.delete(v.key); throw err; }
        finally { if (signal && signal.removeEventListener) signal.removeEventListener('abort', onAbort); }
    });
    chain = job.catch(function () {});
    return job;
}
async function generate(sentence, voice, signal) {
    if (state.status !== 'ready' || !client) throw new Error('phone tts: not ready (' + state.status + ')');
    var v = await voiceData(voice);
    if (!v) throw new Error('phone tts: no phone data for voice ' + voice);
    // A reply that ends the page is remembered like a load that does (audit 2026-12-09: the mark stopped at ready).
    // Sentences are scheduled together, so the mark stays until the last one in flight is done.
    if (speaking++ === 0) env.store.set(LOADING_KEY, JSON.stringify({ stage: 'speaking', at: Date.now() }));
    try { return await run(sentence, v, signal); }
    finally { if (--speaking === 0) clearStage(); }
}
var speaking = 0;

// ---- prepare ----
var preparing = null;
function prepare(voice) {
    if (state.status === 'ready') return Promise.resolve(status());
    if (!preparing) preparing = doPrepare(voice).then(status, function (e) {
        clearStage(); dropClient(); sentVoices.clear();
        setStatus('error', null, String(e && e.message || e).replace(/^phone tts: /, ''));
        return status();
    }).finally(function () { preparing = null; });
    return preparing;
}
async function doPrepare(voice) {
    if (!env.hasWebGPU()) { setStatus('unsupported', null, 'no WebGPU'); return; }
    dropClient(); sentVoices.clear();
    // Picked again after a failure: leave the old reason behind. Otherwise the engine's first event sets the status.
    if (state.status === 'error' || state.status === 'unsupported') setStatus('loading');
    try { log('storage persist: ' + (await env.persist())); } catch (e) { log('storage persist failed: ' + (e && e.message || e)); }
    markStage('download');
    var r;
    try { r = await loadEngine(); }
    catch (e) {
        if (e.unsupported) { clearStage(); dropClient(); setStatus('unsupported', null, e.unsupported); return; }
        throw e;
    }
    log('cache: ' + r.cached.modelFiles + '/' + r.cached.of + ' files, ' + r.cached.modelBytes + ' bytes cached; downloaded ' +
        r.fetched.files + ' files, ' + r.fetched.bytes + ' bytes (all files incl. runtime: ' + r.cached.files + ' cached, ' +
        r.cached.bytes + ' bytes); ' + r.runtime + (r.notes.length ? '; ' + r.notes.join('; ') : ''));
    setStatus('loading');
    var name = voice || await firstPhoneVoice(), v = name ? await voiceData(name) : null;
    if (!v) throw new Error('no phone voice data for warm-up' + (name ? ' (' + name + ')' : ''));
    markStage('warm-up');
    var t0 = env.now(), w = await run(WARMUP_TEXT, v);
    log('warmup_ms=' + Math.round(env.now() - t0) + ' voice=' + name + ' audio_ms=' + w.audioMs);
    clearStage();
    setStatus('ready');
}


var API = HC.phoneTts = {
    status: status, prepare: prepare, voiceData: voiceData, generate: generate,
    _worker: null,
    _setEnv: function (o) { Object.assign(env, o); },
};
})(typeof window !== 'undefined' ? window : globalThis);
