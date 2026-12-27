// node tests/turntable.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { args, build, cleanup, compile, dir, instantiate }
  from './checked-build.mjs';

const source = 'examples/turntable.schwa';
const text = readFileSync(source, 'utf8');
const client = text.slice(text.indexOf('(buffer movie '));
const use = '(checked) (import (examples lib timeline))';
const motion = '(viewpoint! camera turns)';
const faster = '(viewpoint! camera (/ (* time 2.0) 3.0))';

function film(e, position) {
  for (let i = 0; i < 60; i++) assert.equal(e.heading(i), position(i));
}

function render() {
  const original = instantiate(compile(source));
  assert.equal(original.turntable(), 60);
  film(original, i => i * 6);
  assert.throws(() => original.heading(60), /unreachable/);

  // Edit only the camera. Two turns in three seconds instead of one.
  const changed = client.replace(motion, faster);
  const edit = instantiate(build(changed, undefined, use));
  assert.equal(edit.turntable(), 60);
  film(edit, i => i * 12);
}

function variants() {
  const before = client.replace(motion,
    '(when (= frame 3) (return frame)) ' + motion);
  const partial = instantiate(build(before, undefined, use));
  assert.equal(partial.turntable(), 3);
  film(partial, i => i < 3 ? i * 6 : 0);

  // A different library with the same interface calls both helpers.
  const name = '(' + dir.replace('/', ' ') + ' alternate)';
  const library = readFileSync('examples/lib/timeline.schwa', 'utf8');
  writeFileSync(dir + '/alternate.schwa',
    library.replace('(examples lib timeline)', name)
           .replaceAll('(func inline', '(func'));
  const alternate = use.replace('(examples lib timeline)', name);
  const e = instantiate(build(client, undefined, alternate));
  assert.equal(e.turntable(), 60);
  film(e, i => i * 6);
}

function interrupt() {
  // Stop inside the client, after moving the camera but before the
  // library publishes the frame. The enclosing caller must see its
  // own world again on both ordinary and early returns.
  const body = client.replace('(turntable)', '(turntable [stop i32])')
    .replace(motion, `
    (unless (and (= (clip-word) 0) (= (origin-x) 0.0) (= (origin-y) 0.0)
                 (= (sample camera 0) 0))
      (unreachable))
    (if (< stop 0) ${motion} ${faster})
    (when (= frame stop) (return (sample camera 0)))`);
  const e = instantiate(build(body + `
(func (render [stop i32]) -> i32
  (with-world (37 3.5 -2.5)
    (let ([done (turntable stop)])
      (unless (and (= (clip-word) 37) (= (origin-x) 3.5) (= (origin-y) -2.5))
        (unreachable))
      done)))
(expose "render" render)`, undefined,
    '(checked) (import (examples lib timeline) (examples lib drawing))'));

  assert.equal(e.render(-1), 60);
  // Returning the scalar heading is legal. Leaking even the interrupted
  // frame would exhaust the arena over these calls.
  for (let i = 0; i < 17000; i++) assert.equal(e.render(3), 36);
  film(e, i => i * (i < 3 ? 12 : 6));
  assert.equal(e.render(60), 60);
  film(e, i => i * 12);
}

function diagnostics() {
  for (const value of ['camera', '(slice-at camera 0)']) {
    const leak = `(when (= frame 3) (return ${value})) ${motion}`;
    build(client.replace(motion, leak), /S4000: checked code needs a scalar/,
          use);
  }
}

try {
  if (!args.includes('--diagnostics')) {
    render();
    variants();
    interrupt();
  }
  if (!args.includes('--positive')) diagnostics();
  console.log('checked turntable, motion edit, interrupted frames and scope');
} finally {
  cleanup();
}
