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
  // Inference carries the original declaration and release extent
  // without importing the type name. A local namesake cannot capture it.
  const ops = imports(`(only ${a} make-point read-x)`);
  const hidden = instantiate(build(`
(layout point [a i64] [b i64] [c i64])
` + entry(`(with-owned ([p (make-point n 7)]) (read-x p))`), undefined, ops));
  for (let i = 0; i < 10000; i++) assert.equal(hidden.run(i), i);
  console.log('nominal imports, re-exports, frame and heap loans agree');
}

function diagnostics(a, b) {
  const use = imports(`(prefix ${a} a:) (prefix ${b} b:)`);
  let count = 0;
  function reject(code, why, header = use) {
    build(code, why, header);
    count++;
  }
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
  // Neither macro expansion nor a second alias grants construction
  // or storage permissions for the hidden declaration.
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
    '(layout child [p (@own point)])',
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
  if (!args.includes('--diagnostics')) connections(a, b);
  if (!args.includes('--positive')) diagnostics(a, b);
} finally {
  cleanup();
}
