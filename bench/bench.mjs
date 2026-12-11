// bench/bench.mjs - builds the benchmarks of bench/, each in C and in
// schwa, runs each every way that it can be run, checks that every way
// gives what C gives, and says the times as a table (bench/README.md
// says what each is, and what was found):
//
//   ./build bench                   all of them
//   ./build bench fnv sort          some
//   ./build bench --rounds 5        five rounds, not three
//   ./build bench --times 9         nine runs of each way a round, not 5
//   ./build bench --quick           a little of the work: to check
//   ./build bench --cpu 5           each run on that CPU alone
//   ./build bench --why             the variants of bench/why/, each
//                                   one of them with one thing changed
//
// The ways, each a column:
//
//   gcc        the C, gcc -O3
//   native     the C, gcc -O3 -march=native, this machine's vectors,
//              and -ffp-contract=off, so that a multiply and an add
//              are still two roundings and the answer is the same
//   V8         the schwa's module in Node's engine, once it is warm
//   Liftoff    the same in V8's first compiler alone, as an engine
//              runs code before it has had time to do better
//   wasm2c     the same module made C by wabt's wasm2c, and that
//              compiled by gcc -O3: what the module's own instructions
//              cost, with no engine. WABT and SIMDE say where wabt and
//              simde's headers are, as for ./build native: in
//              host/c/unpacked if not, and simde's in /usr/include if
//              not there either
//
// The ways take turns, a round at a time: in each round each way is
// run once, a process of its own, and timed some runs after one or two
// to warm. The least and the middle of all of a way's runs are said,
// in milliseconds. Timing wants an idle machine: how busy it was is
// said first, and each run is kept in out/bench/times.json.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';

// name, the C that is the same, the work of a run and of a quick one,
// and what it is
const BENCHES = [
  ['fnv', 'fnv', 400, 40, 'FNV-1a over 256 KiB'],
  ['xxh', 'xxh', 2000, 200, 'xxHash32 over 256 KiB'],
  ['dot', 'dot', 4000, 400, 'dot product, one sum'],
  ['dot4', 'dot4', 16000, 1600, 'dot product, four sums'],
  ['mat4', 'mat4', 4000, 400, '4x4 matrix products'],
  ['nbody', 'nbody', 2000000, 200000, 'n-body, doubles'],
  ['sieve', 'sieve', 8, 1, 'sieve of 8 million'],
  ['sort', 'sort', 3, 1, 'quicksort of a million'],
  ['tree', 'tree', 2, 1, 'binary tree, half a million'],
  ['fib', 'fib', 34, 29, 'Fibonacci by calls'],
  ['smooth-call', 'smooth_call', 8000, 800, 'smoothstep, a call each'],
  ['smooth-inline', 'smooth_inline', 8000, 800, 'smoothstep, written out'],
  ['smooth4', 'smooth_inline', 8000, 800, 'smoothstep, four at a time'],
];

// Each of these is one of the above with one thing changed, to find out
// what a loss is: bench/why/ has them, each saying what it changes, and
// the C that one is of is said where it is not the one above. They are
// run when named, or all of them with --why. A sixth word is the schwa
// of one that changes the C alone.
const WHY = [
  ['tree-c32', 'tree_index', 2, 1, 'tree, C\'s links 32 bits', 'tree'],
  ['tree-huge', 'tree_huge', 2, 1, 'tree, C\'s in pages of 2 MiB', 'tree'],
  ['dot4-walk', 'dot4', 16000, 1600, 'dot4, rows walked by places'],
  ['dot4-offset', 'dot4', 16000, 1600, 'dot4, addresses in offsets'],
  ['mat4-shuffle', 'mat4', 4000, 400, 'mat4, lanes by i8x16.shuffle'],
  ['nbody-unrolled', 'nbody', 2000000, 200000, 'nbody, loops unrolled'],
  ['sieve-while', 'sieve', 8, 1, 'sieve, multiples by a while'],
  ['sieve-split', 'sieve', 8, 1, 'sieve-while, the count by sixteens'],
  ['sieve-xor', 'sieve', 8, 1, 'sieve, a loop either way, by xor'],
  ['smooth-select', 'smooth_inline', 8000, 800, 'smooth-inline, select'],
  ['smooth4-pmin', 'smooth_inline', 8000, 800, 'smooth4, pmin and pmax'],
  ['smooth4-folded', 'smooth_inline', 8000, 800,
   'smooth4-pmin, the width a constant'],
];

const args = process.argv.slice(2);
let times = 5, rounds = 3, quick = false, cpu = null, why = false;
const asked = [];
for (let k = 0; k < args.length; k++) {
  if (args[k] === '--times') times = Number(args[++k]);
  else if (args[k] === '--rounds') rounds = Number(args[++k]);
  else if (args[k] === '--quick') quick = true;
  else if (args[k] === '--cpu') cpu = args[++k];
  else if (args[k] === '--why') why = true;
  else asked.push(args[k]);
}
const benches = [
  ...BENCHES.filter(([name]) =>
    (asked.length === 0 && !why) || asked.includes(name)),
  ...WHY.filter(([name]) => why || asked.includes(name)),
];
if (benches.length < asked.length) {
  console.error('bench: there are ' +
                [...BENCHES, ...WHY].map((b) => b[0]).join(', '));
  process.exit(2);
}
const source = (name) => existsSync(`bench/${name}.schwa`)
  ? `bench/${name}.schwa` : `bench/why/${name}.schwa`;
for (const b of benches) b[5] ??= b[0];

const WABT = process.env.WABT ?? 'host/c/unpacked/wabt';
const SIMDE = process.env.SIMDE ??
  (existsSync('host/c/unpacked/simde/simde/wasm/simd128.h')
    ? 'host/c/unpacked/simde' : '/usr/include');
const runtime = `${WABT}/share/wabt/wasm2c`;
const haveWasm2c = existsSync(`${WABT}/bin/wasm2c`) &&
  existsSync(`${runtime}/wasm-rt-impl.c`) &&
  existsSync(`${SIMDE}/simde/wasm/simd128.h`);

// the Node that runs this, whatever else is on the path
const node = process.execPath;
const run = (command, list) =>
  execFileSync(command, list, { encoding: 'utf8' }).trim();

mkdirSync('out/bench', { recursive: true });

// ---------------------------------------------------------------- built
const built = new Set(), compiled = new Set();
for (const [, c, , , , name] of benches) {
  if (!built.has(c)) {
    built.add(c);
    run('gcc', ['-O3', '-o', `out/bench/gcc-${c}`, 'bench/c/main.c',
                `bench/c/${c}.c`, '-lm']);
    run('gcc', ['-O3', '-march=native', '-ffp-contract=off', '-o',
                `out/bench/native-${c}`, 'bench/c/main.c', `bench/c/${c}.c`,
                '-lm']);
  }
  if (compiled.has(name)) continue;
  compiled.add(name);
  run(node, ['tools/run.mjs', 'out/schwac.wasm', source(name),
               `out/bench/${name}.wasm`]);
  if (haveWasm2c) {
    const dir = `out/bench/w2c-${name}`;
    mkdirSync(dir, { recursive: true });
    run(`${WABT}/bin/wasm2c`, [`out/bench/${name}.wasm`, '-n', 'bench',
                               '-o', `${dir}/module.c`]);
    run('gcc', ['-O3', `-I${WABT}/include`, `-I${runtime}`, `-I${SIMDE}`,
                `-I${dir}`, '-o', `${dir}/run`, 'bench/c/wasm2c.c',
                `${dir}/module.c`, `${runtime}/wasm-rt-impl.c`,
                `${runtime}/wasm-rt-mem-impl.c`,
                `${runtime}/wasm-rt-exceptions-impl.c`, '-lm']);
  }
}

// ---------------------------------------------------------------- said
const firstLine = (text) => text.split('\n')[0];
console.log(`CPU: ${cpus()[0].model}, ${cpus().length} threads`);
console.log(`load: ${loadavg().map((l) => l.toFixed(1)).join(' ')}` +
            ' (the last 1, 5 and 15 minutes)');
console.log(`Node ${process.version}, V8 ${process.versions.v8}`);
console.log(firstLine(run('gcc', ['--version'])));
if (haveWasm2c) {
  console.log(`wasm2c ${run(`${WABT}/bin/wasm2c`, ['--version'])}`);
}
console.log(`${rounds} rounds of ${times} runs of each` +
            `${quick ? ', a little of the work' : ''}` +
            `${cpu === null ? '' : `, on CPU ${cpu}`}; ms, least / middle`);
console.log();

// Runs one way of one benchmark, and returns what it says: its result
// and its times.
function timed(command, list) {
  const all = cpu === null ? [command, list]
    : ['taskset', ['-c', cpu, command, ...list]];
  const done = spawnSync(all[0], all[1], { encoding: 'utf8' });
  if (done.status !== 0) {
    return { failed: (done.stderr || done.stdout).trim().split('\n')[0] };
  }
  return JSON.parse(done.stdout);
}

// The ways of one benchmark, each a command, or none where there is no
// wasm2c.
function waysOf(name, c, n) {
  const count = [n, String(times)];
  const wasm = `out/bench/${name}.wasm`;
  return {
    gcc: [`out/bench/gcc-${c}`, count],
    native: [`out/bench/native-${c}`, count],
    V8: [node, ['bench/wasm.mjs', wasm, ...count]],
    Liftoff: [node, ['--liftoff-only', 'bench/wasm.mjs', wasm, ...count]],
    wasm2c: haveWasm2c ? [`out/bench/w2c-${name}/run`, count] : null,
  };
}

const least = (ms) => Math.min(...ms);
const middle = (ms) => [...ms].sort((a, b) => a - b)[ms.length >> 1];
const shown = (ms) => ms < 10 ? ms.toFixed(2) : ms < 100 ? ms.toFixed(1)
  : ms.toFixed(0);
let mismatches = 0;
const found = {};

const head = ['', 'gcc', 'native', 'V8', 'V8 / gcc', 'Liftoff', 'wasm2c'];
console.log(`| ${head.join(' | ')} |`);
console.log(`|${head.map((h) => h ? '---:' : '---').join('|')}|`);
for (const [label, c, work, little, about, name] of benches) {
  const n = String(quick ? little : work);
  const ways = waysOf(name, c, n);
  // the ways in turn, round after round, so that each meets what else
  // the machine is doing as much as the others do
  const said = {};
  for (let round = 0; round < rounds; round++) {
    for (const [way, command] of Object.entries(ways)) {
      if (!command) {
        said[way] = { failed: 'no wasm2c' };
        continue;
      }
      if (said[way]?.failed) continue;
      const answer = timed(...command);
      if (answer.failed) said[way] = answer;
      else if (!said[way]) said[way] = answer;
      else if (answer.result !== said[way].result) {
        said[way] = { failed: `gave ${answer.result}, and ` +
                              `${said[way].result} before` };
      } else said[way].ms.push(...answer.ms);
    }
  }
  found[label] = said;
  const expected = said.gcc.result;
  const cell = (way) => {
    const w = said[way];
    if (w.failed) return `(${w.failed})`;
    const same = w.result === expected;
    if (!same) mismatches++;
    return `${shown(least(w.ms))} / ${shown(middle(w.ms))}` +
           (same ? '' : ` (gave ${w.result}, not ${expected})`);
  };
  const ratio = said.V8.ms && said.gcc.ms
    ? (least(said.V8.ms) / least(said.gcc.ms)).toFixed(2) : '';
  console.log(`| ${label}: ${about} | ${cell('gcc')} | ${cell('native')} | ` +
              `${cell('V8')} | ${ratio} | ${cell('Liftoff')} | ` +
              `${cell('wasm2c')} |`);
}
writeFileSync('out/bench/times.json', JSON.stringify(found, null, 1));
console.log();
console.log(mismatches === 0
  ? 'every way gave what gcc -O3 gives, to the bit'
  : `${mismatches} gave other than gcc -O3 gives`);
console.log('each run of each way: out/bench/times.json');
process.exit(mismatches === 0 ? 0 : 1);
