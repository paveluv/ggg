// node tests/nominal.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  args, assemble, bodies, build, cleanup, dir, instantiate,
} from './checked-build.mjs';

function parity() {
  const schwa = build(`(handle texture i32)
(signature (visitor [x texture]) -> texture (effects))
(func (twice [x texture]) -> texture
  (wrap texture (+ (unwrap texture x) (unwrap texture x))))
(layout options [call-me visitor])
(data config options (row [call-me (function visitor twice)]))
(func (dispatch [f visitor] [x texture]) -> texture (visitor f x))
(func (run [x i32]) -> i32
  (unwrap texture (dispatch (options.call-me config) (wrap texture x))))
(expose "run" run)`);
  const wat = assemble('nominal');
  // No extra locals, casts, dynamic tag checks or helper calls.
  assert.equal(bodies(wat)[1].length, 9);
  assert.deepEqual(bodies(schwa), bodies(wat));
  assert.deepEqual(schwa, wat);
  for (const bytes of [schwa, wat]) {
    const e = instantiate(bytes);
    assert.deepEqual(Object.keys(e).sort(), ['memory', 'run']);
    assert.equal(new DataView(e.memory.buffer).getInt32(16, true), 1);
    for (const x of [0, 1, -1, 21, 2147483647, -2147483648])
      assert.equal(e.run(x), (x + x) | 0);
  }
  console.log('nominal dispatch matches WAT, 9-byte body and private table');
}

const handles = `(handle texture i32)
(handle sampler i32)
`;
const callbacks = `(signature (visit [x i32]) -> i32 (effects))
(signature (other [x i32]) -> i32 (effects))
(func (inc [x i32]) -> i32 (+ 1 x))
(func (twice [x i32]) -> i32 (+ x x))
`;
const fields = `(layout options [op visit] [id texture])
(data config options (row [id (wrap texture 7)] [op (function visit inc)]))
`;
function run(expr) {
  return `(func (run [x i32]) -> i32 ${expr})
(expose "run" run)`;
}

function identities() {
  const e = instantiate(build(handles + callbacks + fields + `
(alias handler visit)
(alias icon texture)
(const fast (function visit twice))
(const zero (wrap texture 0))
(func (pick [flag i32]) -> visit
  (if flag (options.op config) fast))
(func (identity [f visit]) -> visit f)
(func (test [x i32]) -> i32
  (let ([f handler (identity (pick x))])
    (visit f (begin (set! f (function visit twice)) 4))))
(func (same [x i32]) -> i32
  (let ([id icon (if x (options.id config) zero)])
    (+ (= id (wrap texture 7)) (* 2 (!= (wrap texture 0) id)))))
(expose "test" test)
(expose "same" same)`));
  // Evaluate the callback before evaluating an operand that changes it.
  assert.equal(e.test(0), 8);
  assert.equal(e.test(1), 5);
  assert.equal(e.same(0), 0);
  assert.equal(e.same(1), 3);

  const visitor = instantiate(build(`(layout expr [kind i32])
(layout number (sub expr) [n i32])
(sum-layout (expr e) (sealed expr.kind) [1 number])
(data literal number (row [n 42]))
(signature (visitor [node (@ expr)]) -> i32 (effects read))
(func (visit-expr [node (@ expr)]) -> i32
  (case-is node [(v number) (number.n v)]))
(func (apply [f visitor] [e (@ expr)]) -> i32 (visitor f e))
` + run('(apply (function visitor visit-expr) literal)')));
  assert.equal(visitor.run(0), 42);
  console.log('nominal rows, equality, joins, snapshots and a visitor agree');
}

// Even an exported macro only gets its caller's authority.
const lib = dir.replace('/', ' ') + ' resources';
const imports = `(import (${lib}))`;
function library() {
  writeFileSync(dir + '/resources.schwa', `(library (${lib})
  (layer 1)
  (export texture make-tex from-tex forge steal))
(handle texture i32)
(func (make-tex [n i32]) -> texture (wrap texture n))
(func (from-tex [t texture]) -> i32 (unwrap texture t))
(macro (forge n) (wrap texture n))
(macro (steal t) (unwrap texture t))
`);
}

function owner() {
  const e = instantiate(build(`(alias paint i32)
(alias icon texture)
(func (run [x paint]) -> i32
  (let ([t icon (make-tex x)]) (from-tex t)))
(expose "run" run)`, undefined, imports));
  assert.equal(e.run(-23), -23);
  console.log('aliases are transparent, the handle owner may convert');
}

function diagnostics() {
  let refused = 0;
  function reject(source, why, mode) {
    build(source, why, mode);
    refused++;
  }
  const badHandle = /S5004|wants (?:texture|sampler|i32)|texture and sampler/;
  const badFn = /S5004|wants (?:visit|other|i32)|visit and other/;
  const ready = handles + callbacks + fields;
  for (const expr of [
    '(from-tex (wrap texture x))', '(unwrap texture (make-tex x))',
    '(from-tex (forge x))', '(steal (make-tex x))',
  ]) reject(run(expr), /S5004/, imports);
  // Two declarations with the same spelling are still distinct.
  reject('(handle texture i32)\n' + run('(lib:from-tex (wrap texture x))'),
         badHandle, `(import (prefix (${lib}) lib:))`);
  reject('(alias copy texture)\n' + run('(from-tex (wrap copy x))'),
         /S5004/, imports);
  reject(`(host-func (foreign [t texture]) -> i32 "env" "foreign")
` + run('(foreign (make-tex x))'), /S5004/, imports);
  reject(`(func (pass [t texture]) -> texture t)
(expose "pass" pass)`, /S5004/, imports);
  for (const decl of [
    '(table slots funcref 1) (elem slots 0 make-tex)',
    '(elem-aside funcs make-tex)', '(signature (raw [t texture]))',
    '(host-var v texture "env" "v")',
  ]) reject(decl + '\n' + run('0'), /S5004/, imports);
  reject(run('(drop (ref.func make-tex)) 0'), /S5004/, imports);
  reject(run('(let ([t texture]) (from-tex t))'), /S5004/, imports);
  reject(run('(i32.add (make-tex x) 0)'), /wants i32, has texture/, imports);
  reject(`(func (read [p (@ texture)]) -> i32 (from-tex (^ p)))
(expose "read" read)`, /a place is of/, imports);
  for (const decl of ['(handle)', '(handle t)', '(handle (t) i32)'])
    reject(decl + '\n' + run('0'), /S5004/);
  for (const ty of ['f32', '(@ i32)', 'texture'])
    reject(handles + `(handle image ${ty})\n` + run('0'), /S5004/);

  for (const expr of [
    '(unwrap sampler (options.id config))', '(+ 1 (wrap texture 2))',
    '(unwrap texture x)', '(unwrap texture 0)',
    '(unwrap texture (wrap texture (wrap texture x)))',
    '(options.id config)', '(i32 (options.id config))',
    '(+ 1 (options.id config))', '(< (options.id config) (wrap texture x))',
    '(= (options.id config) (wrap sampler x))',
    '(!= (options.id config) x)', '(if (options.id config) 1 2)',
    '(let ([t texture x]) (unwrap texture t))',
    '(let ([t (wrap texture x)]) (set! t (wrap sampler x)) 0)',
    '(unwrap texture (if x (wrap texture x) (wrap sampler x)))',
  ]) reject(ready + run(expr), badHandle);

  // Matching Wasm types are insufficient at calls, joins and assignments.
  for (const expr of [
    '(not (options.op config))', '(visit (select 0 (options.op config) x) x)',
    '(visit 1 x)', '(visit x x)', '(visit (function other inc) x)',
    '(visit (wrap texture x) x)', '(function visit inc)',
    '(visit (wrap visit 1) x)', '(unwrap visit (function visit inc))',
    '(= (function visit inc) (function other inc))',
    '(let ([f (options.op config)]) (inc! f) (visit f x))',
    '(visit (if x (function visit inc) 1) x)',
    '(i32 (options.op config))', '(+ 1 (options.op config))',
    '(other (options.op config) x)',
    '(let ([f visit 0]) (visit f x))',
    '(let ([f (options.op config)]) (set! f (function other inc)) 0)',
    '(visit (if 1 (function visit inc) (function other twice)) x)',
    '(visit (select (function visit inc) (function other twice) x) x)',
  ]) reject(ready + run(expr), badFn);
  reject(ready + run('(visit (function visit inc 2) x)'),
         /it is \(function kind name\)/);
  reject(ready + `(func (lie) -> visit (function other inc))
` + run('(visit (lie) x)'), badFn);
  reject(ready + `(signature (draw [t texture]) -> i32 (effects))
(func (wrong [s sampler]) -> i32 1)
` + run('(draw (function draw wrong) (wrap texture x))'),
         /not of the kind draw|S5004/);

  for (const [ty, init] of [
    ['texture', '7'], ['texture', '(wrap sampler 7)'],
    ['visit', '1'], ['visit', '(function other inc)'],
    ['i32', '(function visit inc)'], ['i32', '(wrap texture 1)'],
  ]) {
    reject(ready + `(layout slot [v ${ty}])
(data invalid slot (row [v ${init}]))
` + run('0'), /S5001/);
  }
  for (const type of ['texture', 'visit']) {
    reject(ready + `(layout slot [v ${type}])
(buffer slots slot 4)
` + run('0'), /S5002/);
    reject(ready + `(func (use [t ${type}]) -> i32 0)
(expose "use" use)`, /S4000/);
  }
  reject(ready + `(func (leak) -> visit (options.op config))
(expose "leak" leak)`, /S4000/);
  reject(ready + run('(no-checks (visit (options.op config) x))'), /S4002/);
  for (const expr of [
    '(table.set table:functions 1 (ref.func inc)) 0',
    '(call_indirect table:functions visit 1 x)',
    '(memory.fill 16 0 4) 0', '(set! (options.op config) x) 0',
    '(unwrap texture (wrap texture (memory.size)))',
    '(place-of (options.op config))',
  ]) reject(ready + run(expr), /S4000/);
  reject(ready + '(table mine funcref 1)\n' + run('0'), /S4000/);

  // Check the actual writable slot in ordinary code, where set! is legal.
  reject(`(layout expr [k i32])
(layout number (sub expr) [n i32])
(func (replace [dst (@ (@ expr))] [e (@ expr)]) (set! (^ dst) e))
(func (bad [p (@ (@ number))] [e (@ expr)]) (replace p e))
(expose "bad" bad)`,
         /replace wants \(@ \(@ expr\)\), has \(@ \(@ number\)\)/, '');
  console.log(refused, 'nominal substitutions and boundary violations refused');
}

try {
  assert.ok(!args.includes('--positive') || !args.includes('--diagnostics'));
  library();
  if (!args.includes('--diagnostics')) {
    parity();
    identities();
    owner();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
