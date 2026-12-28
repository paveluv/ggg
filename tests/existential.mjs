// node tests/existential.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, assemble, bodies, build, cleanup, compile, instantiate,
} from './checked-build.mjs';

function examples() {
  const streams = compile('examples/streams.schwa');
  const predicate = compile('examples/predicate.schwa');
  const wat = assemble('existential'), pred = assemble('predicate');
  const s = instantiate(streams), f = instantiate(predicate);
  const oracle = instantiate(wat), test = instantiate(pred);
  const words = new Int32Array(oracle.memory.buffer);
  const env = new Int32Array(test.memory.buffer);

  // The WAT uses explicit table indices, addresses and sizes. Compare
  // behavior across different concrete layouts, both receiver positions
  // and enough calls to exhaust a leaking heap many times over.
  words.set([1, 2, 16, 40], 4);
  assert.equal(s.run(), 83);
  assert.equal(s.run(), oracle.turn(16) + oracle.turn(16));
  for (let i = 0; i < 12000; i++) {
    const n = Math.imul(i, 0x9e3779b9);
    const step = [0, 1, -7, -2147483648, 2147483647][i % 5];
    words.set(step ? [3, 4, 24, n, step, n] : [1, 2, 16, n], 4);
    oracle.turn(16);
    oracle.rewind(16);
    assert.equal(s.restart(n, step), oracle.turn(16));
    env.set([1, 12, n], 4);
    const x = i % 3 ? step : n;
    assert.equal(f.run(n, x), test.accepts(16, x));
  }

  // Compare every implementation and dispatcher, including the locals,
  // type index and end. Each operation has just one shared dispatcher.
  function compare(bytes, reference, lengths) {
    const actual = bodies(bytes), expected = bodies(reference);
    assert.deepEqual(expected.map(b => b.length), lengths);
    for (const target of expected) {
      const matches = actual.filter(b => b.equals(target));
      assert.equal(matches.length, 1, target.toString('hex'));
    }
  }
  compare(streams, wat, [20, 9, 23, 12, 12, 12]);
  compare(predicate, pred, [10, 14]);
  console.log('stream and predicate callbacks and dispatch match WAT');
}

const meta = '[bytes allocation-size] [who i32]';
const slot = '(fn [p (@ E)] -> i32 (effects read))';
const base = `(layout box (exists E)
  [get ${slot}] [other ${slot}]
  ${meta})`;
const payload = `
(layout cell (sub box) [value i32])
(layout sibling (sub box) [value i32])
(func (read-cell [c (@ cell)]) -> i32 (cell.value c))
(func (read-other [c (@ cell)]) -> i32 (+ (cell.value c) 1))
(func (read-sibling [c (@ sibling)]) -> i32 (sibling.value c))
`;
const fields = `[get (function box.get read-cell)]
    [other (function box.other read-other)]
    [value n] [who 1]`;
const make = `(func (make [n i32]) -> (@own box)
  (pack box (new-owned cell ${fields})))
`;
const ready = base + payload + make;
const shifted = `(layout box (exists E)
  [tag i32] [who i32] [get ${slot}] [bytes allocation-size])
${payload}
(func (make [n i32]) -> (@own box)
  (pack box (new-owned cell
    [tag 7] [get (function box.get read-cell)] [value n] [who 1])))
`;
const compact = shifted.replace('[who i32] ', '').replace(' [who 1]', '');
const entry = expr => `
(func (run [n i32]) -> i32 ${expr})
(expose "run" run)`;

function scopes() {
  const samples = 128;
  const turns = Array.from({ length: samples }, () => `
    (inc! total (unpack (p a) (call (box.get p) p)))`).join('');
  const body = `
  (with-owned ([a (make n)] [b (make 1)])
    (let ([total 0])
      (unpack (p a)
        (let ([first (box.get p)] [next (box.other p)])
          (unpack (q b)
            (inc! total (+ (call first p) (call (box.get q) q))))
          (inc! total (call next p))))${turns}
      total))`;
  const e = instantiate(build(ready + entry(body)));
  assert.equal(e.run(3), (samples + 2) * 3 + 2);
  assert.equal(e.run(-1), -samples);
  console.log('scoped callbacks and', samples, 'independent openings agree');

  const pair = `(layout pair
  (exists P)
  [add (fn [a (@ P)] [x i32] [b (@ P)] -> i32 (effects read))]
  ${meta})
(layout item (sub pair) [value i32])
(func (sum [a (@ item)] [x i32] [b (@ item)]) -> i32
  (+ (item.value a) x (item.value b)))
(func (new-item [v i32]) -> (@own pair)
  (pack pair (new-owned item [add (function pair.add sum)] [value v] [who 1])))
(func (visit [p (@ pair)]) -> i32 (effects read)
  (unpack (q p) (call (pair.add q) q 2 q)))
`;
  const value = entry('(with-owned ([s (new-item n)]) (visit s))');
  const p = instantiate(build(pair + value));
  assert.equal(p.run(20), 42);
  assert.equal(p.run(0), 2);

  const choice = instantiate(build(`
(layout choice (exists E)
  [pick (fn [x f32] [p (@ E)] [y i64] -> i64 (effects read))]
  ${meta})
(layout record (sub choice) [limit f32] [fallback i64])
(func (pick [x f32] [r (@ record)] [y i64]) -> i64
  (if (> x (record.limit r)) y (record.fallback r)))
(func (run [x f32] [y i64]) -> i64
  (with-owned ([s (pack choice
                   (new-owned record [pick (function choice.pick pick)]
                                    [limit 1.5] [fallback 23] [who 1]))])
    (unpack (p s) (call (choice.pick p) x p y))))
(expose "run" run)`));
  assert.equal(choice.run(1.5, 7n), 23n);
  assert.equal(choice.run(2, 98765432109876n), 98765432109876n);
  console.log('repeated shared receivers and mixed scalar arguments agree');
}

function release() {
  // An ordinary immutable word preserves the former source field's ABI.
  // The compiler still supplies the concrete size for structural release.
  const e = instantiate(build(shifted + entry(`
  (with-owned ([s (make n)])
    (unpack (p s)
      (+ (* 100 (box.bytes p)) (* 10 (box.who p)) (box.tag p)
         (call (box.get p) p))))`)));
  assert.equal(e.run(0), 2017);
  assert.equal(e.run(3), 2020);

  // The heap allocates from the high end. Freeing this record coalesces
  // with the lower block, leaving all five words intact for inspection.
  assert.deepEqual([...new Int32Array(e.memory.buffer, 32 + 65536 - 24, 5)],
                   [7, 1, 1, 20, 3]);

  // Dropping the ordinary word shrinks both prefix and allocation.
  const small = instantiate(build(compact + entry(`
  (with-owned ([s (make n)])
    (unpack (p s)
      (+ (* 100 (box.bytes p)) (box.tag p) (call (box.get p) p))))`)));
  assert.equal(small.run(3), 1610);

  // A consuming operand must run once even if the allocator loads
  // metadata from its result. Also exercise cleanup on a slot throw.
  const once = entry('(free! (make (begin (inc! n) n))) n');
  const f = instantiate(build(ready + once));
  const throwing = base.replace('(effects read)', '(effects read throw)') +
    '(tag (lost [x i32]))' +
    payload.replace('(cell.value c)', '(throw lost (cell.value c))') + make;
  const g = instantiate(build(throwing + entry(`
  (try
    (with-owned ([s (make n)])
      (unpack (p s) (call (box.get p) p)))
    (catch (lost x) (+ x 1)))`)));
  for (let i = 0; i < 12000; i++) {
    assert.equal(small.run(i), 1607 + i);
    assert.equal(f.run(i), i + 1);
    assert.equal(g.run(i), i + 1);
  }
  console.log('allocation metadata, direct and exceptional release agree');
}

function diagnostics() {
  let refused = 0;
  function reject(body, why = /S6006/) {
    build(body + entry('n'), why);
    refused++;
  }

  // The checker must visit unused entries as well as emitted code.
  build(ready + entry('n'));
  for (const binder of [
    '(exists)', '(exists E F)', '(exists 5)', '(exists E) (exists F)',
  ]) reject(base.replace('(exists E)', binder));
  for (const field of [
    '(fn [p E] -> i32 (effects))',
    '(fn [p (@own E)] [q (@ E)] -> i32 (effects))',
    '(fn [p (@ E)] -> (@ E) (effects))',
    '(fn [p (@ E)] -> (@own E) (effects))',
    '(fn [p (@ F)] -> i32 (effects))',
    '(fn [p i32] -> i32 (effects))',
    '(fn [p (@? E)] -> i32 (effects))',
  ]) reject(base.replace(slot, field));
  for (const metadata of [
    '[who allocation-source]',
    '[bytes allocation-size] [who allocation-source]',
    meta + ' [more allocation-size]', meta + ' [who i32]',
  ]) reject(base.replace(meta, metadata));
  reject('(layout box (exists E) [who i32])');
  reject('(layout box (exists E) [bytes allocation-size])');
  reject(ready.replace(meta, '[who i32]'));
  reject(ready + '(layout indirect (sub cell) [x i32])');
  reject(base.replace('(effects read)', ''), /S6003/);
  reject(base.replace('(effects read)', '(effects bogus)'), /S6003/);
  reject(base.replace('(effects read)', '(effects read read)'), /S6003/);

  // The same machine ABI cannot authenticate either the chosen record
  // or the nominal identity of the slot receiving a function.
  for (const replacement of [
    '(function box.get read-sibling)',
    '(function box.other read-cell)',
    '(function cell.get read-cell)',
    '(function box.get read-borrow)',
    '(function box.get read-exclusive)',
    '(function box.get read-extra)',
    '(function box.get read-wide)',
    '(function box.get read-untyped)',
    '(function box.get read-own)',
    '(function box.get read-token)',
    '(function box.get 1)',
    '1',
  ]) {
    const mismatch = `
(handle token i32 (linear))
(func (read-token [v (borrow token)]) -> i32 7)
(func (read-borrow [v (@ box)]) -> i32 7)
(func (read-exclusive [v (@mut cell)]) -> i32 7)
(func (read-extra [v (@ cell)] [x i32]) -> i32 x)
(func (read-wide [v (@ cell)]) -> i64 7)
(func (read-untyped [x i32]) -> i32 x)
(func (read-own [v (@own cell)]) -> i32 (free! v) 7)
`;
    reject(base + payload + mismatch +
           make.replace('(function box.get read-cell)', replacement));
  }
  // An unused second slot still participates in effect inference.
  const effectful = `(tag (lost))
(func (raise) -> i32 (throw lost))
(func (indirect [v (@ cell)]) -> i32 (raise))
`;
  reject(base + payload + effectful +
         make.replace('box.other read-other', 'box.other indirect'), /S6003/);
  reject(ready + `
(func (lie [s (@ box)]) -> i32 (effects)
  (unpack (p s) (call (box.get p) p)))`, /S6003/);
  reject(ready + `
(func (dispose! [s (@own box)]) (effects write release) (free! s))`, /S6003/);
  reject(base.replace('(effects read)', '(effects read write)') +
         payload + make + `
(func (lie [s (@ box)]) -> i32 (effects read)
  (unpack (p s) (call (box.get p) p)))`, /S6003/);
  reject(ready + `
(func (bad [s (@ box)]) -> i32
  (unpack (p s) (no-checks (call (box.get p) p))))`, /S4002/);

  // The size is generated. Every user field needs exactly one initializer.
  for (const [initializer, why] of [
    [fields + ' [bytes 20]', /S6006/],
    [fields + ' [who 1]', /S5001/],
    [fields.replace(' [who 1]', ''), /S5001/],
    [fields.replace('[get (function box.get read-cell)]', ''), /S5001/],
    [fields + ' [get (function box.get read-cell)]', /S5001/],
  ]) reject(ready + `
(func (bad [n i32]) -> (@own box)
  (pack box (new-owned cell ${initializer})))`, why);
  for (const decl of [
    '(const leaked (function box.get read-cell))',
    '(buffer forged cell 2)',
    '(buffer forged box 2)',
    '(layout copy [hidden cell])',
    '(func (bad [p (@ cell)]) -> (@own box) (pack box p))',
    '(func (bad [p (@own box)]) -> (@own box) (pack box p))',
    '(func (bad [p (@own cell)]) -> (@own box) (pack cell p))',
    '(func (bad [n i32]) -> (@own box) (pack box n))',
    '(func (bad [n i32]) -> (@own box) (new-owned box))',
    `(func (bad [n i32]) -> (@own box)
       (with-frame (r) (let ([p (new r cell ${fields})]) (pack box p))))`,
    `(layout fake [value i32])
     (func (bad [n i32]) -> (@own box)
       (pack box (new-owned fake [value n])))`,
    `(func (bad [p (@own box)]) -> (@own box)
       (unpack (x p) (pack box x)))`,
  ]) reject(ready + decl);
  for (const decl of [
    '(func (bad [p (@own cell)]) -> (@own box) p)',
    '(func (bad [p (@own box)]) -> (@own cell) p)',
    `(func (bad [p (@own cell)]) -> (@own box)
       (let ([q (pack box p)]) (free! p) q))`,
  ]) reject(ready + decl, /S6005/);

  // Every prefix field is immutable through either name, even before packing.
  for (const owner of ['box', 'cell']) {
    for (const field of ['get', 'other', 'bytes', 'who']) {
      reject(ready + `
(func (bad [p (@mut ${owner})])
  (set! (${owner}.${field} p) 7))`);
    }
  }
  reject(compact + `
(func (bad [p (@mut cell)]) (set! (cell.bytes p) 4))`);
  reject(shifted + `
(func (bad [p (@mut cell)]) (set! (cell.tag p) 4))`);

  // Test simultaneous openings, shadowed names and escape through both
  // scalar and resource positions. A saved callback retains its opening.
  const open = body => ready + `
(func (bad [a (@mut box)] [b (@mut box)]) -> i32
  (unpack (p a) ${body}))`;
  for (const expr of [
    '(unpack (q b) (call (box.get p) q))',
    '(unpack (q b) (call (box.get q) p))',
    '(let ([f (box.get p)]) (unpack (p b) (call f p)))',
    '(call (box.get p) a)', '(call (box.get p) b)',
    '(call (box.get p) 0)', '(call 1 p)',
    '(call (box.get p))', '(call (box.get p) p p)',
    '(call (box.get b) p)',
    '(read-cell p)', '(cell.value p)', '(i32 p)', 'p',
    '(box.get p)', '(let ([f (box.get p)]) f)',
    '(i32 (box.get p))', '(drop (box.get p)) 0',
    '(set! (box.who p) 1) 0', '(set! (box.bytes p) 1) 0',
    '(set! (box.get p) (box.other p)) 0',
    '(return p)', '(return (box.get p))',
    '(free! p) 0',
  ]) reject(open(expr));
  reject(open('(free! a) 0'), /S6005/);
  reject(open('(call (box.get a) p)'), /S6005/);
  reject(ready + `
(func (bad [a (@own box)]) -> i32
  (unpack (p a) (free! a) (call (box.get p) p)))`, /S6005/);
  reject(ready + `
(func (bad [a (@ cell)]) -> i32
  (unpack (p a) (call (box.get p) p)))`);
  reject(ready + `
(func (bad [a (@ box)]) -> i32 (call (box.get a) a))`);
  reject(ready + `
(func (bad [a (@ box)]) -> i32
  (unpack (p a) (unpack (q a) (call (box.get p) q))))`);
  reject(ready + `
(func (bad [a (@ box)]) -> i32
  (let ([op (unpack (p a) (box.get p))])
    (unpack (q a) (call op q))))`);
  reject(ready + `
(func (bad [p (@ box)]) -> i32
  (unpack (x p) (let ([f (box.get x)])
                  (set! f (box.other x))
                  (call f x))))`, /S6005/);

  // Exclusive access to one receiver conflicts with all simultaneous
  // access to it, including through a competing path in a later operand.
  const write = '(fn [p (@mut E)] -> i32 (effects write))';
  reject(base.replace(slot, write) + `
(func (bad [s (@ box)]) -> i32
  (unpack (p s) (call (box.get p) p)))`, /S6005/);
  // No caller can supply these signatures. Refuse even an unused slot.
  for (const [a, b] of [['@mut', '@'], ['@', '@mut'], ['@mut', '@mut']]) {
    const pair = `(fn [p (${a} E)] [q (${b} E)] -> i32 (effects read))`;
    reject(base.replace(slot, pair), /S6006/);
  }
  reject(base.replace(slot, write) + `
(func (bad [s (@mut box)]) -> i32
  (unpack (p s) (unpack (q s) (call (box.get p) p))))`, /S6005/);
  const later = '(fn [p (@mut E)] [x i32] -> i32 (effects read write))';
  reject(base.replace(slot, later) + `
(func (bad [s (@mut box)]) -> i32
  (unpack (p s) (call (box.get p) p (call (box.other p) p))))`, /S6005/);
  console.log(refused, 'invalid packages, slots, openings and effects refused');
}

try {
  if (!args.includes('--diagnostics')) {
    examples();
    scopes();
    release();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
