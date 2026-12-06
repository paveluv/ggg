// tests/runs.mjs - a function's variables are declared with each type's
// together. A module says them in runs of one type, a count and a type,
// and the code makes them in whatever order it wants them: a whole
// number made between two floats was three runs, and is one. So no
// function of a module has two runs of a type; the variables are
// numbered by their runs, which the names that a build keeps must
// follow; and the module does what it did. Both compilers make the same
// of it. ./build test runs this, from the root.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const top = 'tests/compile/runs.schwa';
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };
const run = (command, args) => {
  const done = spawnSync(command, args, { encoding: 'utf8' });
  if (done.status !== 0)
    fail(`${args.join(' ')}:\n${done.stdout}${done.stderr}`);
};

const TYPES = { 0x7f: 'i32', 0x7e: 'i64', 0x7d: 'f32', 0x7c: 'f64',
                0x7b: 'v128' };

// A module's functions: each one's name, its runs of variables, and
// the names of its parameters and variables by their numbers, where
// the module says them.
function functions(path) {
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
  const text = () => {
    const n = leb();
    const s = new TextDecoder().decode(b.subarray(i, i + n));
    i += n;
    return s;
  };
  const fns = [];
  const names = new Map(), variables = new Map();
  while (i < b.length) {
    const id = b[i++];
    const end = leb() + i;
    if (id === 10) {
      const count = leb();
      for (let f = 0; f < count; f++) {
        const next = leb() + i;
        const runs = [];
        for (let k = leb(); k > 0; k--) {
          const n = leb();
          runs.push([n, TYPES[b[i++]] ?? 'another']);
        }
        fns.push({ runs });
        i = next;
      }
    } else if (id === 0 && text() === 'name') {
      while (i < end) {
        const part = b[i++];
        const next = leb() + i;
        if (part === 1) {
          for (let k = leb(); k > 0; k--) names.set(leb(), text());
        } else if (part === 2) {
          for (let k = leb(); k > 0; k--) {
            const f = leb();
            const of = [];
            for (let j = leb(); j > 0; j--) of.push([leb(), text()]);
            variables.set(f, of);
          }
        }
        i = next;
      }
    }
    i = end;
  }
  // the module takes nothing from a host: its functions are numbered
  // from 0
  fns.forEach((f, k) => {
    f.name = names.get(k);
    f.variables = variables.get(k);
  });
  return fns;
}

const same = (a, b) => readFileSync(a).equals(readFileSync(b));

run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm', top,
                       'out/runs-plain.wasm']);
run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm', top,
                       'out/runs-kept.wasm', 'names']);
run('scheme', ['--script', 'meta/build.ss', top, 'runs-plain-chez']);
run('scheme', ['--script', 'meta/build.ss', top, 'runs-kept-chez', 'names']);
if (!same('out/runs-plain.wasm', 'out/runs-plain-chez.wasm'))
  fail('the compilers build the module differently');
if (!same('out/runs-kept.wasm', 'out/runs-kept-chez.wasm'))
  fail('the compilers build the module with its names differently');

const said = (runs) => runs.map(([n, t]) => `${n} ${t}`).join(', ');
for (const path of ['out/runs-plain.wasm', 'out/runs-kept.wasm']) {
  const fns = functions(path);
  for (const f of fns) {
    const types = f.runs.map(([, t]) => t);
    if (new Set(types).size !== types.length)
      fail(`${path}: ${f.name} has two runs of a type: ${said(f.runs)}`);
  }
  // seven variables made by turns: the types in the order that they
  // first come in
  const mixed = fns.find((f) => f.name === 'mixed');
  if (said(mixed.runs) !== '3 i32, 2 f32, 1 i64, 1 f64')
    fail(`${path}: mixed declares ${said(mixed.runs)}`);
  const plain = fns.find((f) => f.name === 'plain');
  if (said(plain.runs) !== '2 i32')
    fail(`${path}: plain declares ${said(plain.runs)}`);
  const m = new WebAssembly.Instance(new WebAssembly.Module(
    readFileSync(path)));
  if (m.exports.main() !== 640) fail(`${path} gives ${m.exports.main()}`);
}

// the names go by the numbers that the variables are written by, and
// in their order
const kept = functions('out/runs-kept.wasm').find((f) => f.name === 'mixed');
const names = kept.variables.map(([k, name]) => `${k} ${name}`).join(', ');
if (names !== '0 n, 1 x, 2 count, 3 twice, 4 last, 5 half, 6 third, ' +
              '7 wide, 8 far')
  fail(`mixed's variables are named ${names}`);

console.log('a function\'s variables are declared with each type\'s ' +
            'together: seven made by turns are four runs, named by ' +
            'their numbers, the same by both compilers');
