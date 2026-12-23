/* page-aligner-worker.js — the page aligner's decoder off the page's thread (open-source)
 *
 * Plan 2026-12-13-001 U10 (KTD4). Started by page-aligner.js page() as `new Worker(url, {type: 'module'})`: decoding a
 * clip is one ~27 ms-per-second call, and the avatar starts animating exactly when it runs. All of the aligner is
 * page-aligner.js (loaded with this file's own ?v= query, so a release never mixes versions); this file only serves it
 * on the worker's port. The model files and the G2P pronunciations come from the page over the same port.
 */
const query = new URL(import.meta.url).search;
await import(new URL('page-aligner.js' + query, import.meta.url).href);
self.HC.pageAligner.serveAligner(self);
