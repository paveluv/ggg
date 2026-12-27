// node tests/expansion.mjs after building out/schwac.wasm.
// Exercise the default allowances with small inputs. Each failure has
// to be a diagnostic from both compilers, with no partial or stale file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const input = 'out/expansion.schwa';
const output = 'out/expansion.wasm';
const wat = 'out/expansion.wat';
const compiler = 'out/schwac.wasm';
let count = 0;
function build(source, expected, chain, mode = '') {
  writeFileSync(input, `(module (out expansion)${mode})\n${source}\n`);
  let first;
  for (const [exe, ...args] of [
    [process.execPath, 'tools/run.mjs', compiler, input, output],
    ['scheme', '--script', 'meta/build.ss', input, 'expansion'],
  ]) {
    writeFileSync(output, 'stale');
    if (exe === 'scheme') writeFileSync(wat, 'stale');
    const run = spawnSync(exe, args, { encoding: 'utf8', timeout: 30000 });
    if (run.error) throw run.error;
    const said = (run.stdout + run.stderr).trim()
      .replace(/^Exception in schwa: /, '');
    assert.equal(run.status, expected ? 1 : 0, said.slice(0, 500));
    let answer;
    if (expected) {
      assert.equal(existsSync(output), false);
      if (exe === 'scheme') assert.equal(existsSync(wat), false);
      assert.ok(said.includes('expansion limit: ' + expected), said);
      assert.match(said, /^out\/expansion.schwa:\d+:/);
      assert.ok(said.includes('\n  expanding ' + chain), said);
      assert.ok(said.length < 256, said.slice(0, 256));
      answer = said;
    } else {
      answer = readFileSync(output);
      assert.ok(WebAssembly.validate(answer));
    }
    if (first) assert.deepEqual(answer, first);
    first = answer;
  }
  count++;
  return first;
}

function body(forms) {
  return `(func (test) ${forms})
(expose "test" test)`;
}

// Both end points fit in an i64. A forward span may overflow signed
// subtraction. The reverse case has no turns and must not run its body.
const low = '-9223372036854775808';
build(body(`(unroll (i ${low} 9223372036854775807) (nop))`),
      'unroll count (4096)', 'unroll');
build(body(`(unroll (i 9223372036854775807 -9223372036854771712) (bad))`));
build(body('(unroll (i 0 4097))'), 'unroll count (4096)', 'unroll');
const last = build(`(host-func (visit [x i32]) "trace" "visit")
(func (test) (unroll (i 0 4096) (visit i)))
(expose "test" test)`);
let next = 0;
const trace = { visit(i) { assert.equal(i, next++); } };
new WebAssembly.Instance(new WebAssembly.Module(last), { trace })
  .exports.test();
assert.equal(next, 4096);

// A chain of updates folds into deeply nested WAT. Printing that
// expression must also finish within the timeout, with bounded padding.
const sum = build(`(func (test) -> i32
  (let ([n 0])
    (unroll (i 0 4096) (inc! n (+ i 1)))
    n))
(expose "test" test)`);
assert.equal(new WebAssembly.Instance(new WebAssembly.Module(sum))
  .exports.test(), 4096 * 4097 / 2);
assert.ok(readFileSync(wat).length < 2 * 1024 * 1024);

const turns = '(unroll (i 0 4096))';
const exact = body(turns.repeat(64));
build(exact);
build(exact + '\n(func (extra) (unroll (j 0 1)))\n(expose "extra" extra)',
      'unroll (262144)', 'unroll');
build(body(`(unroll (j 0 4096) ${turns})`), 'unroll (262144)', 'unroll');
build(`(macro (outer n) (expand n))
(macro (expand n) (unroll (i 0 4096) (unroll (j 0 4096) (drop (+ i j n)))))
(func inline (inside [x i32]) (outer x))
${body('(inside 7)')}`, 'unroll (262144)',
      'unroll <- unroll <- expand <- outer <- inside');

// Restrict the active stack even when each call is cheap. The grow
// template represents an enormous tree in very little space.
for (const [expr, name] of [
  ['(set! (again) 1)', 'set!'],
  ['(drop (place-of (again)))', 'place-of'],
  ['(inc! (again))', 'inc!'],
]) {
  build('(macro (again) (again))\n' + body(expr),
        'macro depth (200)', name);
}
build(`(macro (grow x) (grow (+ x x)))
${body('(grow 1)')}`, 'macro depth (200)', 'grow');
build(`(macro (nest x) (if x (then (nest x)) (else (nop))))
(func (test [a i32]) (nest a))
(expose "test" test)`, 'macro depth (200)', 'nest <- if');
const macro = 'macro (1048576)';
build('(macro (grow x) (grow (+ x x)))\n(grow 1)', macro, 'grow');
build('(macro (grow x ...) (grow x ... x ...))\n' + body('(grow 1)'),
      macro, 'grow');
build('(macro (grow s) (grow "<s><s>"))\n' + body('(grow "a")'),
      macro, 'grow');

// Few invocations can hide a great deal of substitution or folding.
const tree = (end) => `(macro tree
  [(tree () x) ${end}]
  [(tree (_ rest ...) x) (tree (rest ...) (+ x x))])
${body(`(tree (${'a '.repeat(32)}) 1)`)}`;
build(tree('(unroll (i 0 1) (drop x))'), 'unroll (262144)', 'unroll');
build(tree('(drop x)'), 'work (2097152)', '+ <- +');

function calls(n, double) {
  let source = '(func inline (level0 [x i32]) -> i32 (+ x 1))\n';
  for (let i = 1; i < n; i++) {
    const arg = `(level${i - 1} x)`;
    const call = double ? `(+ ${arg} ${arg})` : arg;
    source += `(func inline (level${i} [x i32]) -> i32 ${call})\n`;
  }
  return source + body(`(drop (level${n - 1} 1))`);
}
build(calls(128, false));
build(calls(129, false), 'inline depth (128)', 'level0 <- level1');
build(calls(20, true), 'inline (32768)', 'level');

// Many possible ownership paths, few distinct layouts. Emit one bounded
// release per shared subtree and none at all for unreachable disposal.
function composite(levels, width, { used = true, rows = false } = {}) {
  let s = '(layout t0 [v i32])\n';
  if (rows) s += '(layout cell [x (@own? t0)] [y (@own? t0)] [z (@own? t0)])\n';
  for (let i = 1; i <= levels; i++) {
    const fields = Array.from({ length: width }, (_, j) => {
      const child = rows && j ? 'cell' : 't' + (i - 1);
      return `[c${j} (@own? ${child})]`;
    });
    s += `(layout t${i} ${fields.join(' ')})\n`;
  }
  const target = 't' + levels;
  const empty = Array.from({ length: width }, (_, j) => `[c${j} none]`);
  s += `(func (end [p (@own ${target})]) (free! p))\n`;
  return s + body(used ? `(end (new-owned ${target} ${empty.join(' ')}))`
                       : '(nop)');
}

const checked = ' (checked)';
const plain = build(body('(nop)'), null, null, checked);
const unused = build(composite(16, 2, { used: false }), null, null, checked);
assert.deepEqual(unused, plain);
for (const [depth, width] of [[128, 1], [16, 2], [32, 2], [2, 64]]) {
  const wasm = build(composite(depth, width), null, null, checked);
  assert.ok(wasm.length < 512 + 128 * depth * width, wasm.length);
  const e = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
  for (let i = 0; i < 12000; i++) e.test();
}
build(composite(129, 1), 'inline depth (128)', 'free!', checked);

// Here every row owns one predecessor and 65 cells. Each cell has three
// direct children. Even with sharing, 126 * (1 + 65 * 4) exceeds 32,768.
build(composite(126, 66, { rows: true }), 'inline (32768)', 'free!', checked);

// Signal once while the body is being copied or cleanup generated. A
// cancelled file build must not be retried or publish a module.
function cancel(source, limit, expected, mode = '') {
  writeFileSync(input, `(module (out expansion)${mode})\n` + source);
  writeFileSync(output, 'stale');
  let polls = 0;
  let message;
  const instance = nodeInstance(new WebAssembly.Module(readFileSync(compiler)),
    [input, output], undefined, {
      compiler: { cancelled: () => ++polls === limit },
      host: { log: (at) => { message = at; } },
    });
  assert.equal(instance.main(), 1);
  assert.equal(polls, limit);
  assert.equal(existsSync(output), false);
  const bytes = new DataView(instance.memory.buffer);
  const n = bytes.getUint32(message, true);
  const said = new TextDecoder().decode(
    new Uint8Array(bytes.buffer, message + 4, n));
  assert.match(said, expected);
}
cancel(exact, 32, /test: expansion cancelled\n  expanding unroll/);
cancel(composite(16, 64), 16, /release't\d+: expansion cancelled/, checked);
console.log(`${count} expansion cases agree and file cancellation works`);
