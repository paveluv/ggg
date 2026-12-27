// node schwa-review/call-cost.mjs BEFORE.wasm [pairs] [--walks]
// node schwa-review/call-cost.mjs BEFORE-TREE --arena [--walks]
// Alternate warm compiler modules and fresh instances on identical inputs.
// Arena mode reuses the generated sources and never times the probes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const args = process.argv.slice(2);
const walks = args.at(-1) === '--walks';
if (walks) args.pop();
assert.ok(args.length <= 2);
const [base, pairs = '61'] = args;
const arena = pairs === '--arena', count = Number(pairs);
assert.ok(base && (arena || Number.isSafeInteger(count) && count > 0));
const path = 'out/schwac.wasm';
const compilers = arena ? [] : [base, path].map(file =>
  new WebAssembly.Module(readFileSync(file)));
const dir = mkdtempSync('out/calls-');
const src = dir + '/sample.schwa', out = dir + '/sample.wasm';

function steps(n, imported) {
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
  return (imported ? 'imported-' : 'local-') + n;
}

function walkCalls(n, inline) {
  const pkg = dir.replace('/', ' ');
  const walk = readFileSync('examples/lib/words.schwa', 'utf8')
    .replace('(examples lib words)', `(${pkg} words)`);
  writeFileSync(dir + '/words.schwa', inline ? walk :
    walk.replace('func inline', 'func'));
  const call = '(total (slice-prefix data n))';
  const calls = `  (drop ${call})\n`.repeat(n - 1);
  writeFileSync(src, `(module (${pkg} sample) (checked) (import (${pkg} words)))
(buffer data i32 4096)
(func (run [n i32]) -> i32
${calls}  ${call})
(expose "run" run)
`);
  return (inline ? 'inline-' : 'call-') + n;
}

function measure(label) {
  if (arena) {
    for (const tree of [base, '.']) {
      console.log(label, tree);
      execFileSync(process.execPath, ['tools/compiler-arena.mjs', src, tree],
                   { stdio: 'inherit' });
    }
    return;
  }
  const indices = [0, 1];
  const samples = [[], []], results = [];
  for (let i = -5; i < count; i++) {
    for (const j of i & 1 ? indices.toReversed() : indices) {
      const e = nodeInstance(compilers[j], [src, out], undefined,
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
        const { run, memory } = new WebAssembly.Instance(m).exports;
        if (walks) {
          new Int32Array(memory.buffer, 16, 8).fill(5);
          assert.equal(run(0), 0);
          assert.equal(run(8), 40);
          assert.throws(() => run(-1), WebAssembly.RuntimeError);
          assert.throws(() => run(4097), WebAssembly.RuntimeError);
        } else assert.equal(run(8), 9);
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
  if (!arena) console.log('case build bytes median-ms p95-ms', count, 'pairs');
  for (const n of [1, 500]) {
    for (const variant of [false, true]) {
      measure(walks ? walkCalls(n, variant) : steps(n, variant));
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
