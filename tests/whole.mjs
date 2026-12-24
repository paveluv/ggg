// tests/whole.mjs - what a stop leaves whole (tests/whole.schwa):
//
//   node tests/whole.mjs out/whole.wasm [stops]
//
// A map, a vector, a table of names, an arena and the heap are worked on
// without end. Another thread stops the work after a time that is never the
// same, as ctrl-C stops a session's statement; and the same steps are
// taken where hardly any of the stack is left, so that it runs out in
// one or another of the functions that they call. After each stop the
// same instance must answer: all that was put is there, blocks that the
// heap gives are nobody's, and the work goes on.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { nodeMemory } from '../host/node/node.mjs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const stops = Number(process.argv[3] ?? 200);
const [mark] = WebAssembly.Module.customSections(module, 'interruptible');
const at = Number(new TextDecoder().decode(mark));
const memory = nodeMemory(module);
const word = new Int32Array(memory.buffer, at, 1);
const { exports: x } = new WebAssembly.Instance(module, {
  host: { memory, attention: (raised) => raised & 1 },
});

// The other thread: told to, it raises the word a little later. If that
// stops nothing, what this thread is in can't be stopped: it says so,
// and ends the test.
const told = new Int32Array(new SharedArrayBuffer(8));
const other = new Worker(`
  const { workerData: { buffer, at, told } } = require('node:worker_threads');
  const { writeSync } = require('node:fs');
  const word = new Int32Array(buffer, at, 1);
  Atomics.store(told, 1, 1);
  Atomics.notify(told, 1);
  for (;;) {
    Atomics.wait(told, 0, 0);
    const turn = Atomics.load(told, 0);
    if (turn > 0) {
      const till = performance.now() + Math.random() * 3;
      while (performance.now() < till);
      Atomics.or(word, 0, 1);
    }
    if (Atomics.wait(told, 0, turn, 10000) === 'timed-out') {
      writeSync(1, 'FAIL what goes on after a stop never ends\\n');
      process.kill(process.pid, 'SIGKILL');
    }
  }
`, { eval: true, workerData: { buffer: memory.buffer, at, told } });
Atomics.wait(told, 1, 0);
const tell = (n) => { Atomics.store(told, 0, n); Atomics.notify(told, 0); };

const wrong = ['', 'a key has not the value that was put',
               'the map counts its keys wrong',
               'the vector counts its elements wrong',
               'an element of the vector is not what was put',
               'the table counts its names wrong',
               'a name is not found by its number',
               'a block of the arena was written over'];
const failed = [];
function after(stopped, how) {
  let said;
  try {
    x.write_over();
    const what = x.look();
    said = wrong[what];
    x.go_on();
  } catch (e) { said = `what comes after it stops: ${e.message}`; }
  if (said) {
    failed.push(`${how} ${stopped}: ${said}`);
    return false;
  }
  return true;
}

let turn = 0;
x.begin();
for (let i = 0; i < stops; i++) {
  tell(++turn);
  let stopped;
  try { x.work(6000); } catch (e) { stopped = e; }
  Atomics.store(word, 0, 0);
  tell(-turn);
  if (!after(i, 'stop')) break;
}

// The stack: how many calls down a step still fits. Then each step is
// taken a few calls below that, and again one call higher each time that
// the stack runs out, until it is done. As V8 makes better code of the
// functions they take less of the stack: where a step fits at once, the
// next begins further down. A few calls of this file's come before, of
// another size, so that the stack doesn't always end at the same place.
tell(-(++turn));
x.begin();
let ran = 0;
const down = (more, calls) =>
  more ? down(more - 1, calls) + 1 : x.step_under(calls);
const fits = (calls, more = 0) => {
  try { down(more, calls); return true; } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    ran++;
    return false;
  }
};
let [low, high] = [0, 1 << 20];
while (high - low > 1) {
  const middle = (low + high) >> 1;
  if (fits(middle)) low = middle; else high = middle;
  x.go_on();
}
steps: for (let i = 0; i < stops * 4; i++) {
  if (i % 100 === 0) tell(-(++turn));
  let calls = low + 3;
  for (; !fits(calls, i % 16); calls--) {
    if (!after(ran, 'the stack ran out')) break steps;
  }
  low = calls === low + 3 ? low + 100 : calls;
}
await other.terminate();
if (failed.length) {
  console.log(failed.map((said) => `FAIL ${said}`).join('\n'));
  process.exit(1);
}
console.log(`${stops} stops from another thread and ${ran} by a stack that `
            + 'ran out leave the heap whole, and a map, a vector, a table '
            + 'of names and an arena');
