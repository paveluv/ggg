// node tests/parcel.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  args, assembleFile, bodies, build, cleanup, compile, dir, instantiate,
} from './checked-build.mjs';

const home = dir.replace('/', ' ');
const child = `(${home} connections)`, api = `(${home} parcels)`;
const use = `(checked) (import ${api})`;
const file = 'examples/parcel.schwa';
const client = readFileSync(file, 'utf8').split('\n').slice(2).join('\n');
const wrapper = readFileSync('examples/lib/parcels.schwa', 'utf8')
  .replace('(examples lib parcels)', api)
  .replace('(examples lib connections)', child);
const publish = code => writeFileSync(dir + '/parcels.schwa', code);
const libraries = [
  ['examples/lib', 'delivery', 690],
  ['tests/fixtures', 'delivery-nested', 717],
  ['tests/fixtures/dynamic', 'delivery-existential', 849],
];

function install(folder) {
  const code = readFileSync(folder + '/connections.schwa', 'utf8');
  writeFileSync(dir + '/connections.schwa',
    code.replace(folder.replaceAll('/', ' ') + ' connections',
                 home + ' connections'));
}

// Keep the independent heap, globals, table and connection functions.
// Only the wrapper and caller come from the new reference.
function reference(from) {
  const source = name =>
    readFileSync('tests/reference-' + name + '.wat', 'utf8');
  const connection = source(from);
  const defs = connection.slice(connection.indexOf('  (global $settled'),
                                connection.indexOf('  (func $deliver'));
  const wat = source('parcel')
    .replace('  ;; Include reference-release-heap.wat here.',
             () => source('release-heap'))
    .replace(/  ;; Include the connection definitions.*/, () => defs);
  const path = dir + '/parcel.wat';
  writeFileSync(path, wat);
  return assembleFile(path);
}

function exercise(bytes, early) {
  const e = instantiate(bytes);
  const heap = new DataView(e.memory.buffer);
  let receipt = 0;
  for (let i = 0; i < 12000; i++) {
    const id = Math.imul(i, 0x9e3779b9);
    const n = i % 3 ? ~id : 0, header = Math.imul(i, 314159);
    const total = (n + header) | 0;
    if (early && total < 0) {
      assert.equal(e.deliver(id, n, header), -9);
    } else if (early && n === 0) {
      assert.throws(() => e.deliver(id, n, header), WebAssembly.Exception);
    } else {
      const expected = early ? Math.imul(2, total) : total;
      assert.equal(e.deliver(id, n, header), expected);
    }
    receipt = (receipt + id) | 0;
    assert.equal(e.report(), receipt);
    assert.equal(heap.getInt32(20, true), 32);
    assert.equal(heap.getInt32(32, true), 65536);
    assert.equal(heap.getInt32(36, true), 0);
  }
}

function replacement() {
  publish(wrapper);
  let shared;
  for (const [folder, from, size] of libraries) {
    install(folder);
    const wat = reference(from);
    assert.equal(wat.length, size);
    if (folder === 'examples/lib') assert.deepEqual(compile(file), wat);
    const bytes = build(client, undefined, use);
    assert.deepEqual(bytes, wat);
    // Extra callbacks renumber the client's direct calls to the
    // wrapper. The three wrapper bodies themselves stay identical.
    const methods = bodies(bytes).slice(-5, -2);
    if (shared) assert.deepEqual(methods, shared);
    else shared = methods;
    exercise(bytes, false);
    const changed = client.replace('(total p)', `(let ([v (total p)])
      (when (< v 0) (return -9))
      (when (= n 0) (throw lost))
      (* 2 v))`);
    exercise(build('(tag (lost))\n' + changed, undefined, use), true);
    console.log(from, 'with a parcel matches all', size, 'WAT bytes');
  }
}

function diagnostics() {
  const split = /S6005: only the defining library can split this owner/;
  const denied = /S6005: cannot free parcel\. Use a consuming procedure/;
  for (const [folder] of libraries) {
    install(folder);
    publish(wrapper);
    build(client.replace('with-cleanup', 'with-owned').replace(' send!', ''),
          denied, use);
    // The connection is in transit while the second operand runs.
    // The parcel cleanup has not yet been registered.
    build(`(tag (lost))
(func (risk) -> i32 (throw lost))
` + client.replace('n) header)', 'n) (risk))'), /S6005/, use);
    build(client.replace('with-cleanup', 'let').replace(' send!', '')
      .replace('(total p)', '(split-owned (m p) () (free! m)) 0'), split, use);
    // Knowing the parent representation permits transfer, never a
    // peek at the child's fields, ticket or private slots.
    for (const [from, to, why] of [
      ['(finish! c)', '(split-owned (s c) () (free! s))', split],
      ['(finish! c)', '(finish! c) (finish! c)', /S6005/],
      ['(finish! c)', '(unpack-owned (v c) (nop))', /S6006/],
      ['(split-owned', '(finish! (parcel.body p)) (split-owned', /S6005/],
      ['(finish! c)', '(free! c)', /S6005: cannot free connection\./],
      ['(received (parcel.body p))', '(connection.bytes (parcel.body p))',
       /S4000/],
      ['(effects read)', '(effects)', /S6003/],
      ['read write release', 'read write', /S6003/],
      ['[body (@own connection)]', '[body (@own? connection)]', /S6005/],
    ]) {
      const bad = wrapper.replace(from, to);
      assert.notEqual(bad, wrapper);
      publish(bad);
      build(client, why, use);
    }
    publish(wrapper + '\n(func (bad [p (@own parcel)]) (free! p))');
    build(client, /S6005: cannot free parcel with outstanding parcel\.body/,
          use);
  }
  console.log('private ownership, settlement and effects checked');
}

try {
  if (!args.includes('--diagnostics')) replacement();
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
