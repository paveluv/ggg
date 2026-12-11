// tests/strings.mjs - a string that is written out
// (tests/compile/strings.schwa): a place of the prelude's `str`, its
// length and then its bytes. It is given and returned, chosen, kept in
// variables, in a field and in a buffer, one of several values, and one
// that may be none; and each time it is the string that was written,
// read here from the module's memory or summed by the module. The type
// costs no instruction: what returns a written string is its address
// and nothing more, to the byte. A string that is written twice is one
// place. A table of strings is data of their type: it holds what data
// of i32 held, and the function that reads it by (^ p) is the bytes of
// the one that loads a number and says it is a string. Both compilers
// make the same of the file. ./build test runs this, from the root.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const top = 'tests/compile/strings.schwa';
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };
const run = (command, args) => {
  const done = spawnSync(command, args, { encoding: 'utf8' });
  if (done.status !== 0)
    fail(`${args.join(' ')}:\n${done.stdout}${done.stderr}`);
};

run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm', top,
                       'out/strings.wasm']);
run('scheme', ['--script', 'meta/build.ss', top, 'strings-chez']);
const bytes = readFileSync('out/strings.wasm');
if (!bytes.equals(readFileSync('out/strings-chez.wasm')))
  fail('the compilers build the module differently');

const m = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
// The string at an address: its length, 32 bits, and then its bytes.
const string = (at) => {
  const length = new DataView(m.memory.buffer).getUint32(at, true);
  return Buffer.from(m.memory.buffer, at + 4, length).toString();
};
// What the module's sum-of makes of a string.
const sum = (text) => {
  let n = text.length;
  for (const byte of Buffer.from(text)) n = (Math.imul(n, 31) + byte) | 0;
  return n;
};
const gives = (name, wanted, ...given) => {
  const found = m[name](...given);
  if (found !== wanted)
    fail(`${name} gives ${found}, and not ${wanted}`);
};
const names = (name, wanted, ...given) => {
  const found = string(m[name](...given));
  if (found !== wanted)
    fail(`${name} gives "${found}", and not "${wanted}"`);
};

gives('given', sum('given'));
gives('read', 5);
names('returned', 'returned');
names('chosen', 'no', 0);
names('chosen', 'yes', 1);
gives('found', -1, 0);
gives('found', sum('some'), 1);
gives('kept', sum('first'), 0);
gives('kept', sum('second'), 1);
gives('of-the-module', (sum('named') + sum('a title')) | 0);
gives('in-memory',
      (sum('a thing') + sum('a name') + sum('another')) | 0);
gives('of-two', sum('two') + 2);
// written twice, one place; two strings, two; and a string's address
// is the place that a function returned
gives('once', 5);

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
const sections = new Map();
while (at < bytes.length) {
  const id = bytes[at++];
  const size = count();
  sections.set(id, at);
  at += size;
}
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
const bodies = [];
at = sections.get(10);
for (let left = count(); left > 0; left--) {
  const size = count();
  bodies.push(bytes.subarray(at, at + size));
  at += size;
}
// an address as i32.const writes it: with a sign, seven bits a byte
const signed = (n) => {
  const out = [];
  for (;;) {
    const byte = n & 127;
    n >>= 7;
    if ((n === 0 && !(byte & 64)) || (n === -1 && byte & 64)) {
      out.push(byte);
      return out;
    }
    out.push(byte | 128);
  }
};
const hex = (row) => [...row]
  .map((b) => b.toString(16).padStart(2, '0')).join(' ');
// no variables; the address; and the function's end
const wanted = hex([0, 0x41, ...signed(m.returned()), 0x0b]);
const found = hex(bodies[exposed.get('returned')]);
if (found !== wanted)
  fail(`returned is ${found}, and not ${wanted}`);

// a table of strings: what it holds, and one that may be none
const [typed, plain, size] = m.tables();
if (size !== 12) fail(`a table of three strings is ${size} bytes`);
['one', 'two', 'three'].forEach((text, k) => {
  names('typed-at', text, k);
  names('plain-at', text, k);
  if (m['typed-at'](k) !== m['plain-at'](k))
    fail(`"${text}" is two places in two tables`);
});
gives('gap', sum('first'), 0);
gives('gap', -1, 1);
gives('gap', sum('third'), 2);
// read by its type, a table is read as the numbers were: the same
// bytes, but for the table's address, which is the load's offset
const unsigned = (n) => {
  const out = [];
  do {
    const byte = n & 127;
    n >>>= 7;
    out.push(n ? byte | 128 : byte);
  } while (n);
  return out;
};
const byType = hex(bodies[exposed.get('typed-at')]);
const byHand = hex(bodies[exposed.get('plain-at')])
  .replace(`28 02 ${hex(unsigned(plain))}`, `28 02 ${hex(unsigned(typed))}`);
if (byType !== byHand)
  fail(`typed-at is ${byType}, and by a load and a cast ${byHand}`);

console.log('a string that is written out is a place of str, ' +
            'wherever a value stands, and its address and nothing ' +
            'more in the module; written twice it is one place; a table ' +
            'of strings is data of their type, read as the numbers were');
