// tests/stops.mjs - a module that is interruptible (tests/stops.schwa)
// is stopped, made to wait, and left to finish:
//
//   node tests/stops.mjs out/stops.wasm
//
// The module says where the word is that it looks at, in a section of
// its own. While the word is 0 it asks nothing of the host. Raised, the
// word is taken by the code, which gives the host its bits and goes on
// or is stopped as the host answers: here bit 1 is to stop, and bit 2
// to be looked in on. Every kind of code that goes round is stopped,
// by a trap, and the instance is called again after each. What ends
// answers the same however often another thread raises the word, and
// also where the host answers with a promise, which lets the host's
// own work go on while the code waits. And a loop that this thread is
// in is stopped from another. A library that is uninterruptible finishes
// what it began before it is stopped, unless the word's top bit is up.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { nodeMemory } from '../host/node/node.mjs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };

const [mark] = WebAssembly.Module.customSections(module, 'interruptible');
if (!mark) fail('the module has no section "interruptible"');
const at = Number(new TextDecoder().decode(mark));
const memory = nodeMemory(module);
const word = new Int32Array(memory.buffer, at, 1);

let asked = 0, bits = 0;
const attention = (raised) => { asked++; bits |= raised; return raised & 1; };
const { exports: x } = new WebAssembly.Instance(module, {
  host: { memory, attention },
});

// what ends, with the word down: the host is never asked
const ends = [['sum_to', 100000, 4999950000n], ['valued', 1000, 2000],
              ['leaves', 20, 6765], ['first_over', 1000000, 1001]];
for (const [name, n, answer] of ends) {
  if (x[name](n) !== answer) fail(`${name}(${n}) is ${x[name](n)}`);
}
if (asked !== 0) fail(`the host was asked ${asked} times with the word down`);

// raised once, it is taken: the host is asked once, with what was
// raised, and the answer is the same
for (const [name, n, answer] of ends) {
  asked = bits = 0;
  Atomics.store(word, 0, 6);
  if (x[name](n) !== answer) fail(`${name}(${n}) is ${x[name](n)}, asked`);
  if (asked !== 1 || bits !== 6 || Atomics.load(word, 0) !== 0) {
    fail(`${name} asked ${asked} times with ${bits}`);
  }
}

// what would never end is stopped, and the instance goes on
const spins = ['spin_loop', 'spin_nested', 'spin_valued', 'spin_tail',
               'spin_ping', 'spin_tree', 'spin_by_place', 'spin_caught',
               'spin_written', 'spin_written_plain'];
for (const name of spins) {
  asked = 0;
  Atomics.store(word, 0, 1);
  let stopped;
  try { x[name](0); } catch (e) { stopped = e; }
  if (!(stopped instanceof WebAssembly.RuntimeError)) {
    fail(`${name} was not stopped: ${stopped}`);
  }
  if (asked !== 1) fail(`${name} asked ${asked} times`);
  if (x.leaves(15) !== 610) fail(`after ${name}, the instance is not well`);
}

// what an uninterruptible library began is finished before the stop, and
// the host is asked once; with the top bit up, it is stopped there
for (const [name, n] of [['spin_after_loop', 1000],
                         ['spin_after_calls', 15]]) {
  for (const [raised, more] of [[1, 1], [1 | 1 << 31, 0]]) {
    const before = x.throughs();
    asked = bits = 0;
    Atomics.store(word, 0, raised);
    let stopped;
    try { x[name](n); } catch (e) { stopped = e; }
    if (!(stopped instanceof WebAssembly.RuntimeError)) {
      fail(`${name} was not stopped: ${stopped}`);
    }
    if (asked !== 1 || bits !== raised) {
      fail(`${name} asked ${asked} times with ${bits}`);
    }
    if (x.throughs() - before !== more) {
      fail(`${name} with ${raised} raised finished ${x.throughs() - before}`);
    }
  }
}

// another thread, which raises a bit of the word every fifth of a
// millisecond while it is told to, or bit 1 once, 30 ms on
const told = new Int32Array(new SharedArrayBuffer(8));
const other = new Worker(`
  const { parentPort, workerData: { buffer, at, told } } =
    require('node:worker_threads');
  const word = new Int32Array(buffer, at, 1);
  parentPort.postMessage('up');
  for (;;) {
    Atomics.wait(told, 1, 0, 0.2);
    const what = Atomics.load(told, 0);
    if (what === 2) Atomics.or(word, 0, 2);
    if (what === 1) {
      Atomics.wait(told, 1, 0, 30);
      Atomics.or(word, 0, 1);
      Atomics.store(told, 0, 0);
    }
  }
`, { eval: true, workerData: { buffer: memory.buffer, at, told } });
await new Promise((up) => other.once('message', up));

// looked in on again and again, wherever it is: the same answers
const long = [['sum_to', 30000000, 449999985000000n], ['leaves', 32, 2178309]];
Atomics.store(told, 0, 2);
for (const [name, n, answer] of long) {
  asked = 0;
  if (x[name](n) !== answer) fail(`${name}(${n}) is ${x[name](n)}, asked`);
  if (asked < 5) fail(`${name} was looked in on only ${asked} times`);
}

// made to wait: the host answers with a promise, and its own work goes
// on while the function waits for it
if (typeof WebAssembly.promising === 'function') {
  let waits = 0, between = 0;
  const { exports: waiting } = new WebAssembly.Instance(module, {
    host: { memory, attention: new WebAssembly.Suspending(() => {
      waits++;
      return new Promise((go) => setImmediate(() => { between++; go(0); }));
    }) },
  });
  const sum = await WebAssembly.promising(waiting.sum_to)(30000000);
  if (sum !== 449999985000000n) fail(`what waited answers ${sum}`);
  if (waits < 5 || between !== waits) {
    fail(`it waited ${waits} times, and the host had ${between} turns`);
  }
}
Atomics.store(told, 0, 0);

// stopped from another thread, while this one is in a loop
asked = 0;
Atomics.store(word, 0, 0);
Atomics.store(told, 0, 1);
let stopped;
try { x.spin_loop(); } catch (e) { stopped = e; }
if (!(stopped instanceof WebAssembly.RuntimeError)) {
  fail(`a loop was not stopped from another thread: ${stopped}`);
}
await other.terminate();
console.log(`a module that is interruptible is stopped in ${spins.length}`
  + ` kinds of code that go round, made to wait, and left to finish`);
