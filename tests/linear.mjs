// node tests/linear.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, assemble, bodies, build, cleanup, compile, instantiate,
} from './checked-build.mjs';

const point = '(layout point [x i32] [y i32])\n';
const fresh = '(new-owned point [x n] [y 1])';
const ticket = '(handle ticket i32 (linear))\n';
const issue = '(wrap ticket n)';

function capabilities() {
  const actual = build(ticket + `
(func (handoff [x ticket]) -> ticket x)
(func (finish [x ticket]) -> i32 (unwrap ticket x))
(func (run [n i32]) -> i32
  (let ([a ${issue}] [b a])
    (finish (handoff b))))
(expose "run" run)`);
  const ref = assemble('linear');
  assert.deepEqual(bodies(ref).map(b => b.length), [4, 4, 8]);
  assert.deepEqual(actual, ref);
  for (const bytes of [actual, ref]) {
    const e = instantiate(bytes);
    for (const n of [0, -1, 42, -2147483648, 2147483647]) {
      assert.equal(e.run(n), n);
    }
  }
  console.log('linear ticket handoff matches WAT,', ref.length, 'bytes');

  // Exactly one disposition on each path. No owner pointer is involved.
  const e = instantiate(build(ticket + `
(func (commit [t ticket]) -> i32 (+ (unwrap ticket t) 1))
(func (cancel [t ticket]) -> i32 (- 0 (unwrap ticket t)))
(func (run [n i32] [ok i32]) -> i32
  (let ([t ${issue}])
    (if ok (commit t) (cancel t))))
(expose "run" run)`));
  assert.equal(e.run(41, 1), 42);
  assert.equal(e.run(41, 0), -41);
  const example = instantiate(compile('examples/linear.schwa'));
  assert.equal(example.deposit(39, 3), 42);
  console.log('linear branches and scoped voucher redemption agree');
}

function records() {
  const e = instantiate(build(point + `
(func (make [n i32]) -> (@own point) ${fresh})
(func (move [p (@own point)]) -> (@own point) p)
(func (read [p (@ point)]) -> i32 (point.x p))
(func (sum [a (@ point)] [b (@ point)]) -> i32
  (+ (read a) (read b)))
(func (advance! [p (@mut point)] [delta i32])
  (set! (point.x p) (+ (point.x p) delta)))
(func (take [p (@own point)]) -> i32
  (let ([n (read p)]) (free! p) n))
(func (run [n i32]) -> i32
  (let ([a (make n)] [b a] [c (move b)])
    (let ([step (point.y c)]) (advance! c step))
    (let ([twice (sum c c)])
      (+ twice (take c)))))
(func (order) -> i32
  (let ([i 0]
        [p (new-owned point
             [y (begin (inc! i) i)] [x (begin (inc! i) i)])]
        [k (+ (* 100 (point.y p)) (* 10 (point.x p)) i)])
    (free! p) k))
(func (shadow [n i32]) -> i32
  (let ([p ${fresh}])
    (let ([p (make 11)])
      (advance! p 7)
      (free! p))
    (take p)))
(func (choose [n i32]) -> i32
  (let ([p ${fresh}])
    (if n (free! p) (drop (take p)))
    n))
(func (exit [n i32]) -> i32
  (let ([p ${fresh}])
    (if n (then (free! p) (return 1))
          (else (free! p) (return 2)))))
(func (leave [n i32]) -> i32
  (block done
    (let ([p ${fresh}])
      (when n (free! p) (br done 7))
      (take p))))
(func (holes [n i32]) -> i32
  (let ([a (make 5)] [b (make 9)] [c (make 18)])
    (free! b)
    (let ([d (make n)])
      (+ (take a) (take c) (take d)))))
(expose "run" run)
(expose "order" order)
(expose "shadow" shadow)
(expose "choose" choose)
(expose "exit" exit)
(expose "leave" leave)
(expose "holes" holes)`));
  for (const n of [-2147483648, -1, 0, 1, 2147483647]) {
    assert.equal(e.run(n), (3 * (n + 1)) | 0);
    assert.equal(e.shadow(n), n);
    assert.equal(e.choose(n), n);
    assert.equal(e.exit(n), n ? 1 : 2);
    assert.equal(e.leave(n), n ? 7 : 0);
  }
  assert.equal(e.order(), 122);
  // Repeat past the heap capacity. Live neighbors must survive reuse.
  for (let n = 0; n < 20000; n++) assert.equal(e.holes(n), n + 23);
  console.log('record initialization, moves, loans and arbitrary frees agree');
}

function alternatives() {
  // The selected owner can itself be the result. Cleanup may surround
  // a return of an independent obligation, including a linear token.
  const e = instantiate(build(point + ticket + `
(func (make [n i32]) -> (@own point)
  (if n ${fresh} (new-owned point [x 20] [y 0])))
(func (choose [n i32] [s (@own point)]) -> (@own point)
  (if n s (else (free! s) (make 0))))
(func (issue [n i32]) -> ticket
  (with-owned ([p (choose n (make n))]) (wrap ticket (point.x p))))
(func (run [n i32]) -> i32 (unwrap ticket (issue n)))
(expose "run" run)`));
  for (let i = 0; i < 15000; i++) assert.equal(e.run(i), i || 20);
}

// Exercise the trusted helpers directly from an ordinary module.
// Derive the first fitting gap from live intervals alone and check
// every live payload before releasing it in arbitrary order.
function heap() {
  const bytes = compile('tests/fixtures/owned-heap.schwa');
  const { allocate, release, reset, memory } = instantiate(bytes);
  const view = new Uint8Array(memory.buffer);
  const live = [];
  const capacity = 65536;
  for (const n of [0, 65537, -1, -2, 65545, -2147483648])
    assert.throws(() => allocate(n), /unreachable/);
  const base = allocate(capacity);
  assert.ok(base > 0 && base % 8 === 0);
  release(base, capacity);
  let state = 42;
  function next(n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 0x1_0000_0000 * n);
  }
  const aligned = n => Math.ceil(n / 8) * 8;
  function firstFit(size) {
    let start = base;
    const need = aligned(size);
    for (const b of live) {
      if (b.at - start >= need) return b.at - need;
      start = b.at + aligned(b.size);
    }
    return base + capacity - start >= need ? base + capacity - need : 0;
  }
  function freeOne() {
    const [b] = live.splice(next(live.length), 1);
    for (let j = 0; j < b.size; j++)
      if (view[b.at + j] !== b.stamp) assert.fail('live payload changed');
    release(b.at, b.size);
  }
  for (let cycle = 0; cycle < 100; cycle++) {
    for (let i = 0; i < 1000; i++) {
      if (live.length && next(100) < 48) {
        freeOne();
        continue;
      }
      const size = 1 + next(1 << next(16)), at = firstFit(size);
      if (!at) {
        assert.throws(() => allocate(size), /unreachable/);
        continue;
      }
      assert.equal(allocate(size), at);
      const stamp = 1 + next(255);
      view.fill(stamp, at, at + size);
      live.push({ at, size, stamp });
      live.sort((a, b) => a.at - b.at);
    }
    while (live.length) freeOne();
    assert.equal(allocate(capacity), base);
    assert.throws(() => allocate(1), /unreachable/);
    reset();
    assert.equal(allocate(capacity), base);
    release(base, capacity);
  }
  console.log('100,000 heap operations and 100 full recoveries agree');
}

function ownerParity() {
  const actual = build(point + `
(func (run [arg i32]) -> i32
  (with-cleanup ([p (new-owned point [x arg] [y 11]) free!])
    (+ (point.x p) (point.y p))))
(expose "run" run)`);
  const ref = assemble('owned');
  // The reference stubs set the call indices. Compare the entire
  // caller, including locals, transfers, offsets and stack result.
  const caller = bodies(ref).at(-1);
  assert.equal(caller.length, 39);
  assert.deepEqual(bodies(actual).at(-1), caller);
  for (const bytes of [actual, ref]) {
    const e = instantiate(bytes);
    for (const n of [0, -1, 42, -2147483648, 2147483647])
      assert.equal(e.run(n), (n + 11) | 0);
  }
  console.log('with-cleanup caller matches WAT, 39-byte body');
}

function cleanupPaths() {
  // Repeat the same control flow with explicit consuming functions.
  // Each appends the payload it received, making cleanup order visible.
  const cleaners = ticket + `
(buffer history i32 1)
(func (record! [x i32])
  (let ([xs (mut (slice i32)) history])
    (set! (^ (slice-at xs 0)) (+ (* 100 (^ (slice-at xs 0))) x))))
(func (finish! [t ticket]) (record! (unwrap ticket t)))
(func (dispose! [p (@own point)]) (record! (point.x p)) (free! p))
(func (report) -> i32 (^ (slice-at history 0)))
(expose "report" report)
`;
  const dispose = custom => custom ? 'dispose!' : 'free!';
  const input = custom => point + (custom ? cleaners : '') + `
(tag (lost [n i32]))
(func (risk [n i32]) -> i32 (throw lost n))
(func (make [how i32]) -> (@own point)
  (when (= how 5) (throw lost 5))
  (new-owned point [x 40] [y 2]))
(func (paths [how i32]) -> i32
  (try
    (block done
      (with-cleanup ([p (new-owned point [x 1] [y 2]) ${dispose(custom)}]
                     ${custom ? '[t (wrap ticket 5) finish!]' : ''}
                     [q (make how) ${dispose(custom)}])
        (when (= how 1) (return (point.x p)))
        (when (= how 2) (br done (point.y q)))
        (when (= how 3) (throw lost 3))
        (when (= how 4) (return (risk 4)))
        (+ (point.x q) (point.y q))))
    (catch (lost n) n)))
(func (turns) -> i32
  (let ([n 0])
    (while (< n 3)
      (with-cleanup ([p ${fresh} free!])
        (inc! n)
        (when (< n 2) (continue))
        (break))
      (return -1))
    n))
(expose "paths" paths)
(expose "turns" turns)`;
  const plain = input(false);
  const expanded = build(plain);
  const shorthand = plain.replaceAll('with-cleanup', 'with-owned')
                         .replaceAll(' free!]', ']');
  assert.deepEqual(build(shorthand), expanded);
  const e = instantiate(expanded);
  // Every path must release both allocations, including the earlier
  // acquisition if the second initializer throws before returning.
  const cases = [42, 1, 2, 3, 4, 5];
  for (let i = 0; i < 12000; i++) {
    for (const [how, expected] of cases.entries())
      assert.equal(e.paths(how), expected);
    assert.equal(e.turns(), 2);
  }
  const traced = build(input(true));
  for (const [how, expected] of cases.entries()) {
    const test = instantiate(traced);
    assert.equal(test.paths(how), expected);
    // q (40), t (5), p (1). If acquiring q throws, only t and p.
    assert.equal(test.report(), how === 5 ? 501 : 400501);
  }
  console.log('with-cleanup releases on fallthrough, jumps and exceptions');
}

function diagnostics() {
  let rejected = 0;
  const declarations = point + ticket + `
(tag (lost))
(func (risk [n i32]) -> i32 (if n (throw lost) 1))
(func (relay [n i32]) -> i32 (risk n))
(func (finish [t ticket]) -> i32 (unwrap ticket t))
(func (close [p (@own point)]) (free! p))
(func (use [p (@own point)] [x i32]) -> i32 (free! p) x)
(func (change! [p (@mut point)] [x i32]) (set! (point.x p) x))
(func (mix [a (@mut point)] [b (@ point)])
  (set! (point.x a) (point.x b)))
(func (two [a (@own point)] [b (@own point)]) (free! a) (free! b))
(macro (release! x) (free! x))
`;
  // Confirm that an unrelated declaration cannot mask a failed check.
  build(declarations + '(func (run) -> i32 1) (expose "run" run)');
  function reject(expr, why = /S6005/, decl = '') {
    build(declarations + decl + `
(func (run [n i32]) -> i32 ${expr})
(expose "run" run)`, why);
    rejected++;
  }
  const manual = expr => `(let ([p ${fresh}]) ${expr})`;
  const scope = expr => `(with-cleanup ([p ${fresh} free!]) ${expr})`;
  const cap = expr => `(let ([t ${issue}]) ${expr})`;

  // No consumption, duplicate consumption and reads through invalid names.
  for (const expr of [
    'n', '(drop p) n', '(free! p) (free! p) n',
    '(free! p) (point.x p)', '(release! p) (close p) n',
    '(let ([q p]) (free! q) (point.y p))',
    '(let ([p 1]) p)', '(let ([q p] [r p]) (free! q) (free! r) n)',
    '(let ([q p]) (free! p) (free! q) n)',
    '(two p p) n', '(mix p p) (free! p) n',
    '(change! p (point.x p)) (free! p) n',
    '(change! p (begin (free! p) n)) n',
    '(set! (point.x p) (begin (free! p) n)) n',
    '(use p (point.x p))',
  ]) reject(manual(expr));

  // Cover both branches including dead source, exits, loop back edges,
  // throws hidden behind calls, and arguments still in flight.
  for (const expr of [
    '(if n (free! p) (nop)) n',
    '(if n (free! p) (nop)) (free! p) n',
    '(when n (return n)) (free! p) n',
    '(when 0 (free! p)) (free! p) n',
    '(while n (free! p) (dec! n)) n',
    '(while n (free! p) (continue)) (free! p) n',
    '(throw lost)', '(drop (relay n)) (free! p) n',
    '(use p (risk n))', '(use p (return n))',
    '(try (free! p) (throw lost) (catch (lost) (free! p))) n',
  ]) reject(manual(expr));
  reject(`(block out ${manual('(br out n)')})`);
  reject(`(while n ${manual('(break)')}) n`);

  // A terminating arm cannot make a sibling unreachable. Otherwise
  // a second consumption in that sibling would escape the branch join.
  const twice = manual('(if n (free! p) (nop)) (free! p) n');
  reject(`(try (throw lost) (catch (lost) ${twice}))`);
  reject(`(if-some (x (slice-at? words n))
            (then (return 1)) (else ${twice}))`, /S6005/,
         '(buffer words i32 1)');
  reject(`(try (throw lost)
            (catch (lost)
              ${cap('(if n (drop (finish t)) (nop)) (finish t)')}))`);

  // A cleanup scope retains the sole authority to consume its resources.
  for (const expr of [
    '(free! p) n', '(close p) n', '(use p n)',
    '(let ([q p]) (free! q) n)',
  ]) reject(scope(expr));
  for (const decl of [
    '(func (bad [p (@own point)]) (nop))',
    '(func (bad [p (@ point)]) (free! p))',
    '(func (bad [p (@mut point)]) (close p))',
    '(func (bad [p (@ point)]) (set! (point.x p) 9))',
    '(func (bad [p (@ point)]) -> (@own point) p)',
    `(func (bad [n i32]) -> (@own point) ${scope('p')})`,
  ]) reject('n', /S6005/, decl);

  // Linear scalar capabilities have the same accounting, without
  // admitting ordinary scalar initialization, copying or implicit drops.
  for (const expr of [
    'n', '(drop t) n', '(+ (finish t) (finish t))',
    '(let ([a t]) (+ (finish t) (finish a)))',
    '(when n (return 1)) (finish t)',
    '(drop (relay n)) (finish t)',
    '(if n (finish t) 0)',
    '(set! t (wrap ticket 7)) (finish t)',
    '(= t t)',
  ]) reject(cap(expr));
  reject(`(drop ${issue}) n`);
  reject(`(drop ${fresh}) n`);
  reject('n', /S6005/, '(func (unused [t ticket]) (nop))');

  // Registration transfers ownership once. A cleanup must consume the
  // exact type, return nothing, and never throw or call the host.
  const auto = (name, body = 'n') =>
    `(with-cleanup ([t ${issue} ${name}]) ${body})`;
  const dispose = '(func (dispose [t ticket]) (drop (finish t)))';
  for (const name of ['', 'free!', 'close', 'finish']) reject(auto(name));
  reject(`(with-cleanup ([p ${fresh}]) n)`);
  reject(auto('dispose', '(finish t)'), /S6005/, dispose);
  reject(auto('dispose'), /S6005/,
         '(func (dispose [t ticket] [x i32]) (drop (finish t)))');
  reject(auto('dispose'), /S6005/,
         '(func (dispose [t ticket]) (drop (relay (finish t))))');
  reject(auto('dispose'), /S6005/, `
(host-func (log! [n i32]) (effects host) "env" "log")
(func (dispose [t ticket]) (log! (finish t)))`);
  reject(`(no-checks ${auto('dispose')})`, /S4002/, dispose);
  const log = `
(buffer history i32 1)
(func (log! [t ticket])
  (let ([xs (mut (slice i32)) history])
    (set! (^ (slice-at xs 0)) (finish t))))`;
  reject(`(let ([xs history]) ${auto('log!', '(slice-len xs)')})`,
         /S6001/, log);
  reject('n', /S6003: .*bad -> log!/, log + `
(func (bad [n i32]) -> i32 (effects) ${auto('log!')})`);
  for (const field of ['(risk n)', '(return n)'])
    reject(`(with-cleanup ([p (new-owned point [x ${field}] [y 1]) free!]) n)`);

  // Unsupported boundaries cannot erase ownership or recover it from
  // the machine representation. Some are rejected at declaration time.
  const boundary = /S(?:4000|500[124]|600[125])/;
  for (const decl of [
    '(const saved (wrap ticket 7))', '(alias copy ticket)',
    '(layout box [t ticket])', '(layout box [t ticket 2])',
    '(buffer stored ticket 2)',
    '(layout box [child (@own point) 2])',
    '(tag (send [t ticket]))',
    '(signature (send [t ticket]) (effects))',
    '(signature (send [p (@own point)]) (effects))',
    '(func (ex [p (@own point)]) (free! p)) (expose "ex" ex)',
    '(func (ex [t ticket]) (drop (finish t))) (expose "ex" ex)',
  ]) reject('n', boundary, decl);
  for (const expr of [
    '(free! n) n', '(free! none) n',
    '(with-frame (r) (let ([p (new r point [x n] [y n])]) (free! p) n))',
    '(with-cleanup ([x n free!]) n)', '(with-cleanup () n)',
    '(with-cleanup ([p (new-owned point [x n]) free!]) n)',
    '(with-cleanup ([p (new-owned point [x n] [x n] [y n]) free!]) n)',
  ]) reject(expr, boundary);
  reject('n', /S6003/,
         '(func (bad [p (@own point)]) (effects write) (free! p))');
  reject('n', /S6003/, `
(func (bad [n i32]) -> i32 (effects write release) ${scope('n')})`);
  console.log(rejected, 'invalid owners, loans, transfers and tokens refused');
}

try {
  if (!args.includes('--diagnostics')) {
    capabilities();
    records();
    alternatives();
    heap();
    ownerParity();
    cleanupPaths();
  }
  if (!args.includes('--positive')) diagnostics();
} finally {
  cleanup();
}
