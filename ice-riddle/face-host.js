/* face-host.js: hosts any Babel3 library avatar (engine 0.1.0 package: one HTML face + optional .anim assets + sfx)
   on a plain page, the way the dashboard's plugin-host.js does: a sandboxed srcdoc iframe with the same CSP, the
   b3plugin/0 messages (init, tick, level, playback, timeline, asset/asset.missing, sfx), and scripted clips
   (format bounce-clip/1: audio + word/phoneme times) as the voice.

     const h = FaceHost.mount(containerEl, entry, { base: "avatars/" });  // entry: one item of avatars/library.json
     h.say(clipObject) -> Promise (resolves when the clip ends);  h.stop();  h.setMuted(bool);  h.destroy();
     h.onWord = (i) => {}  // index of the word being spoken, -1 when none (for captions)
   Apache-2.0. */
(function () {
  "use strict";
  var CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
  var actx = null;
  function ctx() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state !== "running") actx.resume();
    return actx;
  }
  var htmlCache = {};

  function mount(el, entry, opts) {
    opts = opts || {};
    var base = new URL(opts.base || "avatars/", location.href).href;
    var dir = base + encodeURIComponent(entry.voice) + "/";
    var assets = entry.assets || {}, sfxByName = {};
    (entry.sfx || []).forEach(function (s) { sfxByName[s.name] = s; });
    var frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.title = entry.name;
    frame.style.cssText = "border:0;background:transparent;width:100%;height:100%;display:block";
    el.textContent = "";
    el.appendChild(frame);

    var alive = true, firstFrame = false, audio = null, gain = null, analyser = null, raf = 0, words = [], lit = -1,
      muted = false, started = false, sfxCache = {}, assetCache = {}, endResolve = null, api;
    function post(m, tr) { if (alive && frame.contentWindow) frame.contentWindow.postMessage(m, "*", tr || []); }

    var hp = htmlCache[entry.sha256] || (htmlCache[entry.sha256] =
      fetch(dir + entry.sha256 + ".html").then(function (r) { if (!r.ok) throw new Error("face " + r.status); return r.text(); }));
    hp.then(function (html) {
      if (!alive) return;
      frame.srcdoc = '<!doctype html><head><meta http-equiv="Content-Security-Policy" content="' + CSP + '">' + html;
    }).catch(function (e) { el.textContent = "This face could not be loaded."; console.warn(e); });

    function idleTick() { if (!alive) return; post({ b3plugin: "tick" }); if (!audio || audio.paused) raf = requestAnimationFrame(idleTick); }

    function onMessage(e) {
      if (e.source !== frame.contentWindow || !e.data || typeof e.data.b3plugin !== "string") return;
      var d = e.data;
      if (d.b3plugin === "hello") {
        var init = { b3plugin: "init", storage: {}, timeOrigin: performance.timeOrigin, features: ["box", "sfx"] };
        var names = Object.keys(assets); if (names.length) init.assets = names;
        post(init);
        cancelAnimationFrame(raf); raf = requestAnimationFrame(idleTick);
      } else if (d.b3plugin === "first-frame") firstFrame = true;
      else if (d.b3plugin === "box" && d.aspect > 0) { el.style.aspectRatio = String(d.aspect); if (api.onBox) api.onBox(d.aspect); }
      else if (d.b3plugin === "asset.request") giveAsset(d.name);
      else if (d.b3plugin === "sfx" && d.name) playSfx(d.name, d.at);
    }
    window.addEventListener("message", onMessage);

    function giveAsset(name) {
      var a = Object.prototype.hasOwnProperty.call(assets, name) && assets[name];
      if (!a) return post({ b3plugin: "asset.missing", name: name, reason: "unknown" });
      var p = assetCache[name] || (assetCache[name] = fetch(dir + a.sha256 + ".anim").then(function (r) {
        if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }));
      p.then(function (buf) { var c = buf.slice(0); post({ b3plugin: "asset", name: name, data: c }, [c]); })
        .catch(function () { delete assetCache[name]; post({ b3plugin: "asset.missing", name: name, reason: "fetch" }); });
    }

    function playSfx(name, at) {
      var s = sfxByName[name];
      if (!s || !started || muted || !audio || audio.paused) return;
      var c = ctx();
      var p = sfxCache[name] || (sfxCache[name] = fetch(dir + s.sha256 + "." + s.ext)
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(function (b) { return new Promise(function (ok, no) { c.decodeAudioData(b, ok, no); }); }));
      p.then(function (buf) {
        var src = c.createBufferSource(); src.buffer = buf;
        var g = c.createGain(); g.gain.value = muted ? 0 : 1; src.connect(g); g.connect(c.destination);
        src.start(c.currentTime + (typeof at === "number" ? Math.max(0, (at - performance.now()) / 1000) : 0));
      }).catch(function () { delete sfxCache[name]; });
    }

    function sendTimeline(clip) {
      var t0 = performance.now() - audio.currentTime * 1000;
      var segs = (clip.segments || []).map(function (g) {
        var ps = (g.pieces || []).map(function (w) {
          return { text: w.text, kind: "word", startMs: w.startMs + t0, endMs: w.endMs + t0,
            phonemes: (w.phonemes || []).map(function (ph) { return { p: ph.p, startMs: ph.startMs + t0, endMs: ph.endMs + t0 }; }) };
        });
        return { text: g.text, startMs: g.startMs + t0, endMs: ps.length ? ps[ps.length - 1].endMs : g.startMs + t0, pieces: ps };
      });
      post({ b3plugin: "playback", value: { status: "speaking", messageId: clip.text.slice(0, 40) } });
      post({ b3plugin: "timeline", value: { segments: segs } });
    }
    function quiet() {
      cancelAnimationFrame(raf);
      post({ b3plugin: "timeline", value: { segments: [] } });
      post({ b3plugin: "playback", value: { status: "idle" } });
      post({ b3plugin: "level", value: 0 });
      word(-1);
      raf = requestAnimationFrame(idleTick);
    }
    function word(i) { if (i !== lit) { lit = i; if (api.onWord) api.onWord(i); } }
    var buf = new Float32Array(512);
    function tick() {
      if (!alive || !audio || audio.paused) return;
      var v = 0;
      if (analyser) { analyser.getFloatTimeDomainData(buf); var s = 0; for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i]; v = Math.min(1, Math.sqrt(s / buf.length) * 4); }
      post({ b3plugin: "level", value: v });
      post({ b3plugin: "tick" });
      var ms = audio.currentTime * 1000, cur = -1;
      for (var k = 0; k < words.length; k++) if (words[k].startMs <= ms && ms < words[k].endMs + 120) cur = k;
      word(cur);
      raf = requestAnimationFrame(tick);
    }

    function stop() {
      if (audio) { audio.pause(); audio = null; }
      if (endResolve) { endResolve(false); endResolve = null; }
      quiet();
    }
    /* clip.audio must already be an absolute URL (or data: URL). Call from a tap: iOS needs the gesture. */
    function say(clip) {
      stop();
      started = true;
      var c = ctx();
      var a = new Audio(); a.preload = "auto"; a.src = clip.audio; audio = a;
      words = []; (clip.segments || []).forEach(function (g) { (g.pieces || []).forEach(function (w) { words.push(w); }); });
      try {
        var src = c.createMediaElementSource(a); analyser = c.createAnalyser(); analyser.fftSize = 512;
        gain = c.createGain(); gain.gain.value = muted ? 0 : 1; src.connect(analyser); analyser.connect(gain); gain.connect(c.destination);
      } catch (e) { analyser = null; a.muted = muted; }
      return new Promise(function (resolve) {
        endResolve = resolve;
        a.addEventListener("playing", function () { if (audio === a) { sendTimeline(clip); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); } });
        a.addEventListener("ended", function () { if (audio !== a) return; quiet(); audio = null; if (endResolve) { endResolve(true); endResolve = null; } });
        a.addEventListener("error", function () { if (audio === a) stop(); });
        a.play().catch(function () { if (audio === a) stop(); });
      });
    }
    function setMuted(m) { muted = !!m; if (gain) gain.gain.value = muted ? 0 : 1; else if (audio) audio.muted = muted; }
    function destroy() { stop(); alive = false; cancelAnimationFrame(raf); window.removeEventListener("message", onMessage); el.textContent = ""; }
    api = { say: say, stop: stop, setMuted: setMuted, destroy: destroy, entry: entry, frame: frame,
      speaking: function () { return !!(audio && !audio.paused); }, drawn: function () { return firstFrame; } };
    return api;
  }
  window.FaceHost = { mount: mount };
})();
