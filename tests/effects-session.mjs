// node tests/effects-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { schwaSession } from '../tools/session.mjs';

// All edits preserve the physical call ABI. A rejected change must not
// reach an existing call instruction or replace an installed table entry.
function check(flags, input, numbers, errors, profile = '') {
  const args = ['tools/repl.mjs', ...flags, '(checked)'];
  if (profile) args.push(profile);
  const r = spawnSync(process.execPath, args,
                      { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  const log = r.stdout + r.stderr;
  assert.equal(r.status, 0, log);
  assert.deepEqual(log.match(/^\d+$/gm)?.map(Number), numbers, log);
  assert.deepEqual(log.match(/S\d{4}:/g), errors.map(n => 'S' + n + ':'), log);
}

for (const flags of [[], ['--chez']]) {
  check(flags, `
(func (base) -> i32 1)
(func (next) -> i32 (+ 2 (base)))
(func (render) -> i32 (+ 4 (next)))
(render)
(func (base) -> i32 (with-frame (r) 60))
(render)
(func (base) -> i32 100)
(render)
(func (render) -> i32 (with-frame (r) 80))
(render)
`, [7, 7, 106, 106], [6003, 6003], '(profile render audio)');

  check(flags, `
(func (inner) -> i32 10)
(func (outer) -> i32 (effects) (inner))
(outer)
(func (inner) -> i32 (with-frame (r) 73))
(outer)
(func (inner) -> i32 20)
(outer)
(signature (op) -> i32 (effects))
(func (step) -> i32 30)
(const f (function op step))
(func (call-f) -> i32 (op f))
(call-f)
(func (step) -> i32 (with-frame (r) 44))
(call-f)
(func (step) -> i32 50)
(call-f)
(hook (tone) -> i32 (effects) 6)
(tone)
(impl (tone) -> i32 (with-frame (r) 98))
(tone)
(impl (tone) -> i32 96)
(tone)
`, [10, 10, 20, 30, 30, 50, 6, 6, 96], [6003, 6003, 6003]);

  check(flags, `
(buffer words i32 1)
(func (read) -> i32 3)
(func (relay) -> i32 (read))
(func (caller) -> i32
  (let ([xs (mut (slice i32)) words]) (relay)))
(caller)
(func (read) -> i32 (^ (slice-at words 0)))
(caller)
(func (read) -> i32 42)
(caller)
`, [3, 3, 42], [6001]);
}

// Loads belong to the Schwa REPL. A failed replacement cannot silently
// remove a profile. A subsequent good file can remove it deliberately.
const dir = mkdtempSync('out/profile-');
const path = dir + '/song.schwa';
const name = '(' + dir.replace('/', ' ') + ' song)';
const s = schwaSession(['(checked)']);
async function load(clause, body, error) {
  writeFileSync(path, `(module ${name} (checked) ${clause})
(func (render) -> i32 ${body})
(expose "render" render)`);
  const text = (await s.load(name)).join('\n');
  if (error) assert.match(text, error);
  else assert.match(text, /say\tloaded/);
}
try {
  assert.doesNotMatch((await s.begun).join('\n'), /error\t/);
  const clause = '(profile render audio)';
  const bad = '(with-frame (r) 7)';
  const edit = `(func (render) -> i32 ${bad})`;
  await load(clause, '8');
  await load('', '(unknown)', /S4000/);
  assert.match((await s.statement(edit)).join('\n'), /S6003/);
  await load('(profile missing audio)', '8', /S6003/);
  assert.match((await s.statement(edit)).join('\n'), /S6003/);
  await load('', bad);
  await load(clause, bad, /S6003/);
  assert.doesNotMatch((await s.statement(edit)).join('\n'), /error\t/);
} finally {
  s.end();
  rmSync(dir, { recursive: true, force: true });
}
console.log('profile reloads and effect-only edit rollback agree');
