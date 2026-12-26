// node tests/checked-slices.mjs [core.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, assemble, bodies, build, cleanup, compile, instantiate,
} from './checked-build.mjs';

const miss = -999;
const trap = fn => assert.throws(fn, /unreachable/);

function parity() {
  const wat = assemble('slices');
  const schwa = compile('examples/slices.schwa');
  const expected = bodies(wat), actual = bodies(schwa);
  assert.equal(actual.length, 3);
  for (const i of [0, 1]) assert.deepEqual(actual[i], expected[i]);
  // Permit a private index in place of WAT's reused start parameter.
  assert.ok(actual[2].length <= expected[2].length + 2);
  const sizes = bs => bs.map(b => b.length).join('/');
  console.log('get, get-or, window bytes', sizes(actual), 'WAT',
              sizes(expected));
  for (const bytes of [wat, schwa]) example(instantiate(bytes));
  console.log('4096 required and optional reads, empty suffix and range traps');
}

function example(e) {
  const getOr = e['get-or'], sum = e['sum-window'];
  const data = new DataView(e.memory.buffer);
  let total = 0;
  for (let i = 0; i < 4096; i++) {
    const x = Math.imul(i + 1, 0x74210d);
    data.setInt32(16 + i * 4, x, true);
    total = (total + x) | 0;
    assert.equal(e.get(i), x);
    assert.equal(getOr(i, miss), x);
    assert.equal(sum(i, 1), x);
  }
  assert.equal(sum(0, 4096), total);
  assert.equal(sum(4096, 0), 0);
  trap(() => sum(4096, 1));
  trap(() => sum(4095, 2));
  for (const n of [-1, 4096, 4097, 0x40000000, 0x80000000, 0x7fffffff]) {
    trap(() => e.get(n));
    assert.equal(getOr(n, miss), miss);
    trap(() => sum(n, 1));
    trap(() => sum(1, n));
  }
}

// A view begins and ends at mathematical byte offsets. Restrict each
// child to its immediate parent, even where a second buffer starts.
function chains() {
  const e = instantiate(build(`(buffer words i32 4)
(buffer next i32 2)
(func (chain [a i32] [n i32] [b i32] [m i32] [i i32]) -> i32
  (let ([parent (slice-sub words a n)]
        [v (slice-sub parent b m)]
        [xs (slice-prefix v (slice-len v))])
    (if-some (p (slice-at? xs i)) (then (^ p)) (else -999))))
(func (read [a i32] [n i32] [i i32]) -> i32
  (^ (slice-at (slice-sub words a n) i)))
(func (tail) -> i32
  (if-some (p (slice-at? (slice-sub words 4 0) 0))
    (then (^ p)) (else (+ 1 (^ (slice-at next 0))))))
(func (walk [a i32] [n i32] [b i32] [m i32]) -> i32
  (let ([s 0] [v (slice-sub (slice-sub words a n) b m)])
    (each (p v) (inc! s (^ p)))
    (+ s (slice-len v))))
(expose "chain" chain)
(expose "read" read)
(expose "tail" tail)
(expose "walk" walk)`));
  const data = new DataView(e.memory.buffer);
  [7, -3, 31, 112, 401, 433].forEach((x, i) => {
    data.setInt32(16 + 4 * i, x, true);
  });
  const initial = Buffer.from(new Uint8Array(e.memory.buffer));
  const word = byte => initial.readInt32LE(Number(byte));
  const bytes = n => 4n * BigInt.asUintN(32, BigInt(n));
  const sub = ([start, end], a, n) => {
    const lo = start + bytes(a), hi = lo + bytes(n);
    return hi <= end ? [lo, hi] : null;
  };
  assert.equal(e.tail(), 402);
  let pairs = 0, valid = 0;
  const ns = [0, 1, 2, 3, 4, 5, -1, 0x40000000, 0x80000000];
  for (const a of ns) for (const n of ns) {
    const outer = sub([16n, 32n], a, n);
    for (const i of ns) {
      const place = outer && sub(outer, i, 1);
      if (place) assert.equal(e.read(a, n, i), word(place[0]));
      else trap(() => e.read(a, n, i));
    }
    for (const b of ns) for (const m of ns) {
      pairs++;
      const inner = outer && sub(outer, b, m);
      if (!inner) {
        // An invalid view always traps, even on a known optional miss.
        trap(() => e.chain(a, n, b, m, -1));
        trap(() => e.walk(a, n, b, m));
        continue;
      }
      valid++;
      let expected = m;
      for (let p = inner[0]; p < inner[1]; p += 4n) expected += word(p);
      assert.equal(e.walk(a, n, b, m), expected);
      for (const i of ns) {
        const place = sub(inner, i, 1);
        assert.equal(e.chain(a, n, b, m, i), place ? word(place[0]) : miss);
      }
    }
  }
  assert.deepEqual(Buffer.from(e.memory.buffer), initial);
  console.log(pairs, 'subview pairs agree with BigInt intervals,', valid,
              'valid');
}

function sequencing() {
  const e = instantiate(build(`(buffer words i32 4)
(buffer empty i32 0)
(macro (read-copy p) (^ p))
(func (snapshot [a i32] [n i32] [i i32] [j i32]) -> i32
  (let ([v (slice-sub words a n)] [xs v]
        [p (@ i32) (slice-at xs i)] [q p]
        [opt (slice-at? xs j)] [copy (@? i32) opt]
        [words 50] [index 51] [p 52])
    (set! a 4) (set! n 0) (set! i 4) (set! j 0)
    (+ (read-copy q) (slice-len xs)
       (if-some (x copy)
         (then (let ([y x]) (^ y)))
         (else -999)))))
(func (order) -> i32
  (let ([x 0]
        [v (slice-sub (slice-prefix words (begin (inc! x) 4))
                      (begin (inc! x) x) (begin (inc! x) (- x 1)))]
        [p (slice-at v (begin (inc! x) (- x 3)))]
        [q (slice-at? v (begin (inc! x) (- x 5)))])
    (+ x (^ p) (^ p) (if-some (r q) (then (^ r)) (else -999)))))
(func (capture [i i32]) -> i32
  (^ (slice-at (slice-sub words i (begin (inc! i) 1)) 0)))
(func (stale [i i32]) -> i32
  (if (<u i (slice-len words))
      (then (inc! i) (^ (slice-at words i))) (else -1)))
(func (other [i i32]) -> i32
  (let ([xs (slice-sub words 0 3)] [ys (slice-sub words 1 2)])
    (if (<u i (slice-len xs)) (^ (slice-at ys i)) -1)))
(func (unused [i i32]) -> i32 (let ([p (slice-at words i)]) 9))
(func (known) -> i32
  (let ([v (slice-sub words (- 3 2) (+ 1 1))])
    (if-some (p (slice-at? v (slice-len v)))
      (then (^ p))
      (else (^ (slice-at v (- (slice-len v) 1)))))))
(func (absent) -> i32
  (if-some (p (slice-at? empty 0)) (then (^ p)) (else 17)))
(func (twice [i i32]) -> i32
  (let ([q (slice-at? words i)] [s 0])
    (when-some (p q) (set! i 100) (inc! s (^ p)))
    (if-some (p q) (+ s (^ p)) -1)))
(func (miss [a i32]) -> i32
  (let ([i 0] [v (slice-sub words (begin (inc! i) a) 0)])
    (if-some (p (slice-at? v 4)) (then (^ p))
      (else (if-some (p (slice-at? empty (begin (inc! i) i)))
              (then (^ p)) (else i))))))
(func (count-first [a i32] [z i32]) -> i32
  (slice-len (slice-sub words a (/ 1 z))))
(func (view-first [a i32] [z i32]) -> i32
  (^ (slice-at (slice-sub words a 1) (/ 1 z))))
(expose "snapshot" snapshot)
(expose "order" order)
(expose "capture" capture)
(expose "stale" stale)
(expose "other" other)
(expose "unused" unused)
(expose "known" known)
(expose "absent" absent)
(expose "twice" twice)
(expose "miss" miss)
(expose "count-first" count-first)
(expose "view-first" view-first)`));
  const data = new DataView(e.memory.buffer);
  [7, 19, -5, 13].forEach((x, i) => data.setInt32(16 + 4 * i, x, true));
  assert.equal(e.snapshot(1, 2, 0, 1), 19 + 2 - 5);
  assert.equal(e.snapshot(1, 2, 0, 2), 19 + 2 + miss);
  assert.equal(e.order(), 5 + 13 + 13 - 5);
  assert.equal(e.capture(3), 13);
  assert.equal(e.stale(2), 13);
  trap(() => e.stale(3));
  trap(() => e.other(2));
  trap(() => e.unused(-1));
  assert.equal(e.known(), -5);
  assert.equal(e.absent(), 17);
  assert.equal(e.twice(3), 26);
  assert.equal(e.twice(-1), -1);
  assert.equal(e.miss(4), 2);
  trap(() => e.miss(5));
  assert.throws(() => e['count-first'](-1, 0), /divide by zero/);
  trap(() => e['view-first'](-1, 0));
  console.log('captures, stale indices, checked aliases and trap order agree');
}

function diagnostics() {
  let refused = 0;
  function reject(expr, why) {
    build(`(buffer words i32 4)
(macro (forge x) (^ (+ x 1)))
(func (f [i i32]) -> i32 ` + expr + `)
(expose "f" f)`, why);
    refused++;
  }
  for (const expr of [
    '(slice-len (slice-sub words -1 0))',
    '(slice-len (slice-sub words 0 -1))',
    '(slice-len (slice-sub words 5 0))',
    '(slice-len (slice-sub words 3 2))',
    '(slice-len (slice-sub (slice-sub words 1 2) 2 1))',
    '(^ (slice-at words -1))',
    '(^ (slice-at words (+ 2 2)))',
    '(^ (slice-at words (slice-len words)))',
    '(slice-len (slice-sub words 1 (* 2 2)))',
    '(slice-len (slice-prefix words (+ 4 1)))',
    '(^ (slice-at (slice-sub words 4 0) i))',
    '(^ (slice-at words 4))',
    '(^ (slice-at (slice-sub words 2 2) 2))',
    '(^ (slice-at (slice-sub words 4 0) 0))',
  ]) reject(expr, /S4001/);
  for (const expr of [
    '(^ (slice-at? words i))',
    '(let ([p (slice-at? words i)]) (^ p))',
    '(let ([p (@ i32) (slice-at? words i)]) (^ p))',
    '(let ([p (@ i32) 16]) (^ p))',
    '(let ([p (@ f64) (slice-at words i)]) (^ p))',
    '(if-some (p (slice-at? words -1)) (then (i32.load 0)) (else 4))',
    '(if-some (p (slice-at? words i)) (then 0) (else (^ p)))',
    '(if-some (p i) (then (^ p)) (else 0))',
    '(let ([p (slice-at words i)]) (set! p p) (^ p))',
    '(let ([p (slice-at? words i)]) (set! p p) 0)',
    '(slice-at words i)', '(slice-at? words i)',
    '(slice-len (slice-at words i))',
    '(forge (slice-at words i))',
    '(i32.load offset=4 (slice-at words i))',
    '(slice-len (slice-sub i 0 1))',
  ]) reject(expr, /S4000/);
  console.log(refused, 'invalid ranges and unproved reads refused by both');
}

try {
  assert.ok(!args.includes('--diagnostics') || !args.includes('--positive'));
  if (!args.includes('--diagnostics')) {
    parity();
    chains();
    sequencing();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
