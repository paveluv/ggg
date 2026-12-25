// tests/borrowed.mjs - holds a call that is written out to what its
// body costs, and a let's variable that is another's name to nothing,
// and so the name of a walk with its step in its head
// (tests/compile.sh runs this, of the module that both compilers made
// of tests/compile/borrowed.schwa):
//
//   node tests/borrowed.mjs out/compile-borrowed.wasm
//
// Every function that the module exposes as NAME-by-hand says without a
// call, or without the name, what NAME says with one, and the two must
// be the same bytes: their variables, and their code. The first pair
// is held to the bytes themselves besides, and so is a let where an
// operand is wanted, which is its body there and no block.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const path = process.argv[2];
const bytes = readFileSync(path);

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

// A whole number without a sign, as a module writes one.
let at = 8;
function count() {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = bytes[at++];
    value += (byte & 127) * 2 ** shift;
    if (byte < 128) return value;
  }
}

// where each section is, by its number
const sections = new Map();
while (at < bytes.length) {
  const id = bytes[at++];
  const size = count();
  sections.set(id, at);
  at += size;
}
if (sections.has(2)) fail(`${path} takes something of a host's`);

// the functions that are exposed, each by its number
const exposed = new Map();
at = sections.get(7);
for (let left = count(); left > 0; left--) {
  const length = count();
  const name = bytes.subarray(at, at + length).toString();
  at += length;
  const kind = bytes[at++];
  const number = count();
  if (kind === 0) exposed.set(name, number);
}

// and each function's bytes: how many variables of each type, then code
const bodies = [];
at = sections.get(10);
for (let left = count(); left > 0; left--) {
  const size = count();
  bodies.push(bytes.subarray(at, at + size));
  at += size;
}

const hex = (body) => [...body].map(b => b.toString(16).padStart(2, '0'))
  .join(' ');
let pairs = 0;
for (const [name, number] of exposed) {
  if (!name.endsWith('-by-hand')) continue;
  const called = exposed.get(name.slice(0, -'-by-hand'.length));
  if (called === undefined) fail(`${name} is beside no function`);
  pairs++;
  if (bodies[called].equals(bodies[number])) continue;
  fail(`${name.slice(0, -'-by-hand'.length)} is not the bytes of ${name}:\n` +
       `  ${hex(bodies[called])}\n  ${hex(bodies[number])}`);
}
if (pairs === 0) fail(`${path} has no pair of functions to hold`);

// Holds a function to its bytes.
function held(name, wanted) {
  const found = hex(bodies[exposed.get(name)]);
  if (found !== wanted) fail(`${name} is ${found}, and not ${wanted}`);
}
// no variable; then a, b, 16, shl, add, and the end
held('end-of', '00 20 00 20 01 41 10 74 6a 0b');
// one i32; then a, the let's b set to a * 3 and kept on the stack, b,
// b + b, add, and the end: no block around the let
held('let-in-sum', '01 01 7f 20 00 20 00 41 03 6c 22 01 20 01 6a 6a 0b');

// Check meaning independently of the bodies used for byte comparison.
const run = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
for (const x of [-2147483648, -5, 0, 1, 2147483647]) {
  assert.equal(run.shadowed(x), (50 + x) | 0);
  assert.equal(run.carried(x), x ? 56 : 49);
  assert.equal(run.changed(x), (25 + Math.imul(x + 2, x + 2) + x) | 0);
}
for (const p of [0, 16, 256, 1024]) {
  assert.equal(run.kept(p), p || -1);
  assert.equal(run.wrapped(p), p || -1);
  assert.equal(run['renamed-match'](p), p ? p * 2 : -1);
  assert.equal(run.advance(p), p ? p + 8 : 0);
  assert.equal(run.exclusive(p, 0), p);
  assert.equal(run.exclusive(p, 1), 0);
  assert.equal(run['across-jump'](p), p * 2);
  assert.equal(run['separate-call'](p), p ? p * 4 + 8 : -1);
}
assert.equal(run['empty-match'](), -1);
assert.equal(run.jumped(), 10);
assert.equal(run.mixed(), 113);
assert.equal(run['wide-call'](), 53);
assert.deepEqual(run.restarted(), [14, 28]);

console.log(`a call that is written out costs what its body does, where ` +
            `its operands are variables or numbers, and a let's variable ` +
            `that is another's name costs nothing, nor does a walk's ` +
            `with its step in its head: ${pairs} functions are the bytes ` +
            `of the same by hand, those that must copy among them; and a ` +
            `let where an operand is wanted has no block around it`);
