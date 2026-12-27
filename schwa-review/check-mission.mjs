// Run from the root with out/schwac.wasm and out/repl.wasm built.
// Review probes, outside the test suite. Report costs and current limits
// without locking the old costs or rejections into conformance tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bodies, build, cleanup, compile, dir, instantiate, run,
} from '../tests/checked-build.mjs';

// Two fields at each level refer to the same preceding layout. Only
// the root is allocated. Keep disposal callable to measure its body.
function repeated(depth) {
  let code = '(layout t0 [v i32])\n';
  for (let i = 1; i <= depth; i++) {
    const prev = 't' + (i - 1);
    code += `(layout t${i} [a (@own? ${prev})] [b (@own? ${prev})])\n`;
  }
  code += `(func (dispose [p (@own t${depth})]) (free! p))
(func (run) (dispose (new-owned t${depth} [a none] [b none])))
(expose "run" run)`;
  const bytes = build(code);
  const e = instantiate(bytes);
  for (let i = 0; i < 10000; i++) e.run();
  sizes('depth ' + depth, bytes);
}

// Print all bodies so helper extraction remains visible after E3B.
function sizes(name, bytes) {
  console.log(name, bytes.length, 'bytes. Bodies',
              bodies(bytes).map(b => b.length).join(' '));
}

// Keep the original two-function control alongside the imported walk.
// tests/checked-library.mjs compares both import choices to complete WAT.
function kernel() {
  const path = dir + '/words.wasm';
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "schwa-review/words-call.wat" "${path}")`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ref = readFileSync(path);
  const bytes = build(`(buffer words i32 4096)
(func (total [xs (slice i32)]) -> i32 (effects read)
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
(func (sum [n i32]) -> i32 (total (slice-prefix words n)))
(expose "sum" sum)`);
  const { memory, sum } = instantiate(bytes);
  const words = new Int32Array(memory.buffer, 16, 4096);
  let expected = 0;
  assert.equal(sum(0), 0);
  for (let i = 0; i < words.length; i++) {
    words[i] = Math.imul(i + 11, 0x65bf193);
    expected = (expected + words[i]) | 0;
    assert.equal(sum(i + 1), expected);
  }
  for (const n of [-2147483648, -1, 4097, 2147483647]) {
    assert.throws(() => sum(n), WebAssembly.RuntimeError);
  }
  sizes('imported inline', compile('examples/prefix-sum.schwa'));
  sizes('two functions', bytes);
  sizes('WAT reference', ref);
  assert.deepEqual(bytes, ref);
}

function segment() {
  const path = 'examples/composite.schwa';
  const source = readFileSync(path, 'utf8');
  const annotated = compile(path);
  const bounded = source.slice(source.indexOf('\n'));
  const original = build(bounded.replace('  (effects read write)', '')
                                .replace('  (effects read)', ''));
  assert.ok(bounded.includes('(effects read write)'));
  assert.ok(bounded.includes('(effects read)'));
  const manual = bounded.replace('(with-owned ([s ', '(let ([s ')
    .replace('(last-known s)))',
             '(let ([result (last-known s)]) (free! s) result)))');
  assert.ok(manual.includes('(free! s)'));
  assert.ok(!manual.includes('with-owned'));
  for (const [name, bytes] of [
    ['scoped', original], ['scoped with bounds', annotated],
    ['explicit with bounds', build(manual)],
  ]) {
    const e = instantiate(bytes);
    for (let x = 0; x < 12000; x++) {
      assert.equal(e.run(x, 7, 0, 2), x + 2);
      assert.equal(e.run(x, 7, 1, 2), x + 9);
    }
    sizes(name, bytes);
  }
  assert.ok(annotated.length < original.length);
}

function session(name, input) {
  let first;
  for (const flags of [[], ['--chez']]) {
    const r = run(process.execPath, ['tools/repl.mjs', ...flags, '(checked)'],
                  input);
    const text = r.stdout + r.stderr;
    assert.equal(r.status, 0, text);
    const results = text.match(/^(?:-?\d+$|S\d{4}(?=:))/gm);
    assert.ok(results, text);
    if (first) assert.deepEqual(results, first, text);
    first = results;
  }
  console.log(name, first.join(' '));
}

try {
  kernel();
  for (const depth of [1, 4, 6, 8, 10, 12, 16]) repeated(depth);
  segment();
  session('Direct effect bound and replacement', `
(buffer words i32 1)
(func (inner) -> i32 (effects read) 42)
(func (outer) -> i32 (effects) (inner))
(outer)
(func (inner) -> i32 (effects read) (^ (slice-at words 0)))
(outer)
(func (outer) -> i32 (effects read) (inner))
(func (inner) -> i32 (effects read) (^ (slice-at words 0)))
(outer)
`);
  session('Heap call, frame projection, frame call', `
(layout point [x i32])
(func (read-x [p (@ point)]) -> i32 (effects read) (point.x p))
(with-owned ([p (new-owned point [x 42])]) (read-x p))
(with-frame (r) (let ([p (new r point [x 42])]) (point.x p)))
(with-frame (r) (let ([p (new r point [x 42])]) (read-x p)))
`);
  session('Checked inline definition', `
(func inline (plus-one [a i32]) -> i32 (+ a 1))
(plus-one 41)
`);
  session('Single-heap package without source', `
(layout source (exists T)
  [get (fn [p (@ T)] -> i32 (effects read))] [bytes allocation-size])
42
`);
} finally {
  cleanup();
}
