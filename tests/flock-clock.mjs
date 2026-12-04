// Drive the app entry points and record the GPU dispatches. Rendering
// at different refresh rates should issue the same flight steps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
function clock() {
  const ticks = [];
  let rule, drawn;
  const app = nodeInstance(module, [], undefined, { gpu: {
    write(buffer, offset, from) { rule = from; },
    compute(shader, w, h) {
      // Watching runs once per tick on a 1 x 1 grid.
      if (w !== 1 || h !== 1) return;
      const words = new Int32Array(app.memory.buffer, rule, 4);
      const times = new Float32Array(app.memory.buffer, rule + 16, 2);
      ticks.push([...words.slice(0, 3), ...times]);
    },
    draw(shader, count) { drawn = count; },
  } });
  app.init();
  app.resize(960, 640, 1);
  return { app, ticks, drawn: () => drawn };
}

let reference;
for (const hz of [30, 60, 120]) {
  const { app, ticks } = clock();
  for (let frame = 0; frame <= hz; frame++) app.frame(frame * 1000 / hz);
  assert.equal(ticks.length, 60);
  assert.equal(ticks[0][3], Math.fround(1 / 60));
  assert.equal(ticks[0][4], 0);
  assert.ok(Math.abs(ticks[59][4] - 59 / 60) < 1e-6);
  if (reference) assert.deepEqual(ticks, reference);
  reference = ticks;
}

const { app, ticks, drawn } = clock();
app.frame(0);
app.key(3, 0);                         // double the flock
app.frame(8);                           // the birds have yet to move
assert.equal(drawn(), 4096 + 8);
app.frame(17);
assert.deepEqual(ticks[0].slice(0, 2), [8192, 4096]);
assert.equal(drawn(), 8192 + 8);
app.frame(1017);                        // long pause, two catch-up ticks
assert.equal(ticks.length, 3);
assert.deepEqual(ticks[1].slice(0, 2), [8192, 8192]);
assert.equal(ticks[2][4], Math.fround(2 / 60));
console.log('Boids issues the same flight ticks at 30, 60 and 120 Hz');
