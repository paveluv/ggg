// tests/compile/updates.schwa, built by both compilers in tests/compile.sh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bytes = readFileSync(process.argv[2]);
const { instance: { exports: u } } = await WebAssembly.instantiate(bytes);
assert.deepEqual(u.update(), [1, 11, 30]);
assert.deepEqual(u.order(), [12, 8]);
assert.deepEqual(u.field(), [1, 0]);
assert.deepEqual(u.offset(), [1, 10, 37]);
assert.deepEqual(u.collected(), [112, 4, 18, 20]);
assert.deepEqual(u.inlined(5), [8, 6, 5]);
assert.throws(u['bad-load'], WebAssembly.RuntimeError);
assert.equal(u.after()[0], 0);
assert.throws(u['bad-delta'], WebAssembly.RuntimeError);
assert.deepEqual(u.after(), [1, 42]);
assert.deepEqual(u.indexed(1), [1, 38]);
assert.throws(() => u.indexed(-1), WebAssembly.RuntimeError);
assert.equal(u.after()[0], 1);
console.log('updates read and write one place, in order');
