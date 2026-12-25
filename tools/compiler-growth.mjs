// From the working tree, with out/schwac.wasm built in both trees,
// run node tools/compiler-growth.mjs ../baseline [runs]. Pin the process
// to one quiet core for repeatable timings. Each sample starts fresh Node
// and includes loading, compilation and writing the result. Warm the file
// cache and alternate which build runs first in each pair.
// Append --inline after the count to measure nested and wide calls.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [baseline, count = '31', ...extra] = process.argv.slice(2);
const runs = Number(count);
const inline = extra.length === 1 && extra[0] === '--inline';
if (!baseline || !Number.isSafeInteger(runs) || runs < 1 ||
    (extra.length && !inline)) {
  console.error('usage: node tools/compiler-growth.mjs BASELINE [runs] ' +
                '[--inline]');
  process.exit(2);
}

const compiler = 'out/schwac.wasm';
const self = 'schwa/schwac.schwa';
const cases = inline ? ['nested.schwa', 'wide.schwa']
  : [self, 'games/tailwind.schwa', 'tests/compile/one.schwa'];
const trees = [resolve(baseline), process.cwd()].map(cwd => ({
  cwd, wasm: readFileSync(join(cwd, compiler)),
}));
const scratch = mkdtempSync(join(tmpdir(), 'schwa-growth-'));
const output = join(scratch, 'test.wasm');

// Both compilers get exactly the same generated source. Each loads
// its own prelude and libraries. Check the result outside the timer.
function inlineCases() {
  const nested = [`(module (nested))
(func inline (helper [x i32]) -> i32 (+ x 5))
(func inline (depth0 [a i32]) -> i32 a)`];
  for (let i = 1; i <= 72; i++) {
    nested.push(`(func inline (depth${i} [a i32]) -> i32
  (when (= a 0) (drop (helper a)))
  (let ([under (depth${i - 1} 1)]) (inc! a) (+ a under)))`);
  }
  nested.push('(func (main) -> i32 (depth72 1))', '(expose "main" main)');
  writeFileSync(join(scratch, 'nested.schwa'), nested.join('\n'));

  const xs = Array.from({ length: 43 }, (_, i) => i);
  const params = xs.map(i => `[p${i} i32]`).join(' ');
  const sets = xs.slice(1).map(i => `(inc! p${i} p${i - 1})`).join('\n');
  writeFileSync(join(scratch, 'wide.schwa'), `(module (wide))
(func inline (many ${params}) -> i32
${sets}
  p42)
(func (main) -> i32 (many ${xs.join(' ')}))
(expose "main" main)
`);
}

function build({ cwd, wasm }, file) {
  const args = inline
    ? [join(cwd, 'tools/run.mjs'), join(cwd, compiler), '--lib', cwd]
    : ['tools/run.mjs', compiler];
  const start = performance.now();
  execFileSync(process.execPath, [...args, file, output],
               { cwd: inline ? scratch : cwd,
                 stdio: ['ignore', 'pipe', 'inherit'] });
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
  if (inline) inlineCases();
  for (const file of cases) {
    if (inline) {
      const sizes = trees.map(tree => {
        build(tree, file);
        const bytes = readFileSync(output);
        const module = new WebAssembly.Module(bytes);
        const instance = new WebAssembly.Instance(module);
        const expected = file === 'nested.schwa' ? 1 + 72 * 2 : 42 * 43 / 2;
        if (instance.exports.main() !== expected) {
          throw Error(`${tree.cwd} got the wrong answer for ${file}`);
        }
        return bytes.length;
      });
      row(file + ' bytes', sizes, 0);
    }
    const pair = times(file);
    const mid = Math.floor(runs / 2);
    const median = a => (a[mid] + a[Math.floor((runs - 1) / 2)]) / 2;
    row(file + ' median ms', pair.map(median), 2);
    row(file + ' p95 ms', pair.map(a => a[Math.ceil(runs * 0.95) - 1]), 2);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
