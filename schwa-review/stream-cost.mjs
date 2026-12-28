// From the root, with out/schwac.wasm built. Review probe only.
// node tests/stream-chain.mjs --measure
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nodeInstance } from '../host/node/node.mjs';

function depth(bytes) {
  // Each attempt gets a fresh instance, including after a stack failure.
  // This measures the whole operation. The limiting phase may vary.
  const mod = new WebAssembly.Module(bytes);
  let lo = 0, hi = 4097;
  while (hi - lo > 1) {
    const n = (hi + lo) >> 1;
    const e = new WebAssembly.Instance(mod).exports;
    try {
      assert.equal(e.run(n), n);
      lo = n;
    } catch (err) {
      if (!(err instanceof RangeError && /stack/i.test(err.message))) throw err;
      hi = n;
    }
  }
  return lo;
}

function median(sorted) {
  const i = sorted.length >> 1;
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}

function report(label, times) {
  times.sort((a, b) => a - b);
  console.log(label, median(times).toFixed(3),
              times[Math.ceil(0.95 * times.length) - 1].toFixed(3));
}

function compileTime(compiler, path, out, expected) {
  // As in cleanup-cost.mjs, time main including file I/O, excluding
  // Wasm module construction, fresh instantiation and byte comparison.
  const mod = new WebAssembly.Module(readFileSync(compiler));
  const times = [];
  for (let i = -5; i < 101; i++) {
    const e = nodeInstance(mod, [path, out], undefined, { host: { log() {} } });
    const start = performance.now();
    const status = e.main();
    const elapsed = performance.now() - start;
    assert.equal(status, 0);
    assert.deepEqual(readFileSync(out), expected);
    if (i >= 0) times.push(elapsed);
  }
  report('Compile median and p95 ms', times);
}

function runtime(modules) {
  const cases = modules.map(([name, bytes]) => {
    const mod = new WebAssembly.Module(bytes);
    return { name, e: new WebAssembly.Instance(mod).exports, times: [] };
  });
  // Equal work per batch. Rotate the first implementation every round.
  console.log('Depth, build, median and p95 ns/node');
  for (const n of [1, 4, 64, 4096]) {
    const nodes = 65536;
    for (const c of cases) c.times = [];
    for (let i = -8; i < 44; i++) {
      for (const c of cases) {
        let sum = 0;
        const start = performance.now();
        for (let j = 0; j < nodes / n; j++) sum += c.e.run(n);
        const elapsed = performance.now() - start;
        assert.equal(sum, nodes);
        if (i >= 0) c.times.push(elapsed * 1e6 / nodes);
      }
      cases.push(cases.shift());
    }
    for (const c of cases) report(n + ' ' + c.name, c.times);
  }
}

if (process.argv[2] === '--depth') {
  console.log(depth(readFileSync(0)));
}

export function measure(compiler, path, out, variants) {
  const modules = Object.entries(variants);
  console.log(process.version, process.arch);
  compileTime(compiler, path, out, variants.checked);
  runtime(modules);
  console.log('Requested stack KiB, build, observed depth (baseline tier)');
  for (const budget of [128, 256, 512]) {
    for (const [name, input] of modules) {
      const child = spawnSync(process.execPath,
        ['--stack-size=' + budget, '--liftoff-only',
         fileURLToPath(import.meta.url), '--depth'],
        { input, encoding: 'utf8', timeout: 30000 });
      if (child.error) throw child.error;
      assert.equal(child.status, 0, child.stderr);
      console.log(budget, name, child.stdout.trim());
    }
  }
}
