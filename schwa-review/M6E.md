# M6E. Existential records and ownership

**M6E1 and M6E2 implemented.** The [linear example](../examples/linear.schwa)
uses linear handles, owned records and explicit scoped cleanup.
[Streams](../examples/streams.schwa) and a
[predicate](../examples/predicate.schwa) use existential records.
Finalization and owned fields remain proposals. This document supersedes
the stream-specific plan in section 6E of the Schwa review.

**Hide the type of the record whose address we already have.** Schwa
already lays out `(sub stream)` with the entire `stream` prefix at
offset zero. A pointer to the allocation, a pointer to its prefix and
the callback's receiver all have the same bits. A field containing
another pointer to the object would encode the same information twice.

## M6E1. Linear values and explicit cleanup

A linear value carries one obligation. Every path that completes
must transfer it to a new owner, return it, or consume it. A plain
`let` has no implicit destructor. A borrow permits access without
transferring that obligation. A cleanup scope transfers it at the
binding, before anything else in the scope can run.

### Two kinds of obligation

```scheme
(module (examples linear) (checked))

(handle voucher i32 (linear))
(layout account [balance i32])

(func (redeem! [a (mut (@ account))] [v voucher])
  (let ([credit (unwrap voucher v)])
    (set! (account.balance a) (+ (account.balance a) credit))))

(func (deposit [balance i32] [amount i32]) -> i32
  (with-owned ([a (new-owned account [balance balance])])
    (let ([v (wrap voucher amount)])
      (redeem! a v))
    (account.balance a)))

(expose "deposit" deposit)
```

[Run this example](../examples/linear.schwa). `deposit(39, 3)` returns
42. The account occupies one heap allocation. The voucher travels in
one integer. Nothing is allocated to track its existence.

- `(own T)` is a completely initialized, nonzero address. An internal
  function can take or return it. Pass a named owner to `(@ T)` for
  reading or `(mut (@ T))` for exclusive access. The compiler checks
  the exact layout and the remaining arguments under those loans.
  The owner becomes available again after the call.
- `(handle ticket i32 (linear))` makes `ticket` itself linear. In the
  defining module `wrap` issues one ticket and `unwrap` consumes it.
  Both erase. A plain handle stays copyable. The issuer is trusted
  to choose payloads. Two issuances of the same integer create two
  obligations. The language cannot establish the uniqueness or
  external validity of that integer.
- Ordinary direct parameters and results, lexical bindings, `begin`
  and `if` can transfer ownership. The source binding becomes spent.
  Ownership cannot be hidden in a constant, field, buffer, type
  alias, exception payload, callback signature, host ABI or export.
  Keep resources out of `return_call` signatures in this gate.

For a protocol with several possible outcomes, keep the decision
visible. Both branches below consume the same ticket. Removing
either action is an error, even if the condition is constant.

```scheme
(handle ticket i32 (linear))

(func (commit [t ticket]) -> i32 (+ (unwrap ticket t) 1))
(func (cancel [t ticket]) -> i32 (- 0 (unwrap ticket t)))

(func (decide [n i32] [ok i32]) -> i32
  (let ([t (wrap ticket n)])
    (if ok (commit t) (cancel t))))
```

### One cleanup construct

```scheme
(func (finish! [t ticket]) (drop (unwrap ticket t)))

(func (example [n i32]) -> i32
  (with-cleanup ([a (new-owned account [balance n]) free!]
                 [t (wrap ticket n) finish!])
    (account.balance a)))
```

Each binding names the acquisition and the consuming action.
`with-cleanup` accepts any supported linear type. A user action is
a direct checked procedure taking exactly that type by ownership
and returning nothing. M6D follows its calls, rejects `throw` and
`host` effects, checks ambient loans and attributes the remaining
effects to the caller. A replacement must preserve those conditions
through all callers. A custom procedure on an owner must discharge
the owner itself. There is no second automatic free.

`free!` is the built-in consuming operation on `(own T)`. It also
works as an ordinary expression, `(free! a)`. The checked compiler
chooses the private release helper, supplies the pointer and the
exact static size of `T` and records `write release`. Source cannot
choose an allocator, pass a byte count or manufacture the pointer.
`with-owned` is entirely a [prelude macro](../meta/prelude.schwa).

```scheme
(macro (with-owned ([name init] ...) body ...)
  (with-cleanup ([name init free!] ...) body ...))
```

Inside a scope, records are exclusively borrowed. A registered
ticket is an opaque scope guard until cleanup. The body cannot
consume, return or reassign either binding. Returning a separate
linear value is fine. There is no general handle borrowing API yet.

### Control and effects

1. Evaluate acquisitions once, left to right. Register each
   successful result before starting the next expression. A failed
   second acquisition unwinds the first. No cleanup is installed for
   an acquisition that never returned.
2. Evaluate the outgoing value first. Run every crossed cleanup in
   reverse order on fallthrough, return, jump or Schwa exception.
   Use the existing frame exit machinery. Guard a body that can
   throw or call user code, since an edit can change a callee.
   A simple body needs no handler. Cleanup emits direct calls with
   no runtime stack of actions, registration flags or second pointer.
3. Check both `if` arms from the same binding state. Compare only
   continuing paths at the join, including the implicit empty else.
   In the pilot, loops, blocks, handlers, short-circuit forms and
   matches preserve incoming manual obligations. Consume values
   created inside before crossing their boundary.
4. No unprotected obligation may be stranded by an exit. This
   includes the interval between evaluating a consuming argument
   and actually entering its callee, and the interval between
   allocation and completion of every field. For example,
   `(use p (risk n))` fails if `use` consumes `p` and `risk` might
   throw. Compute the risky operand before acquiring `p`, or use a
   scope and change the callee to borrow. M6D conservatively counts
   locally caught throws. `S6005` reports invalid linear use.
5. Wasm traps and divergence have no cleanup guarantee. Discard a
   trapped instance unless its embedding provides reviewed recovery.
   The checked REPL can reset both private stores after the entire
   stack unwinds because their addresses cannot escape. It does
   not replay protocol actions or undo earlier writes.

### Storage and measured cost

The [private heap](../meta/checked-runtime.schwa) is independent of
the frame arena. It uses a 64 KiB unshared buffer with eight-byte
alignment, first fit and adjacent free block coalescing. Free blocks
store their links in the unused space. Live allocations have no
headers. Out of space or no contiguous fit traps. Allocation and
release can scan the free list. The representation guarantee says
nothing about a different allocator's speed.

Start with positive-size unsealed records with numeric or ordinary
nominal fields. Use the M5 row plan and fill all fields exactly once,
in source order. Never publish a partial object. `new-owned` records
`alloc write`. Frame places cannot be promoted to owners. Heap
records have no pointer fields, nested owners or hidden finalizers
in M6E1.

The [linear suite](../tests/linear.mjs) checks the complete 99-byte
[ticket module](../tests/reference-linear.wat) and the 39-byte
[heap caller](../tests/reference-owned.wat) against hand-written WAT.
The latter fixes the allocator ABI with stubs and compares the caller
only. The prelude and explicit versions have identical bytes across
multiple acquisitions, early exits and exceptions. The suite also
logs user cleanup order. [Session tests](../tests/linear-session.mjs)
exercise replacement, rollback and heap exhaustion.

## M6E2. Existential surface

The [checked stream](../examples/streams.schwa) has two operations
and two concrete layouts. The 20-byte counter and 28-byte stepper
share the same dispatchers. Here is the counter path.

```scheme
(layout stream
  (exists S)
  [turn   (fn [s (mut (@ S))] -> i32 (effects read write))]
  [rewind (fn [s (mut (@ S))] (effects read write))]
  [bytes allocation-size]
  [who allocation-source])

(layout counter (sub stream) [value i32])

(func (tick [c (mut (@ counter))]) -> i32
  (inc! (counter.value c))
  (counter.value c))

(func (reset-counter! [c (mut (@ counter))])
  (set! (counter.value c) 0))

(func (make-counter [n i32]) -> (own stream)
  (let ([c (new-owned counter
             [turn (function stream.turn tick)]
             [rewind (function stream.rewind reset-counter!)]
             [value n])])
    (pack stream c)))

(func (stream-turn! [s (mut (@ stream))]) -> i32
  (unpack (p s) (call (stream.turn p) p)))

(func (stream-rewind! [s (mut (@ stream))])
  (unpack (p s) (call (stream.rewind p) p)))

(func (run) -> i32
  (with-owned ([s (make-counter 40)])
    (let ([a (stream-turn! s)] [b (stream-turn! s)])
      (+ a b))))
```

`run` returns 83. The same allocation holds 40, then 41, then 42.
`rewind` is an ordinary operation. Cleanup returns the exact
allocation to the private heap. It never calls `rewind`.

### What is hidden

`(exists S)` binds a type name in the fields of this layout.
Its range is complete concrete layouts with this prefix. In
`new-owned counter`, every occurrence of `S` means `counter`.
The builder checks both callbacks at that type. A callback with the
right Wasm ABI and the wrong concrete receiver is an error.

The package type means, schematically,

```text
(own stream)  ≅  ∃S extending stream. own S
```

Here `S` already contains the two callback slots and the common
fields. There is no separate pair of a header and a receiver.
`(exists S)` contributes zero bytes. There is no source field `self`.

- A field of type `fn` introduces a nominal signature named by its
  qualified field, such as `stream.turn`. `function` checks the exact
  argument types, result and M6D upper bound for that slot. The
  initializer supplies the concrete type. Slots stay sealed in the
  concrete layout, after packing and through all aliases. Different
  slots remain distinct even with identical Wasm signatures.
- `(pack stream c)` consumes one completely initialized concrete
  owner. The compiler checks the prefix and hides the concrete type.
  It writes no field. All initialization happened in `new-owned`.
  No implicit widening of a writable slot or copying the prefix.
- `(unpack (p s) body ...)` borrows the named package `s` once.
  Bind a computed owner with `with-owned` or `let` first.
  It gives `p` a fresh abstract type `K` with the stream prefix and
  the permissions of the borrow. The result can be a scalar. No
  value mentioning `K` or carrying the loan may leave this scope.
  Unpacking does not test which concrete implementation is present.
- `(call (stream.turn p) p)` extends `call` to a typed callback
  expression. The signature comes from the field. Within this
  opening the callback requires a mutable borrow of `K`, precisely
  what `p` provides. Reading a slot does not keep a competing loan
  of the entire receiver alive through the call. The callback is a
  scoped index whose type retains this opening's identity.
- `(@ T)` is a shared borrow here. `(mut (@ T))` is exclusive.
  Passing an owner to a borrowing parameter reborrows it for the
  call. Mutating a concrete payload is allowed under an exclusive
  borrow. Writing the protected prefix, escaping the receiver and
  consuming a borrowed owner are forbidden.

Two simultaneous openings introduce
distinct abstract types, even if both concrete records happen to be
counters. This example assumes distinct owners `a` and `b`.

```scheme
(unpack (x a)
  (unpack (y b)
    (call (stream.turn x) y)))  ; error, expected x's receiver
```

`S6006` reports that the receiver must come from the same `unpack`
as the callback. Use `x` here or select `(stream.turn y)`. The
checker identifies the opening by the loan it created. A local
`let` can snapshot the slot without losing that identity. `S6005`
covers competing loans, and `S6003` covers false effect bounds.

Both layout kinds allow numeric fields and non-linear handles. Each
prefix requires at least one callback and exactly one size and source
field. Those words are readable and sealed. Implementations must be
direct sublayouts and heap allocated. Each callback takes one or more
witness borrows, optionally interleaved with numeric parameters, and
returns a number or no value. Only shared loans can be repeated in
a call. All prefix fields stay immutable through either spelling.

### Reuse outside streams

The [predicate](../examples/predicate.schwa) captures a read-only limit.
The receiver argument is explicit. Its position is ordinary
signature information. There is no special method invocation rule.

```scheme
(layout predicate
  (exists E)
  [test (fn [x i32] [env (@ E)] -> i32 (effects read))]
  [bytes allocation-size]
  [who allocation-source])

(layout threshold (sub predicate) [limit i32])

(func (above [x i32] [env (@ threshold)]) -> i32
  (> x (threshold.limit env)))

(func (make-above [n i32]) -> (own predicate)
  (pack predicate
    (new-owned threshold
      [test (function predicate.test above)]
      [limit n])))

(func (accepts? [f (@ predicate)] [x i32]) -> i32
  (unpack (p f)
    (call (predicate.test p) x p)))
```

Streams, iterators and closures can share these rules. The first
version admits one hidden concrete record type per prefix. It places
the hidden type only behind borrows in callback signatures. Arbitrary
by-value fields of unknown size and first-class type objects are
outside M6E2. Ordinary layouts keep their existing rules.

## M6E3. Composing owners and destroying packages

*Proposed additions.* This extends the working stream above with
a compiler-only finalizer and an optional owned layer.

```scheme
(layout stream
  (exists S)
  (on-free ending)
  [turn   (fn [s (mut (@ S))] -> i32 (effects read write))]
  [ending (fn [s (mut (@ S))] (effects read write))]
  [bytes  allocation-size]
  [below  (own? stream)]
  [who    allocation-source])

(layout counter (sub stream) [value i32])

(func (tick [c (mut (@ counter))]) -> i32
  (inc! (counter.value c))
  (counter.value c))

(func (end-counter [c (mut (@ counter))])
  (set! (counter.value c) 0))

(func (make-counter [n i32]) -> (own stream)
  (let ([c (new-owned counter
             [turn (function stream.turn tick)]
             [ending (function stream.ending end-counter)]
             [below none]
             [value n])])
    (pack stream c)))

(func (stream-turn! [s (mut (@ stream))]) -> i32
  (unpack (p s)
    (call (stream.turn p) p)))

(func (run) -> i32
  (with-owned ([s (make-counter 40)])
    (let ([a (stream-turn! s)]
          [b (stream-turn! s)])
      (+ a b))))
```

Four operations have distinct permissions.

| Operation | Takes | Result | Runtime work |
|---|---|---|---|
| `new-owned counter` | Initializers | `(own counter)` | Allocate and fill |
| `pack stream c` | Concrete owner | `(own stream)` | None |
| `unpack (p s)` | Borrow | Body result | Body only |
| `free! s` | Owner | No value | Cleanup and release |

The same linear obligation passes through a pack into the package.
The owner of a parent is responsible for every owned child.
The proposed `(own? T)` uses the existing zero representation of `none`. A live
owner is a single nonzero Wasm32 address. A frame allocation or
borrowed pointer can never be promoted into an owner.

### Construction and moves

- Start with a reviewed, unshared, individually freed heap. Keep its
  lifetime longer than every owner. `new-owned` uses that heap. An
  allocation failure traps. The trusted allocator supplies fresh
  aligned storage of exactly the required usable extent. No new
  import or allocator is silently trusted by enabling `(exists S)`.
- Use the M5 initialization plan. Evaluate explicit fields once in
  source order, check them against the complete layout and prevent
  observation of a partially built value. M6E3 will accept an
  owner field only from `none` or a distinct, available owner local.
  Require a nonthrowing construction path for ownership transfers.
  Verify all moves before publishing anything. Check collisions
  with loans throughout argument and initializer evaluation.
- `allocation-size` and `allocation-source` name explicit, sealed,
  one-word fields. The compiler fills them with the exact size and
  allocator of this allocation. The allocator is a property of the
  allocation, even when many allocations share one concrete type.
  Reuse existing fields at their declared offsets. Do not silently
  append a header. The first dynamically freed prefix requires these
  fields. A future fixed-allocator specialization could omit a field
  if its value is statically known to the generic destructor.
- `(own? stream)` in `below` transfers ownership into the fresh
  allocation. Its owner may itself have an owned lower layer.
  Only fresh parents can acquire children and each child moves
  once. This yields an acyclic forest without a runtime cycle
  check. M6E3 will forbid replacing an owned field. Accessing
  a child through a borrow lends access for at most the parent's
  loan. A parent cannot move or be freed with a live child loan.
- Track availability by M1 binding identity. Renaming an owner
  transfers it. A later use requires availability on every reaching
  path. A loop back edge must restore its entry ownership state.
  Carry these rules through exits and exceptions. Keep lending and
  consuming parameters distinct across calls, inlining and edits.

For example, with a constructor that moves `lower` into `below`,

```scheme
(let ([a (make-counter 40)]
      [b (wrap-stream a)])
  (free! a)           ; error, moved into b
  (free! b)
  (stream-turn! b))   ; error, consumed by free!
```

### Destruction protocol

`(on-free ending)` designates an optional, compiler-only finalization
slot. Reject manual invocation, extraction and replacement. To
consume the parent, first take an exclusive borrow for the callback.
It may mutate private state. It may neither consume the receiver,
retain it, recursively destroy it nor throw. Then end that borrow,
destroy owned common fields in a documented order (reverse field
order in the pilot), and release the parent through its saved source
with the original size. The lower stream is released once.

A hidden tail may have fields whose cleanup the generic destructor
cannot see. Start with scalar tails and no hidden owners. Extending
this rule requires verified concrete cleanup in the existing ending
slot, with no extra adapter dispatch. Similarly, a real network
stream must account for its queues, error storage and host resources.

Check M6D effects through every callback, including unused targets and
session replacements. Account for allocation, writes, release and
any other effects of the allocator itself. Extend owner selectors
such as `(release s)` to consuming owner parameters. The whole
destruction chain must be nonthrowing. Traps still bypass cleanup.
The existing host contract and trap recovery restrictions apply.

Start with private, unregistered records. The existing
[watch registry](../ggg/net/stream.schwa#L212) stores global aliases.
Reject attempts to register a checked owner or pass one into raw code.
A later registry must take ownership or hold a tracked loan until
removal. A [download](../ggg/net/download.schwa#L186) also retains
lower-layer aliases and changes the stack on redirects. Defer that
port. M6D currently excludes host calls under loans. A real TCP
callback needs a reviewed solution to that boundary.

## M6E4. Representation and cost

One pointer `p` designates the start of the complete record. Each
column below is an offset from that same pointer. On Wasm32 the
minimal example and the existing network records have these layouts.

| Field | Proposed minimal stream | Current network stream |
|---|---:|---:|
| `turn` table index | 0 | 0 |
| `ending` table index | 4 | 4 |
| `bytes` | 8 | 8 |
| `below` | 12 | 12 |
| `state`, `why` | absent | 16, 20 |
| `who` | 16 | 24 |
| `done` | absent | 28 |
| `came`, `goes` | absent | 32, 56 |
| First byte after prefix | 20 | 80 |

The minimal counter therefore needs 24 bytes. The existing
[stream](../ggg/net/stream.schwa#L104) occupies 80 bytes and the
complete [TCP record](../ggg/net/tcp.schwa#L37) 176. A checked port
using those same fields should still occupy 80 and 176 bytes.
Do not use the prefix size for destruction, pointer arithmetic or
copying the entire record. An abstract receiver has no known stride.
No vtable pointer, type tag, wrapper allocation or dynamic borrow
flags are required. `below` is a different, explicitly owned object.

### Lowering a dynamic turn

```wat
(func $turn (param $p i32) (result i32)
  (call_indirect (param i32) (result i32)
    (local.get $p)
    (i32.load (local.get $p))))
```

The first `local.get` passes the receiver itself. The second feeds
the single memory load of the existing callback index. Wasm still
performs its usual indirect call and signature check. Change the
load to `offset=4` and omit the result for the ending slot. Neither
path loads a receiver pointer from the record. There is no thunk
between the table and the concrete function.

The [emitter](../schwa/expand.schwa) evaluates the
callback expression first and saves a complex expression in a local
until all arguments have run. This is correct for general calls.
In the measured case, the only argument is an immutable local read
of the same live borrowed address. It cannot alter the slot, trap
or cause an observable effect. Emit that read before loading the
slot. Apply the same local rule in both compilers. Keep the usual
snapshot when moving the load would change evaluation or trap order.
In M6E2 the owner binding evaluates a computed receiver once.
M6E4 will compare the resulting caller with independent WAT.

The body has 12 bytes with the probe's small indices, including
the empty local vector and `end`. No runtime instruction corresponds
to hiding or opening the type. An out-of-line function named
`stream-turn!` can still add a direct call from its caller. Test
the inlined use separately. With a statically known callback, a
direct call is a different baseline. Do not claim dynamic dispatch
is free compared with a known direct target.

### Reproduce the control

From the repository root with `out/schwac.wasm` built, run

```sh
node schwa-review/check-m6e.mjs
```

The [driver](check-m6e.mjs) compiles an ordinary [Schwa
model](m6e-model.schwa) against the real stream library with Chez and
Schwa and requires identical bytes. It independently assembles the
[hand-written target](m6e-target.wat). Both use two concrete records
with the full 80-byte prefix, one or two additional words, and
different turn and ending callbacks. Three address pairs exercise
both allocations in different orders. Check results, exact sizes,
guard words and all memory after finalization.

| Measurement at `c7ebcdc` | Current Schwa | WAT target |
|---|---:|---:|
| Dynamic turn body | 18 | 12 |
| Ending dispatch body | 18 | 12 |
| Whole probe module | 432 | 420 |

The ten other function bodies match byte for byte. The six-byte
difference in each dispatcher is a temporary local declaration,
`local.set` and `local.get`. Both versions perform exactly one
callback-index load and one indirect call per dispatch.

### Implemented lowering rule

Both emitters now delay an `i32.load` based directly on a local
when every argument is a single `local.get`. Those reads cannot
change memory or trap. This also handles a receiver in the second
position. General calls keep the snapshot. The original driver
requires the exact **420-byte** module and checks an argument that
replaces the callback. The call must still return 41 even though the
replacement would return 99. This replaces the experimental patch.

The [checked tests](../tests/existential.mjs) independently assemble
[stream](../tests/reference-existential.wat) and
[predicate](../tests/reference-predicate.wat) targets. They compare
all three dispatchers (12, 12 and 14 bytes) and five concrete callback
bodies byte for byte. The two target modules preserve each example's
type indices. The checked examples allocate, pack, call and release
real heap records. Whole-caller parity including allocation and
destruction remains a separate M6E4 gate.

## Implementation gates

1. **Linear resources and construction.** Implemented for the
   checked CPU subset. Keep the [ownership tests](../tests/linear.mjs),
   [session tests](../tests/linear-session.mjs) and
   [compiler cost report](../SCHWA-CHANGES.md) as the baseline.
2. **Existential records.** Implemented in both compilers. The
   [examples and rejection tests](../tests/existential.mjs) cover
   nominal substitution, type escape, loans, effect bounds, forged
   construction and sealed slots. The
   [session suite](../tests/existential-session.mjs)
   checks reordering, changed permissions, indirect effects and
   rollback. See the [compiler cost report](../SCHWA-CHANGES.md).
3. **Destruction and composition.** Add the restricted ending slot
   and owned lower layer. Instrument order, size and allocator
   identity. Reject recursive release, double free, throwing cleanup,
   lower-layer reuse, cycles, ownership escape and watched release.
4. **Erasure.** Build both positive examples with both compilers.
   Require the dynamic dispatchers to match the target bodies byte
   for byte. Compare allocation, construction, moves, nested cleanup
   and an inlined caller with independent WAT at the same ABI.
   Include a computed receiver with side effects and an argument
   that forces preservation of evaluation order. Retain the current
   checks on conventional indirect calls. Block a parity claim on
   any extra wrapper, load, store, branch, call or allocation.

Each gate keeps ordinary Schwa working. Run the common conformance,
bootstrap, session and cost checks from the review. Measure core,
REPL and tool growth separately, plus paired build times, peak
arena use and checked programs with many independent openings.
Implement opening identities at check time and erase them before
code emission. Emit a shared dispatcher once, regardless of how
many concrete layouts instantiate a prefix.
