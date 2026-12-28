// node tests/delivery.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  args, bodies, build, cleanup, compile, dir, instantiate, releaseReference,
} from './checked-build.mjs';

const path = 'examples/delivery.schwa';
const client = readFileSync(path, 'utf8').split('\n').slice(2).join('\n');
const name = dir.replace('/', ' ') + ' connections';
const clauses = `(checked) (import (${name}))`;
const library = from => readFileSync(from + '/connections.schwa', 'utf8')
  .replace(from.replaceAll('/', ' ') + ' connections', name);
const flat = library('examples/lib');
const nested = library('tests/fixtures');
const dynamic = library('tests/fixtures/dynamic');
function publish(code) {
  writeFileSync(dir + '/connections.schwa', code);
}

function exercise(bytes, early) {
  const e = instantiate(bytes);
  const heap = new DataView(e.memory.buffer);
  let total = 0;
  for (let i = 0; i < 12000; i++) {
    const id = Math.imul(i, 0x9e3779b9), n = i % 3 ? ~id : 0;
    const result = early ? (n < 0 ? -1 : Math.imul(2, n)) : n;
    assert.equal(e.deliver(id, n), result);
    total = (total + id) | 0;
    assert.equal(e.report(), total);
    assert.equal(heap.getInt32(20, true), 32);
    assert.equal(heap.getInt32(32, true), 65536);
    assert.equal(heap.getInt32(36, true), 0);
  }
}

function replacement() {
  // Change just the library file behind a single import. The client
  // binds an inferred owner. It never names a field or a ticket.
  let clientBodies;
  for (const [library, target, size] of [
    [flat, 'delivery', 596], [nested, 'delivery-nested', 623],
    [dynamic, 'delivery-existential', 755],
  ]) {
    const wat = releaseReference(target);
    assert.equal(wat.length, size);
    if (library === flat) assert.deepEqual(compile(path), wat);
    publish(library);
    const bytes = build(client, undefined, clauses);
    assert.deepEqual(bytes, wat);
    const tail = bodies(bytes).slice(-2);
    if (clientBodies) assert.deepEqual(tail, clientBodies);
    else clientBodies = tail;
    exercise(bytes, false);
    const changed = client.replace('(received c)', `
    (when (< (received c) 0) (return -1))
    (* 2 (received c))`);
    exercise(build(changed, undefined, clauses), true);
    console.log(target, 'matches complete WAT,', size, 'bytes');
  }
}

// Both concrete cases can be live together under the same opaque name.
function together() {
  publish(dynamic);
  const both = client.replace('[c (open-connection id n) finish!]',
    '[c (open-connection id n) finish!] [d (open-connection 1 0) finish!]')
    .replace('(received c)', '(- (received c) (received d))');
  const e = instantiate(build(both, undefined, clauses));
  for (let i = 1; i <= 12000; i++) {
    assert.equal(e.deliver(2, i), i);
    assert.equal(e.report(), 3 * i);
  }
  assert.equal(new DataView(e.memory.buffer).getInt32(32, true), 65536);
}

// Structural release must resolve its private size load in the defining
// library, even when a client uses the same names at different offsets.
function borrowing() {
  publish(`(library (${name}) (checked) (export make read box))
(layout box (exists E)
  [get (fn [a (@ E)] [b (@ E)] -> i32 (effects read))]
  [bytes allocation-size])
(layout item (sub box) [n i32])
(func (sum [a (@ item)] [b (@ item)]) -> i32 (+ (item.n a) (item.n b)))
(func (make [n i32]) -> (@own box)
  (pack box (new-owned item [get (function box.get sum)] [n n])))
(func (read [b (@ box)]) -> i32 (effects read)
  (unpack (p b) (call (box.get p) p p)))`);
  const use = `(checked) (import (only (${name}) make read))`;
  const code = `
(layout box [bytes i32])
(func (run [n i32]) -> i32 (effects alloc read write release)
  (with-owned ([b (make n)]) (read b)))
(expose "run" run)`;
  const e = instantiate(build(code, undefined, use));
  for (let i = 0; i < 12000; i++) assert.equal(e.run(i), 2 * i);
  assert.equal(new DataView(e.memory.buffer).getInt32(32, true), 65536);

  // The same private extent must also work below an ownership link.
  const nested = instantiate(build(`
(layout box [bytes i32] [kid (@own? src:box)])
(func (run [n i32]) -> i32 (effects alloc read write release)
  (let ([child (src:make n)])
    (with-owned ([b (new-owned box [bytes 0] [kid child])])
      (if-some (c (box.kid b)) (src:read c) -1))))
(expose "run" run)`, undefined,
    `(checked) (import (prefix (${name}) src:))`));
  for (let i = 0; i < 12000; i++) assert.equal(nested.run(i), 2 * i);
  assert.equal(new DataView(nested.memory.buffer).getInt32(32, true), 65536);
}

function privacy() {
  const entry = '(func (run) -> i32 42) (expose "run" run)';
  const proxy = dir.replace('/', ' ') + ' proxy';
  const use = `(checked) (import (prefix (only (${proxy}) a:connection) b:))`;
  const forward = `(library (${proxy}) (checked) (layer 1)
  (import (prefix (${name}) a:)) (export a:connection))`;
  writeFileSync(dir + '/proxy.schwa', forward);
  const sub = /S4000|is not \(sub layout\)/;
  const open = '(unpack (p c) 42)';
  for (const impl of [flat, nested, dynamic]) {
    publish(impl);
    build(`(func (peek [c (@ connection)]) -> i32 ${open})\n` + entry,
          /S6006/, clauses);
    build(`(macro (peek v) (unpack (p v) 42))
(func (bad [c (@ b:a:connection)]) -> i32 (peek c))\n` + entry, /S6006/, use);
    build(`(layout clone (sub b:a:connection) [x i32])\n` + entry, sub, use);
    // The error for an unrelated loan must not disclose a package.
    build(`(layout connection [x i32])
(func (read [p (@ connection)]) -> i32 (connection.x p))
(func (bad [c (@ b:a:connection)]) -> i32 (read c))\n` + entry, /S6005/, use);
  }
  for (const [code, why] of [
    ['(func (bad [c (@own b:a:connection)]) (unpack-owned (p c) 42))',
     /S6006/],
    ['(func (bad [c (@ b:a:connection)]) (b:a:connection.read c))', /S4000/],
    ['(func (bad) -> (@own b:a:connection) (new-owned b:a:connection))',
     /S6005/],
    ['(func (bad [c (@own b:a:connection)]) -> (@own b:a:connection) ' +
     '(pack b:a:connection c))', /S6006/],
  ]) build(code + '\n' + entry, why, use);
  // An importing library has exactly the same authority as a module.
  for (const [line, why] of [
    ['(layout clone (sub a:connection) [x i32])', sub],
    [`(func (peek [c (@ a:connection)]) -> i32 ${open})`, /S6006/],
  ]) {
    writeFileSync(dir + '/proxy.schwa', forward + '\n' + line);
    build(entry, why, use);
  }

  // A macro can name private fields lexically. It cannot grant the
  // caller permission to use them, even on a mutable loan.
  for (const [body, why] of [
    [open, /S6006/],
    ['(connection.read c)', /S4000: private layout/],
    ['(set! (connection.read c) 1) 42', /S4000: private layout/],
    ['(offset-of connection.finish)', /S4000: private layout/],
  ]) {
    publish(dynamic.replace('export connection', 'export peek connection')
      + `\n(macro (peek c) (begin ${body}))`);
    build('(func (bad [c (@mut connection)]) -> i32 (peek c))\n' + entry,
          why, clauses);
  }
  // A hidden constructor might otherwise give a macro authority to
  // repack a concrete result that the client cannot spell.
  publish(dynamic.replace('export connection', 'export forge connection') + `
(macro (forge) (pack connection (fresh)))
(func (fresh) -> (@own empty)
  (let ([t (wrap ticket 1)])
    (new-owned empty [read (function connection.read zero)]
                     [finish (function connection.finish close-empty)]
                     [auth t])))`);
  build('(func (bad) -> (@own connection) (forge))\n' + entry,
        /S6006/, clauses);
  for (const field of ['connection.read', 'full.finish', 'empty.auth']) {
    publish(dynamic.replace('export connection', 'export ' + field));
    build(entry, /S4000: private checked definition/, clauses);
  }
  publish(flat + '\n(layout clone (sub connection) [n i32])');
  build(entry, /S6006/, clauses);
  for (const [from, to, why] of [
    ['[c (@ C)]', '[c (@mut C)] [d (@ C)]', /S6006/],
    ['connection.read count', 'connection.read zero', /S6006/],
    ['(effects read)', '(effects read write)', /S6003/],
  ]) {
    publish(dynamic.replace(from, to));
    build(entry, why, clauses);
  }
  console.log('opaque openings, slots, aliases and re-exports checked');
}

function diagnostics() {
  const deny = /S6005: cannot free connection\. Use a consuming procedure/;
  const split = /S6005: only the defining library can split this owner/;
  const entry = '(func (run) -> i32 42) (expose "run" run)';
  const invalid = (body, error) =>
    build(`(func (bad [c (@own connection)]) ${body})\n` + entry,
          error, clauses);
  for (const library of [flat, nested, dynamic]) {
    publish(library);
    invalid('(free! c)', deny);
    invalid('(with-owned ([x c]) (nop))', deny);
    invalid('(split-owned (m c) () (free! m))', split);
    invalid('(finish! c) (finish! c)', /S6005/);
    build(client.replace('finish!', 'received'),
      /S6005: received must consume \(@own connection\) and return no value/,
      clauses);
  }
  // An exported macro expands in the client. Its origin cannot grant
  // the right to open the owner's representation there.
  publish(flat.replace('export connection', 'export bypass connection') + `
(macro (bypass c)
  (split-owned (m c) ([auth t]) (drop (unwrap ticket t)) (free! m)))`);
  invalid('(bypass c)', split);
  // Inferred effects stop at the imported call in the explanation.
  publish(nested.replace(' (effects read)', ''));
  build(`(func (quiet [c (@ connection)]) -> i32 (effects)
    (received c))\n` + entry, /quiet -> received may read/, clauses);
  for (const item of ['ticket', 'connection.auth', 'issue', 'redeem']) {
    publish(flat.replace('export connection', 'export ' + item + ' connection')
      + `
(func (issue [id i32]) -> ticket (wrap ticket id))
(func (redeem [t ticket]) -> i32 (unwrap ticket t))`);
    build(entry, /S4000: private checked definition/, clauses);
  }
  console.log('private split, release, effects and exports checked');
}

try {
  if (!args.includes('--diagnostics')) {
    replacement();
    together();
    borrowing();
  }
  if (!args.includes('--positive')) {
    privacy();
    diagnostics();
  }
} finally {
  cleanup();
}
