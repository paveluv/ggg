// Check the compiler's proof, the real encoder offset and the caller's
// source location. No query should grant rights to a raw address.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from '../tools/schwa-tool.mjs';

function ask(status, ...args) {
  const { status: got, records } = request(args);
  assert.equal(got, status, JSON.stringify(records[0]));
  return records;
}
function explain(file, text) {
  const at = readFileSync(file).indexOf(text);
  assert.ok(at >= 0);
  const [row, summary] = ask(0, 'explain', file, '--byte', String(at));
  assert.equal(summary.checked, true);
  assert.equal(row.source, text);
  return row;
}

const composite = 'examples/composite.schwa';
for (const [field, mark, offset] of [['start', '', 0], ['end', '?', 4]]) {
  const [d] = ask(0, 'describe', composite, 'segment.' + field);
  assert.equal(d.storageType, '(@own' + mark + ' point)');
  assert.equal(d.returns, '(@' + mark + ' point)');
  assert.equal(d.projection, 'borrow');
  assert.equal(d.offsetBytes, offset);
}

const fields = 'examples/linear-fields.schwa';
const [auth] = ask(0, 'describe', fields, 'connection.auth');
assert.equal(auth.storageType, 'ticket');
assert.equal(auth.returns, '(borrow ticket)');
assert.equal(auth.projection, 'borrow');
assert.equal(ask(0, 'describe', fields, 'http')[0].linearField,
             'connection.auth');
assert.match(ask(0, 'describe', fields, 'split-owned')[0].signature,
             /storage owner/);

const streams = 'examples/streams.schwa';
const [stream] = ask(0, 'describe', streams, 'stream');
assert.equal(stream.existential, true);
assert.equal(stream.structuralRelease, true);
assert.deepEqual(stream.cleanupEffects, ['read', 'write', 'release']);
assert.equal(stream.sizeBytes, 12);
assert.equal(ask(0, 'describe', streams, 'counter')[0].sizeBytes, 16);
assert.equal(ask(0, 'describe', streams, 'stepper')[0].sizeBytes, 24);
const [turn] = ask(0, 'describe', streams, 'stream.turn');
assert.equal(turn.offsetBytes, 0);
assert.equal(turn.slot, 'stream.turn');
assert.deepEqual(turn.checkedEffects, ['read', 'write']);

const borrowed = 'examples/borrowed-predicate.schwa';
for (const [name, size] of [['predicate', 4], ['threshold', 8]]) {
  const [d] = ask(0, 'describe', borrowed, name);
  assert.equal(d.borrowOnly, true);
  assert.equal(d.sizeBytes, size);
  assert.equal(d.structuralRelease, false);
  assert.equal(d.cleanupEffects, undefined);
  assert.match(d.constraints, /Shared loans only/);
}
assert.equal(ask(0, 'describe', borrowed, 'predicate')[0].existential, true);
assert.deepEqual(ask(0, 'describe', borrowed, 'walk')[0].checkedEffects,
                 ['read']);

const jobs = 'examples/jobs.schwa';
const [job] = ask(0, 'describe', jobs, 'job');
assert.equal(job.existential, true);
assert.equal(job.sizeBytes, 4);
assert.equal(job.structuralRelease, false);
assert.equal(job.cleanupEffects, undefined);
assert.equal(job.linearField, undefined);
assert.match(job.constraints, /unpack-owned/);
const [slot] = ask(0, 'describe', jobs, 'job.finish');
assert.equal(slot.consumesReceiver, true);
assert.equal(slot.offsetBytes, 0);
assert.match(slot.constraints, /same unpack-owned/);
assert.deepEqual(slot.checkedEffects, ['read', 'write', 'release']);
assert.equal(turn.consumesReceiver, undefined);
assert.match(turn.mutations, /immutable/);

const linear = 'examples/linear.schwa';
const [voucher] = ask(0, 'describe', linear, 'voucher');
assert.equal(voucher.linear, true);
const [redeem] = ask(0, 'describe', linear, 'redeem!');
assert.deepEqual(redeem.params.map(p => [p.type, p.mode, p.unit]), [
  ['(@mut account)', 'exclusive', 'address'],
  ['voucher', 'consume', null],
]);
const [make] = ask(0, 'describe', composite, 'make-segment');
assert.equal(make.returns, '(@own segment)');
const [deposit] = ask(0, 'describe', linear, 'deposit');
assert.deepEqual(deposit.checkedEffects, ['alloc', 'read', 'write', 'release']);

const delivery = 'examples/delivery.schwa';
for (const name of ['connection', 'open-connection']) {
  const [d] = ask(0, 'describe', delivery, name);
  assert.equal(d.structuralRelease, false);
  assert.equal(d.cleanupEffects, undefined);
  assert.equal(d.linearField, undefined);
  assert.equal(d.sizeBytes, undefined);
  assert.equal(d.definition.source, null);
  assert.match(d.constraints, /consuming procedure/);
  assert.doesNotMatch(JSON.stringify(d), /connection\.auth|ticket/);
}
const [finish] = ask(0, 'describe', delivery, 'finish!');
assert.equal(finish.params[0].mode, 'consume');
assert.deepEqual(finish.publishedEffects, ['read', 'write', 'release']);

// The wrapper consumes one library's opaque type and returns its own.
// Its public contract carries the obligation without naming either field.
const parcel = 'examples/parcel.schwa';
const [enclose] = ask(0, 'describe', parcel, 'enclose');
assert.equal(enclose.params[0].mode, 'consume');
assert.equal(enclose.params[0].typeLibrary, '(examples lib connections)');
assert.equal(enclose.resultLibrary, '(examples lib parcels)');
assert.equal(enclose.structuralRelease, false);
assert.equal(enclose.cleanupEffects, undefined);
const [outer] = ask(0, 'describe', parcel, 'parcel');
assert.equal(outer.opaque, true);
assert.equal(outer.structuralRelease, false);
assert.doesNotMatch(JSON.stringify([enclose, outer]),
                    /parcel\.body|ticket|connection\.auth|linearField/);
assert.deepEqual(ask(0, 'describe', parcel, 'send!')[0].publishedEffects,
                 ['read', 'write', 'release']);

const drawing = 'examples/drawing.schwa';
const [scope] = ask(0, 'describe', drawing, 'with-world');
assert.equal(scope.definition.source, null);
assert.equal(scope.signature, '(with-world (bits x y) body ...)');
assert.deepEqual(ask(0, 'describe', drawing, 'draw')[0].checkedEffects,
                 ['read', 'write']);
const [save] = ask(0, 'describe', drawing, 'with-saved');
assert.match(save.failure, /S6002/);

const points = 'examples/point.schwa';
const [point] = ask(0, 'describe', points, 'point');
assert.equal(point.opaque, true);
assert.equal(point.structuralRelease, true);
assert.equal(point.definition.source, null);
assert.equal(point.definition.library, '(examples lib points)');
assert.equal(point.sizeBytes, undefined);
assert.deepEqual(point.cleanupEffects, ['write', 'release']);
const [maker] = ask(0, 'describe', points, 'make-point');
assert.equal(maker.definition.source, null);
assert.equal(maker.returns, '(@own point)');
assert.equal(maker.resultLibrary, point.definition.library);
assert.equal(maker.resultMode, 'own');
assert.deepEqual(maker.cleanupEffects, point.cleanupEffects);
assert.deepEqual(maker.publishedEffects, ['alloc', 'write']);
const [reader] = ask(0, 'describe', points, 'read-x');
assert.equal(reader.loanEscape, 'none');
assert.equal(reader.ambientAccess, 'none');
assert.deepEqual(reader.params, [{
  name: 'p', type: '(@ point)', mode: 'shared', unit: 'address',
  typeLibrary: point.definition.library,
}]);
assert.deepEqual(reader.publishedEffects, ['read']);
assert.deepEqual(ask(0, 'describe', points, 'heap-x')[0].checkedEffects,
                 ['alloc', 'read', 'write', 'release']);

const sum = 'examples/prefix-sum.schwa';
const [summary] = ask(0, 'check', sum);
assert.equal(summary.checked, true);
assert.match(summary.hostContract, /between calls/);
assert.match(summary.hostContract, /reentry/);
const [total] = ask(0, 'describe', sum, 'total');
assert.equal(total.definition.library, '(examples lib words)');
assert.equal(total.definition.kind, 'inline');
assert.deepEqual(total.checkedEffects, ['read']);
assert.deepEqual(total.publishedEffects, ['read']);
assert.equal(total.effectSource, 'declared');
assert.equal(total.params[0].mode, 'shared');
assert.equal(total.sliceEscape, 'none');
assert.equal(total.ambientAccess, 'none');
assert.match(total.mutations, /Cannot write client storage/);
assert.match(total.invalidation, /No argument is retained/);
const view = explain(sum, '(slice-prefix words n)');
assert.equal(view.guards[0].condition, 'n <=u 4096');
assert.equal(view.functionBytes, 49);
assert.equal(view.view.root.name, 'words');

// Keep testing load evidence where the loop is part of the queried source.
const row = explain('tests/fixtures/checked-walk.schwa', '(^ p)');
assert.equal(row.function, 'sum');
assert.equal(row.functionBytes, 49);
assert.equal(row.type, 'i32');
assert.deepEqual(row.access.root,
                 { name: 'words', elements: 4096, elementBytes: 4 });
assert.equal(row.access.through, '(@ i32)');
assert.equal(row.access.permission, 'read');
assert.equal(row.access.itemGuards, 0);
assert.equal(row.access.capturedLength, 'n');
assert.deepEqual(row.access.load, { op: 'i32.load', offset: 16, width: 4 });
assert.ok(row.instructions.includes('i32.shl'));
assert.ok(row.instructions.includes('i32.load'));
assert.equal(row.guards.length, 1);
assert.equal(row.guards[0].source, '(slice-prefix words n)');
assert.equal(row.guards[0].condition, 'n <=u 4096');
const loop = row.facts.find(f => f.kind === 'index');
assert.equal(loop.condition, 'i <u n');
assert.equal(loop.stride, 1);
assert.equal(loop.origins[0].source, '(each (p xs) (inc! s (^ p)))');

const slices = 'examples/slices.schwa';
const get = explain(slices, '(^ (slice-at words i))');
assert.equal(get.access.lookup.optional, false);
assert.equal(get.guards[0].condition, 'i <u 4096');
assert.equal(get.guards[0].onFailure, 'trap');
assert.equal(get.access.itemGuards, 1);
const maybe = explain(slices, '(^ p)');
assert.equal(maybe.guards[0].onFailure, 'none');
assert.equal(maybe.access.lookup.optional, true);
assert.equal(maybe.facts.some(f => f.stride), false);
assert.equal(explain(slices, '(slice-at? words i)').type, '(@? i32)');
const part = explain(slices, '(slice-sub words start count)');
assert.deepEqual(part.view.starts, ['start']);
assert.deepEqual(part.guards.map(g => g.condition),
                 ['start <=u 4096', 'count <=u 4096 - start']);

for (const name of ['checked', 'no-checks', 'each', 'slice-prefix',
                    'wrap', 'unwrap', 'function', 'pack', 'unpack', 'call',
                    'unpack-owned',
                    'slice-len', '^', 'with-frame', 'frame-zeroed', 'new',
                    'vec-of', 'with-view', 'with-view!', 'vec-count',
                    'vec-reserve!', 'vec-try-reserve!', 'vec-append-one!',
                    'vec-pop!', 'vec-clear!',
                    'slice-sub', 'slice-at', 'slice-at?', 'if-some']) {
  const [d] = ask(0, 'describe', sum, name);
  assert.equal(d.checked, true);
  assert.equal(d.exampleKind, 'tested expression');
}
const plain = 'tests/compile/one.schwa';
const [walk, plainSummary] = ask(0, 'describe', plain, 'each');
assert.equal(plainSummary.checked, false);
assert.equal(plainSummary.hostContract, undefined);
assert.match(walk.signature, /count/);
ask(1, 'describe', plain, 'slice-prefix');

const dir = mkdtempSync('out/checked-tool-');
const file = dir + '/input.schwa';
const source = body => writeFileSync(file,
  `(module (${dir.replace('/', ' ')} input) (checked))
(buffer a i32 4)
(buffer b i32 2)
(func (f [n i32]) -> i32
  (let ([s 0]) ${body} s))
(expose "f" f)
`);
try {
  const pkg = dir.replace('/', ' ');
  // Public loan rights survive import. Private slots and types stay hidden.
  writeFileSync(dir + '/loans.schwa', `(library (${pkg} loans) (checked)
  (export reader))
(layout reader (exists E) [apply (fn [p (@ E)] -> i32 (effects read))])
(layout private-cell (sub reader) [x i32])`);
  writeFileSync(file, `(module (${pkg} input) (checked) (import (${pkg} loans)))
(func (f) -> i32 42)
(expose "f" f)`);
  const [shared] = ask(0, 'describe', file, 'reader');
  assert.equal(shared.opaque, true);
  assert.equal(shared.borrowOnly, true);
  assert.equal(shared.structuralRelease, false);
  assert.match(shared.constraints, /Shared loans only/);
  assert.doesNotMatch(JSON.stringify(shared),
    /existential|private-cell|reader\.apply|sizeBytes|cleanupEffects/);

  // The private layout may be existential. Even its existence and the
  // names of the concrete cases stay out of the public descriptions.
  const dynamic = readFileSync('tests/fixtures/dynamic/connections.schwa',
                               'utf8');
  const lib = `(${pkg} connections)`;
  const path = dir + '/connections.schwa';
  const implementation = dynamic.replace('(tests fixtures dynamic connections)',
                                         lib);
  writeFileSync(path, implementation);
  writeFileSync(dir + '/api.schwa', `(library (${pkg} api) (checked)
  (layer 1) (import ${lib})
  (export connection open-connection received finish! settled))`);
  writeFileSync(file, readFileSync(delivery, 'utf8')
    .replace('(examples delivery)', `(${pkg} input)`)
    .replace('(examples lib connections)', `(${pkg} api)`));
  for (const name of ['connection', 'open-connection', 'received', 'finish!',
                      'settled']) {
    const [d] = ask(0, 'describe', file, name);
    const [original] = ask(0, 'describe', delivery, name);
    assert.equal(d.definition.library, lib);
    assert.equal(d.definition.source, null);
    for (const key of ['signature', 'publishedEffects', 'opaque',
                       'structuralRelease', 'cleanupEffects']) {
      assert.deepEqual(d[key], original[key]);
    }
    assert.doesNotMatch(JSON.stringify(d),
      /existential|connection\.\w|ticket|\b(full|empty)\b|sizeBytes/);
  }
  for (const name of ['connection.read', 'connection.finish', 'full', 'empty',
                      'ticket', 'count', 'close-full']) {
    assert.match(ask(1, 'describe', file, name)[0].message, /not visible/);
  }
  // Operations alone can carry a type that has no public spelling.
  writeFileSync(path, implementation.replace('export connection ', 'export '));
  writeFileSync(file, readFileSync(delivery, 'utf8')
    .replace('(examples delivery)', `(${pkg} input)`)
    .replace('(examples lib connections)', lib));
  for (const name of ['open-connection', 'received', 'finish!']) {
    const [d] = ask(0, 'describe', file, name);
    assert.match(d.signature, /\.\.\./);
    assert.doesNotMatch(d.signature, /connection/);
    if (name === 'open-connection') {
      assert.equal(d.returns, '(@own ...)');
      assert.equal(d.structuralRelease, false);
    } else {
      assert.equal(d.params[0].type, name === 'received' ? '(@ ...)' :
                   '(@own ...)');
    }
  }

  // Re-exported layouts and inferred results publish the same cleanup
  // contract, with no dependency on the client's spelling of the type.
  writeFileSync(dir + '/leaf.schwa', `(library (${pkg} leaf) (checked)
  (export leaf sprout))
(layout leaf [x i32])
(func (sprout) -> (@own leaf) (new-owned leaf [x 42]))`);
  writeFileSync(dir + '/tree.schwa', `(library (${pkg} tree) (checked)
  (layer 1) (import (${pkg} leaf)) (export tree make))
(layout tree [kid (@own leaf)])
(func (make) -> (@own tree)
  (let ([x (sprout)]) (new-owned tree [kid x])))`);
  writeFileSync(dir + '/api.schwa', `(library (${pkg} api) (checked)
  (layer 2) (import (${pkg} tree)) (export tree make))`);
  writeFileSync(file, `(module (${pkg} input) (checked)
  (import (prefix (${pkg} api) a:)))
(func (f) (with-owned ([p (a:make)]) (nop)))
(expose "f" f)`);
  for (const name of ['a:tree', 'a:make']) {
    const [d] = ask(0, 'describe', file, name);
    assert.equal(d.definition.library, `(${pkg} tree)`);
    assert.equal(d.structuralRelease, true);
    assert.deepEqual(d.cleanupEffects, ['read', 'write', 'release']);
    assert.equal(d.sizeBytes, undefined);
  }
  assert.deepEqual(ask(0, 'describe', file, 'f')[0].checkedEffects,
                   ['alloc', 'read', 'write', 'release']);

  // A borrow of a linear token has no address, even when exclusive.
  writeFileSync(file, `(module (${pkg} input) (checked))
(handle voucher i32 (linear))
(func (use [a (borrow voucher)] [b (mut voucher)] [c voucher]) -> i32
  (unwrap voucher c))
(func (f) -> i32 42)
(expose "f" f)`);
  const [use] = ask(0, 'describe', file, 'use');
  assert.deepEqual(use.params.map(p => [p.type, p.mode, p.unit]), [
    ['(borrow voucher)', 'shared', null],
    ['(mut voucher)', 'exclusive', null],
    ['voucher', 'consume', null],
  ]);

  writeFileSync(dir + '/lib.schwa', `(library (${pkg} lib) (checked)
  (export inner bump thing consume put!))
(layout thing [n i32])
(func (consume [p (@own thing)]) (free! p))
(func (put! [p (@mut thing)]) (set! (thing.n p) 1))
(func inline (inner) -> i32 (effects read) 42)
(func (bump [xs (mut (slice i32))]) (set! (^ (slice-at xs 0)) 2))`);
  writeFileSync(file, `(module (${pkg} input) (checked)
  (import (prefix (${pkg} lib) l:)))
(func (move [p (@own l:thing)]) -> (@own l:thing) p)
(func (f) -> i32 (l:inner))
(expose "f" f)`);
  const [inner] = ask(0, 'describe', file, 'l:inner');
  assert.deepEqual(inner.checkedEffects, []);
  assert.deepEqual(inner.publishedEffects, ['read']);
  assert.equal(inner.effectSource, 'declared');
  assert.equal(inner.definition.name, 'inner');
  assert.deepEqual(ask(0, 'describe', file, 'f')[0].checkedEffects, ['read']);
  const [bump] = ask(0, 'describe', file, 'l:bump');
  assert.deepEqual(bump.checkedEffects, ['write']);
  assert.deepEqual(bump.publishedEffects, ['write']);
  assert.equal(bump.params[0].mode, 'exclusive');
  assert.equal(bump.effectSource, 'inferred');
  assert.match(bump.mutations, /exclusive slice/);
  const [move] = ask(0, 'describe', file, 'move');
  assert.equal(move.resultMode, 'own');
  assert.equal(move.resultLibrary, move.params[0].typeLibrary);
  assert.deepEqual(move.cleanupEffects, ['write', 'release']);
  const [consume] = ask(0, 'describe', file, 'l:consume');
  assert.equal(consume.params[0].typeLibrary, consume.definition.library);
  assert.equal(consume.params[0].mode, 'consume');
  assert.match(consume.invalidation, /transfers to the callee/);
  assert.deepEqual(consume.publishedEffects, ['write', 'release']);
  const [put] = ask(0, 'describe', file, 'l:put!');
  assert.equal(put.params[0].mode, 'exclusive');
  assert.match(put.mutations, /exclusive/);
  assert.doesNotMatch(put.mutations, /slice/);
  const caller = readFileSync(file, 'utf8');
  writeFileSync(file, caller + '\n(buffer fake l:thing 1)\n');
  const [opaque] = ask(1, 'check', file);
  assert.equal(opaque.code, 'S4000');
  assert.match(opaque.message, /private layout/);
  writeFileSync(file, caller.replace(' (l:inner)', ' (effects) (l:inner)'));
  assert.match(JSON.stringify(ask(1, 'check', file)), /S6003/);

  const [tone] = ask(0, 'describe', 'examples/tone.schwa', 'render');
  assert.deepEqual(tone.checkedEffects, ['read']);
  assert.equal(tone.effectsPartial, false);
  assert.equal(tone.profile, 'audio');
  assert.match(tone.failure, /trap/);
  writeFileSync(file, `(module (${dir.replace('/', ' ')} input) (checked))
(func (more [v (mut (vec i32))])
  (effects alloc frame read write (resize v))
  (vec-append-one! v 2))
(func (f) -> i32 42)
(expose "f" f)`);
  const [more] = ask(0, 'describe', file, 'more');
  assert.equal(more.params[0].type, '(mut (vec i32))');
  assert.equal(more.params[0].mode, 'owner');
  assert.deepEqual(more.checkedEffects,
                   ['alloc', 'frame', 'read', 'write', 'resize']);
  assert.match(more.signature, /\(resize v\)/);
  assert.deepEqual(ask(0, 'describe', file, 'f')[0].checkedEffects, []);

  const collision = `(module (${dir.replace('/', ' ')} input) (checked))
(macro (vec-clear! a) (nop))
(func (f) -> i32 42)
(expose "f" f)`;
  writeFileSync(file, collision);
  for (const query of [['check', file], ['describe', file, 'vec-clear!']]) {
    const records = ask(1, ...query);
    const bad = records.find(r => r.kind === 'diagnostic');
    assert.equal(bad.code, 'S4000');
    assert.match(bad.message, /reserved checked operation vec-clear!/);
    assert.equal(collision.slice(...bad.range), 'vec-clear!');
    assert.ok(!records.some(r => r.definition?.kind === 'macro'));
  }
  source(`(with-frame (r)
            (let ([xs (frame-zeroed r i32 n)])
              (each (p xs) (inc! s (^ p)))))`);
  const frame = explain(file, '(^ p)');
  assert.equal(frame.access.root.name, 'frame-zeroed');
  assert.equal(frame.access.capturedLength, 'n');
  assert.deepEqual(frame.guards.map(g => g.condition),
                   ['n <=u 16384', '4 * n <=u remaining frame bytes']);
  source('(inc! s (slice-len (frame-zeroed missing i32 n)))');
  const [region] = ask(1, 'check', file);
  assert.equal(region.code, 'S6002');
  assert.match(readFileSync(file, 'utf8').slice(...region.range), /missing/);

  source(`(with-frame (r)
            (let ([v (vec-of r i32)])
              (vec-append-one! v 5)
              (with-view! (xs v) (set! (^ (slice-at xs n)) 7))))`);
  const edit = explain(file, '(set! (^ (slice-at xs n)) 7)');
  assert.deepEqual(edit.access.root, {
    name: 'v', storage: 'vector', elements: null, elementBytes: 4,
  });
  assert.equal(edit.access.capturedLength, 'vec-count(v)');
  assert.equal(edit.access.permission, 'write');
  assert.deepEqual(edit.guards.map(g => g.condition), ['n <u len(xs)']);
  source(`(with-frame (r)
            (let ([v (vec-of r i32)] [a v])
              (with-view (xs v) (vec-append-one! a n))))`);
  const [resize] = ask(1, 'check', file);
  assert.equal(resize.code, 'S6001');
  assert.equal(readFileSync(file, 'utf8').slice(...resize.range),
               '(vec-append-one! a n)');

  source(`(with-frame (r)
            (let ([v (vec-of r i32)] [a v])
              (vec-append-one! v 5)
              (with-view (xs v)
                (when (<u n (vec-count a))
                  (no-checks (inc! s (^ (slice-at xs n))))))))`);
  const reused = explain(file, '(^ (slice-at xs n))');
  assert.equal(reused.access.itemGuards, 0);
  assert.equal(reused.facts.find(f => f.reused).origins[0].source,
               '(<u n (vec-count a))');

  const fill = `(module (${dir.replace('/', ' ')} input) (checked))
(buffer words i32 4)
(func (fill [xs (mut (slice i32))] [v i32]) (each (p xs) (set! (^ p) v)))
(func (run [n i32]) (fill (slice-prefix words n) 9))
(expose "run" run)`;
  writeFileSync(file, fill);
  const [signature] = ask(0, 'describe', file, 'fill');
  assert.deepEqual(signature.params, [
    { name: 'xs', type: '(mut (slice i32))', mode: 'exclusive',
      unit: 'elements' },
    { name: 'v', type: 'i32', mode: 'value', unit: null },
  ]);
  const store = explain(file, '(set! (^ p) v)');
  assert.deepEqual(store.access.root,
                   { name: 'xs', elements: null, elementBytes: 4 });
  assert.equal(store.access.permission, 'write');
  assert.deepEqual(store.access.store,
                   { op: 'i32.store', offset: 0, width: 4 });
  assert.equal(store.facts.find(f => f.stride).condition, 'i <u len(xs)');
  const badFill = fill.replace('(fill (slice-prefix words n) 9)',
    '(let ([s (slice i32) words]) (fill (slice-prefix s n) 9))');
  writeFileSync(file, badFill);
  const [loan] = ask(1, 'check', file);
  assert.equal(loan.code, 'S6001');
  assert.equal(badFill.slice(...loan.range), '(slice-prefix s n)');

  writeFileSync(file, `(module (${dir.replace('/', ' ')} input) (checked))
(handle texture i32)
(alias icon texture)
(signature (visitor [t texture]) -> i32 (effects))
(func (read [t icon]) -> i32 (unwrap texture t))
(const cb (function visitor read))
(func (run [n i32]) -> i32 (visitor cb (wrap texture n)))
(expose "run" run)`);
  const [handle] = ask(0, 'describe', file, 'texture');
  assert.equal(handle.definition.kind, 'handle');
  assert.equal(handle.representation, 'i32');
  assert.equal(handle.alias, undefined);
  assert.equal(ask(0, 'describe', file, 'icon')[0].alias, 'texture');
  assert.equal(ask(0, 'describe', file, 'read')[0].params[0].type, 'texture');
  assert.equal(ask(0, 'describe', file, 'cb')[0].signature, 'visitor');

  const wrong = readFileSync(file, 'utf8').replace('(visitor cb ',
                                                   '(visitor 1 ');
  writeFileSync(file, wrong);
  const [forged] = ask(1, 'check', file);
  assert.equal(forged.code, 'S5004');
  assert.match(forged.message, /a literal is not visitor/);
  assert.equal(wrong.slice(...forged.range), '(visitor 1 (wrap texture n))');

  // Two separate roots in the same Wasm page. Only one has a guard.
  source(`(each (x a) (inc! s (^ x)))
          (each (y (slice-prefix b n)) (inc! s (^ y)))`);
  const first = explain(file, '(^ x)');
  const second = explain(file, '(^ y)');
  assert.equal(first.access.root.name, 'a');
  assert.deepEqual(first.guards, []);
  assert.equal(second.access.root.name, 'b');
  assert.equal(second.guards[0].condition, 'n <=u 2');
  assert.notEqual(second.access.load.offset, first.access.load.offset);
  source('(each (p (slice-prefix b 1)) (inc! s (^ p)))');
  assert.deepEqual(explain(file, '(^ p)').guards, []);

  source(`(let ([xs (slice-prefix b n)])
            (each (p (slice-prefix xs 1)) (inc! s (^ p))))`);
  const nested = explain(file, '(^ p)');
  assert.equal(nested.access.capturedLength, '1');
  assert.deepEqual(nested.guards.map(g => g.condition),
                   ['n <=u 2', '1 <=u len(xs)']);

  source(`(let ([xs (slice-sub a n 1)] [ys (slice-sub b 0 n)])
            (each (x xs) (inc! s (^ x)))
            (inc! s (^ (slice-at ys 1))))`);
  const window = explain(file, '(^ x)');
  assert.equal(window.access.itemGuards, 0);
  assert.deepEqual(window.access.starts, ['n']);
  assert.deepEqual(window.guards.map(g => g.condition),
                   ['n <=u 4', '1 <=u 4 - n']);
  const other = explain(file, '(^ (slice-at ys 1))');
  assert.equal(other.access.root.name, 'b');
  assert.equal(other.guards.at(-1).condition, '1 <u len(ys)');
  source('(if-some (p (slice-at? b (+ 1 1))) (then (inc! s (^ p))))');
  const miss = explain(file, '(slice-at? b (+ 1 1))');
  assert.equal(miss.view.lookup.outcome, 'none');
  assert.deepEqual(miss.guards, []);

  writeFileSync(file, readFileSync(file, 'utf8').replace('b i32', 'b i64'));
  assert.equal(ask(1, 'check', file)[0].code, 'S4000');

  // A user comparison justifies the load without an inserted guard.
  const test = '(<u n (slice-len a))';
  const load = '(^ (slice-at a n))';
  source(`(no-checks (when ${test} (inc! s ${load})))`);
  const hit = explain(file, load);
  assert.equal(hit.access.itemGuards, 0);
  assert.equal(hit.access.lookup.outcome, 'hit');
  assert.deepEqual(hit.guards, []);
  const proof = hit.facts.find(f => f.reused);
  assert.equal(proof.condition, 'n <u 4');
  assert.equal(proof.dynamic, false);
  assert.equal(proof.origins[0].source, test);
  assert.deepEqual(hit.access.explicitChecks, proof.origins);
  const lookup = explain(file, '(slice-at a n)');
  assert.deepEqual(lookup.facts.find(f => f.reused), proof);
  assert.deepEqual(lookup.guards, []);
  source(`(when ${test} (no-checks
            (if-some (p (slice-at? a n)) (then (inc! s (^ p))))))`);
  const optional = explain(file, '(^ p)');
  assert.equal(optional.access.lookup.optional, true);
  assert.equal(optional.access.itemGuards, 0);
  assert.equal(optional.facts.find(f => f.reused).origins[0].source, test);
  assert.deepEqual(optional.guards, []);

  // Only a consumed predicate needs a test. A second match of the
  // saved snapshot can reuse the first test even after a write.
  source('(no-checks (let ([q (slice-at? a n)]) (inc! n)))');
  const pending = explain(file, '(slice-at? a n)');
  assert.equal(pending.view.lookup.outcome, 'deferred');
  assert.deepEqual(pending.guards, []);
  source(`(let ([q (slice-at? a n)])
            (if-some (p q)
              (then (inc! s (^ p)) (inc! n)
                (no-checks (if-some (r q) (then (inc! s (^ r))))))))`);
  assert.equal(explain(file, '(^ p)').access.itemGuards, 1);
  const repeat = explain(file, '(^ r)');
  assert.equal(repeat.access.itemGuards, 0);
  assert.deepEqual(repeat.access.explicitChecks, []);
  assert.equal(explain(file, '(slice-at? a n)').guards.length, 1);

  // A previous checked access can itself be the proof.
  source(`(let ([p (slice-at a n)]) (inc! s (+ (^ p) ${load})))`);
  const later = explain(file, load);
  assert.equal(later.access.itemGuards, 0);
  const [prior] = later.facts.find(f => f.reused).origins;
  assert.equal(prior.source, '(slice-at a n)');
  assert.ok(prior.range[1] < later.range[0]);
  assert.equal(explain(file, '(^ p)').access.itemGuards, 1);

  // A join keeps both justifications. A write kills both.
  const exit = `(unless ${test} (return 0))`;
  const join = `(if n (then ${exit}) (else ${exit}))`;
  source(`${join} (no-checks (inc! s ${load}))`);
  const joined = explain(file, load).facts.find(f => f.reused);
  assert.deepEqual(joined.origins.map(o => o.source), [test, test]);
  assert.notDeepEqual(joined.origins[0].range, joined.origins[1].range);
  source(`${join} (inc! n) (inc! s ${load})`);
  const stale = explain(file, load);
  assert.equal(stale.access.itemGuards, 1);
  assert.equal(stale.facts.some(f => f.reused), false);

  source(`(let ([xs (slice-prefix a 4)] [ys (slice-prefix b 2)])
            (when (<u n (slice-len xs))
              (no-checks (inc! s (^ (slice-at ys n))))))`);
  const [bad] = ask(1, 'check', file);
  assert.equal(bad.code, 'S4002');
  assert.equal(readFileSync(file).subarray(...bad.range).toString(),
               '(slice-at ys n)');
  assert.equal(bad.required, 'n <u len(ys)');
  const found = bad.related.find(r => r.source === '(<u n (slice-len xs))');
  assert.match(found.reason, /independent/);
  assert.equal(readFileSync(file).subarray(...found.range).toString(),
               found.source);
  assert.equal(bad.repairs.length, 2);
  assert.match(bad.repairs[0].consequence, /skip/i);
  assert.match(bad.repairs[1].consequence, /trap/i);
  assert.deepEqual(bad.edits, []);

  source(`(when ${test} (no-checks (inc! s (fetch b n))))`);
  writeFileSync(file, readFileSync(file, 'utf8').replace('(func (f',
    '(macro (fetch v i) (^ (slice-at v i)))\n(func (f'));
  const [expanded] = ask(1, 'check', file);
  assert.equal(expanded.code, 'S4002');
  assert.equal(expanded.required, 'n <u len(b)');
  assert.equal(expanded.repairs.length, 2);
  assert.deepEqual(expanded.edits, []);
  assert.equal(readFileSync(file).subarray(...expanded.range).toString(),
               '(fetch b n)');

  for (const [expr, code, blame = expr] of [
    ['(no-checks (^ (slice-at a n)))', 'S4002', '(slice-at a n)'],
    ['(no-checks (slice-len (slice-prefix a n)))', 'S4002',
     '(slice-prefix a n)'],
    ['(slice-len (slice-prefix b 3))', 'S4001', '(slice-prefix b 3)'],
    ['(slice-len (slice-sub b 1 2))', 'S4001', '(slice-sub b 1 2)'],
    ['(^ (slice-at b (+ 1 1)))', 'S4001', '(slice-at b (+ 1 1))'],
    ['(^ (slice-at? b 1))', 'S4000'],
    ['(i32.load 16)', 'S4000'],
  ]) {
    source(`(inc! s ${expr})`);
    const [bad] = ask(1, 'check', file);
    assert.equal(bad.code, code);
    assert.deepEqual(bad.edits, []);
    const why = readFileSync(file).subarray(...bad.range).toString();
    assert.equal(why, blame);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('checked proofs, observed memory offsets and diagnostics agree');
