// node tests/loans.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  args, assemble, bodies, build, cleanup, dir, instantiate, run,
} from './checked-build.mjs';

const buffer = '(buffer words i32 8)\n';
const total = `(func (total [xs (slice i32)]) -> i32
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
`;
const clear = `(func (clear! [xs (mut (slice i32))])
  (each (p xs) (set! (^ p) 0)))
`;
const sizes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, 0x40000000, 0x80000000];
const trap = fn => assert.throws(fn, /unreachable/);
const values = [7, -1, 19, 2147483647, 31, 8, -2147483648, 3];
const sum = xs => xs.reduce((a, b) => a + b | 0, 0);

function words(e) {
  const data = new DataView(e.memory.buffer);
  return {
    read: () => values.map((_, i) => data.getInt32(16 + 4 * i, true)),
    reset: () => values.forEach((x, i) => data.setInt32(16 + 4 * i, x, true)),
  };
}

function parity() {
  const bytes = build(buffer + total + `(func (run [start i32] [n i32]) -> i32
  (total (slice-sub words start n)))
(expose "run" run)`);
  const wat = assemble('loans');
  // Both arguments are dynamic. Match types, call operands, locals, guards,
  // loop and all sections. No descriptor allocation or extra helpers.
  assert.deepEqual(bodies(wat).map(b => b.length), [42, 35]);
  assert.deepEqual(bodies(bytes), bodies(wat));
  assert.deepEqual(bytes, wat);
  for (const b of [wat, bytes]) {
    const e = instantiate(b);
    words(e).reset();
    const before = Buffer.from(new Uint8Array(e.memory.buffer));
    for (const a of sizes) for (const n of sizes) {
      // Mathematical interval. Either scaled operand could wrap in Wasm.
      if ((a >>> 0) + (n >>> 0) > 8) trap(() => e.run(a, n));
      else assert.equal(e.run(a, n), sum(values.slice(a, a + n)));
    }
    assert.deepEqual(Buffer.from(e.memory.buffer), before);
  }
  console.log('dynamic base/count call matches WAT, 42/35-byte bodies');
}

function windows() {
  const e = instantiate(build(buffer + total + clear + `
(func (write! [xs (mut (slice i32))] [i i32] [x i32])
  (set! (^ (slice-at xs i)) x))
(func (checked! [xs (mut (slice i32))] [i i32]) -> i32
  (if-some (p (slice-at? xs i))
    (then (set! (^ p) (+ (^ p) 1)) 1)
    (else 0)))
(func (ordered! [xs (mut (slice i32))] [i i32] [z i32])
  (set! (^ (slice-at xs (begin (inc! i) i))) (begin (inc! i) (/ i z))))
(func (offset [i i32] [z i32]) (ordered! words i z))
(func (erase [a i32] [n i32]) -> i32
  (clear! (slice-sub words a n))
  (total words))
(func (store [a i32] [n i32] [i i32])
  (write! (slice-sub words a n) i 55))
(func (change [a i32] [n i32] [i i32]) -> i32
  (checked! (slice-sub words a n) i))
(expose "offset" offset)
(expose "erase" erase)
(expose "store" store)
(expose "change" change)`));
  const { reset, read } = words(e);
  reset();
  const before = Buffer.from(new Uint8Array(e.memory.buffer));
  // Evaluate and check the destination once, before evaluating the value.
  trap(() => e.offset(7, 0));
  assert.throws(() => e.offset(6, 0), /divide by zero/);
  assert.deepEqual(read(), values);
  e.offset(0, 1);
  assert.deepEqual(read(), values.with(1, 2));
  for (const a of sizes) for (const n of sizes) {
    reset();
    if ((a >>> 0) + (n >>> 0) > 8) {
      trap(() => e.erase(a, n));
      trap(() => e.store(a, n, 0));
      trap(() => e.change(a, n, -1));
      assert.deepEqual(read(), values);
      continue;
    }
    const cleared = values.slice().fill(0, a, a + n);
    assert.equal(e.erase(a, n), sum(cleared));
    assert.deepEqual(read(), cleared);
    for (const i of sizes) {
      reset();
      const expected = values.slice();
      const hit = (i >>> 0) < n;
      if (hit) {
        e.store(a, n, i);
        expected[a + i] = 55;
      } else trap(() => e.store(a, n, i));
      assert.deepEqual(read(), expected);

      reset();
      assert.equal(e.change(a, n, i), Number(hit));
      if (hit) expected[a + i] = values[a + i] + 1 | 0;
      assert.deepEqual(read(), expected);
    }
  }
  reset();
  assert.deepEqual(Buffer.from(e.memory.buffer), before);
  console.log('exclusive walks, required stores and optional updates agree');
}

function scopes() {
  const e = instantiate(build(buffer + total + clear + `
(buffer other i32 1)
(macro (store p x) (set! (^ p) x))
(func (pair [a (slice i32)] [b (slice i32)]) -> i32
  (+ (total a) (total b)))
(func (replace! [xs (mut (slice i32))] [flag i32]) -> i32
  (let ([before (let ([read (slice i32) xs] [also read])
                  (pair read also))])
    (if flag
      (then (let ([part (mut (slice i32)) (slice-sub xs 1 1)])
              (clear! part)))
      (else (clear! (slice-prefix xs 1))))
    (let ([x xs] [y x] [xs 42]) (+ before (total y)))))
(func (nested [flag i32]) -> i32
  (let ([v (mut (slice i32)) words] [words 1] [count 2] [index 3])
    (+ (replace! v flag) words count index)))
(func (fill! [xs (mut (slice i32))] [ys (mut (slice i32))])
  (each (p xs)
    (let ([q (slice-at ys 0)])
      (store q (+ (^ q) 1))
      (store p (^ q))))
  (clear! ys))
(func (looped) -> i32
  (fill! words other)
  (+ (total words) (total other)))
(func (guarded! [xs (mut (slice i32))] [i i32])
  (when (<u i (slice-len xs))
    (no-checks (set! (^ (slice-at xs i)) 99))))
(func (guarded [i i32]) (guarded! (slice-sub words 2 3) i))
(expose "nested" nested)
(expose "looped" looped)
(expose "guarded" guarded)`));
  const { reset, read } = words(e);
  for (const flag of [0, 1]) {
    reset();
    const result = values.slice();
    result[flag] = 0;
    assert.equal(e.nested(flag), (2 * sum(values) + sum(result) + 6) | 0);
    assert.deepEqual(read(), result);
  }
  for (let i = 0; i < 2; i++) {
    assert.equal(e.looped(), 36);
    assert.deepEqual(read(), [1, 2, 3, 4, 5, 6, 7, 8]);
  }
  for (const i of sizes) {
    reset();
    e.guarded(i);
    const expected = values.slice();
    if ((i >>> 0) < 3) expected[i + 2] = 99;
    assert.deepEqual(read(), expected);
  }
  console.log('shared aliases, reborrows, branches and loop cleanup agree');
}

// Both transfers release the element and restore exactly the crossed
// frames. Fill the arena on each turn and reuse it after the walk.
function transfers() {
  const e = instantiate(build(buffer + total + `
(func (turns [n i32]) -> i32
  (let ([xs (mut (slice i32)) words] [i 0])
    (each (p (slice-sub xs 1 n))
      (with-frame (a)
        (drop (slice-len (frame-zeroed a i32 8192)))
        (with-frame (b)
          (drop (slice-len (frame-zeroed b i32 8192)))
          (inc! i)
          (set! (^ p) i)
          (when (= i 1) (continue))
          (when (= i 3) (break))
          (set! (^ p) 20))))
    (drop (with-frame (r) (slice-len (frame-zeroed r i32 16384))))
    (total xs)))
(func (nested) -> i32
  (let ([n 0])
    (block break
      (each (p (slice-prefix words 3))
        (let ([i 0])
          (each (q words)
            (inc! i)
            (when (= i 1) (continue))
            (inc! n i)
            (break)))
        (inc! n 10))
      (inc! n 100))
    n))
(expose "turns" turns)
(expose "nested" nested)`));
  assert.equal(e.turns(0), 0);
  assert.equal(e.turns(1), 1);
  assert.equal(e.turns(2), 21);
  assert.equal(e.turns(7), 24);
  assert.equal(e.nested(), 136);
  console.log('walk exits and steps restore frames and release loans');
}

// The target is checked and fixed before the RHS. The exclusive view
// can lend to a non-invalidating helper until the final store.
function reservations() {
  const e = instantiate(build(buffer + clear + `
(tag (stop))
(func (run [i i32] [stop-now i32]) -> i32
  (let ([xs (mut (slice i32)) words] [calls 0])
    (try
      (set! (^ (slice-at xs (begin (inc! calls) i)))
        (begin
          (inc! i)
          (clear! xs)
          (when stop-now (throw stop))
          (+ 7 (^ (slice-at xs 0)))))
      (catch (stop) (inc! calls 10)))
    calls))
(expose "run" run)`));
  const { reset, read } = words(e);
  reset();
  assert.equal(e.run(2, 0), 1);
  assert.deepEqual(read(), [0, 0, 7, 0, 0, 0, 0, 0]);
  assert.equal(e.run(2, 1), 11);
  assert.deepEqual(read(), Array(8).fill(0));
  reset();
  trap(() => e.run(8, 0));
  assert.deepEqual(read(), values);
}

// Checked reservations apply to declarations, never to ordinary
// libraries or local variable names.
function contextual() {
  const e = instantiate(build(`
(func (run [vec-count i32]) -> i32
  (with-frame (r)
    (let ([new (vec-of r i32)])
      (+ vec-count (vec-count new)))))
(expose "run" run)`));
  assert.equal(e.run(17), 17);
  const plain = instantiate(build(`
(func (vec-count [n i32]) -> i32 (+ n 2))
(macro (vec-clear! v) (+ 1 v))
(func (run) -> i32 (vec-clear! (vec-count 3)))
(expose "run" run)`, undefined, ''));
  assert.equal(plain.run(), 6);
}

function order() {
  const e = instantiate(build(buffer + `
(func (score [a i32] [left (slice i32)] [b i32] [right (slice i32)] [c i32])
  -> i32
  (+ a (* 10 (slice-len left)) (* 100 b) (* 1000 (slice-len right))
     (* 10000 c) (* 100000 (^ (slice-at left 0)))
     (* 1000000 (^ (slice-at right 0)))))
(func (digits) -> i32
  (let ([i 1])
    (score i (slice-sub words (begin (inc! i) i) (begin (inc! i) i))
           i (slice-sub words (begin (inc! i) i) (begin (inc! i) (- i 3)))
           i)))
(func (test [a i32] [xs (slice i32)] [b i32]) -> i32
  (+ a (slice-len xs) b))
(func (traps [x i32] [n i32] [z i32]) -> i32
  (test (/ 1 x) (slice-prefix words n) (/ 1 z)))
(expose "digits" digits)
(expose "traps" traps)`));
  words(e).reset();
  // The two snapshots of i precede further writes in the next argument.
  assert.equal(e.digits(), 1 + 30 + 300 + 2000 + 50000 +
                           100000 * values[2] + 1000000 * values[4]);
  assert.equal(e.traps(1, 8, 1), 10);
  assert.throws(() => e.traps(0, 9, 0), /divide by zero/);
  trap(() => e.traps(1, 9, 0));
  assert.throws(() => e.traps(1, 8, 0), /divide by zero/);
  console.log('mixed scalar and slice arguments run once, left to right');
}

function names() {
  const source = dir + '/debug.schwa';
  const output = dir + '/debug.wasm';
  writeFileSync(source, `(module (${dir.replace('/', ' ')} debug) (checked))
(buffer words i32 8)
(func (scaled [xs.count i32] [xs (slice i32)] [xs.count_ i32])
  -> i32 (+ (* xs.count 100) (slice-len xs) (* xs.count_ 10)))
(func (run) -> i32 (scaled 4 words 2))
(expose "run" run)`);
  const compiler = args.find(a => !a.startsWith('--')) ?? 'out/schwac.wasm';
  let first;
  for (const [cmd, ...argv] of [
    [process.execPath, 'tools/run.mjs', compiler, source, output],
    ['scheme', '--script', 'meta/build.ss', source, output.slice(4, -5)],
  ]) {
    const r = run(cmd, [...argv, 'names']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const bytes = readFileSync(output);
    if (first) assert.deepEqual(bytes, first);
    first = bytes;
  }
  assert.equal(instantiate(first).run(), 428);
  const mod = new WebAssembly.Module(first);
  const [section] = WebAssembly.Module.customSections(mod, 'name');
  // The local name map for function 0 has four single-byte indices.
  const names = ['xs.count', 'xs', 'xs.count__', 'xs.count_'];
  const entries = names.flatMap((s, i) => [i, s.length, ...Buffer.from(s)]);
  assert.ok(Buffer.from(section).includes(Buffer.from([0, 4, ...entries])));
  console.log('slice parameter names avoid collisions in both compilers');
}

function diagnostics() {
  const ops = buffer + total + clear + `
(buffer other i32 4)
(func (two [a (mut (slice i32))] [b (mut (slice i32))]) (nop))
(func (copy [a (mut (slice i32))] [b (slice i32)]) (nop))
(func (last [a (slice i32)] [b (mut (slice i32))]) (nop))
(func (post [a (mut (slice i32))] [n i32]) (nop))
(func (ambient) -> i32 (^ (slice-at words 0)))
(signature (cb) -> i32 (effects read))
(macro (clear-words) (clear! words))
`;
  let refused = 0;
  function reject(decl, expr, why) {
    build(ops + decl + `
(func (run [n i32]) -> i32 ${expr})
(expose "run" run)`, why);
    refused++;
  }

  for (const decl of [
    '(macro (vec-clear! v) (nop))', '(func (effects) (nop))',
    '(macro slice-at [(slice-at xs i) i])',
    '(func (vec-count [n i32]) -> i32 n)',
    '(signature (with-view! [x i32]))', '(buffer frame-zeroed i32 3)',
    '(macro (wrap x y) y)', '(func (if-some) -> i32 0)',
  ]) reject(decl, '0', /S4000: reserved checked operation/);

  // Named elements suspend the parent. A temporary store permits
  // word updates but its active view still excludes invalidation.
  reject('', `(let ([xs (mut (slice i32)) words] [p (slice-at xs 0)])
               (set! (^ p) (begin (clear! xs) 7)) 0)`, /S6001/);
  for (const op of ['(vec-clear! a)', '(vec-reserve! v 1)',
                    '(vec-append-one! a n)']) {
    reject('', `(with-frame (r)
                  (let ([v (vec-of r i32)] [a v])
                    (vec-append-one! v 7)
                    (with-view! (xs v)
                      (set! (^ (slice-at xs 0)) (begin ${op} 42)))
                    (vec-pop! v)))`, /S6001/);
  }

  // Whole roots participate, even when sibling windows appear disjoint.
  // A loan acquired by one argument remains live through all later ones.
  for (const expr of [
    '(two words words) 0', '(copy words words) 0', '(last words words) 0',
    '(two (slice-prefix words n) (slice-sub words n 0)) 0',
    '(post words (slice-len words)) 0',
    '(post words (^ (slice-at words n))) 0',
    '(post words (begin (clear! words) 1)) 0',
    '(set! (^ (slice-at words n)) 1) 0',
    '(let ([p (slice-at words n)]) (set! (^ p) 1) 0)',
    '(post words (ambient)) 0',
    '(let ([a words] [b a]) (clear! b) 0)',
    '(let ([a words] [b (slice-sub a 1 2)]) (clear! words) 0)',
    '(let ([p (slice-at words n)]) (clear! words) (^ p))',
    '(let ([p (slice-at? words n)]) (clear! words) 0)',
    '(each (p words) (clear! words)) 0',
    '(if-some (p (slice-at? words n)) (then (clear! words) 0) (else 0))',
    '(let ([r (slice i32) words]) (clear! r) 0)',
    '(let ([r (slice i32) words]) (clear-words) 0)',
    '(let ([r words] [q r] [r 3]) (clear-words) 0)',
    '(let ([r (slice i32) words] [w (mut (slice i32)) r]) 0)',
    '(let ([w (mut (slice i32)) words]) (slice-len words))',
    '(let ([w (mut (slice i32)) words]) (total words))',
    '(let ([w (mut (slice i32)) words]) (clear-words) 0)',
    '(let ([w (mut (slice i32)) words]) (ambient))',
    '(let ([w (mut (slice i32)) words]) (cb (function cb ambient)))',
  ]) reject('', expr, /S6001/);

  for (const expr of [
    '(clear! xs)', '(clear! (slice-prefix xs n))',
    '(each (p xs) (set! (^ p) 1))',
    '(set! (^ (slice-at xs n)) 1)',
    '(let ([q (slice-at xs n)]) (set! (^ q) 1))',
    '(if-some (p (slice-at? xs n)) (then (set! (^ p) 1)))',
  ]) reject(`(func (bad [xs (slice i32)] [n i32]) ${expr})`,
            '(bad words n) 0', /S6001/);

  for (const expr of [
    '(drop (^ (slice-at words 0)))', '(drop (ambient))',
    '(drop (cb (function cb ambient)))',
    '(two xs xs)', '(copy xs xs)',
    '(let ([r (slice i32) xs]) (clear! xs))',
    '(let ([r (slice i32) xs]) (drop (slice-len xs)))',
    '(let ([r (mut (slice i32)) xs]) (drop (total xs)))',
    '(let ([r xs]) (drop (slice-len xs)))',
    '(let ([r xs] [s r]) (clear! r))',
    '(let ([r xs] [r 3]) (clear! xs))',
    '(let ([r xs]) (if 0 (then (clear! xs))))',
    '(let ([p (slice-at xs 0)] [q p]) (set! (^ p) 1))',
    '(let ([p (slice-at xs 0)]) (clear! xs))',
    '(each (p xs) (drop (slice-len xs)))',
    '(each (p xs) (if 0 (then (clear! xs))))',
    '(if-some (p (slice-at? xs 0)) (then (clear! xs)))',
  ]) reject(`(func (bad [xs (mut (slice i32))]) ${expr})`,
            '(bad words) 0', /S6001/);

  for (const decl of [
    '(expose "read" total)', '(expose "write" clear!)',
    '(func (bad) -> (slice i32) words)',
    '(func (bad) -> (mut (slice i32)) words)',
    '(func (bad) -> (@ i32) (slice-at words 0))',
    '(func (bad [xs (slice i64)]))', '(func (bad [xs (slice)]))',
    '(func (bad [xs (mut i32)]))', '(func (bad [xs (slice i32 i32)]))',
    '(signature (bad [xs (slice i32)]))',
    '(layout slot [xs (slice i32)])', '(alias list (slice i32))',
  ]) reject(decl, '0', /S4000/);

  for (const expr of [
    '(total)', '(total 16 8)', '(total words n)', '(total n)',
    '(total (slice-at words n))', '(total (if n words other))',
    '(let ([xs (slice i32) n]) (total xs))',
    '(let ([xs (mut (slice i32)) words]) xs)',
    '(each (p words) (return p)) 0',
    '(if-some (p (slice-at? words n)) (then p) (else 0))',
  ]) reject('', expr, /S4000/);
  // Equal Wasm types cannot make a view function a callback.
  // Report the one source operand even in a signature error.
  reject(`(signature (raw [base i32] [n i32]) (effects))
          (const f (function raw clear!))`,
         '0', /takes \(\(mut \(slice i32\)\)\) and returns nothing/);
  // Cost contracts apply in unused definitions as well.
  reject(`(func (unused [xs (mut (slice i32))] [i i32])
    (when (<u i (slice-len xs))
      (inc! i)
      (no-checks (set! (^ (slice-at xs i)) 1))))`, '0', /S4002/);
  reject('', '(no-checks (total words))', /S4002/);
  console.log(refused, 'invalid loans, forged views and escapes refused');
}

try {
  assert.ok(!args.includes('--positive') || !args.includes('--diagnostics'));
  if (!args.includes('--diagnostics')) {
    parity();
    windows();
    scopes();
    transfers();
    reservations();
    contextual();
    order();
    names();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
