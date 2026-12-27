# M6E. Existential records and ownership

**Design proposal, following M6D.** This replaces the stream-specific
plan in section 6E of the Schwa review. Only the [ABI probe](m6e-model.schwa)
uses today's language. Code marked *proposed* below needs compiler
support. The [WAT target](m6e-target.wat) runs today.

**Hide the type of the record whose address we already have.** Schwa
already lays out `(sub stream)` with the entire `stream` prefix at
offset zero. A pointer to the allocation, a pointer to its prefix and
the callback's receiver all have the same bits. A field containing
another pointer to the object would encode the same information twice.

## Surface

*Proposed.* A minimal stream with two operations and an optional
owned lower layer. This example omits the network queues and other
state. The [probe](#representation-and-cost) uses the full network
prefix to measure the existing ABI.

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
  (let ([s (make-counter 40)]
        [a (stream-turn! s)]
        [b (stream-turn! s)])
    (free! s)
    (+ a b)))
```

`run` returns 83. The same allocation holds the value 40, then 41,
then 42. The counter finalizer clears it as an observable test of
dispatch for an instrumented allocator. A record with no cleanup
obligation can omit `on-free` and the corresponding callback.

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
- `(unpack (p s) body ...)` evaluates `s` once and borrows it.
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

*Proposed negative example.* Two simultaneous openings introduce
distinct abstract types, even if both concrete records happen to be
counters. This example assumes distinct owners `a` and `b`.

```scheme
(unpack (x a)
  (unpack (y b)
    (call (stream.turn x) y)))  ; error, expected x's receiver
```

A useful diagnostic points at `y` and the opening that bound `x`.
It should suggest passing `x` or selecting the callback from `y`.
The compiler can implement the fresh type with a lexical binding
identity. It needs neither global type inference nor a runtime tag.

### Reuse outside streams

*Proposed.* A closure with a read-only captured limit can use the same
forms. The receiver argument is explicit. Its position is ordinary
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
outside this proposal. Ordinary layouts keep their existing rules.

## Ownership and destruction

Four operations have distinct permissions.

| Operation | Takes | Result | Runtime work |
|---|---|---|---|
| `new-owned counter` | Initializers | `(own counter)` | Allocate and fill |
| `pack stream c` | Concrete owner | `(own stream)` | None |
| `unpack (p s)` | Borrow | Body result | Body only |
| `free! s` | Owner | No value | Cleanup and release |

Ownership is affine. A move invalidates its source and any attempted
second consumption fails. Unused owners can leak. Leak freedom and
automatic cleanup on every exit are separate design decisions.
`(own? T)` uses the existing zero representation of `none`. A live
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
  observation of a partially built value. The first pilot accepts an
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
  check. The pilot forbids replacing an owned field. Accessing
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

## Representation and cost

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

The [current emitter](../schwa/expand.schwa#L7930) evaluates the
callback expression first and saves a complex expression in a local
until all arguments have run. This is correct for general calls.
In the measured case, the only argument is an immutable local read
of the same live borrowed address. It cannot alter the slot, trap
or cause an observable effect. Emit that read before loading the
slot. Apply the same local rule in both compilers. Keep the usual
snapshot when moving the load would change evaluation or trap order.
A computed receiver still runs once. Reuse its value across the
borrow even if its source variable is reassigned.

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

### Prototype of the lowering rule

The [experimental patch](m6e-lowering.patch) narrows the optimization
to a load directly from a local with that same local as the sole
argument. The two reads of the address can trade places without
changing behavior. In an isolated copy, both patched compilers
produced **the exact 420-byte module** above. Both dispatchers were
12 bytes, including local declarations and `end`. The patch adds 132
bytes to the 378,193-byte self-hosted compiler. It is a reproduction
aid. The main compiler sources remain unchanged.

To reproduce the experiment, in a disposable copy of this revision
with an `out` directory, run

```sh
git apply schwa-review/m6e-lowering.patch
scheme --script meta/build.ss schwa/schwac.schwa
node schwa-review/check-m6e.mjs --require-match
```

The driver also runs a separate call whose argument replaces the
callback. The first function must return 41 even though the new
function would return 99. This protects the existing snapshot rule.
The patched compiler reproduced itself and passed the positive nominal
callback and effect suites. Compilation time for this prototype was
not measured.

The probe uses zeroed scratch storage and tests only the fields it
touches. It does not allocate on a heap, run a real destructor or
implement the new type rules. It establishes the representation and
dispatch target. The future checked compiler must independently
meet that target on actual existential records.

## Implementation gates

1. **Owners and construction.** Implement a scoped owned heap pilot,
   consuming parameters and results, partial-initialization exclusion,
   borrow checking and moves. Test aliases, branches, loops, exceptions,
   failed construction, duplicate arguments and invalid allocator use.
2. **Existential records.** Add the binder, sealed nominal slots,
   `pack`, `unpack` and typed `call`. Test streams and predicates.
   Reject unrelated receivers, swapped slots, false effect bounds,
   witness escape, field substitution, a forged owner and an upcast
   of a writable slot. Check every entry and recheck session edits.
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
