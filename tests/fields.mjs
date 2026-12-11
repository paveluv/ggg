// tests/fields.mjs - holds a field of a record in a record to one load
// or store (tests/compile.sh runs this, of the module that both
// compilers made of tests/compile/fields.schwa):
//
//   node tests/fields.mjs out/compile-fields.wasm
//
// Functions are held to their bytes, and then what each does is tried
// on records that are written where the module's memory has room.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bytes = readFileSync(process.argv[2]);
const { exports: fields } = new WebAssembly.Instance(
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

// no variables; the parameters, and one load or store 16 bytes in
body('read-field',  '00 20 00 28 02 10 0b');
body('write-field', '00 20 00 20 01 36 02 10 0b');
// in memory 1, of i64 addresses
body('read-far',    '00 20 00 28 42 01 10 0b');
body('write-far',   '00 20 00 20 01 36 42 01 10 0b');
// a place kept in a field is read, and then its field
body('read-link',   '00 20 00 28 02 00 28 02 04 0b');
// a call that is written out, given the record in the record
body('read-inline', '00 20 00 28 02 10 0b');

const memory = new DataView(fields.memory.buffer);
memory.setInt32(48, 31, true);
assert.equal(fields['read-field'](32), 31);
fields['write-field'](32, -123);
assert.equal(memory.getInt32(48, true), -123);
fields['write-far'](32n, 456);
assert.equal(fields['read-far'](32n), 456);
assert.equal(fields['read-field'](32), -123);
assert.equal(fields['leaf-place'](32), 44);
memory.setInt32(72, 128, true);
memory.setInt32(132, 99, true);
assert.equal(fields['read-link'](72), 99);
assert.equal(fields['write-after-visit'](32), 11);
assert.equal(fields['read-inline'](32), 1);
assert.equal(fields['place-inline'](32), 44);
// a second tree at 160, its value at 176
memory.setInt32(176, 7, true);
assert.equal(fields['set-inline'](32, 160), 1007);
assert.equal(fields['keep-inline'](32, 160), 107);
assert.equal(fields['set-after'](32, 160), 1);
// a row at 200 of three leaves, their values at 208, 216 and 224
memory.setInt32(200, 3, true);
memory.setInt32(208, 1, true);
memory.setInt32(216, 2, true);
memory.setInt32(224, 4, true);
assert.equal(fields['sum-row'](200), 124);

console.log('a field of a record in a record is one load or store, and ' +
            'so where a call that is written out was given the record');
