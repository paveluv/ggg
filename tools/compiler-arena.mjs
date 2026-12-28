// Run from the input tree. Pass another built compiler tree to measure
// it on the same source and libraries. --sites walks a stack per request
// and is much slower. Measure time separately with compiler-growth.mjs.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync,
         writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { getCallSites } from 'node:util';
import { nodeInstance } from '../host/node/node.mjs';

const args = process.argv.slice(2);
const sites = args.at(-1) === '--sites';
if (sites) args.pop();
if (args.length > 2 || args.some(s => s.startsWith('-'))) {
  console.error('usage: node tools/compiler-arena.mjs ' +
                '[source [compiler-tree]] [--sites]');
  process.exit(2);
}
const main = 'schwa/schwac.schwa';
const [input = main, tree = '.'] = args;
const root = resolve(tree);
const compiler = join(root, 'out/schwac.wasm');
const scratch = mkdtempSync(join(tmpdir(), 'schwa-arena-'));

// Only the two files containing probes shadow the compiler libraries.
// Stop on a changed insertion point instead of giving partial counts.
function overlay(file, probes, imports) {
  let text = readFileSync(join(root, file), 'utf8');
  for (const [after, probe] of probes) {
    assert.equal(text.split(after).length, 2, 'expected once in ' + file +
                 ' ' + after);
    text = text.replace(after, after + '\n  ' + probe);
  }
  mkdirSync(join(scratch, dirname(file)));
  writeFileSync(join(scratch, file), text + '\n' + imports + '\n');
}

const rows = new Map();
let tracked, live = 0, peak = 0;
function add(name, n) {
  let r = rows.get(name);
  if (!r) rows.set(name, r = { name, calls: 0, bytes: 0, rounded: 0 });
  r.calls++;
  r.bytes += n;
  r.rounded += Math.ceil(n / 8) * 8;
}
const measure = {
  start(a) { tracked = a; },
  chunk(a, bytes) {
    if (a !== tracked) return;
    live = bytes ? live + (bytes >>> 0) : 0;
    peak = Math.max(peak, live);
  },
  take(a, n) {
    if (a !== tracked) return;
    add('total', n >>> 0);
    if (!sites) return;
    // Skip take, arena-alloc and the optional allocator wrapper.
    const frames = getCallSites(4);
    const site = i => frames[i].functionName.replace(/^\$/, '');
    const caller = site(2);
    const wrapped = caller === 'mem-alloc' || caller === 'mem-resize';
    add(wrapped ? site(3) : caller, n >>> 0);
  },
};

function compile(path, source, name, ...flags) {
  const args = [source, join(scratch, name), ...flags];
  const mod = new WebAssembly.Module(readFileSync(path));
  const instance = nodeInstance(mod, args, undefined, { measure });
  assert.equal(instance.main(), 0);
  return readFileSync(args[1]);
}

try {
  // Track the output build's arena. --check creates its own arena.
  const buildArena = '(let ([a (arena-new)]\n          [out (text-of none)])';
  overlay(main, [[buildArena, '(track (i32 a))']],
          '(host-func (track [a i32]) "measure" "start")');
  overlay('ggg/heap.schwa', [
    ['(func (arena-alloc [a (@ arena)] [n i32]) -> i32', '(take (i32 a) n)'],
    ['(set! (arena-chunk.bytes chunk) bytes)', '(chunk! (i32 a) bytes)'],
    ['(func (arena-reset! [a (@ arena)])', '(chunk! (i32 a) 0)'],
  ], `(host-func (take [a i32] [n i32]) "measure" "take")
(host-func (chunk! [a i32] [n i32]) "measure" "chunk")`);
  const cwd = process.cwd();
  try {
    process.chdir(scratch);
    compile(compiler, main, 'profiled.wasm', '--lib', root);
  } finally {
    process.chdir(cwd);
  }
  const normal = compile(compiler, input, 'normal.wasm');
  const profiled = join(scratch, 'profiled.wasm');
  const counted = compile(profiled, input, 'counted.wasm');
  assert.ok(normal.equals(counted), 'probes changed output');
  assert.ok(peak && rows.size, 'missing arena probes');
  console.log('main arena peak chunk bytes', peak);
  console.log('calls requested rounded site');
  for (const r of [...rows.values()].sort((a, b) => b.rounded - a.rounded)) {
    console.log(r.calls, r.bytes, r.rounded, r.name);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
