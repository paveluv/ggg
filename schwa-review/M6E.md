# M6E. Existential records and ownership

**Implemented through M6E3B.** The [linear example](../examples/linear.schwa)
uses linear handles, owned records and explicit scoped cleanup.
[Streams](../examples/streams.schwa) and a
[predicate](../examples/predicate.schwa) use existential records.
[Segments](../examples/composite.schwa) own other records and lend
access to their fields. Recursive layouts and finalization remain
proposals. This document supersedes the stream-specific plan in
section 6E of the Schwa review.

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

(func (redeem! [a (@mut account)] [v voucher])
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

- `(@own T)` is a completely initialized, nonzero address. An internal
  function can take or return it. Pass a named owner to `(@ T)` for
  reading or `(@mut T)` for exclusive access. The compiler checks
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
  Ownership cannot be hidden in a constant, buffer, type alias,
  exception payload, callback signature, host ABI or export.
  E3A adds explicit owned fields for heap records.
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

`free!` is the built-in consuming operation on `(@own T)`. It also
works as an ordinary expression, `(free! a)`. The checked compiler
chooses the private release helper, supplies the pointer and the
exact static size of `T` and records `write release`. Source cannot
choose an allocator, pass a byte count or manufacture the pointer.
`with-owned` is entirely a [prelude macro](../meta/prelude.schwa).

```scheme
(macro (with-owned ([name init] ...) body ...)
  (with-cleanup ([name init free!] ...) body ...))
```

Inside a scope, a record or handle can be lent for shared or exclusive
access. A registered ticket can authorize a call through `(borrow ticket)`
or `(mut ticket)`. Only the cleanup receives `ticket` by ownership.
The body cannot consume, return or reassign the binding. Returning a
separate linear value is fine. See the
[handle example](../examples/linear-borrows.schwa).

### Control and effects

1. Evaluate acquisitions once, left to right. Register each
   successful result before starting the next expression. A failed
   second acquisition unwinds the first. No cleanup is installed for
   an acquisition that never returned.
2. Evaluate the outgoing value first. Run every crossed cleanup in
   reverse order on fallthrough, return, jump or Schwa exception.
   Use the existing frame exit machinery. Keep a handler for a
   possibly throwing body, including calls without a declaration.
   See E3B for verified effect bounds. Cleanup emits direct calls with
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
and two concrete layouts. The 16-byte counter and 24-byte stepper
share the same dispatchers. Here is the counter path.

```scheme
(layout stream
  (exists S)
  [turn   (fn [s (@mut S)] -> i32 (effects read write))]
  [rewind (fn [s (@mut S)] (effects read write))]
  [bytes allocation-size])

(layout counter (sub stream) [value i32])

(func (tick [c (@mut counter)]) -> i32
  (inc! (counter.value c))
  (counter.value c))

(func (reset-counter! [c (@mut counter)])
  (set! (counter.value c) 0))

(func (make-counter [n i32]) -> (@own stream)
  (let ([c (new-owned counter
             [turn (function stream.turn tick)]
             [rewind (function stream.rewind reset-counter!)]
             [value n])])
    (pack stream c)))

(func (stream-turn! [s (@mut stream)]) -> i32
  (effects read write)
  (unpack (p s) (call (stream.turn p) p)))

(func (stream-rewind! [s (@mut stream)])
  (effects read write)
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
(@own stream)  ≅  ∃S extending stream. (@own S)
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
- `(@ T)` is a shared borrow here. `(@mut T)` is exclusive.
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

Both layout kinds allow numeric fields and non-linear handles.
E3A also permits owned children in the common prefix. Each
prefix requires at least one callback and exactly one size field.
The optional source word is also readable and sealed. Implementations must be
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
  [bytes allocation-size])

(layout threshold (sub predicate) [limit i32])

(func (above [x i32] [env (@ threshold)]) -> i32
  (> x (threshold.limit env)))

(func (make-above [n i32]) -> (@own predicate)
  (pack predicate
    (new-owned threshold
      [test (function predicate.test above)]
      [limit n])))

(func (accepts? [f (@ predicate)] [x i32]) -> i32 (effects read)
  (unpack (p f)
    (call (predicate.test p) x p)))
```

Streams, iterators and closures can share these rules. The first
version admits one hidden concrete record type per prefix. It places
the hidden type only behind borrows in callback signatures. Arbitrary
by-value fields of unknown size and first-class type objects are
outside M6E2. Ordinary layouts keep their existing rules.

## M6E3. Composing owners and destroying packages

The [mission review](ROADMAP.md) moved the first whole-module WAT
comparisons into E3B. Checked libraries come next. Treat the later
finalization and recursive layout proposals as deferred.

An owned field moves a linear obligation into a record. Accessing
that field lends the child. Destruction discharges the obligations
inside a value. Deallocation returns the bytes to their allocator.
`free!` performs both in order. `with-cleanup` still accepts any
suitable consuming procedure and `with-owned` remains a prelude macro.

### M6E3A. Owned fields and child loans

**Implemented.** Composition works in ordinary records and in the
common prefix of an existential record. Each required field holds
one nonzero pointer. An optional field uses zero for `none`. Both
occupy exactly four bytes on Wasm32. No ownership flags, secondary
allocation or dynamic borrow checks are needed.

```scheme
(layout point [x i32])
(layout segment [start (@own point)] [end (@own? point)])

(func (make-segment [x i32] [length i32] [bounded i32]) -> (@own segment)
  (let ([a (new-owned point [x x])])
    (if bounded
        (let ([b (new-owned point [x (+ x length)])])
          (new-owned segment [start a] [end b]))
        (new-owned segment [start a] [end none]))))

(func (shift! [p (@mut point)] [by i32])
  (inc! (point.x p) by))

(func (translate! [s (@mut segment)] [by i32])
  (shift! (segment.start s) by)
  (if-some (p (segment.end s)) (shift! p by)))

(func (last-known [s (@ segment)]) -> i32
  (if-some (p (segment.end s))
    (point.x p)
    (point.x (segment.start s))))

(func (run [x i32] [length i32] [bounded i32] [by i32]) -> i32
  (with-owned ([s (make-segment x length bounded)])
    (translate! s by)
    (last-known s)))
```

In [this module](../examples/composite.schwa), `run(10, 7, 1, 2)`
returns 19 and `run(10, 7, 0, 2)` returns 12. Both paths return all
storage. The pointer to the segment is the only owner the caller
needs to manage.

**Construction**

1. Declare a complete child layout first. Use `(@own T)` or `(@own? T)`
   only as a direct field of a fixed heap record. An owner can name
   a concrete record or an existential prefix. A hidden implementation
   cannot introduce ownership invisible to its prefix. Restrict
   ordinary composites to stand-alone layouts. Other fields hold
   numbers or non-linear handles. No static rows, buffers, frames,
   raw references, embedding, counted owners or sums.
2. At `new-owned`, initialize every user field once. An owned field
   consumes one available local of exactly `(@own T)`. The optional
   form also accepts `none`. Bind a computed owner first. A borrowed
   or cleanup-protected value cannot move. User initializers run in
   source order. Every transfer is checked by binding identity. A
   subsequent initializer cannot reuse that binding or strand a
   partial record by throwing, calling the host or jumping out.
3. Only fresh, unpublished parents acquire children. Owned fields
   cannot be assigned, replaced or taken back. Every ownership edge
   therefore points to an older allocation. Each child moves once.
   This proves acyclicity and exclusive ownership without a runtime
   graph walk. The additional E3A restriction on recursive *types*
   bounds how the current compiler constructs cleanup code.

**Borrowing**

- `(segment.start s)` is a projection. Read or write through it,
  pass it to a borrowing parameter, or name it in a `let`. A direct
  argument borrows according to the parameter mode. A `let` binding
  inherits the parent's permissions. Use `if-some` to bind an
  optional child in the success arm. A direct optional projection
  cannot otherwise be used. Ownership cannot escape via a return,
  cast, move, indirect call or alias.
- A nested path keeps the original named root alive. An exclusive
  child loan suspends competing access through the parent, including
  siblings. Shared loans can coexist. There is no disjoint-field
  analysis yet. A store keeps the path stable through evaluation
  of the right-hand side. A named child of package type may be
  opened with `unpack`, which gives it a fresh witness as usual.
- `S6005` covers illegal transfers, moves under a loan and optional
  access without a match. Existing row, package and effect rules
  keep their own diagnostics. A session rechecks the child graph,
  access and destruction on layout changes, even at equal offsets.

**Safe release in this gate**

E3A emits a finite sequence at each release site. Evaluate the owner
once. Visit children in reverse declaration order, recursively
releasing each present child before releasing the parent. Use the
concrete extent, or load the saved size through a packed prefix.
The effect includes `read` for following child links and
`write release` for the heap. Scoped cleanup reuses the same sequence on
fallthrough, early exits and exceptions. Traps still bypass cleanup.

One declaration can mention an earlier layout many times. Charge
every expanded child against the M2 inline budget (32,768 per build
or statement) and limit nesting to 128 edges. This also polls for
cancellation. E3B shares large subtrees before expansion.

See [the tests](../tests/composite.mjs),
[session tests](../tests/composite-session.mjs)
and [measurements](../SCHWA-CHANGES.md).

### M6E3B. Structural destruction

**Implemented in both compilers.** Use each completed layout's
reverse list of owned fields as the release plan. For each child
edge, include the child even when its value may be absent. A leaf
has zero cost and depth. Compute the following once per revision.

```text
weight(T) = min(4, sum over fields f of (1 + weight(child(f))))
depth(T)  = max(0, max over fields f of (1 + depth(child(f))))
```

Saturate the sum at every addition. Count repeated fields separately
but never visit the child's descendants to recompute its cost.
At weights zero through three, generate the release directly. At
four, create a private checked procedure taking one `(@own T)` and
executing `(free! p)`. Only the root of its own body expands directly.
All callers, including other generated procedures, use ordinary calls.
Both the effect graph and instruction audit see them. The linker
removes unreachable procedures. The bound on release depth remains
128, independent of where calls split the work.

Each large layout emits at most one body. Each immediate edge expands
at most three additional edges or calls a shared body. Each release
site, counting crossed exits, emits a call or at most three links.
Thus the number of generated release operations grows at most linearly
with declarations, owned fields and sites. Runtime work still follows
each live owner. The generated procedures add direct calls on large
paths. The threshold is a code size policy, with no optimality claim.

For a small release, use `with-owned` for direct code. To share a
small body across multiple exits, pass a named consuming procedure
to `with-cleanup`. Both choices reproduce the corresponding
[whole-module WAT targets](../tests/release-parity.mjs). No new
surface form was needed.

`with-frame` and `with-cleanup` omit exceptional cleanup when no
operation in the protected body can throw. Check the declaration of
each function, hook, signature and slot. An explicit bound excluding
`throw` and `host` permits this optimization. Unannotated calls keep
the handler. Evaluate the risk of arguments, later acquisitions and
exit operands independently. Replacing or removing a bound invalidates
the callers even if the machine signature stays unchanged. Validate
the new bodies and table entries before committing a session edit.

`allocation-size` stores the original concrete extent. With one
private heap, `allocation-source` is optional. When requested, the
compiler stores 1 in the declared position. This changes neither the
ownership rules nor the runtime ABI. The
[traced heap test](../tests/destruction.mjs) checks addresses,
sizes and release order on six paths. See the
[measurements](../SCHWA-CHANGES.md#m6e3b-bounded-cleanup).

### M6E3C. Existential finalization

*Deferred.* Designate a compiler-only `on-destroy` slot. It settles
implementation-specific obligations before structural destruction.
This spelling separates that work from allocation policy. A record
without such obligations needs no callback. The following example
assumes E3B and keeps an explicit source to show the full ABI.

```scheme
(layout stream
  (exists S)
  (on-destroy ending)
  [turn   (fn [s (@mut S)] -> i32 (effects read write))]
  [ending (fn [s (@mut S)] (effects read write))]
  [bytes  allocation-size]
  [below  (@own? stream)]
  [who    allocation-source])

(layout counter (sub stream) [value i32])

(func (tick [c (@mut counter)]) -> i32
  (inc! (counter.value c))
  (counter.value c))

(func (end-counter [c (@mut counter)])
  (set! (counter.value c) 0))

(func (make-counter [n i32]) -> (@own stream)
  (let ([c (new-owned counter
             [turn (function stream.turn tick)]
             [ending (function stream.ending end-counter)]
             [below none]
             [value n])])
    (pack stream c)))

(func (stream-turn! [s (@mut stream)]) -> i32
  (effects read write)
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
| `new-owned counter` | Initializers | `(@own counter)` | Allocate and fill |
| `pack stream c` | Concrete owner | `(@own stream)` | None |
| `unpack (p s)` | Borrow | Body result | Body only |
| `free! s` | Owner | No value | Cleanup and release |

The same linear obligation passes through a pack into the package.
The owner of a parent is responsible for every owned child.
`(@own? T)` uses zero for `none`. A live owner is a single nonzero
Wasm32 address. A frame allocation or borrowed pointer can never be
promoted into an owner.

For example, with a constructor that moves `lower` into `below`,

```scheme
(let ([a (make-counter 40)]
      [b (wrap-stream a)])
  (free! a)           ; error, moved into b
  (free! b)
  (stream-turn! b))   ; error, consumed by free!
```

**Destruction protocol**

`(on-destroy ending)` designates an optional, compiler-only finalization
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

### M6E3D. Safety and cost review

Exercise deep chains, wide parents, failed acquisitions, throwing
bodies, session changes, watched aliases and deliberate ownership
violations. Compare generated code with independent WAT and retain
E2's dispatch tests. Review both the E2 and M0 baselines. Targets
for E3 as a whole are under 5 KB of compiler growth, under 1.5%
self-build and under 1% fixed-input time growth. Report variability.
These are review targets. Never weaken checking to meet them.
Avoid additional runtime bookkeeping, allocations and dispatches.

## M6E4. Representation and cost

One pointer `p` designates the start of the complete record. Each
column below is an offset from that same pointer. On Wasm32 the
explicit-source example and the network records have these layouts.

| Field | Explicit-source stream | Current network stream |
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

In this proposed recursive example, keeping `who` needs 24 bytes
for the counter. Omitting `who` leaves a 16-byte prefix and a
20-byte counter before allocator rounding. The implemented stream
above has no `below` link and occupies four fewer bytes. The existing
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
3. **Destruction and composition.** E3A implements owned fields,
   child loans and finite release. E3B adds sharing, handler removal
   and optional heap identification. Revisit recursion, finalization
   and their cost after the library milestones in the roadmap.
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
