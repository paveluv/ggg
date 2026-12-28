// node tests/jobs.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, bodies, build, cleanup, compile, instantiate, releaseReference,
} from './checked-build.mjs';

function example() {
  const wat = releaseReference('jobs', 16);
  const bytes = compile('examples/jobs.schwa');
  assert.equal(wat.length, 685);
  assert.deepEqual(bytes, wat);
  const e = instantiate(bytes);
  const heap = new DataView(e.memory.buffer);
  let receipt = 0;
  for (let i = 0; i < 12000; ++i) {
    const id = Math.imul(i, 0x9e3779b9);
    for (const count of [0, -i - 1]) {
      if (count) e.complete(id, count);
      else e.cancel(id);
      receipt = (Math.imul(receipt, 31) + id + count) | 0;
      assert.equal(e.report(), receipt);
      assert.equal(heap.getInt32(36, true), 48);
      assert.equal(heap.getInt32(48, true), 65536);
      assert.equal(heap.getInt32(52, true), 0);
    }
  }
  console.log('jobs match complete WAT,', bytes.length, 'bytes, dispatcher',
              bodies(bytes)[6].length);
}

const prefix = `(layout action (exists T)
  [get (fn [p (@ T)] -> i32 (effects read))]
  [inc (fn [p (@mut T)] -> i32 (effects read write))]
  [run (fn [x i32] [p (@own T)] -> i32 (effects read write release))]
  [stop (fn [p (@own T)] [x i32] -> i32 (effects read write release))])`;
const impl = `
(macro (pass v) v)
(handle ticket i32 (linear))
(layout item (sub action) [token ticket] [count i32])
(func (read [p (@ item)]) -> i32 (item.count p))
(func (bump [p (@mut item)]) -> i32 (inc! (item.count p)) (item.count p))
(func (perform [x i32] [p (@own item)]) -> i32
  (split-owned (m p) ([token t] [count n])
    (free! m)
    (+ x n (unwrap ticket t))))
(func (abort [p (@own item)] [x i32]) -> i32 (perform x p))
(func (issue [id i32]) -> (@own action)
  (let ([t (wrap ticket id)])
    (pack action
      (new-owned item [get (function action.get read)]
                      [inc (function action.inc bump)]
                      [run (function action.run perform)]
                      [stop (function action.stop abort)]
                      [token t] [count 5]))))
(func (finish! [a (@own action)])
  (unpack-owned (p a) (drop (call (action.stop p) p 0))))
`;
const program = prefix + impl;

function paths() {
  const run = `
(func (run [id i32] [stop i32]) -> i32
  (let ([a (issue id)]
        [n (unpack (p a) (call (action.get p) (pass p)))])
    (unpack-owned (p a)
      (let ([go (action.run p)] [other (action.stop p)])
        (if stop (return (call other (pass p) n))
            (call go (call (action.inc p) p) p))))))
(expose "run" run)`;
  const tagged = impl.replace('[count 5]', '[count 5] [src 1]');
  for (const [fields, body] of [
    ['', impl], ['[bytes allocation-size]', impl],
    ['[src i32]', tagged], ['[bytes allocation-size] [src i32]', tagged],
  ]) {
    const layout = prefix.slice(0, -1) + fields + ')';
    const e = instantiate(build(layout + body + run));
    for (let i = 0; i < 12000; i++)
      assert.equal(e.run(i, i % 2), i + (i % 2 ? 10 : 12));
  }

  // Saving the slot index leaves no extra loan after the move. The
  // upper bound permits a host call after the target settles its ticket.
  const wide = program.replace('read write release', 'read write release host');
  const saved = instantiate(build(wide + `
(func (use [a (@own action)]) -> i32
  (unpack-owned (p a) (let ([f (action.run p)]) (call f 2 p))))
(func (run) -> i32 (use (issue 35)))
(expose "run" run)`));
  assert.equal(saved.run(), 42);

  // A second layer owns a package. A concrete tail can itself own
  // a child. Neither the child nor its ticket appears in the prefix.
  const e = instantiate(build(`
(layout work (exists W)
  [finish (fn [p (@own W)] (effects read write release))])
` + program + `
(layout wrapped (sub work) [child (@own action)])
(layout envelope [inside (@own work)])
(func (close [w (@own wrapped)])
  (split-owned (m w) ([child a]) (free! m) (finish! a)))
(func (drain [q (@own envelope)])
  (split-owned (m q) ([inside w])
    (free! m)
    (unpack-owned (p w) (call (work.finish p) p))))
(tag (lost))
(func (run [k i32]) -> i32
  (try
    (let ([a (issue k)]
          [w (pack work (new-owned wrapped
                         [finish (function work.finish close)] [child a]))])
      (with-cleanup ([q (new-owned envelope [inside w]) drain])
        (when (= k 1) (return 1))
        (when (= k 2) (throw lost))
        0))
    (catch (lost) 2)))
(expose "run" run)`));
  for (let i = 0; i < 12000; i++) assert.equal(e.run(i % 3), i % 3);
  console.log('borrow, move, saved slots and nested cleanup agree');
}

function diagnostics() {
  const entry = '(func (entry) -> i32 42) (expose "entry" entry)';
  let refused = 0;
  function reject(code, why = /S6006/) {
    build(code + '\n' + entry, why);
    refused++;
  }
  for (const params of [
    '[p (@own T)] [q (@own T)]', '[p (@own T)] [q (@ T)]',
    '[q (@mut T)] [p (@own T)]', '[p (@own X)]', '[p (@own? T)]',
  ]) reject(prefix.replace('[p (@own T)]', params));
  reject('(layout point [x i32])' +
         prefix.replace('(exists T)', '(exists T) [child (@own point)]'));
  reject(program.replace('action.run perform', 'action.run wrong') +
         '(func (wrong [x i32] [p (@mut item)]) -> i32 x)');
  reject(program.replace('action.run perform', 'action.run abort'));
  reject(program.replace('read write release', 'read write'), /S6003/);
  reject(program + '(layout parent [x (@own? action)])', /S6005/);
  reject(program + `
(func (bad [p (@own item)])
  (split-owned (m p) ([token t] [stop op])
    (free! m) (drop (unwrap ticket t))))`);
  const bad = body => program + `
(func (bad [a (@own action)]) -> i32 ${body})`;
  const open = body => bad(`(unpack-owned (p a) ${body})`);
  const call = '(call (action.stop p) p 0)';
  for (const body of [
    '(free! a) 0', '(with-owned ([b a]) 0)',
    '(with-cleanup ([b a finish!]) (unpack-owned (p b) ' + call + '))',
    '(unpack (q a) (unpack-owned (p a) ' + call + '))',
    '(unpack (p a) ' + call + ')',
  ]) reject(bad(body), /S6005/);
  for (const body of [
    '0', '(return 0)', '(call (action.get p) p)',
    '(if 1 ' + call + ' 0)', '(finish! a) 0',
    '(let ([f (action.stop p)]) (drop (call f p 1)) (call f p 2))',
    '(drop ' + call + ') (call (action.get p) p)',
    '(call (action.stop p) p (call (action.get p) p))',
    '(call (action.stop p) p (return 0))',
    '(while 0 (drop ' + call + ')) 0',
  ]) reject(open(body), /S6005/);
  for (const body of [
    '(free! p) 0', '(finish! p) 0', 'p', '(action.stop p)',
    '(let ([q p]) (call (action.stop q) q 0))',
    '(split-owned (m p) () (free! m)) 0',
    '(let ([f (action.stop p)] [b (issue 5)])' +
      ' (unpack-owned (p b) (call f (pass p) 0)))',
    '(let ([b (issue 5)]) (unpack-owned (q b) (call (action.stop p) q 0)))',
  ]) reject(open(body));
  reject(open('(no-checks ' + call + ')'), /S4002/);
  reject(program + `
(func (bad [a (@own action)]) (effects write release)
  (unpack-owned (p a) (drop ${call})))`, /S6003/);
  reject(program + `
(tag (fail))
(func (later) -> i32 (throw fail))
(func (bad [a (@own action)]) -> i32
  (unpack-owned (p a) (call (action.stop p) p (later))))`, /S6005/);
  console.log(refused, 'invalid consuming slots and openings refused');
}

try {
  if (!args.includes('--diagnostics')) {
    example();
    paths();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
