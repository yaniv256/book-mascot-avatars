/* talkback.js: live questions to the hosted tutor (same-origin /api/bounce, contract of 2026-12-19).
   The page owns: the input (typed, or spoken where SpeechRecognition exists), playback through the chosen face,
   firing the tutor's sim cues (setTemperature / showBonds) and reporting receipts + the sim's actual read-backs.
   Gate: one probe POST /api/bounce/session on load; 404/403/5xx/network -> the box stays hidden until the next load.
   Needs from the page: window.TalkbackHost = { voice(), caption(text, words), host(), simState(), simCue(action, value) -> bool,
   showSim() }. Calls Talkback.onState(iceState) and Talkback.onPick(entry). Apache-2.0. */
(function () {
  "use strict";
  var API = "/api/bounce", LAB = { id: "ice-riddle", generation: 1 }, TIMEOUT = 27000;
  var FOOT_OFF = "The lesson lines are scripted and pre-recorded, each character in its own voice; nothing here is an AI tutor yet.";
  var FOOT_ON = "The lesson lines are scripted. Answers to your questions come from an AI tutor (Qwen), and it can be wrong.";
  var MSG = {
    voice: "This character can't talk yet.",
    off: "Talking isn't switched on for this page yet.",
    limit: "That's all the questions for today.",
    capacity: "The tutor has answered all it can for today. The lesson still works.",
    lab: "The tutor lost track of this lesson. Reload the page to ask again.",
    net: "I couldn't reach the tutor just now. The lesson still works; try again in a bit."
  };
  function $(id) { return document.getElementById(id); }
  var H = null, sess = null, voiceOf = null, starting = null, seq = 0, cursor = null, pollGen = 0,
    reported = {}, pending = [], busy = false, waiting = null, dead = null, seen = {};

  function status(text, kind) { var s = $("tb-status"); s.textContent = text || ""; s.hidden = !text; s.className = kind || ""; }

  function call(method, path, body) {
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, TIMEOUT);
    return fetch(API + path, { method: method, signal: ac.signal, headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.text().then(function (t) { var d = null; try { d = t ? JSON.parse(t) : null; } catch (e) {} return { status: r.status, data: d || {} }; }); },
        function () { return { status: 0, data: {} }; })
      .finally(function () { clearTimeout(t); });
  }
  function codeOf(r) { var d = r.data || {}; return typeof d.error === "string" ? d.error : d.error && d.error.code; }
  /* a fresh room's tutor takes 5-8 s to start: 502 tutor_refused / 503 tutor_not_ready mean "not yet", never "full".
     Retry the SAME call on the same session (1, 2, 3, 3... s, about 20 s in all); only error:'capacity' is capacity. */
  function warm(r) { return (r.status === 502 || r.status === 503) && codeOf(r) !== "capacity"; }
  function patient(method, path, body) {
    var waits = [1000, 2000, 3000, 3000, 3000, 4000, 4000], i = 0;
    return (function go() {
      return call(method, path, body).then(function (r) {
        if (!warm(r) || i >= waits.length) return r;
        if (busy) status("Warming up…", "thinking");
        return new Promise(function (ok) { setTimeout(ok, waits[i++]); }).then(go);
      });
    })();
  }
  /* an HTTP failure -> {stop, text}; the server's own text when it sends one */
  function failure(r) {
    var d = r.data || {}, code = typeof d.error === "string" ? d.error : d.error && d.error.code, own = typeof d.text === "string" && d.text;
    if (r.status === 0) return MSG.net;
    if (r.status === 503) return code === "capacity" ? (own || MSG.capacity) : MSG.net;
    if (r.status === 502) return MSG.net;
    if (r.status === 429) return own || MSG.limit;
    if (r.status === 403) return MSG.off;
    if (r.status === 400 && /^(unknown_lab|unknown_voice|unsupported_voice)$/.test(code)) return MSG.voice;
    if (r.status === 409) return own || MSG.lab;
    return own || MSG.net;
  }

  /* ---- sessions: one per voice; a new avatar means a new session ---- */
  function endSession() {
    if (sess) call("POST", "/end", { session: sess });
    sess = null; voiceOf = null; starting = null; cursor = null; pollGen++; reported = {}; pending = [];
  }
  function waitState() {
    return new Promise(function (ok) {
      var t0 = Date.now();
      (function chk() { var s = H.simState(); if (s || Date.now() - t0 > 5000) ok(s); else setTimeout(chk, 100); })();
    });
  }
  function attach(session, voice) {
    return waitState().then(function (st) {
      var controls = st ? { temperature: st.temperature, bonds: st.bonds } : {};
      return patient("POST", "/lab", { session: session, lab: LAB, controls: controls }).then(function (r) {
        if (r.status !== 200) throw r;
        sess = session; voiceOf = voice; reported = controls; poll(pollGen);
        return session;
      });
    });
  }
  function start(voice, probed) {
    if (sess && voiceOf === voice) return Promise.resolve(sess);
    if (sess) endSession();
    if (starting && starting.voice === voice) return starting.p;
    var p = (probed ? Promise.resolve(probed) : call("POST", "/session", { lab: LAB.id, voice: voice })).then(function (r) {
      if ((r.status !== 200 && r.status !== 201) || !r.data.session) throw r;
      return attach(r.data.session, voice);
    });
    starting = { voice: voice, p: p };
    p.catch(function () { if (starting && starting.p === p) starting = null; });
    return p;
  }

  /* ---- outbox: one long poll per session ---- */
  function poll(gen) {
    if (gen !== pollGen || !sess) return;
    var s = sess;
    call("GET", "/outbox?session=" + encodeURIComponent(s) + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "") + "&waitMs=10000").then(function (r) {
      if (gen !== pollGen) return;
      if (r.status !== 200) { setTimeout(function () { poll(gen); }, r.status === 0 ? 3000 : 5000); return; }
      if (r.data.cursor) cursor = r.data.cursor;
      var ended = false;
      (r.data.items || []).forEach(function (it) {
        if (it.kind === "take" && it.take && !seen[it.take.id + "@" + s]) { seen[it.take.id + "@" + s] = 1; play(it.take); }
        else if (it.kind === "end") ended = true;
      });
      if (ended) { if (sess === s) { sess = null; voiceOf = null; } return; }
      setTimeout(function () { poll(gen); }, 0);
    });
  }

  /* ---- a take: audio + word/phoneme times through the face, cues on their words ---- */
  function play(take) {
    if (waiting) { clearTimeout(waiting); waiting = null; }
    setThinking(false);
    var text = take.text || "";
    if (!text) return;                                   // 'interrupted': show nothing
    /* the answer is shown once: in the character's caption, like every lesson line (three fresh readers each called a second copy below the box a glitch) */
    $("tb-answer").textContent = text;
    H.showSim();                                         // an answer may talk about the slider: have it on the page
    var words = (take.words || []).map(function (w) { return { text: w.text || w.word, startMs: w.startMs, endMs: w.endMs, phonemes: w.phonemes || [] }; });
    var host = H.host(), cues = take.cues || [];
    if (!take.audio || !host) { H.caption(text, []); cues.forEach(function (c) { receipt(take, c, "skipped"); }); return; }
    var clip = { text: text, audio: "data:audio/wav;base64," + take.audio,
      segments: [{ text: text, startMs: words.length ? words[0].startMs : 0, pieces: words }] };
    var els = H.caption(text, words), on = null;
    host.onWord = function (i) { if (on) on.classList.remove("on"); on = els[i] || null; if (on) on.classList.add("on"); };
    var timers = cues.map(function (c) {
      return setTimeout(function () { fire(take, c); }, Math.max(0, Number(c.atMs) || 0));
    });
    host.say(clip).then(function (done) { if (!done) timers.forEach(clearTimeout); });
  }
  function fire(take, c) {
    if (c.replay === "suppress") return;
    var a = c.action, v = c.args && c.args.value;
    var ok = (a === "setTemperature" && typeof v === "number") || (a === "showBonds" && typeof v === "boolean");
    if (!ok) { receipt(take, c, "skipped"); return; }
    H.showSim();
    if (!H.simCue(a, v)) { receipt(take, c, "failed"); return; }
    pending.push({ take: take, cue: c });                // resolved by the sim's next ice-state (its reply to this write)
  }
  function receipt(take, c, result, observed) {
    events([{ kind: "receipt", take: take.id, cue: c.id, result: result, at: Date.now(), observed: observed || H.simState() || null }]);
  }
  function events(items) {
    if (!sess || !items.length) return;
    call("POST", "/events", { session: sess, lab: LAB, seq: ++seq, items: items });
  }
  /* every ice-state from the sim: the tutor's fired cues get receipts; changed values go out as 'change' with the sim's actual numbers */
  function onState(st) {
    if (!sess || !st) return;
    var items = [], origin = "learner";
    pending.forEach(function (p) {
      origin = "tutor";
      items.push({ kind: "receipt", take: p.take.id, cue: p.cue.id, result: "fired", at: Date.now(),
        observed: { temperature: st.temperature, bonds: st.bonds, phase: st.phase, density: st.density } });
    });
    pending = [];
    ["temperature", "bonds"].forEach(function (k) {
      if (st[k] !== reported[k]) { reported[k] = st[k]; items.push({ kind: "change", key: k, value: st[k], origin: origin }); }
    });
    events(items);
  }

  /* ---- asking ---- */
  function setThinking(on) {
    busy = on; $("tb-send").disabled = on; $("tb-q").disabled = on; if ($("tb-mic")) $("tb-mic").disabled = on;
    if (on) status("Thinking…", "thinking"); else if ($("tb-status").className === "thinking") status("");
  }
  function ask(text, source) {
    text = (text || "").trim();
    if (!text || busy) return;
    if (dead) { status(dead, "err"); return; }
    setThinking(true);
    $("tb-you").textContent = "You: " + text; $("tb-you").hidden = false; $("tb-answer").hidden = true;
    var voice = H.voice(), retried = false;
    function turn() {
      return start(voice).then(function (s) {
        return patient("POST", "/turn", { session: s, lab: LAB, text: text, source: source, heardAt: Date.now() });
      }).then(function (r) {
        if (r.status === 409 && !retried) { retried = true; endSession(); return turn(); }
        if (r.status !== 200) throw r;
        var d = r.data || {};
        waiting = setTimeout(function () { waiting = null; setThinking(false); status(MSG.net, "err"); }, TIMEOUT);
        if (d.take === undefined && (d.modelError || d.speechError)) { clearTimeout(waiting); waiting = null; setThinking(false); }
      });
    }
    turn().then(function () { $("tb-q").value = ""; }, function (r) {
      setThinking(false);
      r = r && typeof r.status === "number" ? r : { status: 0, data: {} };
      var msg = failure(r);
      if (r.status === 429 || r.status === 403 || (r.status === 409 && retried)) dead = msg;
      if (r.status === 409) endSession();
      status(msg, "err");
    });
  }

  function mic() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    var b = document.createElement("button"); b.type = "button"; b.id = "tb-mic"; b.textContent = "🎤"; b.setAttribute("aria-label", "Ask by talking");
    $("tb-row").insertBefore(b, $("tb-send"));
    var rec = null;
    b.addEventListener("click", function () {
      if (rec) { rec.stop(); return; }
      try { rec = new SR(); } catch (e) { b.remove(); return; }
      rec.lang = "en-US"; rec.interimResults = true; rec.maxAlternatives = 1;
      b.setAttribute("aria-pressed", "true"); status("Listening…", "thinking");
      /* live transcription: the words appear in the box as they are heard; the final result is sent */
      rec.onresult = function (e) {
        var t = "", fin = false;
        for (var i = 0; i < e.results.length; i++) { t += e.results[i][0].transcript; if (e.results[i].isFinal) fin = true; }
        $("tb-q").value = t;
        if (fin && t.trim()) { status(""); ask(t, "voice"); }
      };
      rec.onerror = function () { status("I didn't catch that. You can type your question instead.", "err"); };
      rec.onend = function () { rec = null; b.setAttribute("aria-pressed", "false"); if ($("tb-status").textContent === "Listening…") status(""); };
      rec.start();
    });
  }

  function enable() {
    $("talkback").hidden = false;
    $("foot-ai").textContent = FOOT_ON;
    mic();
    $("tb-row").addEventListener("submit", function (e) { e.preventDefault(); ask($("tb-q").value, "typed"); });
    /* leaving the page frees the session's slot at once (sessions are capped per IP while they live) */
    window.addEventListener("pagehide", function () {
      if (!sess || !navigator.sendBeacon) return;
      navigator.sendBeacon(API + "/end", new Blob([JSON.stringify({ session: sess })], { type: "application/json" }));
      sess = null; voiceOf = null; starting = null; pollGen++;
    });
  }
  /* the gate: one probe per page load; its session is kept for the first question */
  function init(host) {
    H = host;
    $("foot-ai").textContent = FOOT_OFF;
    var voice = H.voice();
    return call("POST", "/session", { lab: LAB.id, voice: voice }).then(function (r) {
      if (r.status === 0 || r.status === 404 || r.status === 403 || r.status >= 500) return false;
      enable();
      if ((r.status === 200 || r.status === 201) && r.data.session) start(voice, r).catch(function () {});   // the probe's session is the first question's (the server answers 201; a second /session would spend one of 2 per IP)
      else if (r.status === 400 || r.status === 429) { var m = failure(r); if (r.status === 429) dead = m; }
      return true;
    });
  }
  function onPick(entry) {
    if (!H) return;
    dead = dead === MSG.voice ? null : dead;
    if (sess && voiceOf !== entry.voice) endSession();
    if ($("tb-status").className === "err" && !dead) status("");
  }
  window.Talkback = { init: init, onState: onState, onPick: onPick, ask: ask,
    _debug: function () { return { session: sess, voice: voiceOf }; } };
})();
