// node tests/effects.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { args, assemble, build, cleanup, instantiate }
  from './checked-build.mjs';

const audio = '(checked) (profile render audio)';
const expose = '\n(expose "render" render)';
const entry = expr => `(func (render) -> i32 ${expr})${expose}`;
const lost = '(tag (lost))\n';
const boom = '(func (boom) -> i32 (throw lost))\n';
const vector = '(mut (vec i32))';

function costs() {
  // The same interval and scalar ABI as tests/reference-loans.wat.
  const annotated = `(buffer words i32 8)
(func (total [xs (slice i32)]) -> i32 (effects read)
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
(func (run [start i32] [n i32]) -> i32 (effects read)
  (total (slice-sub words start n)))
(expose "run" run)`;
  const profiled = build(annotated, undefined, '(checked) (profile run audio)');
  const plain = build(annotated.replaceAll(' (effects read)', ''));
  assert.deepEqual(profiled, plain);
  assert.deepEqual(profiled, assemble('loans'));
  const e = instantiate(profiled);
  new Int32Array(e.memory.buffer, 16, 8).set([8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(e.run(2, 4), 46);
  assert.equal(e.run(8, 0), 0);
  assert.throws(() => e.run(8, 1), /unreachable/);
  console.log('audio profile and declared effects match WAT,',
              plain.length, 'bytes');
}

function profiles() {
  // Recursion, safe callbacks and a hook all stay inside the bound.
  const e = instantiate(build(`
(signature (adjust [n i32]) -> i32 (effects))
(func (inc [n i32]) -> i32 (effects) (+ n 1))
(hook (tone [n i32]) -> i32 (effects))
(impl (tone [n i32]) -> i32 (adjust (function adjust inc) n))
(func (left [n i32]) -> i32
  (if (= n 0) (tone n) (+ 1 (right (- n 1)))))
(func (right [n i32]) -> i32 (return_call left n))
(func (render [n i32]) -> i32 (left n))
(expose "render" render)`, undefined, audio));
  assert.equal(e.render(0), 1);
  assert.equal(e.render(101), 102);

  // A reviewed host import is callable outside the restricted entry.
  // Verify the exact host ABI with an independent implementation.
  const host = `(host-func (clock [n i32]) -> i32 (effects host wait)
  "env" "clock")
(func (read-clock [n i32]) -> i32 (effects host wait) (clock n))
(expose "read" read-clock)
`;
  const bytes = build(host + entry('17'), undefined, audio);
  const m = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(m),
                   [{ module: 'env', name: 'clock', kind: 'function' }]);
  let calls = 0;
  const fn = new WebAssembly.Instance(m, {
    env: { clock: n => ++calls + n },
  }).exports;
  assert.equal(fn.render(), 17);
  assert.equal(calls, 0);
  assert.equal(fn.read(41), 42);
  assert.equal(calls, 1);
  console.log('recursive audio path and reviewed host ABI agree');
}

function disjoint() {
  const globals = `(buffer words i32 2)
(buffer other i32 1)
(signature (pure [x i32]) -> i32 (effects))
(func (inc [x i32]) -> i32 (+ x 1))
(func (peek) -> i32 (^ (slice-at words 0)))
(func (side) -> i32 (^ (slice-at other 0)))
(func (relay) -> i32 (side))
(func (via [xs (mut (slice i32))]) (set! (^ (slice-at xs 1)) (relay)))
(func (run) -> i32
  (via words)
  (let ([xs (mut (slice i32)) words])
    (set! (^ (slice-at xs 0)) (pure (function pure inc) (relay))))
  (let ([xs words]) (+ (peek) (^ (slice-at xs 1)))))
(expose "run" run)`;
  const e = instantiate(build(globals));
  // Each buffer starts on a 16-byte boundary.
  const data = new Int32Array(e.memory.buffer, 16, 5);
  data[4] = 20;
  assert.equal(e.run(), 41);
  assert.deepEqual([...data], [21, 20, 0, 0, 20]);

  // The callee can grow only its second argument. The relay reverses
  // them. Interchanging the owner in its declared bound must fail.
  const v = instantiate(build(owners + entry(`
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v] [other (vec-of r i32)]
          [dummy (vec-of r i32)])
      (vec-append-one! a 37)
      (with-view (xs v)
        (let ([p (slice-at xs 0)])
          (relay other dummy)
          (+ (^ p) (vec-pop! other))))))`)));
  for (let i = 0; i < 100; i++) assert.equal(v.render(), 101);
  console.log('global loans, callback and substituted vector owners agree');
}

const owners = `
(func (grow [dummy ${vector}] [v ${vector}])
  (effects alloc frame read write (resize v))
  (let ([i 0] [alias v])
    (while (<u i 65) (vec-append-one! alias i) (inc! i))))
(func (relay [x ${vector}] [y ${vector}])
  (effects alloc frame read write (resize x))
  (grow y x))
`;

function diagnostics() {
  let refused = 0;
  function reject(defs, why, mode = '(checked)') {
    build(defs, why, mode);
    refused++;
  }
  // Missing and malformed bounds fail even on unused declarations.
  for (const decl of ['(signature (op) -> i32)', '(hook (op) -> i32 5)',
                      '(host-func (op) -> i32 "env" "op")']) {
    reject(decl + entry('0'), /S6003: missing effects for op/);
  }
  for (const decl of [
    '(host-func (op) (effects read) "env" "op")',
    '(signature (op) (effects mystery))',
    '(signature (op) (effects wait wait))',
    '(func (op) (effects) (effects write) (nop))',
    '(func (op) (effects (resize v)) (nop))',
    '(func (op [v i32]) (effects (resize v)) (nop))',
  ]) reject(decl + entry('0'), /S6003: invalid effects for op/);
  for (const p of ['(profile render)', '(profile render video)',
                   '(profile 1 audio)', '(profile render audio render)']) {
    reject(entry('0'), /S6003/, '(checked) ' + p);
  }
  reject(entry('0'), /S6003: unknown profile entry missing/,
         '(checked) (profile missing audio)');

  // A predecessor must survive a cycle, a tail call and macro expansion.
  const cycle = lost + `
(macro (fail-now) (throw lost))
(func (a [n i32]) -> i32 (b n))
(func (b [n i32]) -> i32 (if n (a (- n 1)) (return_call c)))
(func (c) -> i32 (fail-now))
`;
  reject(cycle + entry('(a 4)'),
         /S6003: render exceeds the audio profile: render -> a -> b -> c -> /,
         audio);
  reject(lost + boom + entry('(if 0 (boom) 1)'),
         /S6003: render exceeds the audio profile/, audio);
  reject(`(func (unused) (effects) (with-frame (r) (nop)))` + entry('0'),
         /S6003: unused exceeds its effects/);
  reject(lost + boom + `(func (unused) -> i32 (effects read) (boom))` +
         entry('0'), /S6003: unused exceeds its effects/);

  const clock = '(host-func (clock) -> i32 (effects host) "env" "clock")';
  reject(clock + entry('(clock)'), /S6003: .*render -> clock.*host/, audio);
  reject(clock + entry('(effects) (clock)'), /S6003: .*may host/);
  reject(entry('(with-frame (r) 7)'), /S6003: .*may frame/, audio);
  reject(entry(`(with-frame (r)
                    (let ([v (vec-of r i32)])
                      (vec-reserve! v 8) (vec-count v)))`),
         /S6003: .*vec-reserve!.*alloc/, audio);
  for (const effect of ['wait', 'lock', 'alloc', 'frame', 'throw']) {
    const hook = `(hook (tone) -> i32 (effects ${effect}) 3)`;
    reject(hook + entry('(tone)'), /S6003: .*render -> tone/, audio);
  }
  const pureHook = '(hook (tone) -> i32 (effects))';
  reject(lost + boom + pureHook + '(impl (tone) -> i32 (boom))' + entry('1'),
         /S6003: tone exceeds its effects/);
  reject(lost + '(hook (tone) -> i32 (effects) (throw lost))' + entry('1'),
         /S6003: tone exceeds its effects/);

  reject(lost + '(hook (tone) -> i32 (effects) (throw lost))' +
         '(impl (tone) -> i32 42)' + entry('(tone)'),
         /S6003: tone exceeds its effects/);

  // Declared indirect upper bounds apply even with a pure target in hand.
  reject(`(signature (op) -> i32 (effects wait))
(func (quiet) -> i32 42)` + entry('(op (function op quiet))'),
         /S6003: .*render -> op/, audio);
  // Check values in all positions, including static data and values
  // from an unused function. No indirect call needs to be reachable.
  const callback = lost + boom + '(signature (op) -> i32 (effects))\n';
  for (const code of [
    '(const cb (function op boom))',
    '(layout slot [f op]) (data it slot (row [f (function op boom)]))',
    '(func (unused) -> op (function op boom))',
    '(func (unused) -> i32 (op (function op boom)))',
  ]) reject(callback + code + entry('0'),
            /S6003: boom exceeds effects of op/);
  reject(callback + clock + '(const cb (function op clock))' + entry('0'),
         /S6003: clock exceeds effects of op/);

  // Memory effects must include both view loads and stores. Loan tests
  // use a wrapper so the conflicting access is not a direct operation.
  const words = '(buffer words i32 1)\n';
  reject(words + entry('(effects) (^ (slice-at words 0))'),
         /S6003: .*may read/);
  reject(words + entry(`(effects read)
    (let ([xs (mut (slice i32)) words])
      (set! (^ (slice-at xs 0)) 1) 0)`), /S6003: .*may write/);
  const ambient = words + `
(func (clear [xs (mut (slice i32))])
  (each (p xs) (set! (^ p) 0)))
(func (change) (clear words))
(func (relay) (change))
`;
  reject(ambient + entry('(let ([xs words]) (relay) (slice-len xs))'),
         /S6001: call conflicts/);
  reject(owners.replace('(resize x)', '(resize y)') + entry('0'),
         /S6003: relay exceeds its effects/);
  reject(owners.replace('(resize v)', '(resize dummy)') + entry('0'),
         /S6003: grow exceeds its effects/);
  reject(`(func (wipe [v ${vector}]) (effects read write) (vec-clear! v))` +
         entry('0'), /S6003: wipe exceeds its effects/);
  for (const [body, why] of [
    ['(with-view (xs v) (relay a other))', /S6001/],
    ['(with-view! (xs v) (relay other a))', /S6001/],
    ['(relay v a)', /S6001/],
    ['(with-frame (inner) (relay v other))', /S6002/],
  ]) reject(owners + entry(`(with-frame (r)
       (let ([v (vec-of r i32)] [a v] [other (vec-of r i32)])
         ${body} 0))`), why);
  reject(owners + '(expose "grow" grow)' + entry('0'), /S4000/);
  console.log(refused, 'invalid profiles, bounds, targets and calls refused');
}

try {
  assert.ok(!args.includes('--positive') || !args.includes('--diagnostics'));
  if (!args.includes('--diagnostics')) {
    costs();
    profiles();
    disjoint();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
