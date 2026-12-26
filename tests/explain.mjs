// Verify the actual encoding, erased code, proof use and error locations.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync }
  from 'node:fs';
import { request } from '../tools/schwa-tool.mjs';

function query(status, ...args) {
  const reply = request(args);
  assert.equal(reply.status, status, JSON.stringify(reply.records[0]));
  return reply.records[0];
}
function span(record) {
  return readFileSync(record.file).subarray(...record.range).toString();
}
function explain(file, text, delta = 0, dependency) {
  const at = readFileSync(dependency ?? file).indexOf(text);
  assert.ok(at >= 0, text);
  const args = dependency ? ['--file', dependency] : [];
  const row = query(0, 'explain', file, '--byte', String(at + delta), ...args);
  assert.equal(row.kind, 'explanation');
  assert.equal(row.file, dependency ?? file);
  assert.equal(row.source, span(row));
  return row;
}

// One zero byte for the locals vector, i32.const 42, then end.
const one = explain('tests/compile/one.schwa', '42');
assert.equal(one.function, 'answer');
assert.equal(one.functionBytes, 4);
assert.deepEqual(one.instructions, ['i32.const']);
assert.deepEqual(one.instructionOffsets, [1]);
const area = explain('tests/compile/prefixed.schwa', '(* (spot.w', 0,
                     'tests/compile/lib/shapes.schwa');
assert.equal(area.function, 'spot-area');
assert.equal(area.type, 'i32');
assert.deepEqual(area.instructions,
                 ['local.get', 'i32.load', 'local.get', 'i32.load', 'i32.mul']);

const dir = mkdtempSync('out/explain-');
const file = dir + '/demo.schwa';
const header = `(module (${dir.replace('/', ' ')} demo))`;
const host = '(func (main) -> i32 1)\n(expose "main" main)';
function source(text) {
  const body = header + '\n;; naïve 🐦\n' + text;
  writeFileSync(file, body.replaceAll('\n', '\r\n'));
}
function bad(text) {
  source(host + '\n' + text);
  const before = readFileSync(file);
  const d = query(1, 'check', file);
  assert.deepEqual(readFileSync(file), before);
  return d;
}

try {
  source(`(macro (plus a b) (+ a b))
(func (main [p (@? i32)] [n i32]) -> i32
  (unless p (return -1))
  (if 0 (drop (plus 2 n)))
  (static-if 0 (missing))
  (static-when 0 (missing-a) (missing-b))
  (plus (^ p) (i32 (* 2 (/ 7 2)))))
(func (twice [x i32]) -> i32 (+ x x))
(func (machine) -> i32 (* 2 (/ (i32 7) 2)))
(func (unused) -> i32 (+ 9 2))
(func inline (triple [n i32]) -> i32 (* 3 n))
(func (guard [p (@? i32)]) -> i32
  (unless p (return 0))
  (if 0 (set! p none))
  (let ([v (^ p)]) (set! p none) (triple v)))
(expose "guard" guard)
(expose "main" main)
(expose "twice" twice)
(expose "machine" machine)`);
  const load = explain(file, '(^ p)');
  assert.equal(load.type, 'i32');
  assert.equal(load.expansion[0].name, 'plus');
  assert.equal(span(load.expansion[0].definition),
               '(macro (plus a b) (+ a b))');
  assert.equal(load.guards[0].source, '(unless p (return -1))');
  assert.equal(load.facts[0].name, 'p');
  assert.equal(load.facts[0].used, true);
  assert.deepEqual(load.instructions, ['local.get', 'i32.load']);
  assert.equal(load.functionBytes, explain(file, '(plus (^').functionBytes);
  const folded = explain(file, '(plus 2');
  assert.equal(folded.type, 'i32');
  assert.equal(folded.erased, true);
  assert.deepEqual(folded.instructions, []);
  const skipped = explain(file, '(missing)');
  assert.equal(skipped.erased, true);
  assert.equal(skipped.type, null);
  assert.deepEqual(skipped.choice, { kind: 'static', arm: 1 });
  assert.equal(explain(file, '(missing-b)').erased, true);
  const unused = explain(file, '(+ 9 2)');
  assert.equal(unused.status, 'unlinked');
  assert.equal(unused.erased, true);
  assert.equal(unused.functionBytes, null);
  const literal = explain(file, '(* 2 (/ 7');
  assert.equal(literal.arithmetic, 'literal');
  assert.equal(literal.literal, '7');
  assert.equal(explain(file, '(* 2 (/ (i32').arithmetic, 'i32');
  for (const [delta, offset] of [[3, 1], [5, 3]]) {
    const atom = explain(file, '(+ x x)', delta);
    assert.equal(atom.source, 'x');
    assert.deepEqual(atom.instructions, ['local.get']);
    assert.deepEqual(atom.instructionOffsets, [offset]);
  }
  const written = explain(file, '(set! p none) (triple');
  assert.equal(written.facts[0].invalidated, true);
  const ignored = explain(file, '(if 0 (set!');
  assert.equal(ignored.facts[0].invalidated, false);
  const body = explain(file, '(* 3 n)');
  assert.equal(body.expansion[0].kind, 'inline');
  assert.equal(span(body.expansion[0].call), '(triple v)');
  assert.equal(body.function, 'guard');
  assert.ok(body.instructions.includes('i32.mul'));
  const stats = () =>
    [file, dir].map(p => statSync(p, { bigint: true }).ctimeNs);
  const before = stats();
  const stopped = request(['check', file], () => true);
  assert.equal(stopped.status, 2);
  assert.equal(stopped.records.at(-1).cancelled, true);
  assert.deepEqual(stats(), before);
  query(0, 'check', file);
  query(1, 'explain', file, '--byte', String(readFileSync(file).length));
  query(2, 'check', file, '--lib', '--jsonl');
  query(2, 'check', file, 'unknown');
  query(2, 'explain', file, '--byte', '-1');
  query(2, 'explain', file, '--byte', '5', '--file', file, '--file', file);

  const ro = bad('(func (f [x (@? i32)]) (when-some (y x) (set! y y)))');
  assert.equal(ro.code, 'S1001');
  assert.equal(span(ro), '(set! y y)');
  assert.equal(span(ro.related.find(r => r.reason === 'refined here')), 'y');
  const wrong = bad('(func (f [x i32]) -> i32 (f64 x))');
  assert.equal(wrong.expected, 'i32');
  assert.equal(wrong.actual, 'f64');
  assert.equal(span(wrong), '(f64 x)');
  assert.equal(bad('(func (f) (for (i 0 2 0) (nop)))').code, 'S2001');
  assert.equal(bad('(func (f [x i32]) -> i32 (static-if x 2 3))').code,
               'S3001');
  source(host + '\n(func (a)) (func (b) -> i32 bad) (func (c) -> i32 bad)');
  const [b, c] = request(['check', file]).records;
  assert.equal(span(b), 'bad');
  assert.equal(span(c), 'bad');
  assert.ok(b.range[0] < c.range[0]);

  const typo = bad('(func (f [total i32]) -> i32 (+ total totl))');
  assert.equal(span(typo), 'totl');
  assert.deepEqual(typo.edits, [
    { file, range: typo.range, replacement: 'total' },
  ]);
  for (const args of ['[total f64]', '[total i32] [totel i32]']) {
    assert.deepEqual(bad(`(func (f ${args}) -> i32 totl)`).edits, []);
  }
  assert.deepEqual(bad('(func (f [p (@? i32)]) -> i32 (^ p))').edits, []);
  console.log('explanations, checked edits and cancellation agree');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
