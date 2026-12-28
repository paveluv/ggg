// node tests/existential-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Receiver and callback indices are both i32. An edit to either
// declaration can invalidate callers with identical machine types.
const slot = '(fn [env (@ T)] -> i32 (effects read))';
const header = `(layout box (exists T)
  [get ${slot}] [also ${slot}]
  [bytes allocation-size] [who i32])`;
const make = `(func (make) -> (@own box)
  (pack box
    (new-owned item
      [get (function box.get read-item)]
      [also (function box.also second)]
      [value 40] [who 1])))`;
const defs = `
${header}
(layout item (sub box) [value i32])
(layout other (sub box) [value i32])
(tag (lost))
(func (adjust) -> i32 2)
(func (read-item [i (@ item)]) -> i32 (+ (item.value i) (adjust)))
(func (second [i (@ item)]) -> i32 1)
${make}
(func (visit [f (@ box)]) -> i32 (effects read)
  (unpack (p f) (call (box.get p) p)))
(func (run) -> i32
  (with-owned ([s (make)]) (visit s)))
(run)
`;

const job = `(layout job (exists S)
  [finish (fn [p (@own S)] [n i32] -> i32 (effects read write release))])`;
const sizedJob = job.slice(0, -1) + ' [bytes allocation-size])';
const ticketed = `
${job}
(handle ticket i32 (linear))
(layout task (sub job) [id ticket])
(tag (lost))
(func (delta) -> i32 2)
(func (credit [t ticket] [n i32]) -> i32 (+ (unwrap ticket t) n))
(func (settle [p (@own task)] [n i32]) -> i32
  (split-owned (m p) ([id t])
    (free! m)
    (credit t n)))
(func (issue) -> (@own job)
  (let ([t (wrap ticket 40)])
    (pack job (new-owned task [finish (function job.finish settle)] [id t]))))
(func (collect [s (@own job)]) -> i32
  (unpack-owned (p s)
    (let ([f (job.finish p)]) (call f p (delta)))))
(func (run) -> i32
  (let ([i 0] [n 0])
    (while (< i 10000) (set! n (collect (issue))) (inc! i))
    n))
(run)
`;

function check(flags, input, expected, errors, start = defs) {
  const args = ['tools/repl.mjs', ...flags, '(checked)'];
  const r = spawnSync(process.execPath, args, {
    input: start + input, encoding: 'utf8', timeout: 30000,
  });
  if (r.error) throw r.error;
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  const results = [...text.matchAll(/^> \(run\)\n(\d+)/gm)];
  assert.deepEqual(results.map(m => +m[1]), [42, ...expected], text);
  assert.deepEqual(text.match(/S\d{4}:/g) ?? [],
                   errors.map(n => 'S' + n + ':'), text);
  return text;
}

for (const flags of [[], ['--chez']]) {
  // A frame constructor depends on the absence of an owner contract,
  // and on both targets of the select, even its unselected arm.
  const loan = '(layout box (exists T) [get ' + slot + '])';
  check(flags, `
${loan.slice(0, -1)} [bytes allocation-size])
(run)
(func (alt [x (@ other)]) -> i32 99)
(run)
(func (alt [x (@ item)]) -> i32 (throw lost))
(run)
(func (value [x (@ item)]) -> i32 (+ (item.n x) 1))
(run)
`, [42, 42, 42, 43], [6006, 6006, 6003], `
${loan}
(layout item (sub box) [n i32])
(layout other (sub box) [n i32])
(tag (lost))
(func (value [x (@ item)]) -> i32 (item.n x))
(func (alt [x (@ item)]) -> i32 0)
(func (run) -> i32
  (with-frame (r)
    (let ([b (pack box
              (new r item [n 42]
                [get (select (function box.get value)
                             (function box.get alt) 1)]))])
      (unpack (p b) (call (box.get p) p)))))
(run)
`);

  // A changed helper reaches the slot indirectly. The second callback
  // is installed but never called. Its effects still have to fit.
  check(flags, `
(func (adjust) -> i32 3)
(run)
(func (adjust) -> i32 (throw lost))
(run)
(func (second [i (@ item)]) -> i32 (throw lost))
(run)
(func (read-item [i (@ other)]) -> i32 100)
(run)
(func (read-item [i (@mut item)]) -> i32 100)
(run)
(func (read-item [i (@ item)]) -> i32 (+ (item.value i) 4))
(run)
`, [43, 43, 43, 43, 43, 44], [6003, 6003, 6006, 6006]);

  // Widening a data field moves the payload and changes the extent.
  // Removing the size would turn an existing owner into a shared loan.
  // Roll back to the wider record, including its original release size.
  check(flags, `
${header.replace('[who i32]', '[who i64]')}
(run)
${header.replace('[bytes allocation-size] ', '')}
(run)
${header}
(run)
`, [54, 54, 42], [6006], defs.replace('(visit s)',
    '(+ (visit s) (- (box.bytes s) 20))'));

  // Swapping declarations, widening bounds, changing receiver rights
  // or substituting slots must all recheck the existing construction.
  const swapped = header.replace('[get ' + slot + '] [also ' + slot + ']',
                                 '[also ' + slot + '] [get ' + slot + ']');
  check(flags, `
${make.replace('box.get read-item', 'box.also read-item')}
(run)
${header.replace('(effects read)', '(effects read write)')}
(run)
${header.replace('(@ T)', '(@mut T)')}
(run)
${swapped}
(run)
${make.replace('box.get read-item', 'box.get second')}
(run)
`, [42, 42, 42, 42, 1], [6006, 6003, 6006]);

  // A throw in a later argument would strand a receiver in transit.
  // A throw in credit would exceed the installed callback's bound.
  // Moving the ticket by adding or removing a size word must update
  // construction, field snapshots and the extent that settle releases.
  // The final edit only widens the slot bound. It invalidates a cleanup
  // through two calls even though the installed target is still safe.
  check(flags, `
(func (delta) -> i32 (throw lost))
(run)
(func (credit [t ticket] [n i32]) -> i32 (drop (unwrap ticket t)) (throw lost))
(run)
(func (settle [p (@mut task)] [n i32]) -> i32 n)
(run)
(func (delta) -> i32 3)
(run)
${sizedJob}
(run)
${job}
(run)
(func (finish! [s (@own job)]) (drop (collect s)))
(func (run) -> i32 (with-cleanup ([s (issue) finish!]) 44))
(run)
${job.replace('write release', 'write release throw')}
(run)
`, [42, 42, 42, 43, 43, 43, 44, 44], [6005, 6003, 6006, 6005], ticketed);

  // The only client when the slot changes is a structural release of
  // the parent. All offsets and Wasm types stay the same. After rollback
  // a fresh client can still borrow the original slot and free the parent.
  const edit = check(flags, `
${sizedJob}
(layout task (sub job) [x i32])
(func (read [p (@ task)] [n i32]) -> i32 (+ (task.x p) n))
(func (run) -> i32
  (let ([s (pack job (new-owned task [finish (function job.finish read)]
                                      [x 40]))]
        [n (unpack (p s) (call (job.finish p) p 2))])
    (discard (new-owned envelope [item s]))
    n))
(run)
`, [], [6005], `
${sizedJob.replace('@own S', '@ S')}
(layout envelope [item (@own job)])
(func (discard [p (@own envelope)]) (free! p))
`);
  assert.match(edit, /S6005: cannot free envelope .*job\.finish/);
}
console.log('existential slot edits, indirect effects and rollback agree');
