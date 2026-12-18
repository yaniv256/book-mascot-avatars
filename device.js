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
  var loaded = null;
  function scripts() {
    if (!loaded) loaded = load('vendor/babel3/phone-tts-core.js').then(function () { return load('vendor/babel3/phone-tts.js'); })
      .then(function () { return load('vendor/babel3/on-device-models.js'); }).then(function () { return load('vendor/babel3/page-aligner.js'); });
    return loaded;
  }
  window.BounceDevice = {
    supported: function () { return !!navigator.gpu; },
    load: function () { return scripts(); },
    prepare: function (onStatus) {
      if (onStatus) window.addEventListener('b3-phone-tts-status', function (e) { onStatus(e.detail); });
      return scripts().then(function () { return HC.phoneTts.prepare('bounce'); });
    },
    speak: async function (text) {
      await scripts();
      var g = await HC.phoneTts.generate(text, 'bounce');
      var words = [];
      try {
        var al = await HC.pageAligner.page().alignWavDetailed(g.wav, text);   // seconds -> ms below
        words = (al.words || []).map(function (w) { return { text: w.word || w.text, startMs: Math.round((w.start ?? w.startMs / 1000) * 1000), endMs: Math.round((w.end ?? w.endMs / 1000) * 1000),
          phonemes: (w.phonemes || []).map(function (p) { return { p: p.p || p.phoneme, startMs: Math.round((p.start ?? p.startMs / 1000) * 1000), endMs: Math.round((p.end ?? p.endMs / 1000) * 1000) }; }) }; });
      } catch (e) { console.warn('aligner failed, the mouth will guess from letters: ' + e.message); }
      return { wav: g.wav, words: words };
    },
  };
})();
