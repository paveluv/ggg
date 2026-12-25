// node tests/cancel.mjs after building out/repl.wasm. Exercise the
// compiler's poll and the terminal's shared stop word independently.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { on } from 'node:events';
import { writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { raiseStop } from '../host/js/ggg-thread.js';
import { schwaSession } from '../tools/session.mjs';

const libraries = ['(ggg base)'];
const first = '(func (held) -> i32 4)';
const next = '(func (held) -> i32 (unroll (i 0 4096) (nop)) 99)';

// Interrupt an expansion in progress. Only one poll asks for a stop.
// This definition must leave no pieces or intermediate changes behind.
let polls = 0;
let armed = false;
const compiler = schwaSession(libraries, undefined, undefined,
                              () => armed && ++polls === 3);
await compiler.begun;
assert.ok((await compiler.statement(first)).includes('say\tdefined held'));
armed = true;
const cancelled = await compiler.statement(next);
armed = false;
assert.equal(cancelled.length, 1);
assert.match(cancelled[0], /^error\t.*expansion cancelled/);
assert.equal(polls, 3);
assert.deepEqual(await compiler.statement(first), ['say\tunchanged: held']);
assert.ok((await compiler.statement(next)).includes('say\tredefined held'));
compiler.end();

// Stop while building the second library. Neither the first piece nor
// its data or session number may survive. Compare the whole retry with
// a clean session, including addresses and emitted bytes.
const imports = '(out cancelled-a) (out cancelled-b)';
for (const name of ['a', 'b']) {
  const work = name === 'b' ? '(unroll (i 0 4096) (nop))' : '';
  writeFileSync(`out/cancelled-${name}.schwa`, `(library
    (out cancelled-${name}) (layer 5)
    (import (ggg base)) (export kept-${name}))
(buffer values-${name} i32 12)
(func (kept-${name}) -> i32
  ${work}
  (i32 values-${name}))`);
}
for (const method of ['statement', 'child']) {
  const form = method === 'child' ? imports : `(import ${imports})`;
  const clean = schwaSession(libraries);
  const test = schwaSession(libraries, undefined, undefined,
                            () => armed && ++polls === 3);
  await Promise.all([clean.begun, test.begun]);
  polls = 0;
  armed = true;
  const result = await test[method](form);
  armed = false;
  assert.equal(result.length, 1);
  assert.match(result[0], /^error\t.*kept-b: expansion cancelled/);
  assert.deepEqual(await test[method](form), await clean[method](form));
  clean.end();
  test.end();
}

// Exhausting a budget also rolls back the current statement. A fresh
// statement can use the entire budget again.
for (const flags of [[], ['--chez']]) {
  const body = '(unroll (i 0 4096) (unroll (j 0 4096)))';
  const fail = `(func (held) -> i32 ${body} 7)`;
  const input = [first, fail, '(held)', next, '(held)', ''].join('\n');
  const run = spawnSync(process.execPath,
    ['tools/repl.mjs', ...flags, ...libraries],
    { input, encoding: 'utf8', timeout: 30000 });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout + run.stderr, /expansion limit: unroll/);
  assert.deepEqual(run.stdout.match(/^\d+$/gm), ['4', '99']);
}

// As in the terminal, signal the active session through shared memory.
// Two requests for the same statement must not leak into the next one.
const worker = new Worker(new URL('../tools/repl-worker.mjs', import.meta.url),
                          { workerData: { libraries } });
let word;
async function ask(message) {
  const said = [];
  worker.postMessage(message);
  for await (const [m] of on(worker, 'message')) {
    if (m.word) word = new Int32Array(m.word.buffer, m.word.at, 1);
    if (m.say !== undefined) said.push(m.say);
    if (m.done) return said.join('\n');
  }
}
try {
  await ask({ begin: true });
  assert.match(await ask({ statement: first }), /^defined held/);
  raiseStop(word, 1);
  raiseStop(word, 1);
  assert.match(await ask({ statement: next }), /expansion cancelled/);
  assert.equal(Atomics.load(word, 0) & (1 | 1 << 31), 0);
  assert.equal(await ask({ statement: '(held)' }), '4');
  assert.match(await ask({ statement: next }), /^redefined held/);
  assert.equal(await ask({ statement: '(held)' }), '99');
} finally {
  await worker.terminate();
}
console.log('cancelling expansion preserves the session and its definitions');
