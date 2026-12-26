// node tests/sealed.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, assemble, bodies, build, cleanup, instantiate,
} from './checked-build.mjs';

const layouts = `(layout expr [kind i32])
(layout number (sub expr) [value i32])
(layout argument (sub expr) [index i32])
`;
const seal =
  '(sum-layout (expr e) (sealed expr.kind) [1 number] [2 argument])\n';
const family = layouts + seal;
const rows = `(data literals number (row [value 42]) (row [value 56]))
(data indices argument (row [index 7]))
`;
const arms = `[(n number) (number.value n)]
    [(a argument) (+ 100 (argument.index a))]`;
const read = `(func (read [e (@ expr)]) -> i32
  (case-is e
    ${arms}))
`;
const run = `(func (run [n i32]) -> i32
  (if n (read literals) (read indices)))
(expose "run" run)`;

function parity() {
  const schwa = build(family + rows + read + run);
  const wat = assemble('sealed');
  const expected = bodies(wat);
  assert.equal(expected[0].length, 28);
  // One load and one comparison select the arm. No extra local,
  // validity check, hidden data, helper call or runtime initializer.
  assert.deepEqual(bodies(schwa), expected);
  for (const bytes of [wat, schwa]) {
    const e = instantiate(bytes);
    const data = new Int32Array(e.memory.buffer, 16, 6);
    assert.deepEqual([...data], [1, 42, 1, 56, 2, 7]);
    assert.equal(e.run(1), 42);
    assert.equal(e.run(0), 107);
  }

  // An ordinary computed discriminator may still group tags.
  const raw = layouts + seal.replace('(sealed expr.kind)', '(expr.kind e)')
                            .replace('[1 number]', '[(1 3) number]');
  const e = instantiate(build(raw + `(data literals number
  (row [kind 3] [value 42]))
(data indices argument (row [kind 2] [index 7]))
` + read + run, undefined, ''));
  assert.equal(e.run(1), 42);
  assert.equal(e.run(0), 107);
  console.log('sealed dispatch matches 28-byte WAT and both arm results');
}

function fields() {
  for (const [type, a, b] of [
    ['u8', 255, 0], ['i8', -128, 127], ['u16', 65535, 0],
    ['i16', -32768, 32767], ['i32', '#xffffffff', 0],
  ]) {
    const input = layouts.replace('[kind i32]', `[line i32] [kind ${type}]`)
      + seal.replace('[1 ', `[${a} `).replace('[2 ', `[${b} `)
      + `(data literals number (row [value 42] [line 10]))
(data indices argument (row [line 11] [index 7]))
(func (line [e (@ expr)]) -> i32 (expr.line e))
(func (lines) -> i32 (+ (line literals) (line indices)))
(expose "lines" lines)
` + read + run;
    const e = instantiate(build(input));
    assert.equal(e.lines(), 21);
    assert.equal(e.run(1), 42);
    assert.equal(e.run(0), 107);
  }

  // The inner tag follows its row, even with a nonzero starting offset.
  const nested = instantiate(build(family + `
(layout box [id i32] [child number] [other argument])
(data boxes box (row [other (row [index 10])] [id 99]
                     [child (row [value 42])]))
(func (id) -> i32 (box.id boxes))
(expose "id" id)`));
  assert.equal(nested.id(), 99);
  assert.deepEqual([...new Int32Array(nested.memory.buffer, 16, 5)],
                   [99, 1, 42, 2, 10]);
  console.log('narrow and nested tags, inherited prefix and zero tag agree');
}

function optional() {
  // Subtracting one from the smallest tag wraps onto the other tag.
  // A missing value must reach else without reading address zero.
  const limits = family.replace('[1 ', '[-2147483648 ')
                       .replace('[2 ', '[2147483647 ');
  const e = instantiate(build(limits + rows + read + `
(func (maybe [e (@? expr)]) -> i32
  (case-is e ${arms} [else -1]))
(func (absent) -> i32 (maybe none))
(func (one [n i32]) -> i32
  (if n (maybe literals) (maybe indices)))
(func (choose [n i32]) -> (@ expr) (if n literals indices))
(func (test [n i32]) -> i32
  (let ([x (choose n)]) (+ (read x) (is? number x))))
(expose "absent" absent)
(expose "one" one)
(expose "test" test)`));
  assert.equal(e.absent(), -1);
  assert.equal(e.one(1), 42);
  assert.equal(e.one(0), 107);
  assert.equal(e.test(1), 43);
  assert.equal(e.test(0), 107);
  console.log('nullable dispatch distinguishes none at both i32 extremes');
}

function snapshots() {
  const e = instantiate(build(family + rows + read + `
(func (saved [x (@ expr)]) -> i32
  (case-is x
    [(n number) (set! x indices) (+ (read x) (number.value n))]
    [(a argument) (set! x literals) (+ (read x) (argument.index a))]))
(func (main [n i32]) -> i32
  (let ([x (@ expr) (if n literals indices)])
    (saved x)))
(expose "main" main)`));
  assert.equal(e.main(1), 149);
  assert.equal(e.main(0), 49);

  // One exhaustive arm has no reason to read the tag. Keep effects
  // of the scrutinee, even if the arm ignores its binding.
  const single = build(`(layout base [tag i32])
(layout leaf (sub base) [x i32])
(sum-layout (base b) (sealed base.tag) [9 leaf])
(data l leaf (row [x 23]))
(func (get [e (@ base)]) -> i32 (case-is e [(n leaf) (leaf.x n)]))
(func (test [n i32]) -> i32
  (let ([x (@ base) l])
    (case-is (begin (if n (then (unreachable))) x)
      [(_ leaf) (get x)])))
(expose "test" test)`);
  const one = instantiate(single);
  assert.equal(one.test(0), 23);
  assert.throws(() => one.test(1), WebAssembly.RuntimeError);
  // No locals, local.get 0, i32.load align=4 offset=4, end.
  assert.deepEqual([...bodies(single)[0]], [0, 32, 0, 40, 2, 4, 11]);
  console.log('snapshot writes and single-arm dispatch agree');
}

function decode() {
  // This wire format admits exactly two valid tag/payload pairs. Intern
  // a validated pair in a constructed private row. Never reinterpret the
  // input buffer as a sealed value, even for the duration of one call.
  const e = instantiate(build('(buffer words i32 2)\n' + family + rows +
    read + `(func (intern [tag i32] [payload i32]) -> (@? expr)
  (if (= tag 1)
    (then (if (= payload 42) literals none))
    (else (if (= tag 2) (if (= payload 7) indices none) none))))
(func (decode [n i32]) -> i32
  (if (>u n 2) (then (return -1)))
  (let ([xs (slice-prefix words n)])
    (if-some (tag (slice-at? xs 0))
      (then
        (if-some (payload (slice-at? xs 1))
          (then (if-some (e (intern (^ tag) (^ payload))) (read e) -1))
          (else -1)))
      (else -1))))
(expose "decode" decode)`));
  const input = new Int32Array(e.memory.buffer, 16, 2);
  for (const tag of [-1, 0, 1, 2, 3, 256]) {
    for (const payload of [-1, 0, 7, 16, 42, 56]) {
      input.set([tag, payload]);
      const expected = tag === 1 && payload === 42 ? 42
                     : tag === 2 && payload === 7 ? 107 : -1;
      assert.equal(e.decode(2), expected);
      for (const n of [-1, 0, 1, 3]) assert.equal(e.decode(n), -1);
    }
  }
  console.log('unknown, malformed and truncated inputs follow the error path');
}

function diagnostics() {
  let count = 0;
  function reject(source, why, mode) {
    build(source + '\n(func (main) -> i32 0)\n(expose "main" main)', why, mode);
    count++;
  }

  // One direct child, one literal tag, one real inherited field.
  for (const bad of ['number.kind', 'argument.index', 'expr.unknown',
                     '(expr.kind e)', 'expr.kind e']) {
    reject(layouts + seal.replace('expr.kind', bad), /S5003/);
  }
  for (const [t, value] of [
    ['u8', -1], ['u8', 256], ['i8', -129], ['i8', 128],
    ['u16', 65536], ['i16', -32769], ['i32', '4294967296'],
    ['i32', '(+ 1 2)'], ['i32', '(1 3)'], ['f32', 1],
    ['i64', 1], ['i32 2', 1], ['(@? i32)', 1],
  ]) {
    reject(layouts.replace('i32', t) + seal.replace('[1 ', `[${value} `),
           /S5003/);
  }
  reject(family.replace('[1 ', '[2 '), /number 2 is of two kinds/);
  reject(family.replace('[1 ', '[-1 ').replace('[2 ', '[#xffffffff '),
         /of two kinds/);
  reject(family.replace('2 argument', '2 number'), /number is there twice/);
  reject(family.replace(' [2 argument]', ''), /none of the kinds/);
  reject(family.replace('argument (sub expr)', 'argument'), /S5003/);
  reject('(layout base [x i32])\n' +
         family.replace('expr [kind', 'expr (sub base) [kind'), /S5003/);
  reject(family + '(layout third (sub expr))', /sum-layout|S5003/);
  reject(family + '(layout child (sub number))', /S5003/);
  reject(family, /S5003/, '');
  reject(family.replace('(sealed expr.kind)', '(expr.kind e)'), /S4000/);

  for (const early of [
    '(layout child (sub number))', '(layout box [v number])',
    '(layout box [v number 2])', '(const leak (offset-of number.kind))',
    '(buffer before expr 1)', '(buffer before number 1)',
    '(data before expr (row [kind 1]))',
    '(data before number (row [kind 2] [value 10]))',
  ]) reject(layouts + early + '\n' + seal, /S5003/);

  for (const bad of [
    '(data x expr (row))', '(data x expr (row [kind 1]))',
    '(data x number (row [kind 1] [value 42]))',
    '(data x argument (row [kind 1] [index 0]))',
    '(layout box [e expr]) (data x box (row [e (row [kind 2])]))',
  ]) reject(family + bad, /S5001/);
  for (const bad of [
    '(buffer b expr 1)', '(buffer b number 1)',
    '(layout box [es argument 2]) (buffer b box 1)',
  ]) reject(family + bad, /S5002/);

  const ready = family + rows + read;
  function badRead(code, why = /S4000/) {
    reject(ready + `(macro (poke p) (set! (number.kind p) 2))
(func (attempt [e (@ expr)]) -> i32 ${code})`, why);
  }
  for (const op of [
    '(expr.kind e)', '(number.kind literals)',
    '(offset-of expr.kind)', '(offset-of number.kind)',
  ]) badRead(op, /S5003/);
  for (const op of [
    '(set! (expr.kind e) 2) 0', '(set! (number.kind literals) 2) 0',
    '(set! (number.value literals) 3) 0',
    '(drop (place-of (expr.kind e))) 0',
    '(drop (place-of (number.kind literals))) 0',
    '(memory.copy 16 32 4) 0', '(memory.fill 16 0 4) 0',
    '(i32.store 16 2) 0', '(if 0 (then (poke literals))) 0',
    '(case-is e [(n number) (poke n) 0] [else 1])',
    '(case-is e [(n number) 0] [else (i32.store 16 2) 1])',
    '(case-is e [(n number) (i32.load 16)] [else 0])',
    '(read ((@ expr) 16))', '(number.value (sure-is number e))',
    '(let ([x (@ expr) 16]) (read x))',
    '(read (+ e 1))', '(read (+ literals 1))',
    '(i32 e)', '(i32 literals)', '(read (+ 1 literals))',
    '(inc! e) (read e)', '(let ([n literals]) (dec! n) (read n))',
    '(case-is e [(n number) (set! n literals) 2] [else 3])',
  ]) badRead(op, /S4000|S5003|there is no next|place|read-only/);
  badRead('(case-is e [(n number) 1])', /no clause for argument/);
  badRead('(case-is e [(n number) 1] [(m number) 2])', /number is there twice/);
  reject(ready + `(func (f [e (@? expr)]) -> i32 (case-is e ${arms}))`,
         /may be none/);

  // Re-emitting a soft keyword must not invoke a new macro unchecked.
  for (const [word, match] of [
    ['case-is', '(case-is e [(n number) 2] [else 3])'],
    ['is?', '(is? number e)'],
    ['if-some', '(if-some (v e) 1 0)'],
  ]) {
    reject(family + rows + `(macro (${word} xs ...) (i32.load 16))
(func (attempt [e (@? expr)]) -> i32 ${match})`, /S4000/);
  }
  // Even a valid private function cannot become a host address channel.
  for (const f of ['(f [e (@ expr)]) -> i32 (read e)',
                   '(f) -> (@ expr) literals', '(f) -> (@? expr) none']) {
    reject(ready + `(func ${f})\n(expose "f" f)`, /S4000/);
  }
  reject(ready + '(func (f [p (@ (@ expr))]) -> i32 0)', /S4000/);
  console.log(count, 'invalid sealed declarations, accesses and uses refused');
}

try {
  assert.ok(!args.includes('--positive') || !args.includes('--diagnostics'));
  if (!args.includes('--diagnostics')) {
    parity();
    fields();
    optional();
    snapshots();
    decode();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
