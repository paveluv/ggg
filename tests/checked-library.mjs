// node tests/checked-library.mjs [compiler.wasm] [--positive|--diagnostics]
// Build fresh clients and libraries in the same tree. The two compilers
// must emit identical modules or reject the same connection.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  args, assemble, bodies, build, cleanup, compile, dir, instantiate, run,
} from './checked-build.mjs';

const name = id => `(${dir.replace('/', ' ')} ${id})`;
const imports = specs => '(checked) (import ' + specs + ')';
function library(id, names, body, clauses = '(checked)') {
  const head = `(library ${name(id)} ${clauses} (export ${names}))`;
  writeFileSync(dir + '/' + id + '.schwa', head + '\n' + body + '\n');
  return name(id);
}

function exercise(bytes) {
  const { memory, sum } = instantiate(bytes);
  const words = new Int32Array(memory.buffer, 16, 4096);
  for (let i = 0; i < words.length; i++) {
    words[i] = Math.imul(i + 11, 0x65bf193);
  }
  const before = Buffer.from(new Uint8Array(memory.buffer));
  let result = 0;
  assert.equal(sum(0), 0);
  for (let i = 0; i < words.length; i++) {
    result = result + words[i] | 0;
    assert.equal(sum(i + 1), result);
  }
  for (const n of [-2147483648, -1, 4097, 2147483647]) {
    assert.throws(() => sum(n), WebAssembly.RuntimeError);
  }
  assert.deepEqual(Buffer.from(memory.buffer), before);
}

function parity() {
  const inline = compile('examples/prefix-sum.schwa');
  const source = readFileSync('examples/lib/words.schwa', 'utf8');
  const client = readFileSync('examples/prefix-sum.schwa', 'utf8');
  // Change only the implementation choice. Leave the actual example alone.
  writeFileSync(dir + '/words.schwa', source.replace('(examples lib words)',
    name('words')).replace('(func inline', '(func'));
  const main = dir + '/sample.schwa';
  writeFileSync(main, client.replace('(examples prefix-sum)', name('sample'))
                            .replace('(examples lib words)', name('words')));
  const call = compile(main);
  const ref = dir + '/words-call.wasm';
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "schwa-review/words-call.wat" "${ref}")`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(inline, assemble('each'));
  assert.deepEqual(call, readFileSync(ref));
  assert.deepEqual([inline.length, call.length], [111, 137]);
  assert.deepEqual(bodies(inline).map(b => b.length), [49]);
  assert.deepEqual(bodies(call).map(b => b.length), [42, 18]);
  for (const bytes of [inline, call]) exercise(bytes);
  console.log('checked library matches both complete WAT modules, 111/137');
}

const entry = expr => `(func (run) -> i32 ${expr})
(expose "run" run)`;
const words = '(buffer words i32 8)\n';

// A whole import yields to an explicit choice in either order. The
// relay's total must still call the score chosen in its own file, and
// the imported hook must still reach the client's implementation.
function ordinaryImports() {
  const leaf = library('leaf', 'shape score adjust', `
(layout pair [x i32])
(layout shape (sub pair) [y i32])
(func (score) -> i32 2)
(hook (adjust [x i32]) -> i32 x)`, '(layer 0)');
  const relay = library('relay', 'shape score adjust total',
    '(func (total) -> i32 (adjust (score)))', `(layer 1) (import ${leaf})`);
  const other = library('other', 'score', '(func (score) -> i32 10)',
                        '(layer 0)');
  if (!args.includes('--positive')) {
    // A local layout also hides the imported layout's inherited fields.
    const use = `(import ${relay})`;
    build('(layout shape [z i32])\n' + entry('(offset-of shape.x)'),
          /S5001: offset-of needs a layout field/, use);
    build('(func (adjust [x i32]) -> i32 x)\n' + entry('42'),
          /adjust is a hook of/, use);
  }
  if (args.includes('--diagnostics')) return;
  const picked = `(only ${other} score)`;
  const body = `
(layout shape [z i32])
(impl (adjust [x i32]) -> i32 (* 3 x))
(buffer a p:shape 1)
(buffer b shape 1)
` + entry(`
  (set! (p:shape.x a) (total))
  (set! (p:shape.y a) (score))
  (set! (shape.z b) 26)
  (+ (p:shape.x a) (p:shape.y a) (shape.z b))`);
  for (const specs of [`${relay} ${picked}`, `${picked} ${relay}`,
                       `${relay} ${other} ${picked}`,
                       `(except ${relay} score) ${other}`]) {
    const use = `(import ${specs} (prefix (only ${leaf} shape) p:))`;
    const bytes = build(body, undefined, use);
    assert.equal(instantiate(bytes).run(), 42);
  }
}

function identity(mode) {
  // Two libraries and the client have private functions of the same
  // name and ABI. Every call must resolve in its defining library.
  const make = (id, value, bound) => library(id, 'value', `
(func (private) -> i32 ${value})
(func ${mode}(value) -> i32 ${bound} (private))`);
  const a = make('left', 1, '(effects read)');
  const b = make('right', 10, '(effects)');
  const relay = library('relay', 'next', `
(func ${mode}(next) -> i32 (l:value))`,
    `(checked) (layer 1) (import (prefix (only ${a} value) l:))`);
  const use = imports(`(prefix ${a} l:) (prefix ${b} r:) ${relay}`);
  const bytes = build(`
(func (private) -> i32 100)
(signature (step) -> i32 (effects read))
(const f (function step l:value))
(func (pure) -> i32 (effects) (r:value))
` + entry('(+ (private) (pure) (next) (step f))'), undefined, use);
  assert.equal(instantiate(bytes).run(), 112);

  // Empty only imports nothing. Empty except imports every name.
  const empty = imports(`(only ${a}) (except ${b})`);
  assert.equal(instantiate(build(entry('(value)'), undefined, empty)).run(),
               10);

  // The same declaration imported under two aliases has one identity.
  const two = imports(`(prefix ${a} a:) (prefix ${a} b:)`);
  const aliases = build(`
(signature (step) -> i32 (effects read))
(const f (function step a:value))
(const g (function step b:value))
` + entry('(+ (step f) (step g))'), undefined, two);
  assert.equal(instantiate(aliases).run(), 2);
  assert.equal(bodies(aliases).length, 3);
}

function windows(mode) {
  const op = library('operations', 'score inc-first! past', `
(func ${mode}(past [xs (slice i32)]) -> i32 (^ (slice-at xs 8)))
(func ${mode}(score [a i32] [xs (slice i32)] [b i32]) -> i32
  (when (= b 0) (return 7))
  (+ a (* 10 (slice-len xs)) (* 100 b) (* 1000 (^ (slice-at xs 0)))))
(func ${mode}(inc-first! [xs (mut (slice i32))]) (effects read write)
  (let ([p (slice-at xs 0)]) (set! (^ p) (+ (^ p) 1))))`);
  const e = instantiate(build(words + `
(func (end [n i32]) -> i32 (past (slice-prefix words n)))
(expose "end" end)
(func (order) -> i32
  (let ([i 1])
    (score i (slice-sub words (begin (inc! i) i) (begin (inc! i) i))
           (begin (inc! i) i))))
(func (traps [x i32] [n i32] [z i32]) -> i32
  (score (/ 1 x) (slice-prefix words n) (/ 1 z)))
(func (early) -> i32
  (+ 10 (score 0 (slice-prefix words 0) 0)))
(func (edit [i i32]) -> i32
  (let ([xs (mut (slice i32)) (slice-sub words i 1)])
    (inc-first! xs)
    (^ (slice-at xs 0))))
(expose "order" order)
(expose "traps" traps)
(expose "early" early)
(expose "edit" edit)`, undefined, imports(op)));
  const data = new Int32Array(e.memory.buffer, 16, 8);
  data[2] = 6;
  assert.throws(() => e.end(7), /unreachable/);
  assert.equal(e.order(), 6431);
  assert.equal(e.early(), 17);
  assert.throws(() => e.traps(0, 9, 0), /divide by zero/);
  assert.throws(() => e.traps(1, 9, 0), /unreachable/);
  assert.throws(() => e.traps(1, 8, 0), /divide by zero/);
  assert.throws(() => e.edit(8), /unreachable/);
  assert.equal(e.edit(2), 7);
  assert.deepEqual([...data], [0, 0, 7, 0, 0, 0, 0, 0]);
}

function contracts(mode) {
  // A private helper may infer less than it promises. Imported clients
  // see the promise, including through an inferred relay or a callback.
  const policy = library('policy', 'value pure', `
(func (hidden) -> i32 (effects read) 42)
(func ${mode}(value) -> i32 (effects read) (hidden))
(func (pure) -> i32 (effects) (hidden))`);
  const via = library('via', 'relay', `
(func ${mode}(relay) -> i32 (value))`, imports(policy));
  const use = imports(`${via} (prefix ${policy} p:)`);
  const pure = expr => entry(`(effects) ${expr}`);
  assert.equal(instantiate(build(pure('(p:pure)'), undefined, use)).run(), 42);
  for (const target of ['p:value', 'relay']) {
    build(pure(`(${target})`), /S6003/, use);
    build(`(signature (step) -> i32 (effects))
(const bad (function step ${target}))
` + entry('0'), /S6003/, use);
  }
  build(entry('(p:hidden)'), /S4000|not defined/, use);
  const forward = library('forward', 'p:value', '', imports(
    `(prefix (except ${policy} pure) p:)`));
  build(pure('(p:value)'), /S6003/, imports(forward));
  const audio = library('audio', 'sound', `
(func ${mode}(sound) -> i32 (effects alloc) 7)`);
  build(entry('(sound)'), /S6003/, imports(audio) + ' (profile run audio)');

  const aliases = library('mut', 'copy! put!', `
(func ${mode}(copy! [to (mut (slice i32))] [from (slice i32)])
  (set! (^ (slice-at to 0)) (^ (slice-at from 0))))
(func ${mode}(put! [to (mut (slice i32))] [n i32])
  (set! (^ (slice-at to 0)) n))`);
  for (const expr of ['(copy! words words)',
                      '(copy! (slice-sub words 0 2) (slice-sub words 2 2))',
                      '(put! words (slice-len words))',
                      '(let ([xs words]) (put! xs 2))']) {
    build(words + entry(expr + ' 0'), /S6001/, imports(aliases));
  }
  build(words + entry('(put! 16 8 0) 0'), /S4000/, imports(aliases));
}

function boundaries() {
  const bad = /S4000/;
  const main = entry('42');
  const plain = library('plain', 'x', '(func (x) -> i32 0)', '(layer 0)');
  build(main, bad, imports(plain));
  build(main, bad, imports(library('middle', 'y', '(func (y) -> i32 (x))',
                                   imports(plain))));
  // Checked files reject conflicting names even when unused. The
  // first clash by name is reported regardless of declaration order.
  const local = '(func (unit) (nop))';
  const shared = local + '\n(func (extra) (nop))';
  const checked = library('checked', 'unit extra', shared);
  const other = library('other', 'unit extra', shared);
  build(local + '\n' + main, /unit is imported from/, imports(checked));
  build(main, /extra comes from both/, imports(`${checked} ${other}`));
  build(main, /unit comes from both/,
        imports(`${checked} (only ${other} unit)`));
  build(main, /extra comes from both/,
        imports(`${checked} (except ${other})`));
  build(main, bad, `(import ${checked})`);
  build(main, /internals|S4000/, imports(`(internals ${checked})`));
  build('(expose "total" total)', bad, imports('(examples lib words)'));
  for (const [prefix, suffix] of [['slice-', 'len'], ['i32.', 'load']]) {
    const op = library('reserved', suffix, `(func (${suffix}) -> i32 0)`);
    build(main, bad, imports(`(prefix ${op} ${prefix})`));
  }
  const empty = library('empty', 'inner',
    '(func (inner) -> i32 (effects read) 42)');
  build(entry('(effects) (return_call inner)'), /S6003/, imports(empty));

  // Unreachable code is still subject to checking. Cross-library calls
  // cannot manufacture raw addresses, borrow forever or reenter the host.
  for (const form of [
    '(buffer storage i32 4)',
    '(host-func (clock) -> i32 (effects host) "env" "clock")',
    '(func (raw) -> i32 (i32.load 16))',
    '(func inline (raw) -> i32 (i32.load 16))',
    '(func (leak [xs (slice i32)]) -> (slice i32) xs)',
    '(func (leak [xs (slice i32)]) -> i32 xs)',
    '(func (x [p (@ i32)]) -> i32 (^ p))',
  ]) {
    const lib = library('bad', 'unit', '(func (unit) (nop))\n' + form);
    build(main, bad, imports(lib));
  }
  const misuse = library('bad', 'overwrite!', `
(func inline (overwrite! [xs (slice i32)]) (set! (^ (slice-at xs 0)) 4))`);
  build(main, /S6001/, imports(misuse));
  const liar = library('bad', 'get', `
(func (get [xs (slice i32)]) -> i32 (effects) (^ (slice-at xs 0)))`);
  build(main, /S6003/, imports(liar));
}

try {
  ordinaryImports();
  if (!args.includes('--diagnostics')) {
    parity();
    for (const mode of ['', 'inline ']) {
      identity(mode);
      windows(mode);
    }
    console.log('imported identity, loans and evaluation order agree');
  }
  if (!args.includes('--positive')) {
    boundaries();
    for (const mode of ['', 'inline ']) contracts(mode);
    console.log('checked imports enforce public bounds and borrowing rules');
  }
} finally {
  cleanup();
}
