// Exercise the actual terminal hosts, including recovery after errors.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { schwaSession } from '../tools/session.mjs';

const invalid = schwaSession(['(checked)', '(ggg base)']);
const startup = await invalid.begun;
assert.match(startup[0], /S4000/);
assert.deepEqual(await invalid.statement('1'), startup);
invalid.end();

const statements = readFileSync('tests/fixtures/checked-session.schwa', 'utf8');
function repl(input, args, expected = 0) {
  const r = spawnSync(process.execPath, ['tools/repl.mjs', ...args],
                      { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  const text = r.stdout + r.stderr;
  assert.equal(r.status, expected, text);
  return text;
}
for (const flags of [[], ['--chez']]) {
  const text = repl(statements, [...flags, '(checked)']);
  assert.deepEqual([...text.matchAll(/^> \(total\)\n(\d+)/gm)].map(m => m[1]),
                   ['4', '4', '2']);
  assert.equal(text.match(/S4000:/g)?.length, 3, text);
  assert.match(text, /recompiled: len, total, one, maybe/);
  assert.match(text, /> \(one 2\)\n0\n> \(maybe 0\)\n0\n> \(maybe 1\)\n7/);
  assert.match(text, /> \(one 2\)\nit stopped: unreachable\n> \(one 1\)\n0/);
  assert.match(text, /one: S4001:/);
  assert.match(text, /safe: S4002:/);
  assert.match(text, /> \(safe 1\)\n0\n> \(safe 2\)\n-9/);
  assert.match(text, /> \(one 0\)\n0\n> \(maybe -1\)\n7/);
  assert.match(text, /> \(len 3\)\nit stopped: unreachable\n> \(len 2\)\n2/);
  const mix = repl('', [...flags, '(checked)', '(ggg base)'], 1);
  assert.match(mix, /S4000/);
}
const text = repl(`:load (examples prefix-sum)
(sum 5)
(sum -1)
:load (tests compile one)
(sum 0)
`, ['(checked )']);
assert.match(text, /> \(sum 5\)\n0\n> \(sum -1\)\nit stopped: unreachable/);
assert.match(text, /S4000: module and session checked modes differ/);
assert.match(text, /> \(sum 0\)\n0/);
console.log('checked sessions preserve proofs across edits and loads');
