// node schwa-review/call-cost.mjs BEFORE.wasm [pairs]
// Alternate warm compiler modules and fresh instances on identical inputs.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const [base, pairs = '61'] = process.argv.slice(2);
const count = Number(pairs);
assert.ok(base && Number.isSafeInteger(count) && count > 0);
const path = 'out/schwac.wasm';
const compilers = [base, path].map(file =>
  new WebAssembly.Module(readFileSync(file)));
const dir = mkdtempSync('out/calls-');
const src = dir + '/sample.schwa', out = dir + '/sample.wasm';

function measure(n, imported) {
  const pkg = dir.replace('/', ' ');
  const step = `(func (step [x i32]) -> i32
  (effects read write alloc frame resize reset release escape)
  (+ x 1))`;
  writeFileSync(dir + '/steps.schwa',
    `(library (${pkg} steps) (checked) (export step))\n${step}\n`);
  const head = `(module (${pkg} sample) (checked)`;
  const calls = '  (drop (step x))\n'.repeat(n - 1);
  writeFileSync(src, (imported ? head + ` (import (${pkg} steps)))`
    : head + ')\n' + step) +
    `\n(func (run [x i32]) -> i32\n${calls}  (step x))\n(expose "run" run)\n`);

  const file = src, label = (imported ? 'imported-' : 'local-') + n;
  const indices = [0, 1];
  const samples = [[], []], results = [];
  for (let i = -5; i < count; i++) {
    for (const j of i & 1 ? indices.toReversed() : indices) {
      const e = nodeInstance(compilers[j], [file, out], undefined,
                             { host: { log() {} } });
      const start = performance.now();
      const status = e.main();
      const ms = performance.now() - start;
      assert.equal(status, 0, label);
      if (i >= 0) samples[j].push(ms);
      const bytes = readFileSync(out);
      if (!results[j]) {
        if (results[1 - j]) assert.deepEqual(bytes, results[1 - j]);
        const m = new WebAssembly.Module(bytes);
        assert.equal(new WebAssembly.Instance(m).exports.run(8), 9);
        results[j] = bytes;
      } else assert.ok(results[j].equals(bytes));
    }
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
  for (const n of [1, 500]) {
    for (const imported of [false, true]) measure(n, imported);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
