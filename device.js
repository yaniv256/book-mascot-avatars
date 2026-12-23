// device.js: Bounce's voice made on the visitor's own device, no server and no keys.
// Speech: Chatterbox Turbo as ONNX (Resemble's build, about 470 MB, downloaded once and cached by the browser; needs WebGPU with
// shader-f16), with Bounce's voice as the encoder's four tensors (device/api/avatars/bounce/<sha>.json, made from voice.wav).
// Times: a forced aligner compiled to wasm (SoundSwallower, about 10 MB), per word and per phoneme.
// Both engines are Babel3's open-source browser code (Apache-2.0, vendor/babel3/, unmodified, see its LICENSE and NOTICE).
//   BounceDevice.supported() -> bool;  BounceDevice.prepare(onStatus) -> Promise;  BounceDevice.speak(text) -> {wav, words}
(function () {
  'use strict';
  var HC = window.HC = window.HC || {};
  HC.EC2_BASE = new URL('device', document.baseURI).href;   // phone-tts.js reads <base>/api/avatars/library.json and the voice file from here
  HC.log = HC.log || function (m) { console.log(m); };
  function load(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('could not load ' + src)); }; document.head.appendChild(s); }); }
  var al0 = null;
  function aligner() {
    if (al0) return al0;
    var od = HC.onDeviceModels, PA = HC.pageAligner;
    al0 = PA.createAligner({ models: od.engine(), pins: od.MODELS[PA.MODEL].files, g2p: PA.g2pOf(od.engine()),
      importModule: async function (t) { var u = URL.createObjectURL(new Blob([t], { type: 'text/javascript' })); try { return await import(u); } finally { URL.revokeObjectURL(u); } },
      yield: function () { return new Promise(function (r) { setTimeout(r, 0); }); }, now: function () { return performance.now(); } });
    return al0;
  }
  var loaded = null;
  function scripts() {
    if (!loaded) loaded = load('vendor/babel3/phone-tts-core.js').then(function () { return load('vendor/babel3/phone-tts.js'); })
      .then(function () { return load('vendor/babel3/speech-detector.js'); }).then(function () { return load('vendor/babel3/on-device-models.js'); }).then(function () { return load('vendor/babel3/page-aligner.js'); });
    return loaded;
  }
  window.BounceDevice = {
    supported: function () { return !!navigator.gpu; },
    load: function () { return scripts(); },
    prepare: function (onStatus) {
      if (onStatus) window.addEventListener('b3-phone-tts-status', function (e) { onStatus(e.detail); });
      return scripts().then(function () { return Promise.all([HC.phoneTts.prepare('bounce'), aligner().warm()]); });
    },
    speak: async function (text) {
      await scripts();
      var g = await HC.phoneTts.generate(text, 'bounce');
      var words = [];
      try {
        // The aligner runs on the page's own thread: Babel3's worker wrapper never answered on this page (timed out every time,
        // also in a plain browser), while the same aligner here aligns in about 1.5 s. Seconds -> ms below.
        var al = await aligner().alignWavDetailed(g.wav, text);
        words = (al.words || []).map(function (w) { return { text: w.word, startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000),
          phonemes: (w.phonemes || []).map(function (p) { return { p: p.phoneme, startMs: Math.round(p.start * 1000), endMs: Math.round(p.end * 1000) }; }) }; });
      } catch (e) { console.warn('aligner failed, the mouth follows loudness only: ' + e.message); }
      return { wav: g.wav, words: words };
    },
  };
})();
