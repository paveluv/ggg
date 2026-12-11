// tests/offsets.mjs - holds a buffer's thing by a count to one load or
// store by the count's bytes, with the buffer's address in its offset
// (tests/compile.sh runs this, of the module that both compilers made
// of tests/compile/offsets.schwa):
//
//   node tests/offsets.mjs out/compile-offsets.wasm
//
// Functions are held to their bytes, and then what each does is tried;
// and a count below 0, which is before the buffer, stops the module.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bytes = readFileSync(process.argv[2]);
const { exports: offsets } = new WebAssembly.Instance(
  new WebAssembly.Module(bytes));

let at = 8;
function count() {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = bytes[at++];
    value += (byte & 127) * 2 ** shift;
    if (byte < 128) return value;
  }
}

const exported = new Map();
const bodies = [];
while (at < bytes.length) {
  const section = bytes[at++];
  const end = count() + at;
  if (section === 7) {
    for (let left = count(); left > 0; left--) {
      const length = count();
      const name = bytes.toString('utf8', at, at + length);
      at += length;
      const kind = bytes[at++];
      const index = count();
      if (kind === 0) exported.set(name, index);
    }
  } else if (section === 10) {
    for (let left = count(); left > 0; left--) {
      const size = count();
      bodies.push(bytes.subarray(at, at + size));
      at += size;
    }
  }
  at = end;
}

function body(name, wanted) {
  assert.equal(bodies[exported.get(name)]?.toString('hex'),
               wanted.replaceAll(' ', ''), name);
}

// words is at 16, vectors at 48, pairs at 80: (shl i 2), and the load
// or the store 16 bytes in
body('read-word',       '00 20 00 41 02 74 28 02 10 0b');
body('write-word',      '00 20 00 41 02 74 20 01 36 02 10 0b');
body('read-word-after', '00 20 00 41 02 74 28 02 10 0b');
body('load-word',       '00 20 00 41 02 74 28 02 10 0b');
body('store-word',      '00 20 00 41 02 74 20 01 36 02 10 0b');
body('load-next',       '00 20 00 41 02 74 28 02 14 0b');
body('add-word',        '00 20 00 41 02 74 20 01 fe 1e 02 10 0b');
// a pair's second, 4 bytes into it
body('read-second',     '00 20 00 41 03 74 28 02 54 0b');
body('write-second',    '00 20 00 41 03 74 20 01 36 02 54 0b');
body('load-vector',     '00 20 00 41 04 74 fd 00 04 30 fd 1f 01 0b');
// the third word's place, 24, and the sum
body('read-from-third', '00 41 18 20 00 41 02 74 6a 28 02 00 0b');

const memory = new DataView(offsets.memory.buffer);
for (let k = 0; k < 8; k++) memory.setInt32(16 + 4 * k, 100 + k, true);
assert.equal(offsets['read-word'](3), 103);
assert.equal(offsets['read-word-after'](3), 103);
assert.equal(offsets['load-word'](5), 105);
assert.equal(offsets['load-next'](5), 106);
offsets['write-word'](2, -7);
assert.equal(memory.getInt32(24, true), -7);
offsets['store-word'](6, 9);
assert.equal(memory.getInt32(40, true), 9);
assert.equal(offsets['add-word'](1, 5), 101);
assert.equal(memory.getInt32(20, true), 106);
memory.setInt32(80 + 8 * 2 + 4, 77, true);
assert.equal(offsets['read-second'](2), 77);
offsets['write-second'](3, 55);
assert.equal(memory.getInt32(80 + 8 * 3 + 4, true), 55);
memory.setFloat32(48 + 16 + 4, 2.5, true);
assert.equal(offsets['load-vector'](1), 2.5);
// before the third word is the second
assert.equal(offsets['read-from-third'](-1), 106);
// before the buffer's first is past what memory has
for (const [name, ...args] of [['read-word', -1], ['write-word', -1, 0],
                               ['load-word', -2], ['add-word', -1, 1],
                               ['read-second', -1], ['load-vector', -1]]) {
  assert.throws(() => offsets[name](...args), WebAssembly.RuntimeError, name);
}

console.log('a buffer\'s thing by a count is one load or store, with the ' +
            'buffer\'s address in its offset');
