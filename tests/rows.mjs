// node tests/rows.mjs [compiler.wasm]
import assert from 'node:assert/strict';
import { bodies, build, cleanup, instantiate } from './checked-build.mjs';

const point = '(layout point [x i32] [y i32])\n';
const corners = point + `(data corners point
  (row [x 0] [y 0])
  (row [y 10] [x 20]))`;
const get = expr => `
(func (get) -> i32 ${expr})
(expose "get" get)`;

function examples() {
  const input = corners + `
(const y-byte (offset-of point.y))
(func (offset) -> i32 y-byte)
(expose "offset" offset)` + get('(point.y corners)');
  const checked = build(input);
  const raw = build(input, undefined, '');
  // Ordinary positional rows and named rows describe the same bytes.
  const positional = point + '(data corners point (0 0) (20 10))';
  assert.deepEqual(build(positional + input.slice(corners.length),
                         undefined, ''), raw);
  assert.deepEqual(bodies(checked), bodies(raw));
  const e = instantiate(checked);
  assert.equal(e.offset(), 4);
  const words = new Int32Array(e.memory.buffer, 16, 4);
  assert.deepEqual([...words], [0, 0, 20, 10]);
  words[1] = 71;
  assert.equal(e.get(), 71);

  // Compare with loads on a zeroed buffer. No runtime constructor,
  // hidden tag, range check or padding store is needed.
  const control = build(point + '(buffer corners point 2)' +
    input.slice(corners.length).replace('(offset-of point.y)', '4'),
    undefined, '');
  assert.deepEqual(bodies(checked), bodies(control));

  // Slot assignment observes evaluation order independently of layout.
  // Outside typed data, row is still an ordinary user-defined word.
  const slots = instantiate(build(`(signature (op) -> i32)
(func (left) -> i32 40)
(func (right) -> i32 2)
(layout actions [a i32] [b i32])
(data keys actions (row [b (function op right)] [a (function op left)]))
(func (row) -> i32 (op (actions.a keys)))
(func (read) -> (i32 i32 i32)
  (values (actions.a keys) (actions.b keys)
          (+ (row) (op (actions.b keys)))))
(expose "read" read)`, undefined, ''));
  assert.deepEqual(slots.read(), [2, 1, 42]);

  const padded = `(layout header [a i8] [b u16])
(layout item (sub header) [c u8] [d i16] [e i64] [f f32] [g f64])
(layout pair [before i32] [child item] [last i8])
(data items pair (row
  [last -128] [before 4294967295]
  [child (row [g -3.25] [b 65535] [a -128] [d -32768]
              [c 255] [e 4294967297] [f 0.625])]))
(func (where) -> i32 (i32 items))
(expose "where" where)`;
  const view = instantiate(build(padded, undefined, ''));
  const bytes = Buffer.alloc(48);
  bytes.writeUInt32LE(4294967295);
  bytes.writeInt8(-128, 8);
  bytes.writeUInt16LE(65535, 10);
  bytes.writeUInt8(255, 12);
  bytes.writeInt16LE(-32768, 14);
  bytes.writeBigInt64LE(4294967297n, 16);
  bytes.writeFloatLE(0.625, 24);
  bytes.writeDoubleLE(-3.25, 32);
  bytes.writeInt8(-128, 40);
  assert.deepEqual(Buffer.from(view.memory.buffer, view.where(), 48), bytes);

  // An address is placed after checking. A non-null field may not be
  // omitted even if its backing bytes would have been zero.
  const refs = `(layout link [p (@ point)] [q (@? point)] [r (@? point)])
(data refs link (row [q corners] [p corners] [r none]))`;
  const linked = instantiate(build(corners + '\n' + refs +
    get('(+ (point.y (+ (link.p refs) 1)) (point.x (sure (link.q refs))))'),
    undefined, ''));
  assert.equal(linked.get(), 10);
  const safe = `(layout leaf [link (@? point)])
(layout sample [id i32] [leaf leaf] [more (@? i32) 2])
(buffer samples sample 1)
(buffer doubles f64 3)
(buffer slots (@? point) 3)`;
  assert.equal(instantiate(build(corners + '\n' + refs + '\n' + safe +
    get('(sample.id samples)'))).get(), 0);
  console.log('static data, zero padding, offsets and scalar reads agree');
}

function errors() {
  let n = 0;
  function reject(text, reason, mode = '(checked)', expr = '0') {
    build(text + get(expr), reason, mode);
    n++;
  }
  for (const [kind, v] of [
    ['i8', -129], ['i8', 128], ['u8', -1], ['u8', 256],
    ['u16', 65536], ['i16', -32769], ['i16', 32768],
    ['i32', '4294967296'], ['i64', '1.5'], ['f32', 'none'],
  ]) {
    reject(`(layout p [x ${kind}]) (data t p (row [x ${v}]))`,
           /S5001: p: invalid field x/);
  }
  for (const [item, why] of [
    ['(row [x 1])', 'missing field y'],
    ['(row [x 1] [x 2])', 'duplicate field x'],
    ['(row [z 3])', 'unknown field z'],
    ['(row [x])', 'expected .field value.'],
    ['(row [x (run)] [y 1])', 'invalid field x'],
    ['(row [y 1] [x ((@ i32) 16)])', 'invalid field x'],
  ]) {
    reject(point + '(func (run) -> i32 3)\n(data t point ' + item + ')',
           new RegExp('S5001: point: ' + why), '');
  }
  reject(point + '(data t point 42)', /S5001: point: expected row/);
  const ptr = '(layout link [p (@ i32)])\n';
  for (const body of [
    '(buffer a (@ i32) 1)', '(buffer a link 1)',
    '(layout q (sub link)) (buffer a q 1)',
    '(layout q [x link]) (buffer a q 1)',
    '(layout q [x link 2]) (buffer a q 1)',
    '(layout q [x (@ i32) 4]) (buffer a q 1)',
  ]) reject(ptr + body, /S5002/);
  reject(ptr + '(data a link (row))', /S5001: link: missing field p/);
  for (const p of ['none', '0', 'wrong', 'empty', '((@ i32) 16)']) {
    reject(ptr + `(buffer wrong f32 1) (buffer empty i32 0)
(data a link (row [p ${p}]))`, /S5001: link: invalid field p/);
  }
  reject('(buffer n i32 1) (layout l [p (@ i32)] [b u8])\n' +
         '(data a l (row [p n] [b 256]))', /invalid field b/);
  reject(point + '(buffer n i32 1) (macro (addr x) (i32 x))\n' +
         '(data t point (row [x (addr n)] [y 1]))', /invalid field x/);
  reject('(layout p [x u8 2000000000]) (data t p (row [x 2]))',
         /unsupported field x/);
  reject('(layout p [x u8 2000000000]) (data t p (row) (row))',
         /rows are too large/);
  reject(point + '(data t point)', /S4000/, '(checked)', '(point.x t)');
  reject(point + '(buffer t point 0)', /S4000/, '(checked)', '(point.x t)');
  reject(corners, /S5001/, '(checked)', '(offset-of point.z)');
  reject(corners, /S5001/, '(checked)', '(offset-of point.x 1)');
  for (const expr of ['(slice-len corners)', '(i32 corners)',
                      '(point.x (+ corners 1))', '(point.x 16)',
                      '(let ([corners 0]) (point.x corners))',
                      '(begin (set! (point.x corners) 1) 0)']) {
    reject(corners, /S4000/, '(checked)', expr);
  }
  console.log(n, 'invalid constructors and checked accesses refused');
}

try {
  examples();
  errors();
} finally {
  cleanup();
}
