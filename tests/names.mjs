// tests/names.mjs - what a module says of its names. It says its
// functions' always, which an error's trace is read by, and its
// variables' only where the build asks to keep them, for a debugger:
// `names` after the two files of the compiler in schwa, and after the
// module's name of the compiler that Chez runs. Both compilers make
// the same module either way. ./build test runs this, from the root.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const top = 'tests/compile/places.schwa';
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };
const run = (command, args) => {
  const done = spawnSync(command, args, { encoding: 'utf8' });
  if (done.status !== 0)
    fail(`${args.join(' ')}:\n${done.stdout}${done.stderr}`);
};

// The parts of a module's "name" section, each by its number: 1 is the
// functions' names, and 2 their variables'.
function nameParts(path) {
  const b = readFileSync(path);
  let i = 8;
  const leb = () => {
    let n = 0, shift = 0;
    for (;;) {
      const c = b[i++];
      n |= (c & 127) << shift;
      shift += 7;
      if (!(c & 128)) return n >>> 0;
    }
  };
  const parts = new Map();
  while (i < b.length) {
    const id = b[i++];
    const end = leb() + i;
    if (id === 0) {
      const n = leb();
      const name = new TextDecoder().decode(b.subarray(i, i + n));
      i += n;
      if (name === 'name') {
        while (i < end) {
          const part = b[i++];
          const size = leb();
          parts.set(part, size);
          i += size;
        }
      }
    }
    i = end;
  }
  return parts;
}

const same = (a, b) => readFileSync(a).equals(readFileSync(b));

run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm', top,
                       'out/names-plain.wasm']);
run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm', top,
                       'out/names-kept.wasm', 'names']);
run('scheme', ['--script', 'meta/build.ss', top, 'names-plain-chez']);
run('scheme', ['--script', 'meta/build.ss', top, 'names-kept-chez', 'names']);

if (!same('out/names-plain.wasm', 'out/names-plain-chez.wasm'))
  fail('the compilers build a module differently');
if (!same('out/names-kept.wasm', 'out/names-kept-chez.wasm'))
  fail('the compilers build a module with its variables\' names differently');

const plain = nameParts('out/names-plain.wasm');
const kept = nameParts('out/names-kept.wasm');
if (!plain.has(1)) fail('a module doesn\'t say its functions\' names');
if (plain.has(2))
  fail('a module says its variables\' names, and was not asked to');
if (!kept.has(1) || !kept.has(2))
  fail('a module built with `names` doesn\'t say its variables\' names');
if (plain.get(1) !== kept.get(1))
  fail('the functions\' names differ with the variables\' kept');

// both are the module that the engine takes, and do the same
for (const path of ['out/names-plain.wasm', 'out/names-kept.wasm']) {
  const m = new WebAssembly.Instance(new WebAssembly.Module(
    readFileSync(path)));
  // In named, the match keeps bolt 3 when m moves to bolt 2.
  // Their difference contributes 1. A second call changes the globals.
  const result = m.exports.main();
  if (result !== 5263) fail(`${path} gives ${result}`);
}

const less = readFileSync('out/names-kept.wasm').length -
             readFileSync('out/names-plain.wasm').length;
console.log('a module says its functions\' names, and its variables\' only ' +
            `where a build keeps them: ${less} bytes of ` +
            `${readFileSync('out/names-kept.wasm').length} in one, the ` +
            'same by both compilers');
