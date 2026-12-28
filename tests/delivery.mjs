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
  .replace(from.replace('/', ' ') + ' connections', name);
const flat = library('examples/lib');
const nested = library('tests/fixtures');
function publish(code) {
  writeFileSync(dir + '/connections.schwa', code);
}

function exercise(bytes, early) {
  const e = instantiate(bytes);
  const heap = new DataView(e.memory.buffer);
  let total = 0;
  for (let i = 0; i < 12000; i++) {
    const id = Math.imul(i, 0x9e3779b9), n = ~id;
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

function diagnostics() {
  const deny = /S6005: cannot free connection\. Use a consuming procedure/;
  const split = /S6005: only the defining library can split this owner/;
  const entry = '(func (run) -> i32 42) (expose "run" run)';
  const invalid = (body, error) =>
    build(`(func (bad [c (@own connection)]) ${body})\n` + entry,
          error, clauses);
  for (const library of [flat, nested]) {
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
  if (!args.includes('--diagnostics')) replacement();
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
