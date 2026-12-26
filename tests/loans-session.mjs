// A permission-only change preserves the physical signature. Both
// sessions must recheck callers before committing the new definition.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const lines = [
  '(buffer words i32 8)',
  '(func (fill [xs (mut (slice i32))] [v i32]) (each (p xs) (set! (^ p) v)))',
  '(func (read [xs (slice i32)]) -> i32 (^ (slice-at xs 0)))',
  '(func (caller [xs (slice i32)]) -> i32 (read xs))',
  '(fill (slice-sub words 2 3) 7)',
  '(caller (slice-sub words 2 3))',
  '(func (read [xs (mut (slice i32))]) -> i32 ' +
    '(set! (^ (slice-at xs 0)) 24) 88)',
  '(caller (slice-sub words 2 3))',
  '(read (slice-sub words 2 3))',
  '(func (read [xs (slice i32)]) -> i32 (+ (slice-len xs) 1))',
  '(caller (slice-sub words 2 3))',
  '(let ([w (mut (slice i32)) words] [v w]) (slice-len w))',
  '(let ([w (mut (slice i32)) words] [v w]) (slice-len v))',
  '(fill (slice-prefix words 2) 9)',
  '(^ (slice-at words 0))',
  '(^ (slice-at words 2))',
];

for (const flags of [[], ['--chez']]) {
  const args = ['tools/repl.mjs', ...flags, '(checked)'];
  const r = spawnSync(process.execPath, args,
    { input: lines.join('\n') + '\n', encoding: 'utf8' });
  if (r.error) throw r.error;
  const log = r.stdout + r.stderr;
  assert.equal(r.status, 0, log);
  assert.match(log, /then caller no longer builds:\ncaller: S6001/);
  assert.match(log, /S6001: competing access/);
  assert.equal(log.match(/S6001/g)?.length, 2, log);
  assert.deepEqual(log.match(/^\d+$/gm), ['7', '7', '7', '4', '8', '9', '7'],
                   log);
}
console.log('both sessions recheck slice rights and roll back failed edits');
