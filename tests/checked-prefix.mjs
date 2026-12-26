// node tests/checked-prefix.mjs [core.wasm] [--positive|--diagnostics|--time]
// Both compilers build the actual example. Compare its single body, including
// local declarations, with an independently assembled WAT implementation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

const args = process.argv.slice(2);
const compiler = args.find(a => !a.startsWith('--')) ?? 'out/schwac.wasm';
const dir = mkdtempSync('out/checked-');
const input = dir + '/sample.schwa';
const output = dir + '/sample.wasm';
const name = dir.replace('/', ' ') + ' sample';

function run(cmd, args, input) {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  return r;
}

function compile(path, error) {
  let first;
  for (const [cmd, ...args] of [
    [process.execPath, 'tools/run.mjs', compiler, path, output],
    ['scheme', '--script', 'meta/build.ss', path, output.slice(4, -5)],
  ]) {
    const r = run(cmd, args);
    const text = r.stdout + r.stderr;
    const why = cmd + '\n' + readFileSync(path, 'utf8') + '\n' + text;
    assert.equal(r.status, error ? 1 : 0, why);
    if (error) {
      assert.match(text, error, why);
      assert.ok(!existsSync(output), why);
    } else {
      const bytes = readFileSync(output);
      if (first) assert.deepEqual(bytes, first, why);
      first = bytes;
    }
  }
  return first;
}

function build(body, error, clauses = '(checked)') {
  writeFileSync(input, `(module (${name}) ${clauses})\n${body}\n`);
  return compile(input, error);
}

function soleBody(bytes) {
  let p = 8;
  function uint() {
    let x = 0;
    for (let k = 0; k < 5; k++) {
      const b = bytes[p++];
      x += (b & 127) * 2 ** (7 * k);
      if (b < 128) return x;
    }
    throw Error('bad length');
  }
  while (p < bytes.length) {
    const section = bytes[p++];
    const end = uint() + p;
    if (section === 10) {
      assert.equal(uint(), 1, 'expected only the sum function');
      const size = uint();
      assert.equal(p + size, end);
      return bytes.subarray(p, end);
    }
    p = end;
  }
  throw Error('missing code section');
}

function instantiate(bytes) {
  const mod = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  const exports = new WebAssembly.Instance(mod).exports;
  assert.ok(exports.memory instanceof WebAssembly.Memory);
  assert.ok(!(exports.memory.buffer instanceof SharedArrayBuffer));
  return exports;
}

function checkSum(bytes) {
  const { sum, memory } = instantiate(bytes);
  const data = new DataView(memory.buffer);
  for (let i = 0; i < 4096; i++) {
    data.setInt32(16 + i * 4, Math.imul(i + 11, 0x65bf193), true);
  }
  const initial = Buffer.from(new Uint8Array(memory.buffer));
  let expected = 0;
  assert.equal(sum(0), 0);
  for (let n = 1; n <= 4096; n++) {
    expected = (expected + initial.readInt32LE(16 + (n - 1) * 4)) | 0;
    assert.equal(sum(n), expected, 'sum at length ' + n);
  }
  for (const n of [-2147483648, -1, 4097, 2147483647]) {
    assert.throws(() => sum(n), WebAssembly.RuntimeError);
  }
  assert.deepEqual(Buffer.from(memory.buffer), initial);
  return soleBody(bytes);
}

function assemble(name) {
  const control = dir + '/reference.wasm';
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "tests/reference-${name}.wat" "${control}")
`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(control), r.stdout + r.stderr);
  return readFileSync(control);
}

function parity() {
  const wat = assemble('each');
  const schwa = compile('examples/prefix-sum.schwa');
  const expected = checkSum(wat);
  assert.equal(expected.length, 49);
  const actual = checkSum(schwa);
  // Hex strings preserve byte positions even when one compiler adds a local.
  assert.equal(actual.toString('hex'), expected.toString('hex'));
  console.log('checked sum matches WAT, 49 bytes, 4097 lengths and 4 traps');
  if (args.includes('--time')) benchmark(wat, schwa);
}

// Same input, warmups and rotating call order as the review.
function benchmark(wat, schwa) {
  const guarded = build(`(buffer words i32 4096)
(func (guarded [n i32]) -> i32
  (when (>u n 4096) (unreachable))
  (let ([s 0])
    (for (i 0 n) (inc! s (^ (+ words i))))
    s))
(expose "sum" guarded)`, undefined, '');
  const original = assemble('guarded');
  assert.equal(checkSum(original).length, 57);
  console.log('current guarded for', checkSum(guarded).length, 'bytes');
  let total = 0;
  const cases = { wat, schwa, original, guarded };
  const entries = Object.entries(cases).map(([name, b]) => {
    const { memory, sum } = instantiate(b);
    const view = new DataView(memory.buffer);
    total = 0;
    for (let i = 0; i < 4096; i++) {
      const x = Math.imul(i + 1, 1664525);
      view.setInt32(16 + 4 * i, x, true);
      total = (total + x) | 0;
    }
    return { name, sum, times: [] };
  });
  for (let round = 0; round < 36; round++) {
    for (const { sum, times } of entries) {
      let result = 0;
      const start = performance.now();
      for (let j = 0; j < 4096; j++) result += sum(4096);
      const elapsed = performance.now() - start;
      assert.equal(result, total * 4096);
      if (round >= 4) times.push(elapsed);
    }
    entries.push(entries.shift());
  }
  for (const { name, times } of entries) {
    times.sort((a, b) => a - b);
    console.log(name, 'median ms', ((times[15] + times[16]) / 2).toFixed(3),
                'p95 ms', times[30].toFixed(3));
  }
}

function captures() {
  const bytes = build(`(buffer words i32 4)
(buffer empty i32 0)
(buffer next i32 2)

(macro (get q) (^ q))
(func (shadow [n i32]) -> i32
  (let ([s 0] [v (slice-prefix words n)] [words 99] [count 99] [index 99])
    (each (p v)
      (set! n 5)
      (let ([q p] [p 3]) (inc! s (get q))))
    s))

(func (chain [n i32] [m i32] [k i32]) -> i32
  (let ([a (slice-prefix words n)]
        [v (slice-prefix (slice-prefix a m) k)] [s 0])
    (each (p v) (inc! s (^ p)))
    (+ s (slice-len v))))

(func (copy [n i32]) -> i32
  (let ([s 0] [first (slice-prefix words n)] [xs first])
    (set! n 4)
    (each (p xs) (inc! s (^ p)))
    (+ s (slice-len xs))))

(func (nest [n i32] [m i32]) -> i32
  (let ([s 0] [xs (slice-prefix words n)])
    (each (p xs)
      (each (q (slice-prefix words m)) (inc! s (+ (^ p) (^ q)))))
    (each (p xs) (inc! s (^ p)))
    (each (p empty) (inc! s (^ p)))
    s))

(func (order) -> i32
  (let ([i 0] [s 0])
    (each (p (slice-prefix
               (slice-prefix words (begin (inc! i) i))
               (begin (inc! i) (- i 1))))
      (inc! s (^ p)))
    (+ s i)))

(func (earlier [n i32]) -> i32
  (slice-len (slice-prefix (slice-prefix words n) 0)))

(func (neighbor [n i32]) -> i32
  (let ([s 0])
    (each (p (slice-prefix next n)) (inc! s (^ p)))
    s))

(expose "shadow" shadow)
(expose "chain" chain)
(expose "copy" copy)
(expose "neighbor" neighbor)
(expose "nest" nest)
(expose "order" order)
(expose "earlier" earlier)`);
  const e = instantiate(bytes);
  const words = [7, 19, -5, 13];
  const data = new DataView(e.memory.buffer);
  words.forEach((v, i) => data.setInt32(16 + 4 * i, v, true));
  const sum = n => words.slice(0, n).reduce((a, b) => a + b, 0);
  for (let n = 0; n <= 4; n++) {
    assert.equal(e.shadow(n), sum(n));
    assert.equal(e.copy(n), sum(n) + n);
    for (let m = 0; m <= 4; m++) {
      assert.equal(e.nest(n, m), (m + 1) * sum(n) + n * sum(m));
    }
    assert.equal(e.earlier(n), 0);
  }
  assert.equal(e.order(), 9);
  // A smaller adjacent buffer has its own bound. Distinct neighbors
  // expose reads through the wrong root even within the same Wasm page.
  data.setInt32(32, 101, true);
  data.setInt32(36, 103, true);
  // The oracle computes mathematical end offsets, never Wasm products.
  const counts = [-1, 0, 1, 2, 3, 4, 5, 0x40000000, 0x80000000];
  for (const n of counts) for (const m of counts) for (const k of counts) {
    let end = 32n;
    const ok = [n, m, k].every(count => {
      const limit = end;
      end = 16n + 4n * BigInt.asUintN(32, BigInt(count));
      return end <= limit;
    });
    if (ok) assert.equal(e.chain(n, m, k), sum(k) + k);
    else assert.throws(() => e.chain(n, m, k), WebAssembly.RuntimeError);
  }
  assert.equal(e.neighbor(2), 204);
  assert.throws(() => e.neighbor(3), WebAssembly.RuntimeError);
  for (const n of [-1, 5]) {
    assert.throws(() => e.copy(n), WebAssembly.RuntimeError);
    assert.throws(() => e.earlier(n), WebAssembly.RuntimeError);
    assert.equal(e.nest(0, n), 0);
    assert.throws(() => e.nest(1, n), WebAssembly.RuntimeError);
  }
  console.log('checked prefix snapshots, nested walks and effects agree');
}

function diagnostics() {
  let refused = 0;
  const main = expr => `(func (main [n i32]) -> i32 ${expr})
(expose "main" main)`;
  const buffer = '(buffer words i32 4)\n';
  function reject(text, why, header) {
    build(text, why, header);
    refused++;
  }
  for (const header of ['(checked) (checked)', '(checked trust-me)',
                        '(checked) (import (ggg base))',
                        '(import (ggg base)) (checked)']) {
    reject(main('0'), /checked|import/, header);
  }
  for (const count of ['-1', '536870912', '4611686018427387905']) {
    // The last count times four wraps even a 64-bit product.
    reject(`(buffer words i32 ${count})\n` + main('0'),
           /buffer|count|S4001/);
  }
  for (const bad of ['(slice-prefix words -1)', '(slice-prefix words 5)',
                     '(slice-prefix (slice-prefix words 2) 3)']) {
    reject(buffer + main(`(slice-len ${bad})`), /S4001/);
  }
  const denied = /checked|S40\d\d|view|read-only|slice-|place|element/;
  for (const decl of [
    '(memory far i64 1)', '(host-memory extra 1 "env" "extra")',
    '(shared-memory 16)', '(buffer wrong f64 2)',
    '(host-func (foreign) -> i32 "env" "f")',
    '(func (unused [p (@ i32)]) -> i32 (^ p))',
    '(func (unused) -> i32 (i32.load 16))',
  ]) {
    reject(decl + '\n' + main('0'), denied);
  }
  reject('(func (main [p (@ i32)]) -> i32 (^ p))\n(expose "main" main)',
         denied);
  reject(buffer + '(macro (forge x) (i32.load x))\n' + main('(forge 16)'),
         denied);
  for (const expr of [
    '(^ words)', '(^ (+ words n))', '(i32 words)', '(i32.load 16)',
    '(^ ((@ i32) n))', '(let ([p (@ i32)]) (^ p))',
    '(i32.store 16 0) 0', '(memory.fill 16 0 4) 0',
    '(if 0 (i32.load 16) 1)', '(slice-len n)',
    '(let ([xs (slice-prefix words n)]) (set! xs words) 0)',
    '(let ([xs (slice-prefix words n)]) xs)',
    '(each (p words 2) (drop (^ p))) 0',
    '(each (p words) (set! p p)) 0',
    '(each (p words) (set! (^ p) 1)) 0',
    '(each (p words) (inc! (^ p))) 0',
    '(each (p words) (drop (i32.load offset=4 p))) 0',
    '(each (p words) (drop (^ (+ p 1)))) 0',
    '(each (p words) (let ([q p]) (drop (^ (+ q 1))))) 0',
  ]) {
    reject(buffer + main(expr), denied);
  }
  console.log(refused, 'checked boundary violations refused by both compilers');
}

try {
  assert.ok(!args.includes('--diagnostics') || !args.includes('--positive'));
  if (!args.includes('--diagnostics')) {
    parity();
    if (!args.includes('--time')) captures();
  }
  if (!args.includes('--positive') && !args.includes('--time')) diagnostics();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
