// node tests/composite-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const fields = '[a (@own point)] [b (@own? point)] [k i32]';
const defs = `
(layout point [x i32])
(layout other [x i32])
(layout pair ${fields})
(tag (lost))
(func (delta) -> i32 1)
(func (make) -> (@own pair)
  (let ([a (new-owned point [x 40])])
    (new-owned pair [a a] [b none] [k (delta)])))
(func (add! [p (@mut point)]) (inc! (point.x p)))
(func (run) -> i32
  (with-owned ([p (make)])
    (add! (pair.a p))
    (+ (point.x (pair.a p)) (pair.k p)
       (if-some (q (pair.b p)) (point.x q) 0))))
(run)
`;

function check(flags, input, values, errors) {
  const r = spawnSync(process.execPath,
    ['tools/repl.mjs', ...flags, '(checked)'],
    { input: defs + input, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  const results = [...text.matchAll(/^> \(run\)\n(\d+)/gm)];
  assert.deepEqual(results.map(m => +m[1]), [42, ...values], text);
  assert.deepEqual(text.match(/S\d{4}:/g) ?? [],
                   errors.map(n => 'S' + n + ':'), text);
}

for (const flags of [[], ['--chez']]) {
  // The same i32 offset can represent a different obligation.
  // A replacement cannot introduce a cycle via an earlier definition.
  // A valid reorder must update both field access and cleanup code.
  check(flags, `
(layout point [x (@own? pair)])
(run)
(layout pair ${fields.replace('@own point', '@own other')})
(run)
(layout pair ${fields.replace('@own? point', '@own point')})
(run)
(layout pair ${fields.replace('@own point', '@own? point')})
(run)
(layout pair [k i32] [b (@own? point)] [a (@own point)])
(run)
(func (delta) -> i32 2)
(run)
`, [42, 42, 42, 42, 42, 43], [6005, 6005, 6005, 6005]);

  // Changing a later initializer to throw would strand a moved child.
  // A new helper must not steal a loan by changing only its permissions.
  check(flags, `
(func (delta) -> i32 (throw lost))
(run)
(func (add! [p (@own point)]) (free! p))
(run)
(func (add! [p (@mut point)]) (inc! (point.x p) 3))
(run)
`, [42, 42, 44], [6005, 6005]);

  // Replacing a child type at the same byte offset crosses the threshold
  // for sharing a release routine, while its parent stays shared. Releasing
  // many times makes even one missed small child exhaust the heap.
  const box = '(layout box [inside (@own point)] [tail (@own point)])';
  const leaf = '(new-owned point [x 1])';
  const make = `(func (make-box) -> (@own box)
    (let ([a ${leaf}] [b (new-owned point [x 10])])
      (new-owned box [inside a] [tail b])))`;
  const parent = '(layout parent [label (@own point)] [part (@own box)])';
  // Drop and recreate an unused layout. Once a caller depends on it,
  // replacing it with a function must roll back the generated helper too.
  // Repeating its declaration must retain that helper for the next edit.
  check(flags, `
${box}
${make}
${parent}
(func (parent) -> i32 3)
${parent}
${parent}
(func (cleanup! [v (@own parent)]) (free! v))
(func (one) -> i32
  (let ([a (make-box)] [b ${leaf}])
    (with-cleanup ([v (new-owned parent [label b] [part a]) cleanup!])
      (point.x (box.tail (parent.part v))))))
(func (run) -> i32
  (let ([i 0] [result 0])
    (while (< i 12000) (set! result (one)) (inc! i))
    result))
(run)
(begin
  ${box.replace('inside (@own point)', 'inside (@own pair)')}
  ${make.replace(leaf, '(make)').replace('[x 10]', '[x 20]')})
(run)
${box}
(run)
(layout box [tail (@own point)] [inside (@own pair)])
(run)
(begin ${box} ${make})
(run)
(func (parent) -> i32 3)
(run)
`, [10, 20, 20, 20, 10, 10], [6005, 4000]);
}
console.log('owned field edits, changed effects and rollback agree');
