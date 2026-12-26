// An edit and a trap must each leave a usable checked session.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const lines = [
  '(layout point [x i32])',
  '(func (scratch [n i32]) -> i32 ' +
    '(with-frame (r) (point.x (new r point [x n]))))',
  '(scratch 42)',
  '(func (all) -> i32 (with-frame (r) ' +
    '(let ([xs (frame-zeroed r i32 16384)]) ' +
    '(+ (slice-len xs) (^ (slice-at xs 0))))))',
  '(all)',
  '(func (fail) (with-frame (r) ' +
    '(let ([xs (frame-zeroed r i32 12)]) ' +
    '(set! (^ (slice-at xs 0)) 99) ' +
    '(with-frame (s) (drop (slice-len (frame-zeroed s i32 16384)))))))',
  '(fail)',
  '(all)',
  '(func (scratch [n i32]) -> i32 (with-frame (r) (new r point [x n])))',
  '(scratch 11)',
  '(func (last [n i32]) -> i32 (with-frame (r) ' +
    '(let ([v (vec-of r i32)]) (vec-reserve! v n) ' +
    '(vec-append-one! v n) (with-view (xs v) (^ (slice-at xs 0))))))',
  '(last 33)',
  '(func (last [n i32]) -> i32 (with-frame (r) ' +
    '(let ([v (vec-of r i32)] [a v]) ' +
    '(with-view (xs v) (vec-append-one! a n) (slice-len xs)))))',
  '(last 8193)',
  '(all)',
  '(last 77)',
];

for (const flags of [[], ['--chez']]) {
  const args = ['tools/repl.mjs', ...flags, '(checked)'];
  const r = spawnSync(process.execPath, args,
    { input: lines.join('\n') + '\n', encoding: 'utf8' });
  if (r.error) throw r.error;
  const log = r.stdout + r.stderr;
  assert.equal(r.status, 0, log);
  assert.equal(log.match(/it stopped: unreachable/g)?.length, 2, log);
  assert.equal(log.match(/S6001/g)?.length, 1, log);
  assert.equal(log.match(/S6002/g)?.length, 1, log);
  assert.deepEqual(log.match(/^\d+$/gm),
    ['42', '16384', '16384', '11', '33', '16384', '77'], log);
}
console.log('both sessions recover the arena and preserve valid definitions');
