// node tests/composite.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  args, assemble, bodies, build, cleanup, compile, instantiate,
} from './checked-build.mjs';

const base = `(layout point [x i32])
(layout pair [tag i32] [a (@own point)] [b (@own? point)])
(layout box [item (@own pair)])
(func (make [x i32]) -> (@own point) (new-owned point [x x]))
(func (both [x i32]) -> (@own pair)
  (let ([p (make x)] [q (make 2)])
    (new-owned pair [b q] [a p] [tag 7])))
(func (read [p (@ point)]) -> i32 (point.x p))
(func (shift! [p (@mut point)] [d i32]) (inc! (point.x p) d))
(func (first [p (@ pair)]) -> i32 (point.x (pair.a p)))
`;
const entry = body => `
(func (run [n i32]) -> i32 ${body})
(expose "run" run)`;

function example() {
  const bytes = compile('examples/composite.schwa');
  const wat = assemble('composite');
  const expected = bodies(wat).slice(4);
  assert.deepEqual(expected.map(b => b.length), [15, 29, 28, 43]);
  assert.deepEqual(bodies(bytes).slice(4, 7), expected.slice(0, 3));
  const source = readFileSync('examples/composite.schwa', 'utf8');
  const manual = build(source.slice(source.indexOf('\n')) + `
(func (dispose [x i32] [n i32] [f i32])
  (free! (make-segment x n f)))
(expose "dispose" dispose)`);
  assert.deepEqual(bodies(manual).at(-1), expected.at(-1));
  const { dispose } = instantiate(manual);
  const e = instantiate(bytes), ref = instantiate(wat);
  const words = new Int32Array(ref.memory.buffer);
  for (let i = 0; i < 12000; i++) {
    const n = Math.imul(i, 0x9e3779b9);
    for (const bounded of [0, 1]) {
      words.set([24, bounded ? 28 : 0, n, n + 9], 4);
      dispose(n, 9, bounded);
      ref.translate(16, -2);
      assert.equal(words[6], (n - 2) | 0);
      assert.equal(ref.last(16), (n + (bounded ? 7 : -2)) | 0);
      assert.equal(e.run(n, 9, bounded, -2), ref.last(16));
    }
  }
  console.log('segment access and release match WAT, 15/29/28/43 bytes');
}

function projections() {
  const bytes = build(base + `
(func (wrap-pair [x i32]) -> (@own box)
  (let ([p (both x)]) (new-owned box [item p])))
(func (bump! [p (@mut pair)])
  (let ([q (pair.a p)]) (shift! q 1))
  (if-some (p (pair.b p)) (shift! p 2)))
(func (sum [p (@ pair)]) -> i32 (effects read)
  (let ([q (pair.a p)])
    (+ (read q) (first p) (if-some (b (pair.b p)) (read b) 0))))
(func (run [n i32]) -> i32
  (with-owned ([r (wrap-pair n)])
    (bump! (box.item r))
    (shift! (pair.a (box.item r)) 3)
    (+ (sum (box.item r)) (point.x (pair.a (box.item r))))))
(func (update [n i32]) -> i32
  (with-owned ([r (wrap-pair 0)])
    (set! (point.x (pair.a (box.item r))) n)
    (let ([p (box.item r)])
      (inc! (point.x (pair.a p)) 5)
      (first p))))
(func (shadow) -> i32
  (let ([a (make 7)] [none (make 2)])
    (with-owned ([p (new-owned pair [tag 0] [a a] [b none])])
      (if-some (q (pair.b p)) (point.x q) 0))))
(func (order) -> i32
  (let ([i 0] [a (make 3)] [b (make 7)])
    (with-owned ([p (new-owned pair
                      [tag (begin (inc! i) (+ (point.x a) (point.x b)))]
                      [a a] [b b])])
      (+ (* 100 (pair.tag p)) (* 10 (first p)) i))))
(expose "run" run)
(expose "update" update)
(expose "shadow" shadow)
(expose "order" order)`);
  const e = instantiate(bytes);
  // first(p) needs just local.get, load at offset 4, load at offset 0.
  const projection = Buffer.from([0, 32, 0, 40, 2, 4, 40, 2, 0, 11]);
  assert.ok(bodies(bytes).some(b => b.equals(projection)));
  assert.equal(e.order(), 1031);
  assert.equal(e.shadow(), 2);
  assert.equal(e.update(37), 42);
  for (let i = 0; i < 12000; i++) assert.equal(e.run(i), 3 * i + 16);
  console.log('nested loans, shadowing and direct two-load projection agree');
}

function cleanupPaths() {
  // Stabilize a computed parent once. Cleanup must reach both children
  // on fallthrough, return, exception and failure of a later acquisition.
  const e = instantiate(build(base + `
(tag (lost [code i32]))
(func (later [n i32]) -> (@own pair)
  (when (= n 3) (throw lost n))
  (both 5))
(func (run [n i32]) -> i32
  (try
    (with-owned ([p (both 40)] [q (later n)])
      (if-some (b (pair.b p))
        (then (when (= n 1) (return (read b)))
              (when (= n 2) (throw lost (read b)))))
      (+ (first p) (first q)))
    (catch (lost k) (+ 100 k))))
(func (once [n i32]) -> i32
  (free! (both (begin (inc! n) n)))
  n)
(expose "run" run)
(expose "once" once)`));
  const expected = [45, 2, 102, 103];
  for (let i = 0; i < 12000; i++) {
    assert.equal(e.run(i % 4), expected[i % 4]);
    assert.equal(e.once(i), i + 1);
  }
  console.log('composite release across calls, returns and throws agrees');
}

const prefix = `(layout reader (exists T)
  [get (fn [p (@ T)] -> i32 (effects read))]
  [bytes allocation-size] [who allocation-source])
(layout cell (sub reader) [value i32])
(func (read-cell [c (@ cell)]) -> i32 (cell.value c))
`;

function packages() {
  // The parent and one child hide their concrete sizes. The optional
  // child retains its concrete type. Destruction must follow all three.
  const body = `(with-owned ([s (make n)])
    (unpack (p s) (call (wrapper.get p) p)))`;
  const e = instantiate(build(prefix + `
(layout wrapper (exists W)
  [get (fn [w (@ W)] -> i32 (effects read))]
  [left (@own reader)] [right (@own? cell)]
  [bytes allocation-size] [who allocation-source])
(layout outer (sub wrapper) [delta i32])
(func (new-cell [n i32]) -> (@own cell)
  (new-owned cell [get (function reader.get read-cell)] [value n]))
(func (read-outer [o (@ outer)]) -> i32
  (let ([l (outer.left o)])
    (+ (unpack (p l) (call (reader.get p) p))
       (if-some (r (outer.right o)) (read-cell r) 0)
       (outer.delta o))))
(func (make [n i32]) -> (@own wrapper)
  (let ([l (pack reader (new-cell n))] [r (new-cell 2)])
    (pack wrapper
      (new-owned outer [get (function wrapper.get read-outer)]
        [left l] [right r] [delta 1]))))
${entry(body)}`));
  for (let i = 0; i < 12000; i++) assert.equal(e.run(i), i + 3);
  console.log('existential parent, packed child and concrete child agree');
}

function diagnostics() {
  let refused = 0;
  function reject(source, why = /S6005/) {
    build(source + entry('n'), why);
    refused++;
  }
  // A failure in the common context must not mask a bad program.
  const context = base + `
(layout other [x i32])
(tag (lost))
(func (risk) -> i32 (throw lost))
(func (take [p (@own point)]) (free! p))
(func (consume [p (@own pair)]) -> i32 (free! p) 0)
(func (two [p (@mut point)] [q (@ point)])
  (shift! p (read q)))
`;
  build(context + entry('n'));
  for (const field of [
    '(@own)', '(@own? point point)', '(@own i32)', '(@own? i32)',
    '(@own? missing)', '(@own point) 2', '(@own? point) 2',
    '(@own? node)', '(@own node)',
  ]) reject(base + `(layout node [child ${field}])`);
  for (const decl of [
    '(layout node [child (@own? next)]) (layout next [x i32])',
    '(layout zero) (layout node [child (@own zero)])',
    '(layout copy [item pair])', '(layout copy [item pair 2])',
    '(layout ptr [item (@ pair)])', '(layout ptr [item (@? pair)])',
    '(layout ext (sub pair) [x i32])',
    '(layout ext (sub point) [child (@own point)])',
    '(layout mix [child (@own point)] [alias (@ point)])',
    '(layout mix [child (@own point)] [more point])',
    '(buffer saved pair 2)', '(data fake pair (row [tag 1] [a 1] [b none]))',
    '(layout maybe [q (@own? point)]) (buffer saved maybe 2)',
    '(layout maybe [q (@own? point)]) (data fake maybe (row [q none]))',
    '(func (bad) (with-frame (f) (drop (new f pair [tag 0] [a 0] [b none]))))',
  ]) reject(base + decl);
  reject(prefix + '(layout extra (sub reader) [hidden (@own cell)])', /S6006/);

  // Each field consumes one exact, available local in source order.
  const init = (a, b, tag = '7') =>
    `(new-owned pair [a ${a}] [b ${b}] [tag ${tag}])`;
  for (const expr of [
    init('a', '0'),
    init('a', 'a'), init('a', 'none', '(read a)'),
    init('a', 'none', '(risk)'),
    init('a', '(make 2)'), init('a', 'none', '(return (both 1))'),
    `(let ([b a]) ${init('a', 'b')})`,
    `(let ([p ${init('a', 'none')}]) (free! a) p)`,
    `(let ([p ${init('a', 'none')}]) (free! p) ${init('a', 'none')})`,
  ]) reject(context + `(func (bad [a (@own point)]) -> (@own pair) ${expr})`);
  for (const a of ['none', '0', '(make 1)'])
    reject(context + `(func (bad) -> (@own pair) ${init(a, 'none')})`);
  for (const t of ['(@ point)', '(@mut point)', '(@own other)'])
    reject(context + `
(func (bad [a ${t}]) -> (@own pair) ${init('a', 'none')})`);
  reject(context + `(func (bad) -> (@own pair)
    (with-owned ([a (make 1)]) ${init('a', 'none')}))`);
  for (const row of [
    '[tag 0] [a a]', '[tag 0] [b none]', '[tag 0] [a a] [a a] [b none]',
  ]) reject(context + `
(func (bad [a (@own point)]) -> (@own pair) (new-owned pair ${row}))`, /S5001/);

  // No replacement, extraction, escape, or upgrade of a shared loan.
  for (const body of [
    '(set! (pair.a p) 0)', '(set! (pair.b p) none)',
    '(free! (pair.a p))', '(take (pair.a p))',
    '(let ([q (pair.a p)]) (free! q))',
    '(let ([q (pair.a p)]) (take q))',
    '(drop (i32 (pair.a p)))', '(drop (pair.b p))',
    '(drop (read (pair.b p)))',
    '(if-some (q (pair.b p)) (free! q))',
    '(if-some (q (pair.b p)) (take q))',
    '(if-some (q (pair.b p)) (set! (pair.b p) none))',
    '(if-some (q (pair.b p)) (drop (read (pair.a p))))',
    '(let ([q (pair.a p)]) (drop (pair.tag p)) (shift! q 1))',
    '(shift! (pair.a p) (first p))',
    '(two (pair.a p) (pair.a p))',
    '(let ([a (pair.a p)]) (free! (new-owned pair [a a] [b none] [tag 1])))',
  ]) reject(context + `(func (bad [p (@mut pair)]) ${body})`);
  for (const body of [
    '(shift! (pair.a p) 1)',
    '(let ([q (pair.a p)]) (shift! q 1))',
    '(if-some (q (pair.b p)) (shift! q 1))',
  ]) reject(context + `(func (bad [p (@ pair)]) ${body})`);
  for (const decl of [
    '(func (bad [p (@ pair)]) -> (@own point) (pair.a p))',
    '(func (bad [p (@ pair)]) -> (@own point) (let ([q (pair.a p)]) q))',
    '(func (bad [p (@ pair)]) -> i32 (effects) (first p))',
    '(func (bad [p (@own pair)]) (effects write release) (free! p))',
  ]) reject(context + decl, decl.includes('(effects') ? /S6003/ : /S6005/);

  // A child blocks moving or freeing every ancestor, including during
  // evaluation of later arguments. Test explicit and borrowed roots.
  for (const body of [
    '(let ([q (pair.a p)]) (free! p) (read q))',
    '(let ([q (pair.a p)]) (let ([b p]) (free! b) (read q)))',
    '(shift! (pair.a p) (consume p)) 0',
    '(if-some (q (pair.b p)) (then (free! p) (read q)) (consume p))',
  ]) reject(context + `(func (bad [p (@own pair)]) -> i32 ${body})`);
  reject(context + `(func (bad [b (@own box)]) -> i32
    (let ([q (pair.a (box.item b))]) (free! b) (read q)))`);
  reject(context + `(func (bad [b (@ box)])
    (shift! (pair.a (box.item b)) 1))`);
  reject(context + `(func (bad [p (@own pair)])
    (set! (point.x (pair.a p)) (consume p)))`);
  for (const body of [
    '(set! (point.x (pair.a p)) 1)',
    '(inc! (point.x (pair.a p)) 1)',
    '(if-some (q (pair.a p)) (drop (read q)))',
    '(let ([q (pair.b p)]) (drop (read q)))',
  ]) reject(context + `(func (bad [p (@ pair)]) ${body})`);
  reject(context + `(func (bad [a (@own point)]) -> (@own pair)
    (let ([none 0]) ${init('a', 'none')}))`);
  console.log(refused, 'invalid composite fields, moves and loans refused');
}

try {
  if (!args.includes('--diagnostics')) {
    example();
    projections();
    cleanupPaths();
    packages();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
