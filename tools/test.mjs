// Runs a module's tests under Node: every export named "test:..." is a
// function that returns 0, or its first check that failed (which one it
// is, counted from 1, and above those 12 bits the line it is on),
// and every one named "trap:..." is a function that must trap. The host
// is Node's (host/node/node.mjs): files and a log are real, and what would
// draw does nothing.
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const path = process.argv[2] ?? 'out/tests.wasm';
const module = await WebAssembly.compile(readFileSync(path));
// What the tests ask of a host that the stack's own doesn't have: a
// thing of the host's to hold and hand back, an error of the host's to
// catch, and the module's own tag thrown at it from outside.
// a table and a memory that the host made, for a module that asks
const table = new WebAssembly.Table({ element: 'anyfunc', initial: 4,
                                      maximum: 8 });
const lent = new WebAssembly.Memory({ initial: 1, maximum: 2 });
// the clock, which a test may set, and is the host's until it does
let clock = null;
const exports = nodeInstance(module, [], undefined, {
  host: { now: () => clock ?? performance.timeOrigin + performance.now() },
  // what a module says is to be heard comes to its own sound side: here
  // one instance is both (ggg/sound.schwa)
  sound: {
    send(at, bytes) {
      const to = exports['sound-room']?.(bytes);
      if (to) {
        new Uint8Array(exports.memory.buffer).copyWithin(to, at, at + bytes);
      }
    },
  },
  test: {
    table,
    call: (place, x) => table.get(place)(x),
    memory: lent,
    lent: (at) => new Uint8Array(lent.buffer)[at],
    // makes a module of bytes in the tests' memory, and calls its "f"
    run(at, n, x) {
      const bytes = new Uint8Array(exports.memory.buffer, at, n).slice();
      const made = new WebAssembly.Instance(new WebAssembly.Module(bytes));
      return made.exports.f(x);
    },
    lend(at, byte) { new Uint8Array(lent.buffer)[at] = byte; },
    box: (n) => ({ n }),
    unbox: (box) => box.n,
    throw(n) { throw new Error('x'.repeat(n)); },
    length: (error) => error.message.length,
    raise(n) { throw new WebAssembly.Exception(exports['too-big'], [n, 100]); },
    // a number that the host chose, and a global that both set
    chosen: 40,
    shared: new WebAssembly.Global({ value: 'i32', mutable: true }, 7),
    // what the module's own global is, read from outside
    counted: () => exports.counted.value,
    // the clock says this from now on, in milliseconds
    clock(ms) { clock = ms; },
  },
});
let failed = 0, ran = 0;
for (const [name, f] of Object.entries(exports)) {
  const trap = name.startsWith('trap:');
  if (!trap && !name.startsWith('test:')) continue;
  ran++;
  let result;
  // what a test that must trap says as it stops is no news
  const log = console.log;
  if (trap) console.log = () => {};
  try {
    result = f();
    if (trap) result = 'it returned, and should have trapped';
  } catch (e) {
    // a trap is a RuntimeError; what the module threw and nothing in it
    // caught is an Exception, which is never what a test is for
    result = trap && e instanceof WebAssembly.RuntimeError ? 0
      : e instanceof WebAssembly.Exception ? 'it threw, and nothing caught it'
      : String(e);
  }
  console.log = log;
  if (result !== 0) {
    failed++;
    const line = typeof result === 'number' && result >>> 12;
    console.log(`FAIL ${name.slice(5)}: ` +
                (typeof result !== 'number' ? result
                 : (line ? `line ${line}, ` : '') +
                   `check ${result & 4095}`));
  }
}
console.log(`${ran - failed} of ${ran} tests pass (${path})`);
process.exit(failed ? 1 : 0);
