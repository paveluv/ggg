// tests/sure.mjs - a module's variable that may be none, read the safe
// way and the way that code read it before places, each held to its
// bytes (tests/compile/sure.schwa). A form that names what it found
// keeps it in a variable of the function, one instruction more than the
// test, and a call that sets the module's variable to none takes
// nothing from the name. (sure boss) at each read keeps nothing: it is
// the module's variable read again, the code as it was, and after such
// a call it reads what is near address 0. Whoever wants that can say
// it, and it costs nothing. Both compilers make the same of the file.
// ./build test runs this, from the root.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const top = 'tests/compile/sure.schwa';
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };
const run = (command, args) => {
  const done = spawnSync(command, args, { encoding: 'utf8' });
  if (done.status !== 0)
    fail(`${args.join(' ')}:\n${done.stdout}${done.stderr}`);
};

run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm', top,
                       'out/sure.wasm']);
run('scheme', ['--script', 'meta/build.ss', top, 'sure-chez']);
const bytes = readFileSync('out/sure.wasm');
if (!bytes.equals(readFileSync('out/sure-chez.wasm')))
  fail('the compilers build the module differently');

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
// the functions that are exposed, each by its number, and each one's
// bytes: its variables, then its code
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
const hex = (name) => [...bodies[exposed.get(name)]]
  .map((b) => b.toString(16).padStart(2, '0')).join(' ');
const held = (name, wanted) => {
  if (hex(name) !== wanted)
    fail(`${name} is ${hex(name)}, and not ${wanted}`);
};

// the rest of each: an f32 either way, the two fields added, or -1
const then = (get) => `04 7d ${get} 2a 02 04 ${get} 2a 02 08 92 ` +
                      '05 43 00 00 80 bf 0b 0b';
// no variable; the module's variable, tested; and read again at each
// field
held('read-again', `00 23 00 ${then('23 00')}`);
// one variable, an i32; the module's variable, kept as it is tested;
// and the function's read at each field
held('kept', `01 01 7f 23 00 22 00 ${then('20 00')}`);

const m = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
const gives = (name, wanted) => {
  const found = m[name]();
  if (found !== wanted) fail(`${name} gives ${found}, and not ${wanted}`);
};
// none: neither reads
gives('kept', -1);
gives('read-again', -1);
// a place: both read the two fields
m['begin!']();
gives('kept', 4);
gives('read-again', 4);
// a call between sets the module's variable to none: what was kept is
// read still,
gives('kept-over-a-call', 4);
gives('kept', -1);
// and what is read again is none, with nothing said: the zeros that
// are near address 0
m['begin!']();
gives('read-again-over-a-call', 0);

console.log('a module\'s variable that may be none is kept by the form ' +
            'that names it, two bytes, and read again at each (sure ..), ' +
            'none: the code as it was, which reads through none after a ' +
            'call that sets it');
