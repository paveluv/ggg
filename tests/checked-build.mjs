// Both checked suites build with Schwa and Chez in their own scratch directory.
// Require identical Wasm or the same class of rejection with no stale file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

export const args = process.argv.slice(2);
const compiler = args.find(a => !a.startsWith('--')) ?? 'out/schwac.wasm';
export const dir = mkdtempSync('out/checked-');
const input = dir + '/sample.schwa';
const output = dir + '/sample.wasm';
const name = dir.replace('/', ' ') + ' sample';

export function run(cmd, args, input) {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  return r;
}

export function compile(path, error) {
  let first;
  for (const [cmd, ...args] of [
    [process.execPath, 'tools/run.mjs', compiler, path, output],
    ['scheme', '--script', 'meta/build.ss', path, output.slice(4, -5)],
  ]) {
    const r = run(cmd, args);
    const text = r.stdout + r.stderr;
    const why = cmd + '\n' + readFileSync(path, 'utf8') + '\n' + text;
    assert.equal(r.status, error ? 1 : 0, why);
    if (error) {
      assert.match(text, error, why);
      assert.ok(!existsSync(output), why);
    } else {
      const bytes = readFileSync(output);
      if (first) assert.deepEqual(bytes, first, why);
      first = bytes;
    }
  }
  return first;
}

export function build(body, error, clauses = '(checked)') {
  writeFileSync(input, `(module (${name}) ${clauses})\n${body}\n`);
  return compile(input, error);
}

export function instantiate(bytes) {
  const mod = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  const exports = new WebAssembly.Instance(mod).exports;
  assert.ok(exports.memory instanceof WebAssembly.Memory);
  assert.ok(!(exports.memory.buffer instanceof SharedArrayBuffer));
  return exports;
}

export function bodies(bytes) {
  let p = 8;
  function uint() {
    let x = 0;
    for (let k = 0; k < 5; k++) {
      const b = bytes[p++];
      x += (b & 127) * 2 ** (7 * k);
      if (b < 128) return x;
    }
    throw Error('bad length');
  }
  while (p < bytes.length) {
    const section = bytes[p++];
    const end = uint() + p;
    if (section === 10) {
      const result = Array.from({ length: uint() }, () => {
        const size = uint(), start = p;
        p += size;
        return bytes.subarray(start, p);
      });
      assert.equal(p, end);
      return result;
    }
    p = end;
  }
  throw Error('missing code section');
}

// Compose the hand-written heap with a client that chooses its own
// static buffers. Only the sentinel and first block addresses move.
export function releaseReference(name, offset = 0) {
  const file = part => readFileSync('tests/reference-' + part + '.wat', 'utf8');
  const heap = file('release-heap').replace(/i32\.const (16|32)\)/g,
    (_, n) => `i32.const ${Number(n) + offset})`);
  const wat = dir + '/reference.wat';
  writeFileSync(wat, file(name).replace('  ;; Include reference-release-heap.wat here.',
                                       () => heap));
  return assembleFile(wat);
}

export function assemble(name) {
  return assembleFile('tests/reference-' + name + '.wat');
}

function assembleFile(path) {
  const control = dir + '/reference.wasm';
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "${path}" "${control}")
`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  assert.ok(existsSync(control), r.stdout + r.stderr);
  return readFileSync(control);
}

export function cleanup() {
  rmSync(dir, { recursive: true, force: true });
}
