// node tests/linear-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function check(flags, input, expected, errors, traps = 0) {
  const r = spawnSync(process.execPath,
    ['tools/repl.mjs', ...flags, '(checked)'],
    { input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  const log = r.stdout + r.stderr;
  assert.equal(r.status, 0, log);
  assert.deepEqual(log.match(/^\d+$/gm)?.map(Number), expected, log);
  assert.deepEqual(log.match(/S\d{4}:/g) ?? [],
                   errors.map(n => 'S' + n + ':'), log);
  assert.equal(log.match(/it stopped: unreachable/g)?.length ?? 0, traps, log);
}

// Fill all 64 KiB with 128 live 512-byte records. A Wasm trap bypasses
// normal cleanup. Reset only after unwinding the complete checked stack.
const fields = t => Array.from({ length: 64 }, (_, i) => `[f${i} ${t}]`)
                         .join(' ');

for (const flags of [[], ['--chez']]) {
  check(flags, `
(layout big ${fields('i64')})
(func (depth [n i32]) -> i32
  (with-cleanup ([p (new-owned big ${fields('(i64 0)')}) free!])
    (if (= n 1) 1 (+ 1 (depth (- n 1))))))
(depth 128)
(depth 129)
(depth 128)
`, [128, 128], [], 1);

  // The machine signatures of leaf and relay never change. A throw
  // would strand the caller's manual obligation through two calls.
  check(flags, `
(layout point [x i32])
(tag (lost))
(func (leaf) -> i32 2)
(func (relay) -> i32 (leaf))
(func (run) -> i32
  (let ([p (new-owned point [x 40])]
        [v (+ (point.x p) (relay))])
    (free! p)
    v))
(run)
(func (leaf) -> i32 (throw lost))
(run)
(func (run) -> i32 (let ([p (new-owned point [x 65])]) (point.x p)))
(run)
(func (leaf) -> i32 3)
(run)
`, [42, 42, 42, 43], [6005, 6005]);

  // A with-cleanup caller must continue to release its resource if
  // a callee begins throwing after an edit that preserves the ABI.
  check(flags, `
(layout point [x i32])
(tag (lost))
(func (step) -> i32 3)
(func (attempt) -> i32
  (try
    (with-cleanup ([p (new-owned point [x 39]) free!])
      (+ (point.x p) (step)))
    (catch (lost) 1)))
(func (many) -> i32
  (let ([i 0] [total 0])
    (while (< i 12000) (inc! total (attempt)) (inc! i))
    total))
(attempt)
(func (step) -> i32 (throw lost))
(many)
(func (step) -> i32 5)
(attempt)
`, [42, 12000, 44], []);

  check(flags, `
(handle ticket i32 (linear))
(func (finish [t ticket]) -> i32 (unwrap ticket t))
(func (run) -> i32 (finish (wrap ticket 42)))
(run)
(func (finish [t ticket]) -> i32 17)
(run)
(func (finish [t ticket]) -> i32 (+ (unwrap ticket t) (unwrap ticket t)))
(run)
(func (finish [t ticket]) -> i32 (+ (unwrap ticket t) 1))
(run)
`, [42, 42, 42, 43], [6005, 6005]);

  // A cleanup is a real edge in the effect graph. Editing a helper
  // must also revalidate every registered cleanup that reaches it.
  check(flags, `
(tag (lost))
(handle ticket i32 (linear))
(func (verify [x i32]) (nop))
(func (finish! [t ticket]) (verify (unwrap ticket t)))
(func (run) -> i32 (with-cleanup ([x (wrap ticket 3) finish!]) 42))
(run)
(func (verify [x i32]) (throw lost))
(run)
`, [42, 42], [6005]);
}
console.log('linear obligations, cleanup and edit rollback agree');
