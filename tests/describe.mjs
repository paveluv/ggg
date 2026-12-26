// Run from the tree root after building schwa-tool. The prefixed fixture
// has two spot-area definitions, private helpers and an imported hook.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { description } from '../tools/language-card.mjs';

function ask(name, module = 'prefixed', status = 0) {
  const source = `tests/compile/${module}.schwa`;
  const query = ['describe', source, name, '--jsonl'];
  const r = spawnSync('./schwa-tool', query, { encoding: 'utf8' });
  if (r.error) throw r.error;
  assert.equal(r.status, status, name + '\n' + r.stderr + r.stdout);
  const records = r.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(records.at(-1).kind, 'summary');
  const found = records.find(row => row.kind === 'description');
  if (status) return assert.equal(found, undefined, name);
  assert.equal(found.v, 1);
  assert.equal(found.name, name);
  assert.equal(found.usesPartial, true);
  if (found.definition.file) {
    const { file, range, source } = found.definition;
    assert.equal(readFileSync(file).subarray(...range).toString(), source);
  }
  return found;
}

const local = ask('spot-area');
assert.equal(local.definition.library, '(tests compile prefixed)');
assert.equal(local.params[0].type, 'i32');
const imported = ask('s:spot-area');
assert.equal(imported.definition.name, 'spot-area');
assert.equal(imported.definition.library, '(tests compile lib shapes)');
assert.equal(imported.params[0].name, 'p');
assert.equal(imported.params[0].mode, 'value');
assert.equal(imported.params[0].unit, 'address');
assert.equal(imported.params[0].type, '(@ spot)');
assert.equal(imported.returns, 'i32');
assert.ok(imported.uses.some(use => use.name === 'area'));
assert.match(imported.example, /s:spot-area/);
assert.match(imported.failure, /i32\.load/);
const setter = ask('s:spot-set!');
assert.equal(setter.returns, 'no value');
assert.match(setter.mutations, /i32\.store/);

assert.equal(ask('s:spot').sizeBytes, 16);
assert.equal(ask('s:spot.h').offsetBytes, 12);
assert.equal(ask('s:twice-area').params[0].mode, 'syntax');
assert.equal(ask('low/on-event').definition.kind, 'hook');
assert.equal(ask('row-at', 'any').returns, '(@ T)');
assert.deepEqual(ask('flock', 'places').targets, ['shader']);

assert.equal(ask('i32.mul').example, '(i32.mul (i32 6) (i32 2))');
assert.match(ask('i32x4.extract_lane').example, /extract_lane 0 /);
for (const name of ['static-if', 'if', 'when', 'for', 'inc!', 'i32.load',
                    '@', '@?']) {
  const { example, expected, evaluation } = ask(name);
  const card = description(name);
  assert.equal(example, card.example);
  assert.equal(expected, card.expected);
  assert.equal(evaluation, card.evaluation);
}
ask('s:helper', 'prefixed', 1);     // private
ask('reset-events!', 'prefixed', 1); // outside the only list
console.log('describe resolves module, imported, prelude and builtin names');
