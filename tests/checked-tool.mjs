// Check the compiler's proof, the real encoder offset and the caller's
// source location. No query should grant rights to a raw address.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from '../tools/schwa-tool.mjs';

function ask(status, ...args) {
  const { status: got, records } = request(args);
  assert.equal(got, status, JSON.stringify(records[0]));
  return records;
}
function explain(file, text) {
  const at = readFileSync(file).indexOf(text);
  assert.ok(at >= 0);
  const [row, summary] = ask(0, 'explain', file, '--byte', String(at));
  assert.equal(summary.checked, true);
  assert.equal(row.source, text);
  return row;
}

const sum = 'examples/prefix-sum.schwa';
const [summary] = ask(0, 'check', sum);
assert.equal(summary.checked, true);
assert.match(summary.hostContract, /between calls/);
assert.match(summary.hostContract, /reentry/);
const row = explain(sum, '(^ p)');
assert.equal(row.function, 'sum');
assert.equal(row.functionBytes, 49);
assert.equal(row.type, 'i32');
assert.deepEqual(row.access.root,
                 { name: 'words', elements: 4096, elementBytes: 4 });
assert.equal(row.access.through, '(@ i32)');
assert.equal(row.access.permission, 'read');
assert.equal(row.access.itemGuards, 0);
assert.equal(row.access.capturedLength, 'n');
assert.deepEqual(row.access.load, { op: 'i32.load', offset: 16, width: 4 });
assert.ok(row.instructions.includes('i32.shl'));
assert.ok(row.instructions.includes('i32.load'));
assert.equal(row.guards.length, 1);
assert.equal(row.guards[0].source, '(slice-prefix words n)');
assert.equal(row.guards[0].condition, 'n <=u 4096');
const loop = row.facts.find(f => f.kind === 'index');
assert.equal(loop.condition, 'i <u n');
assert.equal(loop.stride, 1);
assert.equal(loop.origins[0].source, '(each (p xs) (inc! s (^ p)))');

const slices = 'examples/slices.schwa';
const get = explain(slices, '(^ (slice-at words i))');
assert.equal(get.access.lookup.optional, false);
assert.equal(get.guards[0].condition, 'i <u 4096');
assert.equal(get.guards[0].onFailure, 'trap');
assert.equal(get.access.itemGuards, 1);
const maybe = explain(slices, '(^ p)');
assert.equal(maybe.guards[0].onFailure, 'none');
assert.equal(maybe.access.lookup.optional, true);
assert.equal(maybe.facts.some(f => f.stride), false);
assert.equal(explain(slices, '(slice-at? words i)').type, '(@? i32)');
const part = explain(slices, '(slice-sub words start count)');
assert.deepEqual(part.view.starts, ['start']);
assert.deepEqual(part.guards.map(g => g.condition),
                 ['start <=u 4096', 'count <=u 4096 - start']);

for (const name of ['checked', 'each', 'slice-prefix', 'slice-len', '^',
                    'slice-sub', 'slice-at', 'slice-at?', 'if-some']) {
  const [d] = ask(0, 'describe', sum, name);
  assert.equal(d.checked, true);
  assert.equal(d.exampleKind, 'tested expression');
}
const plain = 'tests/compile/one.schwa';
const [walk, plainSummary] = ask(0, 'describe', plain, 'each');
assert.equal(plainSummary.checked, false);
assert.equal(plainSummary.hostContract, undefined);
assert.match(walk.signature, /count/);
ask(1, 'describe', plain, 'slice-prefix');

const dir = mkdtempSync('out/checked-tool-');
const file = dir + '/input.schwa';
const source = body => writeFileSync(file,
  `(module (${dir.replace('/', ' ')} input) (checked))
(buffer a i32 4)
(buffer b i32 2)
(func (f [n i32]) -> i32
  (let ([s 0]) ${body} s))
(expose "f" f)
`);
try {
  // Two separate roots in the same Wasm page. Only one has a guard.
  source(`(each (x a) (inc! s (^ x)))
          (each (y (slice-prefix b n)) (inc! s (^ y)))`);
  const first = explain(file, '(^ x)');
  const second = explain(file, '(^ y)');
  assert.equal(first.access.root.name, 'a');
  assert.deepEqual(first.guards, []);
  assert.equal(second.access.root.name, 'b');
  assert.equal(second.guards[0].condition, 'n <=u 2');
  assert.notEqual(second.access.load.offset, first.access.load.offset);
  source('(each (p (slice-prefix b 1)) (inc! s (^ p)))');
  assert.deepEqual(explain(file, '(^ p)').guards, []);

  source(`(let ([xs (slice-prefix b n)])
            (each (p (slice-prefix xs 1)) (inc! s (^ p))))`);
  const nested = explain(file, '(^ p)');
  assert.equal(nested.access.capturedLength, '1');
  assert.deepEqual(nested.guards.map(g => g.condition),
                   ['n <=u 2', '1 <=u len(xs)']);

  source(`(let ([xs (slice-sub a n 1)] [ys (slice-sub b 0 n)])
            (each (x xs) (inc! s (^ x)))
            (inc! s (^ (slice-at ys 1))))`);
  const window = explain(file, '(^ x)');
  assert.equal(window.access.itemGuards, 0);
  assert.deepEqual(window.access.starts, ['n']);
  assert.deepEqual(window.guards.map(g => g.condition),
                   ['n <=u 4', '1 <=u 4 - n']);
  const other = explain(file, '(^ (slice-at ys 1))');
  assert.equal(other.access.root.name, 'b');
  assert.equal(other.guards.at(-1).condition, '1 <u len(ys)');
  source('(if-some (p (slice-at? b (+ 1 1))) (then (inc! s (^ p))))');
  const miss = explain(file, '(slice-at? b (+ 1 1))');
  assert.equal(miss.view.lookup.outcome, 'none');
  assert.deepEqual(miss.guards, []);

  writeFileSync(file, readFileSync(file, 'utf8').replace('b i32', 'b i64'));
  assert.equal(ask(1, 'check', file)[0].code, 'S4000');

  for (const [expr, code, blame = expr] of [
    ['(slice-len (slice-prefix b 3))', 'S4001', '(slice-prefix b 3)'],
    ['(slice-len (slice-sub b 1 2))', 'S4001', '(slice-sub b 1 2)'],
    ['(^ (slice-at b (+ 1 1)))', 'S4001', '(slice-at b (+ 1 1))'],
    ['(^ (slice-at? b 1))', 'S4000'],
    ['(i32.load 16)', 'S4000'],
  ]) {
    source(`(inc! s ${expr})`);
    const [bad] = ask(1, 'check', file);
    assert.equal(bad.code, code);
    assert.deepEqual(bad.edits, []);
    const why = readFileSync(file).subarray(...bad.range).toString();
    assert.equal(why, blame);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('checked proofs, observed memory offsets and diagnostics agree');
