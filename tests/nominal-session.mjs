// node tests/nominal-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Same table slot, same handle bits, distinct declarations. A rejected
// edit must leave the last good function, row and slot usable together.
const input = `
(handle texture i32)
(handle sampler i32)
(signature (visit [x i32]) -> i32 (effects))
(signature (other [x i32]) -> i32 (effects))
(func (step [x i32]) -> i32 (+ x 1))
(const cb (function visit step))
(const id (wrap texture 5))
(layout record [fun visit] [token texture])
(data first record (row [fun cb] [token id]))
(func (run) -> i32
  (visit (record.fun first) (unwrap texture (record.token first))))
(run)
(func (step [x i32]) -> i32 (+ x 2))
(run)
(const cb (function other step))
(run)
(const id (wrap sampler 5))
(run)
(signature (visit [x texture]) -> i32 (effects))
(run)
(func (step [x texture]) -> i32 99)
(run)
(handle texture i32)
(signature (visit [x i32]) -> i32 (effects))
(run)
cb
id
`;

for (const flags of [[], ['--chez']]) {
  const r = spawnSync(process.execPath,
    ['tools/repl.mjs', ...flags, '(checked)'],
    { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  const results = [...text.matchAll(/^> \(run\)\n(\d+)/gm)];
  assert.deepEqual(results.map(m => +m[1]), [6, 7, 7, 7, 7, 7, 7], text);
  assert.match(text, /S5001: record: invalid field fun/, text);
  assert.match(text, /S5001: record: invalid field token/, text);
  assert.equal(text.match(/step is not of the kind visit/g)?.length, 2, text);
  assert.match(text, /unchanged: texture/, text);
  assert.match(text, /unchanged: visit/, text);
  assert.match(text, /^> cb\nS5004:/m, text);
  assert.match(text, /^> id\nS5004:/m, text);
}
console.log('nominal identities and rollback agree in both sessions');
