// node tests/cleanup-bounds.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, cleanup, dir, instantiate, run } from './checked-build.mjs';

// Check the text assembled by Chez after comparing the two binaries.
// No catch in the input, so every try_table protects a cleanup.
function guarded(body, count, throws = false) {
  const bytes = build(body + '\n(expose "run" run)');
  const wat = readFileSync(dir + '/sample.wat', 'utf8');
  assert.equal(wat.match(/\btry_table\b/g)?.length ?? 0, count, body);
  const e = instantiate(bytes);
  for (let i = 0; i < 3; i++) {
    if (throws) assert.throws(() => e.run(), WebAssembly.Exception);
    else assert.equal(e.run(), 42);
  }
}

const point = '(layout point [x i32])';
const fresh = '(new-owned point [x 40])';
function guards() {
  for (const bound of ['(effects)', '(effects throw)']) {
    guarded(`
(signature (op) -> i32 ${bound})
(func (step) -> i32 2)
(hook (base) -> i32 (effects) 40)
(func (run) -> i32
  (with-frame (r)
    (drop (slice-len (frame-zeroed r i32 16384)))
    (+ (base) (op (function op step)))))`, bound === '(effects)' ? 0 : 1);
  }
  for (const bound of ['(effects)', '', '(effects throw)', '(effects host)']) {
    guarded(`${point}
(func (step) -> i32 ${bound} 2)
(func (run) -> i32
  (with-owned ([p ${fresh}]) (+ (point.x p) (step))))`,
            bound === '(effects)' ? 0 : 1);
  }
  // The slot, even with the receiver erased, carries its own bound.
  for (const effect of ['read', 'read throw']) {
    guarded(`
(layout box (exists T)
  [get (fn [p (@ T)] -> i32 (effects ${effect}))]
  [size allocation-size])
(layout item (sub box) [value i32])
(func (get [p (@ item)]) -> i32 (item.value p))
(func (run) -> i32
  (with-owned ([p (pack box (new-owned item
                    [get (function box.get get)] [value 42]))])
    (unpack (b p) (call (box.get b) b))))`, effect === 'read' ? 0 : 1);
  }
  // Throwing argument of a nonthrowing call in a return operand.
  guarded(`${point}
(tag (lost))
(func (pass [n i32]) -> i32 (effects) n)
(func (fail) -> i32 (effects throw) (throw lost))
(func (run) -> i32
  (with-owned ([p ${fresh}]) (return (pass (fail)))))`, 1, true);

  // The first resource needs protection during the second acquisition.
  guarded(`${point}
(tag (lost))
(func (later) -> (@own point) (effects alloc write throw)
  (when 1 (throw lost))
  ${fresh})
(func (run) -> i32
  (with-owned ([p ${fresh}] [q (later)]) (+ (point.x p) (point.x q))))`,
          1, true);
}

function session(flags, input, results) {
  const r = run(process.execPath, ['tools/repl.mjs', ...flags, '(checked)'],
                input);
  const log = r.stdout + r.stderr;
  assert.equal(r.status, 0, log);
  assert.deepEqual(log.match(/^\d+$/gm)?.map(Number), results, log);
  assert.deepEqual(log.match(/S\d{4}:/g), ['S6003:'], log);
  assert.doesNotMatch(log, /it stopped/);
}

function edits(flags) {
  // Widening or removing the declaration preserves the Wasm ABI.
  // A missing cleanup would exhaust this heap after 8192 calls.
  session(flags, `
(layout point [x i32])
(tag (lost))
(func (step) -> i32 (effects) 3)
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
(func (step) -> i32 (effects) (throw lost))
(attempt)
(func (step) -> i32 (effects throw) (throw lost))
(many)
(func (step) -> i32 (effects) 5)
(attempt)
(func (step) -> i32 (throw lost))
(many)
`, [42, 42, 12000, 44, 12000]);

  // Reject installation under the old callback bound, then widen
  // the signature and retry. Each invocation needs the entire arena.
  session(flags, `
(tag (lost))
(signature (op) -> i32 (effects))
(func (step) -> i32 3)
(const f (function op step))
(func (attempt) -> i32
  (try
    (with-frame (r)
      (+ (slice-len (frame-zeroed r i32 16384)) (op f)))
    (catch (lost) 1)))
(attempt)
(func (step) -> i32 (throw lost))
(attempt)
(signature (op) -> i32 (effects throw))
(func (step) -> i32 (throw lost))
(attempt)
(attempt)
(func (step) -> i32 5)
(attempt)
`, [16387, 16387, 1, 1, 16389]);
}

try {
  guards();
  for (const flags of [[], ['--chez']]) edits(flags);
  console.log('cleanup guards agree across bounds, arguments and edits');
} finally {
  cleanup();
}
