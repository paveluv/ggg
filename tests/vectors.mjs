// node tests/vectors.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { args, assemble, bodies, build, cleanup, instantiate }
  from './checked-build.mjs';

const helpers = `
(func (total [xs (slice i32)]) -> i32
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
(func (clear! [xs (mut (slice i32))])
  (each (p xs) (set! (^ p) 0)))
`;

function cost() {
  const bytes = build(`
(func (run [n i32] [i i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [j 0])
      (while (<u j n)
        (vec-append-one! v j)
        (inc! j))
      (let ([first (with-view (xs v) (^ (slice-at xs i)))])
        (vec-append-one! v 7)
        first))))
(expose "run" run)`);
  const ref = assemble('vectors');
  const run = bodies(bytes).at(-1);
  assert.deepEqual(run, bodies(ref).at(-1));
  for (const code of [ref, bytes]) {
    const e = instantiate(code);
    for (const n of [1, 8, 9, 32, 4096, 8191]) {
      for (const i of [0, n >> 1, n - 1]) assert.equal(e.run(n, i), i);
    }
    for (const [n, i] of [[0, 0], [3, 3], [5, -1], [8192, 0]]) {
      assert.throws(() => instantiate(code).run(n, i), /unreachable/);
    }
  }
  console.log('checked read and append match WAT,', run.length, 'bytes');
}

// The lexical loan survives even if the generated body uses neither
// component. Check the complete bytes against direct alternatives.
function snapshots() {
  const simple = expr => build(`
(func (run) -> i32
  (with-frame (r) (let ([v (vec-of r i32)]) ${expr})))
(expose "run" run)`);
  const direct = simple('(vec-count v)');
  assert.deepEqual(simple('(with-view! (xs v) (slice-len xs))'), direct);
  assert.deepEqual(simple('(with-view (xs v) 44)'), simple('44'));

  const guarded = count => build(`
(func (run [i i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v])
      (vec-append-one! a 7)
      (with-view (xs v)
        (let ([ys xs] [b a])
          (if (<u i ${count}) (no-checks (^ (slice-at ys i))) -1))))))
(expose "run" run)`);
  const bytes = guarded('(vec-count b)');
  assert.deepEqual(bytes, guarded('(slice-len xs)'));
  const e = instantiate(bytes);
  for (const i of [-1, 0, 1]) assert.equal(e.run(i), i === 0 ? 7 : -1);

  // No base read is needed. A subview must still evaluate its operands
  // and trap before any later operation, even if nobody uses the result.
  const check = build(`
(func (run [i i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [n 0])
      (with-view (xs v)
        (let ([ys (slice-prefix xs (begin (inc! n) i))]) n)))))
(expose "run" run)`);
  assert.equal(instantiate(check).run(0), 1);
  assert.throws(() => instantiate(check).run(1), /unreachable/);
  console.log('unused captures erased and whole-vector count proofs reused');
}

// The dependency is implicit even when a macro manufactures the
// keyword. User names cannot shadow the private runtime operations.
function generated() {
  const bytes = build(`
(func (vector-length [a i32]) -> i32 -1)
(func (vector-make) -> i32 0)
(macro (sample kind)
  (with-<kind> (r)
    (let ([v (vec-of r i32)])
      (vec-append-one! v 13)
      (vec-count v))))
(func (nullary) -> i32 0)
(func (run) -> i32
  (let ([n (sample frame)])
    (if (<u n (nullary)) -1 n)))
(expose "run" run)`);
  assert.equal(instantiate(bytes).run(), 1);
}

function growth() {
  const bytes = build(helpers + `
(func (run [n i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v] [i 0] [h 0])
      (while (<u i n)
        (vec-append-one! a (+ (* 31 i) 3))
        (inc! i))
      (with-view (xs v)
        (each (p xs) (set! h (+ (* 17 h) (^ p))))
        (if-some (p (slice-at? xs n)) (then (unreachable)))
        (+ h (slice-len xs) (vec-count a))))))
(func (loans) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v] [other (vec-of r i32)])
      (vec-append-one! a 10)
      (vec-append-one! v 20)
      (let ([first (with-view (xs v)
                     (vec-append-one! other 4)
                     (with-view (ys a)
                       (+ (^ (slice-at xs 0)) (total ys))))])
        (vec-reserve! v 15)
        (vec-append-one! a first)
        (with-view! (xs v)
          (clear! (slice-sub xs 1 1))
          (let ([ys (slice i32) xs]) (drop (total ys)))
          (set! (^ (slice-at xs 0)) 7))
        (with-view (xs a)
          (with-view! (ys other)
            (set! (^ (slice-at ys 0)) (total xs))))
        (with-view (xs other) (^ (slice-at xs 0)))))))
(func (order) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v] [calls 0])
      (while (< (vec-count a) 7) (vec-append-one! v 0))
      (vec-append-one! v
        (begin
          (inc! calls)
          (vec-append-one! a 41)
          (with-view (xs a) (+ 1 (^ (slice-at xs 7))))))
      (let ([x (vec-pop! v)] [y (vec-pop! a)])
        (+ (* 1000000 calls) (* 10000 (vec-count a)) (* 100 x) y)))))
(func (nested) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)])
      (vec-append-one! v 5)
      (with-frame (r)
        (let ([a v] [v (vec-of r i32)])
          (with-view (xs a) (vec-append-one! v (total xs)))
          (drop (vec-pop! a))
          (with-view (ys v) (return (+ (vec-count a) (total ys)))))))))
(expose "run" run)
(expose "loans" loans)
(expose "order" order)
(expose "nested" nested)`);
  const e = instantiate(bytes);
  // Doubling from eight slots through 8192 fits in one frame.
  // Use an order-sensitive oracle across every relocation.
  for (const n of [0, 1, 7, 8, 9, 15, 16, 17, 33, 257, 4097, 8192, 0]) {
    let h = 0;
    for (let i = 0; i < n; i++) h = (17 * h + 31 * i + 3) | 0;
    assert.equal(e.run(n), (h + 2 * n) | 0);
  }
  assert.equal(e.loans(), 47);
  // The inner append fills slot eight. Only the outer one grows.
  assert.equal(e.order(), 1074241);
  assert.equal(e.nested(), 5);
  assert.throws(() => instantiate(bytes).run(8193), /unreachable/);
  console.log('growth, ordered append, views, aliases and nested frames agree');
}

function failure() {
  const bytes = build(helpers + `
(tag (lost))
(func (fail) -> i32 (throw lost))
(func (reserve [n i32] [strict i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v] [ok 1])
      (vec-append-one! v 13)
      (if strict (then (vec-reserve! a n))
                 (else (set! ok (vec-try-reserve! a n))))
      (vec-append-one! v 29)
      (with-view (xs a) (+ (* 1000 ok) (* 100 (slice-len xs)) (total xs))))))
(func (full) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v])
      (while (< (vec-count v) 8)
        (vec-append-one! a (+ 1 (vec-count v))))
      (drop (slice-len (frame-zeroed r i32 16372)))
      (try
        (vec-append-one! v (fail))
        -1
        (catch (lost)
          (when (vec-try-reserve! a 1) (return -2))
          (let ([before (with-view (xs a) (total xs))]
                [count (vec-count v)])
            (no-checks (vec-clear! a))
            (vec-append-one! v 7)
            (+ (* 1000 count) (* 10 before)
               (no-checks (with-view (xs v) (+ (vec-count a)
                                               (slice-len xs)))))))))))
(func (empty [mode i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)])
      (vec-append-one! v 9)
      (vec-clear! v)
      (when (= mode 1) (return (vec-pop! v)))
      (with-view (xs v)
        (when (= mode 2) (return (^ (slice-at xs 0))))
        (if-some (p (slice-at? xs 0)) (then (^ p)) (else -1))))))
(expose "reserve" reserve)
(expose "full" full)
(expose "empty" empty)`);
  const e = instantiate(bytes);
  // Additional elements, before rounding and byte scaling. Include
  // counts that would wrap at each stage in unchecked Wasm32 arithmetic.
  for (const n of [0, 7, 8, 8191, 8192, 16384, 0x20000000, 0x40000000,
                   0x7fffffff, 0x80000000, -1]) {
    const ok = (n >>> 0) + 1 <= 8192;
    assert.equal(e.reserve(n, 0), ok ? 1242 : 242);
    if (ok) assert.equal(e.reserve(n, 1), 1242);
    else assert.throws(() => instantiate(bytes).reserve(n, 1), /unreachable/);
  }
  // The header and eight entries leave 16372 words. No room to grow
  // before the throwing initializer. Clearing must reuse existing space.
  assert.equal(e.full(), 8362);
  assert.equal(e.empty(0), -1);
  for (const mode of [1, 2]) {
    assert.throws(() => instantiate(bytes).empty(mode), /unreachable/);
  }
  console.log('failed initialization, overflow and empty access agree');
}

function diagnostics() {
  const defs = helpers + `
(macro (add! x) (vec-append-one! x 7))
(func (helper) -> i32
  (with-frame (s)
    (let ([v (vec-of s i32)]) (vec-append-one! v 1) (vec-count v))))
`;
  let rejected = 0;
  function reject(expr, why) {
    build(defs + `
(func (bad [i i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v] [b a])
      ${expr})))
(expose "bad" bad)`, why);
    rejected++;
  }
  const mutations = [
    '(vec-reserve! b 1)', '(drop (vec-try-reserve! b i))',
    '(vec-append-one! b i)', '(drop (vec-pop! b))', '(vec-clear! b)',
  ];
  for (const view of ['with-view', 'with-view!']) {
    for (const op of mutations) {
      reject(`(${view} (xs v) ${op} 0)`, /S6001/);
    }
  }
  for (const expr of [
    '(with-view (xs v) (let ([p (slice-at xs 0)]) (add! a) (^ p)))',
    '(with-view (xs a) (let ([xs 0] [v 1]) (add! b) xs))',
    '(with-view (xs a) (if 0 (then (vec-clear! v))) 0)',
    '(with-view (xs v) (helper))',
    '(with-view (xs v) (clear! xs) 0)',
    '(with-view (xs a) (with-view! (ys b) 0))',
    '(with-view! (xs a) (with-view (ys v) 0))',
    '(with-view! (xs a) (vec-count b))',
    '(with-view! (xs v) (let ([r (slice i32) xs]) (total xs)))',
  ]) reject(expr, /S6001/);
  for (const expr of [
    'b', '(total a)', '(vec-append-one! v a) 0',
    '(with-frame (r) (let ([copy v]) (vec-append-one! copy i) 0))',
    '(with-frame (s) (vec-reserve! a 1) 0)',
    '(with-frame (s) (vec-try-reserve! a 1))',
  ]) reject(expr, /S6002/);
  for (const expr of [
    '(with-view (xs v) (return xs))',
    '(with-view (xs v) (return (slice-at xs i)))',
    '(with-view (xs v) (vec-free! a) 0)',
    '(with-view (xs v) (vec-push! a) 0)',
    '(vec.data a)', '(vector-base a)',
  ]) reject(expr, /S4000/);
  for (const op of mutations.slice(0, 4)) {
    reject(`(no-checks ${op} 0)`, /S4002/);
  }
  reject('(no-checks (let ([c (vec-of r i32)]) (vec-count c)))', /S4002/);
  // The same owner and spelling can have a different count on reacquisition.
  reject(`(with-view (xs v) (when (>=u i (slice-len xs)) (return 0)))
          (vec-clear! a)
          (with-view (xs v) (no-checks (^ (slice-at xs i))))`, /S4002/);
  reject(`(with-view (xs v) (when (>=u i (vec-count a)) (return 0)))
          (vec-clear! a)
          (with-view (xs v) (no-checks (^ (slice-at xs i))))`, /S4002/);
  reject(`(with-view (xs v)
            (let ([ys (slice-prefix xs 1)])
              (if (<u i (vec-count b))
                  (no-checks (^ (slice-at ys i))) 0)))`, /S4002/);
  reject(`(let ([other (vec-of r i32)])
            (with-view (xs v)
              (with-view (ys other)
                (if (<u i (vec-count b))
                    (no-checks (^ (slice-at ys i))) 0))))`, /S4002/);
  reject(`(with-view! (xs v)
            (let ([ys (slice i32) xs]) (vec-count b)))`, /S6001/);
  console.log(rejected, 'invalid vector operations and escapes refused');
}

try {
  if (!args.includes('--diagnostics')) {
    cost();
    snapshots();
    generated();
    growth();
    failure();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
