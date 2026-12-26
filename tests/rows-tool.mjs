// node tests/rows-tool.mjs after ./build tool
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from '../tools/schwa-tool.mjs';

const dir = mkdtempSync('out/rows-tool-');
const path = dir.replace('/', ' ');
const file = dir + '/input.schwa';
const lib = dir + '/shapes.schwa';

function check(body, clause = '') {
  writeFileSync(file, `(module (${path} input) ${clause})
;; coordonnées
${body}
(func (f) -> i32 0)
(expose "f" f)
`.replaceAll('\n', '\r\n'));
  const { status, records } = request(['check', file]);
  assert.equal(status, 1, JSON.stringify(records));
  return records.filter(r => r.kind === 'diagnostic');
}

function span(at, text) {
  const start = readFileSync(at.file).lastIndexOf(text);
  assert.ok(start >= 0);
  assert.deepEqual(at.range, [start, start + Buffer.byteLength(text)]);
}

function verify(error, code, site, source, layout) {
  assert.equal(error.code, code, error.message);
  assert.equal(error.file, file);
  span(error, site);
  const [ref] = error.related;
  assert.equal(ref.reason, 'layout definition');
  assert.equal(ref.file, source);
  span(ref, layout);
  assert.deepEqual(error.edits, []);
}

try {
  // The second declaration on the same line, in a different source.
  const packet = '(layout packet [n u8] [x i32])';
  writeFileSync(lib, `(library (${path} shapes) (layer 1) (export packet))
;; élément
(layout other [a i32]) ${packet}
`);
  const [dup, unknown, missing, range, next] = check(
    `(data a packet (row [x 1] [n 2] [x 1]))
(data b packet (row [n 3] [z 0]))
(data c packet (row [x 4]))
(data d packet (row [x 0] [n 256]))
(func (bad) -> i32 (absent))`, `(import (${path} shapes))`);
  for (const [error, site] of [[dup, '[x 1]'], [unknown, '[z 0]'],
                              [missing, '(row [x 4])'], [range, '[n 256]']]) {
    verify(error, 'S5001', site, lib, packet);
  }
  // Recovery must clear the previous layout.
  assert.deepEqual(next.related, []);

  const link = '(layout link [dest (@ i32)])';
  const buffer = '(buffer links link 1)';
  const [unsafe] = check(link + '\n' + buffer, '(checked)');
  verify(unsafe, 'S5002', buffer, file, link);

  const leaf = '(layout leaf (sub node))';
  const inspect = '(offset-of leaf.tag)';
  const [tag] = check(`(layout node [tag i32])
${leaf}
(sum-layout (node v) (sealed node.tag) [1 leaf])
(func (inspect) -> i32 ${inspect})`, '(checked)');
  verify(tag, 'S5003', inspect, file, leaf);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('row errors identify the initializer and its layout');
