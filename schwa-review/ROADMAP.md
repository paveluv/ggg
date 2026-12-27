# Schwa after M6E3B

**The first checked library and linear loans are complete.**
The next pilot is a nominal point
with a reader that accepts loans from frame and heap storage. Revisit
recursive streams and finalizers after the library exercises. See
the [mission](../MISSION.md),
[E3B decisions](M6E.md#m6e3b-structural-destruction)
and [library measurements](../SCHWA-CHANGES.md#first-checked-library).

| Order | Change | Exit test |
|---|---|---|
| Done | Freeze direct and shared WAT targets | 517 and 579 bytes |
| E3B done | Bound cleanup, remove redundant work | Depth 16 passes |
| First library done | Import a checked slice kernel | 111 and 137 bytes |
| Linear loans done | Unify record and handle permissions | 98-byte WAT |
| Second library | Lend a point from either store | One reader works |
| Drawing scope | Protect cleanup through exits | No manual restoration |
| Stream | Justify recursion and disposal separately | Real obligations |
| CPU default | Make unchecked boundaries explicit | Audited application |

The original Schwa review’s DESIGN.md predates the mission. Its M0–M6
sequence built useful foundations. Treat the bridge release, opt-in
branch rules and stream-specific `pack-stream` in that plan as historical.
Branch checking and snapshots are universal. [M6E](M6E.md) replaced
at-most-once consumption with linear obligations on every completing
path. This document proposes the next decisions. The
[manual](../schwa-manual/language.md) describes what works today.

## The target

A Schwa author can start with either an instruction sequence or a
library interface. They should be able to meet in the middle. The
library author chooses the representation, proves the accesses safe
and controls the emitted code. The client sees just what it needs to
compose that library with another one.

Use two tests together.

1. **Replacement.** Can we change an implementation within its published
   contract without breaking a valid client? A client may need rebuilding.
   It must not need new source or safety arguments. Changing a published
   promise must point to the affected use, even at an identical Wasm ABI.
2. **Reproduction.** Choose a concrete independent WAT implementation
   first. Show a safe spelling that emits that whole module, including
   its calls, memory, layout and failure paths. Also measure the natural
   library spelling. A faster spelling that requires opening the library
   is evidence that the interface still needs work.

The first test protects local reasoning. The second protects control
over cost. They can fail independently.

## Evidence at E3A

From the repository root, with `out/schwac.wasm` and `out/repl.wasm`
built, run `node schwa-review/check-mission.mjs`. The
[probe](check-mission.mjs) compares the two compilers and both REPLs.
The figures below are the historical E3A output sizes. The probe now
also runs depth 16 and measures the bounded segment by default.

### One allocation can produce 155 KB of cleanup

`t0` holds an integer. Each successive layout has two optional owners
of the preceding type. A separate `dispose` takes the outer owner.
The caller allocates just the root with both children absent. Every
case runs 10,000 times.

| Levels above t0 | Disposal body, bytes | Whole module, bytes |
|---:|---:|---:|
| 1 | 42 | 517 |
| 4 | 490 | 966 |
| 8 | 9,317 | 9,793 |
| 10 | 38,499 | 38,977 |
| 12 | 155,231 | 155,709 |

E3A expanded every possible path and exhausted the inline budget
at depth 16 even in unused code. The [expansion test](../tests/expansion.mjs)
now requires success, including a reachable caller. The
[probe](check-mission.mjs) produces 1,126 bytes at depth 12 and
1,338 at depth 16. The caller and all reachable helpers are included.

### Scoped cleanup ignores a useful promise

The [segment](../examples/composite.schwa) runs 12,000 inputs each
with the optional endpoint present and absent. All three spellings
return the expected results. The last two give `translate!` the bound
`(effects read write)` and `last-known` the bound `(effects read)`.

| Checked source | Run body, bytes | Whole module, bytes |
|---|---:|---:|
| Original `with-owned` | 101 | 751 |
| `with-owned` with explicit bounds | 101 | 751 |
| Bind the result, `free!`, return the result | 57 | 707 |

E3A counted every call as a possible throw. With the verified bounds
E3B reduces the scoped body to 53 bytes and the module to 703 bytes.
The unbounded and manual variants retain their original sizes. The
[independent WAT comparisons](../tests/release-parity.mjs) cover a
direct and a shared release with the full allocator.

### The interface and the body answer different questions

```scheme
(buffer words i32 1)
(func (inner) -> i32 (effects read) 42)
(func (outer) -> i32 (effects) (inner))
```

Both REPLs accept this. Change only the body of `inner` to
`(^ (slice-at words 0))`. Both reject the edit at `outer` with
`S6003` and correctly roll back to 42. Allowing reads in `outer` makes
the edit succeed. A [private direct call](../schwa/effects.schwa#L227)
uses inferred effects even when the declaration allows more. This is
safe inside a single module. A client importing `inner` from a checked
library must reject the first call. The
[contract tests](../tests/checked-library.mjs)
cover that distinction through aliases, re-exports and callbacks.

### A reader can depend on where its argument was allocated

```scheme
(layout point [x i32])
(func (read-x [p (@ point)]) -> i32 (effects read) (point.x p))

(with-owned ([p (new-owned point [x 42])]) (read-x p))
(with-frame (r) (let ([p (new r point [x 42])]) (read-x p)))
```

The first expression returns 42. The second fails with `S6005`, although
replacing `(read-x p)` with `(point.x p)` returns 42. Extraction into a
function should work without changing storage or adding a copy.

## 1. Repair cleanup before extending it

**Complete.** The original acceptance criteria below apply to the
finite ownership graph. Sharing starts at four descendant edges,
counting repetitions. Named consuming actions suffice for the shared
reference. The first checked library added `func inline`.
The [guard tests](../tests/cleanup-bounds.mjs) cover explicit bounds
and edits. Inferred summaries alone still keep a handler.

**E3B, first change.** Replace per-path expansion in both compilers.
A layout already records its owned fields. Use those edges as the plan,
in reverse declaration order. Check each layout once per revision.
Emit code only for reachable releases. Reuse the same plan for `free!`,
`with-owned` and cleanup on every crossed exit.

- Keep small direct releases. Generate one ordinary private helper for
  a repeated subtree when expansion would duplicate substantial work.
  Cap the cost estimate before it can overflow. Sharing the compiler’s
  plan alone still permits exponential output if every use is inlined.
- Bound work and emitted instructions by declarations, field edges and
  release sites, with a fixed allowance for small direct sequences.
  Charge actual work and keep cancellation. Turn the depth-16 case into
  bounded success. Retain genuine work-limit tests. Measure deep, wide,
  repeated and unused layouts separately.
- Include generated calls in effect checking and the instruction audit.
  Rebuild affected plans and callers on edits, even if offsets stay
  unchanged. Verify release order, identity, original extent and exactly
  one release per live owner with a separately instrumented run.
- Retire mandatory `allocation-source` on the single private heap.
  [Construction](../schwa/build.schwa#L1619) stores a constant 1.
  [Release](../meta/checked-runtime.schwa#L118) takes address and size.
  Honor an explicitly requested field. Keep the true allocation size
  where erasure hides it and the allocator needs it. Without the source
  word the example counter and stepper would occupy 16 and 24 heap bytes
  instead of 24 and 32 after rounding.

**E3B, second change.** Use verified nonthrowing bounds to omit handlers
for `with-cleanup` and `with-frame`. Include argument evaluation, later
acquisitions, callbacks and exits. Keep guards for unknown callees.
For inferred bounds, remove the guard only once a changed summary
invalidates the affected code before execution. Keep
[the late-throw test](../tests/linear-session.mjs#L55) and add changes
to declared bounds and indirect targets. Traps still bypass cleanup.

**Move part of E4 first.** Before changing the lowering, freeze
a small direct-release reference and one shared-release reference in
WAT. Include the real allocator, construction, ordinary and exceptional
exits and callers. Give the programmer a way to request the chosen
shape if the default heuristic misses it. First try normal functions,
`func inline` and a named consuming action passed to `with-cleanup`.

The [43-byte disposal comparison](../tests/composite.mjs#L23) uses
[stubs](../tests/reference-composite.wat#L3). The [420-byte stream
probe](check-m6e.mjs) uses ordinary Schwa. Keep both. Neither proves
whole-module parity for a checked owner.

## 2. Checked libraries

**First pilot complete.** The [loader](../schwa/build.schwa) checks
import modes and verifies dependencies before clients. The
[checker](../schwa/checked.schwa) keeps the call contract visible when
expanding a body. The [session](../schwa/session.schwa) rechecks the
graph before publishing an edit.

### Split a working program

The [kernel](../kernels/words.schwa) and
[client](../examples/prefix-sum.schwa) use ordinary Schwa headers.

```scheme
(library (kernels words) (checked)
  (export total))

(func inline (total [xs (slice i32)]) -> i32 (effects read)
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
```

```scheme
(module (examples prefix-sum) (checked)
  (import (kernels words)))

(buffer words i32 4096)

(func (sum [n i32]) -> i32
  (total (slice-prefix words n)))

(expose "sum" sum)
```

The caller establishes the length once. The library sees only a
bounded, nonescaping view. Neither side needs to know the other’s
implementation. Require the existing
[independent WAT](../tests/reference-each.wat) unchanged, all 111 bytes.
Then remove `inline` and require the [two-function WAT](words-call.wat)
passing base and count. These are two deliberate code shapes.

The [local control](../tests/checked-prefix.mjs) keeps the walk in
the caller. The [library tests](../tests/checked-library.mjs) check
the entire module for each import choice with both compilers. The
inline version has one 49-byte body. The ordinary call has a 42-byte
walk and an 18-byte caller. Each runs all 4,097 valid lengths and four
invalid inputs.

### A contract at every public connection

- Start with checked libraries exporting direct functions over scalars
  and borrowed slices. Reject unreviewed imports transitively. For the
  first pilot keep mutable global storage in the client and prohibit
  reentry. A library export connects Schwa code. A Wasm `expose` still
  crosses the host boundary with its own restrictions.
- Use declaration identity, including the defining library, for types,
  functions and owners. An import alias preserves identity. Two unrelated
  declarations with identical names and machine types remain distinct.
- Infer private effects. At a published boundary check the implementation
  against its declared bound and check clients against that bound,
  including indirect calls. When a bound is omitted, publish the inferred
  summary and treat changes as interface edits. Show both facts in
  `describe`. Inlining never grants permission to rely on a narrower
  private summary. In the `inner` example a client requiring `(effects)`
  must reject the connection from day one.
- Publish borrowing, consumption, escape, ambient memory access and
  cleanup effects together. A generic `read` alone cannot prove that a
  call leaves an exclusively borrowed global untouched. Preserve owner
  identity across imports or reject the connection conservatively.
- Make the same decisions in both compilers, the REPL and the tool.
  Change a private implementation, then a public effect or permission
  without changing Wasm types. Verify invalidation of inlined bodies,
  rejection of incompatible uses and atomic rollback on failed edits.

In this pilot,
[library functions](../schwa-manual/language.md#checked-libraries)
cannot take ownership, retain views or name ambient globals.
Checked dependencies cannot declare storage or host functions. The
[tool](../tests/checked-tool.mjs) shows parameter permissions, inferred
and published effects, source of the bound, escape and ambient access.
[Edit tests](../tests/library-session.mjs) cover both session engines
and the self-hosted file loader. The next pilot must generalize this
contract before allowing owner transfers.

### Place syntax and linear loans

**Complete before the second pilot.** State the ownership decision in
the interface. Infer each loan and move from that contract at the call.
The callee can delegate consumption, return the resource or transfer it
into another owner. Finding a `free!` in its body cannot tell the client
which of these took place.

| Contract | Checked record | Linear handle |
|---|---|---|
| Shared loan | `[p (@ point)]` | `[o (borrow order)]` |
| Exclusive loan | `[p (@mut point)]` | `[o (mut order)]` |
| Ownership transfer | `[p (@own point)]` | `[o order]` |

Keep the address marker on every place, including the optional owned
field `(@own? point)`. A plain `order` is linear by its declaration
`(handle order i32 (linear))`. Loans preserve that handle's value and
nominal identity. An exclusive borrower can lend shared access for
a nested call. The caller keeps the obligation until a move. A
`with-cleanup` scope holds it until the registered action runs.

```scheme
(with-cleanup ([o (wrap order id) finish!])
  (charge! o item)
  (subtotal o))
```

The [order example](../examples/linear-borrows.schwa) uses a live
token to authorize work, then consumes it at cleanup. Keeping
`unwrap` consuming prevents a borrower from extracting the payload
to issue another handle. The issuer remains responsible for the
meaning of its integers. A shared token does not imply a pure call.
Check each function's effects independently.

The [acceptance tests](../tests/linear-borrows.mjs) compare the entire
[98-byte module](../tests/reference-linear-borrows.wat) in both compilers.
They cover argument order, reborrowing, cleanup, distinct issuance,
incompatible edits and rollback. Every handle mode passes the same
single integer. Keep loans inside checked module functions until the
library contract covers nominal resources and any host operations have
a reviewed boundary.

### Second pilot

Export a nominal point type, a constructor and a reader.
Keep fields private. The client may own, lend and release the
point. A private layout change may regenerate code for its release.
No caller supplies its size or allocator. If the release effects grow
beyond the public promise, reject the change at the definition. Hide
raw field access, fabrication and layout queries unless the interface
deliberately exposes that representation.

## 3. Make storage a decision at construction

First fix the `read-x` example. A shared borrow of a live point should
work whether a frame or a heap owner keeps it alive. Verify the callee
cannot retain, mutate, consume or return that loan. Reject an escaping
loan through an aggregate, callback or exception. Keep the pointer ABI.
For a frame record allow only the permissions its construction provides.

Reserve `[p point]` for a future **by-value** record parameter.
Keep the three place contracts above. The caller must know whether
the callee can access the original or receives a copy. First try
by-value records on two numeric fields with a two-scalar WAT target.
A mutation of the copy leaves the original intact. Copying is available
only if every field can be copied. Delay general aggregate calling
conventions until an example needs them.

## 4. Put library policy back in libraries

Keep one checked mechanism for each obligation. Move a special case
out of the compiler only when its replacement passes the same rejection,
code generation and diagnostic tests.

| Keep in the language | Let a library decide |
|---|---|
| Places, bounds and exclusive loans | Vector growth and allocation policy |
| Linear values and `with-cleanup` | `with-owned`, drawing scopes, protocols |
| Regions and checked exits | A frame, temporary world or batch |
| Sealed sums and existential records | Which variants or callbacks to offer |
| Effects and verified upper bounds | Which effects an audio entry permits |

Today the [vector operations](../schwa/checked.schwa#L1158) and the
[audio profile](../schwa/effects.schwa#L372) have dedicated compiler
paths. Try a checked vector library and a named set of allowed effects
before adding another container or profile. Keep the few trusted
operations needed to allocate, initialize and publish a buffer. A macro
that merely hides unchecked accesses would move the problem.

**Use a drawing scope to test the boundary.** The existing
[transform](../ggg/transform.schwa#L106) saves a clip word and two
coordinates and pops after the user body. An early return can skip
that pop. Have the library own a linear saved state and consume it on
each crossed exit. Try a private scalar handle for a single saved word
first. For all three values, test a linear record carried in locals
against direct WAT before accepting any heap box. Reject double restore
and wrong nesting. Linearity alone cannot enforce last-in-first-out
order. Keep the push and pop private to the scoped operation.

Then use Studio’s turntable as the client. Change only camera motion.
Verify that an early exit restores the previous world, a reference into
a frame cannot escape, and the movie survives. The client should see
frames, time and camera position. Keep rendering, formats and host I/O
in the libraries. Start with a CPU simulation of the lifetime boundary.
Checking all of Studio also requires separate host and GPU work.

## 5. Reopen recursion and finalization separately

Keep linear handles, `with-cleanup`, the `with-owned` macro, immutable
ownership links and `pack`/`unpack`. A fresh parent acquires existing
children. Following ownership edges always leads to older allocations.
This argument still works for recursive *types*.

- **Recursive ownership.** Start with one optional self link and a
  private, unregistered stream. Reject mandatory cycles. Measure stack
  use up to the longest constructible chain. An iterative reference
  must preserve observable ending and release order and account for
  any extra writes or space. Defer mutual recursion and link replacement.
- **Defer E3C as written.** The [proposed hook](M6E.md#L523) clears
  a scalar about to be freed. A callback with a mutable loan cannot
  consume a hidden linear field. Calling a hook once does not establish
  that a resource was settled. Try a checked consuming procedure and
  `with-cleanup` first. Demonstrate a nested private obligation the
  existing mechanism cannot express before adding a finalizer slot.
- **Use the real ordering test.** [Stream release](../ggg/net/stream.schwa#L141)
  unwatches, ends, releases the lower stream, drops error storage and
  queues, then returns the record. Reverse field order alone cannot
  reproduce this protocol. Separate protocol actions from mechanical
  storage release. Keep checked streams out of the global registry
  until registration transfers ownership or holds a tracked loan.

## 6. Retire the split between ordinary and checked Schwa

The destination is one safe language with explicit, reviewable raw
boundaries. Remove the ability to get unchecked semantics by omitting
a header. Keep the pilot marker until this works on actual libraries.

1. Converge on one definition of each operation inside each compiler.
   Resolve a name once. Check its types, places, control flow, permissions
   and effects before erasing evidence. Reuse that decision for lowering,
   diagnostics and edits. Replace separate lists of permitted spellings
   one operation at a time. Start with calls. Keep the independent
   instruction audit and the second compiler as cross-checks.
2. Keep direct access to WAT instruction selection. For example, an
   aligned word load with a constant offset should be expressible
   from a proved place with that extent and permission. Carry the
   proof only at compile time. Require the same checks after macro
   expansion. Keep arbitrary integer addresses and unchecked assertions
   out of safe code. Preserve `no-checks` as a cost assertion.
3. Confine the remaining raw code to named low-level libraries with
   narrow reviewed interfaces. Show the transitive assumptions in
   `schwa-tool check`. A raw library is a trust dependency. Using one to
   reproduce otherwise unreachable WAT leaves the safe language gap open.
   Give modules that need no host memory access a private-memory
   option. Keep the cooperative-host contract explicit where memory
   is exported.
4. Migrate one CPU application and its dependencies. Remove the opt-in
   and the duplicate operation paths once checked libraries, host review,
   edit diagnostics and cost tests pass. Migrate existing projects
   directly. Keep threads and shaders behind their own evidence gates.
   Reject unsupported safe operations. Never silently lower them as raw.

## How to judge the next change

The [linear loan baseline](../SCHWA-CHANGES.md#place-syntax-and-linear-loans)
is 392,730 bytes, up 20 from the first library and 13.78% from M0.
Fresh median self-build time grew 9.21% from M0. E3B ended 2,440 bytes
under the 5,000-byte growth allowance from E2. Counting the first
library and linear loans leaves 1,114 bytes against that reference.
Retain the 1.5% self-build and 1% fixed-input review targets. Record
core, REPL and tool separately, paired timings, peak arena usage and
the repeated-layout series above. Report variability. Keep a running
total from M0 even if the milestone names change. Profile and simplify
when targets are exceeded. Keep all safety checks.

At each library milestone give a person or agent the public contract and
a small client. Ask them to change the computation, introduce an early
exit and swap the implementation. Record whether they needed private
source, how many edits succeeded and what the compiler failed to
explain. Keep the larger held-out evaluation from DESIGN section 7B
for comparative claims.

## Scheduled compiler cost work

1. **First library, measured.** Keep one validated effect declaration
   per revision. In [warm builds](call-cost.mjs) the 49 extra core
   bytes saved about a third of compilation time for 500 imported
   calls with a wide declared bound. Inferred effects are still
   recomputed. Before the point pilot, compare a slot on the
   declaration alone with the current extra word on every function
   and signature. Fixed E3B compilation requested 7,964 extra bytes.
   Measure sharing the scalar and slice signature checks between
   checked inline and ordinary functions. Keep the raw path cheap.
2. **Before enlarging the ownership graph**, measure deferring the
   private release body until first use. Unused procedures already
   disappear from the final module, but the checked compiler still
   builds them. Keep validating every user definition and field,
   including unreachable code. Compare the unused, deep and wide
   cases in [cleanup-cost.mjs](cleanup-cost.mjs). The layouts-only
   case currently costs an extra 44 microseconds at depth 12.
   Test whether moving the three plan words off ordinary layouts
   repays the extra code.
3. **At the next size review**, measure a shared path for compiler
   generated functions and their parameters. The current
   `plan-release!` body is 291 bytes including the cost calculation.
   Reuse existing construction only if it reduces bytes and work
   without re-resolving source or changing session dependencies.
   Keep both WAT comparisons and the cancellation tests as gates.
4. **Before extending checked inlining**, profile repeated imported
   walks. The self-hosted expander currently copies the function
   record and checks the source again per expansion. Try reusing
   the checked body with fresh logical bindings, or a smaller
   temporary context. Measure bytes, arena traffic and time. Preserve
   source evidence, call identity, argument order, runtime traps,
   rollback, cancellation and the independent instruction audit.
