// node tests/existential-session.mjs after building out/repl.wasm
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Receiver and callback indices are both i32. An edit to either
// declaration can invalidate callers with identical machine types.
const slot = '(fn [env (@ T)] -> i32 (effects read))';
const header = `(layout box (exists T)
  [get ${slot}] [also ${slot}]
  [bytes allocation-size] [who allocation-source])`;
const make = `(func (make) -> (own box)
  (pack box
    (new-owned item
      [get (function box.get read-item)]
      [also (function box.also second)]
      [value 40])))`;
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

function check(flags, input, expected, errors) {
  const args = ['tools/repl.mjs', ...flags, '(checked)'];
  const r = spawnSync(process.execPath, args, {
    input: defs + input, encoding: 'utf8', timeout: 30000,
  });
  if (r.error) throw r.error;
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  const results = [...text.matchAll(/^> \(run\)\n(\d+)/gm)];
  assert.deepEqual(results.map(m => +m[1]), [42, ...expected], text);
  assert.deepEqual(text.match(/S\d{4}:/g) ?? [],
                   errors.map(n => 'S' + n + ':'), text);
}

for (const flags of [[], ['--chez']]) {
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
(func (read-item [i (mut (@ item))]) -> i32 100)
(run)
(func (read-item [i (@ item)]) -> i32 (+ (item.value i) 4))
(run)
`, [43, 43, 43, 43, 43, 44], [6003, 6003, 6006, 6006]);

  // Losing the source word moves the payload. Removing the size is
  // invalid, and rollback must retain the compact construction.
  check(flags, `
${header.replace(' [who allocation-source]', '')}
(run)
${header.replace('[bytes allocation-size] ', '')}
(run)
${header}
(run)
`, [42, 42, 42], [6006]);

  // Swapping declarations, widening bounds, changing receiver rights
  // or substituting slots must all recheck the existing construction.
  const swapped = header.replace('[get ' + slot + '] [also ' + slot + ']',
                                 '[also ' + slot + '] [get ' + slot + ']');
  check(flags, `
${make.replace('box.get read-item', 'box.also read-item')}
(run)
${header.replace('(effects read)', '(effects read write)')}
(run)
${header.replace('(@ T)', '(mut (@ T))')}
(run)
${swapped}
(run)
${make.replace('box.get read-item', 'box.get second')}
(run)
`, [42, 42, 42, 42, 1], [6006, 6003, 6006]);
}
console.log('existential slot edits, indirect effects and rollback agree');
