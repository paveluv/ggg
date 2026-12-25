// node tests/presence.mjs [compiler.wasm] after building the compiler.
// Hold guarded reads to the bytes of an explicit sure, including the
// null test. Check that a missing proof is diagnosed by both compilers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
// The ordinary and memory-checked suites can run concurrently.
const name = 'presence-' + process.pid;
const input = 'out/' + name + '.schwa';
const output = 'out/' + name + '.wasm';
const prefix = `(module (out ${name}))
(var saved (@? i32) none)
(func (clear!) (set! saved none))
(array row i32)
(layout cell [link (@? i32)])
(func (required [p (@ i32)]) -> i32 (^ p))
(tag (stop))
(macro (forget x) (set! x none))
`;

function build(source, reject = false) {
  writeFileSync(input, prefix + source + '\n');
  let first;
  for (const [exe, ...args] of [
    [process.execPath, 'tools/run.mjs', compiler, input, output],
    ['scheme', '--script', 'meta/build.ss', input, name],
  ]) {
    const run = spawnSync(exe, args, { encoding: 'utf8', timeout: 30000 });
    if (run.error) throw run.error;
    const why = source + '\n' + run.stdout + run.stderr;
    assert.equal(run.status, reject ? 1 : 0, why);
    if (reject) {
      assert.match(run.stdout + run.stderr, /\^: \(@\? i32\) may be none/, why);
      assert.ok(!existsSync(output), why);
    } else {
      const bytes = readFileSync(output);
      if (first) assert.deepEqual(bytes, first);
      first = bytes;
    }
  }
  return first;
}

function entry(name, forms) {
  return `(func (read-${name} [p (@? i32)] [q (@? i32)] [k i32]) -> i32
  ${forms})
(expose "${name}" read-${name})`;
}

const guard = '(unless p (return -1))';
const accepted = {
  trap: '(unless p (unreachable)) (^ p)',
  then: '(if p (^ p) -1)',
  other: '(if (not p) -1 (^ p))',
  clauses: '(cond [(not p) -1] [else (^ p)])',
  both: '(and p (> (^ p) 0))',
  either: '(or (not p) (> (^ p) 0))',
  join: '(if k (then (unless p (return -1))) (else (return -1))) (^ p)',
  call: `${guard} (clear!) (^ p)`,
  shadow: `${guard} (let ([p q]) (set! p none)) (^ p)`,
  fresh: `${guard} (set! p q) ${guard} (^ p)`,
  inline: '(guarded p)',
  constant: '(inline taken ((@? i32) 16))',
  equal: '(when (= none p) (return -1)) (^ p)',
  unequal: '(if (!= p none) (^ p) -1)',
  some: '(if-some (also p) (^ p) -1)',
  typed: '(if p (required p) -1)',
  load: '(if p (i32.load p) -1)',
  offset: '(if p (^ (+ p 0)) -1)',
  truth: '(if (and p (or 0 k)) (^ p) -1)',
  jumped: '(block out (br_if out p) (return -1)) (^ p)',
  fall: '(block out (br_if out (not p)) (return (^ p))) -1',
  caught: `${guard} (try (nop) (catch (stop) (return 0))) (^ p)`,
  query: `${guard} (drop (type-is? (begin (set! p none) 0) i32)) (^ p)`,
  types: `${guard} (if (type-is? p (@ i32)) (missing) (^ p))`,
  merged: `(if k (then ${guard}) (else (set! p q) ${guard})) (^ p)`,
  arms: `(case k [(0) ${guard}] [else (return -1)]) (^ p)`,
  erased: `(block out (drop (type-is? (br out) i32)) ${guard}) (^ p)`,
  retry: '(retry p 1)',
};
const moduleText = `(func (taken [p (@? i32)]) -> i32 (if p (^ p) -1))
(func inline (retry [p (@? i32)] [x i32]) -> i32
  ${guard} (set! x (^ p)) x)
(func inline (guarded [p (@? i32)]) -> i32
  ${guard} (^ p))\n` +
  Object.entries(accepted).map(([n, body]) => entry(n, body)).join('\n');
const explicit = build(moduleText
  .replaceAll('(^ p)', '(^ (sure p))')
  .replace('(required p)', '(required (sure p))')
  .replace('(i32.load p)', '(i32.load (sure p))')
  .replace('(+ p 0)', '(+ (sure p) 0)'));
const inferred = build(moduleText);
assert.deepEqual(inferred, explicit);

const e = new WebAssembly.Instance(new WebAssembly.Module(inferred)).exports;
const data = new DataView(e.memory.buffer);
data.setInt32(16, 7, true);
data.setInt32(20, -3, true);
const read = p => !p ? -1 : data.getInt32(p, true);
for (const p of [0, 16, 20]) {
  for (const q of [0, 16, 20]) {
    for (const k of [0, 1]) {
      if (p) assert.equal(e.trap(p, q, k), read(p));
      else assert.throws(() => e.trap(p, q, k), WebAssembly.RuntimeError);
      for (const n of ['then', 'other', 'clauses', 'call', 'shadow', 'inline',
                       'equal', 'unequal', 'some', 'typed', 'load', 'offset',
                       'jumped', 'fall', 'caught', 'query', 'types',
                       'erased', 'retry'])
        assert.equal(e[n](p, q, k), read(p), n);
      assert.equal(e.constant(p, q, k), 7);
      assert.equal(e.merged(p, q, k), read(k ? p : q));
      assert.equal(e.arms(p, q, k), k ? -1 : read(p));
      assert.equal(e.truth(p, q, k), k ? read(p) : -1);
      assert.equal(e.both(p, q, k), Number(read(p) > 0));
      assert.equal(e.either(p, q, k), Number(!p || read(p) > 0));
      assert.equal(e.join(p, q, k), k ? read(p) : -1);
      assert.equal(e.fresh(p, q, k), p ? read(q) : -1);
    }
  }
}

const rejected = [
  '(^ p)',
  '(if p 0 (^ p))',
  '(select (^ p) 0 p)',
  '(when p (nop)) (^ p)',
  '(drop (type-is? (begin (unless p (unreachable)) 0) i32)) (^ p)',
  `${guard} (set! p none) (^ p)`,
  `${guard} (forget p) (^ p)`,
  `${guard} (drop (local.tee p none)) (^ p)`,
  `${guard} (when k (set! p none)) (^ p)`,
  `${guard} (let ([p q]) (^ p))`,
  '(let ([a p]) (unless a (return -1)) (set! p none) (^ p))',
  '(set! saved p) (unless saved (return -1)) (clear!) (^ saved)',
  '(block out (br_if out k) (unless p (return -1))) (^ p)',
  `${guard} (loop top (drop (^ p)) (set! p none) (br_if top k)) 0`,
  `${guard} (try (set! p none) (throw stop) (catch (stop) (^ p)))`,
  `${guard} (let ([a (array.new_default row 1)])
    (array.copy a (begin (set! p none) 0) (begin (drop (^ p)) a) 0 1)) 0`,
  // A carried value runs before the condition, including on fallthrough.
  `${guard} (block out (br_if out (begin (set! p none) 3) (^ p)))`,
  `${guard} (block out
    (drop (br_if out (begin (set! p none) 3) 0)) (^ p))`,
  '(block out (br_if out (^ p) p))',
  '(if (and p (begin (set! p none) 1)) (^ p) 0)',
  '(if (or p k) (^ p) 0)',
  `${guard} (drop (and k (begin (set! p none) 1))) (^ p)`,
  `${guard} (set! (values p q) (values q p)) (^ p)`,
  `${guard} (set! (values p (^ p)) (values q 1)) 0`,
  `${guard} (case k [(0) (set! p none)]) (^ p)`,
  `${guard} (block x (br_table x x (begin (set! p none) 0))) (^ p)`,
  `${guard} (block x (try_table (catch stop x)
    (set! p none) (throw stop))) (^ p)`,
  '(let ([c ((@ cell) 16)]) (if (cell.link c) (^ (cell.link c)) 0))',
  '(unless p (return -1)) (set! p (begin (drop (^ p)) none)) (^ p)',
];
for (const body of rejected) build(entry('bad', body), true);
unlinkSync(input);

console.log(`${Object.keys(accepted).length} guarded reads match sure, ` +
            `${rejected.length} unsafe reads refused by both compilers`);
