// node tests/stream-chain.mjs [compiler.wasm] [--exact=shared|--exact=loop]
// Add --measure to compare runtime, compilation and stack budgets.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  args, assembleFile, bodies, build, cleanup, compile, dir, instantiate,
  releaseReference,
} from './checked-build.mjs';

const path = 'examples/stream-chain.schwa';
const source = readFileSync(path, 'utf8');
const limit = 4096;

// Freeze the entire assembled modules, including the common allocator,
// table and names. Changes of spelling in WAT alone have no effect.
function reference(suffix, hash) {
  const bytes = releaseReference('stream-chain' + suffix, 16);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  trace(readFileSync(dir + '/reference.wat', 'utf8'));
  return bytes;
}

function exercise(bytes) {
  const e = instantiate(bytes);
  const heap = new DataView(e.memory.buffer);
  function invalid() {
    const before = new Uint8Array(e.memory.buffer).slice();
    for (const n of [-2147483648, -1, 0, 4097, 2147483647]) {
      assert.equal(e.run(n), 0);
      assert.deepEqual(new Uint8Array(e.memory.buffer), before);
    }
  }
  function check(n) {
    assert.equal(e.run(n), n);
    let receipt = 0;
    for (let i = n; i > 0; i--) receipt = (receipt * 10 + i) | 0;
    for (let i = 2; i <= n; i++) receipt = (receipt * 10 + i) | 0;
    assert.equal(e.report(), receipt);
    assert.equal(heap.getUint32(36, true), 48);
    assert.equal(heap.getUint32(48, true), 65536);
    assert.equal(heap.getUint32(52, true), 0);
  }
  invalid();
  check(limit);
  for (let n = 1; n <= limit; n++) check(n);
  check(3);
  assert.equal(e.report(), 32123);
  invalid();
}

// A final i32 receipt loses earlier marks. Trace a separate copy of
// each WAT to verify every write, callback and allocator event in order.
// The host observes scalar arguments only. It never reads guest memory.
function trace(wat) {
  const callbacks = ['leaf-turn', 'leaf-finish', 'layer-turn', 'layer-finish'];
  const events = [];
  const header = /\(func \$([\w-]+)(?:\s+\((?:param|result|local) [^)]+\))+/g;
  const copy = wat.replace(header, (head, name) => {
    const index = callbacks.indexOf(name);
    return index < 0 ? head :
      head + '\n    (call $visit (i32.const ' + index + ') (local.get 0))';
  }).replace(/\(func \$(owned-alloc|owned-free!) /g, '(func $real-$1 ')
    .replace(/\(i32.store\s+\(i32.const 16\)/g, '(call $write (i32.const 16)')
    .replace('(module', `(module
  (import "log" "got" (func $got (param i32 i32) (result i32)))
  (import "log" "gave" (func $gave (param i32 i32)))
  (import "log" "visit" (func $visit (param i32 i32)))
  (import "log" "mark" (func $record (param i32)))
  (func $owned-alloc (param $n i32) (result i32)
    (call $got (call $real-owned-alloc (local.get $n)) (local.get $n)))
  (func $owned-free! (param $p i32) (param $n i32)
    (call $gave (local.get $p) (local.get $n))
    (call $real-owned-free! (local.get $p) (local.get $n)))
  (func $write (param $p i32) (param $value i32)
    (call $record (local.get $value))
    (i32.store (local.get $p) (local.get $value)))`);
  writeFileSync(dir + '/trace.wat', copy);
  const log = {
    got(p, size) { events.push(['got', p, size]); return p; },
    gave(p, size) { events.push(['gave', p, size]); },
    visit(k, p) { events.push([callbacks[k], p]); },
    mark(value) { events.push(['mark', value]); },
  };
  const mod = new WebAssembly.Module(assembleFile(dir + '/trace.wat'));
  const e = new WebAssembly.Instance(mod, { log }).exports;
  const node = i => 48 + 65536 - 16 * i;
  const extent = i => i === 1 ? 12 : 16;
  for (const n of [1, 2, 3, 17, limit, 3]) {
    events.length = 0;
    assert.equal(e.run(n), n);
    let at = 0, receipt = 0;
    function expect(...event) { assert.deepEqual(events[at++], event); }
    function mark(i) {
      receipt = (receipt * 10 + i) | 0;
      expect('mark', receipt);
    }
    mark(0);
    for (let i = 1; i <= n; i++) expect('got', node(i), extent(i));
    for (let i = n; i > 0; i--)
      expect(i === 1 ? 'leaf-turn' : 'layer-turn', node(i));
    for (let i = n; i > 0; i--) {
      expect(i === 1 ? 'leaf-finish' : 'layer-finish', node(i));
      mark(i);
    }
    for (let i = 1; i <= n; i++) {
      if (i > 1) mark(i);
      expect('gave', node(i), extent(i));
    }
    assert.equal(at, events.length);
  }
}

// Put dispatch at each call site, like the loop target. The turn bound
// excludes throwing, so this spelling can settle the root explicitly.
// Construction still recurses. A checked owner cannot be reassigned.
const body = source.slice(source.indexOf('\n'));
function atCallSites() {
  const code = body
    .replace('(+ (turn (layer.below s)) 1)',
      `(let ([child (layer.below s)])
    (+ (unpack (p child) (call (stream.turn p) p)) 1))`)
    .replace('(finish child)',
             '(unpack-owned (p child) (call (stream.finish p) p))')
    .replace('(with-cleanup ([s (build n) finish])\n    (turn s))',
      `(let ([s (build n)] [x (unpack (p s) (call (stream.turn p) p))])
    (unpack-owned (q s) (call (stream.finish q) q))
    x)`);
  assert.doesNotMatch(code, /\(turn \(layer|\(finish child|\(with-cleanup/);
  return build(code);
}

try {
  const shared = reference('',
    '14ab38235dbf33fd5874b83ef596daf28fdfe51d11b78248720acb529ad94d82');
  const loop = reference('-loop',
    '35cd5b27e670280e8c60a6560d278af0b54539e7e49b72d1c4922985c6575dab');
  const checked = compile(path);
  trace(readFileSync(dir + '/sample.wat', 'utf8'));
  const inline = atCallSites();
  trace(readFileSync(dir + '/sample.wat', 'utf8'));
  const modules = { shared, loop, checked, inline };
  for (const bytes of Object.values(modules)) exercise(bytes);
  console.log('Stream depths 1..4096, marks, callbacks and releases agree.');

  // Whole-module parity is still open. Keep the eight exact bodies and
  // reject growth without pinning today's larger output as the target.
  const expected = bodies(shared), actual = bodies(checked);
  for (const i of [0, 1, 2, 4, 5, 7, 9, 12])
    assert.deepEqual(actual[i], expected[i], 'body ' + i);
  for (const [name, bytes, target, budget] of [
    ['shared', checked, shared, 809], ['loop', inline, loop, 797],
  ]) {
    const exact = bytes.equals(target);
    const gap = bytes.length - target.length;
    console.log(name, 'WAT', target.length, 'checked', bytes.length,
                exact ? 'exact match' : 'different, byte delta ' + gap);
    if (args.includes('--exact=' + name))
      assert.ok(exact, name + ' whole-module parity is still open');
    assert.ok(bytes.length <= budget, name + ' grew beyond ' + budget);
  }
  if (args.includes('--measure')) {
    const { measure } = await import('../schwa-review/stream-cost.mjs');
    const compiler = args.find(x => !x.startsWith('--')) ?? 'out/schwac.wasm';
    measure(compiler, path, dir + '/timed.wasm', modules);
  }

  // The consumer owes the lower stream even when the depth is unknown.
  for (const action of ['', '(finish child) (finish child)', '(free! child)'])
    build(body.replace('(finish child)', action), /S6005/);
} finally {
  cleanup();
}
