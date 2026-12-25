// From the working tree, with out/schwac.wasm built in both trees,
// run node tools/compiler-growth.mjs ../baseline [runs]. Pin the process
// to one quiet core for repeatable timings. Each sample starts fresh Node
// and includes loading, compilation and writing the result. Warm the file
// cache and alternate which build runs first in each pair.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [baseline, count = '31', ...extra] = process.argv.slice(2);
const runs = Number(count);
if (!baseline || !Number.isSafeInteger(runs) || runs < 1 || extra.length) {
  console.error('usage: node tools/compiler-growth.mjs BASELINE [runs]');
  process.exit(2);
}

const compiler = 'out/schwac.wasm';
const self = 'schwa/schwac.schwa';
const cases = [self, 'games/tailwind.schwa', 'tests/compile/one.schwa'];
const trees = [resolve(baseline), process.cwd()].map(cwd => ({
  cwd, wasm: readFileSync(join(cwd, compiler)),
}));
const scratch = mkdtempSync(join(tmpdir(), 'schwa-growth-'));
const output = join(scratch, 'test.wasm');

function build({ cwd, wasm }, file) {
  const start = performance.now();
  execFileSync(process.execPath, ['tools/run.mjs', compiler, file, output],
               { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const ms = performance.now() - start;
  if (file === self && !wasm.equals(readFileSync(output))) {
    throw Error(`${cwd} did not rebuild its compiler byte for byte`);
  }
  return ms;
}

function times(file) {
  const pair = [[], []];
  for (let i = -3; i < runs; i++) {
    for (const j of [i & 1, (i + 1) & 1]) {
      const ms = build(trees[j], file);
      if (i >= 0) pair[j].push(ms);
    }
  }
  return pair.map(values => values.sort((a, b) => a - b));
}

const signed = n => n > 0 ? '+' + n : String(n);
function print(name, a, b, diff, pct) {
  console.log(name.padEnd(33), a.padStart(9), b.padStart(9),
              diff.padStart(9), pct.padStart(8));
}

function row(name, [a, b], digits) {
  const diff = signed((b - a).toFixed(digits));
  const pct = signed(((b / a - 1) * 100).toFixed(2));
  print(name, a.toFixed(digits), b.toFixed(digits), diff, pct + '%');
}

try {
  console.log(process.version, cpus()[0].model, runs, 'pairs after 3 warmups');
  console.log('baseline', trees[0].cwd);
  console.log('working ', trees[1].cwd);
  print('metric', 'baseline', 'working', 'change', 'growth');
  row('compiler bytes', trees.map(t => t.wasm.length), 0);
  for (const file of cases) {
    const pair = times(file);
    const mid = Math.floor(runs / 2);
    const median = a => (a[mid] + a[Math.floor((runs - 1) / 2)]) / 2;
    row(file + ' median ms', pair.map(median), 2);
    row(file + ' p95 ms', pair.map(a => a[Math.ceil(runs * 0.95) - 1]), 2);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
