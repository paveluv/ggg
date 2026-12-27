// node tests/release-parity.mjs [compiler.wasm]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { build, cleanup, dir, instantiate, run } from './checked-build.mjs';

const make = `(layout point [x i32])
(layout box [child (@own point)])
(func (make [x i32]) -> (@own box)
  (let ([p (new-owned point [x x])])
    (new-owned box [child p])))
`;

const direct = make + `(func (read-x [b (@ box)]) -> i32 (effects read)
  (point.x (box.child b)))
(func (run [x i32]) -> i32
  (with-owned ([b (make x)]) (read-x b)))
(expose "run" run)`;

const shared = make + `(tag (lost))
(func (read-x [b (@ box)] [fail i32]) -> i32 (effects read throw)
  (when fail (throw lost))
  (point.x (box.child b)))
(func (dispose [b (@own box)]) (free! b))
(func (run [x i32] [fail i32]) -> i32
  (with-cleanup ([b (make x) dispose]) (read-x b fail)))
(expose "run" run)`;

// Assemble the hand-written allocator and the chosen caller together.
function reference(name) {
  const file = part =>
    readFileSync('tests/reference-release-' + part + '.wat', 'utf8');
  const wat = dir + '/' + name + '.wat', wasm = dir + '/' + name + '.wasm';
  const include = '  ;; Include reference-release-heap.wat here.';
  writeFileSync(wat, file(name).replace(include, () => file('heap')));
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "${wat}" "${wasm}")`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  return readFileSync(wasm);
}

function exercise(bytes, mayThrow) {
  const e = instantiate(bytes);
  const view = new DataView(e.memory.buffer);
  // Consuming both nodes should leave a single maximal free interval,
  // including when the caller rethrows. Exceed the heap many times.
  function assertFree() {
    assert.equal(view.getInt32(20, true), 32);
    assert.equal(view.getInt32(32, true), 65536);
    assert.equal(view.getInt32(36, true), 0);
  }
  for (let i = 0; i < 12000; i++) {
    const x = Math.imul(i, 0x9e3779b9);
    assert.equal(e.run(x, 0), x);
    assertFree();
    if (mayThrow) {
      assert.throws(() => e.run(x, 1), WebAssembly.Exception);
      assertFree();
    }
  }
}

try {
  for (const [name, source] of [['shared', shared], ['direct', direct]]) {
    const target = reference(name);
    const checked = build(source);
    assert.deepEqual(checked, target);
    exercise(checked, name === 'shared');
    console.log(name, 'release matches complete WAT,', target.length, 'bytes');
  }
} finally {
  cleanup();
}
