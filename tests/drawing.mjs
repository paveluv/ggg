// node tests/drawing.mjs [compiler.wasm]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  assemble, bodies, build, cleanup, compile, dir, instantiate,
} from './checked-build.mjs';

// The single-word experiment uses ordinary linear handles. The
// library owns the only restore and the binding is hygienic.
const lib = id => '(' + dir.replace('/', ' ') + ' ' + id + ')';
function library(id, names, source) {
  const head = `(library ${lib(id)} (checked) (export ${names}))`;
  writeFileSync(dir + '/' + id + '.schwa', head + '\n' + source);
  return `(checked) (import ${lib(id)})`;
}
const word = `
(var clip i32 17)
(handle saved i32 (linear))
(func (push! [n i32]) -> saved (effects read write)
  (let ([old clip]) (set! clip n) (wrap saved old)))
(func (pop! [s saved]) (effects write)
  (set! clip (unwrap saved s)))
(func (read-clip) -> i32 (effects read) clip)
(macro (with-clip n body ...)
  (with-cleanup ([top (push! n) pop!]) body ...))
`;
function single() {
  const use = library('word', 'with-clip read-clip', word);
  const bytes = build(`
(func (run [top i32]) -> i32
  (with-clip 2
    (with-clip top (return (read-clip)))))
(expose "run" run)
(func (read) -> i32 (read-clip))
(expose "read" read)`, undefined, use);
  const e = instantiate(bytes);
  assert.equal(e.run(42), 42);
  assert.equal(e.read(), 17);
  const sizes = bodies(bytes).map(b => b.length);
  console.log('private linear word', bytes.length, sizes);
}

const use = '(checked) (import (examples lib drawing))';

function parity() {
  const bytes = compile('examples/drawing.schwa');
  assert.deepEqual(bytes, assemble('drawing'));
  const e = instantiate(bytes);
  for (const [bits, x, y] of [[5, -0.5, 9], [-15, 10, 1.5], [7, 3, 4]]) {
    assert.equal(e.draw(bits, x, y), bits + x * y);
    assert.equal(e.sample(), 0);
  }
  console.log('drawing matches complete WAT,', bytes.length, 'bytes');
}

function transfers() {
  const bytes = build(`
(tag (lost [n i32]))
(func (state) -> i32 (effects read)
  (+ (* 100 (clip-word)) (* 10 (i32 (origin-x))) (i32 (origin-y))))
(func (after [n i32]) -> i32 (effects read)
  (+ n (* 1000 (state))))
(func (raise!) (effects throw)
  (throw lost 9))
(func (inner [how i32]) -> i32
  (with-world (4 5.0 6.0)
    (with-world (7 8.0 9.0)
      (when (= how 1) (return (state)))
      (when (= how 2) (throw lost (state)))
      (when (= how 3) (return_call after (state)))
      (when (= how 4) (raise!))
      (state))))
;; Only the callee can throw here. Its effect bound requires a handler
;; even when none of the direct operations has a throw instruction.
(func (forward)
  (with-world (7 8.0 9.0) (raise!)))
(func (run [how i32]) -> i32
  (with-world (1 2.0 3.0)
    (try
      (begin
        (when (= how 5) (forward))
        (let ([value (inner how)])
          (unless (= (state) 123) (unreachable))
          value))
      (catch (lost n) (after n)))))
(func (looping) -> i32
  (with-world (1 2.0 3.0)
    (let ([i 0])
      (while (< i 8)
        (unless (= (state) 123) (unreachable))
        (with-world (4 5.0 6.0)
          (inc! i)
          (when (< i 3) (continue))
          (break)))
      (unless (= i 3) (unreachable))
      (with-world (4 5.0 6.0)
        (let ([before
                (block done
                  (with-world (7 8.0 9.0)
                    (br done (state))))])
          (+ before (* 1000 (state))))))))
;; Read operands exactly once in the old world, with caller bindings
;; named like the library globals, parameters and hidden saved values.
(func (shadow [clip i32] [ox f32] [oy f32] [saved i32]) -> i32
  (with-world (clip ox oy)
    (let ([k 0])
      (with-world ((begin (inc! k) (+ k saved))
                   (begin (inc! k) (f32 (+ k (clip-word))))
                   (begin (inc! k) (+ (f32 k) (origin-x))))
        (state)))))
(expose "state" state)
(expose "run" run)
(expose "looping" looping)
(expose "shadow" shadow)`, undefined, use);
  const e = instantiate(bytes);
  const expected = [789, 789, 123789, 123789, 123009, 123009];
  for (const [how, n] of expected.entries()) {
    assert.equal(e.run(how), n);
    assert.equal(e.state(), 0);
  }
  assert.equal(e.looping(), 456789);
  assert.equal(e.shadow(1, 2, 3, 6), 735);
  assert.equal(e.state(), 0);
}

function boundaries() {
  const main = body => `(func (test) -> i32 ${body})
(expose "test" test)`;
  // The one-word prototype must not leak its representation or allow
  // consumption by the body while cleanup still owns the obligation.
  for (const name of ['clip', 'saved', 'push!', 'pop!']) {
    build(main(0), /S4000/, library('word', name, word));
  }
  for (const wrong of [
    '(let ([t (push! 1)]) (pop! t) (pop! t))',
    '(with-cleanup ([a (push! 1) pop!] [b (push! 2) pop!]) (pop! a))',
  ]) {
    const source = word + `(func (bad) ${wrong})`;
    build(main(0), /S6005/, library('word', 'with-clip', source));
  }

  for (const body of [
    'clip', '(enter! 1 0.0 0.0) 1', '(with-world (1 0.0 0.0) saved)',
    '(with-world (1 0.0 0.0) (pop! 0) 1)',
    '(frame-scope (begin (set! clip 0)) 1)',
  ]) build(main(body), /S4000/, use);
  build(main('(effects read) (with-world (1 0.0 0.0) 1)'), /S6003/, use);
  build(main('(effects write) (with-world (1 0.0 0.0) 1)'), /S6003/, use);
  build(main('(effects) (clip-word)'), /S6003/, use);
  build('(var x i32 0)\n' + main(0), /S4000/);
  for (const value of ['(+ 1 2)', '0.5']) {
    build(main(0), /S4000/, library('bad', 'read',
      `(var x i32 ${value}) (func (read) -> i32 x)`));
  }
  const hide = library('unsafe', 'load', '(macro (load) (i32.load 0))');
  build(main('(load)'), /S4000/, hide);
  for (const targets of ['()', '(x x)', '(bad)', 'x', '((x))']) {
    build(main(0), /S6002/, library('bad', 'read',
      `(var x i32 0)
(func (read) -> i32 (with-saved ${targets} 42))`));
  }
  build(main('(let ([x 1]) (with-saved (x) x))'), /S6002/);
  build(main('(with-saved (clip) 1)'), /S6002/, use);
  build(main(0), /S6002/, library('bad', 'read', `
(var x i32 0)
(func (read [x i32]) -> i32 (with-saved (x) x))`));
}

function wide() {
  const globals = library('wide', 'run', `
(var wide i64 17)
(var real f64 12.0)
(func (run) -> i32 (effects read write)
  (with-saved (wide real)
    (set! wide 0)
    (set! real 0.0))
  (+ (i32 wide) (i32 real)))`);
  const bytes = build(`
(func (test) -> i32 (run))
(expose "test" test)`, undefined, globals);
  assert.equal(instantiate(bytes).test(), 29);
}

function ordinary() {
  const bytes = build(`
(var g i32 7)
(var h f64 3.0)
(tag (stop [reason i32]))
(func (run) -> i32
  (try
    (with-saved (g h)
      (set! g 5)
      (set! h 1.0)
      (throw stop (+ g (i32 h))))
    (catch (stop n) (+ (* 100 g) (* 10 (i32 h)) n))))
(expose "run" run)`, undefined, '');
  assert.equal(instantiate(bytes).run(), 736);
  build(`(var x i32 0)
(func (bad [n i32])
  (block out (with-saved (x) (br_if out n))))
(expose "bad" bad)`, /S6002/, '');
  build(`(macro (checked) (frame-scope (begin (nop)) 1))
(func (x) -> i32 (checked))
(expose "x" x)`, /S6002/, '');
  build(`(func (x) (with-saved (clip-bits) (nop)))
(expose "x" x)`, /S6002/, '(import (ggg record))');
}

try {
  single();
  parity();
  transfers();
  wide();
  ordinary();
  boundaries();
  console.log('drawing exits, effect bounds, hygiene and privacy agree');
} finally {
  cleanup();
}
