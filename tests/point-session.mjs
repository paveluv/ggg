// node tests/point-session.mjs [repl.wasm]
// Every rejected edit must preserve the running client.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { session } from '../host/js/ggg-session.js';
import { nodeImports } from '../host/node/node.mjs';
import { chezSession, schwaSession } from '../tools/session.mjs';

const dir = mkdtempSync('out/point-');
const lib = `(${dir.replace('/', ' ')} points)`;
const dispose = `
(func (dispose! [p (@own point)]) (effects read write release) (free! p))`;
const initial = `
(layout point [x i32] [y i32])
(func (make [x i32] [y i32]) -> (@own point) (effects alloc write)
  (new-owned point [x x] [y y]))
(func (read [p (@ point)]) -> i32 (effects read) (point.x p))
${dispose}`;

// Both layers keep the same offsets and machine types between revisions.
// Switching the child's field from i32 to a ticket changes who can release it.
function layered(linear) {
  return `
(handle ticket i32 (linear))
(layout child [stamp ${linear ? 'ticket' : 'i32'}])
(layout point [x i32] [kid (@own child)])
(func (make [x i32] [y i32]) -> (@own point) (effects alloc write)
  (let ([t ${linear ? '(wrap ticket y)' : 'y'}] [c (new-owned child [stamp t])])
    (new-owned point [x (+ x ${linear ? 2 : 1})] [kid c])))
(func (read [p (@ point)]) -> i32 (effects read) (point.x p))
${linear ? `
(func (dispose! [p (@own point)]) (effects read write release)
  (split-owned (m p) ([kid c])
    (free! m)
    (split-owned (s c) ([stamp t])
      (drop (unwrap ticket t))
      (free! s))))` : dispose}`;
}

function publish(body) {
  writeFileSync(`${dir}/points.schwa`,
    `(library ${lib} (checked) (export point make read dispose!))\n${body}\n`);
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
  await want('(layout owned [p (@own g:point)])', /defined owned/);
  await want(`(let ([p (g:make 42 9)])
    (with-owned ([b (new-owned owned [p p])]) (g:read (owned.p b))))`, '42');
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

  // Distinguish a foreign namesake from a local cycle on replacement.
  await want('(layout point [x i32])', /defined point/);
  await want('(layout point [x (@own g:point)])', /redefined point/);
  await want('(layout point [x (@own point)])', /S6005/);
  // Local points are read-only in a frame. The reader itself cannot
  // use its loan to form a longer-lived reference or leak raw bits.
  await want('(layout point [x i32])', /redefined point/);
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
  publish(initial + '\n(layout ring [next (@own ring)])');
  await want(s.load(lib), /S6005/);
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

const discard = `(func (discard) (effects alloc write release)
  (with-owned ([p (g:make 42 9)]) (nop)))`;
const inspect = `(func (inspect) -> i32 (effects alloc read write release)
  (with-cleanup ([p (g:make 42 9) g:dispose!]) (g:read p)))`;

const denied = /S6005: cannot free point\. Use a consuming procedure/;

async function structural(want) {
  await want(discard, /S6003: discard .*may read/);
  await want(`(func (drop! [p (@own g:point)]) (effects write release)
    (free! p))`, /S6003: drop! .*may read/);
  await want('(with-owned ([p (g:make 42 9)]) (g:read p))', '43');
}

async function explicit(want) {
  await want(inspect, /defined inspect/);
  await want('(inspect)', '44');
  await want('(free! (g:make 1 2))', denied);
  await want(discard, denied);
  await want('(func (bad [p (@own g:point)]) (split-owned (m p) () (free! m)))',
             /S6005: only the defining library can split/);
  for (const expr of [
    '(func (bad [p (@ g:point)]) (let ([c (g:point.kid p)]) (nop)))',
    '(func (bad [p (@ g:child)]) (nop))',
    '(func (bad [t g:ticket]) -> g:ticket t)',
  ]) await want(expr, /S4000/);
  await want('(inspect)', '44');
}

// Import operations alone. Both the return type and the cleanup plan
// must follow the library even though the session has its own point.
async function promises(want, s) {
  await want('(layout point [x i64])', /defined point/);
  await want(inspect, /defined inspect/);
  await want(discard, /defined discard/);
  await want(`(func (many) -> i32
    (let ([i 0]) (while (< i 10000) (discard) (inc! i)) (inspect)))`,
    /defined many/);
  await want('(many)', '42');

  publish(layered(false));
  await want(s.load(lib), /S6003: discard .*may read/);
  await want('(many)', '42');
  await want(discard.replace('alloc write', 'alloc read write'), /redefined/);
  await want(s.load(lib), /loaded /);
  await want('(many)', '43');

  publish(layered(true));
  await want(s.load(lib), denied);
  await want('(many)', '43');
  await want('(func (discard) (g:dispose! (g:make 42 9)))', /redefined/);
  await want(s.load(lib), /loaded /);
  await want('(many)', '44');
}

// A second point owns the first through a prefix. Only the child file
// changes. The heap must still recover with the new release plan.
const boxes = `(${dir.replace('/', ' ')} boxes)`;
const wrapper = `(library ${boxes} (checked) (layer 1)
  (import (prefix ${lib} src:)) (export point make read dispose!))
(layout point [child (@own src:point)])
(func (make [x i32] [y i32]) -> (@own point) (effects alloc write)
  (let ([c (src:make x y)]) (new-owned point [child c])))
(func (read [p (@ point)]) -> i32 (effects read)
  (src:read (point.child p)))
(func (dispose! [p (@own point)]) (effects read write release)
  (split-owned (m p) ([child c])
    (src:dispose! c)
    (free! m)))`;

async function across(want) {
  await want(inspect, /defined inspect/);
  await want(discard, /S6003: discard .*may read/);
  await want(discard.replace('alloc write', 'alloc read write'), /defined/);
  await want(`(func (many) -> i32
    (let ([i 0]) (while (< i 10000) (discard) (inc! i)) (inspect)))`,
    /defined many/);
  await want('(many)', '42');
}

async function reloadAcross(want, s) {
  await across(want);
  // The same name on each side is not a cycle during redefinition.
  await want(s.load(boxes), /loaded /);
  publish(layered(false));
  await want(s.load(lib), /loaded /);
  await want('(many)', '43');
  for (const [bad, reason] of [
    [layered(false).replace('(effects read)', '(effects read write)'), /S6003/],
    [layered(false).replace('(@ point)', '(@mut point)'), /S6005/],
    [layered(false).replace('write release', 'write release alloc'), /S6003/],
    [layered(true), denied],
  ]) {
    publish(bad);
    await want(s.load(lib), reason);
    await want('(many)', '43');
  }
  // Grant no new access to the child. Use the wrapper's public consumer.
  await want('(func (discard) (g:dispose! (g:make 42 9)))', /redefined/);
  await want(s.load(lib), /loaded /);
  await want('(many)', '44');
  await want('(free! (g:make 1 2))', denied);
  publish(initial);
  await want(s.load(lib), /loaded /);
  await want('(many)', '42');
  await want('(free! (g:make 1 2))', '');
}

const dynamic = readFileSync('tests/fixtures/dynamic/connections.schwa', 'utf8')
  .replace('(tests fixtures dynamic connections)', lib);
const install = text => writeFileSync(`${dir}/points.schwa`, text);

async function delivery(want) {
  await want(`(func (read [c (@ g:connection)]) -> i32 (effects read)
    (g:received c))`, /defined read/);
  await want(`(func (send [n i32]) -> i32
    (with-cleanup ([c (g:open-connection 1 n) g:finish!])
      (when (= n 0) (return (read c)))
      (read c)))`, /defined send/);
  await want('(send 42)', '42');
  await want('(send 0)', '0');
  await want('(g:settled)', '2');
  for (const [bad, reason] of [
    ['(unpack (p c) 0)', /S6006/],
    ['(g:connection.read c)', /S4000/],
    ['(g:finish! c) 0', /S6005/],
  ]) {
    await want(`(func (read [c (@ g:connection)]) -> i32 ${bad})`, reason);
    await want('(send 42)', '42');
  }
  await want('(g:settled)', '5');
}

// Both engines can retry a failed import without starting a new session.
async function importDelivery(want) {
  const statement = `(import (prefix ${lib} g:))`;
  for (const [bad, reason] of [
    [dynamic.replace('[c (@ C)]', '[c (@mut C)]'), /S6006|S6005/],
    [dynamic.replace('(effects read)', '(effects read write)'), /S6003/],
  ]) {
    install(bad);
    await want(statement, reason);
    await want('(g:settled)', /S4000/);
  }
  install(dynamic);
  await want(statement, /imported/);
  await delivery(want);
}

async function reloadDelivery(want, s) {
  await delivery(want);
  const changed = dynamic.replace('(full.bytes c)', '(+ (full.bytes c) 1)');
  install(changed);
  await want(s.load(lib), /loaded /);
  await want('(send 42)', '43');
  // None of these edits changes a Wasm function signature. The first
  // two invalidate the private implementation, the last two its client.
  for (const [from, to, reason] of [
    ['[c (@ C)]', '[c (@mut C)]', /S6006|S6005/],
    ['(effects read)', '(effects read write)', /S6003/],
    ['[c (@ connection)]', '[c (@mut connection)]', /S6005/],
    ['(effects read)\n  (unpack', '(effects read write)\n  (unpack', /S6003/],
  ]) {
    const bad = dynamic.replace(from, to);
    assert.notEqual(bad, dynamic);
    install(bad);
    await want(s.load(lib), reason);
    await want('(send 42)', '43');
    await want('(send 0)', '0');
  }
  install(dynamic);
  await want(s.load(lib), /loaded /);
  await want('(send 42)', '42');
}

try {
  publish(initial);
  const args = ['(checked)', `(import (prefix ${lib} g:))`];
  const wasm = () => schwaSession(args, process.argv[2]);
  await exercise(chezSession(args), imports);
  await exercise(wasm(), imports);
  await exercise(wasm(), reload);
  const ops = ['(checked)',
               `(import (prefix (only ${lib} make read dispose!) g:))`];
  await exercise(schwaSession(ops, process.argv[2]), promises);
  publish(layered(false));
  await exercise(chezSession(args), structural);
  await exercise(wasm(), structural);
  publish(layered(true));
  await exercise(chezSession(args), explicit);
  await exercise(wasm(), explicit);
  await exercise(chezSession(['(checked)']), importDelivery);
  await exercise(schwaSession(['(checked)'], process.argv[2]), importDelivery);
  await exercise(wasm(), reloadDelivery);
  publish(initial);
  writeFileSync(`${dir}/boxes.schwa`, wrapper);
  const boxed = ['(checked)', `(import (prefix ${boxes} g:))`];
  await exercise(chezSession(boxed), across);
  await exercise(schwaSession(boxed, process.argv[2]), reloadAcross);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('opaque loans, release contracts and rollback agree');
