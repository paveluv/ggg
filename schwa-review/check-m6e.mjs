// Run from the root after building out/schwac.wasm.
// Compare ordinary stream calls with the proposed, hand-written lowering.
// No checked ownership or existential implementation is assumed here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  args, bodies, build, cleanup, compile, dir, instantiate, run,
} from '../tests/checked-build.mjs';

function exercise(module, a, b) {
  const e = instantiate(module);
  const data = new DataView(e.memory.buffer);
  const word = p => data.getInt32(p, true);
  assert.deepEqual([e.below(), e.who(), e.prefix(), e.tcp()],
                   [12, 24, 80, 176]);

  // Fresh zeroed space, with a sentinel immediately after each record.
  for (const p of [a + 84, b + 88]) data.setInt32(p, -1, true);
  e.first(a);
  e.second(b);
  assert.deepEqual([word(a + 8), word(b + 8)], [84, 88]);
  assert.deepEqual([e.turn(a), e.turn(b), e.turn(a)], [41, 42, 42]);
  assert.deepEqual([word(a + 80), word(b + 80), word(b + 84)], [42, 20, 22]);
  e.end(b);
  assert.deepEqual([word(a + 80), word(b + 80), word(b + 84)], [42, 0, 0]);
  e.end(a);
  assert.deepEqual([word(a + 80), word(a + 84), word(b + 88)], [0, -1, -1]);
  return Buffer.from(e.memory.buffer);
}

// Snapshot the function first when evaluating the argument changes it.
function snapshot() {
  const bytes = build(`(layout box [op i32])
(buffer cell box 1)
(signature (step [b (@ box)]) -> i32)
(func (old [b (@ box)]) -> i32 41)
(func (next [b (@ box)]) -> i32 99)
(func (test [p (@ box)]) -> i32
  (set! (box.op p) (function step old))
  (step (box.op p) (begin (set! (box.op p) (function step next)) p)))
(func (run) -> i32 (test cell))
(expose "run" run)`, undefined, '');
  assert.equal(instantiate(bytes).run(), 41);
}

try {
  snapshot();
  const actual = compile('schwa-review/m6e-model.schwa');
  const output = dir + '/target.wasm';
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "schwa-review/m6e-target.wat" "${output}")`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const target = readFileSync(output);
  if (args.includes('--require-match')) assert.deepEqual(actual, target);
  const old = bodies(actual), goal = bodies(target);
  const dispatch = [6, 7]; // turn and ending
  assert.equal(old.length, goal.length);
  for (let i = 0; i < goal.length; i++) {
    if (!dispatch.includes(i)) assert.deepEqual(old[i], goal[i]);
  }
  // Zero locals, two local.get 0, one i32.load, one call_indirect, end.
  for (const [sig, i] of dispatch.entries()) {
    assert.deepEqual([...goal[i]],
      [0, 32, 0, 32, 0, 40, 2, 4 * sig, 17, sig, 0, 11]);
  }
  const delta = dispatch.reduce((n, i) => n + old[i].length - goal[i].length,
                                0);
  assert.equal(actual.length - target.length, delta);
  for (const [a, b] of [[16, 112], [464, 256], [4096, 61440]]) {
    assert.deepEqual(exercise(actual, a, b), exercise(target, a, b));
  }
  const sizes = bs => dispatch.map(i => bs[i].length).join('/');
  console.log('Stream prefix 80, TCP 176. Both callbacks and memory agree.');
  console.log('Turn/ending bodies, current', sizes(old), 'WAT', sizes(goal));
  console.log('Module bytes, current', actual.length, 'WAT', target.length);
} finally {
  cleanup();
}
