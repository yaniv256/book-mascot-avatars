// rules.js: the rule-file editor on index.html. Sends the edited rules to frame.html as {b3plugin:"library"}; the frame validates
// them, keeps only drawn poses, and answers {b3plugin:"library-applied", count, errors, poses}.
(function () {
  const DEFAULT = [{"name": "think", "words": "hmm|hmmm|think|wonder|guess", "in": 400, "hold": 1400, "out": 500, "front": "L"}, {"name": "delight", "words": "whoa|wow|woah|yay", "in": 300, "hold": 900, "out": 500}, {"name": "thumbsup", "words": "great|perfect|nice|awesome", "in": 300, "hold": 1000, "out": 400}];
  const ta = document.getElementById('lib'), msg = document.querySelector('#libmsg small'), frame = document.getElementById('b');
  const fromHash = () => { try { const m = location.hash.match(/rules=([^&]+)/); return m ? decodeURIComponent(escape(atob(m[1]))) : null; } catch (e) { return null; } };
  ta.value = fromHash() || localStorage.getItem('bounce-rules') || JSON.stringify(DEFAULT, null, 1);
  function apply() {
    let rules; try { rules = JSON.parse(ta.value); } catch (e) { msg.textContent = 'Not valid JSON: ' + e.message; msg.style.color = '#b00'; return; }
    if (!Array.isArray(rules)) { msg.textContent = 'The file must be a list [ ... ] of rules.'; msg.style.color = '#b00'; return; }
    frame.contentWindow.postMessage({ b3plugin: 'library', value: rules }, '*');
  }
  addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data || e.data.b3plugin !== 'library-applied') return;
    const d = e.data; if (d.poses) document.getElementById('poses').textContent = d.poses.join(', ');
    if (d.errors && d.errors.length) { msg.textContent = 'Not applied: ' + d.errors.join('; '); msg.style.color = '#b00'; }
    else { msg.textContent = 'Applied ' + d.count + ' rules. Try a sentence with one of the words.'; msg.style.color = '#070'; localStorage.setItem('bounce-rules', ta.value); }
  });
  document.getElementById('apply').onclick = apply;
  document.getElementById('reset').onclick = () => { ta.value = JSON.stringify(DEFAULT, null, 1); localStorage.removeItem('bounce-rules'); history.replaceState(null, '', location.pathname); apply(); };
  document.getElementById('share').onclick = async () => {
    const url = location.origin + location.pathname + '#rules=' + btoa(unescape(encodeURIComponent(ta.value)));
    try { await navigator.clipboard.writeText(url); msg.textContent = 'Link copied.'; } catch (e) { prompt('Copy this link:', url); }
  };
  // apply saved or shared edits once the frame is up
  if (ta.value !== JSON.stringify(DEFAULT, null, 1)) frame.addEventListener('load', () => setTimeout(apply, 400));
})();
