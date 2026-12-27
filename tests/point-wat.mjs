// node tests/point-wat.mjs [compiler.wasm]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  bodies, cleanup, compile, dir, instantiate, run,
} from './checked-build.mjs';

// Use the same handwritten heap as the direct and shared release tests.
// The point module also reserves space for its frame arena.
function reference() {
  const src = readFileSync('tests/reference-point.wat', 'utf8');
  const heap = readFileSync('tests/reference-release-heap.wat', 'utf8');
  const functions = heap.slice(heap.indexOf('  (func $owned-reset!'));
  const include = '  ;; Use functions from reference-release-heap.wat.';
  const wat = dir + '/point.wat', wasm = dir + '/point.wasm';
  writeFileSync(wat, src.replace(include, () => functions));
  const r = run('scheme', ['-q'], `(load "meta/load.ss")
(assemble-file "${wat}" "${wasm}")`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  return readFileSync(wasm);
}

function exercise(bytes) {
  const api = instantiate(bytes);
  const words = new DataView(api.memory.buffer);
  const word = address => words.getInt32(address, true);
  // Each arena holds at most 8,192 distinct points. Check both words,
  // the free list and reuse of the first frame slot on every call.
  for (let i = 0; i < 12000; i++) {
    const x = Math.imul(i, 0x9e3779b9), y = ~x;
    assert.equal(api['local-x'](x, y), x);
    assert.equal(word(65568), x);
    assert.equal(word(65572), y);
    assert.equal(api['heap-x'](y, x), y);
    assert.equal(word(65560), y);
    assert.equal(word(65564), x);
    assert.equal(word(20), 32);
    assert.equal(word(32), 65536);
    assert.equal(word(36), 0);
  }
}

try {
  const target = reference();
  const checked = compile('examples/point.schwa');
  assert.equal(target.length, 643);
  assert.deepEqual(checked, target);
  exercise(checked);
  console.log('shared point reader matches complete WAT,', target.length,
              'bytes, bodies', bodies(target).map(b => b.length).join('/'));
} finally {
  cleanup();
}
