// Shared by describe and the executable language card. Examples are
// bodies of () -> i32 functions or tests. Targets name tested builds. Effects
// describe the form itself, in addition to those of its operands.
const forms = new Map(), checkedForms = new Map();
export const descriptions = () => [...forms.values(), ...checkedForms.values()];
export const description = name => forms.get(name);
export const checkedDescription = name => checkedForms.get(name);
export const hostContract = 'The host may fill declared i32 buffers between ' +
  'calls. It must avoid memory access and reentry during a call. ' +
  'After a trap, discard the instance or use reviewed session recovery.';

function add(name, args, evaluation, example, expected, details = {}) {
  const params = args.map(arg => {
    const [name, mode = 'value', unit = null, type] =
      Array.isArray(arg) ? arg : [arg];
    return { name, mode, unit, ...(type && { type }) };
  });
  const parts = [name, ...params.map(p => p.name)];
  (details.checked ? checkedForms : forms).set(name, {
    name, signature: '(' + parts.join(' ') + ')', params, evaluation,
    mutations: 'None directly.', invalidation: 'None directly.',
    failure: 'Invalid operand types or arity fail at build time.',
    targets: ['wasm'], constraints: 'Subject to target and operand types.',
    example, expected, ...details,
  });
}

const once = 'Evaluate each operand once from left to right.';
const body = ['body ...', 'body'];
const test = ['test', 'value', 'truth'];
const yes = ['yes', 'branch'];
const no = ['no', 'branch'];
const key = ['key', 'constant'];
const clauses = ['clauses ...', 'syntax'];
const label = ['label', 'name'];
const values = ['values ...', 'value'];
const destination = ['destination', 'place'];
const type = ['type', 'type'];
const place = ['place', 'value', 'address'];
const cells = '(data cells i32 7 11)';
const exampleContext = `(layout item [kind i32])
(layout leaf (sub item) [x i32])
(layout stem (sub item) [y i32])
(sum-layout (item i) (item.kind i) [0 leaf] [1 stem])
(buffer leaves leaf 1)
(const tree ((@ item) leaves))`;
const assignment = {
  mutations: 'Writes the destination.',
  invalidation: 'Assigning a local ends its presence and index proofs.',
  failure: 'A read-only target fails to build. A memory access can trap.',
};
const staticTest = {
  failure: 'S3001 if the decision needs a runtime value.',
};
const snapshot = {
  invalidation: 'A read-only snapshot keeps its address across reassignment.',
};
const access = {
  failure: 'An invalid typed access can fail at build time or trap.',
  constraints: 'Dynamic addresses require separate bounds and lifetime checks.',
};

add('let', [['bindings', 'syntax'], body],
  'Initialize in order. Later bindings see earlier ones. Then run the body.',
  '(let ([n 2] [n (+ n 1)]) n)', 3, {
    mutations: 'Creates locals. Omitted numeric initializers mean zero.',
    failure: 'A non-null place needs an initializer.',
  });
add('begin', [body], 'Run forms in order and return the last result.',
  '(begin (drop 1) 7)', 7);
add('drop', ['value'], 'Evaluate once and discard the result.',
  '(begin (drop 9) 2)', 2);
add('values', [values], once, '(let ([(x y) (values 2 5)]) (- y x))', 3);
add('set!', [destination, 'value'],
  'Resolve the destination once, then evaluate the value once and store.',
  '(let ([n 0]) (set! n 4) n)', 4, assignment);
add('local.tee', [['local', 'name'], 'value'],
  'Evaluate once, assign and return the value.',
  '(let ([n 0]) (+ (local.tee n 3) n))', 6, assignment);
for (const name of ['inc!', 'dec!']) {
  add(name, [destination, ['delta', 'value', 'destination units']],
    'Resolve once, read, evaluate the delta once, then store. Default delta 1.',
    `(let ([n 3]) (${name} n (local.tee n 5)) n)`,
    name === 'inc!' ? 8 : -2, {
      ...assignment, signature: `(${name} destination [delta])`,
      mutations: 'Non-atomic update. A failed delta skips the store.',
    });
}

add('if', [test, yes, no],
  'Check both arms. Evaluate the test once and run only the chosen arm.',
  '(if 1 7 8)', 7, { signature: '(if test yes [no])' });
add('case', ['index', clauses],
  'Check all clauses. Evaluate the index once and run its clause or else.',
  '(case 2 [(1 2) 7] [else 0])', 7);
add('select', ['yes', 'no', test],
  'Evaluate both values and then the test, once each.',
  '(let ([n 0]) (select n (local.tee n 3) n))', 0);
add('cond', [clauses],
  'Test clauses in order until one holds. Run that body or the final else.',
  '(cond [(= 2 3) 1] [else 5])', 5);
add('when', [test, body], 'Test once. Run the body if true.',
  '(let ([n 0]) (when 1 (inc! n)) n)', 1);
add('unless', [test, body], 'Test once. Run the body if false.',
  '(let ([n 0]) (unless 0 (inc! n)) n)', 1);
add('static-if', [key, yes, no],
  'Decide at build time. Expand only the chosen arm.',
  '(static-if 1 7 (missing))', 7,
  { ...staticTest, signature: '(static-if key yes [no])' });
add('static-when', [key, body],
  'Expand the body only if the build-time test holds.',
  '(begin (static-when 0 (missing)) 7)', 7, staticTest);
add('static-case', [key, clauses],
  'Require constant keys. Expand only the selected clause.',
  '(static-case 2 [(2) 7] [else (missing)])', 7, staticTest);
add('block', [label, body], 'Run once until the end or a jump to the label.',
  '(block out (br out 9))', 9);
add('loop', [label, body], 'Repeat only on a jump back to this label.',
  '(let ([n 0]) (loop top (inc! n) (br_if top (< n 3))) n)', 3, {
    failure: 'A loop with no back edge is refused.',
  });
add('br', [label, values], 'Evaluate carried values in order, then jump.',
  '(block out (br out 7))', 7, {
    mutations: 'A jump back to a loop can reassign its named variables.',
    invalidation: 'Reassignment invalidates the corresponding local proofs.',
  });
add('br_if', [label, values, test],
  'Evaluate carried values once before the test. False leaves the values.',
  '(let ([n 7]) (block out (br_if out n (local.tee n 0))))', 7, {
    failure: 'An unknown target fails to build even if the test is false.',
  });
add('static-br_if', [label, values, key],
  'Always evaluate values once in order. Resolve the label only on true.',
  '(static-br_if absent 7 0)', 7, staticTest);
add('br_table', [['labels ...', 'name'], values, 'index'],
  'Evaluate values before the index. The final label is the default.',
  '(block out (br_table out 4 0))', 4);
add('return', [values], 'Evaluate once in order, then exit the function.',
  '(return 6)', 6);

add('for', [['i', 'binding'], 'start', 'end', 'step', body],
  'Read start, end and step once in order. The end is exclusive.',
  '(let ([n 0]) (for (i 0 6 2) (inc! n i)) n)', 6, {
    signature: '(for (i start end [step]) body ...)',
    mutations: 'The counter is read-only. Step defaults to 1.',
    failure: 'A constant zero step is rejected. A runtime zero traps on CPU.',
    constraints: 'A zero step in shader code exits the function.',
  });
add('while', [test, body], 'Test before every turn. Stop on false.',
  '(let ([n 0]) (while (< n 2) (inc! n)) n)', 2);
add('forever', [body], 'Repeat until a jump leaves the loop.',
  '(begin (forever (break)) 7)', 7);
add('break', [], 'Exit the innermost enclosing prelude loop.',
  '(begin (while 1 (break)) 7)', 7);
add('continue', [], 'Finish this turn, including any step, then test again.',
  '(let ([n 0]) (for (i 0 2) (when i (continue)) (inc! n)) n)', 1);
add('unroll', [['i', 'binding'], ['start', 'constant'], ['end', 'constant'],
               body], 'Substitute consecutive literals in source order.',
  '(let ([n 0]) (unroll (i 0 3) (inc! n i)) n)', 3, {
    signature: '(unroll (i start end) body ...)',
    failure: 'A single unroll permits at most 4,096 turns. Build limits apply.',
  });
add('one-of', ['subject', values],
  'Evaluate the subject once. Stop at the first equal value.',
  '(let ([n 0]) (one-of (local.tee n (+ 1 n)) 0 1))', 1);

const binding = ['name', 'binding'];
const kind = ['kind', 'type'];
const step = ['step', 'body'];
add('if-some', [binding, place, yes, no],
  'Evaluate once. Bind the non-null address in the true arm.',
  '(let ([p (@? i32) cells]) (if-some (s p) (then (^ s)) (else 0)))', 7,
  { ...snapshot, signature: '(if-some (name place) yes [no])',
    exampleContext: cells });
add('when-some', [binding, place, body],
  'Evaluate once and run the body with the snapshot if present.',
  '(let ([p (@? i32) cells]) (when-some (s p) (return (^ s))) 0)', 7,
  { ...snapshot, signature: '(when-some (name place) body ...)',
    exampleContext: cells });
add('some-or', [place, 'fallback'],
  'Evaluate once. Evaluate the fallback only for none.',
  '(let ([p (@? i32) none]) (^ (some-or p cells)))', 7,
  { exampleContext: cells });
add('each', [binding, place, ['count', 'value', 'elements'], body],
  'Evaluate the start and count once. Advance one element per turn.',
  '(let ([n 0]) (each (p cells 2) (inc! n (^ p))) n)', 18,
  { ...access, signature: '(each (name place count) body ...)',
    exampleContext: cells });
// Checked modules use an element proof and a captured view length.
// Keep the ordinary three-part walk and raw read examples separate.
const checked = {
  checked: true, exampleContext: '(buffer words i32 4)',
  constraints: 'Checked CPU module with unshared Wasm32 memory.',
};
const view = ['view', 'value', 'elements'];
const elements = name => [name, 'value', 'elements', 'i32'];
const index = elements('index');
const frozen = {
  ...checked,
  invalidation: 'Writing the index ends its bounds proof for later lookups. ' +
    'An element already captured keeps its position.',
};
add('checked', [], 'Select the checked subset for the module.',
  '(slice-len words)', 4, {
    ...checked, hostContract,
    failure: 'S4000 for unsupported operations or a declaration ' +
      'shadowing a checked operation.',
  });
add('with-saved', [['globals', 'syntax'], body],
  'Save numeric globals in order, then evaluate the body once.',
  '(with-saved (x) (set! x 42) x)', 42, {
    signature: '(with-saved (global ...) body ...)',
    exampleContext: '(var x i32 0)',
    mutations: 'Restore on every crossing, innermost first. Traps bypass it.',
    constraints: 'Use distinct mutable numeric globals from this library. ' +
      'Checked code requires read and write effects.',
    failure: 'S6002 for a local, duplicate or foreign target.',
  });
const frames = {
  ...checked, hostContract, exampleContext: '(layout point [x i32] [y i32])',
  constraints: 'Only the innermost region accepts allocations. Its name, ' +
    'objects and loans cannot escape.',
  invalidation: 'All allocations expire when the region ends.',
  failure: 'S6002 for an invalid region or escaping object. ' +
    'Allocation traps if the frame would exceed 64 KiB.',
};
add('with-frame', [binding, body],
  'Restore used storage on exit, including exceptions. Unused frames erase.',
  '(with-frame (r) (return 42))', 42, {
    ...frames, signature: '(with-frame (region) body ...)',
    mutations: 'Restore the frame mark. A Wasm trap bypasses cleanup.',
  });
add('frame-zeroed', ['region', 'i32', elements('count')],
  'Capture count once, allocate aligned storage and clear it.',
  '(with-frame (r) (slice-len (frame-zeroed r i32 5)))', 5, {
    ...frames, returns: '(mut (slice i32))',
    mutations: 'Advance the frame mark and zero count words.',
  });
add('new', ['region', 'layout', ['fields ...', 'body']],
  'Allocate one fixed record. Initialize each field once in source order.',
  `(with-frame (r)
  (let ([p (new r point [y 2] [x 40])]) (+ (point.x p) (point.y p))))`, 42, {
    ...frames, mutations: 'Advance the frame mark and write the fields.',
  });
const owners = {
  ...checked, hostContract, exampleContext: '(layout point [x i32])',
  constraints: 'Discharge each owner exactly once on each completing path.',
  failure: 'S6005 for invalid linear use. Traps bypass cleanup.',
};
add('new-owned', ['layout', ['fields ...', 'body']],
  'Allocate a record and fill its fields once in source order.',
  `(let ([p (new-owned point [x 40])])
  (shift! p 2)
  (with-owned ([s (new-owned segment [start p] [end none])])
    (if-some (q (segment.end s))
      (point.x q)
      (point.x (segment.start s)))))`,
  42, {
    ...owners, mutations: 'Allocate and write. Exhausting 64 KiB traps.',
    exampleContext: `(layout point [x i32])
(layout segment [start (@own point)] [end (@own? point)])
(func (shift! [p (@mut point)] [by i32]) (inc! (point.x p) by))`,
    invalidation:
      'Linear fields consume named owners or handles. Projections borrow.',
    returns: '(@own layout)',
  });
add('split-owned', [binding, ['fields', 'syntax'], body],
  'Consume one named owner. Snapshot fields in pattern order before the body.',
  `(let ([t (wrap ticket 40)]
      [p (new-owned item [auth t] [n 2])])
  (split-owned (mem p) ([auth key] [n count])
    (free! mem)
    (+ (unwrap ticket key) count)))`, 42, {
    ...owners,
    signature: '(split-owned (storage owner) ([field local] ...) body ...)',
    exampleContext: `(handle ticket i32 (linear))
(layout item [auth ticket] [n i32])`,
    constraints: 'Only the defining module or library may split an owner. ' +
      'Use an unborrowed owner without cleanup. Bind all linear fields ' +
      'once. Only free! may consume storage.',
    invalidation:
      'The original owner is spent. Each part must be settled or transferred.',
  });
add('free!', [['owner', 'consume']],
  'Release children in reverse field order, then the record. A split storage ' +
  'binding releases only its own allocation.',
  '(begin (free! (new-owned point [x 2])) 42)', 42, {
    ...owners, mutations: 'Return storage to the private heap.',
    constraints: 'A linear handle or consuming package at any depth ' +
      'requires explicit disposal.',
    invalidation: 'The owner or storage binding is spent.',
  });
add('with-owned', [binding, body],
  'Expand to with-cleanup with free! for each binding.',
  '(with-owned ([p (new-owned point [x 42])]) (point.x p))', 42, {
    ...owners, signature: '(with-owned ([name init] ...) body ...)',
    constraints: 'Each record must permit structural release with free!. ' +
      'Check structuralRelease and cleanupEffects on an imported type.',
    mutations: 'Free the scoped records in reverse order on exit.',
    invalidation: 'The loans end with the scope.',
  });
add('with-cleanup', [binding, body],
  'Acquire left to right. Consume in reverse order on exit.',
  `(with-cleanup ([t (wrap ticket 7) finish!])
  (record! t 42)
  (score t))`, 42, {
    ...owners, signature: '(with-cleanup ([name init dispose] ...) body ...)',
    exampleContext: `(handle ticket i32 (linear))
(buffer points i32 1)
(func (score [t (borrow ticket)]) -> i32 (^ (slice-at points 0)))
(func (record! [t (mut ticket)] [n i32])
  (let ([w (mut (slice i32)) points]) (set! (^ (slice-at w 0)) n)))
(func (finish! [t ticket]) (drop (unwrap ticket t)))`,
    constraints: 'Each cleanup must consume one value, return no result ' +
      'and have neither throw nor host effects.',
    mutations: 'Includes the effects of each cleanup.',
    invalidation: 'The scoped values cannot move or escape.',
  });
const packages = {
  ...owners,
  exampleContext: `(layout box (exists T)
  [get (fn [p (@ T)] -> i32 (effects read))]
  [bytes allocation-size])
(layout cell (sub box) [value i32])
(func (read-cell [p (@ cell)]) -> i32 (cell.value p))
(func (cell-42) -> (@own cell)
  (new-owned cell [get (function box.get read-cell)] [value 42]))
(func (box-42) -> (@own box) (pack box (cell-42)))`,
  constraints: 'Use an initialized record and sealed slots. Each unpack ' +
    'introduces a fresh receiver type.',
  failure: 'S6006 for a mismatched package or opening. S6005 for loan misuse.',
};
add('pack', ['prefix', 'implementation'],
  'Hide the concrete type. Move an owner or preserve a shared loan.',
  '(with-owned ([b (pack box (cell-42))]) (box.bytes b))', 12, {
    ...packages,
    invalidation: 'An owner is spent. A loan keeps its original lifetime.',
  });
add('unpack', [binding, body],
  'Borrow the named package once for the body.',
  '(with-owned ([b (box-42)]) (unpack (p b) (box.bytes p)))', 12, {
    ...packages, signature: '(unpack (receiver package) body ...)',
    invalidation: 'The receiver and its slots expire together.',
  });
add('unpack-owned', [binding, body],
  'Move the package into a fresh receiver and consume it through a slot.',
  `(let ([t (wrap ticket 42)]
      [j (pack job (new-owned item [finish (function job.finish settle)]
                                   [auth t]))])
  (unpack-owned (p j) (call (job.finish p) p)))`, 42, {
    ...packages, signature: '(unpack-owned (receiver package) body ...)',
    exampleContext: `(handle ticket i32 (linear))
(layout job (exists J)
  [finish (fn [p (@own J)] -> i32 (effects read write release))])
(layout item (sub job) [auth ticket])
(func (settle [p (@own item)]) -> i32
  (split-owned (m p) ([auth t]) (free! m) (unwrap ticket t)))`,
    constraints: 'Use a named owner. Call one matching @own slot exactly once.',
    invalidation: 'The package is spent. Its receiver and slots cannot escape.',
  });
add('call', ['slot', 'arguments ...'],
  'Read the slot first, then evaluate arguments from left to right.',
  `(with-frame (r)
  (let ([b (pack reader (new r number
             [get (function reader.get read-number)] [value 42]))])
    (unpack (p b) (call (reader.get p) p))))`, 42, {
    ...packages, mutations: 'Includes the declared effects of the slot.',
    exampleContext: `(layout reader (exists T)
  [get (fn [p (@ T)] -> i32 (effects read))])
(layout number (sub reader) [value i32])
(func (read-number [p (@ number)]) -> i32 (number.value p))`,
  });
const vectors = {
  ...checked, exampleContext: '', hostContract,
  constraints: 'Use an i32 vector owner, alias or parameter. Growth needs ' +
    'the allocating region on top. No structural changes under a view.',
  invalidation: 'A new view needs fresh bounds proofs.',
  failure: 'S6001 for competing access. S6002 for a lifetime violation.',
};
const vec = ['vector', 'owner'];
const scratch = code => `(with-frame (r)
  (let ([v (vec-of r i32)])
    ${code}))`;
add('vec-of', ['region', 'i32'],
  'Create an empty frame vector. A local alias shares its identity.',
  scratch('(vec-count v)'), 0, {
    ...vectors, mutations: 'Reserve and initialize a private header.',
    failure: 'S6002 outside the region. Insufficient frame space traps.',
  });
add('vec-count', [vec], 'Read the number of initialized elements.',
  scratch('(vec-append-one! v 9) (vec-count v)'), 1, {
    ...vectors,
    constraints: 'Under a shared whole-vector view this is its captured ' +
      'length. Use slice-len for an exclusive view or a subview.',
  });
add('vec-append-one!', [vec, 'value'],
  'Evaluate the value, reserve, write the word, then increase count.',
  scratch('(vec-append-one! v 42) (vec-pop! v)'), 42, {
    ...vectors, mutations: 'May relocate the data. Appends one i32.',
    failure: 'S6001 under a view. Insufficient space traps.',
  });
add('with-view', [binding, body],
  'Borrow the initialized prefix for reading until the body ends.',
  scratch(`(vec-append-one! v 12)
    (with-view (xs v) (^ (slice-at xs 0)))`), 12, {
    ...vectors, signature: '(with-view (name vector) body ...)',
  });
add('with-view!', [binding, body],
  'Lend the prefix exclusively. Elements can change within the body.',
  scratch(`(vec-append-one! v 2)
    (with-view! (xs v) (set! (^ (slice-at xs 0)) 7))
    (vec-pop! v)`), 7, {
    ...vectors, signature: '(with-view! (name vector) body ...)',
  });
const reserve = {
  ...vectors, mutations: 'May relocate the data. Keeps count and elements.',
};
add('vec-reserve!', [vec, elements('extra')],
  'Reserve space for additional elements. Trap on failure.',
  scratch('(vec-reserve! v 16) (vec-count v)'), 0, reserve);
add('vec-try-reserve!', [vec, elements('extra')],
  'Return 1 on success or 0 without changing the vector on failure.',
  scratch('(vec-try-reserve! v 8193)'), 0, reserve);
add('vec-pop!', [vec], 'Remove and return the last word. Empty traps.',
  scratch('(vec-append-one! v 3) (vec-pop! v)'), 3,
  { ...vectors, mutations: 'Decrease count by one.' });
add('vec-clear!', [vec], 'Forget all elements and retain the allocation.',
  scratch('(vec-append-one! v 3) (vec-clear! v) (vec-count v)'), 0,
  { ...vectors, mutations: 'Set count to zero.' });
add('no-checks', [body],
  'Run the body in order. Require no implicit guards and no opaque calls.',
  `(let ([i 2])
  (if (<u i (slice-len words))
      (no-checks (+ 1 (^ (slice-at words i))))
      0))`, 1, {
    ...checked,
    constraints: 'Checked code only. Explicit tests, traps and loop control ' +
      'remain. The assertion never suppresses a guard.',
    invalidation: 'An index proof applies to one view and the current ' +
      'index value. Writing the index ends the proof.',
    failure: 'S4002 if a compiler-inserted bounds, presence or validity ' +
      'check remains in the body or a call is opaque.',
  });
add('slice-prefix', [view, elements('n')],
  'Evaluate the view and then n once. Capture the first n elements.',
  '(slice-len (slice-prefix words 2))', 2, {
    ...checked, returns: 'subview with inherited permissions',
    failure: 'An out-of-range length traps. Impossible literals give S4001.',
  });
add('slice-sub', [view, elements('start'), elements('count')],
  'Evaluate view, start and count once in order. Capture that interval.',
  '(let ([xs (slice-sub words 1 3)]) (slice-len xs))', 3, {
    ...checked, returns: 'subview with inherited permissions',
    invalidation: 'The captured start and length stay fixed.',
    failure: 'Require start <=u len, then count <=u len - start. ' +
      'Impossible literals give S4001. A dynamic violation traps.',
  });
add('slice-at', [view, index],
  'Evaluate the view and index once in order. Reuse a proven bound.',
  '(let ([p (slice-at words 2)] [q p]) (^ q))', 0, {
    ...frozen, returns: '(@ i32)',
    constraints: 'Require index <u length for this view. An explicit test ' +
      'such as (<u i (slice-len xs)) can establish the bound.',
    failure: 'An impossible literal gives S4001. A dynamic miss traps.',
  });
add('slice-at?', [view, index],
  'Evaluate the view and index once in order. Return none on a miss.',
  '(let ([i -1]) (if-some (p (slice-at? words i)) (then (^ p)) (else 7)))',
  7, {
    ...frozen, returns: '(@? i32)',
    failure: 'An unsigned index outside the view yields none. ' +
      'An earlier trap while evaluating either operand still stops the call.',
  });
add('if-some', [binding, ['element', 'value', 'address', '(@? i32)'], yes, no],
  'Test once. Bind the element only in the successful arm.',
  '(let ([q (slice-at? words 1)]) (if-some (p q) (then (^ p)) (else 7)))',
  0, {
    ...checked, ...snapshot, signature: '(if-some (name element) yes [no])',
    failure: 'On none, run only the else arm if supplied. A dynamic ' +
      'presence test in no-checks gives S4002.',
  });
add('slice-len', [view], 'Evaluate once and return the captured element count.',
  '(slice-len words)', 4, { ...checked, returns: 'i32', unit: 'elements' });
add('each', [binding, view, body],
  'Visit in order. Continue advances once. Break ends just this walk.',
  `(let ([n 0])
  (each (p words)
    (inc! n)
    (when (= n 1) (continue))
    (break))
  n)`, 2,
  { ...checked, signature: '(each (name view) body ...)' });
add('set!', [destination, 'value'],
  'Resolve the destination once, then evaluate the value once and store.',
  `(let ([xs (mut (slice i32)) words])
  (set! (^ (slice-at xs 0)) 42)
  (first xs))`, 42, {
    ...checked, ...assignment,
    exampleContext: `(buffer words i32 4)
(func (first [xs (slice i32)]) -> i32 (^ (slice-at xs 0)))`,
    mutations: 'Update a writable local or an exclusive i32 element.',
    constraints: 'An immediate destination keeps its address through ' +
      'value evaluation. A named element keeps its own loan.',
    failure: 'S6001 for a shared element or competing loan. Bounds can trap.',
  });
add('^', [['element', 'value', 'address', '(@ i32)']],
  'Read one i32 through a proven element of a checked view.',
  '(let ([s 0]) (each (p words) (inc! s (+ 1 (^ p)))) s)', 4, {
    ...checked, returns: 'i32',
    failure: 'S4000 unless each, slice-at or a successful slice-at? match ' +
      'proves this element.',
  });

add('is?', [kind, place], 'Evaluate once and test the tag. None fails.',
  '(is? leaf tree)', 1, { exampleContext });
add('if-is', [binding, kind, place, yes, no],
  'Test the tag once. Bind a snapshot only in the matching arm.',
  '(if-is (v leaf tree) (then 7) (else 0))', 7,
  { ...snapshot, signature: '(if-is (name kind place) yes [no])',
    exampleContext });
add('when-is', [binding, kind, place, body],
  'Test the tag once. Bind a snapshot and run the body on a match.',
  '(begin (when-is (v leaf tree) (return 7)) 0)', 7,
  { ...snapshot, signature: '(when-is (name kind place) body ...)',
    exampleContext });
add('case-is', [place, clauses],
  'Evaluate once. Match the tag and run one clause with its snapshot.',
  '(case-is tree [(v leaf) 1] [(s stem) 2])', 1,
  { ...snapshot, exampleContext });
const nominal = {
  ...checked,
  exampleContext: `(handle texture i32)
(signature (visitor [t texture]) -> i32 (effects))
(func (read-id [t texture]) -> i32 (unwrap texture t))`,
};
const owner = {
  ...nominal, constraints: 'Only the library defining the handle may convert.',
  failure: 'S5004 for a conversion outside the defining library.',
};
add('wrap', [['type', 'name'], 'value'],
  'Give one i32 the declared handle type. The bits stay unchanged.',
  '(read-id (wrap texture 42))', 42, { ...owner, returns: 'handle' });
add('unwrap', [['type', 'name'], 'handle'],
  'Read the i32 representation. This consumes a linear handle.',
  '(unwrap texture (wrap texture 9))', 9, { ...owner, returns: 'i32' });
add('function', [['signature', 'name'], ['function', 'name']],
  'Check the target type and effects. Get a callback of this signature.',
  '(visitor (function visitor read-id) (wrap texture 42))', 42,
  { ...nominal, returns: 'callback of that signature' });

const sealed = {
  ...checked, ...snapshot,
  exampleContext: `(layout expr [kind i32])
(layout number (sub expr) [value i32])
(layout argument (sub expr) [index i32])
(sum-layout (expr e) (sealed expr.kind) [1 number] [2 argument])
(data literal number (row [value 42]))`,
};
add('case-is', [place, clauses],
  'Match a sealed value once. Add an else if it can be none.',
  `(let ([x (@ expr) literal])
  (case-is x [(n number) (number.value n)] [(a argument) 0]))`, 42,
  { ...sealed, failure: 'Cover every case or supply an else.' });
add('is?', [kind, place], 'Test the private tag. A missing place gives zero.',
  '(let ([x (@ expr) literal]) (is? number x))', 1, sealed);
for (const tagged of [false, true]) {
  const match = tagged ? 'v leaf p' : 'v p';
  const source = tagged ? '(@? item) tree' : '(@? i32) cells';
  const name = tagged ? 'while-is' : 'while-some';
  const args = tagged ? [binding, kind, place] : [binding, place];
  add(name, [...args, step, body],
    'Test before each turn. With a step, update the cursor after the body.',
    `(let ([p ${source}] [n 0]) (${name} (${match} none) (inc! n)) n)`, 1,
    { ...snapshot, exampleContext: tagged ? exampleContext : cells,
      signature:
        `(${name} (name ${tagged ? 'kind ' : ''}place [step]) body ...)`,
      mutations: 'A stepped walk updates its cursor variable.' });
}
add('@', [type], 'A typed address. Addition counts elements.',
  '(^ ((@ i32) cells))', 7, { exampleContext: cells });
add('@?', [type], 'A nullable address. Test for presence before a read.',
  '(if-some (p ((@? i32) cells)) (then (^ p)) (else 0))', 7,
  { exampleContext: cells });
add('^', [place], 'Evaluate the place once. Read one element.',
  '(^ (+ cells 1))', 11, { ...access, exampleContext: cells });
add('place-of', [['field-or-load', 'place']],
  'Compute the address once without loading the value.',
  '(^ (place-of (i32.load cells)))', 7, { exampleContext: cells });
const unsafe = {
  failure: 'Unchecked assertion. A false claim can allow invalid reads.',
};
add('sure', [place], 'Assume presence without a test. Prefer a local guard.',
  '(let ([p (@? i32) cells]) (^ (sure p)))', 7,
  { ...unsafe, exampleContext: cells });
add('sure-is', [kind, place],
  'Assume the tag without a test. Prefer a checked match.',
  '(leaf.x (sure-is leaf tree))', 0, { ...unsafe, exampleContext });
add('size-of', [['name', 'type or data']],
  'Return the size in bytes at build time.', '(size-of cells)', 8,
  { exampleContext: cells });
add('offset-of', [['field', 'name']],
  'Return the byte offset of a layout field at build time.',
  '(offset-of point.y)', 4, {
    exampleContext: '(layout point [x i32] [y i32])\n' +
      '(data corners point (row [y 10] [x 20]))',
    unit: 'bytes', failure: 'S5001 if the name is not a layout field.',
  });
const count = ['count', 'value', 'bytes'];
const bulk = {
  exampleContext: '(buffer dest i32 2)\n' + cells,
  mutations: 'Overwrites the destination bytes.',
  invalidation: 'Overlapping views can observe changed data.',
  failure: 'An out-of-memory-range access traps.',
  constraints: 'Requires Wasm bulk memory.',
};
add('memory.copy', [destination, 'source', count],
  'Evaluate in order once. Copy bytes, allowing overlap.',
  '(begin (memory.copy dest cells 8) (^ (+ dest 1)))', 11, bulk);
add('memory.fill', [destination, ['value', 'value', 'byte'], count],
  'Evaluate in order once. Fill bytes with the low byte of the value.',
  '(begin (memory.fill dest 1 1) (^ dest))', 1, bulk);

add('type-is?', [['form', 'syntax'], type],
  'Inspect the type without executing the form.',
  '(let ([n 0]) (drop (type-is? (local.tee n 3) i32)) n)', 0);
add('built-for?', [['target', 'name']],
  'Query the build target set at build time.', '(built-for? wasm)', 1,
  { constraints: 'In functions. Use wasm, wgsl, spirv, msl or checks.',
    targets: ['wasm', 'wgsl', 'spirv', 'msl'] });
for (const [name, what] of [
  ['shared-memory?', 'shared memory'], ['shading?', 'shader expansion'],
  ['interruptible?', 'interruptible code'],
]) {
  add(name, [], `Query ${what} at build time.`, `(${name})`, 0,
    { constraints: 'Only in function code.' });
}
add('static-assert', [key, ['message', 'syntax']],
  'Check a constant during the build.',
  '(begin (static-assert 1 "ok") 3)', 3, {
    failure: 'A false assertion in reachable code stops the build.',
  });
const inTest = {
  constraints: 'Only in (test name form ...). A passing test returns 0.',
};
add('check', [test], 'Test once and return a diagnostic on failure.',
  '(check 1)', 0, inTest);
add('check-near', ['x', 'y', 'epsilon'],
  'Check that the absolute difference is smaller than epsilon.',
  '(check-near 1.0 1.01 0.1)', 0, inTest);
for (const name of ['call', 'inline', 'return_call']) {
  const operation = { call: 'Make an out-of-line call.',
    inline: 'Expand the body at the call site.',
    return_call: 'Return the call result directly.' }[name];
  add(name, [['function', 'name'], values], once + ' ' + operation,
    `(${name} twice 4)`, 8, {
      exampleContext: '(func (twice [x i32]) -> i32 (* x 2))',
      mutations: 'Depends on the callee. Arguments are passed by value.',
      invalidation: 'The callee can mutate aliased storage.',
      failure: 'The call can propagate failures from the callee.',
    });
}

add('and', [values], 'Evaluate in order through the first false operand.',
  '(and 0 (unreachable))', 0);
add('or', [values], 'Evaluate in order through the first true operand.',
  '(or 1 (unreachable))', 1);
add('not', [test], 'Evaluate once. Return 1 for false and 0 for true.',
  '(not 0)', 1);
add('*', ['a', 'b'], once + ' A fractional literal quotient uses f64.',
  '(i32 (* 2 (/ 7 2)))', 7);
add('/', ['a', 'b'], once + ' Type an operand for machine division.',
  '(* 2 (/ (i32 7) 2))', 6, {
    failure: 'Integer division by zero or signed overflow traps.',
  });
for (const [name, expected] of Object.entries({
  '+': 9, '-': 5, '/u': 3, rem: 1, 'rem-u': 1,
  min: 2, max: 7, 'min-u': 2, 'max-u': 7,
  '=': 0, '!=': 1, '<': 0, '>': 1, '<=': 0, '>=': 1,
  '<u': 0, '>u': 1, '<=u': 0, '>=u': 1,
  'bit-and': 2, 'bit-or': 7, 'bit-xor': 5, shl: 28, shr: 1, 'shr-u': 1,
})) {
  const details = {};
  const args = ['a', 'b'];
  if (['+', '-'].includes(name)) {
    args[1] = ['b', 'value', 'elements for typed address arithmetic'];
  }
  if (['shl', 'shr', 'shr-u'].includes(name)) {
    args[1] = ['count', 'value', 'bits'];
  }
  if (['/u', 'rem', 'rem-u'].includes(name)) {
    details.failure = 'Machine integer division or remainder by zero traps.';
  }
  add(name, args, once, `(${name} (i32 7) 2)`, expected, details);
}
for (const [name, x, expected] of [
  ['abs', '-3.0', 3], ['sqrt', '9.0', 3], ['ceil', '3.7', 4],
  ['floor', '3.7', 3], ['nearest', '3.7', 4], ['trunc', '3.7', 3],
]) {
  add(name, ['x'], once, `(i32 (${name} (f32 ${x})))`, expected);
}
add('copysign', ['magnitude', 'sign'], once,
  '(i32 (copysign (f32 3) (f32 -1)))', -3);
for (const name of ['i32', 'i64', 'f32', 'f64', 'i64-u', 'f32-u']) {
  add(name, ['x'], 'Evaluate once and convert to the named scalar type.',
    `(i32 (${name} (i32 7)))`, 7);
}

const i32 = name => [name, 'value', null, 'i32'];
const address = ['address', 'value', 'address', '(@ i32)'];
const offset = ['offset', 'constant', 'bytes'];
const align = ['align', 'constant', 'bytes'];
add('i32.add', [i32('a'), i32('b')], once + ' Add modulo 2^32.',
  '(i32.add 7 2)', 9);
add('i32.div_s', [i32('a'), i32('b')],
  once + ' Divide signed integers towards zero.',
  '(i32.div_s -7 2)', -3, {
    failure: 'Division by zero or signed integer overflow traps.',
  });
add('i32.load', [offset, align, address],
  'Evaluate the address once and read four bytes at the byte offset.',
  '(i32.load offset=4 cells)', 11, {
    ...access, signature: '(i32.load [offset=n] [align=n] address)',
    exampleContext: cells,
  });
add('i32.store', [offset, align, address, i32('value')],
  'Evaluate the address once, then the value once. Store four bytes.',
  '(begin (i32.store cells 42) (^ cells))', 42, {
    ...access, signature: '(i32.store [offset=n] [align=n] address value)',
    mutations: 'Writes a 32-bit word to memory.',
    invalidation: 'Overlapping views can observe changed data.',
    exampleContext: cells,
  });

// The compiler provides the operand types of ordinary scalar and SIMD
// instructions. Use positive operands, including nonzero divisors.
// Contextual operations need their own examples and declarations.
export function numericExample(name, types) {
  if (!/^(?:[if]\d+(?:x\d+)?|v128)\./.test(name) ||
      /\.(load|store|atomic|const|shuffle)/.test(name) || !types.length ||
      types.some(t => !['i32', 'i64', 'f32', 'f64', 'v128'].includes(t))) {
    return null;
  }
  const args = types.map((t, i) =>
    '(' + (t === 'v128' ? 'i32x4.splat' : t) + (i ? ' 2)' : ' 6)'));
  if (/\.(extract|replace)_lane/.test(name)) args.unshift('0');
  return '(' + [name, ...args].join(' ') + ')';
}
