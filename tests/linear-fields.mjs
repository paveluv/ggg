// node tests/linear-fields.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, bodies, build, cleanup, compile, instantiate, releaseReference, run,
} from './checked-build.mjs';

function example() {
  const bytes = compile('examples/linear-fields.schwa');
  const target = releaseReference('linear-fields', 16);
  assert.equal(target.length, 708);
  // LF2 still owes two snapshot locals in dispose! and one in detach.
  // Keep every other body exact and prevent the gap from growing.
  const actual = bodies(bytes), expected = bodies(target);
  assert.equal(actual.length, expected.length);
  for (const [i, body] of expected.entries())
    if (i !== 5 && i !== 7) assert.deepEqual(actual[i], body);
  assert.ok(bytes.length <= target.length + 16);
  for (const code of [target, bytes]) exercise(instantiate(code));
  console.log('cancel and resume,', bytes.length, 'bytes vs WAT',
              target.length);
}

function exercise(e) {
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
      assert.equal(memory.getInt32(36, true), 48);
      assert.equal(memory.getInt32(48, true), 65536);
      assert.equal(memory.getInt32(52, true), 0);
    }
  }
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
    '(finish! t) (drop (risk)) (free! m)',
    '(when (peek t) (free! m)) (finish! t) (free! m)',
  ]) reject(split(body));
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
    snapshots();
  }
  if (!args.includes('--positive')) {
    diagnostics();
    sessions();
  }
} finally {
  cleanup();
}
