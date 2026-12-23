const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('gesture-runtime.js','utf8');
const rules = vm.runInNewContext(source + '\nGestureRules');
for(const defaultRules of Object.values(rules.defaults)) {const names=defaultRules.map(r=>r.name);const lookup=rules.compile(defaultRules,names);for(const r of defaultRules)assert.equal(lookup(r.words.split('|')[0]),r.name);}
for (const [avatar, poses] of [['bounce',['think','delight','thumbsup']],['bailey',['raise','hips','wide']]]) {
  assert.ok(fs.readFileSync(`${avatar}/frame.html`,'utf8').includes(source));
  const match = rules.compile([{name:poses[2],words:'dam|pond'},{name:poses[0],words:'dam'}],poses);
  assert.equal(match('Dam!'),poses[2]);
  assert.equal(match('dammed'),undefined);
  assert.equal(rules.compile([],poses)('dam'),undefined);
  assert.throws(()=>rules.compile([{name:'unknown',words:'dam'}],poses),/Unknown pose/);
  assert.throws(()=>rules.compile([{name:poses[0],words:'.*'}],poses),/whole words/);
}
console.log('PASS both frames embed the same interpreter; matching, precedence, empty and invalid rules');
