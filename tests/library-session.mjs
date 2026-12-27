// node tests/library-session.mjs [repl.wasm]
// Run the actual pieces, including callers retained across failed edits.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { session } from '../host/js/ggg-session.js';
import { nodeImports } from '../host/node/node.mjs';
import { chezSession, schwaSession } from '../tools/session.mjs';

const dir = mkdtempSync('out/library-');
const name = id => `(${dir.replace('/', ' ')} ${id})`;
function library(id, body) {
  writeFileSync(`${dir}/${id}.schwa`,
    `(library ${name(id)} (checked) (export peek))\n${body}\n`);
  return name(id);
}

async function test(compiler, checks) {
  let ran;
  const said = [];
  const host = session({
    string: () => '',
    said: (_, text) => said.push(text),
    ran: () => ran(),
    imports: (piece, memory, kept) =>
      nodeImports(piece, () => memory, [], memory, kept),
  });
  async function want(input, expected) {
    const reply = typeof input === 'string' ? compiler.statement(input) : input;
    const lines = (await reply).map(line => line.split('\t'));
    if (lines.some(([kind]) => kind === 'error')) {
      assert.ok(!lines.some(([kind]) => kind === 'piece'));
    }
    said.length = 0;
    await new Promise(done => { ran = done; host.lines(lines); });
    const got = said.join('\n');
    if (expected instanceof RegExp) assert.match(got, expected);
    else assert.equal(got, expected, String(input) + '\n' + got);
  }
  try {
    await want(compiler.begun, '');
    await checks(want, compiler);
  } finally {
    compiler.end();
    host.end();
  }
}

const wasm = args => schwaSession(args, process.argv[2]);
const checked = ['(checked)'];
const buffer = '(buffer words i32 4)';
const head = '(func inline (peek [xs (slice i32)]) -> i32';
const priv = '(func (helper [xs (slice i32)]) -> i32';
const initial = `${priv} (slice-len xs))\n${head} (helper xs))`;
const pure = '(func (client [xs (slice i32)]) -> i32 (effects)';
const call = '(client words)';
const lib = name('ops');

async function imports(want) {
  await want(buffer, /defined words/);
  await want('(w:total (slice-prefix words 2))', '0');
  // Even a private, unused function is part of the verification.
  const bad = library('bad', `${initial}
(func (bad [xs (slice i32)]) -> i32 (effects) (^ (slice-at xs 0)))`);
  await want(`(import (prefix ${lib} p:) ${bad})`, /S6003/);
  await want('(p:peek words)', /S4000/);
  library('bad', `${head} (effects read) 9)`);
  await want(`(import (prefix ${lib} p:) ${bad})`, /imported/);
  await want(`${pure} (peek xs))`, /S6003/);
  await want(`${pure} (p:peek xs))`, /defined client/);
  await want(call, '4');
  await want('(import (ggg base))', /S4000/);
  await want(`${pure} (w:total xs))`, /S6003/);
  await want(call, '4');
}

// The self-hosted session can also edit open libraries and reload files.
// Neither path may change a client through a stale inlined body or bound.
async function edits(want, s) {
  const edit = text => s.in(lib + ' ' + text);
  await want(s.load(lib), /loaded /);
  await want(buffer, /defined words/);
  await want(`${pure} (peek xs))`, /defined client/);
  await want(call, '4');
  await want(edit(`${priv} (+ 1 (slice-len xs)))`), /redefined/);
  await want(call, '5');
  // An inferred export gains a read solely through its private helper.
  await want(edit(`${priv} (^ (slice-at xs 0)))`), /S6003/);
  await want(call, '5');
  await want(edit(`${head} (+ 2 (helper xs)))`), /recompiled: client/);
  await want(call, '7');
  await want(edit(`${head} (effects read) 9)`), /S6003/);
  await want(call, '7');
  await want(edit(head.replace('(slice i32)', '(mut (slice i32))') + ' 8)'),
             /S6001|S4000/);
  await want(call, '7');
  await want(edit('(buffer own i32 2)'), /S4000/);
  await want(s.load(lib), /loaded /);
  await want(call, '4');
}

// A library loaded for an invalid client has no piece or cached contract.
// Even an indirect caller through a forwarding library sees the edited
// export, including an inferred effect that changes its contract.
async function transitive(want, s) {
  const value = body => library('value', `(func (peek) -> i32 ${body})`);
  const leaf = value('(effects read) 3');
  const relay = name('relay');
  writeFileSync(dir + '/relay.schwa', `(library ${relay} (checked) (layer 1)
  (import (prefix ${leaf} src:)) (export answer))
(func inline (answer) -> i32 (+ 1 (src:peek)))`);
  const main = name('client');
  writeFileSync(dir + '/client.schwa', `(module ${main} (checked)
  (import ${relay}))
(signature (step) -> i32 (effects))
(const callback (function step answer))
(func (run) -> i32 (step callback))`);
  await want(s.load(main), /S6003/);
  await want('(answer)', /S4000/);
  value('4');
  await want(s.load(main), /loaded /);
  await want('(run)', '5');
  value('6');
  await want(s.load(leaf), /loaded /);
  await want('(run)', '7');
  value('(effects read) 8');
  await want(s.load(leaf), /S6003/);
  await want('(run)', '7');
}

async function reload(want, s) {
  await want(buffer, /defined words/);
  await want(`${pure} (p:peek xs))`, /defined client/);
  await want(call, '4');
  library('ops', `${head} (effects) 42)`);
  await want(s.load(lib), /loaded /);
  await want(call, '42');
  library('ops', `${head} (effects read) 8)`);
  await want(s.load(lib), /S6003/);
  await want(call, '42');
  library('ops', initial);
  await want(s.load(lib), /loaded /);
  await want(call, '4');
}

try {
  library('ops', initial);
  for (const open of [wasm, chezSession]) {
    await test(open([...checked, '(import (prefix (examples lib words) w:))']),
               imports);
  }
  await test(wasm(checked), edits);
  await test(wasm(checked), transitive);
  await test(wasm([...checked, `(import (prefix ${lib} p:))`]), reload);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('checked library sessions recheck edits and roll back atomically');
