// node tests/linear-fields.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  args, assembleFile, build, cleanup, compile, dir, instantiate,
  releaseReference, run,
} from './checked-build.mjs';

const file = 'examples/linear-fields.schwa';
const source = readFileSync(file, 'utf8').replace(/^\(module .*\n/, '');

function example() {
  const bytes = compile(file);
  const target = releaseReference('linear-fields', 16);
  assert.equal(target.length, 708);
  assert.deepEqual(bytes, target);
  const e = instantiate(bytes);
  const memory = new DataView(e.memory.buffer);
  let receipt = 0;
  // Each call settles one ticket. Resume must keep the connection live
  // until its updated count reaches the registered cleanup.
  for (let i = 0; i < 12000; ++i) {
    const id = Math.imul(i, 0x9e3779b9), n = ~i;
    for (const extra of [0, i + 7]) {
      if (extra) e.resume(id, n, extra);
      else e.cancel(id, n);
      receipt = (Math.imul(receipt, 31) + id + n + extra) | 0;
      assert.equal(e.report(), receipt);
      checkHeap(memory, 32);
    }
  }
  console.log('cancel and resume match complete WAT,', bytes.length, 'bytes');
}

// The receipt sorts before the allocator in examples/ and after it in out/.
function checkHeap(memory, sentinel) {
  assert.equal(memory.getInt32(sentinel + 4, true), 48);
  assert.equal(memory.getInt32(48, true), 65536);
  assert.equal(memory.getInt32(52, true), 0);
}

// Add probes to a separate copy of the emitted WAT. The source cleanup
// procedures still have to pass the no-host check in both compilers.
function instrument(events) {
  const wat = readFileSync(dir + '/sample.wat', 'utf8')
    .replace(/\(func \$(owned-alloc|owned-free!|ack!) /g, '(func $real-$1 ')
    .replace('(module', `(module
  (import "trace" "got" (func $got (param i32 i32) (result i32)))
  (import "trace" "gave" (func $gave (param i32 i32)))
  (import "trace" "ack" (func $ack (param i32 i32)))
  (func $owned-alloc (param $n i32) (result i32)
    (call $got (call $real-owned-alloc (local.get $n)) (local.get $n)))
  (func $owned-free! (param $p i32) (param $n i32)
    (call $gave (local.get $p) (local.get $n))
    (call $real-owned-free! (local.get $p) (local.get $n)))
  (func $ack! (param $id i32) (param $n i32)
    (call $ack (local.get $id) (local.get $n))
    (call $real-ack! (local.get $id) (local.get $n)))`);
  writeFileSync(dir + '/trace.wat', wat);
  const trace = {
    got(p, n) { events.push(['got', p, n]); return p; },
    gave(p, n) { events.push(['gave', p, n]); },
    ack(id, n) { events.push(['ack', id, n]); },
  };
  const mod = new WebAssembly.Module(assembleFile(dir + '/trace.wat'));
  return new WebAssembly.Instance(mod, { trace }).exports;
}

// If more code reads a snapshot, the call must also save its value.
// If only part of the prefix matches, leave the original bindings alone.
function forwarded() {
  const e = instantiate(build(source + `
(func (record! [t ticket] [n i32] [extra i32])
  (ack! t (+ (* n 3) extra)))
(func (keep [id i32] [n i32]) -> i32
  (let ([c (detach (open-http id n))])
    (split-owned (mem c) ([auth t] [received x])
      (record! t x (+ x 1))
      (free! mem)
      x)))
(func (partial [id i32] [n i32])
  (let ([c (detach (open-http id n))])
    (split-owned (mem c) ([auth t] [received x])
      (record! t (+ x 2) 3)
      (free! mem))))
(func (reversed [id i32] [n i32])
  (let ([c (detach (open-http id n))])
    (split-owned (mem c) ([received x] [auth t])
      (record! t x 4)
      (free! mem))))
(expose "keep" keep)
(expose "partial" partial)
(expose "reversed" reversed)`));
  assert.equal(e.keep(6, 17), 17);
  assert.equal(e.report(), 75);
  e.partial(5, 8);
  assert.equal(e.report(), 31 * 75 + 38);
  e.reversed(7, 12);
  assert.equal(e.report(), 31 * (31 * 75 + 38) + 47);
  checkHeap(new DataView(e.memory.buffer), 16);
}

function exits() {
  const clean = instantiate(build(source + `
(tag (lost [why i32]))
(func (later [how i32]) -> (@own connection)
  (when (= how 3) (throw lost 3))
  (detach (open-http 20 2)))
(func (fail) -> i32 (throw lost 5))
(func (paths [how i32]) -> i32
  (try
    (block done
      (with-cleanup ([h (open-http 10 1) dispose-http!]
                     [c (later how) dispose!])
        (when (= how 1) (return (connection.received (http.below h))))
        (when (= how 2) (br done (connection.received c)))
        (when (= how 4) (throw lost 4))
        (when (= how 5) (return (fail)))
        0))
    (catch (lost n) n)))
(expose "paths" paths)`));
  const events = [], traced = instrument(events);
  // The allocator takes the high end of a 64 KiB block. Each allocation
  // has an eight-byte stride, even when its logical extent is four.
  const c = 48 + 65536 - 8, h = c - 8, c2 = h - 8, h2 = c2 - 8;
  const first = [['got', c, 8], ['got', h, 4]];
  const dispose = [['ack', 10, 1], ['gave', c, 8], ['gave', h, 4]];
  const second = [['got', c2, 8], ['got', h2, 4], ['gave', h2, 4],
                  ['ack', 20, 2], ['gave', c2, 8]];
  for (const e of [clean, traced]) {
    const memory = new DataView(e.memory.buffer);
    let receipt = 0;
    function check(expected) {
      if (e === traced) assert.deepEqual(events.splice(0), expected);
      for (const [op, id, n] of expected)
        if (op === 'ack') receipt = (Math.imul(receipt, 31) + id + n) | 0;
      assert.equal(e.report(), receipt);
      checkHeap(memory, 16);
    }
    e.cancel(10, 1);
    check([...first, ...dispose]);
    e.resume(10, 1, 6);
    check([...first, ['gave', h, 4], ['ack', 10, 7], ['gave', c, 8]]);
    for (let how = 0; how < 6; how++) {
      assert.equal(e.paths(how), how);
      // If the later initializer throws, only h was registered.
      check([...first, ...(how === 3 ? [] : second), ...dispose]);
    }
  }
  console.log('ticket, address, extent and release order agree on all exits');
}

const context = `(handle ticket i32 (linear))
(layout item [auth ticket] [n i32])
(layout box [child (@own item)])
(layout pair [a ticket] [b ticket])
(func (make [t ticket] [n i32]) -> (@own item)
  (new-owned item [auth t] [n n]))
(func (take [p (@own item)]) -> ticket
  (split-owned (mem p) ([auth t]) (free! mem) t))
(func (finish! [t ticket]) (drop (unwrap ticket t)))
(func (close! [p (@own item)]) (finish! (take p)))
(func (peek [t (borrow ticket)]) -> i32 1)
(func (touch! [t (mut ticket)]) -> i32 (peek t))
(func (hold [t (borrow ticket)] [n i32]) -> i32 n)
(tag (lost))
(func (risk) -> i32 (throw lost))
`;

function snapshots() {
  const e = instantiate(build(context + `
(func (combine [a ticket] [b ticket]) -> i32
  (let ([p (new-owned pair [a a] [b b])])
    (split-owned (mem p) ([b y] [a x])
      (free! mem)
      (+ (unwrap ticket x) (* 10 (unwrap ticket y))))))
;; Four required links usually generate a structural release helper.
;; The key and every child here require explicit consumption.
(layout batch [key ticket] [a (@own item)] [b (@own item)]
              [c (@own item)] [d (@own item)])
(func (discard! [all (@own batch)])
  (split-owned (m all) ([key k] [a a] [b b] [c c] [d d])
    (finish! k) (close! a) (close! b) (close! c) (close! d) (free! m)))
(layout point [x i32])
(layout envelope [payload (@own point)])
(func (release-empty! [p (@own point)]) (effects write release)
  (split-owned (m p) () (free! m)))
(func (open [n i32]) -> i32
  (let ([p (new-owned point [x n])]
        [b (new-owned envelope [payload p])])
    (split-owned (m b) ([payload child])
      (free! m)
      (let ([x (point.x child)])
        (release-empty! child)
        x))))
(func (inspect [b (@ box)]) -> i32
  (peek (item.auth (box.child b))))
(func (step! [b (@mut box)]) -> i32
  (let ([t (item.auth (box.child b))]) (touch! t)))
(func (read-one [p (@own item)]) -> i32
  ;; The scalar p shadows the original owner before loading auth.
  (split-owned (mem p) ([n p] [auth t])
    (if p (then (free! mem) (unwrap ticket t))
          (else (finish! t) (free! mem) 0))))
(func (shadow [n i32]) -> i32 (read-one (make (wrap ticket 42) n)))
(func (run [n i32]) -> i32
  (let ([p (make (wrap ticket n) (+ n 1))]
        [b (new-owned box [child p])]
        [u (inspect b)] [v (step! b)])
    (split-owned (outer b) ([child q])
      (free! outer)
      (split-owned (inner q) ([n count] [auth t])
        (free! inner)
        ;; Reuse the allocation before using either snapshot.
        (let ([r (make (wrap ticket 7) 99)])
          (+ count u v (combine t (take r))))))))
(expose "run" run)
(expose "open" open)
(expose "shadow" shadow)`));
  for (const n of [0, 42, -1, -2147483648, 2147483647]) {
    assert.equal(e.open(n), n);
    assert.equal(e.run(n), (2 * n + 73) | 0);
    assert.equal(e.shadow(n), n ? 42 : 0);
  }
  console.log('nested loans, split order and snapshots across reuse agree');
}

function diagnostics() {
  const entry = '(func (run) -> i32 42) (expose "run" run)';
  // Check the shared declarations before relying on any rejection.
  build(context + entry);
  let count = 0;
  function reject(decl, why = /S6005/) {
    build(context + decl + '\n' + entry, why);
    count++;
  }

  // Linear initializers consume exact, available locals, once, in order.
  for (const body of [
    '(new-owned item [auth 0] [n 0])',
    '(new-owned item [auth (wrap ticket 0)] [n 0])',
    '(let ([t (wrap ticket 1)]) (new-owned item [auth t] [n (peek t)]))',
    '(let ([t (wrap ticket 1)]) (new-owned item [auth t] [n (risk)]))',
    '(with-cleanup ([t (wrap ticket 1) finish!])' +
      ' (new-owned item [auth t] [n 0]))',
  ]) reject(`(func (bad) -> (@own item) ${body})`);
  reject(`(func (bad [t ticket]) -> (@own pair) (new-owned pair [a t] [b t]))`);
  reject(`(handle pass i32 (linear)) (func (bad [t pass]) -> (@own item)
    (new-owned item [auth t] [n 1]))`);

  // A projection lends. Even an exclusive borrower cannot replace it.
  for (const body of [
    '(set! (item.auth p) (wrap ticket 0))',
    '(finish! (item.auth p))',
    '(let ([t (item.auth p)]) (finish! t))',
    '(drop (hold (item.auth p) (touch! (item.auth p))))',
    '(split-owned (m p) ([auth t]) (free! m) (finish! t))',
  ]) reject(`(func (bad [p (@mut item)]) ${body})`);
  reject('(func (bad [p (@ item)]) -> i32 (touch! (item.auth p)))');
  reject(`(func (bad [b (@own box)]) -> i32
    (hold (item.auth (box.child b))
      (split-owned (m b) ([child p]) (close! p) (free! m) 0)))`);

  // Both direct and transitive structural release would lose a ticket.
  for (const body of [
    '(let ([q b]) (free! q))', '(with-owned ([q b]) (nop))',
    '(with-cleanup ([q b free!]) (nop))',
    '(split-owned (m b) () (free! m))',
    '(split-owned (m b) ([child p]) (free! m))',
  ]) reject(`(func (bad [b (@own box)]) ${body})`);
  reject('(func (bad [b (@own box)]) (free! b))', /S6005: .*box.*item\.auth/);
  reject('(func (bad [p (@own item)]) (free! p))');
  reject(`(func (bad)
    (split-owned (m (make (wrap ticket 1) 2)) ([auth t])
      (free! m) (finish! t)))`);
  reject(`(func (bad [p (@own item)])
    (with-cleanup ([q p close!])
      (split-owned (m q) ([auth t]) (free! m) (finish! t))))`);

  // Decomposition spends the original owner, creates one binding per
  // obligation and restricts the storage binding to a single release.
  const split = (body, fields = '[auth t]', effects = '') =>
    `(func (bad [p (@own item)]) ${effects}
      (split-owned (m p) (${fields}) ${body}))`;
  reject(`(func (bad [p (@own item)]) -> i32
    (let ([x (split-owned (m p) ([auth t]) (finish! t) (free! m))]) x))`,
    /x is given no value/);
  reject(split('(free! m)', '[n k]'), /S6005: .*item\.auth/);
  for (const fields of ['[auth t] [auth u]', '[auth t] [n t]', '[auth t] [n m]',
                        '[auth t] [absent k]', '[auth t] [n x] [n y]'])
    reject(split('(finish! t) (free! m)', fields));
  for (const body of [
    '(free! m)', '(finish! t)', '(finish! t) (free! m) (free! m)',
    '(finish! t) (finish! t) (free! m)',
    '(drop (item.n p)) (finish! t) (free! m)',
    '(drop (item.n m)) (finish! t) (free! m)',
    '(set! (item.n m) 1) (finish! t) (free! m)',
    '(let ([q m]) (finish! t) (free! q))',
    '(finish! t) (close! m)',
    '(with-cleanup ([s m free!]) (finish! t))',
    '(split-owned (s m) () (free! s)) (finish! t)',
    '(finish! t) (free! (begin m))',
    '(finish! t) (return)',
    '(free! m) (throw lost)',
    '(finish! t) (drop (risk)) (free! m)',
    '(when (peek t) (free! m)) (finish! t) (free! m)',
  ]) reject(split(body));
  reject(`(func (bad [p (@own item)])
    (block done (split-owned (m p) ([auth t]) (finish! t) (br done))))`);
  for (const effects of ['(effects write release)', '(effects read write)'])
    reject(split('(finish! t) (free! m)', '[auth t]', effects), /S6003/);

  reject('(macro (discard x) (free! x))' +
         ' (func (bad [p (@own box)]) (discard p))');
  reject('(layout saved [ref (@ ticket)])');
  reject('(buffer saved (@? ticket) 1)');
  for (const decl of [
    '(layout opt [x (@own? box)])',
    '(layout plain [x i32]) (layout mix [a ticket] [b (@own? plain)])',
    `(layout plain [x i32]) (layout maybe [a (@own? plain)])
     (func (bad [p (@own maybe)])
       (split-owned (m p) ([a a]) (free! a) (free! m)))`,
    '(layout subitem (sub item) [x i32])',
    '(layout copy [x item])', '(layout array [x ticket 2])',
    '(buffer rows item 2)', '(data fake item (row [auth 0] [n 0]))',
    '(func (bad) (with-frame (f) (let ([t (wrap ticket 1)])' +
      ' (drop (new f item [auth t] [n 0])))))',
    `(layout pkg (exists S) [get (fn [s (@ S)] (effects))]
       [bytes allocation-size] [auth ticket])`,
    `(layout pkg (exists S) [get (fn [s (@ S)] (effects))]
       [bytes allocation-size] [child (@own item)])`,
  ]) reject(decl, /S600[56]/);
  console.log(count, 'invalid linear fields, loans and decompositions refused');
}

function sessions() {
  // Changing a single field from i32 to ticket would invalidate a
  // release two levels up, even with unchanged offsets and Wasm types.
  for (const flags of [[], ['--chez']]) {
    const r = run(process.execPath, ['tools/repl.mjs', ...flags, '(checked)'], `
(handle ticket i32 (linear))
(layout item [auth i32])
(layout box [child (@own item)])
(func (release! [b (@own box)]) (free! b))
(layout item [auth ticket])
(func (run) -> i32
  (let ([p (new-owned item [auth 42])] [b (new-owned box [child p])])
    (release! b) 42))
(run)
`);
    const log = r.stdout + r.stderr;
    assert.equal(r.status, 0, log);
    assert.deepEqual(log.match(/^\d+$|S\d{4}:/gm), ['S6005:', '42'], log);
  }
  console.log('both REPLs recheck nested release and roll back invalid edits');
}

try {
  if (!args.includes('--diagnostics')) {
    example();
    forwarded();
    exits();
    snapshots();
  }
  if (!args.includes('--positive')) {
    diagnostics();
    sessions();
  }
} finally {
  cleanup();
}
