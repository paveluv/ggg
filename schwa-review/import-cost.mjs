// node schwa-review/import-cost.mjs BASELINE [pairs] [--new-first]
// Both trees need out/schwac.wasm. The flag reverses module construction.
// Compile the baseline inputs with both compilers. Alternate order, cache
// Wasm compilation, instantiate afresh and time only main including I/O.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nodeInstance } from '../host/node/node.mjs';

const args = process.argv.slice(2);
const reverse = args.at(-1) === '--new-first';
if (reverse) args.pop();
assert.ok(args.length <= 2);
const [base, rounds = '61'] = args;
const n = Number(rounds);
assert.ok(base && Number.isSafeInteger(n) && n > 0);
const root = process.cwd(), path = 'out/schwac.wasm';
const wasm = [base, root].map(d => readFileSync(resolve(d, path)));
const compilers = [];
for (const j of reverse ? [1, 0] : [0, 1]) {
  compilers[j] = new WebAssembly.Module(wasm[j]);
}
process.chdir(base);
const dir = mkdtempSync('out/imports-');
const out = dir + '/sample.wasm';
const file = name => dir + '/' + name + '.schwa';
const id = name => '(' + dir.replace('/', ' ') + ' ' + name + ')';

// Each of 32 clients imports the same 1,024 exports. A client uses
// one of them and the top level verifies the sum of all 32 results.
function sample(kind) {
  const xs = Array.from({ length: 1024 }, (_, i) => 'x' + i);
  const lib = id('source');
  writeFileSync(file('source'),
    `(library ${lib} (layer 0) (export ${xs.join(' ')}))\n` +
    xs.map((x, i) => `(const ${x} ${i + 1})`).join('\n'));
  const even = xs.filter((_, i) => i % 2 === 0).join(' ');
  const odd = xs.filter((_, i) => i % 2).join(' ');
  const spec = {
    whole: lib,
    only: `(only ${lib} ${even})`,
    except: `(except ${lib} ${odd})`,
    prefix: `(prefix ${lib} p:)`,
  }[kind];
  const clients = [];
  let sum = '0';
  for (let i = 0; i < 32; i++) {
    const name = 'client' + i, f = 'value' + i;
    clients.push(id(name));
    const x = (kind === 'prefix' ? 'p:' : '') + xs[2 * i];
    writeFileSync(file(name),
      `(library ${id(name)} (layer 1) (import ${spec}) (export ${f}))\n` +
      `(func (${f}) -> i32 ${x})\n`);
    sum = `(+ ${sum} (${f}))`;
  }
  writeFileSync(file('run'),
    `(module ${id('run')} (import ${clients.join(' ')}))\n` +
    `(func (run) -> i32 ${sum})\n(expose "run" run)\n`);
  return file('run');
}

function stats(a) {
  const b = a.toSorted((x, y) => x - y);
  return [(b[n >> 1] + b[(n - 1) >> 1]) / 2, b[Math.ceil(.95 * n) - 1]];
}
function measure(label, source) {
  const times = [[], []];
  let expected = label === 'fixed-self' ? wasm[0] : null;
  for (let i = -10; i < n; i++) {
    for (const j of [i & 1, 1 - (i & 1)]) {
      const e = nodeInstance(compilers[j], [source, out], undefined,
                             { host: { log() {} } });
      const start = performance.now();
      const status = e.main();
      const elapsed = performance.now() - start;
      assert.equal(status, 0, label);
      if (i >= 0) times[j].push(elapsed);
      const result = readFileSync(out);
      rmSync(out);
      if (!expected) {
        expected = result;
        const m = new WebAssembly.Module(result);
        assert.equal(new WebAssembly.Instance(m).exports.run(), 1024);
      }
      assert.ok(result.equals(expected), label);
    }
  }
  const changes = times[0].map((t, i) => 100 * (times[1][i] / t - 1));
  console.log(label, ...times.flatMap(stats).map(x => x.toFixed(3)),
              stats(changes)[0].toFixed(2) + '%');
}

try {
  console.log('case base-ms p95 new-ms p95 paired-median', n, 'pairs');
  measure('fixed-self', 'schwa/schwac.schwa');
  for (const kind of ['whole', 'only', 'except', 'prefix']) {
    measure(kind, sample(kind));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
  process.chdir(root);
}
