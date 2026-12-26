// A buffer can fill most of an address space without a large Wasm file.
// Validate its memory minimum without instantiating a multi-GiB memory.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync }
  from 'node:fs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
const dir = mkdtempSync('out/extent-');
const file = dir + '/example.schwa';
const output = dir + '/example.wasm';

function test(defs, expected, body = '0') {
  writeFileSync(file, '(module (' + dir.replace('/', ' ') + ' example))\n' +
    defs + '\n(func (f) -> i32 ' + body + ')\n(expose "f" f)\n');
  let first;
  for (const [cmd, ...args] of [
    [process.execPath, 'tools/run.mjs', compiler, file, output],
    ['scheme', '--script', 'meta/build.ss', file, output.slice(4, -5)],
  ]) {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 30000 });
    if (r.error) throw r.error;
    const text = (r.stdout + r.stderr).replace(/^Exception in schwa: /, '');
    const why = readFileSync(file, 'utf8') + text;
    if (typeof expected === 'string') {
      assert.equal(r.status, 1, why);
      assert.ok(text.startsWith(file + ':' + expected), why);
      assert.ok(!existsSync(output));
      if (first) assert.equal(text, first);
      first = text;
    } else {
      assert.equal(r.status, 0, why);
      assert.ok(text.endsWith(expected + ' bytes of memory laid out\n'), why);
      const bytes = readFileSync(output);
      assert.ok(WebAssembly.validate(bytes));
      if (first) assert.deepEqual(bytes, first);
      first = bytes;
      // Single default unshared memory, minimum in unsigned LEB128.
      const pages = Math.ceil(expected / 65536);
      const leb = [];
      for (let n = pages; n; n >>>= 7) {
        leb.push((n & 127) | (n >= 128 ? 128 : 0));
      }
      assert.ok(bytes.includes(Buffer.from([5, 2 + leb.length, 1, 0, ...leb])));
    }
  }
}

try {
  test('(layout empty)\n(buffer xs empty 2)', '3: a buffer needs a positive');
  test('(buffer xs i32 4611686018427387905)', '2: a buffer holds');
  test('(layout x [a i32 4611686018427387905])', '2: a field holds');
  test('(layout x [a i32] [b u8 2147483643])', '2: a record is too large');
  test('(buffer xs i32 0)', 16, '(i32 xs)');
  test('(buffer xs i32 536870911)', 2147483660, '(i32 xs)');
  const first = '(buffer xs u8 2147483647)\n';
  const last = first + '(buffer ys u8 2147483631)';
  const sum = '(+ (i32 xs) (i32 ys))';
  const tooFar = ': the static layout exceeds the Wasm32 address range';
  test(last, 4294967295, sum);
  test(first + '(buffer ys u8 2147483632)', '3' + tooFar, sum);
  // Aligning a zero-size buffer would itself reach 2^32.
  test(last + '\n(buffer zs u8 0)', '4' + tooFar, '(+ ' + sum + ' (i32 zs))');
  test(last + '\n(data zs i32 7)', '4' + tooFar, '(+ ' + sum + ' (i32 zs))');
  console.log('buffer extents, padding and Wasm32 memory limits agree');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
