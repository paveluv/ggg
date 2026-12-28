// node tests/borrowed-predicate.mjs [compiler.wasm]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  args, assemble, bodies, build, cleanup, compile, dir, instantiate,
} from './checked-build.mjs';

function examples() {
  const fixed = compile('examples/static-predicate.schwa');
  const dynamic = compile('examples/borrowed-predicate.schwa');
  const target = assemble('borrowed-predicate');
  assert.deepEqual(fixed, assemble('static-predicate'));
  assert.equal(fixed.length, 96);
  assert.equal(target.length, 282);
  assert.deepEqual(bodies(target).map(b => b.length), [40, 10, 10, 44, 41]);

  // Keep the frozen reference intact. Check the entire executable and
  // account for the exact remaining difference in the custom name section.
  function names(reserve) {
    const fields = [reserve, 'above', 'below', 'walk', 'run'];
    const bytes = fields.flatMap((s, i) => [i, s.length, ...Buffer.from(s)]);
    const ids = [fields.length, ...bytes];
    return Buffer.from([0, 7 + ids.length, 4, ...Buffer.from('name'),
                        1, ids.length, ...ids]);
  }
  const end = 238;
  assert.deepEqual(dynamic.subarray(0, end), target.subarray(0, end));
  assert.deepEqual(target.subarray(end), names('reserve'));
  if (!dynamic.equals(target))
    assert.deepEqual(dynamic.subarray(end), names('region-object'));

  const direct = instantiate(fixed), walker = instantiate(dynamic);
  const words = new Int32Array(walker.memory.buffer);
  // More calls than the frame has slots. Check both stores, an empty
  // walk, signed extremes and reuse without touching a third word.
  words[6] = 1234;
  for (let i = 0; i < 12000; i++) {
    const flag = [0, -1, 7][i % 3], n = i % 97;
    const limit = [i % 101, n, -1, -2147483648, 2147483647][i % 5];
    const above = Math.min(n, Math.max(0, n - limit - 1));
    const below = Math.min(n, Math.max(0, limit));
    assert.equal(direct.run(limit, n), above);
    assert.equal(walker.run(flag, limit, n), flag ? above : below);
    assert.equal(words[4], flag ? 1 : 2);
    assert.equal(words[5], limit);
    assert.equal(words[6], 1234);
  }
  console.log('direct 96 bytes, dynamic 238 core bytes,',
              dynamic.length - target.length, 'extra bytes in helper name');
}

const header = `(layout reader (exists T)
  [get (fn [p (@ T)] -> i32 (effects read))])`;
const cell = `(layout cell (sub reader) [x i32])
(layout pair (sub reader) [x i32] [y i32])
(func (first [p (@ cell)]) -> i32 (cell.x p))
(func (second [p (@ cell)]) -> i32 (+ (cell.x p) 1))
(func (sum [p (@ pair)]) -> i32 (+ (pair.x p) (pair.y p)))
(func (read [p (@ reader)]) -> i32 (effects read)
  (unpack (q p) (call (reader.get q) q)))`;
const defs = header + '\n' + cell;
const get = '(function reader.get first)';
const make = `(new r cell [get ${get}] [x 7])`;
const fields = `[get (function reader.get sum)] [x 10] [y 20]`;
const entry = body => `(func (run [n i32]) -> i32
  (with-frame (r) ${body}))
(expose "run" run)`;

function paths() {
  const e = instantiate(build(defs + `
(func (forward [c (@ cell)]) -> i32
  (let ([a (pack reader c)] [c 0] [b a])
    (+ (read a) (unpack (q b) (call (reader.get q) q)))))
(func (combine [a (@ reader)] [b (@ reader)]) -> i32
  (+ (read a) (read b)))
` + entry(`
  (let ([i 0]
        [c (new r cell
             [get (select ${get} (function reader.get second)
                          (begin (inc! i) n))]
             [x (begin (inc! i) i)])]
        [a (pack reader c)] [b (pack reader (new r pair ${fields}))])
    (+ (* 1000 i) (* 100 (first c)) (forward c)
       (combine a b) (read (pack reader c))))`)));
  for (let i = 0; i < 12000; i++)
    assert.equal(e.run(i & 1), 2230 + 4 * (i & 1 ? 2 : 3));

  // Only the defining library sees the opening. An importing function
  // may lend the same opaque argument onward but cannot start owning it.
  const name = `(${dir.replace('/', ' ')} readers)`;
  const use = `(checked) (import ${name})`;
  writeFileSync(dir + '/readers.schwa', `(library ${name} (checked)
  (export reader read))
${defs}`);
  const stub = '(func (run) -> i32 1) (expose "run" run)';
  build(stub + '(func (proxy [p (@ reader)]) -> i32 (read p))', null, use);
  if (args.includes('--positive')) return;
  for (const body of [
    '(func (own [p (@own reader)]) (free! p))',
    '(func (change [p (@mut reader)]) -> i32 (read p))',
    '(layout hidden [p (@own? reader)])',
    '(func (open [p (@ reader)]) (unpack (q p) (nop)))',
  ]) build(stub + body, /S6006/, use);
  console.log('shared loans, two concrete sizes and 4 rejected import uses');
}

function diagnostics() {
  let refused = 0;
  function reject(code, error = /S6006/) {
    build(code + '(func (anchor) -> i32 1) (expose "anchor" anchor)', error);
    refused++;
  }
  const packed = `(pack reader ${make})`;
  const scoped = body => defs + entry(`(let ([a ${packed}]) ${body})`);
  for (const t of ['reader', 'cell']) {
    for (const f of [
      `(func (bad [p (@own ${t})]) (free! p))`,
      `(func (bad [p (@mut ${t})]) (nop))`,
      `(layout hidden [p (@own? ${t})])`,
      `(layout hidden [p (@ ${t})])`,
      `(buffer raw ${t} 2)`,
    ]) reject(defs + f);
  }
  reject(defs + '(func (recover [p (@ reader)]) -> (@own reader) p)');
  reject(defs + '(func (destroy [p (@ reader)]) (free! p))', /S6005/);
  reject(header.replace('@ T', '@mut T'));
  reject('(layout item [n i32])' +
         header.slice(0, -1) + ' [item (@own item)])');
  reject(defs + '(handle t i32 (linear)) (layout bad (sub reader) [v t])');
  reject(defs + entry('(let ([a (new r reader)]) (read a))'));
  reject(defs + entry(`(free! (new-owned cell [get ${get}] [x n])) n`));
  reject(defs + entry(`(let ([p ${make}]) (cell.get p))`));
  reject(defs + entry(`(read ${make})`), /S6005/);
  reject(defs + entry(packed), /S6002/);
  reject(defs + '(func (leak [c (@ cell)]) -> i32 (pack reader c))',
         /S6002/);
  for (const x of ['(return a)', '(i32 a)', '(let ([b a]) b)', '(free! a) n'])
    reject(scoped(x), /S6002/);
  reject(scoped('(with-owned ([b a]) n)'), /S6005/);
  for (const x of [
    '(unpack-owned (p a) n)', '(reader.get a)', '(pack reader a)',
    '(unpack (p a) (free! p) n)', '(unpack (p a) (return p))',
    '(unpack (p a) (return (reader.get p)))',
    '(unpack (p a) (let ([f (reader.get p)]) f))',
    '(unpack (p a) (unpack (q a) (call (reader.get p) q)))',
  ]) reject(scoped(x));

  // Even a statically unselected target must have the right witness,
  // nominal slot and effect bound.
  for (const bad of ['0', '(function reader.get sum)',
                     '(function cell.get first)']) {
    for (const pair of [`${get} ${bad} 1`, `${bad} ${get} 0`])
      reject(scoped('(read a)').replace(get, `(select ${pair})`));
  }
  reject('(tag (lost))' + scoped('(read a)')
    .replace('(+ (cell.x p) 1)', '(throw lost)')
    .replace(get, `(select ${get} (function reader.get second) 1)`),
    /S6003/);
  console.log(refused, 'invalid loans, openings and slot assignments refused');
}

try {
  if (!args.includes('--diagnostics')) { examples(); paths(); }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
