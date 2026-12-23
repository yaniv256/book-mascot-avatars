/* phone-tts-core.js — Chatterbox Turbo on this phone: the engine core (open-source)
 *
 * Plan 2026-12-08-001 (Turbo on this phone), U4. Everything here is pure or takes its world as an argument,
 * so it runs the same in the module worker (phone-tts-worker.js), on the main thread (the fallback when only
 * the page has WebGPU with shader-f16) and in node tests with fake sessions:
 *   - the pins: Resemble's ONNX build (q4f16 language model, q4 decoder) at a fixed Hugging Face revision, onnxruntime-web's WebGPU build and
 *     the tokenizer library, each with its size and sha256;
 *   - ensureFiles: one Cache API entry per file, verified before it is cached and again when it is read back;
 *   - generateSpeech: the model card's loop (embed -> language model with KV cache -> conditional decoder) with
 *     the server's sampling (temperature 0.8, min_p 0.05, top_p 1.0, repetition penalty 1.2, 1024 tokens);
 *   - createEngine / serveEngine: the engine behind a message port.
 * The phone never runs the speech encoder: the server ships its four outputs per voice (decodeVoice).
 */
(function (root) {
'use strict';
var HC = root.HC = root.HC || {};

var SAMPLE_RATE = 24000, START_SPEECH_TOKEN = 6561, STOP_SPEECH_TOKEN = 6562, SILENCE_TOKEN = 4299;
var NUM_KV_HEADS = 16, HEAD_DIM = 64, NUM_LAYERS = 24;
// The GPU worker's Turbo sampling (handler.py), so a handover to the server does not change the voice.
var SAMPLING = { temperature: 0.8, minP: 0.05, topP: 1.0, repetitionPenalty: 1.2, maxNewTokens: 1024 };

var HF_REV = 'd21799bd0354adb85e348b8a0442a8405110a2cf';
var HF = 'https://huggingface.co/ResembleAI/chatterbox-turbo-ONNX/resolve/' + HF_REV + '/';
function hf(path, size, sha256) { return { name: path.split('/').pop(), url: HF + path, size: size, sha256: sha256 }; }
// sha256 of each file at that revision (equal to the LFS oids the Hub reports; recomputed from a download 2026-12-08).
var MODEL_PINS = [
    hf('onnx/embed_tokens_q4f16.onnx', 2548, 'e5c9507c89e770e35d68bdd669e4ae44b34272232e84f010f2c97959feae79b3'),
    hf('onnx/embed_tokens_q4f16.onnx_data', 33648688, '37e96447b5f3ef46f46fb35cc599cfcb95b277e5528cc0c89bab78169da620ef'),
    hf('onnx/language_model_q4f16.onnx', 276803, '4c5d83674c52bb71683a1ea1f60e2608b80cda48aafce67e8f8c03162c474ad5'),
    hf('onnx/language_model_q4f16.onnx_data', 183981430, 'f084f21f977e365e76e622d2958c309ff894537f7b7133ac7fc5ce8fc055d6f9'),
    // The decoder is the q4 build (fp32 activations): on WebGPU the q4f16 and fp16 decoders spoke only the first words
    // of every sentence, while the language model's tokens were right (Windows Chrome 158, 2026-12-08; 6/6 vs 3/3).
    hf('onnx/conditional_decoder_q4.onnx', 2179022, 'dccb7a6cea3472dc7f7d070eeb70ade18e6327fb4ec61a3d62cf211bfed90ea2'),
    hf('onnx/conditional_decoder_q4.onnx_data', 246397384, 'b5c5317e0b79a1a19dd3d5e2b2091ea06b15716716ab801a54eaeb906c6971ec'),
    hf('tokenizer.json', 3562272, '3f04e34bea22f9144d1a19151154095bc9ce0430bf421304f5797e716288a906'),
    hf('tokenizer_config.json', 414, '0d637373c70a54c3c7202c0c12b40ff4f346c329960283f5a88031717d73c66f'),
];
var MODEL_TOTAL_BYTES = 470048561;
var CDN = 'https://cdn.jsdelivr.net/npm/';
// onnxruntime-web after #33563 (merged 2026-10-29): 1.31.1's Asyncify build made WebKit's optimizing compiler take
// ~1.3 GB during session creation, and iPhone Safari killed the tab (investigation 2026-12-08
// phone-tts-crashes-iphone-safari, X2). No release carries it yet; this dev build is pinned by sha256 like the rest.
var ORT_VERSION = 'onnxruntime-web@1.33.0-dev.20261112-74f861c52', TOKENIZERS_VERSION = '@huggingface/tokenizers@0.2.0';
// The runtime: onnxruntime-web's WebGPU ESM bundle (its glue is inlined; the wasm is handed over as bytes, so it
// never fetches a neighbour) and the standalone tokenizer of transformers.js. Imported from verified bytes.
var RUNTIME_PINS = [
    { name: 'ort', url: CDN + ORT_VERSION + '/dist/ort.webgpu.bundle.min.mjs', size: 122664,
        sha256: 'a27a3c86675fc95fb4c164cdaa91988e9ab2e81b36dcb5f480a75856577aca3e' },
    { name: 'wasm', url: CDN + ORT_VERSION + '/dist/ort-wasm-simd-threaded.asyncify.wasm', size: 30068244,
        sha256: 'b38ca5037a97757f25c75489483acd46f890cc04440ebbe2a7a1c922710d0f44' },
    { name: 'tokenizers', url: CDN + TOKENIZERS_VERSION + '/dist/tokenizers.min.mjs', size: 36601,
        sha256: '258e46332101335ce8d95aed7745b19ac3b46d37f3e159a89cf894c2ea9b1d3a' },
];
var CACHE_NAME = 'b3-phone-tts-v1';
var VOICE_TENSORS = ['cond_emb', 'prompt_token', 'speaker_embeddings', 'speaker_features'];

// ---- numbers ----
var f32buf = new Float32Array(1), u32buf = new Uint32Array(f32buf.buffer);
function f32ToF16(v) {
    f32buf[0] = v;
    var x = u32buf[0], sign = (x >>> 16) & 0x8000, exp = (x >>> 23) & 0xff, mant = x & 0x7fffff;
    if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
    var e = exp - 127 + 15;
    if (e >= 0x1f) return sign | 0x7c00;
    if (e <= 0) {
        if (e < -10) return sign;
        mant |= 0x800000;
        var shift = 14 - e, half = mant >> shift;
        if ((mant >> (shift - 1)) & 1) half += 1;
        return sign | half;
    }
    var h = sign | (e << 10) | (mant >> 13);
    if (mant & 0x1000) h += 1;
    return h;
}
function f16ToF32(h) {
    var s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
    if (e === 0) return s * Math.pow(2, -14) * (m / 1024);
    if (e === 31) return m ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + m / 1024);
}
// Typed data of one dtype as another (float32 <-> float16 bits); same dtype returns the input.
function castData(data, from, to) {
    if (from === to) return data;
    var out, i;
    if (from === 'float32' && to === 'float16') { out = new Uint16Array(data.length); for (i = 0; i < data.length; i++) out[i] = f32ToF16(data[i]); return out; }
    if (from === 'float16' && to === 'float32') { out = new Float32Array(data.length); for (i = 0; i < data.length; i++) out[i] = f16ToF32(data[i]); return out; }
    throw new Error('phone tts: cannot cast ' + from + ' to ' + to);
}
function floatLogits(t) { return t.type === 'float16' ? castData(t.data, 'float16', 'float32') : t.data; }

// mulberry32: a seeded source for tests and reproducible runs.
function seededRandom(seed) {
    var a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        var t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---- sampling (HF RepetitionPenaltyLogitsProcessor, then temperature, min_p, top_p) ----
function applyRepetitionPenalty(logits, history, penalty) {
    if (!penalty || penalty === 1) return logits;
    var seen = new Set();
    for (var i = 0; i < history.length; i++) {
        var t = history[i];
        if (seen.has(t) || t < 0 || t >= logits.length) continue;
        seen.add(t);
        logits[t] = logits[t] < 0 ? logits[t] * penalty : logits[t] / penalty;
    }
    return logits;
}
// logits (not modified) -> probabilities after penalty, temperature, min_p and top_p, renormalised.
function tokenProbabilities(logits, history, s) {
    var l = Float64Array.from(logits);
    applyRepetitionPenalty(l, history, s.repetitionPenalty);
    var temp = s.temperature > 0 ? s.temperature : 1, max = -Infinity, i;
    for (i = 0; i < l.length; i++) { l[i] = l[i] / temp; if (l[i] > max) max = l[i]; }
    var p = new Float64Array(l.length), sum = 0;
    for (i = 0; i < l.length; i++) { p[i] = Math.exp(l[i] - max); sum += p[i]; }
    for (i = 0; i < p.length; i++) p[i] /= sum;
    if (s.minP > 0) {
        var top = 0;
        for (i = 0; i < p.length; i++) if (p[i] > top) top = p[i];
        var floor = s.minP * top;
        for (i = 0; i < p.length; i++) if (p[i] < floor) p[i] = 0;
    }
    if (s.topP < 1) {
        var order = [];
        for (i = 0; i < p.length; i++) if (p[i] > 0) order.push(i);
        order.sort(function (a, b) { return p[b] - p[a]; });
        var total = 0; for (i = 0; i < order.length; i++) total += p[order[i]];
        var cum = 0, keep = new Set();
        for (i = 0; i < order.length; i++) { keep.add(order[i]); cum += p[order[i]] / total; if (cum >= s.topP) break; }
        for (i = 0; i < p.length; i++) if (!keep.has(i)) p[i] = 0;
    }
    sum = 0;
    for (i = 0; i < p.length; i++) sum += p[i];
    for (i = 0; i < p.length; i++) p[i] /= sum;
    return p;
}
function sampleToken(logits, history, s, rand) {
    var p = tokenProbabilities(logits, history, s), r = rand(), cum = 0, last = 0;
    for (var i = 0; i < p.length; i++) {
        if (p[i] <= 0) continue;
        last = i; cum += p[i];
        if (r < cum) return i;
    }
    return last;
}

function abortError() { var e = new Error('phone tts: generation aborted'); e.name = 'AbortError'; return e; }
function int64(values) { var a = new BigInt64Array(values.length); for (var i = 0; i < values.length; i++) a[i] = BigInt(values[i]); return a; }
function dispose(t) { if (t && t.location === 'gpu-buffer' && typeof t.dispose === 'function') t.dispose(); }
function inputType(session, name, fallback) {
    var md = session.inputMetadata;
    if (Array.isArray(md)) for (var i = 0; i < md.length; i++) if (md[i] && md[i].name === name && md[i].type) return md[i].type;
    return fallback;
}

// The model card's generation loop. o: { Tensor, sessions: {embed, lm, decoder}, inputIds: number[], voice: the four
// tensors {dtype, shape, data}, rand, sampling?, maxNewTokens?, signal? ({aborted}), kvDtype? }.
// -> { samples: Float32Array (24 kHz), tokens: speech tokens, steps, stopped }
async function generateSpeech(o) {
    var T = o.Tensor, S = o.sessions, v = o.voice, s = Object.assign({}, SAMPLING, o.sampling || {});
    var maxNew = o.maxNewTokens || s.maxNewTokens, rand = o.rand || Math.random, signal = o.signal;
    var embedOut = S.embed.outputNames[0], logitsName = 'logits';
    var pastNames = S.lm.inputNames.filter(function (n) { return n.indexOf('past_key_values') === 0; });
    var kvDtype = o.kvDtype || inputType(S.lm, pastNames[0], 'float16');
    var history = [START_SPEECH_TOKEN], tokens = [], past = {}, stopped = false, steps = 0;
    var ids = o.inputIds, mask = null, pos = null, seq = 0;
    try {
        for (var step = 0; step < maxNew; step++) {
            if (signal && signal.aborted) throw abortError();
            var feedIds = new T('int64', int64(ids), [1, ids.length]);
            var emb = (await S.embed.run({ input_ids: feedIds }))[embedOut];
            var embeds = emb;
            if (step === 0) {
                var c = v.cond_emb, hidden = emb.dims[2];
                if (c.shape[2] !== hidden) throw new Error('phone tts: voice width ' + c.shape[2] + ' != model ' + hidden);
                var cond = castData(c.data, c.dtype, emb.type);
                var joined = new cond.constructor(cond.length + emb.data.length);
                joined.set(cond); joined.set(emb.data, cond.length);
                seq = c.shape[1] + emb.dims[1];
                embeds = new T(emb.type, joined, [1, seq, hidden]);
                for (var k = 0; k < pastNames.length; k++) {
                    past[pastNames[k]] = new T(kvDtype, kvDtype === 'float16' ? new Uint16Array(0) : new Float32Array(0), [1, NUM_KV_HEADS, 0, HEAD_DIM]);
                }
                mask = []; pos = [];
                for (var j = 0; j < seq; j++) { mask.push(1); pos.push(j); }
            }
            var feeds = { inputs_embeds: embeds, attention_mask: new T('int64', int64(mask), [1, mask.length]),
                position_ids: new T('int64', int64(pos), [1, pos.length]) };
            for (var n in past) feeds[n] = past[n];
            var out = await S.lm.run(feeds);
            steps++;
            for (var pn in past) {
                var next = out[pn.replace('past_key_values', 'present')];
                if (!next) throw new Error('phone tts: model returned no ' + pn.replace('past_key_values', 'present'));
                dispose(past[pn]); past[pn] = next;
            }
            var lg = out[logitsName], V = lg.dims[2], rows = lg.dims[1];
            var all = floatLogits(lg), last = all.subarray ? all.subarray((rows - 1) * V, rows * V) : all.slice((rows - 1) * V, rows * V);
            var tok = sampleToken(last, history, s, rand);
            history.push(tok);
            if (tok === STOP_SPEECH_TOKEN) { stopped = true; break; }
            tokens.push(tok);
            ids = [tok];
            mask.push(1);
            pos = [pos[pos.length - 1] + 1];
        }
    } finally {
        for (var d in past) dispose(past[d]);
    }
    if (signal && signal.aborted) throw abortError();
    var prompt = Array.prototype.map.call(v.prompt_token.data, Number);
    var speech = prompt.concat(tokens, [SILENCE_TOKEN, SILENCE_TOKEN, SILENCE_TOKEN]);
    var dec = await S.decoder.run({
        speech_tokens: new T('int64', int64(speech), [1, speech.length]),
        speaker_embeddings: new T(v.speaker_embeddings.dtype, v.speaker_embeddings.data, v.speaker_embeddings.shape),
        speaker_features: new T(v.speaker_features.dtype, v.speaker_features.data, v.speaker_features.shape),
    });
    var wave = dec[S.decoder.outputNames[0]];
    var samples = wave.type === 'float16' ? castData(wave.data, 'float16', 'float32') : Float32Array.from(wave.data);
    return { samples: samples, tokens: tokens, steps: steps, stopped: stopped };
}

// ---- voice data: {"<name>": {dtype, shape, data: base64 little-endian}} for the four encoder outputs ----
var DTYPES = { float32: [Float32Array, 4], float16: [Uint16Array, 2], int64: [BigInt64Array, 8], int32: [Int32Array, 4] };
function b64bytes(s) {
    var bin = root.atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
function decodeVoice(json) {
    var v = {};
    VOICE_TENSORS.forEach(function (name) {
        var t = json && json[name];
        if (!t || !DTYPES[t.dtype] || !Array.isArray(t.shape) || typeof t.data !== 'string') throw new Error('phone tts: voice data has no valid ' + name);
        var d = DTYPES[t.dtype], bytes = b64bytes(t.data), count = t.shape.reduce(function (a, b) { return a * b; }, 1);
        if (bytes.length !== count * d[1]) throw new Error('phone tts: voice ' + name + ' is ' + bytes.length + ' bytes, shape needs ' + count * d[1]);
        v[name] = { dtype: t.dtype, shape: t.shape.slice(), data: new d[0](bytes.buffer, 0, count) };
    });
    return v;
}

// ---- WAV: 16-bit PCM mono ----
function encodeWav(samples, rate) {
    var n = samples.length, buf = new ArrayBuffer(44 + n * 2), d = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true);
    str(36, 'data'); d.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
        var x = Math.max(-1, Math.min(1, samples[i]));
        d.setInt16(44 + i * 2, x < 0 ? Math.round(x * 32768) : Math.round(x * 32767), true);
    }
    return buf;
}

// ---- verified download + cache ----
function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
async function verified(env, pin, buf) {
    return buf.byteLength === pin.size && hex(await env.digest(buf)) === pin.sha256;
}
async function download(env, pin, onBytes) {
    var r = await env.fetch(pin.url, { mode: 'cors', credentials: 'omit' });
    if (!r || !r.ok) throw new Error('phone tts: ' + pin.name + ' download failed (HTTP ' + (r ? r.status : '?') + ')');
    if (!r.body || typeof r.body.getReader !== 'function') { var whole = await r.arrayBuffer(); onBytes(whole.byteLength); return whole; }
    var reader = r.body.getReader(), out = new Uint8Array(pin.size), got = 0;
    for (;;) {
        var part = await reader.read();
        if (part.done) break;
        if (got + part.value.length > pin.size) throw new Error('phone tts: ' + pin.name + ' is larger than pinned');
        out.set(part.value, got); got += part.value.length;
        onBytes(got);
    }
    return got === pin.size ? out.buffer : out.buffer.slice(0, got);
}
// pins -> { bytes: {name: ArrayBuffer}, cached: {files, bytes}, fetched: {files, bytes}, notes: [] }. A cached file is
// used only if it verifies; a downloaded one is cached only after it verifies. A mismatch from the network throws
// (nothing cached); a failed download throws and leaves the files before it cached, so the next load fetches from it.
async function ensureFiles(env, pins, onProgress) {
    var cache = await env.caches.open(CACHE_NAME), total = 0, loaded = 0, out = { bytes: {}, cached: { files: 0, bytes: 0 }, fetched: { files: 0, bytes: 0 }, notes: [] };
    pins.forEach(function (p) { total += p.size; });
    for (var i = 0; i < pins.length; i++) {
        var pin = pins[i], buf = null, hit = null;
        try { hit = await cache.match(pin.url); } catch (_) { hit = null; }
        if (hit) {
            var b = await hit.arrayBuffer();
            if (await verified(env, pin, b)) { buf = b; out.cached.files++; out.cached.bytes += pin.size; }
            else { out.notes.push(pin.name + ': cached copy failed verification, refetched'); await cache.delete(pin.url); }
        }
        if (!buf) {
            var base = loaded;
            buf = await download(env, pin, function (n) { if (onProgress) onProgress(base + n, total); });
            if (!(await verified(env, pin, buf))) throw new Error('phone tts: ' + pin.name + ' hash mismatch');
            try { await cache.put(pin.url, new env.Response(buf)); }   // the Response copies the bytes (Fetch: extract a body)
            catch (e) { out.notes.push(pin.name + ': not cached (' + (e && e.name || e) + ')'); }
            out.fetched.files++; out.fetched.bytes += pin.size;
        }
        out.bytes[pin.name] = buf;
        loaded += pin.size;
        if (onProgress && out.fetched.files) onProgress(loaded, total);
    }
    return out;
}

// ---- the engine ----
// env: { fetch, digest, caches, Response, gpu (navigator.gpu), importModule(bytes, name) -> module, now() }.
// load(onEvent) emits {type:'progress', loaded, total} (model bytes, only while something downloads), {type:'loading'},
// and {type:'stage', name} before each session is created (embed, language model, decoder);
// it rejects with err.unsupported = reason when WebGPU or shader-f16 is missing.
function createEngine(env, opts) {
    opts = opts || {};
    var modelPins = opts.modelPins || MODEL_PINS, runtimePins = opts.runtimePins || RUNTIME_PINS;
    var ort = null, sessions = null, tokenizer = null;
    function unsupported(reason) { var e = new Error('phone tts unsupported: ' + reason); e.unsupported = reason; return e; }
    async function load(onEvent) {
        if (!env.gpu) throw unsupported('no WebGPU');
        var adapter = await env.gpu.requestAdapter();
        if (!adapter) throw unsupported('no WebGPU adapter');
        if (!adapter.features || !adapter.features.has('shader-f16')) throw unsupported('no shader-f16');
        var rt = await ensureFiles(env, runtimePins, function () { onEvent({ type: 'progress', loaded: 0, total: MODEL_TOTAL_BYTES }); });
        // Every file is checked (and downloaded if missing) one at a time and let go; then each session reads back only
        // its own two files just before it is created. All 470 MB held through the three creations, on top of the GPU
        // copies, is memory an iPhone tab does not have (investigation 2026-12-08 phone-tts-crashes-iphone-safari).
        var total = modelPins.reduce(function (a, p) { return a + p.size; }, 0), done = 0;
        var model = { cached: { files: 0, bytes: 0 }, fetched: { files: 0, bytes: 0 }, notes: [] };
        for (var k = 0; k < modelPins.length; k++) {
            var one = await ensureFiles(env, [modelPins[k]], function (l) { onEvent({ type: 'progress', loaded: done + l, total: total }); });
            done += modelPins[k].size;
            model.cached.files += one.cached.files; model.cached.bytes += one.cached.bytes;
            model.fetched.files += one.fetched.files; model.fetched.bytes += one.fetched.bytes;
            model.notes = model.notes.concat(one.notes);
        }
        onEvent({ type: 'loading' });
        ort = await env.importModule(rt.bytes.ort, 'ort');
        var tok = await env.importModule(rt.bytes.tokenizers, 'tokenizers');
        ort.env.wasm.wasmBinary = rt.bytes.wasm;
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        function files(names) { return modelPins.filter(function (p) { return names.indexOf(p.name) >= 0; }); }
        async function create(graph, data, extra) {
            var f = (await ensureFiles(env, files([graph, data]))).bytes;
            return ort.InferenceSession.create(new Uint8Array(f[graph]), Object.assign({ executionProviders: ['webgpu'],
                externalData: [{ path: data, data: new Uint8Array(f[data]) }] }, extra || {}));
        }
        // The KV cache stays on the GPU between steps (each present.* is fed back as past_key_values.*).
        var kvOnGpu = {};
        for (var i = 0; i < NUM_LAYERS; i++) { kvOnGpu['present.' + i + '.key'] = 'gpu-buffer'; kvOnGpu['present.' + i + '.value'] = 'gpu-buffer'; }
        onEvent({ type: 'stage', name: 'embed' });
        var embed = await create('embed_tokens_q4f16.onnx', 'embed_tokens_q4f16.onnx_data');
        onEvent({ type: 'stage', name: 'language model' });
        var lm = await create('language_model_q4f16.onnx', 'language_model_q4f16.onnx_data', { preferredOutputLocation: kvOnGpu });
        onEvent({ type: 'stage', name: 'decoder' });
        var decoder = await create('conditional_decoder_q4.onnx', 'conditional_decoder_q4.onnx_data');
        sessions = { embed: embed, lm: lm, decoder: decoder };
        var tf = (await ensureFiles(env, files(['tokenizer.json', 'tokenizer_config.json']))).bytes;
        var td = new TextDecoder();
        tokenizer = new tok.Tokenizer(JSON.parse(td.decode(tf['tokenizer.json'])), JSON.parse(td.decode(tf['tokenizer_config.json'])));
        var notes = rt.notes.concat(model.notes);
        return { cached: { files: rt.cached.files + model.cached.files, bytes: rt.cached.bytes + model.cached.bytes,
            modelFiles: model.cached.files, modelBytes: model.cached.bytes, of: modelPins.length },
            fetched: { files: rt.fetched.files + model.fetched.files, bytes: rt.fetched.bytes + model.fetched.bytes }, notes: notes,
            runtime: ORT_VERSION + ', ' + TOKENIZERS_VERSION };
    }
    async function generate(req, signal) {
        if (!sessions) throw new Error('phone tts: engine not loaded');
        var ids = tokenizer.encode(req.text).ids;
        return generateSpeech({ Tensor: ort.Tensor, sessions: sessions, inputIds: Array.from(ids, Number), voice: req.voice,
            rand: typeof req.seed === 'number' ? seededRandom(req.seed) : Math.random, signal: signal });
    }
    return { load: load, generate: generate };
}

// The engine behind a port (a worker's global scope, or an in-page pair). Requests: {id, type:'load'},
// {id, type:'generate', text, voiceKey, voice?}, {type:'abort', target}. Replies: {type:'hello'} first, then
// {id, event} while loading, and {id, ok, result | error, unsupported}.
function serveEngine(engine, port) {
    var voices = new Map(), running = new Map();
    port.onmessage = async function (e) {
        var m = e.data || {};
        if (m.type === 'abort') { var c = running.get(m.target); if (c) c.aborted = true; return; }
        try {
            if (m.type === 'load') {
                var r = await engine.load(function (ev) { port.postMessage({ id: m.id, event: ev }); });
                port.postMessage({ id: m.id, ok: true, result: r });
            } else if (m.type === 'generate') {
                if (m.voice) voices.set(m.voiceKey, m.voice);
                var voice = voices.get(m.voiceKey);
                if (!voice) throw new Error('phone tts: unknown voice ' + m.voiceKey);
                var ctl = { aborted: false };
                running.set(m.id, ctl);
                try {
                    var g = await engine.generate({ text: m.text, voice: voice, seed: m.seed }, ctl);
                    port.postMessage({ id: m.id, ok: true, result: { samples: g.samples, steps: g.steps, stopped: g.stopped, tokens: g.tokens.length } }, [g.samples.buffer]);
                } finally { running.delete(m.id); }
            } else throw new Error('phone tts: unknown request ' + m.type);
        } catch (err) {
            port.postMessage({ id: m.id, ok: false, error: String(err && err.message || err), name: err && err.name, unsupported: err && err.unsupported || null });
        }
    };
    port.postMessage({ type: 'hello' });
}

// The browser's world, for the worker and for the main-thread fallback. A module is imported from its verified
// bytes through a blob: URL, so what runs is what was hashed.
function browserEnv(scope) {
    return {
        fetch: scope.fetch.bind(scope),
        digest: function (b) { return scope.crypto.subtle.digest('SHA-256', b); },
        caches: scope.caches,
        Response: scope.Response,
        gpu: scope.navigator && scope.navigator.gpu,
        importModule: async function (bytes) {
            var url = scope.URL.createObjectURL(new scope.Blob([bytes], { type: 'text/javascript' }));
            try { return await import(url); } finally { scope.URL.revokeObjectURL(url); }
        },
        now: function () { return scope.performance.now(); },
    };
}

HC.phoneTtsCore = {
    SAMPLE_RATE: SAMPLE_RATE, START_SPEECH_TOKEN: START_SPEECH_TOKEN, STOP_SPEECH_TOKEN: STOP_SPEECH_TOKEN,
    SILENCE_TOKEN: SILENCE_TOKEN, SAMPLING: SAMPLING, MODEL_PINS: MODEL_PINS, RUNTIME_PINS: RUNTIME_PINS,
    MODEL_TOTAL_BYTES: MODEL_TOTAL_BYTES, HF_REV: HF_REV, ORT_VERSION: ORT_VERSION, TOKENIZERS_VERSION: TOKENIZERS_VERSION,
    CACHE_NAME: CACHE_NAME, f32ToF16: f32ToF16, f16ToF32: f16ToF32, castData: castData, seededRandom: seededRandom,
    applyRepetitionPenalty: applyRepetitionPenalty, tokenProbabilities: tokenProbabilities, sampleToken: sampleToken,
    generateSpeech: generateSpeech, decodeVoice: decodeVoice, encodeWav: encodeWav, hex: hex, ensureFiles: ensureFiles,
    createEngine: createEngine, serveEngine: serveEngine, browserEnv: browserEnv,
};
})(typeof window !== 'undefined' ? window : globalThis);
