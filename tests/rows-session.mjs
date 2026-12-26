// node tests/rows-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function repl(flags, mode, input) {
  const args = ['tools/repl.mjs', ...flags, mode];
  const r = spawnSync(process.execPath, args,
                      { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout + r.stderr;
}

for (const flags of [[], ['--chez']]) {
  // Equal sizes and even identical bytes can describe different types.
  // Reordering fields must rebuild both the data and the offset. A
  // signedness change then invalidates the row without moving a field.
  const text = repl(flags, '(ggg base)', `
(layout rows-a [x i32])
(layout rows-b [x i32])
(buffer cells rows-a 1)
(buffer cells rows-b 1)
(rows-b.x cells)
(data numbers rows-a (row [x 11]))
(data numbers rows-b (row [x 11]))
(rows-b.x numbers)
(layout point [small i8] [wide i32])
(data one point (row [wide 42] [small -1]))
(const dx (offset-of point.small))
(func (value) -> i32 (+ (* dx 100) (point.wide one) (point.small one)))
(value)
(layout point [wide i32] [small i8])
(value)
(layout point [wide i32] [small u8])
(value)
(point.small one)
(layout pos [x i32] [y i32])
(const delta (offset-of pos.y))
(layout pos [x i32])
delta
(data nums i32 11)
(layout box [p (@ i32)])
(data record box (row [p nums]))
(func (fetch) -> i32 (^ (box.p record)))
(fetch)
(data nums i32 42)
(fetch)
(data nums f32 42)
(fetch)
`);
  assert.match(text, /> \(rows-b\.x cells\)\n0\n/);
  assert.match(text, /> \(rows-b\.x numbers\)\n11\n/);
  const values = [...text.matchAll(/^> \(value\)\n(\d+)/gm)];
  assert.deepEqual(values.map(m => +m[1]), [41, 441, 441], text);
  assert.match(text, /S5001: point: invalid field small/);
  assert.match(text, /> \(point\.small one\)\n-1/);

  assert.match(text, /S5001: offset-of needs a layout field/);
  assert.match(text, /> delta\n4\n/);
  assert.match(text, /S5001: box: invalid field p/);
  const reads = [...text.matchAll(/^> \(fetch\)\n(\d+)/gm)];
  assert.deepEqual(reads.map(m => +m[1]), [11, 42, 42], text);

  // A required place invalidates a buffer two layouts away. The
  // rejected edit must leave the original nullable layout in scope.
  const checked = repl(flags, '(checked)', `
(layout source [ptr (@? i32)])
(layout item (sub source) [n i32])
(layout holder [child item])
(buffer store holder 1)
(layout source [ptr (@ i32)])
(buffer after holder 1)
`);
  assert.match(checked, /> \(buffer store holder 1\)\ndefined store/);
  assert.match(checked, /S5002: buffer element requires construction/);
  assert.match(checked, /> \(buffer after holder 1\)\ndefined after/);
}
console.log('row types, offsets and required fields follow session edits');
