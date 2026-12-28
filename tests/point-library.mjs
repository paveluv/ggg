// node tests/point-library.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { args, build, cleanup, dir, instantiate } from './checked-build.mjs';

const name = id => `(${dir.replace('/', ' ')} ${id})`;
const imports = specs => `(checked) (import ${specs})`;
function library(id, names, body, from = '') {
  const deps = from ? ` (layer 1) (import ${from})` : '';
  writeFileSync(`${dir}/${id}.schwa`,
    `(library ${name(id)} (checked)${deps} (export ${names}))\n${body}\n`);
  return name(id);
}

const api = 'point make-point read-x set-x! dispose! frame-x';
const points = `
(layout point [x i32] [y i32])
(func (make-point [x i32] [y i32]) -> (@own point) (effects alloc write)
  (new-owned point [x x] [y y]))
(func (read-x [p (@ point)]) -> i32 (effects read) (point.x p))
(func (set-x! [p (@mut point)] [x i32]) (effects write) (set! (point.x p) x))
(func (dispose! [p (@own point)]) (effects write release) (free! p))
(func (frame-x [x i32]) -> i32 (effects frame write read)
  (with-frame (r) (let ([p (new r point [x x] [y 1])]) (read-x p))))`;
const entry = expr => `(func (run [n i32]) -> i32 ${expr})
(expose "run" run)`;

function connections(a, b) {
  const proxy = library('proxy', 'p:point move read point.x', `
(func (move [p (@own p:point)]) -> (@own p:point) p)
(func (read [p (@ p:point)]) -> i32 (effects read) (p:read-x p))
(func (point.x) -> i32 7)`, `(prefix ${a} p:)`);
  // A prefixed re-export names the same declaration. Its hidden field
  // names cannot change which *functions* only and except select.
  const use = imports(`(prefix ${a} a:) (prefix ${b} b:)
    (prefix (only ${proxy} p:point) c:) (prefix (except ${proxy} p:point) t:)`);
  const e = instantiate(build(`
(layout point [x i32] [y i32])
(func (c:point.x) -> i32 9)
(func (local [p (@ point)]) -> i32 (point.x p))
(func (combine [a i32] [p (@ point)] [c i32]) -> i32
  (+ (* 100 a) (* 10 (local p)) c))
(func (order) -> i32
  (with-frame (r)
    (let ([i 0])
      (combine (begin (inc! i) i)
               (new r point [x (begin (inc! i) i)] [y 0])
               (begin (inc! i) i)))))
(expose "order" order)
(func (read [p (@ c:p:point)]) -> i32 (t:read p))
(func (change! [p (@mut c:p:point)])
  (let ([next (+ 1 (read p))]) (a:set-x! p next)))
(func (one [n i32]) -> i32 (effects alloc read write release)
  (let ([p (@own c:p:point) (t:move (a:make-point n 0))])
    (with-cleanup ([q p a:dispose!])
      (change! q)
      (when (= n 0) (return (read q)))
      (with-owned ([r (b:make-point 2 3)])
        (+ (read q) (b:read-x r))))))
` + entry(`
  (with-frame (r)
    (let ([p (new r point [x n] [y 2])] [q p])
      (+ (local q) (local p) (one n) (a:frame-x n)
         (c:point.x) (t:point.x))))`), undefined, use));
  assert.equal(e.order(), 123);
  for (let i = 0; i < 12000; i++) {
    const n = i % 2 ? 0 : Math.imul(i, 314159);
    assert.equal(e.run(n), (4 * n + (n ? 19 : 17)) | 0);
  }
  // Selecting an opaque layout separately from its operations, even
  // twice, must give the same declaration as a single import.
  const type = `(only ${a} point)`;
  const ops = `(only ${a} make-point read-x)`;
  const read = entry(`(let ([p (@own point) (make-point n 7)])
    (with-owned ([q p]) (read-x q)))`);
  const all = `(only ${a} point make-point read-x)`;
  for (const specs of [`${type} ${ops}`, `${all} ${type}`]) {
    const bytes = build(read, undefined, imports(specs));
    assert.equal(instantiate(bytes).run(42), 42);
  }
  // Inference carries the original declaration and release extent
  // without importing the type name. A local namesake cannot capture it.
  const hidden = instantiate(build(`
(layout point [a i64] [b i64] [c i64])
` + entry(`(with-owned ([p (make-point n 7)]) (read-x p))`), undefined,
    imports(ops)));
  for (let i = 0; i < 10000; i++) assert.equal(hidden.run(i), i);
  console.log('nominal imports, re-exports, frame and heap loans agree');
}

// Each parent has a small inlined release. The pair's release uses a
// private helper. The two implementations give the same fields different
// offsets, and only one fills its optional child.
function trees() {
  const make = (id, full) => library(id, 'parent pair make both', `
(layout leaf [x i32])
(layout parent ${full ? '[b (@own? leaf)] [a (@own leaf)]'
                        : '[a (@own leaf)] [b (@own? leaf)]'})
(layout pair [a (@own parent)] [b (@own parent)])
(func (make [n i32]) -> (@own parent)
  (let ([a (new-owned leaf [x n])]
        ${full ? '[b (new-owned leaf [x 2])]' : ''})
    (new-owned parent [a a] [b ${full ? 'b' : 'none'}])))
(func (both [n i32]) -> (@own pair)
  (let ([a (make n)] [b (make 0)]) (new-owned pair [a a] [b b])))`);
  const a = make('empty', false), b = make('full', true);
  const proxy = library('trees', 'p:pair p:both', '', `(prefix ${a} p:)`);
  return imports(`(prefix ${proxy} t:) (prefix ${a} a:) (prefix ${b} b:)`);
}

function release(use) {
  // Neither a client's field names nor a second library's helper
  // may capture an operation in the original release plan.
  const e = instantiate(build(`
(layout parent [a i32] [b i32])
(layout pair [a i32] [b i32])
(layout parcel [kid (@own t:p:pair)] [other (@own? b:pair)])
(func (discard [p (@own t:p:pair)]) (effects read write release)
  (free! p))
` + entry(`(effects alloc read write release)
  (discard (t:p:both n))
  (let ([x (a:both n)] [y (b:both n)])
    (free! (new-owned parcel [kid x] [other y])))
  (let ([x (a:both n)])
    (free! (new-owned parcel [kid x] [other none])))
  (with-owned ([p (a:make n)] [q (b:make n)])
    (when (< n 0) (return 0))
    n)`), undefined, use));
  const heap = new DataView(e.memory.buffer);
  for (let i = -5000; i < 5000; i++) {
    assert.equal(e.run(i), Math.max(0, i));
    assert.equal(heap.getInt32(20, true), 32);
    assert.equal(heap.getInt32(32, true), 65536);
    assert.equal(heap.getInt32(36, true), 0);
  }
  console.log('direct and shared opaque releases use their own declarations');
}

// A wrapper gives the foreign owner its own name. The public
// operations accept a second prefix for the very same declaration.
function ownership(a) {
  const wrapper = library('foreign', 'point enclose read change!', `
(layout point [kid (@own src:point)] [other (@own? src:point)])
(func (enclose [c (@own alias:point)]) -> (@own point)
  (new-owned point [kid c] [other none]))
(func (read [p (@ point)]) -> i32 (effects read)
  (+ (alias:read-x (point.kid p))
     (if-some (q (point.other p)) (src:read-x q) 0)))
(func (change! [p (@mut point)]) (effects read write)
  (alias:set-x! (point.kid p) 42))`, `(prefix ${a} src:) (prefix ${a} alias:)`);
  const use = imports(`(prefix ${wrapper} w:) (only ${a} make-point)`);
  const e = instantiate(build(entry(`(effects alloc read write release)
    (with-owned ([p (w:enclose (make-point n 2))])
      (let ([before (w:read p)]) (w:change! p) (+ before (w:read p))))`),
    undefined, use));
  for (let i = 0; i < 10000; i++) assert.equal(e.run(i), 42 + i);
  assert.equal(new DataView(e.memory.buffer).getInt32(32, true), 65536);
}

// Imports do not restart the depth budget. A local namesake
// adds one more ownership edge.
function depth() {
  let code = '(layout t0 [n i32])\n';
  for (let i = 1; i <= 127; i++) {
    code += `(layout t${i} [v (@own? t${i - 1})])\n`;
  }
  const chain = library('chain', 't127', code);
  const use = imports(`(prefix ${chain} a:)`);
  const wrap = '(layout t127 [v (@own? a:t127)])\n';
  const run = t => entry(`(free! (new-owned ${t} [v none])) n`);
  if (!args.includes('--diagnostics')) {
    const e = instantiate(build(wrap + run('t127'), undefined, use));
    for (let i = 0; i < 12000; i++) assert.equal(e.run(i), i);
  }
  if (!args.includes('--positive')) {
    build(wrap + '(layout outer [v (@own? t127)])\n' + run('outer'),
          /inline depth \(128\)/, use);
  }
}

function diagnostics(a, b, treeImports) {
  const use = imports(`(prefix ${a} a:) (prefix ${b} b:)`);
  let count = 0;
  function reject(code, why, header = use) {
    build(code, why, header);
    count++;
  }
  for (const type of ['a:parent', 't:p:pair']) {
    reject(`(func (narrow [p (@own ${type})]) (effects write release)
      (free! p))\n` + entry('n'), /narrow -> free! may read/, treeImports);
  }
  reject(`(func (bad [p (@own a:point)])
    (split-owned (m p) () (free! m)))\n` + entry('n'),
    /S6005: only the defining library can split/);
  // Each of these would have a valid machine signature. The declarations
  // are unrelated, even though their complete source text is identical.
  for (const expr of [
    '(with-owned ([p (a:make-point n 0)]) (b:read-x p))',
    '(with-cleanup ([p (a:make-point n 0) b:dispose!]) (a:read-x p))',
    '(let ([p (a:make-point n 0)]) (b:dispose! p) n)',
  ]) reject(entry(expr), /S6005/);
  reject(entry(`(with-owned ([p (a:make-point n 0)])
    (a:set-x! p (a:read-x p)) n)`), /S6005/);
  reject(`(func (fake [p (@own a:point)]) -> (@own b:point) p)\n`
         + entry('n'), /S6005/);
  reject(entry('n'), /doesn.t export/, imports(`(only ${a} point.x)`));
  reject(entry('n'), /S4000/, imports(library('fields', 'point.x', points)));
  // Equal names and offsets do not grant interchangeable ownership.
  const box = '(layout box [p (@own a:point)])\n';
  for (const bad of [
    '(func (bad [q (@own b:point)]) -> (@own box) (new-owned box [p q]))',
    '(func (bad [x (@ box)]) (a:dispose! (box.p x)))',
    '(func (bad [x (@ box)]) (a:set-x! (box.p x) 1))',
    '(func (bad [x (@ box)]) -> (@own a:point) (box.p x))',
    '(func (bad [x (@ box)]) -> i32 (b:read-x (box.p x)))',
    `(func (bad [x (@own box)])
       (split-owned (m x) ([p c]) (b:dispose! c) (free! m)))`,
  ]) reject(box + bad + '\n' + entry('n'), /S6005/);
  reject(box + '(func (bad [x (@own box)]) (effects write release) (free! x))\n'
         + entry('n'), /S6003/);
  // Neither macro expansion nor a second alias grants construction
  // or raw storage permissions for the hidden declaration.
  reject(`(macro (construct T) (new-owned T [x 1] [y 2]))
` + entry('(with-owned ([p (construct a:point)]) (a:read-x p))'), /S6005/);
  reject('(buffer fake a:point 2)\n' + entry('n'), /S4000: private layout/);
  reject('(expose "read" a:read-x)', /S4000/);
  reject('(expose "make" a:make-point)', /S4000/);
  // Check the obligation where it is introduced, even for a dead function.
  const bad = library('bad', api, points.replace('write release', 'write'));
  reject(entry('n'), /S6003: dispose! .*may release/, imports(bad));
  const wide = library('wide', api,
    points.replace('write release', 'write release throw'));
  reject(entry('(with-cleanup ([p (make-point n 0) dispose!]) (read-x p))'),
         /S6005/, imports(wide));
  // The private body just reads. A direct call across the library boundary
  // must account for the wider published contract.
  const policy = library('policy', api,
    points.replace('(effects read)', '(effects read write)'));
  reject(`(func (pure [p (@ point)]) -> i32 (effects read) (read-x p))\n`
         + entry('n'), /S6003: pure .*may write/, imports(policy));
  reject(entry(`(effects alloc read write)
    (with-owned ([p (a:make-point n 0)]) (a:read-x p))`),
    /S6003: run .*may release/);
  for (const declaration of [
    '(layout empty)',
    '(layout child [p (@own missing)])',
    '(layout child [p (@ point)])',
    '(func (leak [p (@ point)]) -> (@ point) p)',
    '(func (consume [p (@ point)]) (dispose! p))',
    '(func inline (inline-read [p (@ point)]) -> i32 (read-x p))',
    '(func (mutate [p (@ point)]) (set-x! p 3))',
  ]) {
    const hidden = library('hidden', api, points + '\n' + declaration);
    reject(entry('n'), /S4000|S6005/, imports(hidden));
  }
  console.log(count, 'invalid nominal connections and effects refused');
}

try {
  const a = library('left', api, points);
  const b = library('right', api, points);
  const treeImports = trees();
  if (!args.includes('--diagnostics')) {
    connections(a, b);
    ownership(a);
    release(treeImports);
  }
  depth();
  if (!args.includes('--positive')) diagnostics(a, b, treeImports);
} finally {
  cleanup();
}
