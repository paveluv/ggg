// node tests/linear-borrows.mjs [compiler.wasm] [--positive|--diagnostics]
import assert from 'node:assert/strict';
import {
  args, assemble, bodies, build, cleanup, compile, instantiate, run,
} from './checked-build.mjs';

const ticket = '(handle ticket i32 (linear))\n';

function parity() {
  const actual = build(ticket + `
(func (peek [x (borrow ticket)]) -> i32 1)
(func (step! [x (mut ticket)]) -> i32 (peek x))
(func (run [n i32]) -> i32
  (let ([t (wrap ticket n)])
    (+ (step! t) (unwrap ticket t))))
(expose "run" run)`);
  const ref = assemble('linear-borrows');
  assert.deepEqual(bodies(ref).map(b => b.length), [4, 6, 9]);
  assert.deepEqual(actual, ref);
  const e = instantiate(actual);
  for (const n of [0, -1, 42, -2147483648, 2147483647]) {
    assert.equal(e.run(n), (n + 1) | 0);
  }
  console.log('shared and exclusive handle loans match WAT,',
              ref.length, 'bytes');
}

const api = ticket + `
(handle pass i32 (linear))
(func (read [t (borrow ticket)]) -> i32 2)
(func (both [a (borrow ticket)] [b (borrow ticket)]) -> i32
  (+ (read a) (read b)))
(func (step! [t (mut ticket)]) -> i32 (both t t))
(func (again! [t (mut ticket)]) -> i32 (step! t))
(func (two! [a (mut ticket)] [b (mut ticket)]) -> i32
  (+ (again! a) (again! b)))
(func (mix! [a (mut ticket)] [b (borrow ticket)]) -> i32
  (+ (step! a) (read b)))
(func (hold [a (borrow ticket)] [v i32]) -> i32 (+ (read a) v))
(func (hold! [a (mut ticket)] [v i32]) -> i32 (+ (step! a) v))
(func (finish [a ticket]) -> i32 (unwrap ticket a))
(func (settle [a ticket]) (drop (finish a)))
(func (spend [a ticket] [v i32]) -> i32 (+ (finish a) v))
`;
const entry = expr => `(func (run [n i32]) -> i32
  (let ([t (wrap ticket n)])
    ${expr}))
(expose "run" run)`;

function loans() {
  const e = instantiate(build(api + entry(`
    (let ([s (both t t)]
          [u (wrap ticket n)]
          [v (two! t u)]
          [k (mix! t u)]
          [m (hold t (read t))])
      (+ s v k m (finish t) (finish u)))`)));
  // Equal payloads don't identify a loan. Two different issuances do.
  assert.equal(e.run(10), 42);
  const order = instantiate(compile('examples/linear-borrows.schwa'));
  for (const id of [0, -1, 42, -2147483648, 2147483647]) {
    for (const tax of [3, 0]) {
      assert.equal(order.checkout(id, 39, tax), 39 + tax);
      assert.equal(order['last-order'](), id);
    }
  }
  console.log('reborrows and scoped order cleanup agree');
}

function diagnostics() {
  // Keep every unused declaration valid before testing a bad connection.
  build(api + entry('(finish t)'));
  let count = 0;
  function reject(expr, decl = '', error = /S6005/) {
    build(api + decl + '\n' + entry(expr), error);
    count++;
  }
  for (const expr of [
    '(drop (two! t t)) (finish t)',
    '(drop (mix! t t)) (finish t)',
    '(drop (hold t (step! t))) (finish t)',
    '(drop (hold! t (read t))) (finish t)',
    '(hold t (finish t))',
    '(hold! t (finish t))',
    '(spend t (read t))',
    '(drop (finish t)) (read t)',
    '(let ([u t]) (+ (read t) (finish u)))',
    '(with-cleanup ([x t settle]) (finish x))',
    '(drop (read n)) (finish t)',
    '(drop (read (wrap ticket n))) (finish t)',
    '(let ([p (wrap pass n)]) (+ (read p) (unwrap pass p) (finish t)))',
  ]) reject(expr);
  // The same restrictions apply inside a borrower, even a dead one.
  for (const mode of ['borrow', 'mut']) {
    const head = `(bad [t (${mode} ticket)])`;
    for (const body of [
      '-> ticket t',
      '-> i32 (unwrap ticket t)',
      '-> i32 (finish t)',
      '-> i32 (let ([u t]) (finish u))',
      '(set! t (wrap ticket 7))',
      '(with-cleanup ([u t settle]) (nop))',
    ]) reject('(finish t)', `(func ${head} ${body})`);
    reject('(with-cleanup ([u t bad]) (read u))', `(func ${head} (nop))`);
    reject('(finish t)', `(layout box [x (${mode} ticket)])`);
    reject('(finish t)', `(buffer stored (${mode} ticket) 1)`);
    for (const decl of [
      `(func ${head} -> (${mode} ticket) t)`,
      `(func inline ${head} (nop))`,
      `(func ${head} (nop)) (expose "bad" bad)`,
      `(signature ${head} (effects))`,
      `(host-func ${head} (effects host) "env" "bad")`,
      `(tag ${head})`,
    ]) reject('(finish t)', decl, /S4000/);
  }
  reject('(finish t)', '(func (bad [t (borrow ticket)]) -> i32 (step! t))');
  for (const ty of ['(borrow i32)', '(mut i32)', '(@mut ticket)',
                    '(@own ticket)', '(own point)', '(mut (@ point))']) {
    reject('(finish t)', `(layout point [x i32])
(func (bad [p ${ty}]) (nop))`, /S4000/);
  }
  reject('(finish t)', `(layout point [x i32])
(layout parent [child (own? point)])`, /S4000|S6005|field's type/);
  console.log(count, 'invalid loans and obsolete spellings rejected');
}

function sessions() {
  // The machine signature is i32 -> i32 throughout. Changing permissions
  // must still invalidate a shared caller and restore the prior function.
  for (const flags of [[], ['--chez']]) {
    const r = run(process.execPath,
      ['tools/repl.mjs', ...flags, '(checked)'], ticket + `
(func (peek [x (borrow ticket)]) -> i32 2)
(func (view [x (borrow ticket)]) -> i32 (peek x))
(func (run) -> i32
  (let ([t (wrap ticket 40)]) (+ (view t) (unwrap ticket t))))
(run)
(func (peek [x (mut ticket)]) -> i32 9)
(run)
(func (peek [x ticket]) -> i32 (unwrap ticket x))
(run)
(func (peek [x (borrow ticket)]) -> i32 3)
(run)
`);
    const log = r.stdout + r.stderr;
    assert.equal(r.status, 0, log);
    assert.deepEqual(log.match(/^\d+$|S\d{4}:/gm),
                     ['42', 'S6005:', '42', 'S6005:', '42', '43'], log);
  }
  console.log('both REPLs preserve prior borrowers across invalid edits');
}

try {
  if (!args.includes('--diagnostics')) {
    parity();
    loans();
  }
  if (!args.includes('--positive')) {
    diagnostics();
    sessions();
  }
} finally {
  cleanup();
}
