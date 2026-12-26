// node tests/sealed-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { schwaSession } from '../tools/session.mjs';

const cases = '(sum-layout (expr e) (sealed expr.kind) [2 number] [1 arg]';
const match = '(func (read [x (@ expr)]) -> i32 ' +
  '(case-is x [(n number) (number.value n)] [(a arg) 7]';
const add = '(layout third (sub expr)) ' + cases + ' [3 third])';

for (const flags of [[], ['--chez']]) {
  // Rebuild old rows and matches together on retagging. A new case
  // invalidates the old match. Publish both changes or neither.
  const input = `
(layout expr [kind i32])
(layout number (sub expr) [value i32])
(layout arg (sub expr))
(sum-layout (expr e) (sealed expr.kind) [1 number] [2 arg])
(data lit number (row [value 42]))
${match}))
(read lit)
${cases})
(read lit)
(begin ${add})
(read lit)
(layout number (sub expr) [extra i32] [value i32])
(read lit)
(begin ${add} ${match} [(_ third) 123])))
(data last third (row))
(read last)
(read lit)
lit
`;
  const r = spawnSync(process.execPath,
    ['tools/repl.mjs', ...flags, '(checked)'],
    { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  const reads = [...text.matchAll(/^> \(read \w+\)\n(\d+)/gm)];
  assert.deepEqual(reads.map(m => +m[1]), [42, 42, 42, 42, 123, 42], text);
  assert.match(text, /case-is: it has no clause for third/, text);
  assert.match(text, /S5001: number: missing field extra/, text);
  assert.match(text, /^> lit\nS4000:/m, text);
}
// Only the self-hosted session has a file loader. Adding a case to
// a module must invalidate a match defined outside that file too.
const dir = mkdtempSync('out/sealed-');
const session = schwaSession(['(checked)']);
try {
  const name = '(' + dir.replace('/', ' ') + ' shapes)';
  const load = async (extra, tag) => {
    writeFileSync(dir + '/shapes.schwa', `(module ${name} (checked))
(layout expr [kind i32])
(layout number (sub expr) [value i32])
(layout arg (sub expr))
${extra}
${cases}${tag})`);
    return (await session.load(name)).join('\n');
  };
  const third = '(layout third (sub expr))';
  const tag = ' [3 third]';
  assert.match(await load('', ''), /loaded/);
  const edit = async s => (await session.statement(s)).join('\n');
  assert.match(await edit(match + '))'), /defined read/);
  assert.match(await load(third, tag), /no clause for third/);
  assert.match(await load(third, ''), /none of the kinds/);
  assert.match(await edit(match + ' [else 9]))'), /redefined read/);
  assert.match(await load(third, tag), /recompiled: read/);
} finally {
  session.end();
  rmSync(dir, { recursive: true, force: true });
}
console.log('sealed rows and exhaustive matches follow session edits');
