// Runs a module's tests under Node:
//
//   node tools/test.mjs out/NAME.wasm [--times]
//
// Every export named "test:..." is a
// function that returns 0, or what its first check that failed says, a
// string: "line 12: (= n 3)". A check of a comparison of two numbers
// leaves them too, in the module's globals check:a and check:b, as bits
// of an i64, and check:type says which type they were: 1 to 4 for i32,
// i64, f32 and f64 (an f32 is made an f64 first), and 8 more of a
// (check-near a b eps), whose numbers are a and b. Every export named
// "trap:..." is a function that must trap. The host is Node's
// (host/node/node.mjs): files and a log are real, and what would draw
// does nothing.
//
// What a module exports as "heap-check" is called after each test that
// passed: in a build with checks it looks at every block of the heap
// (ggg/heap.schwa), and what it finds is that test's doing. Most of what
// it finds it mends, and the tests that follow are looked at too.
//
// A test that takes over a second is said with its time, and with --times
// each is, the slowest first, after what failed.
import { failure, moduleOf, nodeInstance } from '../host/node/node.mjs';

const words = process.argv.slice(2);
const times = words.includes('--times');
const path = words.find((word) => word !== '--times') ?? 'out/tests.wasm';
const module = await moduleOf(path).catch((e) => {
  console.error(e.message);
  process.exit(66);
});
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
        // an address past 2 GB comes as a number below 0
        const from = at >>> 0;
        new Uint8Array(exports.memory.buffer)
          .copyWithin(to >>> 0, from, from + bytes);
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
// What a check that failed says, and the numbers it compared. A module
// that wrote over its own strings may return a place that has none: that
// is said, and the tests after it are run.
function said(at) {
  const memory = exports.memory.buffer;
  const room = memory.byteLength - 4 - at;
  const length = room < 0 || at % 4 ? Infinity
    : new Uint32Array(memory, at, 1)[0];
  if (length > room) {
    return `it returned ${at}, where the module has no string`;
  }
  let text = new TextDecoder().decode(new Uint8Array(memory, at + 4, length));
  const kept = exports['check:type']?.value ?? 0;
  const type = kept & 7;
  if (type) {
    const [a, b] = [exports['check:a'].value, exports['check:b'].value]
      .map(bits => type === 1 ? BigInt.asIntN(32, bits)
           : type === 2 ? bits
           : new Float64Array(new BigInt64Array([bits]).buffer)[0]);
    const [x, y] = [a, b].map(n => type === 3 ? ofF32(n) : n);
    // the difference is of what a test worked out from what it should be:
    // below 0 it is too small
    text += kept & 8
      ? `: ${x} is ${short(a - b)} from ${y}`
      : ` does not hold of ${x} and ${y}`;
  }
  return text;
}

// An f32 in as few digits as tell it from the others: 0.1, where the f64
// that it is made has 17.
function ofF32(x) {
  for (let digits = 1; digits < 9; digits++) {
    const said = +x.toPrecision(digits);
    if (Math.fround(said) === x) return said;
  }
  return x;
}

// A difference in as few digits as tell it, with its sign.
function short(by) {
  const digits = typeof by === 'bigint' ? `${by}` : `${+by.toPrecision(4)}`;
  return by > 0 ? `+${digits}` : digits;
}

// Where the frame's memory is taken up to, and where it begins
// (ggg/base.schwa), of a module that uses it. Each test begins with it as
// the first does, whatever the one before took of it or trapped in. What
// is taken back is filled as frame-back! fills it in a build with checks,
// where the next frame looks for what was written after; the frame has
// two memories there, and may be in the other.
const top = exports['check:frame'], from = exports['check:frame-from'];
const begun = top?.value, first = from?.value;

function frameBack() {
  if (!top) return;
  const to = from?.value === first ? begun : from.value;
  new Uint8Array(exports.memory.buffer)
    .fill(0x7f, to >>> 0, Math.max(to >>> 0, top.value >>> 0));
  top.value = to;
}

let failed = 0, ran = 0;
const took = [];
let look = exports['heap-check'];

// Looks until nothing is found, after a test that failed: what else it
// did is no other test's. What is found time and again is not mended.
function again() {
  for (let k = 0; look && k < 100; k++) {
    try { return look(); } catch { /* it is that test's */ }
  }
  look = undefined;
}

for (const [name, f] of Object.entries(exports)) {
  const trap = name.startsWith('trap:');
  if (!trap && !name.startsWith('test:')) continue;
  ran++;
  frameBack();
  let result;
  // what a test that must trap says as it stops is no news
  const log = console.log;
  if (trap) console.log = () => {};
  if (exports['check:type']) exports['check:type'].value = 0;
  const began = performance.now();
  try {
    result = f();
    if (trap) result = 'it returned, and should have trapped';
    if (result === 0) look?.();
  } catch (e) {
    // a trap is a RuntimeError; what the module threw and nothing in it
    // caught is an Exception, which is never what a test is for. A trap
    // says which functions it was in: in a module that checks itself the
    // first of them is named for the mistake
    result = trap && e instanceof WebAssembly.RuntimeError ? 0
      : failure(e)?.join('\n') ?? String(e);
  }
  took.push([name, performance.now() - began]);
  console.log = log;
  if (result !== 0) {
    failed++;
    again();
    console.log(`FAIL ${name.slice(5)}: ` +
                (typeof result === 'number' ? said(result) : result));
  }
}
took.sort((a, b) => b[1] - a[1]);
for (const [name, ms] of took) {
  if (times || ms >= 1000) {
    console.log(`${(ms / 1000).toFixed(3).padStart(9)} s  ` +
                name.slice(5));
  }
}
console.log(`${ran - failed} of ${ran} tests pass (${path})`);
process.exit(failed ? 1 : 0);
