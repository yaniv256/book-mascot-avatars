/* page-aligner.js — word times for speech made on this device: SoundSwallower forced alignment (open-source)
 *
 * Plan 2026-12-13-001 U10 (R20, R21, R22; KTD4, KTD5). The phone voice (phone-tts.js: Chatterbox Turbo on this device)
 * makes 24 kHz PCM and no word times. Speech is aligned where it was made (plan clarification (c)), so each sentence's
 * audio is aligned to its text here, on the page, with SoundSwallower 0.6.3 (PocketSphinx compiled to wasm, the npm
 * release the aligner evaluation measured: 15.8 ms mean word-edge error against MFA, ~/work/aligner-eval/results.md).
 * Settings are the evaluation's: 16 kHz, no language model, bestpath false, one decoder reused for the page's life (a
 * new decoder per clip grew the wasm heap ~10 MB each), a missing segmentation is a failed alignment.
 *
 *   normalize(text)          {words, tokens: [{text, word}]}: a line-for-line port of the daemon's normaliser
 *                            (crates/b3-cli/src/daemon/engine/align.rs normalize): acronyms spelled ("GPT-6" -> g p t
 *                            six), clock times read out ("8:01" -> eight oh one), numbers, ordinals and years to words.
 *   readWav(buf)             {samples (mono Float32Array), rate} from a PCM16 / float32 WAV.
 *   resample(x, from, to)    windowed-sinc resampler (pure JS: node and the page give identical samples).
 *   createAligner(env)       {ready(), warm(), align(samples16k, text), alignWav(wav, text), decoders()}
 *   page()                   the page's aligner: createAligner's interface over the worker (started on the first
 *                            alignment; nothing loads before a phone-voice reply).
 *
 * Files: the 'soundswallower' model of on-device-models.js (runtime js + wasm + en-us model, 10.1 MB, pinned by sha256,
 * downloaded on first use with the same progress events and Cache API store as the other on-device models). The
 * runtime is SoundSwallower's own plain Emscripten build (no Asyncify, no pthreads, no WebGPU); it never touches the
 * page's onnxruntime-web. Its glue module is imported from the verified bytes with one change: its unused
 * `import { Blob } from "blob-polyfill"` line becomes a module-local `fetch` that serves the verified model files from
 * memory, so the module cannot reach the network at all.
 *
 * The acoustic model and dictionary are the daemon's (PocketSphinx 5.1.1 en-us and CMUdict, the same pinned bytes,
 * with its feat.params), and a clip is decoded as one utterance (full_utt, as the daemon's ps_process_raw), so the
 * page's word times are the daemon's to the frame (plan KTD4). That decode is one call of about 27 ms per second of
 * speech, so it runs in a module worker (page-aligner-worker.js, serveAligner / workerAligner below): the page's
 * thread only passes messages, the model files and the G2P answers.
 *
 * Pronunciations as the daemon's (align.rs ensure_word, KTD4): CMUdict, then the g2p_en model for a word CMUdict lacks
 * (g2pPredict below, the daemon's engine/g2p.rs decode on the same pinned ONNX pair, run by on-device-models.js on the
 * page's plain wasm runtime and downloaded only when such a word first appears), then letter spelling.
 * Partial alignment as the daemon's (align.rs SKIP_MAX): when the whole text does not fit the audio, one word may be
 * missing anywhere (a skip grammar built with SoundSwallower's own FSG calls), else the last 1..TAIL_DROP_MAX tokens
 * are dropped; the words the audio does not hold come back in `missing`, with no time.
 */
(function (root) {
'use strict';
var HC = root.HC = root.HC || {};
function log(msg) { if (HC.log) HC.log('[PageAligner] ' + msg); }
var SCRIPT_SRC = root.document && root.document.currentScript ? root.document.currentScript.src : '';

var MODEL = 'soundswallower';
var RATE = 16000;
// The page worker's hang budget per alignment: at least this long, or this much per second of audio (workerAligner).
var HANG_MIN_MS = 10000, HANG_MS_PER_SEC = 5000;
var MIN_SAMPLES = RATE / 10;       // audio shorter than 100 ms is a failed alignment (align.rs)
var GLUE_IMPORT = 'import { Blob } from "blob-polyfill";';
// Served to the decoder by name from memory (config key -> model file key in on-device-models' pins); feat.params is
// handed over as the JSON SoundSwallower reads (featParamsJson).
var MODEL_FILES = { mdef: 'mdef', mean: 'mean', var: 'var', sendump: 'sendump', tmat: 'tmat', featparams: 'featparams',
    fdict: 'fdict', dict: 'dict' };
var GLUE_SHIM = 'let __b3Files = null;\n' +
    'export function __b3SetFiles(f) { __b3Files = f; }\n' +
    // The module's own fetch: the model files handed over by __b3SetFiles, nothing else (no network).
    'const fetch = async function (path) {\n' +
    '  const b = __b3Files && __b3Files[path];\n' +
    '  if (!b) return { ok: false, statusText: "not provided" };\n' +
    '  return { ok: true, blob: async () => ({ arrayBuffer: async () => b }), json: async () => JSON.parse(new TextDecoder().decode(b)) };\n' +
    '};\n';

/** PocketSphinx's feat.params text ("-key value" lines) as SoundSwallower's featparams JSON: yes/no as booleans,
 *  numbers as numbers, the rest as strings. */
function featParamsJson(text) {
    var out = {};
    text.split('\n').forEach(function (line) {
        var m = /^\s*-(\S+)\s+(\S+)\s*$/.exec(line);
        if (!m) return;
        var v = m[2];
        out[m[1]] = v === 'yes' ? true : v === 'no' ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
    });
    return JSON.stringify(out);
}

// Partial alignment: align.rs SKIP_MAX, SKIP_LOGP, TAIL_DROP_MAX (the worker's aligner.py has the same).
var SKIP_MAX = 1;
var SKIP_LOGP = -100000;       // logmath units (base 1.0001; the search shifts it right by 10): about -10 nats
var TAIL_DROP_MAX = 3;
var PARTIAL_SEARCH = '_b3_partial';
// An unknown word this short also gets its spelling beside the G2P variants (align.rs SPELL_ALSO_MAX_LEN).
var SPELL_ALSO_MAX_LEN = 4;

// ── Text normaliser: crates/b3-cli/src/daemon/engine/align.rs, same rules ─────────

var ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
var TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function belowHundred(n) {
    if (n < 20) return ONES[n];
    if (n % 10 === 0) return TENS[n / 10];
    return TENS[Math.floor(n / 10)] + '-' + ONES[n % 10];
}
function belowThousand(n) {
    var h = Math.floor(n / 100), r = n % 100;
    if (h === 0) return belowHundred(r);
    if (r === 0) return ONES[h] + ' hundred';
    return ONES[h] + ' hundred and ' + belowHundred(r);
}
/** num2words lang="en" cardinal ("one hundred and five", "two thousand and twenty-six"). */
function cardinal(n) {
    if (n >= 1e12) return String(n).split('').map(function (d) { return ONES[+d]; }).join(' ');
    if (n < 1000) return belowThousand(n);
    var parts = [], rest = n;
    [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']].forEach(function (s) {
        if (rest >= s[0]) { parts.push(belowThousand(Math.floor(rest / s[0])) + ' ' + s[1]); rest %= s[0]; }
    });
    if (rest > 0) parts.push(rest < 100 ? 'and ' + belowHundred(rest) : belowThousand(rest));
    return parts.join(' ');
}
function ordinal(n) {
    var card = cardinal(n), i = Math.max(card.lastIndexOf(' '), card.lastIndexOf('-'));
    var head = i >= 0 ? card.slice(0, i + 1) : '', last = i >= 0 ? card.slice(i + 1) : card;
    var irregular = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
    last = irregular[last] || (/y$/.test(last) ? last.slice(0, -1) + 'ieth' : last + 'th');
    return head + last;
}
function year(n) {
    var hi = Math.floor(n / 100), lo = n % 100;
    if (n >= 2000 && n < 2010) return cardinal(n);
    if (lo === 0) return belowHundred(hi) + ' hundred';
    if (lo < 10) return belowHundred(hi) + ' oh ' + ONES[lo];
    return belowHundred(hi) + ' ' + belowHundred(lo);
}
function clock(h, m) {
    var hour = cardinal(h);
    if (m === 0) return hour + " o'clock";
    if (m < 10) return hour + ' oh ' + ONES[m];
    return hour + ' ' + belowHundred(m);
}

function isAsciiAlnum(c) { return /^[A-Za-z0-9]$/.test(c); }
function isDigit(c) { return c >= '0' && c <= '9'; }
function allDigits(s) { return s.length > 0 && /^[0-9]+$/.test(s); }
function trimWhere(s, keep) {
    var a = 0, b = s.length;
    while (a < b && !keep(s[a])) a++;
    while (b > a && !keep(s[b - 1])) b--;
    return s.slice(a, b);
}
function trimChar(s, ch) { return trimWhere(s, function (c) { return c !== ch; }); }

/** Typographic characters folded to ASCII; emoji and other non-ASCII symbols dropped. */
function fold(text) {
    var out = '';
    for (var ch of String(text || '')) {
        if (/[‘’ʼ`]/.test(ch)) out += "'";
        else if (/[‐-–]/.test(ch)) out += '-';
        else if (/[—―]/.test(ch)) out += ' ';
        else if (ch.charCodeAt(0) < 128 && ch.length === 1) out += ch;
        else if (/\s/u.test(ch)) out += ' ';
    }
    return out;
}

function pushWords(words, out) { words.split(/[ -]/).forEach(function (w) { if (w) out.push(w); }); }
function numberWords(digits, out) {
    if (digits.length <= 12) pushWords(cardinal(parseInt(digits, 10)), out);
    else digits.split('').forEach(function (d) { out.push(ONES[+d]); });
}
function acronymCore(run) {
    var caps = function (s) { return s.length >= 2 && /^[A-Z]+$/.test(s); };
    if (caps(run)) return run;
    return /s$/.test(run) && caps(run.slice(0, -1)) ? run.slice(0, -1) : null;
}

function pieceTokens(piece, out) {
    var p = trimWhere(piece, function (c) { return isAsciiAlnum(c) || c === '%'; });
    if (!p) return;
    var colon = p.indexOf(':');
    if (colon >= 0) {
        var h = p.slice(0, colon), rest = p.slice(colon + 1), m = (rest.match(/^[0-9]*/) || [''])[0];
        if (h.length && h.length <= 2 && allDigits(h) && m.length === 2) {
            var hh = parseInt(h, 10), mm = parseInt(m, 10);
            if (hh <= 24 && mm < 60) { pushWords(clock(hh, mm), out); pieceTokens(rest.slice(2), out); return; }
        }
    }
    var digits = (p.match(/^[0-9]*/) || [''])[0];
    if (digits.length && digits.length <= 12) {
        var suffix = p.slice(digits.length).toLowerCase();
        if (suffix === 'st' || suffix === 'nd' || suffix === 'rd' || suffix === 'th') { pushWords(ordinal(parseInt(digits, 10)), out); return; }
    }
    if (p.indexOf('.') >= 0 && p.split('.').every(allDigits)) {
        p.split('.').forEach(function (part, i) { if (i > 0) out.push('point'); numberWords(part, out); });
        return;
    }
    if (p.indexOf(',') >= 0) {
        var cs = p.split(',');
        if (cs[0].length && cs[0].length <= 3 && allDigits(cs[0]) && cs.slice(1).every(function (x) { return x.length === 3 && allDigits(x); })) {
            numberWords(cs.join(''), out);
            return;
        }
    }
    if (p.length === 4 && allDigits(p)) {
        var y = parseInt(p, 10);
        if (y >= 1100 && y < 2100) { pushWords(year(y), out); return; }
    }
    var run = '', kind = 0;   // 1 letters (and apostrophes), 2 digits
    function flush() {
        if (!run) return;
        if (kind === 2) numberWords(run, out);
        else {
            var w = trimChar(run, "'"), core = acronymCore(w);
            if (core) core.split('').forEach(function (c) { out.push(c.toLowerCase()); });
            else if (w) out.push(w.toLowerCase());
        }
        run = '';
    }
    for (var i = 0; i < p.length; i++) {
        var c = p[i], k;
        if (/[A-Za-z']/.test(c)) k = 1;
        else if (isDigit(c)) k = 2;
        else if (c === '%') { flush(); out.push('percent'); kind = 0; continue; }
        else if (c === '&') { flush(); out.push('and'); kind = 0; continue; }
        else k = 0;
        if (k !== kind) { flush(); kind = k; }
        if (k !== 0) run += c;
    }
    flush();
}

/** Text -> {words: written words, tokens: [{text, word}]}: the spoken tokens to align and the word each came from. */
function normalize(text) {
    var norm = { words: [], tokens: [] };
    fold(text).split(/\s+/).forEach(function (raw) {
        if (!raw) return;
        var written = trimChar(trimWhere(raw, function (c) { return isAsciiAlnum(c) || c === '%' || c === '$'; }), '$');
        if (!written) return;
        var spoken = [];
        written.split(/[-/_+=*~|\\]/).forEach(function (piece) { pieceTokens(piece, spoken); });
        spoken = spoken.map(function (t) { return trimChar(t.replace(/[^a-z']/g, ''), "'"); }).filter(Boolean);
        if (!spoken.length) return;
        var idx = norm.words.length;
        norm.words.push(written);
        spoken.forEach(function (t) { norm.tokens.push({ text: t, word: idx }); });
    });
    return norm;
}

// Letter names in the en-us phone set: the last-resort pronunciation of a word the dictionary lacks (align.rs).
var LETTERS = { a: 'EY', b: 'B IY', c: 'S IY', d: 'D IY', e: 'IY', f: 'EH F', g: 'JH IY', h: 'EY CH', i: 'AY', j: 'JH EY',
    k: 'K EY', l: 'EH L', m: 'EH M', n: 'EH N', o: 'OW', p: 'P IY', q: 'K Y UW', r: 'AA R', s: 'EH S', t: 'T IY',
    u: 'Y UW', v: 'V IY', w: 'D AH B AH L Y UW', x: 'EH K S', y: 'W AY', z: 'Z IY' };
function spellOut(word) {
    var phones = word.split('').map(function (c) { return LETTERS[c]; }).filter(Boolean);
    return phones.length ? phones.join(' ') : null;
}

// ── G2P: crates/b3-cli/src/daemon/engine/g2p.rs, the same decode ─────

// g2p_en 2.1.0's phoneme list, the decoder's 74 logits in order.
var PHONEMES = ['<pad>', '<unk>', '<s>', '</s>', 'AA0', 'AA1', 'AA2', 'AE0', 'AE1', 'AE2', 'AH0', 'AH1', 'AH2', 'AO0', 'AO1',
    'AO2', 'AW0', 'AW1', 'AW2', 'AY0', 'AY1', 'AY2', 'B', 'CH', 'D', 'DH', 'EH0', 'EH1', 'EH2', 'ER0', 'ER1', 'ER2', 'EY0',
    'EY1', 'EY2', 'F', 'G', 'HH', 'IH0', 'IH1', 'IH2', 'IY0', 'IY1', 'IY2', 'JH', 'K', 'L', 'M', 'N', 'NG', 'OW0', 'OW1',
    'OW2', 'OY0', 'OY1', 'OY2', 'P', 'R', 'S', 'SH', 'T', 'TH', 'UH0', 'UH1', 'UH2', 'UW', 'UW0', 'UW1', 'UW2', 'V', 'W',
    'Y', 'Z', 'ZH'];
var G2P = { unk: 1, endOfWord: 2, start: 2, end: 3, maxSteps: 20, beam: 3, altMargin: 2.0, maxWord: 40 };
var f32 = Math.fround;

/** Log-softmax in float32, summed in order (g2p.rs log_softmax). */
function logSoftmax(logits) {
    var max = -Infinity, i;
    for (i = 0; i < logits.length; i++) if (logits[i] > max) max = f32(logits[i]);
    var sum = 0;
    for (i = 0; i < logits.length; i++) sum = f32(sum + f32(Math.exp(f32(logits[i] - max))));
    var lse = f32(max + f32(Math.log(sum))), out = new Float32Array(logits.length);
    for (i = 0; i < logits.length; i++) out[i] = f32(logits[i] - lse);
    return out;
}

/**
 * Pronunciations of one [a-z']+ word from the g2p_en network: g2p_en's own greedy answer first, then the beam's
 * hypotheses within G2P.altMargin of the beam's best, at most G2P.beam in all, ARPAbet without stress. net:
 * {encode(Int64 grapheme ids as numbers) -> Promise<Float32Array hidden>, step(token, hidden) -> Promise<{next, logits}>}.
 */
async function g2pPredict(word, net) {
    if (!/[a-z]/.test(word) || word.length > G2P.maxWord) return [];
    var ids = word.split('').map(function (c) { return c >= 'a' && c <= 'z' ? 3 + c.charCodeAt(0) - 97 : G2P.unk; });
    ids.push(G2P.endOfWord);
    var encoded = await net.encode(ids);
    async function step(token, hidden) {
        var r = await net.step(token, hidden);
        return { next: r.next, lp: logSoftmax(r.logits) };
    }
    var greedy = [], token = G2P.start, hidden = encoded, k, r;
    for (var g = 0; g < G2P.maxSteps; g++) {
        r = await step(token, hidden);
        token = 0;
        for (k = 1; k < r.lp.length; k++) if (r.lp[k] >= r.lp[token]) token = k;   // the last of equal maxima (Rust max_by)
        if (token === G2P.end) break;
        greedy.push(token);
        hidden = r.next;
    }
    var beam = [{ s: 0, toks: [], last: G2P.start, hidden: encoded }], done = [];
    var byScore = function (a, b) { return b.s - a.s; };   // stable: equal scores keep their order
    for (var n = 0; n < G2P.maxSteps; n++) {
        var next = [];
        for (var b = 0; b < beam.length; b++) {
            r = await step(beam[b].last, beam[b].hidden);
            var order = [];
            for (k = 0; k < r.lp.length; k++) order.push(k);
            var lp = r.lp;
            order.sort(function (x, y) { return lp[y] - lp[x]; });
            for (var o = 0; o < G2P.beam; o++) {
                k = order[o];
                var sc = f32(beam[b].s + lp[k]);
                if (k === G2P.end) done.push({ s: sc, toks: beam[b].toks });
                else if (k > G2P.end) next.push({ s: sc, toks: beam[b].toks.concat([k]), last: k, hidden: r.next });
            }
        }
        next.sort(byScore);
        next = next.slice(0, G2P.beam);
        var bestDone = -Infinity;
        done.forEach(function (d) { if (d.s > bestDone) bestDone = d.s; });
        next = next.filter(function (x) { return x.s > bestDone - G2P.altMargin; });
        if (!next.length) break;
        beam = next;
    }
    if (!done.length && beam.length) {
        var top = beam[0];
        beam.forEach(function (x) { if (x.s >= top.s) top = x; });
        done.push({ s: top.s, toks: top.toks });
    }
    done.sort(byScore);
    var best = done.length ? done[0].s : 0;
    var spell = function (toks) { return toks.map(function (t) { return PHONEMES[t].replace(/[0-9]+$/, ''); }).join(' '); };
    var out = greedy.length ? [spell(greedy)] : [];
    done.forEach(function (d) {
        if (d.s < best - G2P.altMargin || !d.toks.length) return;
        var pron = spell(d.toks);
        if (out.indexOf(pron) < 0 && out.length < G2P.beam) out.push(pron);
    });
    return out;
}

// ── Partial alignment: align.rs skip_grammar and place, the same ─────

/**
 * The grammar that lets up to SKIP_MAX of n tokens be missing: {states, start, final, words: [[from, to, token]],
 * nulls: [[from, to, logp]]}. Layer s counts the words skipped so far; state (i, s) = i * (SKIP_MAX + 1) + s; the
 * final state is (n, SKIP_MAX). The search follows one null arc per word exit, so every run of skips has its own arc.
 */
function skipGrammar(n) {
    var layers = SKIP_MAX + 1, state = function (i, s) { return i * layers + s; }, fin = state(n, SKIP_MAX);
    var words = [], nulls = [];
    for (var i = 0; i < n; i++) {
        for (var s = 0; s < layers; s++) {
            words.push([state(i, s), state(i + 1, s), i]);
            for (var k = 1; k <= SKIP_MAX - s; k++) {
                if (i + k > n) break;
                nulls.push([state(i, s), i + k === n ? fin : state(i + k, s + k), SKIP_LOGP * k]);
            }
        }
    }
    for (var t = 0; t < SKIP_MAX; t++) nulls.push([state(n, t), fin, 0]);
    return { states: (n + 1) * layers, start: state(0, 0), final: fin, words: words, nulls: nulls };
}

/** Segments of a skip decode on their tokens (each on the earliest token of its name): per token its segment or null;
 *  null when they are not a subsequence of the tokens. */
function place(segs, toks) {
    if (!segs.length) return null;
    var out = toks.map(function () { return null; }), at = 0;
    for (var i = 0; i < segs.length; i++) {
        while (at < toks.length && toks[at] !== segs[i].word) at++;
        if (at === toks.length) return null;
        out[at++] = segs[i];
    }
    return out;
}

function minKept(n) { return Math.ceil(n / 2); }

// ── Audio ────────────────────────────────────────────────────────────

/** WAV bytes (PCM 16-bit or float 32-bit, any channels) -> {samples: Float32Array mono, rate}. */
function readWav(buf) {
    var dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
    var tag = function (o) { return String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3)); };
    if (dv.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
    var fmt = null, off = 12;
    while (off + 8 <= dv.byteLength) {
        var id = tag(off), size = dv.getUint32(off + 4, true), body = off + 8;
        if (id === 'fmt ') fmt = { format: dv.getUint16(body, true), channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
        else if (id === 'data') {
            if (!fmt) throw new Error('WAV data before fmt');
            var bytes = fmt.bits / 8, frames = Math.floor(Math.min(size, dv.byteLength - body) / (bytes * fmt.channels));
            var out = new Float32Array(frames);
            for (var i = 0; i < frames; i++) {
                var sum = 0;
                for (var ch = 0; ch < fmt.channels; ch++) {
                    var at = body + (i * fmt.channels + ch) * bytes;
                    if (fmt.format === 3 && fmt.bits === 32) sum += dv.getFloat32(at, true);
                    else if (fmt.format === 1 && fmt.bits === 16) sum += dv.getInt16(at, true) / 32768;
                    else throw new Error('WAV format ' + fmt.format + '/' + fmt.bits + ' bit is not read here');
                }
                out[i] = sum / fmt.channels;
            }
            return { samples: out, rate: fmt.rate };
        }
        off = body + size + (size & 1);
    }
    throw new Error('WAV has no data');
}

/** Band-limited resampling: a Hann-windowed sinc low-pass at 95% of the lower Nyquist. Same samples in node and page. */
function resample(x, from, to) {
    if (from === to) return x;
    var ratio = from / to, n = Math.floor(x.length / ratio), out = new Float32Array(n);
    var fc = Math.min(1, to / from) * 0.95, half = Math.ceil(16 / Math.min(1, to / from));
    for (var i = 0; i < n; i++) {
        var t = i * ratio, c = Math.floor(t), sum = 0;
        for (var k = c - half + 1; k <= c + half; k++) {
            if (k < 0 || k >= x.length) continue;
            var d = t - k, a = Math.PI * fc * d;
            var s = a === 0 ? 1 : Math.sin(a) / a, w = 0.5 * (1 + Math.cos(Math.PI * d / half));
            sum += x[k] * fc * s * w;
        }
        out[i] = sum;
    }
    return out;
}

// ── The aligner ──────────────────────────────────────────────────────

function alignError(msg) { var e = new Error('align_failed: ' + msg); e.alignFailed = true; return e; }
function baseWord(w) { var m = /^(.*)\((\d+)\)$/.exec(w); return m ? m[1] : w; }
function isFiller(w) { return !w || w[0] === '<' || w[0] === '[' || w[0] === '+' || w[0] === '('; }

/**
 * env: {models: an on-device-models engine ({warm(model, onProgress), ready(model), read(pin)}), pins (MODELS
 * .soundswallower.files), importModule(text) -> Promise<module>, yield() -> Promise, now() -> ms, g2p (optional:
 * {pronounce(word) -> Promise<string[]>}, asked only for a word the dictionary lacks; without it such words are
 * letter-spelled)}.
 */
function createAligner(env) {
    var decoding = null;    // Promise<{ss, decoder}>: made once, kept for the page's life
    var made = 0;           // decoders constructed (one, ever)
    var queue = Promise.resolve();
    var g2pCache = {}, g2pBroken = false;

    function ready() { return env.models.ready(MODEL); }
    function warm() { return env.models.warm(MODEL); }

    function decoder() {
        if (decoding) return decoding;
        var p = (async function () {
            var t0 = env.now ? env.now() : 0;
            await warm();
            var pins = env.pins;
            var glue = new TextDecoder().decode(await env.models.read(pins.js, MODEL));
            if (glue.indexOf(GLUE_IMPORT) !== 0) throw new Error('soundswallower glue is not the pinned build');
            var mod = await env.importModule(GLUE_SHIM + glue.slice(GLUE_IMPORT.length));
            var files = {};
            for (var key in MODEL_FILES) {
                var bytes = new Uint8Array(await env.models.read(pins[MODEL_FILES[key]], MODEL));
                if (key === 'featparams') bytes = new TextEncoder().encode(featParamsJson(new TextDecoder().decode(bytes)));
                files['b3/' + key] = bytes;
            }
            mod.__b3SetFiles(files);
            var ss = await mod.default({ locateFile: function (p) { return p; }, wasmBinary: await env.models.read(pins.wasm, MODEL),
                print: function () {}, printErr: function () {} });
            var config = { samprate: RATE, bestpath: false, loglevel: 'ERROR', hmm: 'b3' };
            for (var k in MODEL_FILES) config[k] = 'b3/' + k;
            var d = new ss.Decoder(config);
            made++;
            try { await d.initialize(); } finally { mod.__b3SetFiles(null); files = null; }
            log('decoder ready in ' + Math.round((env.now ? env.now() : 0) - t0) + ' ms');
            return { ss: ss, decoder: d, added: {} };
        })();
        decoding = p;
        p.catch(function (e) { log('decoder failed: ' + (e && e.message || e)); if (decoding === p) decoding = null; });
        return p;
    }

    async function g2pPronounce(word) {
        if (!env.g2p || g2pBroken) return [];
        if (g2pCache[word]) return g2pCache[word];
        try {
            var prons = await env.g2p.pronounce(word);
            g2pCache[word] = prons;
            return prons;
        } catch (e) {
            // No model (offline, no runtime): letters from now on, as the daemon does without its G2P model.
            g2pBroken = true;
            log('G2P model unavailable, out-of-vocabulary words are letter-spelled: ' + (e && e.message || e));
            return [];
        }
    }

    // Every token in the dictionary (align.rs ensure_word): CMUdict, else the first pronouncer (G2P, then letters)
    // whose pronunciations the decoder accepts, a short unknown word also getting its spelling beside the G2P
    // variants. False for a token nobody can pronounce.
    async function ensureWord(st, word) {
        if (st.added[word]) return true;
        var known = null;
        try { known = st.decoder.lookup_word(word); } catch (_) { known = null; }
        if (known) return true;
        var letters = spellOut(word);
        var sources = [g2pPronounce, function () { return letters ? [letters] : []; }];
        for (var i = 0; i < sources.length; i++) {
            var prons = (await sources[i](word)).filter(function (x) { return x && x.trim(); });
            if (i < sources.length - 1 && prons.length && word.length <= SPELL_ALSO_MAX_LEN && letters && prons.indexOf(letters) < 0) {
                prons = prons.concat([letters]);
            }
            var n = 0;
            for (var j = 0; j < prons.length; j++) {
                try { st.decoder.add_words([n === 0 ? word : word + '(' + (n + 1) + ')', prons[j]]); n++; }
                catch (_) { /* a phone the acoustic model lacks */ }
            }
            if (n) { st.added[word] = true; return true; }
        }
        return false;
    }

    // The active search over the clip as one utterance: [{word, b, d, w}] without fillers and null arcs; [] when the
    // search did not reach its final state.
    async function segments(st, samples) {
        var d = st.decoder, seg;
        if (env.yield) await env.yield();
        d.start();
        try { d.process_audio(samples, false, true); } finally { d.stop(); }
        try { seg = d.get_alignment({ align_level: 1 }); } catch (_) { return []; }
        return (seg && seg.w ? seg.w : []).filter(function (w) { return !isFiller(w.t); })
            .map(function (w) { return { word: baseWord(w.t), b: w.b, d: w.d, w: w.w }; });
    }

    async function strict(st, samples, toks) {
        try { st.decoder.set_align_text(toks.join(' ')); } catch (e) { throw alignError('alignment grammar rejected'); }
        var segs = await segments(st, samples);
        if (segs.length !== toks.length || segs.some(function (x, i) { return x.word !== toks[i]; })) return null;
        return segs;
    }

    // The skip grammar through SoundSwallower's own FSG calls (as its set_grammar builds one); the decoder takes the
    // grammar over (decoder_set_fsg does not add a reference: freeing it after would free the live search).
    async function skipping(st, samples, toks) {
        var ss = st.ss, d = st.decoder, g = skipGrammar(toks.length), allocs = [];
        function cstr(text) {
            var bytes = new TextEncoder().encode(text + '\0'), at = ss._malloc(bytes.length);
            ss.HEAPU8.set(bytes, at);
            allocs.push(at);
            return at;
        }
        var fsg = 0;
        try {
            fsg = ss._fsg_model_init(cstr(PARTIAL_SEARCH), ss._decoder_logmath(d.cdecoder), d.get_config('lw'), g.states);
            if (!fsg) throw alignError('partial alignment grammar not made');
            var wids = toks.map(function (t) { return ss._fsg_model_word_add(fsg, cstr(t)); });
            g.words.forEach(function (a) { ss._fsg_model_trans_add(fsg, a[0], a[1], 0, wids[a[2]]); });
            g.nulls.forEach(function (a) { ss._fsg_model_null_trans_add(fsg, a[0], a[1], a[2]); });
            ss._fsg_set_states(fsg, g.start, g.final);
            if (ss._decoder_set_fsg(d.cdecoder, fsg) < 0) throw alignError('partial alignment grammar rejected');
            fsg = 0;
        } finally {
            if (fsg) ss._fsg_model_free(fsg);
            allocs.forEach(function (at) { ss._free(at); });
        }
        return place(await segments(st, samples), toks);
    }

    // Per token its segment or null (not in the audio): the strict alignment, else a partial one (align.rs
    // token_times); null when neither fits.
    async function tokenSegments(st, samples, toks) {
        var got = await strict(st, samples, toks);
        if (got) return got;
        var n = toks.length, need = minKept(n);
        got = await skipping(st, samples, toks);
        var timed = got ? got.filter(Boolean).length : 0;
        if (timed >= need) { log('partial, ' + timed + ' of ' + n + ' tokens (a word skipped)'); return got; }
        for (var drop = 1; drop <= TAIL_DROP_MAX; drop++) {
            if (n < drop + Math.max(need, 1)) break;
            got = await strict(st, samples, toks.slice(0, n - drop));
            if (got) {
                log('partial, ' + (n - drop) + ' of ' + n + ' tokens (the last ' + drop + ' dropped)');
                for (var k = 0; k < drop; k++) got.push(null);
                return got;
            }
        }
        return null;
    }

    async function alignNow(samples, text) {
        var norm = normalize(text);
        if (!norm.tokens.length) return { words: [], missing: [] };
        if (!samples || samples.length < MIN_SAMPLES) throw alignError('audio shorter than 100 ms');
        var st = await decoder();
        var kept = [];
        for (var i = 0; i < norm.tokens.length; i++) if (await ensureWord(st, norm.tokens[i].text)) kept.push(norm.tokens[i]);
        if (!kept.length) throw alignError('no pronounceable words');
        var segs = await tokenSegments(st, samples, kept.map(function (t) { return t.text; }));
        if (!segs) throw alignError('no segmentation (audio does not match text)');
        var words = [], missing = [];
        norm.words.forEach(function (written, idx) {
            var mine = [];
            kept.forEach(function (t, k) { if (t.word === idx) mine.push(segs[k]); });
            if (!mine.length || mine.some(function (x) { return !x; })) { missing.push(written); return; }
            var phones = [];
            mine.forEach(function (x) {
                phones = phones.concat((x.w || []).filter(function (ph) { return ph.t !== 'SIL' && ph.d > 0; })
                    .map(function (ph) { return { phoneme: ph.t, start: round(ph.b), end: round(ph.b + ph.d) }; }));
            });
            var w = { word: written, start: round(mine[0].b), end: round(mine[mine.length - 1].b + mine[mine.length - 1].d) };
            if (phones.length) w.phonemes = phones;
            words.push(w);
        });
        return { words: words, missing: missing };
    }

    /** Float32Array mono 16 kHz + its text -> {words: [{word, start, end, phonemes?}] (seconds), missing: [written
     *  words the audio does not hold]}. Rejects err.alignFailed. */
    function alignDetailed(samples, text) {
        var run = queue.then(function () { return alignNow(samples, text); });
        queue = run.catch(function () {});
        return run;
    }

    /** The words of alignDetailed (the ones the audio holds). */
    function align(samples, text) { return alignDetailed(samples, text).then(function (r) { return r.words; }); }

    /** A WAV (any rate) + its text -> alignDetailed on the WAV's own clock. */
    function alignWavDetailed(wav, text) {
        var w = readWav(wav);
        return alignDetailed(resample(w.samples, w.rate, RATE), text);
    }

    /** A WAV (any rate) + its text -> word times on the WAV's own clock. */
    function alignWav(wav, text) { return alignWavDetailed(wav, text).then(function (r) { return r.words; }); }

    return { ready: ready, warm: warm, align: align, alignDetailed: alignDetailed, alignWav: alignWav,
        alignWavDetailed: alignWavDetailed, decoders: function () { return made; } };
}

function round(s) { return Math.round(s * 1000) / 1000; }

// ── The page's aligner ───────────────────────────────────────────────

/** {pronounce(word)} over an on-device-models engine's G2P network (downloaded on first use, one queued run per word). */
function g2pOf(engine) {
    return { pronounce: async function (word) {
        var net = await engine.g2pNet();
        return net.exclusive(function () { return g2pPredict(word, net); });
    } };
}

// ── The decoder off the page's thread ────────────────────────────────
// A 10 s clip is ~270 ms of decoding in one call (the whole utterance at once: batch CMN needs it), and the avatar
// starts animating exactly then, so the page aligner runs in a module worker (page-aligner-worker.js). The worker holds
// createAligner, the SoundSwallower runtime and the one decoder; the page keeps what the page owns and answers the
// worker over the port: the verified model files (on-device-models' cache and download) and the G2P model (the page's
// onnxruntime-web, shared with the other on-device models). Only messages cross the page's thread.

// The worker's side: an aligner whose files and pronunciations come from the page. `world` overrides the worker's own
// importModule / yield / now (node tests). Requests {id, op: 'align' | 'alignWav', samples | wav, text, pins} answer
// {id, ok, result, decoders} or {id, ok: false, error: {message, alignFailed}}; the worker asks {ask, op: 'warm' |
// 'read' | 'pronounce', args} and gets {answer, ok, result | error}; its log lines come as {log}.
function serveAligner(port, world) {
    world = world || {};
    var asked = {}, next = 0, al = null;
    HC.log = function (line) { port.postMessage({ log: line }); };
    function ask(op, args) {
        return new Promise(function (resolve, reject) {
            var id = ++next;
            asked[id] = { resolve: resolve, reject: reject };
            port.postMessage({ ask: id, op: op, args: args });
        });
    }
    function aligner(pins, g2p) {
        if (al) return al;
        al = createAligner({
            models: { ready: function () { return true; }, warm: function (m) { return ask('warm', [m]); },
                read: function (pin, m) { return ask('read', [pin, m]); } },
            pins: pins,
            importModule: world.importModule || async function (text) {
                var url = root.URL.createObjectURL(new root.Blob([text], { type: 'text/javascript' }));
                try { return await import(url); } finally { root.URL.revokeObjectURL(url); }
            },
            yield: world.yield || function () { return new Promise(function (r) { setTimeout(r, 0); }); },
            now: world.now || function () { return root.performance.now(); },
            g2p: g2p ? { pronounce: function (word) { return ask('pronounce', [word]); } } : undefined,
        });
        return al;
    }
    port.onmessage = async function (e) {
        var m = e.data || {};
        if (m.answer) {
            var a = asked[m.answer];
            delete asked[m.answer];
            if (!a) return;
            if (m.ok) a.resolve(m.result); else a.reject(new Error(m.error));
            return;
        }
        if (!m.id) return;
        try {
            var x = aligner(m.pins, m.g2p);
            var r = m.op === 'alignWav' ? await x.alignWavDetailed(m.wav, m.text) : await x.alignDetailed(m.samples, m.text);
            port.postMessage({ id: m.id, ok: true, result: r, decoders: x.decoders() });
        } catch (err) {
            port.postMessage({ id: m.id, ok: false, error: { message: String(err && err.message || err), alignFailed: !!(err && err.alignFailed) },
                decoders: al ? al.decoders() : 0 });
        }
    };
}

// The page's side: createAligner's interface over a worker started on the first alignment (`spawn()` returns its
// port). ready() and warm() stay on the page (they are the cache's). The audio is copied to the worker; the model
// files are moved (each read is a fresh buffer).
function workerAligner(spawn, env) {
    var port = null, calls = {}, next = 0, made = 0;
    // A worker that never answers (killed under memory pressure, stuck in a decode) must not stall the reply behind it
    // (review 2026-12-14 #2): with no word from the worker for a call's budget (HANG_MIN_MS, or HANG_MS_PER_SEC per
    // second of audio when longer) every open call fails as align_failed (the caller plays the sentence with estimated
    // times) and the worker is terminated; the next alignment starts a new one. The clock stops while the page serves a
    // request of the worker's (a model read or download, a G2P pronunciation): those are the page's, not a hang.
    var hangMin = env.hangMinMs || HANG_MIN_MS, hangPerSec = env.hangMsPerSec || HANG_MS_PER_SEC;
    var watchdog = null, asking = 0;
    function fail(message) {
        var ids = Object.keys(calls);
        ids.forEach(function (id) { var c = calls[id]; delete calls[id]; c.reject(alignError(message)); });
    }
    function watch() {
        if (watchdog) { clearTimeout(watchdog); watchdog = null; }
        var ids = Object.keys(calls);
        if (!ids.length || asking > 0) return;
        var ms = ids.reduce(function (m, id) { return Math.max(m, calls[id].budget); }, 0);
        watchdog = setTimeout(hung, ms);
    }
    function hung() {
        watchdog = null;
        if (asking > 0 || !Object.keys(calls).length) return;
        log('aligner worker did not answer in time: terminated');
        var p = port;
        port = null;
        asking = 0;
        try { if (p && typeof p.terminate === 'function') p.terminate(); } catch (_) {}
        fail('aligner worker timed out');
    }
    function start() {
        if (port) return port;
        var p = port = spawn();
        p.onerror = function (e) {
            if (port !== p) return;
            log('aligner worker failed: ' + (e && e.message || e));
            port = null;
            fail('aligner worker failed');
            watch();
        };
        p.onmessage = async function (e) {
            if (port !== p) return;
            var m = e.data || {};
            if (m.log) { if (HC.log) HC.log(m.log); return; }
            if (m.ask) {
                asking++;
                watch();
                try {
                    var r;
                    if (m.op === 'read') r = await env.models.read(m.args[0], m.args[1]);
                    else if (m.op === 'warm') r = await env.models.warm(m.args[0]);
                    else if (m.op === 'pronounce') r = await env.g2p.pronounce(m.args[0]);
                    else throw new Error('unknown request ' + m.op);
                    if (port === p) p.postMessage({ answer: m.ask, ok: true, result: r }, r instanceof ArrayBuffer ? [r] : []);
                } catch (err) {
                    if (port === p) p.postMessage({ answer: m.ask, ok: false, error: String(err && err.message || err) });
                } finally {
                    if (port === p) { asking = Math.max(0, asking - 1); watch(); }
                }
                return;
            }
            var c = calls[m.id];
            if (!c) return;
            delete calls[m.id];
            made = m.decoders || made;
            watch();
            if (m.ok) { c.resolve(m.result); return; }
            var err = new Error(m.error.message);
            if (m.error.alignFailed) err.alignFailed = true;
            c.reject(err);
        };
        return p;
    }
    function request(msg, seconds) {
        return new Promise(function (resolve, reject) {
            msg.id = ++next;
            msg.pins = env.pins;
            msg.g2p = !!env.g2p;
            calls[msg.id] = { resolve: resolve, reject: reject, budget: Math.max(hangMin, Math.ceil(seconds * hangPerSec)) };
            start().postMessage(msg);
            watch();
        });
    }
    function alignDetailed(samples, text) { return request({ op: 'align', samples: samples, text: text }, ((samples && samples.length) || 0) / RATE); }
    // The WAV's length in seconds as 16-bit mono at RATE: an over-estimate for a higher rate, so a longer budget.
    function alignWavDetailed(wav, text) { return request({ op: 'alignWav', wav: wav, text: text }, ((wav && wav.byteLength) || 0) / (2 * RATE)); }
    return {
        ready: function () { return env.models.ready(MODEL); },
        warm: function () { return env.models.warm(MODEL); },
        align: function (samples, text) { return alignDetailed(samples, text).then(function (r) { return r.words; }); },
        alignDetailed: alignDetailed,
        alignWav: function (wav, text) { return alignWavDetailed(wav, text).then(function (r) { return r.words; }); },
        alignWavDetailed: alignWavDetailed,
        decoders: function () { return made; },
    };
}

var aligner = null;
function page() {
    if (aligner) return aligner;
    var od = HC.onDeviceModels;
    if (!od || !od.engine) throw new Error('page aligner: on-device-models.js is not loaded');
    // The worker loads this file with its own ?v= query, so a release never mixes versions.
    var url = SCRIPT_SRC ? SCRIPT_SRC.replace(/page-aligner\.js(\?|$)/, 'page-aligner-worker.js$1') : '/static/open/js/page-aligner-worker.js';
    aligner = workerAligner(function () { return new root.Worker(url, { type: 'module' }); },
        { models: od.engine(), pins: od.MODELS[MODEL].files, g2p: g2pOf(od.engine()) });
    return aligner;
}

var api = {
    MODEL: MODEL, RATE: RATE, GLUE_IMPORT: GLUE_IMPORT, featParamsJson: featParamsJson,
    SKIP_MAX: SKIP_MAX, SKIP_LOGP: SKIP_LOGP, TAIL_DROP_MAX: TAIL_DROP_MAX, PHONEMES: PHONEMES,
    normalize: normalize, cardinal: cardinal, ordinal: ordinal, year: year, clock: clock, spellOut: spellOut,
    readWav: readWav, resample: resample, createAligner: createAligner, page: page,
    g2pPredict: g2pPredict, g2pOf: g2pOf, skipGrammar: skipGrammar, serveAligner: serveAligner, workerAligner: workerAligner,
};
HC.pageAligner = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
