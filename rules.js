// rules.js: the rule-file editor on index.html. Sends the edited rules to frame.html as {b3plugin:"library"}; the frame validates
// them, keeps only drawn poses, and answers {b3plugin:"library-applied", count, errors, poses}.
(function () {
  const bailey = document.body.dataset.voice === 'bailey';
  const DEFAULT = GestureRules.defaults[bailey ? 'bailey' : 'bounce'];
  const key = (bailey ? 'bailey' : 'bounce') + '-gesture-map-v1';
  let pending = null;
  const ta = document.getElementById('lib'), msg = document.querySelector('#libmsg small'), frame = document.getElementById('b');
  const fromHash = () => { try { const m = location.hash.match(/rules=([^&]+)/); return m ? decodeURIComponent(escape(atob(m[1]))) : null; } catch (e) { return null; } };
  document.getElementById('poses').textContent = DEFAULT.map(r=>r.name).join(', ');
  ta.value = fromHash() || localStorage.getItem(key) || JSON.stringify(DEFAULT, null, 1);
  function apply() {
    let rules; try { rules = JSON.parse(ta.value); } catch (e) { msg.textContent = 'Not valid JSON: ' + e.message; msg.style.color = '#b00'; return; }
    if (!Array.isArray(rules)) { msg.textContent = 'The file must be a list [ ... ] of rules.'; msg.style.color = '#b00'; return; }
    pending = {rules, text:ta.value};
    frame.contentWindow.postMessage({ b3plugin: 'library', value: rules }, '*');
  }
  addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data || e.data.b3plugin !== 'library-applied') return;
    const d = e.data; if (d.poses) document.getElementById('poses').textContent = d.poses.join(', ');
    if (d.errors && d.errors.length) { msg.textContent = 'Not applied: ' + d.errors.join('; '); msg.style.color = '#b00'; }
    else { msg.textContent = 'Applied ' + d.count + ' rules. Try a sentence with one of the words.'; msg.style.color = '#070'; if (pending) { window.appliedGestureRules = pending.rules; localStorage.setItem(key, pending.text); }  }
  });
  document.getElementById('apply').onclick = apply;
  document.getElementById('reset').onclick = () => { ta.value = JSON.stringify(DEFAULT, null, 1); localStorage.removeItem(key); history.replaceState(null, '', location.pathname + location.search); apply(); };
  if (document.getElementById('share')) document.getElementById('share').onclick = async () => {
    const url = location.origin + location.pathname + location.search + '#rules=' + btoa(unescape(encodeURIComponent(ta.value)));
    try { await navigator.clipboard.writeText(url); msg.textContent = 'Link copied.'; } catch (e) { prompt('Copy this link:', url); }
  };
  // apply saved or shared edits once the frame is up
  if (ta.value !== JSON.stringify(DEFAULT, null, 1)) frame.addEventListener('load', () => setTimeout(apply, 400));
})();
