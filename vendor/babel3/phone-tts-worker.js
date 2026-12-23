/* phone-tts-worker.js — Chatterbox Turbo on this phone: the module worker (open-source)
 *
 * Plan 2026-12-08-001 (Turbo on this phone), U4. Started by phone-tts.js as `new Worker(url, {type: 'module'})`, so the
 * avatar keeps the main thread. All of the engine is phone-tts-core.js (loaded with this file's own ?v= query, so a
 * release never mixes versions): the shader-f16 check, the verified Cache API download with progress, onnxruntime-web's
 * WebGPU sessions with external data, the tokenizer and the generation loop. This file only wires the worker's own
 * world (fetch, crypto.subtle, caches, navigator.gpu, blob: imports) to it and serves requests on its port.
 */
const query = new URL(import.meta.url).search;
await import(new URL('phone-tts-core.js' + query, import.meta.url).href);
const core = self.HC.phoneTtsCore;
core.serveEngine(core.createEngine(core.browserEnv(self)), self);
