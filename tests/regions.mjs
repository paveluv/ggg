// node tests/regions.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { args, assemble, bodies, build, cleanup, dir, instantiate, run }
  from './checked-build.mjs';

const layout = `(layout point [x i32] [y i32])
(layout box [at point] [k i32])
(layout link [ptr (@ point)])
`;
const total = `(func (total [xs (slice i32)]) -> i32
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
`;

function cost() {
  const actual = build(`
(tag (lost))
(func (visit [xs (slice i32)]) -> i32
  (if (slice-len xs) (then (slice-len xs)) (else (throw lost))))
(func (run [n i32]) -> i32
  (with-frame (r) (visit (frame-zeroed r i32 n))))
(expose "run" run)`);
  const ref = assemble('regions');
  const run = bodies(actual).at(-1);
  assert.deepEqual(run, bodies(ref).at(-1));
  for (const bytes of [ref, actual]) {
    const e = instantiate(bytes);
    for (const n of [1, 16384, 0, 16384]) {
      if (n) assert.equal(e.run(n), n);
      else assert.throws(() => e.run(n), WebAssembly.Exception);
    }
  }
  console.log('frame caller matches WAT,', run.length, 'bytes');
}

// An unused checked frame erases completely. A zeroed allocation
// can trap but never throws, so it needs only a normal restore.
// The throwing visitor above still needs its handler.
function frameCosts() {
  function measure(body, ceiling) {
    const bytes = build(`
(func (run [n i32]) -> i32 ${body})
(expose "run" run)`);
    const size = bodies(bytes).at(-1).length;
    assert.ok(size <= ceiling, body + ': ' + size + ' bytes');
    const e = instantiate(bytes);
    for (const n of [0, 16384, 16384]) assert.equal(e.run(n), n);
    return bytes;
  }
  const direct = measure('n', 4);
  assert.deepEqual(measure('(with-frame (r) n)', 4), direct);
  const body = '(with-frame (r) (slice-len (frame-zeroed r i32 n)))';
  const zeroed = measure(body, 19);
  assert.deepEqual(measure(`(with-frame (outer) ${body})`, 19), zeroed);
  assert.throws(() => instantiate(zeroed).run(16385), /unreachable/);
  console.log('unused frames erased, zeroed frame body',
              bodies(zeroed).at(-1).length, 'bytes');
}

function allocation() {
  const bytes = build(layout + total + `
(handle image i32)
(signature (op [n i32]) -> i32 (effects))
(layout item [call op] [x image] [n i64] [f f64])
(layout cell [at (@ item)])
(func (double [n i32]) -> i32 (+ n n))
(func (fields [n i32]) -> i32
  (with-frame (r)
    (let ([p (new r cell
               [at (new r item [x (wrap image n)] [n (i64 n)]
                        [f 3.5] [call (function op double)])])]
          [q (cell.at p)])
      (op (item.call q) (+ (i32 (item.n q)) (unwrap image (item.x q)))))))
(func (scratch [n i32]) -> i32
  (with-frame (r)
    (let ([xs (frame-zeroed r i32 n)]
          [p (new r point [x n] [y 2])])
      (when (= n 0) (return (point.y p)))
      (set! (^ (slice-at xs 0)) (point.x p))
      (total xs))))
(func (fill [n i32]) -> i32
  (with-frame (r)
    (let ([xs (frame-zeroed r i32 n)]
          [before (total xs)])
      (each (p xs) (set! (^ p) 1))
      before)))
(func (order) -> i32
  (with-frame (r)
    (let ([i 0]
          [xs (frame-zeroed r i32 (begin (inc! i 2) i))]
          [p (new r point [y (begin (inc! i) i)] [x (begin (inc! i) i)])])
      (+ (* (slice-len xs) 1000) (* (point.y p) 100)
         (* (point.x p) 10) i))))
(func (nested [n i32]) -> i32
  (with-frame (r)
    (let ([q (new r point [x n] [y 2])])
      (with-frame (r)
        (let ([l (new r link [ptr q])]
              [b (new r box [k 5] [at (row [y 7] [x 11])])])
          (+ (point.x (link.ptr l)) (point.y (box.at b)) (box.k b)))))))
(expose "fields" fields)
(expose "scratch" scratch)
(expose "fill" fill)
(expose "order" order)
(expose "nested" nested)`);
  const e = instantiate(bytes);
  assert.equal(e.fields(7), 28);
  assert.equal(e.order(), 2344);
  assert.equal(e.nested(30), 42);
  // Dirty all 64 KiB, then reuse the storage. Include odd counts,
  // an empty view, and a point immediately after the last two words.
  for (const n of [0, 1, 2, 3, 257, 16381, 16382]) {
    assert.equal(e.fill(16384), 0);
    assert.equal(e.scratch(n), n || 2);
    assert.equal(e.fill(n), 0);
  }
  const trap = (method, n) => {
    // A trap bypasses cleanup. Retire this instance immediately.
    const fresh = instantiate(bytes);
    assert.throws(() => fresh[method](n), /unreachable/);
  };
  for (const n of [-1, 16385, 0x20000000, 0x40000000, 0x40000001,
                   0x80000000, 0x80000001]) {
    trap('fill', n);
  }
  for (const n of [16383, 16384]) trap('scratch', n);
  console.log('zeroing, allocation limits, field order and nested rows agree');
}

function transfers() {
  // Reserve half the arena in each scope. Every transfer needs both
  // marks restored before another iteration, call or exception handler.
  const e = instantiate(build(`
(tag (lost [n i32]))
(func (all) -> i32
  (with-frame (r) (slice-len (frame-zeroed r i32 16384))))
(func (paths [how i32]) -> i32
  (try
    (block done
      (with-frame (a)
        (let ([xs (frame-zeroed a i32 8192)])
          (set! (^ (slice-at xs 0)) 40)
          (with-frame (b)
            (let ([ys (frame-zeroed b i32 8192)])
              (set! (^ (slice-at ys 8191)) 2)
              (when (= how 1) (return (^ (slice-at xs 0))))
              (when (= how 2) (br done (^ (slice-at ys 8191))))
              (when (= how 3) (throw lost (^ (slice-at xs 0))))
              (+ (^ (slice-at xs 0)) (^ (slice-at ys 8191))))))))
    (catch (lost n) (+ (all) n))))
(func (turns) -> i32
  (let ([i 0])
    (while (< i 4)
      (with-frame (a)
        (drop (slice-len (frame-zeroed a i32 8192)))
        (with-frame (b)
          (drop (slice-len (frame-zeroed b i32 8192)))
          (inc! i)
          (when (< i 3) (continue))
          (break)))
      (return -1))
    i))
(func (tail [n i32]) -> i32
  (if n
    (then
      (with-frame (a)
        (drop (slice-len (frame-zeroed a i32 8192)))
        (with-frame (b)
          (drop (slice-len (frame-zeroed b i32 8192)))
          (return_call tail (- n 1)))))
    (else (all))))
(expose "paths" paths)
(expose "turns" turns)
(expose "tail" tail)
(expose "all" all)`));
  for (const [how, value] of [42, 40, 2, 16424].entries()) {
    assert.equal(e.paths(how), value);
    assert.equal(e.all(), 16384);
  }
  assert.equal(e.turns(), 3);
  assert.equal(e.all(), 16384);
  assert.equal(e.tail(256), 16384);
  console.log('checked exits release both marks before the next allocation');
}

// Instrument only a private copy of the real frame-back!. The two
// compilers must both exercise the trusted with-frame expansion.
function traced(body) {
  const start = process.cwd();
  const compiler = resolve(args.find(a => !a.startsWith('--')) ??
                           'out/schwac.wasm');
  cpSync('meta', dir + '/meta', { recursive: true });
  mkdirSync(dir + '/out');
  mkdirSync(dir + '/ggg');
  for (const name of ['lock', 'heap']) {
    const file = 'ggg/' + name + '.schwa';
    cpSync(file, dir + '/' + file);
  }
  const restore = '(func (frame-back! [mark (@ u8)])';
  const base = readFileSync('ggg/base.schwa', 'utf8')
    .replace('(export frame-reset!', '(export seen record frame-reset!')
    .replace(restore, `(var seen i32 0)
(func (record [n i32]) (set! seen (if n (+ (* 10 seen) n) 0)))
${restore}
  (record (+ 1 (shr-u (- (i32 mark) (i32 frame-arena)) 3)))`);
  writeFileSync(dir + '/ggg/base.schwa', base);
  writeFileSync(dir + '/sample.schwa',
                '(module (sample) (import (ggg base)))\n' + body);
  try {
    process.chdir(dir);
    const first = run(process.execPath, [start + '/tools/run.mjs', compiler,
                      'sample.schwa', 'out/self.wasm']);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const second = run('scheme', ['--script', 'meta/build.ss', 'sample.schwa']);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    const bytes = readFileSync('out/self.wasm');
    assert.deepEqual(bytes, readFileSync('out/sample.wasm'));
    return instantiate(bytes);
  } finally {
    process.chdir(start);
  }
}

// Digits 1 and 2 identify outer and inner marks, 3 is evaluation of
// the transferred value, 4 the destination, and 5 the outer handler.
function trace() {
  const e = traced(`
(tag (lost [n i32]))
(func (stamp) -> i32 (record 3) 37)
(func (take [x i32]) -> i32 (record 4) x)
(func (fail) -> i32 (throw lost (stamp)))
(func (leave [how i32]) -> i32
  (let ([mark 1])
    (block done
      (with-frame (outer)
        (drop (frame-alloc 8))
        (with-frame (inner)
          (drop (frame-alloc 8))
          (let ([mark 8])
            (when (= how 1) (return (stamp)))
            (when (= how 2) (br done (stamp)))
            (when (= how 3) (throw lost (stamp)))
            (when (= how 4) (return_call take (stamp)))
            (when (= how 5) (return (fail)))
            (stamp)))))))
(func (run [how i32]) -> i32
  (record 0)
  (let ([v (try (leave how) (catch (lost n) (record 5) n))])
    (+ (* seen 100) v)))
(func (partial [how i32]) -> i32
  (record 0)
  (let ([mark 1])
    (try
      (with-frame (outer)
        (drop (frame-alloc 8))
        (try
          (block out
            (with-frame (inner)
              (drop (frame-alloc 8))
              (record 3)
              (when how (throw lost 7))
              (br out)))
          (record 4)
          (catch_all (record 4) (rethrow))))
      (catch (lost n) (record 5))))
  seen)
(func (turns) -> i32
  (record 0)
  (let ([i 0])
    (while (< i 3)
      (with-frame (outer)
        (drop (frame-alloc 8))
        (with-frame (inner)
          (drop (frame-alloc 8))
          (inc! i)
          (record 3)
          (when (= i 1) (continue))
          (break)))
      (record 9))
    (record 4))
  seen)
(expose "run" run)
(expose "partial" partial)
(expose "turns" turns)`);
  for (const [how, digits] of [321, 321, 321, 3215, 3214, 3215].entries()) {
    assert.equal(e.run(how), digits * 100 + 37);
  }
  assert.equal(e.partial(0), 3241);
  assert.equal(e.partial(1), 32415);
  assert.equal(e.turns(), 3213214);
  console.log('outgoing values precede LIFO cleanup, handlers and tail calls');
}

function diagnostics() {
  const fixtures = layout + total + `
(tag (lost [n i32]))
(signature (cb [n i32]) -> i32 (effects))
(func (id [n i32]) -> i32 n)
(const target (function cb id))
(layout node [child link])
(macro (leak x) (return x))
`;
  let rejected = 0;
  function reject(body, why, decl = '') {
    build(fixtures + decl + `
(func (bad [n i32]) -> i32 ${body})
(expose "bad" bad)`, why);
    rejected++;
  }
  const frame = expr => `(with-frame (r) ${expr})`;
  const point = '(new r point [x n] [y 2])';
  const local = expr => frame(`(let ([p ${point}]) ${expr})`);
  const xs = '(frame-zeroed r i32 n)';

  for (const expr of [
    'p', '(return p)', '(leak p)', '(set! n p) n', '(throw lost p)',
    '(let ([q p]) (return q))', '(block out (br out p))',
    '(if 0 (then (return p))) 0', '(cb target p)', '(return_call id p)',
  ]) reject(local(expr), /S6002/);

  for (const expr of [
    'r', '(id r)', '(let ([copy r]) n)',
    `(let ([r 1]) (slice-len ${xs}))`,
    `(with-frame (inner) (slice-len ${xs}))`,
    `(with-frame (inner) (let ([p ${point}]) n))`,
    `(let ([p (with-frame (s) (new s point [x 1] [y 2]))]) (point.x p))`,
    `(with-frame (s)
       (let ([p (new s point [x 1] [y 2])]
             [old (new r link [ptr p])]) n))`,
    `(with-frame (s)
       (let ([p (new s point [x 1] [y 2])]
             [old (new r node [child (row [ptr p])])]) n))`,
    `(return_call total ${xs})`,
    `(let ([a ${xs}]) (return_call id n))`,
  ]) reject(frame(expr), /S6002/);

  reject('(slice-len (frame-zeroed r i32 n))', /S6002/);
  reject(`(let ([p ${point}]) n)`, /S6002/);
  // A pure callback can run under a frame loan. A callback that
  // may read a global cannot run while that global is exclusive.
  reject(frame(`(let ([a ${xs}] [w (mut (slice i32)) words])
                  (query (function query fetch) 0))`), /S6001/, `
(buffer words i32 1)
(signature (query [i i32]) -> i32 (effects read))
(func (fetch [i i32]) -> i32 (^ (slice-at words i)))`);
  for (const expr of [
    `(return ${xs})`, `(return (slice-at ${xs} 0))`,
    `(throw lost (slice-at ${xs} 0))`,
    '(frame-scope (id n) n)', '(return_call_indirect cb target n)',
  ]) reject(frame(expr), /S4000/);
  for (const expr of [
    `(no-checks (slice-len ${xs}))`,
    `(no-checks (point.x ${point}))`,
    '(no-checks (return_call id n))',
  ]) reject(frame(expr), /S4002/);
  const read = '(no-checks (^ (slice-at words n)))';
  for (const expr of [
    `(try (inc! n) (throw lost 0) (catch (lost _) ${read}))`,
    `(while (< n 10) (drop ${read}) (inc! n)) n`,
    `(block out (inc! n) (br out)) ${read}`,
  ]) reject(`(if (<u n (slice-len words)) (then ${expr}) (else 0))`,
            /S4002/, '(buffer words i32 4)');
  for (const decl of [
    '(var saved i32 0)', '(tag (hold [x (@ point)]))',
    '(signature (keep [x (@ point)]))',
    '(func (leaked) -> (@ point) (with-frame (r) (new r point [x 1] [y 2])))',
  ]) reject('0', /S4000/, decl);
  for (const fields of [
    '[x n]', '[x n] [x n] [y n]', '[x n] [z n]',
  ]) reject(frame(`(let ([p (new r point ${fields})]) n)`), /S5001/);
  // A raw conditional branch cannot restore unconditionally.
  build(`
(func (bad [n i32])
  (block out (with-frame (r) (br_if out n))))
(expose "bad" bad)`, /S6002: unsupported transfer across a frame/,
        '(import (ggg base))');
  rejected++;
  // No arbitrary cleanup, including through a macro using a trusted
  // spelling. Throwing on the first restore used to invoke it twice.
  for (const scope of ['(frame-scope (frame-back! n) (return))',
                       '(attempt n)']) {
    build(`
(tag (stop))
(func (frame-back! [n i32]) (throw stop))
(macro (attempt n) (frame-scope (frame-back! n) (return)))
(func (bad [n i32]) ${scope})
(expose "bad" bad)`, /S6002: use with-frame/, '');
    rejected++;
  }
  console.log(rejected, 'invalid allocations, exits and escapes refused');
}

try {
  if (!args.includes('--diagnostics')) {
    cost();
    frameCosts();
    allocation();
    transfers();
    trace();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
