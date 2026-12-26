// node tests/selection.mjs [compiler.wasm] after building the compiler.
// Both compilers must match each other and the hand-erased controls.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
const name = 'selection-' + process.pid;
const file = 'out/' + name;
const input = file + '.schwa';
const output = file + '.wasm';

function build(body, error, header = '') {
  const source = `(module (out ${name}) ${header})
${body}
(expose "main" main)
`;
  writeFileSync(input, source);
  let first;
  for (const [exe, ...args] of [
    [process.execPath, 'tools/run.mjs', compiler, input, output],
    ['scheme', '--script', 'meta/build.ss', input, name],
  ]) {
    const r = spawnSync(exe, args, { encoding: 'utf8', timeout: 30000 });
    if (r.error) throw r.error;
    const why = source + r.stdout + r.stderr;
    assert.equal(r.status, error ? 1 : 0, why);
    if (error) {
      assert.match(r.stdout + r.stderr, error, why);
      assert.ok(!existsSync(output), why);
    } else {
      const bytes = readFileSync(output);
      if (first) assert.deepEqual(bytes, first);
      first = bytes;
    }
  }
  return first;
}

const main = body => `(func (main [k i32] [p (@? i32)]) -> i32 ${body})`;
const plain = build(main('42'));
const hidden = main('(if 1 42 (missing))');
assert.deepEqual(build(main('(static-if 1 42 (missing))')), plain);
assert.deepEqual(build(`(const key 2)
${main(`(static-case key
  [(1) (missing)]
  [(2 3) (static-if (type-is? k i32)
           (static-if (built-for? wasm) 42 (missing)) (missing))]
  [else (missing)])`)}`), plain);

// A dropped branch may take a function's address, allocate a string,
// introduce a local, write a guarded variable or jump out of the loop.
// None of those effects belongs to the selected code.
const loop = skipped => `(signature (unary [x i32]) -> i32)
(buffer unused i32 8192)
(data sample i32 1 2 3)
(func (dead [x i32]) -> i32 (* 5 x))
${main(`(block escape
  (unless p (return -1))
  (loop top
    ${skipped}
    (drop (^ p))
    (when k (br top k 0))))
(^ p)`)}`;
const dead = `(drop (function unary dead))
  (drop (ref.func dead))
  (drop (^ unused))
  (drop (^ sample))
  (drop (dead k))
  (drop (i32 "not allocated"))
  (let ([x (+ k 1)]) (set! k x))
  (set! p none)
  (br escape)`;
const live = build(loop(''));
assert.deepEqual(build(loop(`(if 0 (then ${dead}))`)), live);
assert.deepEqual(build(loop(`(case 1 [(0) ${dead}])`)), live);

assert.deepEqual(build(loop(`(if 0 (then (drop (^ p)) ${dead}))`)), live);
assert.deepEqual(build(loop(`(if (and 0 (begin ${dead})) (nop))`)), live);
const write = use => main(`(unless p (return -1))
  (loop top ${use} (set! p none) (br_if top k))
  0`);
assert.deepEqual(build(write('(if 0 (drop (^ p)))')), build(write('')));

const bytes = build(`(var digits i32 0)
(func (note [n i32]) -> i32 (set! digits (+ (* 10 digits) n)) n)
(func (main) -> i32
  (let ([(a b) (static-br_if absent (note 1) (note 2) 0)])
    (+ (* 100 digits) (* 10 a) b)))
(func (taken) -> i32 (block out (static-br_if out 42 1)))
(func (left [k i32]) -> f64 (let ([x (if k 1 (f64 2))]) x))
(func (right [k i32]) -> f64 (let ([x (if (not k) (f64 2) 1)]) x))
(func (outer [k i32]) -> f64 (if k (if k 1 0) (f64 2)))
(func (literal) -> f64 (* 2 (/ 7 2)))
(func (typed) -> i32 (* 2 (/ (i32 7) 2)))
(expose "taken" taken)
(expose "left" left)
(expose "right" right)
(expose "outer" outer)
(expose "literal" literal)
(expose "typed" typed)`);
const e = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
assert.equal(e.main(), 1212);
assert.equal(e.taken(), 42);
for (const f of [e.left, e.right, e.outer]) {
  assert.equal(f(0), 2);
  assert.equal(f(1), 1);
}
assert.equal(e.literal(), 7);
assert.equal(e.typed(), 6);

build(main('(let ([v (if 1 "hi" none)]) (if v 1 0))'));
build(main('(let ([v (case 1 [(1) "hi"] [else none])]) (if v 1 0))'));
// The result type must not depend on whether the taken arm returns.
for (const test of ['(if 1 (return 7) (f64 3))',
                    '(case 0 [(0) (return 7)] [else (f64 3)])']) {
  build(main(test), /wants i32, has f64/);
  const code = build(main(`(let ([v ${test}]) (i32 v))`));
  const instance = new WebAssembly.Instance(new WebAssembly.Module(code));
  assert.equal(instance.exports.main(0, 0), 7);
}
build(hidden, /missing/);
build(main('(and 0 (missing))'), /missing/);
build(main('(or 1 (missing))'), /missing/);
build(main('(loop top (drop (br_if top 42 0))) 0'), /carries nothing/);
build(main('(case 1 [(1) 42] [else (missing)])'), /missing/);
build(main('(br_if absent 42 0)'), /absent/);
build(main('(static-br_if absent 42 1)'), /absent/);
build(main('(static-br_if absent (missing) 0)'), /missing/);
build(main('(if 0 (unless p (return 0))) (^ p)'), /may be none/);
build(main('(when-some (q p) (if 0 (set! q q))) 42'), /read-only/);
build(main('(if 1 (i32 42) (f32 1))'), /f32/);
for (const test of ['(if k (if k 1 2) (f64 3))',
                    '(if (not k) (f64 3) (if k 1 2))']) {
  build(main(`(let ([x ${test}]) (i32 x))`), /f64/);
}
for (const expr of ['(static-if k 42 0)', '(static-case k [(1) 42] [else 0])',
                    '(block out (static-br_if out 42 k))']) {
  build(main(expr), /S3001/);
}
for (const expr of ['(or 1 k)', '(or 1 memory.size)', '(i32 "x")',
                    '(i32 message)', '(i32 buf)', 'addr']) {
  build(`(const message "x")
(buffer buf i32 1)
(const addr (i32 buf))
${main(`(drop addr) (static-if ${expr} 42 0)`)}`, /S3001/);
}
build(main('(static-case 1 [((i32 "x")) 0] [else 42])'), /S3001/);
build(`(func inline (pick [x i32]) -> i32 (static-if x 42 0))
${main('(pick 1)')}`, /S3001/);

// Inlining a library function must preserve its diagnostics.
const lib = name + '-lib';
writeFileSync(file + '-lib.schwa', `(library (out ${lib})
  (layer 2) (export pick))
(func inline (pick [k i32]) -> i32 (if 1 k (missing)))
`);
build(main('(pick k)'), /missing/, `(import (out ${lib}))`);
unlinkSync(file + '-lib.schwa');
unlinkSync(input);
console.log('static selection, checked erasure and branch types agree');
