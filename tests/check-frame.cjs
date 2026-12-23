// test-frame.cjs <frame.html>: regressions run against the GENERATED frame, not the generator (a Python f-string turned "\b" into a
// backspace in 0.14.2 and the left point never fired; found by the page owner). Run: node slot/test-frame.cjs slot/frame.html
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(process.argv[2] || __dirname + '/frame.html', 'utf8');
// 1 no control characters anywhere (a stray \b, \f, \v from a generator escape)
const bad = [...html].map((c, i) => [c.charCodeAt(0), i]).filter(([c]) => c < 32 && c !== 10 && c !== 13 && c !== 9);
assert.deepStrictEqual(bad, [], 'control characters in the frame at ' + JSON.stringify(bad.slice(0, 5)));
// Left and right are explicit actions, not a hidden sentence predicate.
assert.ok(html.includes('left:selected==="left"'), 'left direction comes from the selected JSON action');
// 3 every script in the frame parses
for (const [, src] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) new Function(src);
console.log('PASS frame: no control chars; left direction explicit; scripts parse');
