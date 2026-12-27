// node tests/composite-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const fields = '[a (own point)] [b (own? point)] [k i32]';
const defs = `
(layout point [x i32])
(layout other [x i32])
(layout pair ${fields})
(tag (lost))
(func (delta) -> i32 1)
(func (make) -> (own pair)
  (let ([a (new-owned point [x 40])])
    (new-owned pair [a a] [b none] [k (delta)])))
(func (add! [p (mut (@ point))]) (inc! (point.x p)))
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
(layout point [x (own? pair)])
(run)
(layout pair ${fields.replace('own point', 'own other')})
(run)
(layout pair ${fields.replace('own? point', 'own point')})
(run)
(layout pair ${fields.replace('own point', 'own? point')})
(run)
(layout pair [k i32] [b (own? point)] [a (own point)])
(run)
(func (delta) -> i32 2)
(run)
`, [42, 42, 42, 42, 42, 43], [6005, 6005, 6005, 6005]);

  // Changing a later initializer to throw would strand a moved child.
  // A new helper must not steal a loan by changing only its permissions.
  check(flags, `
(func (delta) -> i32 (throw lost))
(run)
(func (add! [p (own point)]) (free! p))
(run)
(func (add! [p (mut (@ point))]) (inc! (point.x p) 3))
(run)
`, [42, 42, 44], [6005, 6005]);
}
console.log('owned field edits, changed effects and rollback agree');
