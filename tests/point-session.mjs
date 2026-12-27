// node tests/point-session.mjs [repl.wasm]
// Every rejected edit must preserve the running client.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { session } from '../host/js/ggg-session.js';
import { nodeImports } from '../host/node/node.mjs';
import { chezSession, schwaSession } from '../tools/session.mjs';

const dir = mkdtempSync('out/point-');
const lib = `(${dir.replace('/', ' ')} points)`;
const initial = `
(layout point [x i32] [y i32])
(func (make [x i32] [y i32]) -> (@own point) (effects alloc write)
  (new-owned point [x x] [y y]))
(func (read [p (@ point)]) -> i32 (effects read) (point.x p))`;

function publish(body) {
  writeFileSync(`${dir}/points.schwa`,
    `(library ${lib} (checked) (export point make read))\n${body}\n`);
}

async function exercise(compiler, test) {
  const messages = [];
  let ran;
  const host = session({
    string: () => '',
    ran: () => ran(),
    said: (_, text) => messages.push(text),
    imports: (piece, memory, kept) =>
      nodeImports(piece, () => memory, [], memory, kept),
  });
  async function want(input, expected) {
    const reply = typeof input === 'string' ? compiler.statement(input) : input;
    const lines = (await reply).map(line => line.split('\t'));
    if (lines.some(([kind]) => kind === 'error')) {
      assert.ok(!lines.some(([kind]) => kind === 'piece'));
    }
    messages.length = 0;
    await new Promise(done => { ran = done; host.lines(lines); });
    const got = messages.join('\n');
    const why = input + '\n' + got;
    if (expected instanceof RegExp) assert.match(got, expected, why);
    else assert.equal(got, expected, why);
  }
  try {
    await want(compiler.begun, '');
    await test(want, compiler);
  } finally {
    compiler.end();
    host.end();
  }
}

const peek = '(func (peek [p (@ g:point)]) -> i32 (effects read) (g:read p))';
async function client(want) {
  await want(peek, /defined peek/);
  await want(`(func (relay [p (@ g:point)]) -> i32 (effects read)
    (peek p))`, /defined relay/);
  await want(`(func (one) -> i32 (effects alloc read write release)
    (with-owned ([p (g:make 42 9)]) (relay p)))`, /defined one/);
  // One missed eight-byte interval per call exhausts the heap.
  await want(`(func (run) -> i32
    (let ([i 0] [n 0])
      (while (< i 10000) (set! n (one)) (inc! i))
      n))`, /defined run/);
  await want('(run)', '42');
}

async function imports(want) {
  await client(want);
  for (const decl of [
    '(buffer storage g:point 1)',
    '(data fake g:point (row [x 1] [y 2]))',
    '(layout nested [p g:point])',
    '(layout owned [p (@own g:point)])',
    '(const pos (offset-of g:point.x))',
    '(func (bytes) -> i32 (size-of g:point))',
    '(func (raw [p (@ g:point)]) -> i32 (g:point.x p))',
    '(func (raw [p (@mut g:point)]) (set! (g:point.x p) 2))',
    '(func (forge) -> (@own g:point) (new-owned g:point [x 1] [y 2]))',
    `(func (forge) -> i32 (with-frame (r)
       (let ([p (new r g:point [x 1] [y 2])]) (g:read p))))`,
    '(func (leak [p (@ g:point)]) -> (@ g:point) p)',
    '(signature (cb [p (@ g:point)]) (effects read))',
    '(tag (lost [p (@ g:point)]))',
  ]) await want(decl, /S4000|S5001|S6005/);
  await want('(layout clone (sub g:point) [z i32])',
             /S4000|is not \(sub layout\)/);
  await want('(g:read 16)', /S6005/);
  await want('(macro (forge v) (new-owned g:point [x v] [y v]))',
             /defined forge/);
  await want('(with-owned ([p (forge 1)]) (g:read p))', /S4000|S6005/);
  await want(peek.replace('(@ ', '(@mut '), /S6005/);
  await want('(run)', '42');
  await want(peek.replace('read)', 'read write)'), /redefined/);
  await want('(run)', '42');

  // Local points are read-only in a frame. The reader itself cannot
  // use its loan to form a longer-lived reference or leak raw bits.
  await want('(layout point [x i32])', /defined point/);
  await want('(layout box [p (@ point)])', /defined box/);
  await want('(tag (lost [n i32]))', /defined lost/);
  await want('(signature (cb [n i32]) -> i32 (effects))', /defined cb/);
  await want('(func (id [n i32]) -> i32 n)', /defined id/);
  await want('(func (read [p (@ point)]) -> i32 (point.x p))', /defined read/);
  const frame = `(with-frame (r)
    (let ([p (new r point [x 42])]) (read p)))`;
  await want(frame, '42');
  for (const expr of [
    '(return p)', '(throw lost p)', '(cb (function cb id) p)',
    '(free! p) 0', '(set! (point.x p) 1) 0',
    '(with-frame (r) (let ([q (new r box [p p])]) 0))',
  ]) await want(`(func (bad [p (@ point)]) -> i32 ${expr})`, /S6005/);
  await want('(func (change! [p (@mut point)]) (set! (point.x p) 0))',
             /defined change!/);
  await want('(func (dispose! [p (@own point)]) (free! p))',
             /defined dispose!/);
  for (const op of ['change!', 'dispose!', 'free!']) {
    await want(frame.replace('(read p)', `(${op} p) 0`), /S6002|S6005/);
  }
  await want(frame, '42');
}

// The self-hosted session also reloads library files. Reorder and grow
// the private layout, updating the constructor and its release extent.
// The client code and the reader's source stay identical.
async function reload(want, s) {
  await client(want);
  const wider = initial.replace('[x i32] [y i32]', '[k i32] [y i32] [x i32]')
    .replace('[x x] [y y]', '[x (+ x 1)] [y y] [k 8]');
  publish(wider);
  await want(s.load(lib), /loaded /);
  await want('(run)', '43');
  await want('(g:point.x 16)', /S4000/);
  // Roll back a simultaneous representation and contract change.
  publish(initial.replace('[x i32] [y i32]', '[x i32] [kid (@own point)]'));
  await want(s.load(lib), /S4000: private layout needs scalar fields/);
  await want('(run)', '43');
  publish(initial.replace('(@ point)', '(@mut point)'));
  await want(s.load(lib), /S6005/);
  await want('(run)', '43');
  publish(initial.replace('(effects read)', '(effects read write)'));
  await want(s.load(lib), /S6003/);
  await want('(run)', '43');
  publish(initial);
  await want(s.load(lib), /loaded /);
  await want('(run)', '42');
}

try {
  publish(initial);
  const args = ['(checked)', `(import (prefix ${lib} g:))`];
  const wasm = () => schwaSession(args, process.argv[2]);
  await exercise(chezSession(args), imports);
  await exercise(wasm(), imports);
  await exercise(wasm(), reload);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('opaque loans, private layout edits and rollback agree');
