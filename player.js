/* Bounce web player: makes the avatar in frame.html talk on an ordinary web page,
   with no server and no Babel3 daemon. Apache-2.0, like the rest of the code here.

   Use it declaratively:

     <script src="player.js" defer></script>
     <div class="bounce-player" data-clip="clips/welcome.json"></div>

   or from code:

     const p = BouncePlayer.mount(element, { frame: "frame.html", assets: "assets/" });
     p.load("clips/welcome.json"); p.play(); p.pause(); p.stop();

   A clip is a JSON file (format "bounce-clip/1") naming its audio file and giving
   the speech timeline: segments of words, each word with its phoneme times, all in
   ms from the start of the audio. tools/make-clip.py writes them.

   What the player does, in the b3plugin/0 protocol frame.html speaks:
   - on the frame's "hello" it sends "init" with this page's clock (timeOrigin);
   - on "box" it sizes the frame to the avatar's aspect ratio;
   - on play it sends the clip's "timeline", shifted onto this page's clock, and a
     loudness "level" each frame; on pause or end it sends an empty timeline;
   - on "sfx" it plays the named sound from assets/ at the time asked, but only
     after the reader has pressed play once and while sound is not muted.

   Accessibility: nothing plays until the reader presses play; the words are always
   shown as captions, with the word being spoken highlighted; play, pause and mute
   are real buttons. */
(function () {
  "use strict";
  var here = (document.currentScript && document.currentScript.src) || location.href;
  var DEFAULTS = {
    frame: new URL("bounce/frame.html", here).href,
    assets: new URL("bounce/assets/", here).href,
    title: "Bounce, the talking mascot",
  };
  var CSS =
    ".bp{max-width:420px;font:inherit}" +
    ".bp-stage{position:relative;width:100%;aspect-ratio:2264/1614;transition:aspect-ratio .4s}" +
    ".bp-stage iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent}" +
    ".bp-bar{display:flex;gap:.5em;align-items:center;margin:.4em 0}" +
    ".bp-bar button{font:inherit;padding:.3em .9em;border-radius:1em;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}" +
    ".bp-bar button:focus-visible{outline:2px solid #117bf2;outline-offset:2px}" +
    ".bp-cap{line-height:1.5;margin:.2em 0}" +
    ".bp-cap span.on{background:#117bf2;color:#fff;border-radius:.2em}";

  function injectCss() {
    if (document.getElementById("bp-css")) return;
    var s = document.createElement("style");
    s.id = "bp-css";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  var audioCtx = null; // one per page, made on the first press of play
  function ctx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state !== "running") audioCtx.resume();
    return audioCtx;
  }

  function mount(el, opts) {
    opts = Object.assign({}, DEFAULTS, opts || {});
    injectCss();
    el.classList.add("bp");
    el.innerHTML =
      '<div class="bp-stage"><iframe sandbox="allow-scripts"></iframe></div>' +
      '<div class="bp-bar"><button type="button" class="bp-play">Play</button>' +
      '<button type="button" class="bp-mute" aria-pressed="false">Mute</button></div>' +
      '<p class="bp-cap"></p>';
    var stage = el.querySelector(".bp-stage"),
      frame = el.querySelector("iframe"),
      playBtn = el.querySelector(".bp-play"),
      muteBtn = el.querySelector(".bp-mute"),
      cap = el.querySelector(".bp-cap");
    frame.title = opts.title;

    var clip = null, clipUrl = null, audio = null, analyser = null, gain = null,
      words = [], wordEls = [], raf = 0, started = false, muted = false, sfxCache = {};

    function post(m) {
      if (frame.contentWindow) frame.contentWindow.postMessage(m, "*");
    }
    function init() {
      post({ b3plugin: "init", timeOrigin: performance.timeOrigin, features: ["box", "sfx"] });
      if (opts.gestures) post({ b3plugin: "library", value: opts.gestures });
    }

    window.addEventListener("message", function (e) {
      if (e.source !== frame.contentWindow) return;
      var d = e.data;
      if (!d || typeof d.b3plugin !== "string") return;
      if (d.b3plugin === "hello") init();
      else if (d.b3plugin === "library-applied") {
        if (d.errors?.length) fail("gesture rules: " + d.errors.join("; "));
        else if (audio && !audio.paused) sendTimeline();
      }
      else if (d.b3plugin === "box" && d.aspect > 0) stage.style.aspectRatio = String(d.aspect);
      else if (d.b3plugin === "sfx" && d.name) playSfx(d.name, d.at);
    });
    frame.addEventListener("load", init); // in case "hello" came before we listened
    /* The frame's page is fetched here and given to the iframe as srcdoc, not as src:
       Chrome refuses to let a sandboxed (opaque-origin) frame load a page from the
       reader's own machine, so with src Bounce stayed blank under `mkdocs serve` or
       any 127.0.0.1 preview. srcdoc keeps the sandbox and works there and online. */
    fetch(opts.frame)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (html) { frame.srcdoc = html; })
      .catch(function () { frame.src = opts.frame; }); // e.g. opened from file://

    /* The avatar's own sounds (landing, springs). Never before the reader has
       pressed play, so an idle avatar on a page stays silent. */
    function playSfx(name, at) {
      // Only while the clip is actually playing: the frame keeps its idle life (landings, springs) while paused.
      if (!started || muted || !audio || audio.paused || !/^[a-z0-9-]+$/i.test(name)) return;
      var c = ctx();
      var p = sfxCache[name] || (sfxCache[name] = fetch(opts.embeddedSounds ? (opts.embeddedSounds[name] || "data:application/octet-stream,") : opts.assets + name + ".wav")
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(function (b) { return c.decodeAudioData(b); }));
      p.then(function (buf) {
        var src = c.createBufferSource();
        src.buffer = buf;
        src.connect(sfxOut(c)); // through the mute gain, so Mute also silences sounds already scheduled
        var wait = typeof at === "number" ? Math.max(0, (at - performance.now()) / 1000) : 0;
        src.start(c.currentTime + wait);
      }).catch(function () { delete sfxCache[name]; });
    }

    var sfxGain = null;
    function sfxOut(c) {
      if (!sfxGain) { sfxGain = c.createGain(); sfxGain.gain.value = muted ? 0 : 1; sfxGain.connect(c.destination); }
      return sfxGain;
    }

    /* A clip or its audio that cannot be loaded says so, instead of leaving an empty player. */
    function fail(what) {
      quietIfReady();
      cap.textContent = "Sorry, this " + what + " could not be loaded.";
      playBtn.disabled = true;
    }
    function quietIfReady() { if (clip) quiet(); }

    function load(src) {
      stop();
      var url = typeof src === "string" ? new URL(src, location.href).href : location.href;
      var p = typeof src === "string"
        ? fetch(url).then(function (r) { if (!r.ok) throw new Error("clip " + r.status); return r.json(); })
        : Promise.resolve(src);
      return p.then(function (c) {
        clip = c;
        clipUrl = url;
        audio = new Audio(new URL(c.audio, url).href);
        audio.preload = "auto";
        audio.addEventListener("playing", sendTimeline);
        audio.addEventListener("seeked", function () { if (!audio.paused) sendTimeline(); });
        audio.addEventListener("pause", quiet);
        audio.addEventListener("ended", function () { quiet(); playBtn.textContent = "Play again"; });
        audio.addEventListener("error", function () { fail("clip's audio"); });
        playBtn.disabled = false;
        analyser = gain = null;
        words = [];
        (c.segments || []).forEach(function (g) { (g.pieces || []).forEach(function (w) { words.push(w); }); });
        // Alignment words may be lowercased or normalized. Wrap only whole
        // source words and never insert an unmatched alignment token.
        cap.textContent = "";
        var text = c.text || words.map(w => w.text).join(" "), pos = 0, next = 0;
        var tokens = [...text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)];
        var norm = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
        wordEls = words.map(function (w) {
          var key = norm(w.text), found = key ? tokens.findIndex((m, i) => i >= next && norm(m[0]) === key) : -1;
          if (found < 0) return null;
          var m = tokens[found], span = document.createElement("span");
          cap.appendChild(document.createTextNode(text.slice(pos, m.index)));
          span.textContent = m[0]; cap.appendChild(span);
          pos = m.index + m[0].length; next = found + 1;
          return span;
        });
        cap.appendChild(document.createTextNode(text.slice(pos)));
        lit = -1;
        playBtn.textContent = "Play";
        return c;
      });
    }

    function wire() {
      if (analyser) return;
      var c = ctx();
      var src = c.createMediaElementSource(audio);
      analyser = c.createAnalyser();
      analyser.fftSize = 512;
      gain = c.createGain();
      gain.gain.value = muted ? 0 : 1;
      src.connect(analyser);
      analyser.connect(gain);
      gain.connect(c.destination);
    }

    /* The timeline goes out in this page's clock: the clip's ms plus the moment
       its audio started (now, less how far into the audio we already are). */
    function sendTimeline() {
      var t0 = performance.now() - audio.currentTime * 1000;
      var segs = (clip.segments || []).map(function (g) {
        return {
          text: g.text,
          startMs: g.startMs + t0,
          pieces: (g.pieces || []).map(function (w) {
            return {
              text: w.text, startMs: w.startMs + t0, endMs: w.endMs + t0,
              phonemes: (w.phonemes || []).map(function (ph) {
                return { p: ph.p, startMs: ph.startMs + t0, endMs: ph.endMs + t0 };
              }),
            };
          }),
        };
      });
      post({ b3plugin: "timeline", value: { segments: segs } });
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    }

    function quiet() {
      cancelAnimationFrame(raf);
      post({ b3plugin: "timeline", value: { segments: [] } });
      post({ b3plugin: "level", value: 0 });
      highlight(-1);
      if (audio && audio.paused && !audio.ended) playBtn.textContent = "Play";
    }

    var buf = new Float32Array(512);
    function tick() {
      if (!audio || audio.paused) return;
      analyser.getFloatTimeDomainData(buf);
      var sum = 0;
      for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      post({ b3plugin: "level", value: Math.min(1, Math.sqrt(sum / buf.length) * 4) });
      var ms = audio.currentTime * 1000, cur = -1;
      for (var k = 0; k < words.length; k++) if (words[k].startMs <= ms && ms < words[k].endMs) cur = k;
      highlight(cur);
      raf = requestAnimationFrame(tick);
    }
    var lit = -1;
    function highlight(i) {
      if (i === lit) return;
      if (wordEls[lit]) wordEls[lit].classList.remove("on");
      if (wordEls[i]) wordEls[i].classList.add("on");
      lit = i;
    }

    function play() {
      if (!audio) return Promise.resolve();
      started = true;
      wire();
      playBtn.textContent = "Pause";
      return audio.play().catch(function () { playBtn.textContent = "Play"; });
    }
    function pause() { if (audio) audio.pause(); }
    function stop() {
      if (!audio) return;
      audio.pause();
      audio.currentTime = 0;
    }
    function setMuted(m) {
      muted = !!m;
      if (gain) gain.gain.value = muted ? 0 : 1;
      if (sfxGain) sfxGain.gain.value = muted ? 0 : 1;
      muteBtn.setAttribute("aria-pressed", String(muted));
      muteBtn.textContent = muted ? "Unmute" : "Mute";
    }

    playBtn.addEventListener("click", function () {
      if (!audio) return;
      if (audio.paused) play(); else pause();
    });
    muteBtn.addEventListener("click", function () { setMuted(!muted); });

    var api = { load: load, play: play, pause: pause, stop: stop, setMuted: setMuted, element: el };
    if (el.dataset.clip) load(el.dataset.clip).catch(function () { fail("clip"); });
    return api;
  }

  function autoMount() {
    document.querySelectorAll(".bounce-player[data-clip]").forEach(function (el) {
      if (el.bouncePlayer) return;
      var o = {};
      if (el.dataset.frame) o.frame = new URL(el.dataset.frame, location.href).href;
      if (el.dataset.assets) o.assets = new URL(el.dataset.assets, location.href).href;
      if (el.dataset.title) o.title = el.dataset.title;
      el.bouncePlayer = mount(el, o);
    });
  }
  window.BouncePlayer = { mount: mount, autoMount: autoMount };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", autoMount);
  else autoMount();
})();
