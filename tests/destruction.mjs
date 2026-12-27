// node tests/destruction.mjs [compiler.wasm]
// Tap the real private allocator in a separate build. The normal build
// uses the untouched runtime. Compare the two compilers in each mode.
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  args, build, cleanup, dir, instantiate, run,
} from './checked-build.mjs';

const sample = `
(layout item (exists T)
  [get (fn [s (@ T)] -> i32 (effects read))]
  [bytes allocation-size])
(layout small (sub item) [id i32])
(layout large (sub item) [id i32] [extra i32])
(func (small-id [p (@ small)]) -> i32 (small.id p))
(func (large-id [p (@ large)]) -> i32 (large.id p))
(layout pair [left (@own item)] [right (@own? item)])
(layout packet [a (@own pair)] [b (@own pair)])
(layout group (exists Q)
  [get (fn [p (@ Q)] -> i32 (effects read))]
  [x (@own packet)] [y (@own packet)] [bytes allocation-size])
(layout bundle (sub group) [n i32])
(func (bundle-id [p (@ bundle)]) -> i32 (bundle.n p))
(tag (lost [why i32]))

(func (make-pair [both i32]) -> (@own pair)
  (let ([l (pack item (new-owned small
             [get (function item.get small-id)] [id 1]))])
    (if both
        (let ([r (pack item (new-owned large
                   [get (function item.get large-id)] [id 2] [extra 3]))])
          (new-owned pair [right r] [left l]))
        (new-owned pair [right none] [left l]))))

(func (make-packet) -> (@own packet)
  (let ([a (make-pair 1)] [b (make-pair 0)])
    (new-owned packet [b b] [a a])))

(func (make-bundle) -> (@own bundle)
  (let ([x (make-packet)] [y (make-packet)])
    (new-owned bundle [x x] [y y]
      [get (function group.get bundle-id)] [n 42])))

(func (later [n i32]) -> (@own pair)
  (when (= n 3) (throw lost n))
  (make-pair 1))

(func (fail [n i32]) -> i32 (throw lost n))
(func (test [n i32]) -> i32
  (try
    (block done
      (with-owned ([p (make-bundle)] [q (later n)])
        (when (= n 1) (return 1))
        (when (= n 2) (throw lost n))
        (when (= n 4) (br done n))
        (when (= n 5) (return (fail n)))
        0))
    (catch (lost k) k)))

(func (direct) (free! (make-pair 1)))
(func (shared) (free! (make-bundle)))
(func (hidden) (free! (pack group (make-bundle))))
(expose "hidden" hidden)
(expose "test" test)
(expose "direct" direct)
(expose "shared" shared)`;

// The two probes see exact sizes, before the heap rounds them to eight.
// Neither callback touches the instance's memory or invokes its code.
function tracedBuild() {
  cpSync('meta', dir + '/meta', { recursive: true });
  const runtime = dir + '/meta/checked-runtime.schwa';
  let source = readFileSync(runtime, 'utf8');
  source = source.replace('(return (+ (i32 b) left))',
                          '(return (got (+ (i32 b) left) bytes))')
    .replace('(func (owned-free! [p i32] [bytes i32])',
             '$&\n  (gave p bytes)');
  writeFileSync(runtime, source + `
(host-func (got [p i32] [n i32]) -> i32 "trace" "got")
(host-func (gave [p i32] [n i32]) "trace" "gave")
`);
  const cwd = process.cwd();
  const runner = resolve('tools/run.mjs');
  const compiler = resolve(args.find(a => !a.startsWith('--')) ??
                           'out/schwac.wasm');
  try {
    process.chdir(dir);
    writeFileSync('sample.schwa', '(module (sample) (checked))\n' + sample);
    const self = run(process.execPath, [runner, compiler, 'sample.schwa',
                                        'sample.wasm']);
    assert.equal(self.status, 0, self.stdout + self.stderr);
    const chez = run('scheme', ['--script', 'meta/build.ss', 'sample.schwa']);
    assert.equal(chez.status, 0, chez.stdout + chez.stderr);
    const bytes = readFileSync('sample.wasm');
    assert.deepEqual(bytes, readFileSync('out/sample.wasm'));
    return bytes;
  } finally {
    process.chdir(cwd);
  }
}

// Allocation numbers start at zero in each test. Initializers intentionally
// order right before left, and b before a. Destruction must follow reverse
// declaration order at every level, skip none and release the parent last.
const pairSizes = [12, 16, 8], pairOrder = [1, 0, 2];
const packetSizes = [...pairSizes, 12, 8, 8];
const packetOrder = [3, 4, ...pairOrder, 5];
const sizes = [...packetSizes, ...packetSizes, 20];
const order = [...packetOrder.map(i => i + 6), ...packetOrder, 12];

function exercise(e, check) {
  e.direct();
  check(pairSizes, pairOrder);
  // Same concrete extent through the statically typed and erased
  // helpers. The latter has a 16-byte prefix and must read the size.
  e.shared();
  check(sizes, order);
  e.hidden();
  check(sizes, order);
  for (let n = 0; n < 6; n++) {
    assert.equal(e.test(n), n);
    if (n === 3) check(sizes, order);
    else check([...sizes, ...pairSizes], [14, 13, 15, ...order]);
  }
}

try {
  // Only the generated helper reads the fields. Omitting this edge
  // from the effect graph would make the incorrect bound pass.
  build(sample + `
(func (forget [b (@own bundle)]) (effects write release) (free! b))`,
        /S6003: .*read/);
  const ordinary = instantiate(build(sample));
  const allocations = [], releases = [];
  const trace = {
    got(p, n) {
      allocations.push([p, n]);
      return p;
    },
    gave(p, n) { releases.push([p, n]); },
  };
  const mod = new WebAssembly.Module(tracedBuild());
  const traced = new WebAssembly.Instance(mod, { trace }).exports;
  function check(expectedSizes, expectedOrder) {
    assert.deepEqual(allocations.map(a => a[1]), expectedSizes);
    assert.equal(new Set(allocations.map(a => a[0])).size, allocations.length);
    assert.deepEqual(releases, expectedOrder.map(i => allocations[i]));
    allocations.length = releases.length = 0;
  }
  for (let i = 0; i < 256; i++) {
    exercise(ordinary, () => {});
    exercise(traced, check);
  }
  console.log('release identities, extents and order agree on all six paths');
} finally {
  cleanup();
}
