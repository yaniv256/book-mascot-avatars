/* on-device-models.js — text embeddings and speaker naming on this device (open-source)
 *
 * Two capabilities run in the page so they need no GPU and no paid API (owner decision 2026-12-13):
 *   - embeddings      all-MiniLM-L6-v2 int8 (Xenova export): tokens -> last_hidden_state -> mean pooling over the
 *                     attention mask -> L2 normalisation (sentence-transformers semantics), 384 wide.
 *   - speaker_naming  WeSpeaker ResNet34-LM int8 (onnx-community export of the weights the GPU worker's "wespeaker"
 *                     model uses): 80-bin Kaldi fbank in JS (below) -> 256-wide voice vector, scored with the model's
 *                     own calibration (cohort z-score, Johnson SU tail, p_max), the same arithmetic as the worker
 *                     (gpu-worker/handler.py cohort_stats, match_speaker, speaker_p_value).
 *
 * Runtime: the page's one onnxruntime-web 1.20.1 plain wasm build (window.ort, single thread), loaded by
 * speech-detector.js for the voice detector. This file never loads a runtime of its own: when window.ort is missing
 * it waits for the detector's loader (HC.speechDetector.load). No JSEP, WebGPU or Asyncify build, no Transformers.js
 * (research: reports/On device web inference runtimes.md: those builds crash iPhone tabs).
 *
 * Files are pinned (a Hugging Face commit, or an exact npm version on jsDelivr) and checked by size and sha256 before
 * use, kept in the Cache API (CACHE_NAME), verified again when read back. Nothing downloads at page load (R12). A file
 * streams in with progress; a download cut off part way keeps what arrived (PARTIAL_SUFFIX) and the next attempt asks
 * only for the rest (HTTP Range). Each model's download publishes {kind: progress | ready | failed, model,
 * place: 'device', received, total, reason?} through env.emit, the same events the daemon's model_download messages
 * carry, so the Voice & Models menu (voice-models-menu.js) draws one download notice and state text for both places.
 *   - This device as the job's one place (voice-models.js, plan 2026-12-13-001 U10, R13): the device step waits for
 *     its model's download (job.device_waits, step.download) and then runs; a failed download fails the job
 *     (download_failed), whose offer is the daemon.
 *   - A legacy multi-step chain (an older daemon): the first job that could use a model starts its download in the
 *     background (warm); until the files are cached the device step is absent and the job goes to the next step
 *     (models-config.md "Step kinds").
 * A cached model is read back and its session created inside the device step's accept window (prepare). The model
 * bytes are let go once the session holds them. SoundSwallower (page-aligner.js) is pinned here too, as the
 * 'soundswallower' model: same download, cache and events; its runtime is its own wasm, never onnxruntime-web.
 * The aligner's G2P model ('g2p-en', the daemon's pinned g2p_en ONNX pair, 3.3 MB) runs on the page runtime for words
 * the dictionary lacks (g2pNet): downloaded and cached like the others the first time such a word is aligned, quietly
 * (no download events: it is a part of the alignment model, not a model of its own in the menu).
 *
 * Every model run goes through one queue (runQueued), so two runs of these models never overlap, and the queue yields
 * to the event loop between runs so the voice detector's frames are served in between (they share the one wasm thread).
 *
 * Pure parts (tested in node: tests/on-device-models.test.js): meanPoolNormalize, truncateTokens, kaldiFbank,
 * cohortStats, pValue, matchSpeaker, turnsFromWords, nameOnDevice.
 */
(function (root) {
'use strict';
var HC = root.HC = root.HC || {};

function log(msg) { if (HC.log) HC.log(msg); }

// ── Pins ─────────────────────────────────────────────────────────────

var HF = 'https://huggingface.co/';
var MINILM_REV = '751bff37182d3f1213fa05d7196b954e230abad9';
var WESPEAKER_REV = '6a61a1833ff2583aabeba044f5c8221f00b67ceb';
function hf(repo, rev, path, size, sha256) {
    return { name: repo.split('/').pop() + '/' + path.split('/').pop(), url: HF + repo + '/resolve/' + rev + '/' + path, size: size, sha256: sha256 };
}
var NPM = 'https://cdn.jsdelivr.net/npm/';
var SOUNDSWALLOWER = 'soundswallower@0.6.3';
// The daemon's PocketSphinx pin (model_store.rs POCKETSPHINX_COMMIT, the commit tag v5.1.1 names).
var POCKETSPHINX = '511126b492dcb267cf30d49d631946d7b61a9530';
var GH_POCKETSPHINX = 'https://raw.githubusercontent.com/cmusphinx/pocketsphinx/';
function gh(commit, path, size, sha256) {
    return { name: 'pocketsphinx/' + path.split('/').pop(), url: GH_POCKETSPHINX + commit + '/model/en-us/' + path, size: size, sha256: sha256 };
}
// The daemon's G2P pin (crates/b3-cli/src/daemon/model_store.rs G2P_REV, G2P_FILES), the same bytes.
var G2P_REV = 'a66fdc13abd4e8b6a5cfd2857a69a2d2024c8a82';
function npm(pkg, path, size, sha256) {
    return { name: pkg.split('@')[0] + '/' + path.split('/').pop(), url: NPM + pkg + '/' + path, size: size, sha256: sha256 };
}
// sha256 recomputed from a download of each file at the pinned revision (2026-12-13).
var MODELS = {
    'all-minilm-l6-v2': {
        capability: 'embeddings', dim: 384, maxTokens: 128,
        files: {
            model: hf('Xenova/all-MiniLM-L6-v2', MINILM_REV, 'onnx/model_quantized.onnx', 22972370,
                'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'),
            tokenizer: hf('Xenova/all-MiniLM-L6-v2', MINILM_REV, 'tokenizer.json', 711661,
                'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0'),
            tokenizerConfig: hf('Xenova/all-MiniLM-L6-v2', MINILM_REV, 'tokenizer_config.json', 366,
                '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3'),
        },
    },
    'wespeaker': {
        capability: 'speaker_naming', dim: 256,
        files: {
            model: hf('onnx-community/wespeaker-voxceleb-resnet34-LM', WESPEAKER_REV, 'onnx/model_quantized.onnx', 6685134,
                'f73f647730ae440ae411c2241290f42ff5b2106dd3176c897fe6fbb1950d5393'),
        },
    },
    // Word timing on this device (page-aligner.js; plan 2026-12-13-001 KTD5, R20): SoundSwallower 0.6.3, the npm
    // release the aligner evaluation measured (15.8 ms mean word-edge error against MFA). Its plain Emscripten build:
    // no Asyncify, no threads, no WebGPU. sha256 of each file computed from the npm tarball and checked equal to the
    // jsDelivr copy (2026-12-13).
    'soundswallower': {
        capability: 'alignment', runtime: 'soundswallower',
        files: {
            wasm: npm(SOUNDSWALLOWER, 'soundswallower.web.wasm', 213870, '02ffea996ee62bec979513325302ecfbbec96c68e95c5b3171094f47c7b27229'),
            js: npm(SOUNDSWALLOWER, 'soundswallower.web.js', 39520, '0825398451685a496720fc7f31c99c71abf8f3119cacdb89289b890842e0641c'),
            // The daemon's own aligner model (crates/b3-cli/src/daemon/model_store.rs pocketsphinx_entry): PocketSphinx
            // 5.1.1's US English acoustic model and CMUdict, the same bytes, so the page's word times are the daemon's.
            featparams: gh(POCKETSPHINX, 'en-us/feat.params', 164, 'c982c5f75e2a30c34d2c9ef1f6b129a5a00e67e3e927565076b58664cc2404c9'),
            mdef: gh(POCKETSPHINX, 'en-us/mdef', 2959176, '2360f9a86889c1cfee8bd618a0269387911e5fb2920a594f506b18b8c79683b0'),
            mean: gh(POCKETSPHINX, 'en-us/means', 838732, '832019e32cac12eb318964f96f469034acb12d0348eeddc3831831a100cb4dd4'),
            fdict: gh(POCKETSPHINX, 'en-us/noisedict', 56, '7295b07df2c204c4f87c6782b6be1a3859d7006d4e3864181c955d6dab105a33'),
            sendump: gh(POCKETSPHINX, 'en-us/sendump', 1969024, '8c9564c0d5bef69ca9d9bf1014abe162f071644cf02cf1fa8a483c3dc165a7a8'),
            tmat: gh(POCKETSPHINX, 'en-us/transition_matrices', 2080, 'c1f7f28ea43177be734be1f88bd7f1b9a853d0e660f8599c67c6eaeca8bb539a'),
            var: gh(POCKETSPHINX, 'en-us/variances', 838732, 'b00d696f85e96834fc10f8e5f06428d8c4db6bffdbe5845b6f69bf6efbc48fa5'),
            dict: gh(POCKETSPHINX, 'cmudict-en-us.dict', 3275645, '20b5c293e1f311fb375fe067e500ec5636f4fc7af5594967263696def9b23bfe'),
        },
    },
    // Pronunciations for words the aligner's dictionary lacks (page-aligner.js g2pPredict; plan KTD4): g2p_en 2.1.0
    // (Kyubyong Park & Jongseok Kim, Apache-2.0) exported to a word encoder and one decoder step by
    // androiddrew/g2p-en-decoder-onnx (Apache-2.0). Not a device step (runtime 'g2p'); quiet: no download events.
    'g2p-en': {
        capability: 'g2p', runtime: 'g2p', quiet: true,
        files: {
            encoder: hf('androiddrew/g2p-en-decoder-onnx', G2P_REV, 'encoder.onnx', 1611543,
                'c492a8907a8b62d7f1e311c0df469490a4e4670865a6a5d8b4b7749a38666091'),
            decoder: hf('androiddrew/g2p-en-decoder-onnx', G2P_REV, 'decoder.onnx', 1736403,
                '86953a2604f3494bf44c4d81df67c444455b4a9f0cf6f08d62fab08393bd29e1'),
        },
    },
};
// A model's ready mark: the sha256 of its weights (or of its runtime when its weights are many files, or of its first
// graph when it has two).
function readyMark(spec) { return (spec.files.model || spec.files.wasm || spec.files.encoder).sha256; }
// The standalone tokenizer of transformers.js (the same pin as phone-tts-core.js), imported from verified bytes.
var TOKENIZERS = { name: 'tokenizers.min.mjs', url: 'https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@0.2.0/dist/tokenizers.min.mjs',
    size: 36601, sha256: '258e46332101335ce8d95aed7745b19ac3b46d37f3e159a89cf894c2ea9b1d3a' };
// The wespeaker calibration and its stranger cohort: byte-equal copies of gpu-worker/calibration/wespeaker.json and
// gpu-worker/speaker_cohort/cohort-cv17-en-200x256.f32 (a test holds them equal), served from this page's static dir.
var CALIBRATION_FILES = {
    wespeaker: {
        calibration: { name: 'wespeaker.json', path: 'data/speaker-calibration/wespeaker.json', size: 488,
            sha256: 'ab036547a010d964257e59be76a462dd514f7a0662d7bc8004fcb732193521b1' },
        cohort: { name: 'cohort-cv17-en-200x256.f32', path: 'data/speaker-calibration/cohort-cv17-en-200x256.f32', size: 204800,
            sha256: 'da778c26a20f2007009d76bcd2e930cfab90629ec5c448f9d9837b1baef9ce1f' },
    },
};
var CACHE_NAME = 'b3-on-device-models-v1';
var READY_KEY = 'b3-on-device-ready:';     // localStorage: the model sha256 once every file of it is cached

// The static dir this file was served from (the app proxy may prefix it), for the calibration files.
var STATIC_BASE = (function () {
    try {
        var s = root.document && root.document.currentScript && root.document.currentScript.src;
        if (s && /js\/on-device-models\.js/.test(s)) return s.replace(/js\/on-device-models\.js.*$/, '');
    } catch (_) {}
    return '/static/open/';
})();

// ── Text: tokens, pooling ────────────────────────────────────────────

/** ids (with [CLS] first and [SEP] last) cut to max tokens, keeping the closing special token, as BERT truncation does. */
function truncateTokens(ids, max) {
    ids = Array.from(ids, Number);
    if (ids.length <= max) return ids;
    return ids.slice(0, max - 1).concat([ids[ids.length - 1]]);
}

/** last_hidden_state data [1, n, d] -> mean over the tokens whose mask is 1, then L2 normalised (Float32Array(d)). */
function meanPoolNormalize(hidden, n, d, mask) {
    var out = new Float64Array(d), count = 0;
    for (var t = 0; t < n; t++) {
        var m = mask ? Number(mask[t]) : 1;
        if (!m) continue;
        count += m;
        for (var k = 0; k < d; k++) out[k] += hidden[t * d + k] * m;
    }
    count = Math.max(count, 1e-9);
    var norm = 0;
    for (var j = 0; j < d; j++) { out[j] /= count; norm += out[j] * out[j]; }
    norm = Math.max(Math.sqrt(norm), 1e-12);
    var v = new Float32Array(d);
    for (var i = 0; i < d; i++) v[i] = out[i] / norm;
    return v;
}

// ── Voice: Kaldi fbank (torchaudio.compliance.kaldi.fbank defaults as pyannote's WeSpeaker front end uses them) ──
// 16 kHz, 25 ms Hamming window (400), 10 ms hop (160), snip_edges, DC offset removed per frame, pre-emphasis 0.97,
// 512-point FFT power spectrum, 80 triangular mel bins from 20 Hz to Nyquist on Kaldi's mel scale, log with a floor at
// float32 epsilon, no dither, no energy. Samples in [-1, 1] are scaled by 32768 first (Kaldi reads 16-bit integers).
// The same algorithm as transformers.js WeSpeakerFeatureExtractor (and onnx-community's preprocessor_config.json:
// sampling_rate 16000, num_mel_bins 80, frame_length 25, frame_shift 10, dither 0, round_to_power_of_two, snip_edges,
// window hamming, mean-normalised features); written out here rather than imported.

var FB = { rate: 16000, win: 400, hop: 160, nfft: 512, bins: 80, lowHz: 20, preemph: 0.97, floor: 1.1920928955078125e-07, minFrames: 9 };
var _fbTables = null;
function fbankTables() {
    if (_fbTables) return _fbTables;
    var N = FB.win, nfft = FB.nfft, half = nfft / 2;
    var window = new Float64Array(N);
    for (var n = 0; n < N; n++) window[n] = 0.54 - 0.46 * Math.cos(2 * Math.PI * n / (N - 1));
    var mel = function (f) { return 1127 * Math.log(1 + f / 700); };
    var lo = mel(FB.lowHz), hi = mel(FB.rate / 2), delta = (hi - lo) / (FB.bins + 1), binHz = FB.rate / nfft;
    var banks = [];   // per mel bin: {start, weights} over fft bins 0..half-1 (Nyquist bin weight is 0, as in Kaldi)
    for (var b = 0; b < FB.bins; b++) {
        var left = lo + b * delta, center = left + delta, right = center + delta, start = -1, w = [];
        for (var i = 0; i < half; i++) {
            var m = mel(binHz * i);
            var x = Math.max(0, Math.min((m - left) / (center - left), (right - m) / (right - center)));
            if (x > 0) { if (start < 0) start = i; w.length = i - start + 1; w[i - start] = x; }
        }
        for (var z = 0; z < w.length; z++) w[z] = w[z] || 0;
        banks.push({ start: start, weights: Float64Array.from(w) });
    }
    var rev = new Uint16Array(nfft), bits = Math.log2(nfft);
    for (var r = 0; r < nfft; r++) { var y = 0; for (var k = 0; k < bits; k++) y |= ((r >> k) & 1) << (bits - 1 - k); rev[r] = y; }
    var cos = new Float64Array(half), sin = new Float64Array(half);
    for (var t = 0; t < half; t++) { cos[t] = Math.cos(-2 * Math.PI * t / nfft); sin[t] = Math.sin(-2 * Math.PI * t / nfft); }
    _fbTables = { window: window, banks: banks, rev: rev, cos: cos, sin: sin };
    return _fbTables;
}

function fftInPlace(re, im, T) {
    var n = re.length, i, j, tr, ti;
    for (i = 0; i < n; i++) { j = T.rev[i]; if (j > i) { tr = re[i]; re[i] = re[j]; re[j] = tr; ti = im[i]; im[i] = im[j]; im[j] = ti; } }
    for (var size = 2; size <= n; size <<= 1) {
        var halfSize = size >> 1, step = n / size;
        for (i = 0; i < n; i += size) {
            for (j = 0; j < halfSize; j++) {
                var c = T.cos[j * step], s = T.sin[j * step], a = i + j, b = a + halfSize;
                tr = re[b] * c - im[b] * s; ti = re[b] * s + im[b] * c;
                re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
            }
        }
    }
}

/** samples (Float32Array, 16 kHz, [-1, 1]) -> {frames, bins, data: Float32Array(frames * bins)}: log mel energies. */
function kaldiFbank(samples) {
    var T = fbankTables(), N = FB.win, nfft = FB.nfft;
    var frames = samples.length < N ? 0 : 1 + Math.floor((samples.length - N) / FB.hop);
    var data = new Float32Array(frames * FB.bins);
    var re = new Float64Array(nfft), im = new Float64Array(nfft), power = new Float64Array(nfft / 2);
    for (var f = 0; f < frames; f++) {
        var off = f * FB.hop, mean = 0, i;
        for (i = 0; i < N; i++) mean += samples[off + i] * 32768;
        mean /= N;
        var prev = samples[off] * 32768 - mean;
        for (i = 0; i < N; i++) {
            var x = samples[off + i] * 32768 - mean;
            re[i] = (x - FB.preemph * (i === 0 ? x : prev)) * T.window[i];
            prev = x;
        }
        for (i = N; i < nfft; i++) re[i] = 0;
        for (i = 0; i < nfft; i++) im[i] = 0;
        fftInPlace(re, im, T);
        for (i = 0; i < nfft / 2; i++) power[i] = re[i] * re[i] + im[i] * im[i];
        for (var b = 0; b < FB.bins; b++) {
            var bank = T.banks[b], e = 0;
            for (var k = 0; k < bank.weights.length; k++) e += power[bank.start + k] * bank.weights[k];
            data[f * FB.bins + b] = Math.log(Math.max(e, FB.floor));
        }
    }
    return { frames: frames, bins: FB.bins, data: data };
}

/** Subtract each bin's mean over the frames (pyannote's WeSpeaker front end, preprocessor fbank_centering_span null). */
function centerFbank(fb) {
    var mean = new Float64Array(fb.bins), f, b;
    for (f = 0; f < fb.frames; f++) for (b = 0; b < fb.bins; b++) mean[b] += fb.data[f * fb.bins + b];
    for (b = 0; b < fb.bins; b++) mean[b] /= Math.max(fb.frames, 1);
    var out = new Float32Array(fb.data.length);
    for (f = 0; f < fb.frames; f++) for (b = 0; b < fb.bins; b++) out[f * fb.bins + b] = fb.data[f * fb.bins + b] - mean[b];
    return { frames: fb.frames, bins: fb.bins, data: out };
}

// ── Voice: calibration (gpu-worker/handler.py, same arithmetic) ─────────

function unit(v) {
    var n = 0, i;
    for (i = 0; i < v.length; i++) n += v[i] * v[i];
    n = Math.sqrt(n);
    var out = new Float64Array(v.length);
    if (!(n > 0) || !isFinite(n)) return null;
    for (i = 0; i < v.length; i++) out[i] = v[i] / n;
    return out;
}

/** Mean and sd (population) of v's cosine similarity to each cohort row (cohort: Float32Array rows * dim, unit rows). */
function cohortStats(v, cohort, dim) {
    var u = unit(v), rows = cohort.length / dim, sum = 0, sq = 0;
    for (var r = 0; r < rows; r++) {
        var s = 0;
        for (var k = 0; k < dim; k++) s += cohort[r * dim + k] * u[k];
        sum += s; sq += s * s;
    }
    var mean = sum / rows;
    return { mean: mean, sd: Math.sqrt(Math.max(sq / rows - mean * mean, 0)) };
}

/** P(a stranger's symmetric score >= z): the upper tail of the model's fitted Johnson SU. */
function pValue(z, tail) {
    var x = tail.a + tail.b * Math.asinh((z - tail.loc) / tail.scale);
    return 0.5 * erfc(x / Math.SQRT2);
}
function erfc(x) {   // Numerical Recipes erfcc, |error| < 1.2e-7 everywhere
    var z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    var r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
        t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
}

/** A print row of a reference clip: the vector, then its cohort mean and sd (dim + 2 wide), as the worker makes them. */
function printRow(v, cal) {
    var q = cohortStats(v, cal.cohortRows, cal.dim);
    var row = Array.from(v, Number);
    row.push(q.mean, q.sd);
    return row;
}

/**
 * (v, prints {NAME: [row, ...]}, cal) -> {name, p, z}: the known person whose row gives v the highest symmetric z (so the
 * lowest p), named only when p <= cal.p_max; otherwise name is null. p is null when nothing could be scored.
 */
function matchSpeaker(v, prints, cal) {
    var u = v && unit(v);
    if (!cal || !u || u.length !== cal.dim) return { name: null, p: null, z: null };
    var q = cohortStats(u, cal.cohortRows, cal.dim), bestName = null, bestZ = null;
    Object.keys(prints || {}).forEach(function (name) {
        (prints[name] || []).forEach(function (row) {
            if (!row || row.length !== cal.dim + 2) return;
            var r = unit(row.slice(0, cal.dim)), rm = row[cal.dim], rs = row[cal.dim + 1];
            if (!r || !(rs > 0) || !isFinite(rm)) return;
            var cos = 0;
            for (var k = 0; k < cal.dim; k++) cos += u[k] * r[k];
            var z = 0.5 * ((cos - q.mean) / q.sd + (cos - rm) / rs);
            if (bestZ === null || z > bestZ) { bestZ = z; bestName = name; }
        });
    });
    if (bestZ === null) return { name: null, p: null, z: null };
    var p = pValue(bestZ, cal.tail);
    return { name: p <= cal.p_max ? bestName : null, p: p, z: bestZ };
}

/** Symmetric calibrated z between two voice vectors (both scored against the cohort). */
function pairZ(a, b, cal) {
    var ua = unit(a), ub = unit(b), qa = cohortStats(ua, cal.cohortRows, cal.dim), qb = cohortStats(ub, cal.cohortRows, cal.dim), cos = 0;
    for (var k = 0; k < cal.dim; k++) cos += ua[k] * ub[k];
    return 0.5 * ((cos - qa.mean) / qa.sd + (cos - qb.mean) / qb.sd);
}

// ── Voice: turns and names from words already transcribed ─────────────

var TURN_GAP_S = 0.5;      // a pause this long between words starts a new turn
var TURN_MIN_S = 1.0;      // a turn shorter than this is not scored alone (the worker's TURN_MIN_S)
var PIECE_MAX_S = 4.0;     // one model run covers at most this much audio (~0.5 s of the shared thread on an iPhone)

/** words [{word, start, end}] (seconds) -> turns [{start, end, words: [index]}], split at pauses of TURN_GAP_S. */
function turnsFromWords(words) {
    var idx = [];
    (words || []).forEach(function (w, i) { if (w && isFinite(w.start) && isFinite(w.end) && w.end >= w.start) idx.push(i); });
    idx.sort(function (a, b) { return words[a].start - words[b].start; });
    var turns = [], cur = null;
    idx.forEach(function (i) {
        var w = words[i];
        if (cur && w.start - cur.end <= TURN_GAP_S) { cur.end = Math.max(cur.end, w.end); cur.words.push(i); }
        else { cur = { start: w.start, end: w.end, words: [i] }; turns.push(cur); }
    });
    return turns;
}

function meanVector(vectors, weights) {
    var dim = vectors[0].length, out = new Float64Array(dim);
    vectors.forEach(function (v, i) { var u = unit(v), w = weights ? weights[i] : 1; if (u) for (var k = 0; k < dim; k++) out[k] += u[k] * w; });
    return unit(out);
}

/**
 * Speaker naming onto words already transcribed, on this device. The worker diarizes with pyannote (speaker turns from
 * the audio) and then scores voices; this device has no diarization model, so a turn is a run of words without a
 * pause longer than TURN_GAP_S. Each turn of at least TURN_MIN_S gets its own voice vector (pieces of at most
 * PIECE_MAX_S averaged) and is scored against the prints; a turn naming nobody joins an earlier unnamed speaker whose
 * voice it matches at the model's p_max, else becomes a new letter; a shorter turn takes the speaker of the nearest
 * scored turn. With no scored turn at all, all the speech is one speaker, scored once.
 *
 * ctx: {words, text, duration, samples (Float32Array 16 kHz), prints, cal, embed: async (Float32Array) -> vector}.
 * Resolves the standard diarized_json body (models-config.md "Speaker naming"; local_server.py _diarized).
 */
async function nameOnDevice(ctx) {
    var words = ctx.words || [], cal = ctx.cal, rate = FB.rate;
    var turns = turnsFromWords(words);
    async function voiceOf(start, end) {
        var a = Math.max(0, Math.floor(start * rate)), b = Math.min(ctx.samples.length, Math.ceil(end * rate));
        var pieces = [], weights = [], step = Math.round(PIECE_MAX_S * rate);
        for (var s = a; s < b; s += step) {
            var e = Math.min(b, s + step);
            if (e - s < FB.win * 3 && pieces.length) break;   // a sliver at the end adds nothing
            var v = await ctx.embed(ctx.samples.subarray(s, e));
            if (v) { pieces.push(v); weights.push(e - s); }
        }
        return pieces.length ? meanVector(pieces, weights) : null;
    }
    var scored = [];
    for (var i = 0; i < turns.length; i++) {
        var t = turns[i];
        if (t.end - t.start < TURN_MIN_S) continue;
        t.vector = await voiceOf(t.start, t.end);
        if (!t.vector) continue;
        t.match = matchSpeaker(t.vector, ctx.prints, cal);
        scored.push(t);
    }
    if (!scored.length && turns.length) {
        var all = { start: turns[0].start, end: turns[turns.length - 1].end, words: [] };
        turns.forEach(function (x) { all.words = all.words.concat(x.words); });
        all.vector = await voiceOf(all.start, all.end);
        if (all.vector) { all.match = matchSpeaker(all.vector, ctx.prints, cal); turns = [all]; scored = [all]; }
    }
    // Speakers: a name, or a letter for a voice nobody known matched (joined to an earlier unnamed voice it matches).
    var letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', unnamed = [], named = {};
    scored.forEach(function (x) {
        if (x.match.name) { x.speaker = x.match.name; named[x.speaker] = true; return; }
        var best = null, bestZ = null;
        unnamed.forEach(function (u) {
            var z = pairZ(x.vector, u.vector, cal);
            if (pValue(z, cal.tail) <= cal.p_max && (bestZ === null || z > bestZ)) { bestZ = z; best = u; }
        });
        if (best) { x.speaker = best.label; best.members.push(x); best.vector = meanVector(best.members.map(function (m) { return m.vector; }), best.members.map(function (m) { return m.end - m.start; })); }
        else { var label = letters.charAt(unnamed.length) || ('S' + unnamed.length); unnamed.push({ label: label, vector: x.vector, members: [x] }); x.speaker = label; }
    });
    turns.forEach(function (x) {
        if (x.speaker || !scored.length) return;
        var mid = (x.start + x.end) / 2, near = null, gap = Infinity;
        scored.forEach(function (s) { var d = mid < s.start ? s.start - mid : mid > s.end ? mid - s.end : 0; if (d < gap) { gap = d; near = s; } });
        x.speaker = near.speaker;
    });
    // One entry per speaker: its p from all of its scored speech (the worker joins a speaker's segments the same way).
    var bySpeaker = {}, order = [];
    turns.forEach(function (x) {
        if (!x.speaker) return;
        if (!bySpeaker[x.speaker]) { bySpeaker[x.speaker] = []; order.push(x.speaker); }
        if (x.vector) bySpeaker[x.speaker].push(x);
    });
    var speakers = order.map(function (label) {
        var mem = bySpeaker[label], entry = { label: label, name: null, p: null };
        if (mem.length) {
            var v = meanVector(mem.map(function (m) { return m.vector; }), mem.map(function (m) { return m.end - m.start; }));
            var m = matchSpeaker(v, ctx.prints, cal);
            entry.p = m.p;
            if (named[label]) entry.name = label;
        }
        return entry;
    });
    var wordSpeaker = {};
    turns.forEach(function (x) { x.words.forEach(function (i) { wordSpeaker[i] = x.speaker || null; }); });
    var outWords = words.map(function (w, i) { return { word: w.word, start: w.start, end: w.end, speaker: wordSpeaker[i] || null }; });
    var segments = turns.filter(function (x) { return x.speaker; }).map(function (x, n) {
        return { type: 'transcript.text.segment', id: 'seg_' + n, speaker: x.speaker, start: x.start, end: x.end,
            text: x.words.map(function (i) { return String(words[i].word).trim(); }).join(' ').trim() };
    });
    var ends = words.map(function (w) { return w.end; }).filter(isFinite);
    return { task: 'transcribe', model: ctx.model || 'wespeaker', transcription_model: null, language: null,
        duration: ctx.duration || (ends.length ? Math.max.apply(null, ends) : 0), text: ctx.text || '', segments: segments,
        speakers: speakers, calibration: cal ? { model: cal.model, dim: cal.dim, tail: cal.tail, p_max: cal.p_max } : null,
        second_opinion: null, words: outWords, b3_on_device: { turns: turns.length, scored: scored.length } };
}

// ── Files: verified download into the Cache API ───────────────────────

function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
async function verified(env, pin, buf) { return buf.byteLength === pin.size && hex(await env.digest(buf)) === pin.sha256; }

// The bytes of a download cut off part way, kept under the file's URL with this query so the next attempt resumes.
var PARTIAL_SUFFIX = 'b3-partial=1';
function partialKey(pin) { return pin.url + (pin.url.indexOf('?') < 0 ? '?' : '&') + PARTIAL_SUFFIX; }

async function cacheOf(env) {
    try { return env.caches ? await env.caches.open(CACHE_NAME) : null; } catch (_) { return null; }
}

/**
 * pin -> ArrayBuffer. A cached copy is used only if it verifies. Without opts.offline a missing (or bad) copy is
 * downloaded, verified and cached; with it, a miss throws (err.notCached): nothing touches the network.
 * opts.onBytes(received): called as the body streams in (bytes of this file, resumed bytes included).
 */
async function fileBytes(env, pin, opts) {
    var cache = await cacheOf(env), hit = null;
    if (cache) { try { hit = await cache.match(pin.url); } catch (_) { hit = null; } }
    if (hit) {
        var b = await hit.arrayBuffer();
        if (await verified(env, pin, b)) return b;
        try { await cache.delete(pin.url); } catch (_) {}
    }
    if (opts && opts.offline) { var miss = new Error('on-device: ' + pin.name + ' is not downloaded'); miss.notCached = true; throw miss; }
    return download(env, cache, pin, (opts && opts.onBytes) || function () {});
}

/**
 * Stream one pinned file into a buffer of its pinned size. A kept partial is resumed with a Range request (a 200
 * instead of a 206 starts over). Cut off part way: what arrived is kept for the next attempt. Complete: verified by
 * size and sha256, then cached; a mismatch caches nothing and drops the partial.
 */
async function download(env, cache, pin, onBytes) {
    var have = null;
    if (cache) {
        try {
            var part = await cache.match(partialKey(pin));
            if (part) { have = new Uint8Array(await part.arrayBuffer()); if (!(have.length > 0 && have.length < pin.size)) have = null; }
        } catch (_) { have = null; }
    }
    var init = { mode: 'cors', credentials: 'omit' };
    if (have) init.headers = { Range: 'bytes=' + have.length + '-' };
    var r = await env.fetch(pin.url, init);
    if (!r || !r.ok) throw new Error('on-device: ' + pin.name + ' download failed (HTTP ' + (r ? r.status : '?') + ')');
    var buf = new Uint8Array(pin.size), got = 0;
    if (have && r.status === 206) { buf.set(have); got = have.length; }
    have = null;
    onBytes(got);
    function take(chunk) {
        if (got + chunk.length > pin.size) throw new Error('on-device: ' + pin.name + ' is larger than its pin');
        buf.set(chunk, got);
        got += chunk.length;
        onBytes(got);
    }
    try {
        var reader = r.body && typeof r.body.getReader === 'function' ? r.body.getReader() : null;
        if (reader) {
            for (;;) {
                var step = await reader.read();
                if (step.done) break;
                take(step.value);
            }
        } else {
            take(new Uint8Array(await r.arrayBuffer()));
        }
    } catch (e) {
        if (cache && got > 0 && got < pin.size) {
            try { await cache.put(partialKey(pin), new env.Response(buf.slice(0, got).buffer)); } catch (_) {}
        }
        throw new Error('on-device: ' + pin.name + ' download stopped at ' + got + ' of ' + pin.size + ' bytes (' + (e && e.message || e) + ')');
    }
    if (cache) { try { await cache.delete(partialKey(pin)); } catch (_) {} }
    if (got !== pin.size || !(await verified(env, pin, buf.buffer))) throw new Error('on-device: ' + pin.name + ' hash mismatch');
    if (cache) { try { await cache.put(pin.url, new env.Response(buf.buffer)); } catch (e) { log('[OnDevice] ' + pin.name + ' not cached (' + (e && e.name || e) + ')'); } }
    return buf.buffer;
}

function staticPin(pin) { return Object.assign({}, pin, { url: STATIC_BASE + pin.path }); }

// ── The engine ───────────────────────────────────────────────────────

/**
 * env: {fetch, digest, caches, Response, importModule(bytes) -> module, ort() -> the page's ort or null,
 * loadOrt() -> Promise (the voice detector's loader), storage (localStorage-like), decodeAudio(ArrayBuffer, rate) ->
 * Promise<Float32Array mono at rate>, idb (optional {get(key), put(key, value)}), yield() -> Promise,
 * emit (optional, (event) -> void: the model download events)}.
 */
function createEngine(env) {
    var sessions = {};       // model -> Promise<{session, tokenizer?}>
    var warming = {};        // model -> Promise (the download running now)
    var progress = {};       // model -> {received, total} while downloading; {failed: reason} after a failed one
    var watchers = {};       // model -> [fn(received, total)] of jobs waiting on the download
    var calibrations = {};   // model -> Promise<cal>
    var prints = new Map();  // model|modelSha|sampleId -> row
    var queue = Promise.resolve();

    function readyFlag(model) { try { return env.storage && env.storage.getItem(READY_KEY + model); } catch (_) { return null; } }
    function setReady(model, v) { try { if (env.storage) { if (v) env.storage.setItem(READY_KEY + model, v); else env.storage.removeItem(READY_KEY + model); } } catch (_) {} }
    function pinsOf(model) { var m = MODELS[model]; return Object.keys(m.files).map(function (k) { return m.files[k]; }); }
    function allPins(model) { var pins = pinsOf(model); if (MODELS[model].files.tokenizer) pins.push(TOKENIZERS); return pins; }
    function emit(e) {
        if (MODELS[e.model] && MODELS[e.model].quiet) return;
        if (typeof env.emit === 'function') { try { env.emit(e); } catch (_) {} }
    }
    var g2pNets = null;      // Promise<the G2P network>

    /** Model runs one at a time; the event loop runs between them (the voice detector shares the thread). */
    function runQueued(fn) {
        var run = queue.then(function () { return env.yield ? env.yield() : null; }).then(fn);
        queue = run.catch(function () {});
        return run;
    }

    async function runtime() {
        var ort = env.ort();
        if (ort && ort.InferenceSession) return ort;
        if (typeof env.loadOrt === 'function') await env.loadOrt();
        ort = env.ort();
        if (!ort || !ort.InferenceSession) throw new Error('on-device: the page runtime (onnxruntime-web) is not loaded');
        return ort;
    }

    /** Sessions are made from cached files only (offline): the device step never downloads. */
    function session(model) {
        if (sessions[model]) return sessions[model];
        var p = (async function () {
            var spec = MODELS[model];
            var ort = await runtime();
            var bytes = await fileBytes(env, spec.files.model, { offline: true });
            var tokenizer = null;
            if (spec.files.tokenizer) {
                var mod = await env.importModule(await fileBytes(env, TOKENIZERS, { offline: true }), 'tokenizers');
                var td = new TextDecoder();
                tokenizer = new mod.Tokenizer(JSON.parse(td.decode(await fileBytes(env, spec.files.tokenizer, { offline: true }))),
                    JSON.parse(td.decode(await fileBytes(env, spec.files.tokenizerConfig, { offline: true }))));
            }
            var t0 = env.now ? env.now() : 0;
            var s = await runQueued(function () { return ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] }); });
            bytes = null;   // the session holds the weights now
            log('[OnDevice] ' + model + ' session ready in ' + Math.round((env.now ? env.now() : 0) - t0) + ' ms');
            return { ort: ort, session: s, tokenizer: tokenizer };
        })();
        sessions[model] = p;
        p.catch(function (e) {
            if (sessions[model] === p) delete sessions[model];
            if (e && e.notCached) setReady(model, null);
        });
        return p;
    }

    /**
     * Download (once) every file a model needs into the cache. Resolves when it is ready. Publishes the download
     * events (progress as the bytes arrive, at most one per whole percent; then ready, or failed with the reason) and
     * calls onProgress(received, total) of every job waiting on it. A model already marked ready resolves at once and
     * publishes nothing.
     */
    function warm(model, onProgress) {
        if (!MODELS[model]) return Promise.reject(new Error('on-device: unknown model ' + model));
        if (ready(model) && !warming[model]) return Promise.resolve();
        if (typeof onProgress === 'function') (watchers[model] = watchers[model] || []).push(onProgress);
        if (warming[model]) return warming[model];
        var p = (async function () {
            var t0 = env.now ? env.now() : 0;
            var pins = allPins(model), total = pins.reduce(function (a, f) { return a + f.size; }, 0), done = 0, lastPct = -1;
            function tell(received) {
                progress[model] = { received: received, total: total };
                (watchers[model] || []).forEach(function (fn) { try { fn(received, total); } catch (_) {} });
                var pct = Math.floor(100 * received / total);
                if (pct === lastPct) return;
                lastPct = pct;
                emit({ kind: 'progress', model: model, place: 'device', received: received, total: total });
            }
            tell(0);
            for (var i = 0; i < pins.length; i++) {   // one file at a time, each let go
                await fileBytes(env, pins[i], { onBytes: function (n) { tell(done + n); } });
                done += pins[i].size;
                tell(done);
            }
            if (CALIBRATION_FILES[model]) await calibration(model);
            if (MODELS[model].runtime !== 'soundswallower') await runtime();
            setReady(model, readyMark(MODELS[model]));
            log('[OnDevice] ' + model + ' downloaded and verified in ' + Math.round((env.now ? env.now() : 0) - t0) + ' ms');
        })();
        warming[model] = p;
        delete progress[model];
        p.then(function () {
            delete warming[model]; delete progress[model]; delete watchers[model];
            emit({ kind: 'ready', model: model, place: 'device', total: allPins(model).reduce(function (a, f) { return a + f.size; }, 0) });
        }, function (e) {
            var reason = String(e && e.message || e).replace(/^on-device: /, '');
            log('[OnDevice] ' + model + ' download failed: ' + reason);
            delete warming[model]; delete watchers[model];
            progress[model] = { failed: reason };
            emit({ kind: 'failed', model: model, place: 'device', received: 0, total: allPins(model).reduce(function (a, f) { return a + f.size; }, 0), reason: reason });
        });
        return p;
    }

    /** True when the model's files are cached (or its session exists): the device step may take a job. */
    function ready(model) {
        if (!MODELS[model]) return false;
        return readyFlag(model) === readyMark(MODELS[model]);
    }

    /** The menu's state of a model on this device (R3): ready | downloading (received, total) | failed | not_downloaded. */
    function status(model) {
        if (!MODELS[model]) return { state: 'not_downloaded', total: 0 };
        var total = allPins(model).reduce(function (a, f) { return a + f.size; }, 0), p = progress[model];
        if (warming[model]) return { state: 'downloading', received: p ? p.received : 0, total: total };
        if (ready(model)) return { state: 'ready', total: total };
        if (p && p.failed) return { state: 'failed', reason: p.failed, total: total };
        return { state: 'not_downloaded', total: total };
    }

    function calibration(model) {
        if (calibrations[model]) return calibrations[model];
        var files = CALIBRATION_FILES[model];
        var p = (async function () {
            var cal = JSON.parse(new TextDecoder().decode(await fileBytes(env, staticPin(files.calibration))));
            var rows = new Float32Array(await fileBytes(env, staticPin(files.cohort)));
            if (cal.model !== model || !(cal.dim > 0) || rows.length % cal.dim || !(cal.p_max > 0)) throw new Error('on-device: ' + model + ' calibration is incomplete');
            return { model: cal.model, dim: cal.dim, tail: cal.tail, p_max: cal.p_max, cohortRows: rows };
        })();
        calibrations[model] = p;
        p.catch(function () { if (calibrations[model] === p) delete calibrations[model]; });
        return p;
    }

    /** texts -> Float32Array[] (unit length), all-MiniLM-L6-v2. */
    async function embed(texts) {
        var s = await session('all-minilm-l6-v2'), spec = MODELS['all-minilm-l6-v2'], out = [];
        for (var i = 0; i < texts.length; i++) {
            var enc = s.tokenizer.encode(String(texts[i]));
            var ids = truncateTokens(enc.ids, spec.maxTokens), n = ids.length;
            var big = function (f) { var a = new BigInt64Array(n); for (var k = 0; k < n; k++) a[k] = BigInt(f(k)); return a; };
            var feeds = { input_ids: new s.ort.Tensor('int64', big(function (k) { return ids[k]; }), [1, n]),
                attention_mask: new s.ort.Tensor('int64', big(function () { return 1; }), [1, n]),
                token_type_ids: new s.ort.Tensor('int64', big(function () { return 0; }), [1, n]) };
            var r = await runQueued(function () { return s.session.run(feeds); });
            out.push(meanPoolNormalize(r.last_hidden_state.data, n, spec.dim, null));
        }
        return out;
    }

    /** Float32Array mono 16 kHz -> Float32Array(256), or null for audio too short to embed (under 9 frames). */
    async function speakerEmbedding(samples) {
        var s = await session('wespeaker');
        var fb = centerFbank(kaldiFbank(samples));
        if (fb.frames < FB.minFrames) return null;
        var r = await runQueued(function () {
            return s.session.run({ input_features: new s.ort.Tensor('float32', fb.data, [1, fb.frames, fb.bins]) });
        });
        var key = Object.keys(r)[0];
        return Float32Array.from(r[key].data);
    }

    async function audio16k(bytes) { return env.decodeAudio(bytes, FB.rate); }

    /** The print row of one reference sample: memory, then IndexedDB, then computed (and stored in both). */
    async function samplePrint(model, sample, cal) {
        var key = model + '|' + MODELS[model].files.model.sha256.slice(0, 16) + '|' + (sample.id || '');
        if (sample.id && prints.has(key)) return prints.get(key);
        if (sample.id && env.idb) { try { var hit = await env.idb.get(key); if (hit && hit.length === cal.dim + 2) { prints.set(key, hit); return hit; } } catch (_) {} }
        var samples = await audio16k(sample.bytes);
        var v = await speakerEmbedding(samples.length > 15 * FB.rate ? samples.subarray(0, 15 * FB.rate) : samples);
        if (!v) return null;
        var row = printRow(v, cal);
        if (sample.id) { prints.set(key, row); if (env.idb) { try { await env.idb.put(key, row); } catch (_) {} } }
        return row;
    }

    /** {blob bytes, samples [{name, id, bytes}], transcript {text, words}} -> the diarized_json body. */
    async function nameSpeakers(model, job) {
        var cal = await calibration(model), byName = {};
        for (var i = 0; i < job.samples.length; i++) {
            var smp = job.samples[i], row = null;
            try { row = await samplePrint(model, smp, cal); } catch (e) { log('[OnDevice] sample ' + (smp.id || smp.name) + ' skipped: ' + (e && e.message || e)); }
            if (row) (byName[smp.name] = byName[smp.name] || []).push(row);
        }
        var samples = await audio16k(job.audio);
        return nameOnDevice({ model: model, words: job.transcript.words, text: job.transcript.text, duration: samples.length / FB.rate,
            samples: samples, prints: byName, cal: cal, embed: speakerEmbedding });
    }

    /**
     * The device step of one job (gpu-chain.js deviceStep): {ready(), download(onProgress), prepare(), run(request)},
     * or null when the model does not run on this device. ready() of a model not yet downloaded starts its download
     * (warm) and answers false: a legacy chain moves on. A job whose one place is this device awaits download(), which
     * is the same download (R13).
     */
    function device(capability, model, context) {
        var spec = MODELS[model];
        if (!spec || spec.capability !== capability || spec.runtime) return null;
        if (capability === 'speaker_naming' && !(context && context.transcript)) return null;
        return {
            ready: function () {
                if (ready(model)) return true;
                warm(model).catch(function () {});
                return false;
            },
            download: function (onProgress) { return warm(model, onProgress); },
            prepare: function () {
                var p = session(model);
                return CALIBRATION_FILES[model] ? p.then(function () { return calibration(model); }) : p;
            },
            run: async function (request) {
                var body;
                if (capability === 'embeddings') {
                    var req = JSON.parse(typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body));
                    var input = Array.isArray(req.input) ? req.input : [req.input];
                    var vecs = await embed(input);
                    body = { object: 'list', model: model, data: vecs.map(function (v, i) { return { object: 'embedding', index: i, embedding: Array.from(v) }; }),
                        usage: { prompt_tokens: 0, total_tokens: 0 } };
                } else {
                    body = await nameSpeakers(model, context);
                }
                return { status: 200, headers: { 'content-type': 'application/json', 'x-b3-model': model }, body: JSON.stringify(body) };
            },
        };
    }

    /**
     * The aligner's G2P network: the 'g2p-en' pair downloaded (once, cached) and opened on the page runtime.
     * {encode(ids) -> Promise<Float32Array hidden>, step(token, hidden) -> Promise<{next, logits}>, exclusive(fn)}:
     * exclusive runs fn (one word's whole decode) as one queued model run. A failure is not kept: the next ask retries.
     */
    function g2pNet() {
        if (g2pNets) return g2pNets;
        var p = (async function () {
            await warm('g2p-en');
            var ort = await runtime(), files = MODELS['g2p-en'].files, t0 = env.now ? env.now() : 0;
            var open = async function (pin) {
                var bytes = await fileBytes(env, pin, { offline: true });
                return runQueued(function () { return ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] }); });
            };
            var encoder = await open(files.encoder), decoder = await open(files.decoder);
            log('[OnDevice] g2p-en sessions ready in ' + Math.round((env.now ? env.now() : 0) - t0) + ' ms');
            return {
                encode: async function (ids) {
                    var r = await encoder.run({ graphemes: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [ids.length]) });
                    return Float32Array.from(r.hidden.data);
                },
                step: async function (token, hidden) {
                    var r = await decoder.run({ token: new ort.Tensor('int64', BigInt64Array.from([BigInt(token)]), [1]),
                        hidden: new ort.Tensor('float32', Float32Array.from(hidden), [1, hidden.length]) });
                    return { next: Float32Array.from(r.next_hidden.data), logits: Float32Array.from(r.logits.data) };
                },
                exclusive: runQueued,
            };
        })();
        g2pNets = p;
        p.catch(function (e) {
            if (g2pNets === p) g2pNets = null;
            if (e && e.notCached) setReady('g2p-en', null);
        });
        return p;
    }

    return { device: device, warm: warm, ready: ready, status: status, embed: embed, speakerEmbedding: speakerEmbedding,
        calibration: calibration, session: session, runQueued: runQueued, g2pNet: g2pNet,
        /** A cached, verified file of `model` (never downloads). A file gone from the cache unmarks the model, so its
         *  next use downloads it again. */
        read: function (pin, model) {
            return fileBytes(env, pin, { offline: true }).catch(function (e) { if (e && e.notCached && model) setReady(model, null); throw e; });
        } };
}

// ── The page's world ─────────────────────────────────────────────────

function idbStore() {
    var idb = root.indexedDB;
    if (!idb) return null;
    var opening = null;
    function db() {
        if (opening) return opening;
        opening = new Promise(function (ok, fail) {
            var r = idb.open('b3-on-device-models', 1);
            r.onupgradeneeded = function () { r.result.createObjectStore('prints'); };
            r.onsuccess = function () { ok(r.result); };
            r.onerror = function () { fail(r.error); };
        });
        opening.catch(function () { opening = null; });
        return opening;
    }
    function tx(mode, fn) {
        return db().then(function (d) {
            return new Promise(function (ok, fail) {
                var t = d.transaction('prints', mode), req = fn(t.objectStore('prints'));
                t.oncomplete = function () { ok(req && req.result); };
                t.onerror = function () { fail(t.error); };
            });
        });
    }
    return { get: function (k) { return tx('readonly', function (s) { return s.get(k); }); },
        put: function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }); } };
}

async function decodeAudioBrowser(bytes, rate) {
    var AC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!AC) throw new Error('on-device: no OfflineAudioContext to decode audio');
    var probe = new AC(1, 1, rate);
    var decoded = await new Promise(function (ok, fail) {
        var p = probe.decodeAudioData(bytes.slice(0), ok, fail);
        if (p && typeof p.then === 'function') p.then(ok, fail);
    });
    // Mixed to mono and resampled to `rate` by the browser's own renderer.
    var frames = Math.max(1, Math.ceil(decoded.duration * rate));
    var ctx = new AC(1, frames, rate), src = ctx.createBufferSource();
    src.buffer = decoded; src.connect(ctx.destination); src.start(0);
    var rendered = await ctx.startRendering();
    return rendered.getChannelData(0);
}

function browserEnv() {
    return {
        fetch: root.fetch.bind(root),
        digest: function (b) { return root.crypto.subtle.digest('SHA-256', b); },
        caches: root.caches,
        Response: root.Response,
        importModule: async function (bytes) {
            var url = root.URL.createObjectURL(new root.Blob([bytes], { type: 'text/javascript' }));
            try { return await import(url); } finally { root.URL.revokeObjectURL(url); }
        },
        ort: function () { return root.ort || null; },
        loadOrt: function () { return HC.speechDetector && typeof HC.speechDetector.load === 'function' ? HC.speechDetector.load() : Promise.resolve(); },
        storage: root.localStorage,
        decodeAudio: decodeAudioBrowser,
        idb: idbStore(),
        now: function () { return root.performance.now(); },
        yield: function () { return new Promise(function (r) { setTimeout(r, 0); }); },
        // The Voice & Models menu draws the download notice and the state text from these (voice-models-menu.js).
        emit: function (e) { if (HC.voiceModelsMenu && typeof HC.voiceModelsMenu.download === 'function') HC.voiceModelsMenu.download(e); },
    };
}

var api = {
    MODELS: MODELS, TOKENIZERS: TOKENIZERS, CALIBRATION_FILES: CALIBRATION_FILES, CACHE_NAME: CACHE_NAME, FB: FB,
    PARTIAL_SUFFIX: PARTIAL_SUFFIX, READY_KEY: READY_KEY,
    TURN_GAP_S: TURN_GAP_S, TURN_MIN_S: TURN_MIN_S, PIECE_MAX_S: PIECE_MAX_S,
    truncateTokens: truncateTokens, meanPoolNormalize: meanPoolNormalize, kaldiFbank: kaldiFbank, centerFbank: centerFbank,
    cohortStats: cohortStats, pValue: pValue, matchSpeaker: matchSpeaker, printRow: printRow, pairZ: pairZ,
    turnsFromWords: turnsFromWords, nameOnDevice: nameOnDevice, fileBytes: fileBytes, createEngine: createEngine,
    browserEnv: browserEnv,
};
var engine = null;
/** The page's engine, made on first use (nothing is fetched until a job asks for a model). */
api.engine = function () {
    if (!engine) engine = createEngine(browserEnv());
    return engine;
};
/** The state of a model on this device for the menu, without making the engine or starting anything. */
api.status = function (model) {
    if (engine) return engine.status(model);
    var spec = MODELS[model];
    if (!spec) return { state: 'not_downloaded', total: 0 };
    var total = Object.keys(spec.files).reduce(function (a, k) { return a + spec.files[k].size; }, 0) + (spec.files.tokenizer ? TOKENIZERS.size : 0);
    var flag = null;
    try { flag = root.localStorage && root.localStorage.getItem(READY_KEY + model); } catch (_) {}
    return flag && flag === readyMark(spec) ? { state: 'ready', total: total } : { state: 'not_downloaded', total: total };
};
/** The device step for a job, or null (gpu.js). */
api.device = function (capability, model, context) {
    if (!(root.document && root.fetch && root.crypto && root.crypto.subtle)) return null;
    try { return api.engine().device(capability, model, context); } catch (e) { log('[OnDevice] ' + (e && e.message || e)); return null; }
};
HC.onDeviceModels = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
