# Schwa after M6E3B

**A shared loan can hide its implementation.** The eight-byte
predicate needs only its callback index and threshold. The dynamic
walk matches every executable byte. Its helper name and the
[recursive stream targets](#streams) remain open. Next test
[exact table layout](#next-composition-tests).
See the [mission](../MISSION.md),
[E3B decisions](M6E.md#m6e3b-structural-destruction)
and [measurements](../SCHWA-CHANGES.md#hiding-a-borrowed-implementation).

| Order | Change | Exit test |
|---|---|---|
| Done | Freeze direct and shared WAT targets | 517 and 579 bytes |
| E3B done | Bound cleanup, remove redundant work | Depth 16 passes |
| First library done | Import a checked slice kernel | 111 and 137 bytes |
| Linear loans done | Unify record and handle permissions | 98-byte WAT |
| Second library done | Share one point reader | 643-byte WAT |
| Cost review done | Share compiler work | 382,889 bytes, same WAT |
| Drawing scope done | Protect cleanup through exits | 168-byte WAT |
| LF1 done | Move and split linear fields | Two layers, disposal and transfer |
| LF2 done | Keep snapshots on the stack | 708-byte WAT and exit traces |
| LF3 done | Consume an opaque owner | 596 and 623 bytes, same client |
| LF4 done | Consume a hidden receiver | 685-byte WAT, one dispatch |
| Streams frozen | Recursive chains, two WAT targets | 777 and 782, gaps open |
| Libraries done | Hide per-value dispatch | 755 bytes, same delivery client |
| Ownership done | Store an opaque child | 690, 717 and 849 bytes |
| Loans implemented | Eight-byte predicate | 238 core bytes, name gap open |
| Next | Preserve a chosen index layout | Both jobs targets |
| Network | Review common links, depth and host | Ordered stream release |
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

At E3A the heap call returned 42 and the frame call failed with
`S6005`. A direct field read still worked. The second library fixed
this distinction. Both REPLs now return 42 in all three cases.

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
- E3B made `allocation-source` optional. The borrowed predicate review
  retired it. [Release](../meta/checked-runtime.schwa#L118) takes
  address and size. Keep the true allocation size where erasure hides
  it and the allocator needs it. Omitting the source word brought the
  counter and stepper down to 16 and 24 heap bytes after rounding.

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

**Both pilots complete.** The [loader](../schwa/build.schwa) checks
import modes and verifies dependencies before clients. The
[checker](../schwa/checked.schwa) keeps the call contract visible when
expanding a body. The [session](../schwa/session.schwa) rechecks the
graph before publishing an edit.

### Split a working program

The [kernel](../examples/lib/words.schwa) and
[client](../examples/prefix-sum.schwa) use ordinary Schwa headers.

```scheme
(library (examples lib words) (checked)
  (export total))

(func inline (total [xs (slice i32)]) -> i32 (effects read)
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
```

```scheme
(module (examples prefix-sum) (checked)
  (import (examples lib words)))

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

In the first pilot,
[library functions](../schwa-manual/language.md#checked-libraries)
took no ownership. Libraries cannot retain views, name client globals
or declare host functions. Drawing adds private numeric globals with
literal initializers and checks exported macros at each use. The
[tool](../tests/checked-tool.mjs) shows parameter permissions, inferred
and published effects, source of the bound, escape and ambient access.
[Edit tests](../tests/library-session.mjs) cover both session engines
and the self-hosted file loader. The second pilot extends this
contract to nominal parameters and owned results.

### Place syntax and linear loans

**Complete.** State the ownership decision in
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
single integer. Keep linear handle loans inside checked module
functions until their library and host boundaries are reviewed.

### Second pilot

**Complete.** The [library](../examples/lib/points.schwa) exports
`point`, `make-point`, `read-x` and `frame-x`. The
[client](../examples/point.schwa) uses the public operations.

```scheme
(with-owned ([p (make-point x y)])
  (read-x p))
```

An exported checked layout gives the client a name for the type.
The library retains the fields, construction and representation
queries. Each direct function signature can lend, exclusively borrow
or consume a place and may return ownership. A client can infer the
owner, pass it on or release it without supplying an allocator or size.
An imported consuming procedure can serve as a cleanup action.

The original pilot fixed release at `write release` for numeric layouts.
[LF3](#lf3-opaque-library-composition) extends that contract to private
ownership trees. Record the release site's layout dependency even
when its type came from an inferred binding. The
[replacement test](../tests/point-session.mjs) moves the first field
to offset eight and doubles the allocation stride. The unchanged
client releases 10,000 points, then survives two incompatible edits
and a return to the original layout. The
[connection tests](../tests/point-library.mjs) cover declaration
identity, re-exports, exclusive access and consuming functions.
The [tool](../schwa-manual/tools.md#checking-a-prefix) reports the
type's library, permissions, result, loan and cleanup contracts.

## 3. Make storage a decision at construction

**Shared reader complete.** The library builds the temporary point
inside `frame-x`. Its body calls the same `read-x` as the heap client.
The frame grants a shared loan only. A borrowed parameter cannot be
stored, returned, mutated through shared access, thrown or consumed.
Immediate construction runs at its argument position. Inlining
`frame-x` retains the library's private access during construction.
The client receives only the coordinate.

The [whole-module check](../tests/point-wat.mjs) matches the
[independent WAT](../tests/reference-point.wat) in both compilers.
One 7-byte body takes an address and loads a word. All 643 bytes
include the heap and frame runtimes. No representation tag, copy or
dispatch is needed. A general way for a client to choose frame
storage for an abstract construction remains open. Require a real
client that needs to perform more than one operation in that scope.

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

### Drawing scope

**Complete for the CPU pilot.** The
[one-word trial](../tests/drawing.mjs) uses a private linear handle
with `with-cleanup`. A handle ensures one consumption. Keeping both
operations and the saved binding private prevents the client from
choosing which scope to close. The trial needs calls to the acquisition
and disposal functions.

The [checked drawing library](../examples/lib/drawing.schwa) uses a
narrower operation for scalar state. `(with-saved (clip ox oy) body ...)`
binds a single anonymous linear record in three Wasm locals. There is
no source operation for opening it, passing it on or restoring it by
hand. This provides nesting by construction. Keep `with-cleanup` for
resources that require a consuming function. Neither operation knows
about drawing.

The [checked client](../examples/drawing.schwa) matches the independent
[168-byte WAT](../tests/reference-drawing.wat). The normal path uses
direct saves and restores. Effects determine whether a handler is
required. The [ordinary transform](../ggg/transform.schwa) now uses
the same exit handling. Its public push and pop have retired.
`with-clip` and `with-translation` now protect their own state too.
Two ordinary UI libraries still use a cross-function clip pair.
Revisit them when replacing their split begin/end interfaces.

The [turntable](../examples/turntable.schwa) follows Studio's frame
and time conventions. Its [tests](../tests/turntable.mjs) change just
the camera, exit before publishing a frame, preserve the existing
movie and reject escaping camera references. See the
[measurements](../SCHWA-CHANGES.md#drawing-scope) and
[scope contract](../schwa-manual/language.md#drawing-scopes).
Host I/O, encoding and GPU review remain separate work.

## 5. Reopen recursion and finalization separately

### LF1. Linear fields and consuming decomposition

**Complete for concrete records in a checked module.** A connection
owns a ticket. An HTTP wrapper owns the connection. Canceling the
wrapper must settle the ticket. Detaching the connection must preserve
it. Both paths return the wrapper's allocation. The
[example](../examples/linear-fields.schwa)
uses an in-memory receipt to make settlement observable.

```scheme
(handle ticket i32 (linear))
(layout connection [auth ticket] [received i32])
(layout http [below (@own connection)])

(func (dispose! [c (@own connection)])
  (split-owned (mem c) ([auth t] [received n])
    (ack! t n)
    (free! mem)))

(func (detach [h (@own http)]) -> (@own connection)
  (split-owned (mem h) ([below c])
    (free! mem)
    c))
```

A linear product explains both operations. Construction combines
obligations. Decomposition replaces one unborrowed owner with the
individual obligations and the right to return its allocation. There
is no live record with a missing field. The client can use
`(with-cleanup ([h (open-http id n) dispose-http!]) ...)` without
knowing which layer owes an acknowledgement. The issuer remains
responsible for what `unwrap` does with the underlying integer.

- Reuse the existing loan, move and control-flow checks. Field access
  lends. Only the owner can split. Capture the requested fields before
  the allocation can be reused. Allow `free!` on the storage binding
  exactly once. The
  [language guide](../schwa-manual/language.md#linear-fields-and-split-owned)
  gives the full rules.
- Determine structural release eligibility while planning the layout.
  A direct or nested linear handle rules out `free!` and `with-owned`
  on the whole record. Keep the existing structural release strategy
  for plain trees. Generate no release helper for a type that requires
  explicit settlement.
- [Tests](../tests/linear-fields.mjs) cover both release orders, moves,
  loans, shadowing, reuse and rejection of bypass. Both session engines
  must invalidate a parent's release when a field changes from `i32`
  to a ticket at the same offset and roll back the rejected edit.

### LF2. Exact lowering and exits

**Complete for the concrete example.** Both compilers reproduce all
708 bytes of the [independent WAT](../tests/reference-linear-fields.wat)
with the [shared allocator](../tests/reference-release-heap.wat).
The [checked source](../examples/linear-fields.schwa) is unchanged.

- Check the split and its whole body first. When the first call
  takes the snapshots as its leading arguments in pattern order,
  feed the loads straight into the call. Keep a local if the body
  reads that value again. In `dispose!`, neither load needs one.
- In `detach`, leave the child on the operand stack under the
  arguments of the parent release. The call returns no value and
  its arguments cannot reassign the child. The load still happens
  before release. Preserve ordinary bindings for other shapes.
- [Tests](../tests/linear-fields.mjs) compare the complete modules,
  exercise reuse and separately trace ticket identity, acknowledgement,
  allocation address, original extent and release order. A registered
  owner is settled once on normal completion, early return, a jump
  or a Schwa exception, including one raised while evaluating a
  return. Failure during a later acquisition settles only the owners
  already registered. The host contract for Wasm traps is unchanged.

### LF3. Opaque library composition

**Complete.** The [delivery client](../examples/delivery.schwa)
can register a consuming procedure without knowing where the ticket
lives or how many allocations that procedure returns.

```scheme
(with-cleanup ([c (open-connection id n) finish!])
  (received c))
```

- The defining library can use `split-owned`. An import, re-export
  or macro expanded in a client cannot grant that permission. Handles,
  fields, extents and release helpers stay private.
- Infer the release promise once from the layout plan. Publish
  `structuralRelease` and, when true, `cleanupEffects` on the opaque type
  and its owned results. Structural release requires `write release`
  and adds `read` for owned children. A handle anywhere in the tree
  rules out structural release. A named consumer has its own ordinary
  effect bound. No public destructor slot or runtime descriptor is needed.
- Both compilers match the complete
  [596-byte WAT](../tests/reference-delivery.wat)
  for the [flat record](../examples/lib/connections.schwa) and the
  [623-byte WAT](../tests/reference-delivery-nested.wat) for its
  [two-allocation replacement](../tests/fixtures/connections.schwa).
  The [test](../tests/delivery.mjs) changes just the imported file
  behind the same interface, including for a client with an early exit.
- [Session tests](../tests/point-session.mjs) check both engines and
  exercise file replacement in the self-hosted session. Even an
  inferred owner depends on the layout. Widening the effect bound
  and then withdrawing structural release both recheck the client.
  Failed edits leave the old program running.

### LF4. Consuming existential opening

**Complete.** A caller can now settle an obligation hidden in a
package. The [jobs example](../examples/jobs.schwa) shares this code
between a pending job with a ticket and a completed one with a ticket
and a count.

```scheme
(layout job (exists J)
  [finish (fn [p (@own J)] (effects read write release))])

(func (finish! [j (@own job)]) (effects read write release)
  (unpack-owned (p j) (call (job.finish p) p)))
```

- Keep `unpack` as a loan. `unpack-owned` spends a named owner and
  binds a fresh linear receiver. Only a consuming slot from the same
  opening may receive it by ownership. The ordinary rules for loans,
  evaluation order, live obligations and effects apply. A callback can
  use `split-owned` on the concrete record. The caller cannot extract
  hidden fields or substitute a different receiver.
- A consuming slot rules out structural release of the package and
  any enclosing record. Keep linear handles and owned children in the
  concrete tail of such a package. Structural packages retain their
  common owned links and mandatory size word. A consuming implementation
  already knows its extent. Omit the size unless needed.
- Both compilers match the entire
  [685-byte WAT](../tests/reference-jobs.wat). One index at offset zero,
  one receiver address and one 12-byte dispatcher suffice. The concrete
  jobs use 8 and 12 bytes. Opening adds no pointer, tag, allocation or
  call.
- [Tests](../tests/jobs.mjs) cover saved slots, lending before transfer,
  alternative consumers, child settlement, failures and early exits.
  [Session edits](../tests/existential-session.mjs) change receiver
  permissions and effect bounds, including an edit that invalidates
  structural release of a parent with unchanged Wasm types. Both
  engines preserve the last accepted program after a rejected edit.

### Streams

**Two independent targets frozen. Whole-module parity remains open.**
A private CPU stream already supports a chain of runtime-selected
depth in [checked Schwa](../examples/stream-chain.schwa). The prefix
is complete before either implementation is declared.

```scheme
(layout stream (exists S)
  [turn   (fn [s (@mut S)] -> i32 (effects read write))]
  [finish (fn [s (@own S)] (effects read write release))])

(layout leaf (sub stream) [auth ticket])
(layout layer (sub stream) [auth ticket] [below (@own stream)])
```

A leaf needs no link. A layer always owns a previously constructed
stream. Fresh parents and immutable ownership links rule out cycles.
The caller registers one cleanup regardless of depth.

```scheme
(with-cleanup ([s (build n) finish])
  (turn s))
```

The concrete layer splits its owner, marks its ticket, consumes its
child, marks the same ticket again and releases its own storage. Its
implementation sets that order. The checker rejects dropping the child,
transferring it twice or substituting structural release. A type-correct
reordering could still break the protocol, so the
[test](../tests/stream-chain.mjs) checks each event.

| Independent target | WAT bytes | Checked bytes | Difference |
|---|---:|---:|---:|
| [Shared](../tests/reference-stream-chain.wat) | 777 | 809 | +32 |
| [Loop](../tests/reference-stream-chain-loop.wat) | 782 | 797 | +15 |

The shared target builds recursively. The second builds
in a loop and dispatches at the call sites. Both turn and finish
recursively. Both store adjacent callback indices together. The checked
call-site variant still builds recursively. The
[measurements](../SCHWA-CHANGES.md#recursive-stream-targets) favor the
loop for speed and stack depth on this host. Keep both targets.

**Work toward exact WAT.** Try a loop carrying a single owner from
one iteration to the next. Every back edge must supply a replacement
of the same type. No stale loan may survive the move, and every exit
must account for the live owner. First try to express this with existing
checked control flow. The obvious `set!` of an owner fails with
`S6005`. Also investigate combining adjacent immutable callback stores
after table assignment, retaining the original type checks. Preserve
the order of child access, marks and releases. Prove a snapshot can
be read later before delaying its load. Keep these as general problems.
Do not introduce a special stream form or change a reference to close
the gap.

### Next composition tests

Keep the [two tests](#the-target) together. Freeze each independent WAT
before implementing the feature. Record the natural checked spelling as
well as the closest safe spelling. Keep a missed target open, even when
the result, size or speed matches.

1. **Private existential records in checked libraries. Complete.**
   The [third implementation](../tests/fixtures/dynamic/connections.schwa)
   selects a representation for each connection. Two live values
   can make different choices. All five public names, effect bounds
   and refusal of structural release agree with the
   [flat library](../examples/lib/connections.schwa). The unchanged
   [delivery client](../examples/delivery.schwa) borrows via `received`
   and consumes via `finish!`. The natural spelling matches the complete
   [755-byte target](../tests/reference-delivery-existential.wat)
   in both compilers. The two client bodies match all three targets.

   Only the defining library can extend the prefix, construct, pack,
   open or inspect the record. The [tests](../tests/delivery.mjs)
   include early returns, aliases, re-exports, macro expansion and
   even an unused `(unpack (p c) 42)`. Repeated receivers must all be
   shared loans of one opening. Refuse other combinations at declaration.
   [Descriptions](../tests/checked-tool.mjs) hide slots and private types.
   [Session edits](../tests/point-session.mjs) recheck permission and
   effect changes at the same Wasm ABI and preserve the last good program.
   See the [client exercise](../SCHWA-CHANGES.md#private-existential-records).

2. **Ownership across libraries. Complete.** The
   [parcel library](../examples/lib/parcels.schwa) owns an imported
   opaque connection, lends it to `received` and transfers it to
   `finish!`. Only the parcel library may split the parcel. It cannot
   inspect or split the child. Implementing another library's
   existential interface remains a separate decision.

   The [client](../examples/parcel.schwa) and wrapper stay the same
   for flat, nested and dynamic connections. The natural spelling
   reproduces the [reference](../tests/reference-parcel.wat) with each
   of the three existing connection implementations. The
   [comparison](../tests/parcel.mjs) checks all bytes, early returns,
   exceptions and heap recovery. [Boundary tests](../tests/point-library.mjs)
   require the same declaration through aliases, preserve optional and
   shared release plans and count depth across imports. [Session
   edits](../tests/point-session.mjs) check that child permissions,
   effects and release eligibility reach the wrapper and its caller.
   See the [client exercise](../SCHWA-CHANGES.md#ownership-across-libraries).

3. **Hide a loan. Implemented, one debug name open.** A prefix with
   neither a size nor a consumer admits shared loans only. The
   [caller](../examples/borrowed-predicate.schwa) supplies a frame.
   The walker takes its existing address, loads the selected callback
   once and applies it at every visit. The record holds one index and
   one threshold. Both `select` arms must fit the same slot, concrete
   receiver and effect bound. A new opening introduces a fresh witness.
   The [tests](../tests/borrowed-predicate.mjs) refuse escaping loans
   and callbacks, mixed openings, ownership recovery and release.

   The [direct walk](../examples/static-predicate.schwa) matches the
   [96-byte target](../tests/reference-static-predicate.wat). For the
   [dynamic target](../tests/reference-borrowed-predicate.wat), separate
   decrement and read take two extra bytes. An explicit `local.tee`
   matches all 238 bytes through the code section. The complete files
   are 288 vs 282 bytes. The private helper is named `region-object`
   where the WAT uses `reserve`. Keep the frozen names. Investigate
   general control of the name section at the next linker review.
   The point reference also needs to retain its existing helper name.

   The [owned example](../examples/predicate.schwa) keeps the size
   needed for structural release and uses 12 bytes before rounding.
   Retired `allocation-source` on the single heap. A prefix field
   `[who i32]` initialized with `[who 1]` preserves the ABI. Multiple
   allocators would require a checked connection between allocation
   and release. See the
   [client exercise](../SCHWA-CHANGES.md#hiding-a-borrowed-implementation).

4. **Exact table layout.** Retain the [jobs target](../tests/reference-jobs.wat)
   with a reserved null entry. Also test its two non-null callbacks
   at indices 0 and 1. The review found two 685-byte modules that
   differed in four bytes and had identical receipts and heap recovery
   across 24,000 calls. Schwa reserves entry zero.
   Investigate how to express both layouts and orders independently
   of first use. Preserve nullable and session conventions. No source
   switch until the independent targets establish what is needed.

5. **Real streams.** Reassess [the network ABI](../ggg/net/stream.schwa#L104)
   separately. The common prefix has mutable state and embedded queues.
   [Release](../ggg/net/stream.schwa#L141) unwatches and ends the layer,
   releases the child, then error storage, queues and the record. The
   implementation must enforce this order. A mutable `on-destroy` loan
   cannot settle hidden fields.
   [E3C stays retired](M6E.md#m6e3c-existential-finalization).

   Review a common optional self link if a shared traversal or the
   chosen ABI requires one. Defer mutual recursion and link replacement.
   For bounded stack use, test construction, turn and disposal separately.
   An iterative alternative must preserve observable order and account
   for extra writes and storage. Keep registration out until it transfers
   ownership or holds a tracked loan. Review host calls, non-reentry,
   failure and trap recovery before moving
   [TCP cleanup](../ggg/net/tcp.schwa#L247) into a checked scope.
   A trap can bypass cleanup.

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

The [current core](../SCHWA-CHANGES.md#hiding-a-borrowed-implementation)
is 387,301 bytes, 1,543 below E2 and 42,121 (+12.20%) above M0.
Keep the 5,000-byte growth reference from E2. Compare the next change
to the borrowed predicate implementation.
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
   recomputed. The point pilot shared the scalar and slice checks.
   A cache allocated only for explicit effect bounds saved 7,996
   requested bytes on fixed compiler input. After alignment the saving
   was 104 bytes, peak was unchanged and the compiler grew 27 bytes.
   Keep the existing slot. Revisit when changing the function layout.
2. **Cleanup generation, measured.** Keep eager checking. Delaying
   private bodies saved 55 microseconds on twelve unused layout levels
   but added 247 bytes and saved no time when an unused user function
   disposed of the object. Separate storage for the plan increased
   code size without reducing peak memory. LF1 tracks a contained
   handle's field name in the layout pass and skips the helper for
   any enclosing owner that requires explicit settlement. Keep the
   [deep, wide and unused cases](cleanup-cost.mjs).
3. **Shared construction, done.** Generated unary functions use
   the same paired parameter arrays as source functions. The checked
   pass shares field construction for frame and owned records. Keep
   the two independent release comparisons and cancellation tests.
4. **Imported walks, measured.** Use [call-cost.mjs](call-cost.mjs)
   with `--walks` for one and 500 sites. A smaller context saved
   264 bytes per site but required shared state and showed no consistent
   speedup. Keep independent source checking. Before adding an inline
   cache, measure the form and expression allocations and demonstrate
   fresh logical bindings, source evidence, ordering, traps, rollback,
   cancellation and the separate instruction audit.
5. **At the next cost review**, measure smaller temporary indexes on
   short inputs. One inline walk crossed a 32 KiB arena boundary.
   Measure the distribution across examples before adding any special
   case. For large builds, profile instruction traversal after the
   linker changes. Require unchanged names, diagnostics and complete
   client modules in both experiments. Tailwind crossed one more 32 KiB
   chunk with the drawing macros. Profile scope expansion and emitted
   handlers on the same sources before changing their representation.
   Preserve the exact global and direction in the instruction audit.
   Three of eight fixed-input comparisons crossed 1% for borrowed
   predicates. None repeated on the same CPU and module load order.
   Keep testing both orders. Profile linking and instruction encoding
   on the frozen input before attributing a shift to loan checking.
6. **LF1 timing follow-up, measured.** Both LF2 [fixed-input
   medians](../SCHWA-CHANGES.md#compilation-time) stayed within 1%.
   The 0.37 ms rise on tiny did not repeat. Keep the separate Wasm
   startup and compiler entry measurements for investigating changes
   in fresh-process timings.
7. **LF3 timing follow-up, measured.** The fixed-input
   [increase on one CPU](../SCHWA-CHANGES.md#lf3-compilation-time)
   reversed when the new compiler was constructed first. Both CPUs and
   [both orders](../SCHWA-CHANGES.md#lf4-compilation-time) stayed within
   1% at LF4. Keep measuring both orders with alternating execution.
8. **Import processing, measured.** The command-line core removes
   numeric parsing from the compiler's dependencies. Reuse scratch
   storage only after recursive loads. Keep [the timing
   cases](import-cost.mjs) and [rollback tests](../tests/library-session.mjs).
   A large filter followed by many small filters still clears the
   largest table each time. Measure that mix before changing the map
   representation. Keep checking unused bodies and preserving private
   layout boundaries. See the [comparison](../SCHWA-CHANGES.md#space-and-work).
