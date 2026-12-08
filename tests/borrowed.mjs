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
// is held to the bytes themselves besides.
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

// no variable; then a, b, 16, shl, add, and the end
const wanted = '00 20 00 20 01 41 10 74 6a 0b';
const found = hex(bodies[exposed.get('end-of')]);
if (found !== wanted) fail(`end-of is ${found}, and not ${wanted}`);

console.log(`a call that is written out costs what its body does, where ` +
            `its operands are variables or numbers, and a let's variable ` +
            `that is another's name costs nothing, nor does a walk's ` +
            `with its step in its head: ${pairs} functions are the bytes ` +
            `of the same by hand, those that must copy among them`);
