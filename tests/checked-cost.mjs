// node tests/checked-cost.mjs [core.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, assemble, bodies, build, cleanup, instantiate,
} from './checked-build.mjs';

const words = '(buffer words i32 4)\n';
const within = '(<u i (slice-len words))';
const outside = '(>=u i (slice-len words))';
const guard = `(unless ${within} (return -1))`;
const read = '(^ (slice-at words i))';
const fast = `(no-checks ${read})`;
const trap = fn => assert.throws(fn, /unreachable/);

function parity() {
  function single(expr, checked) {
    return build(words + `(func (get [i i32]) -> i32 ${expr})
(expose "get" get)`, undefined, checked ? '(checked)' : '');
  }
  const asserted = single(`(if ${within} ${fast} -1)`, true);
  const inferred = single(`(if ${within} ${read} -1)`, true);
  const hand = single('(if (<u i 4) (^ (+ words i)) -1)', false);
  // The assertion neither creates the proof nor hides a runtime test.
  assert.deepEqual(asserted, inferred);
  assert.deepEqual(bodies(inferred), bodies(hand));
  const walk = build(`(buffer words i32 4096)
(func (sum [n i32]) -> i32
  (let ([xs (slice-prefix words n)] [s 0])
    (no-checks (each (p xs) (inc! s (^ p))))
    s))
(expose "sum" sum)`);
  assert.deepEqual(bodies(walk), bodies(assemble('each')));
  const e = instantiate(walk);
  assert.equal(e.sum(0), 0);
  trap(() => e.sum(4097));
  console.log('proved index matches a direct read, asserted walk matches WAT');
}

const definitions = words + `(macro (forget x) (set! x 4))
(macro (fetch v x) (^ (slice-at v x)))
(func (other [i i32]) -> i32 i)
`;
function entry(name, expr) {
  return `(func (f-${name} [i i32] [k i32]) -> i32
  ${expr})
(expose "${name}" f-${name})`;
}

function paths() {
  const cases = {
    // Both signed negatives and large positive inputs must skip the read.
    yes: `(if ${within} ${fast} -1)`,
    reverse: `(if (>u (slice-len words) i) ${fast} -1)`,
    flip: `(if (<=u (slice-len words) i) -1 ${fast})`,
    saved: `${guard}
      (let ([q (slice-at? words i)] [copy q])
        (forget i)
        (no-checks (if-some (p copy) (^ p) -2)))`,
    retest: `(let ([q (slice-at? words i)])
       (if-some (p q) (then (forget i)
         (no-checks (if-some (r q) (^ r) -2))) (else -1)))`,
    nested: `${guard}
      (each (p words)
        (let ([i k]) (each (q words) (forget i))))
      ${fast}`,
    dead: '(no-checks (if 1 17 (other i)))',
    no: `(if ${outside} -1 ${fast})`,
    not: `(if (not ${within}) -1 ${fast})`,
    right: `(and ${within} (> ${fast} 0))`,
    left: `(or ${outside} (> ${fast} 0))`,
    exit: `(when ${outside} (return -1)) ${fast}`,
    join: `(if k (then ${guard}) (else ${guard})) ${fast}`,
    shadow: `${guard} (let ([i k]) (forget i)) ${fast}`,
    again: `${guard} (set! i k) ${guard} ${fast}`,
    hit: `(if-some (p (slice-at? words i)) (then ${fast}) (else -1))`,
    known: `${guard}
     (no-checks (if-some (p (slice-at? words i)) (then (^ p)) (else -2)))`,
    stable: `${guard}
     (let ([s 0])
       (each (p words) (inc! s ${fast}))
       s)`,
    pair: `(let ([xs (slice-prefix words 3)] [ys (slice-prefix words k)]
                 [copy ys] [s 0])
      (when (and (<u i (slice-len xs)) (<u i (slice-len ys)))
        (no-checks (inc! s (+ (fetch xs i) (fetch copy i)))))
      s)`,
    prior: `(let ([p (slice-at words i)]) (no-checks (+ (^ p) ${read})))`,
    check: `(no-checks (when ${outside} (unreachable)) ${read})`,
    erased: `(no-checks (if 0 ${read} 17))`,
    miss: '(no-checks (if-some (p (slice-at? words 4)) (^ p) 18))',
    // The first turn is safe. The back edge must kill the entry fact.
    stale: `${guard}
      (each (p words) (drop ${read}) (forget i)) 0`,
    // The latest spelling of the source index need not equal its snapshot.
    snapshot: `(let ([q (slice-at? words i)])
      (set! i 4) (if-some (p q) (then ${read}) (else -1)))`,
    changed: `${guard} (when k (forget i)) ${read}`,
    // The comparison sees the old i. Evaluating the length changes it.
    operand: `(if (<u i (slice-len (slice-prefix words (begin (forget i) 4))))
                 ${read} -1)`,
  };
  const source = Object.entries(cases).map(([n, body]) => entry(n, body));
  const e = instantiate(build(definitions + source.join('\n')));
  const data = [9, -12, 17, 6];
  const mem = new DataView(e.memory.buffer);
  data.forEach((x, i) => mem.setInt32(16 + 4 * i, x, true));
  for (const i of [-1, 0, 1, 2, 3, 4, 0x40000000, 0x80000000]) {
    const ok = (i >>> 0) < data.length;
    const x = ok ? data[i] : -1;
    for (let k = 0; k <= 4; k++) {
      for (const f of ['yes', 'no', 'not', 'exit', 'join', 'shadow',
                       'hit', 'known', 'reverse', 'flip', 'saved',
                       'retest', 'nested']) {
        assert.equal(e[f](i, k), x, f);
      }
      assert.equal(e.right(i, k), Number(ok && x > 0));
      assert.equal(e.left(i, k), Number(!ok || x > 0));
      assert.equal(e.again(i, k), ok && k < data.length ? data[k] : -1);
      assert.equal(e.stable(i, k), ok ? x * 4 : -1);
      assert.equal(e.pair(i, k), ok && i < 3 && i < k ? 2 * x : 0);
      if (ok && k) trap(() => e.changed(i, k));
      else assert.equal(e.changed(i, k), x);
    }
    if (ok) {
      assert.equal(e.prior(i), x * 2);
      assert.equal(e.check(i), x);
      trap(() => e.stale(i));
      trap(() => e.snapshot(i));
      trap(() => e.operand(i));
    } else {
      trap(() => e.prior(i));
      trap(() => e.check(i));
      assert.equal(e.stale(i), -1);
      assert.equal(e.snapshot(i), -1);
      assert.equal(e.operand(i), -1);
    }
    assert.equal(e.dead(i), 17);
    assert.equal(e.erased(i), 17);
    assert.equal(e.miss(i), 18);
  }
  console.log(Object.keys(cases).length, 'checked index paths agree');
}

function diagnostics() {
  const invalid = [
    fast, '(no-checks (fetch words i))', '(no-checks (other i))',
    `(no-checks ${fast})`,
    '(no-checks (slice-len (slice-prefix words k)))',
    '(no-checks (slice-len (slice-sub words i 0)))',
    '(no-checks (slice-len (slice-sub words 1 k)))',
    '(no-checks (if-some (p (slice-at? words i)) (^ p) 0))',
    `(let ([q (slice-at? words i)]) (no-checks (if-some (p q) (^ p) 0)))`,
    '(no-checks (let ([p (slice-at words i)]) 0))',
    `(if (< i (slice-len words)) ${fast} 0)`,
    `(if (<=u i (slice-len words)) ${fast} 0)`,
    `(if ${within} 0 ${fast})`,
    `(if (or ${within} k) ${fast} 0)`,
    `(select ${fast} 0 ${within})`,
    `(if (<u i (slice-len (slice-prefix words (begin (forget i) 4))))
          ${fast} 0)`,
    `(let ([xs (slice-prefix words k)] [ys (slice-prefix words (+ k 1))])
       (if (<u i (slice-len ys)) (no-checks (fetch xs i)) 0))`,
    `(when k ${guard}) ${fast}`,
    `${guard} (when k (set! i 4)) ${fast}`,
    `${guard} (let ([i k]) ${fast})`,
    `${guard} (inc! i) ${fast}`,
    `${guard} (dec! i) ${fast}`,
    `${guard} (drop (local.tee i k)) ${fast}`,
    `${guard} (forget i) ${fast}`,
    `${guard} (each (p words) (drop ${fast}) (forget i)) 0`,
    `${guard} (each (p words) (when k (forget i))) ${fast}`,
    `${guard} (each (p words) (drop ${fast})
                (each (q words) (forget i))) 0`,
    `(let ([q (slice-at? words i)]) (set! i k) ${guard}
       (no-checks (if-some (p q) (^ p) -1)))`,
    `(let ([q (slice-at? words i)])
       (if-some (p q) (then (forget i)
         (no-checks (if-some (r q) ${read} -2))) (else -1)))`,
    `${guard} (drop (and k (local.tee i 4))) ${fast}`,
    `(let ([q (slice-at? words i)])
       (forget i) (if-some (p q) (then ${fast}) (else -1)))`,
    `(let ([xs (slice-prefix words k)] [ys (slice-prefix words 2)])
       (if (<u i (slice-len xs)) (no-checks (fetch ys i)) 0))`,
    `(let ([xs (slice-prefix words k)])
       (if (<u i (slice-len xs))
           (let ([xs (slice-prefix words 1)]) (no-checks (fetch xs i))) 0))`,
  ];
  for (const expr of invalid) {
    build(definitions + entry('bad', expr), /S4002/);
  }
  build(definitions + entry('bad', '(no-checks (^ (slice-at words 4)))'),
        /S4001/);
  console.log(invalid.length, 'unproved no-checks regions refused by both');
}

try {
  assert.ok(!args.includes('--diagnostics') || !args.includes('--positive'));
  if (!args.includes('--diagnostics')) {
    parity();
    paths();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
