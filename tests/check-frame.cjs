// test-frame.cjs <frame.html>: regressions run against the GENERATED frame, not the generator (a Python f-string turned "\b" into a
// backspace in 0.14.2 and the left point never fired; found by the page owner). Run: node slot/test-frame.cjs slot/frame.html
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(process.argv[2] || __dirname + '/frame.html', 'utf8');
// 1 no control characters anywhere (a stray \b, \f, \v from a generator escape)
const bad = [...html].map((c, i) => [c.charCodeAt(0), i]).filter(([c]) => c < 32 && c !== 10 && c !== 13 && c !== 9);
assert.deepStrictEqual(bad, [], 'control characters in the frame at ' + JSON.stringify(bad.slice(0, 5)));
// 2 the left-point predicate, executed as shipped
const m = html.match(/left:(\/\\b\(dots\?\|trail\|behind\)\\b\/i)\.test/);
assert.ok(m, 'left-point predicate not found in its shipped form');
const re = eval(m[1]);
for (const [s, want] of [['See those little dots over there?', true], ['that trail', true], ['behind me', true], ['the dot', true], ['the ball over there', false], ['abdots', false]])
  assert.strictEqual(re.test(s), want, `left predicate on "${s}"`);
// 3 every script in the frame parses
for (const [, src] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) new Function(src);
console.log('PASS frame: no control chars; left-point predicate true for dots/trail/behind/dot, false for ball and abdots; scripts parse');
