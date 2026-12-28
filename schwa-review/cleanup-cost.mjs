// Run at the new root after building out/schwac.wasm in both trees.
// node schwa-review/cleanup-cost.mjs BASELINE [pairs] [--new-first]
// --new-first reverses module construction only. Execution alternates.
// Same workload, libraries and runner. Cache each compiled Wasm module,
// make a new instance per build, and time main including file I/O.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nodeInstance } from '../host/node/node.mjs';

const args = process.argv.slice(2);
const reverse = args.at(-1) === '--new-first';
if (reverse) args.pop();
assert.ok(args.length <= 2);
const [base, pairs = '61'] = args;
const count = Number(pairs);
assert.ok(base && Number.isSafeInteger(count) && count > 0);
const root = process.cwd();
const path = 'out/schwac.wasm';
const roots = [base, root];
// Historical compilers used a different spelling for owned places.
// Translate the sample outside the timed region.
const owners = roots.map(dir =>
  readFileSync(resolve(dir, 'schwa/words.schwa'), 'utf8').includes('@own')
    ? '@own' : 'own');
const compilers = [];
for (const j of reverse ? [1, 0] : [0, 1]) {
  compilers[j] = new WebAssembly.Module(readFileSync(resolve(roots[j], path)));
}
process.chdir(base);
const dir = mkdtempSync('out/cleanup-');
const src = dir + '/sample.schwa', out = dir + '/sample.wasm';

function sample(depth, width, sites) {
  const columns = Array.from({ length: width }, (_, j) => 'f' + j);
  const t = 't' + depth;
  const code = [`(module (${dir.replace('/', ' ')} sample) (checked))`,
                '(layout t0 [x i32])'];
  for (let i = 1; i <= depth; i++) {
    const fs = columns.map(k => `[${k} (@own? t${i - 1})]`);
    code.push(`(layout t${i} ${fs.join(' ')})`);
  }
  const fields = columns.map(k => `[${k} none]`).join(' ');
  // Zero keeps an unused release. Null declares only the layouts.
  if (sites !== null) {
    code.push(`(func (dispose [p (@own ${t})]) (free! p))`);
  }
  const make = `(new-owned ${t} ${fields})`;
  const body = sites === 1 ? `(dispose ${make})` :
    sites ? `(free! ${make})\n`.repeat(sites) : '(nop)';
  code.push(`(func (run) ${body})`, '(expose "run" run)');
  const text = code.join('\n');
  return owners.map(owner => text.replaceAll('@own', owner));
}

function measure(label, texts, indices = [0, 1]) {
  const file = texts ? src : 'schwa/schwac.schwa';
  const samples = [[], []], results = [];
  let current;
  for (let i = -5; i < count; i++) {
    for (const j of i & 1 ? indices.toReversed() : indices) {
      if (texts && current !== texts[j]) {
        current = texts[j];
        writeFileSync(file, current);
      }
      const e = nodeInstance(compilers[j], [file, out], undefined,
                             { host: { log() {} } });
      const start = performance.now();
      const status = e.main();
      const ms = performance.now() - start;
      assert.equal(status, 0, label);
      if (i >= 0) samples[j].push(ms);
      const bytes = readFileSync(out);
      if (!results[j]) {
        if (file === src) {
          const m = new WebAssembly.Module(bytes);
          new WebAssembly.Instance(m).exports.run();
        } else assert.deepEqual(bytes, readFileSync(path));
        results[j] = bytes;
      } else assert.ok(results[j].equals(bytes));
    }
  }
  if (indices.length === 2) {
    const changes = samples[0].map((ms, i) => (samples[1][i] / ms - 1) * 100);
    changes.sort((a, b) => a - b);
    console.log(label, 'paired median', changes[count >> 1].toFixed(2) + '%');
  }
  for (const j of indices) {
    const times = samples[j].sort((a, b) => a - b);
    console.log(label, j ? 'new' : 'old', results[j].length,
                times[count >> 1].toFixed(3),
                times[Math.ceil(0.95 * count) - 1].toFixed(3));
  }
}

try {
  console.log('case build bytes median-ms p95-ms', count, 'pairs');
  measure('fixed-self');
  measure('small', sample(1, 2, 1));
  measure('layouts-only', sample(12, 2, null));
  measure('deep', sample(12, 2, 1));
  measure('wide', sample(2, 64, 1));
  measure('32-sites', sample(6, 2, 32));
  measure('unused', sample(12, 2, 0));
  measure('depth-16', sample(16, 2, 1), [1]);
  measure('depth-32', sample(32, 2, 1), [1]);
} finally {
  rmSync(dir, { recursive: true, force: true });
  process.chdir(root);
}
