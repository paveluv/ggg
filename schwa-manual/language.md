# The language

The core of schwa: how a file begins, what can be defined, and what an
expression can be. Read this file first, then [places.md](places.md).

## What it is

Schwa is WebAssembly's text in folded form, with names, types that are
found for you, constants, layouts of memory, macros and libraries. A
form's head is an operator, a macro, a function to call, or any
WebAssembly instruction by its own name. Nothing is hidden: what you
write is the instructions you get.

```scheme
(func (glow [lit f32] [s f32]) -> f32
  (if (< s lit)
      (min 1.0 (/ s 0.2) (/ (- lit s) 0.2))
      0.0))
```

A module's shaders are functions of the same language: the compiler
writes them for the GPU as well ([shaders.md](shaders.md)).

## Checked prefix pilot

The [client](../examples/prefix-sum.schwa) owns the buffer. It checks
the length and lends a view to a [library](../examples/lib/words.schwa).

```scheme
(module (examples prefix-sum) (checked)
  (import (examples lib words)))

(buffer words i32 4096)

(func (sum [n i32]) -> i32
  (total (slice-prefix words n)))

(expose "sum" sum)
```

The library knows the length in elements. It cannot name the client's
buffer or retain the view.

```scheme
(library (examples lib words) (checked)
  (export total))

(func inline (total [xs (slice i32)]) -> i32 (effects read)
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))
```

The caller supplies an `i32` count. Both −1 and 4097 trap before any
load. Zero skips the loop. A full prefix visits all 4096 elements once
in order. The sum wraps like `i32.add`. See
[how to inspect the proof](tools.md#checking-a-prefix).

- A private `(buffer name i32 count)` uses a nonnegative literal count.
  Its name gives a view of that many elements, read-only by default.
  To write, [borrow it exclusively](#borrowing-slices).
  An empty buffer is valid. `(^ words)` is an error.
- `(slice-prefix view n)` evaluates the view and then the `i32` count,
  once each. It traps unless `n <=u length`. A nested prefix must fit
  its immediate parent. The count stays fixed if the variable that
  supplied it changes. `(slice-len view)` gives that count in elements.
- `(each (p view) body ...)` evaluates the view once. Each iteration
  borrows one element with the view's permissions. `(^ p)` reads it.
  The loop index is private. An empty view skips the body.
  `(continue)` ends this iteration and advances once. `(break)`
  ends the innermost walk. Both release the current element and
  restore any [frames](#frame-regions) crossed by the transfer.

Use `(checked)` first. A module can follow it with
[imports](#checked-libraries) and
[audio profiles](#checked-effects-and-audio-profiles).
Exposed functions take scalar parameters and return a scalar or
no value. Internal functions can also pass and return
[sealed records](#sealed-sums),
[handles and callbacks](#handles-and-checked-callbacks) and
[linear values](#linear-values-and-cleanup). They can
borrow slices as parameters and allocate [temporary storage](#frame-regions)
including [checked vectors](#checked-vectors). The scalar types are
`i32`, `i64`, `f32` and `f64`. Use local calls, numeric expressions,
`let`, `begin`, `if`, `select`, `return`, `drop` and local updates.
Expression macros must expand into supported forms. The compiler checks
both branches and unused functions. It accepts reviewed numeric
host functions. It rejects unchecked imports, raw addresses, raw loads
and stores, shared memory and the three-part `each`. Ordinary modules
keep that walk.

Checked modules reserve the names of checked operations at the
top level. For example, naming a function `vec-count` or a macro
`slice-at` gives `S4000` at the declaration, even if unused. Rename
the declaration and its uses. A local variable may still have the
same name as an operation.

**Host contract.** A successfully instantiated module uses unshared
Wasm32 memory. The host can initialize the declared scalar buffers
through the memory export between calls. During a call it must neither
access memory nor reenter the module. Under that contract a checked
slice read or write stays inside its initialized buffer or execution
stops before the access. This guarantee covers CPU code. Programs can
still trap, exhaust resources, loop forever or compute a wrong answer.

Checked modules also accept [static records](#static-rows-and-field-offsets).
The host must leave record bytes untouched between calls, including
private tags, handles and callback indices. The exported Wasm memory
gives a host the power to break this contract. Leave the private
frame arena and heap alone. A Wasm trap bypasses cleanup. Discard the instance
after a trap unless the embedding has a reviewed recovery procedure.
After the entire stack unwinds, the checked REPL resets the private
frame and heap. No address escapes and each new allocation initializes
its contents. This preserves earlier writes to declared buffers.
It cannot replay a skipped user cleanup.

### Checked libraries

A checked library can export functions, [opaque records](#opaque-records)
and hygienic macros. It can import and re-export checked definitions.
Its layer defaults to zero.
The usual [layer rules, filters and prefixes](#libraries-and-modules)
apply. For example, change the client above to use
`(import (prefix (only (examples lib words) total) words:))` and call
`(words:total (slice-prefix words n))`. The permission and effect
checks follow the original declaration through aliases. The same name
in a different library denotes a separate declaration. Checked files
reject conflicting definitions and imports even when a library is
imported whole. Use a prefix or import only the names you need.

- Use numeric scalar parameters or [borrowed slices](#borrowing-slices).
  A shared `(slice i32)` permits reads. A `(mut (slice i32))` borrows
  exclusively. Both loans end when the call returns. Direct functions
  can also accept record places. Return a numeric scalar, one owned
  record or no value. Private functions can also take and return local
  linear handles. The handles and those functions stay private.
- Modules declare buffers and host functions. A library can keep a
  private numeric `var` with a literal initializer. Reading it or using
  `set!` requires the corresponding effect. No library function may
  name client globals, retain a borrow or reenter the host.
- Both compilers check unused functions. They check macro expansions
  in the caller, including the supplied body and private references
  introduced by the macro. Imports between modes and checked
  `internals` imports fail.
- `export` makes a function available to Schwa clients. A module's
  `expose` gives the host a local entry with a scalar interface. Use a
  local wrapper like `sum` to establish the bounds before calling
  a library.
- Choose `func inline` to expand the body at a direct call. Plain
  `func` passes a view as a base and element count. Neither needs a
  descriptor, wrapper allocation or permission flag. In both libraries
  and modules, checked inline functions take scalars or borrowed slices
  and return a scalar or no value.
  Argument evaluation stays left to right, once each. The public
  contract applies to both code shapes.

For example, a library could export the following function.

```scheme
(func inline (inner) -> i32 (effects read) 42)
```

A client calling it in `(func (outer) -> i32 (effects) (inner))`
gets `S6003` even though today's body reads nothing. The library can
change the implementation within its promise. Omit `(effects read)`
to publish the inferred effects instead. A change to that summary is
an interface change. Use [describe](tools.md#checking-a-prefix) to
inspect both the current implementation and the public contract.

### Drawing scopes

A drawing operation can change the current world for the duration of
a body. The [checked library](../examples/lib/drawing.schwa) exports
`with-world` and three readers. Its private `enter!` takes an `i32`
clip word and two `f32` coordinates. Arguments are evaluated once,
left to right, in the incoming world.

```scheme
(func (draw [bits i32] [x f32] [y f32]) -> f32 (effects read write)
  (with-world (bits x y) (sample)))
```

The [renderer](../examples/drawing.schwa) reads the current world
through `clip-word`, `origin-x` and `origin-y`. A nested draw sees
its own world. When it finishes, the caller sees its previous world,
including when the body returns early.

Inside the library, define the scope as a hygienic macro.

```scheme
(var clip i32 0)
(var ox f32 0.0)
(var oy f32 0.0)

(macro (with-world (bits x y) body ...)
  (with-saved (clip ox oy)
    (enter! bits x y)
    body ...))
```

- `(with-saved (g ...) body ...)` needs at least one distinct,
  mutable numeric global and a nonempty body. Each name must belong
  to the library where it was written. A local or duplicate target gives
  `S6002`, as does a foreign target. Macro arguments retain their
  original binding identities.
- The compiler saves each field once in a private Wasm local. Together
  the locals hold one linear snapshot. The body has no way to name,
  move, discard or restore it. The compiler consumes the snapshot by
  restoring all its fields on each completing path out of the scope.
  Other changes such as appending drawing records persist.
- The result or outgoing operands are evaluated before restoration.
  Each transfer restores only the scopes it leaves, innermost first.
  The same [exit rules as frames](#frame-regions) cover returns,
  branches, loop exits, tail calls and exceptions. A trap bypasses
  cleanup. Discard the instance under the checked host contract.
- A checked save needs both `read` and `write`. The generated stores
  cannot throw. A checked body proved free of exceptions and host
  calls needs no handler. The [complete WAT](../tests/reference-drawing.wat)
  uses three locals, direct global operations and one renderer call.
  Ordinary CPU code may also use `with-saved`. It keeps a handler.

For a larger example, the [turntable](../examples/turntable.schwa)
owns movie storage. Its [timeline](../examples/lib/timeline.schwa)
supplies the temporary camera, frame index, seconds and fraction of a
turn. Only a completed frame publishes a sample. The camera and its
elements expire with the frame. Returning the numeric heading is safe.

```scheme
(animation movie 60 20 (camera frame time turns)
  (viewpoint! camera turns))
```

For two revolutions in three seconds use
`(viewpoint! camera (/ (* time 2.0) 3.0))`. This CPU example records
whole degrees. The actual graphics library remains ordinary Schwa.

### Opaque records

The [points library](../examples/lib/points.schwa) exports `point`,
`make-point`, `read-x` and `frame-x`. A client can use them without
knowing the representation.

```scheme
(module (examples point) (checked)
  (import (examples lib points)))

(func (heap-x [x i32] [y i32]) -> i32
  (with-owned ([p (make-point x y)])
    (read-x p)))
```

`make-point` returns `(@own point)`. The binding in `with-owned`
registers release. Passing `p` to `read-x` lends it for the call.
Alternatively, bind it with `let` to transfer it elsewhere or
release it explicitly with `free!`. In a non-inline function
these three parameter types specify the entire permission.

| Parameter | Caller supplies | Callee may |
|---|---|---|
| `[p (@ point)]` | Shared access | Read and lend shared access |
| `[p (@mut point)]` | Exclusive access | Read, write and lend |
| `[p (@own point)]` | Ownership | Transfer, return or release |

Each argument is one address. Only the defining library can use the
fields. A client with an exclusive loan may call an exported mutator
if one exists. Neither a loan nor an owner reveals the size, field
names or offsets. A parent may hold an [owned field](#owned-fields)
of an imported type. Its one word stores the child's address. The
client cannot construct an imported record with `new` or `new-owned`,
embed it by value, store a loan to it, put it in a buffer or static
row, or query its representation.
A prefix or re-export preserves identity. Another library's `point`
is a different type, even if it has the same fields.

A checked library can use numeric scalars, private linear handles
and owned children of earlier local or imported layouts in a nonempty
record. It can also implement a private
[existential record](#checked-existential-records).
Only the defining library may extend its prefix, construct a concrete
record, pack it or open it. This holds even when the opening ignores
its receiver. A macro expanded in the client has the client's rights.

The compiler infers a **structural release contract** for each opaque
type from its fields. The contract follows the type through prefixes,
re-exports and inferred results. A caller can inspect it with
[`describe`](tools.md#checking-a-prefix).

| Structural release | Cleanup effects | What the caller can do |
|---|---|---|
| Permitted | `write release` | Use `free!` or `with-owned` |
| Permitted | `read write release` | Same, allowing reads during release |
| Explicit consumer | No structural action | Transfer or return the owner |
| Shared loans only | None | Lend to another shared parameter |

The compiler supplies the allocator and original extents. Following
child links needs `read`, even if a particular optional child is
absent. A linear handle anywhere in the tree requires explicit
settlement. Only the defining library can use `split-owned`. Changing
the permission or its effects rechecks callers even when all Wasm
signatures and field offsets stay the same.

For example, the [delivery client](../examples/delivery.schwa) needs
only a constructor, a reader and a consuming procedure.

```scheme
(func (deliver [id i32] [n i32]) -> i32
  (with-cleanup ([c (open-connection id n) finish!])
    (received c)))
```

Here `open-connection` returns `(@own connection)`. The client can
borrow it for `received`. On exit, `finish!` consumes it. An action
registered with `with-cleanup` must consume exactly that type, return
no value and allow neither exceptions nor host calls in its published
effects. The [flat library](../examples/lib/connections.schwa),
[nested replacement](../tests/fixtures/connections.schwa) and
[dynamic replacement](../tests/fixtures/dynamic/connections.schwa)
all settle one ticket per delivery. In all three, the client must
use a consumer such as `finish!`. Calling `free!` would lose the ticket.

The dynamic library chooses the representation at each call to
`open-connection`. A connection with zero bytes omits the count.
The two cases share this prefix and reader inside the library.

```scheme
(layout connection (exists C)
  [read (fn [c (@ C)] -> i32 (effects read))]
  [finish (fn [c (@own C)] (effects read write release))])

(func (received [c (@ connection)]) -> i32 (effects read)
  (unpack (p c) (call (connection.read p) p)))
```

The client passes one address in all three implementations. It need
not know whether the library reads a field or calls a function.

The [parcel library](../examples/lib/parcels.schwa) takes the next step.
It accepts a connection from its caller and owns it until dispatch.
Its reader can lend the connection. Its consumer splits the parcel,
hands the child to `finish!` and returns the parcel's own storage.

```scheme
(layout parcel [body (@own connection)] [header i32])

(func (enclose [c (@own connection)] [header i32]) -> (@own parcel)
  (effects alloc write)
  (new-owned parcel [body c] [header header]))

(func (total [p (@ parcel)]) -> i32 (effects read)
  (+ (received (parcel.body p)) (parcel.header p)))

(func (send! [p (@own parcel)]) (effects read write release)
  (split-owned (mem p) ([body c])
    (finish! c)
    (free! mem)))
```

The [caller](../examples/parcel.schwa) manages one obligation.

```scheme
(with-cleanup ([p (enclose (open-connection id n) header) send!])
  (total p))
```

An early return settles the ticket and releases both records.
The connection's private layout and settlement procedure can change
together. The wrapper needs only the connection's public contract.

The points library can also build a plain point in a frame. Its
inline `frame-x` uses the very same `read-x` as the heap client.

```scheme
(with-frame (r)
  (let ([p (new r point [x x] [y y])])
    (read-x p)))
```

Here `(r)` binds a fresh region name. Only `new` needs the name in
this example. The library lends `p` to `read-x` and returns the integer
before the [client](../examples/point.schwa) resumes. The region name
has no value type and cannot be passed to another function.

### Subviews and indexed reads

The [slice example](../examples/slices.schwa) defines these functions
in a checked module with `(buffer words i32 4096)`.

```scheme
(func (get [i i32]) -> i32
  (^ (slice-at words i)))

(func (get-or [i i32] [fallback i32]) -> i32
  (if-some (p (slice-at? words i))
    (then (^ p))
    (else fallback)))

(func (sum-window [start i32] [count i32]) -> i32
  (let ([part (slice-sub words start count)] [sum 0])
    (each (p part) (inc! sum (^ p)))
    sum))
```

Positions and counts are `i32` values in elements. Comparisons are
unsigned. With `n` the length of `xs`, the operations behave as follows.

| Form | Required conditions, in order | On a dynamic miss |
|---|---|---|
| `(slice-sub xs a k)` | `a <=u n`, then `k <=u n - a` | Trap |
| `(slice-at xs i)` | `i <u n` | Trap |
| `(slice-at? xs i)` | `i <u n` | Return `none` |

A subview begins at position `a` of its immediate parent and contains
`k` elements. Its own index zero names the parent's element `a` when
`k` is positive. `(slice-sub words 4096 0)` is a valid empty suffix.
Neither that suffix nor an adjacent buffer grants access to element
4096 of `words`.

Each operation evaluates its operands once from left to right, then
checks its bounds. For `slice-sub` the count expression runs even if
the captured start will fail the first check. A trap constructing the
parent stops evaluation before the child's operands. A failed required
lookup traps even if its result goes unused. An optional miss preserves
all earlier effects and traps.

A required lookup produces one `(@ i32)`. An optional lookup
produces `(@? i32)`. Only the success arm of `if-some` gets a new name
for the proven element. A `let` can copy a view, an element or an
optional result. An explicit place annotation must match the evidence.

```scheme
(let ([p (@ i32) (slice-at words i)] [q p])
  (inc! i)
  (^ q))                      ; reads the original position
```

All these bindings are immutable and cannot leave the function.
`S4000` reports unsupported operations such as reading an unmatched
optional result. `S4001` reports an impossible required range or index.
The compiler uses literal and folded integer bounds and the maximum
length available from the parent. A known optional miss selects the
fallback. Both arms still have to type-check. Other expressions can
require a runtime check.

### Borrowing slices

A slice parameter is one argument. Here `total` shares a view for
reading and `clear!` borrows it exclusively. The caller can use `xs`
again after each call. Only the scalar wrapper is public.

```scheme
(module (examples take) (checked))
(buffer words i32 8)

(func (total [xs (slice i32)]) -> i32
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))

(func (clear! [xs (mut (slice i32))])
  (each (p xs) (set! (^ p) 0)))

(func (take [start i32] [n i32]) -> i32
  (let ([xs (mut (slice i32)) (slice-sub words start n)]
        [sum (total xs)])
    (clear! xs)
    sum))

(expose "take" take)
```

If the host fills the buffer with 1 through 8, `take(2, 3)` returns
12 and clears just 3, 4 and 5. Repeating the call returns zero.
The subview checks run before either helper. Each helper takes two
internal Wasm `i32` parameters, the base byte address followed by
the element count. No descriptor or permission flag is passed.

- A direct call borrows each view as its operand is evaluated, left
  to right, through the end of the call. Multiple shared arguments
  may refer to the same buffer. An exclusive loan rules out every
  competing path, even to a disjoint window of the same buffer.
- In a `let`, `[r words]` shares the buffer. Write
  `[w (mut (slice i32)) words]` to borrow it exclusively. A new
  binding from `w` inherits its rights. Use `[r (slice i32) w]` to
  lend only read access. The exclusive parent `w` is suspended
  until the inner scope ends. Shadowing a name does not end a loan.
- An element from `each`, `slice-at` or a successful `slice-at?`
  match inherits the view's permissions. `(set! (^ p) x)` checks
  the destination before evaluating `x` and stores one `i32`. You
  can read the same `p` in `x`. The binding itself stays fixed.
  A loop releases its element loan at the end of each iteration.
- `S6001` reports conflicting access. For example, inside `clear!`
  a use of `xs` in the walk body competes with `p`. In `take`,
  using `words` while `xs` is live would also fail. Both arms are
  checked. Loans local to a branch end there.
- A call during a loan must respect it through every helper.
  A shared loan permits other readers. An exclusive loan prevents
  even a read through a second path. A direct helper can still
  access another module buffer. For callbacks and hooks the
  [declared bound](#checked-effects-and-audio-profiles) applies to
  all buffers. `no-checks` still rejects calls.
- Views and element places cannot escape through results, records,
  callback signatures or host entries. Passing a raw pair of integers
  in place of a slice fails with `S4000`.

A temporary store destination fixes the address without taking a
separate element loan. For example, given an exclusive `xs` and
the `clear!` above, this clears the slice and writes 7 at the
original index.

```scheme
(set! (^ (slice-at xs i)) (begin (clear! xs) 7))
```

The bounds check runs first. A bad index traps before `clear!`.
Changing `i` while computing the value cannot redirect the store.
If computing the value throws, earlier writes remain and the final
store never runs. The exclusive view keeps storage stable throughout.
If the slice borrows a vector, that vector still cannot grow, shrink
or reserve space during the store.

Binding `[p (slice-at xs i)]` first gives `p` its own loan until the
scope ends. In `(set! (^ p) (begin (clear! xs) 7))` the call then
conflicts with `p` (`S6001`). Reading `(^ p)` is still allowed.

### Frame regions

Use `with-frame` for temporary work. This function returns 2 for zero
elements and `n` for 1 through 16,382. The last eight bytes of the
64 KiB arena are needed for the point.

```scheme
(module (examples scratch) (checked))
(layout point [x i32] [y i32])

(func (total [xs (slice i32)]) -> i32
  (let ([s 0])
    (each (p xs) (inc! s (^ p)))
    s))

(func (scratch [n i32]) -> i32
  (with-frame (r)
    (let ([xs (frame-zeroed r i32 n)]
          [p (new r point [x n] [y 2])])
      (when (= n 0) (return (point.y p)))
      (set! (^ (slice-at xs 0)) (point.x p))
      (total xs))))

(expose "scratch" scratch)
```

- `(with-frame (r) body ...)` introduces a fresh region. Supply at
  least one body expression. Only the innermost region accepts
  allocations. Outer objects remain readable. The region name has
  no runtime value. The compiler saves the mark only if the body
  allocates in `r`. Allocations in nested frames use their own marks.
  The same lifetime rules apply even when the frame compiles away.
- `(frame-zeroed r i32 n)` evaluates the element count once, checks
  it as unsigned against 16,384 before multiplying by four, checks
  remaining bytes and clears the requested words. It gives an
  exclusive slice with the usual [loan rules](#borrowing-slices).
  Zero is valid. Negative counts and insufficient space trap.
- `(new r point [x n] [y 2])` reserves a record and initializes each
  field once in source order. Use [row syntax](#static-rows-and-field-offsets)
  for embedded records. Each field is required exactly once. Read a
  field with its accessor. A finished object is immutable. Pass the
  object or the construction itself to a shared `(@ point)` parameter.
  The call receives the original address. The loan cannot escape by
  return, storage, callback or exception. An exclusive or consuming
  parameter requires rights this allocation does not provide.
- `new` accepts nonempty fixed unsealed layouts with scalar fields,
  handles, closed callbacks, embedded records and required references
  to scoped records of the exact layout. Repeated, narrow, nullable
  and SIMD fields are unsupported. With `(layout link [ptr (@ point)])`,
  `(new inner link [ptr p])` can refer to `p` in an outer region.
  The reverse would leave a dangling reference. The same rule holds
  inside embedded rows. No callback can capture a local environment.
  A [borrowed existential](#hiding-a-borrowed-implementation) can
  pair a checked callback with its explicit receiver in this frame.
- Nested scopes and calls share a 64 KiB [arena](../meta/checked-runtime.schwa)
  per instance when frame allocation is used. It lives in linear memory,
  separate from the Wasm call stack. A mutable global holds the number
  of bytes used. An allocating scope saves that offset in a local.
  Each allocation advances the offset to the next eight-byte boundary.
  Restoring the saved offset reclaims the whole scope. Neither `new`
  nor `frame-zeroed` is allowed in `no-checks`. An invalid region or use of
  a scoped record as a result or scalar argument gives `S6002`.
  Views and element places still cannot escape.

An exit evaluates its operands first, restores only the marks it
crosses, innermost first, then transfers control. This covers the
last expression, `return`, outward `br`, `break` and `continue`.
Checked code accepts named `block` and `loop`, `while` and a `br`
with at most one value. A direct `return_call` must have no slice
or owner parameters or live loans. Its arguments must survive the
transfer.
Indirect tail calls and conditional jumps across a frame are refused.

Use `tag` with numeric payloads and `try`, `catch`, `catch_all`,
`throw` and `rethrow` for [exceptions](#exceptions). A handler outside
the region runs after cleanup, even when evaluating an outgoing
operand threw. A handler starts without earlier bounds proofs.
An allocating frame needs no exception handler when its body cannot
throw. A call qualifies when its verified `effects` declaration excludes
both `throw` and `host`. This applies to functions, hooks, signatures and
existential slots. The arguments and all exit operands must qualify too.
An unannotated call retains the handler because a later edit may change
the body. Normal exits always restore the mark.

In ordinary code, import `(ggg base)` to use `with-frame` with the
existing frame allocator, as in
[`number-at`](../ggg/decimal.schwa). It saves and restores the mark.
The caller remains responsible for the lifetime of raw addresses.
Use `with-frame` for cleanup. The internal `frame-scope` form no
longer accepts user-supplied restore functions (`S6002` in ordinary
code). The compiler relies on the restore being unable to throw.

### Checked vectors

Use `(vec-of r i32)` in a `let` inside [a frame](#frame-regions).
It creates an empty vector. A second binding such as `[a v]` names
the same vector. Always supply a bound name as the vector operand.
No import is needed.

```scheme
(module (examples saved) (checked))

(func (saved [x i32]) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [a v])
      (vec-append-one! v x)
      (with-view! (xs a)
        (set! (^ (slice-at xs 0)) (+ x 1)))
      (let ([first (with-view (xs v) (^ (slice-at xs 0)))])
        (vec-append-one! a 7)
        first))))

(expose "saved" saved)
```

`saved` returns `x + 1`. Keep a scalar across growth as above. To
access an element again, save its index and acquire a new view. After
removal the same index may refer to a different element.

- `(vec-count v)` counts initialized words. `(vec-append-one! v x)`
  evaluates `x` once, reserves space if needed, writes the word and
  then increments the count. If `x` throws, the append publishes
  nothing. Earlier effects of evaluating `x` remain.
- `(vec-reserve! v n)` makes room for **n additional words** without
  changing the count. A negative count, capacity overflow or lack
  of space traps. For a recoverable failure use `(vec-try-reserve! v n)`.
  It returns 1 on success or 0 on failure. Failure leaves the vector
  and frame mark unchanged. For example, after evaluating `x`, use
  `(when (vec-try-reserve! v 1) (vec-append-one! v x))`.
- `(vec-pop! v)` removes and returns the last word. It traps on empty.
  `(vec-clear! v)` resets the count. Both keep the allocated capacity.
- `(with-view (xs v) body ...)` takes a shared slice. Other shared
  views and `vec-count` are allowed. `(with-view! (xs v) body ...)`
  takes an exclusive slice. Read its count with `(slice-len xs)`.
  The usual [loan rules](#borrowing-slices) apply. Both forms fix
  the base and count at entry. The compiler omits unused loads.
  Each new view needs its own bounds proof.
- Until the view ends, any structural mutation through any alias
  gives `S6001`, even a reserve that would fit. An unrelated vector
  can still grow. Only the innermost region can accept growth, so
  appending to an outer vector inside another frame gives `S6002`.
  Reading, popping or clearing it still follows the loan rules.
- An owner cannot escape via a result, field, callback or export.
  Pass a slice or a [scoped owner](#checked-effects-and-audio-profiles)
  to a helper. The ordinary `vec-push!`, `vec-free!` and raw fields
  are outside checked code (`S4000`). `no-checks`
  rejects creation, both reserves, append and pop (`S4002`). It
  allows count, clear and acquiring a view.

Inside a shared view of the whole vector, `(vec-count v)` and
`(slice-len xs)` give the same bound. An alias of `v` works too.
For example, given a vector `v` and an `i32` index `i`, this needs
only the explicit comparison.

```scheme
(with-view (xs v)
  (if (<u i (vec-count v))
      (no-checks (^ (slice-at xs i)))
      -1))
```

The comparison does not prove a bound for a shorter subview, another
vector or a later loan. During an exclusive loan `vec-count` is
forbidden even inside a shared reborrow. Use `slice-len` on the
active view.

The header takes 16 bytes including alignment. Storage grows in powers
of two from 8 through 8,192 words. Each growth copies the initialized
prefix to a new allocation. **Old allocations still consume space**
until frame exit. All vectors, records and temporary slices share the
same 64 KiB. Reserve in advance when space is tight.

### Linear values and cleanup

A linear binding owes exactly one transfer or consumption on each
completing path. Moving a value spends the old binding. A plain `let`
never inserts cleanup. `S6005` reports a missing or repeated use, a
disagreement between branches, or an invalid transfer.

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

In [this module](../examples/linear.schwa), `deposit(39, 3)` returns
42. The account is borrowed for mutation. Passing the voucher consumes
the caller's binding. Only the issuer can `wrap` a fresh voucher or
`unwrap` it to end the obligation. The compiler checks each issuance.
The issuer decides which integers to issue. The voucher is one `i32`
and needs no heap. Use an ordinary handle when copies are legitimate.

- `(new-owned T [field value] ...)` creates an `(@own T)`. Use a
  nonempty, unsealed record. It may also own child records.
  Supply each user field once. Initialization runs in source
  order. The record becomes available only after the last store.
  The private 64 KiB heap rounds up to eight bytes. A failed
  allocation traps.
- `[p (@own T)]` consumes the caller's owner. `[p (@ T)]` borrows a
  live record for reading. `[p (@mut T)]` borrows exclusively.
  Loans extend from argument evaluation through the call. A direct
  function can return an owner or a module-local linear handle. Keep
  both out of aliases, callbacks, tail calls and host interfaces.
  A named local owner or linear handle can move into a heap field.
- Return an owner, pass it on or use `(free! p)` for a structurally
  releasable record. The compiler supplies
  the original size. Heap addresses have no per-object header. A
  frame record cannot be freed this way. To use an owner locally and
  release it on every exit, choose `with-owned`. Its [prelude
  macro](../meta/prelude.schwa) supplies `free!` to `with-cleanup`.

#### Borrowing a linear handle

A linear handle is a value. Its permission determines what the recipient
can do with this issuance. Read the contract at the parameter. The
caller always passes the name without any extra operation.

| Permission | Record place | Linear handle |
|---|---|---|
| Share during the call | `(@ point)` | `(borrow order)` |
| Lend exclusively | `(@mut point)` | `(mut order)` |
| Transfer the obligation | `(@own point)` | `order` |

In [checkout](../examples/linear-borrows.schwa) an open order authorizes
access to the module's running subtotal. The example keeps one subtotal.
The handle does not enforce uniqueness of order numbers or associate
a separate buffer with each number.

```scheme
(module (examples linear-borrows) (checked))
(handle order i32 (linear))
(buffer pending i32 1)
(buffer receipt i32 1)

(func (subtotal [o (borrow order)]) -> i32 (effects read)
  (^ (slice-at pending 0)))

(func (charge! [o (mut order)] [cents i32]) (effects read write)
  (let ([next (+ (subtotal o) cents)]
        [xs (mut (slice i32)) pending])
    (set! (^ (slice-at xs 0)) next)))

(func (finish! [o order]) (effects read write)
  (let ([id (unwrap order o)]
        [xs (mut (slice i32)) pending]
        [ys (mut (slice i32)) receipt])
    (set! (^ (slice-at xs 0)) 0)
    (set! (^ (slice-at ys 0)) id)))

(func (checkout [id i32] [item i32] [tax i32]) -> i32
  (with-cleanup ([o (wrap order id) finish!])
    (charge! o item)
    (when (= tax 0) (return (subtotal o)))
    (charge! o tax)
    (subtotal o)))

(expose "checkout" checkout)
```

The exclusive borrower `charge!` can lend `o` to `subtotal`. When
`subtotal` returns, exclusive access resumes. On either exit,
`finish!` receives ownership and can consume it with `unwrap`.
The three modes pass one unchanged `i32`. No address is taken.

- Use a named live handle, an existing borrower or a binding registered
  with `with-cleanup`. Bind an acquisition before lending it. Loans
  start during argument evaluation and end after the call. Multiple
  shared loans may overlap. An exclusive loan excludes any other use
  of that binding, including in a later argument of the same call.
- A borrower can pass the handle on within its permission. It cannot
  unwrap, replace, store, return, move or register the handle for
  cleanup. A shared borrower cannot lend exclusively. `S6005` reports
  invalid uses. Handle permissions govern the token. Functions still
  declare or infer effects on any buffers they access.
- These forms are for linear handles in direct, non-inline functions
  of a checked module. Loans cannot cross the host, callback or
  checked-library boundary. Copyable handles remain ordinary values.

#### Scoped cleanup

A general cleanup can settle a protocol obligation. This example
writes an acknowledgement when the body exits.

```scheme
(handle ticket i32 (linear))
(buffer last i32 1)

(func (ack! [t ticket])
  (let ([xs (mut (slice i32)) last])
    (set! (^ (slice-at xs 0)) (unwrap ticket t))))

(func (serve [n i32]) -> i32
  (with-cleanup ([t (wrap ticket n) ack!])
    (+ n 1)))
```

- Write `(with-cleanup ([name init dispose] ...) body ...)`.
  The named checked procedure must take exactly that linear value by
  ownership and return nothing. It cannot throw or call the host,
  even indirectly. Its effects count in the caller. A custom action
  receives the entire obligation. There is no additional free.
- Acquire left to right. After each success the scope owns that
  value. The body can borrow a registered record or handle, including
  exclusively. Only its cleanup can consume it. No binding can escape.
- Evaluate the outgoing value, then call the crossed cleanups in
  reverse order on fallthrough, return, jumps and Schwa exceptions.
  This includes failure of a later initializer. The same rules as for
  frames determine when each scope needs an exception handler. Traps
  bypass cleanup. `no-checks` excludes allocation, release and cleanup
  calls.
- Both continuing `if` arms must agree on the remaining obligations.
  Loops, blocks, handlers, short-circuit expressions and matches
  preserve the incoming manual obligations. Settle any local ones
  before crossing their boundary.
- A live manual value cannot cross a possibly throwing or host call.
  This also applies to a consuming argument while later arguments
  are evaluated and to partially filled heap records. Use a cleanup
  scope for risky work or do it before acquisition. Keep a manual
  binding for a choice such as commit or cancel.

### Owned fields

An owned field moves a record into a parent. The parent stores one
pointer and becomes responsible for cleanup. In this [segment
example](../examples/composite.schwa), `start` is required and `end`
may be absent.

```scheme
(layout point [x i32])
(layout segment [start (@own point)] [end (@own? point)])

(func (bounded [a (@own point)] [b (@own point)]) -> (@own segment)
  (new-owned segment [start a] [end b]))

(func (unbounded [a (@own point)]) -> (@own segment)
  (new-owned segment [start a] [end none]))

(func (translate! [s (@mut segment)] [by i32])
  (inc! (point.x (segment.start s)) by)
  (if-some (p (segment.end s)) (inc! (point.x p) by)))
```

- Declare or import child layouts first. A field initializer consumes
  a named, available owner of exactly the declared layout. Aliases of
  one declaration agree. A same-named layout in a different library
  is a distinct type, even at the same size. Bind a computed
  child with `let` first. `none` is also valid for `@own?`. A scoped
  `with-owned` binding already has a cleanup and cannot move.
- The link is fixed. Access lends the child for the expression,
  borrowing call or `let` body. Use `if-some` for an optional field.
  A shared parent lends read access. A named child of an exclusive
  parent suspends other paths through that parent, including siblings.
  A loan keeps every ancestor alive. You cannot return, replace or
  free a child through a projection.
- Composite records live on the heap. Owned fields belong in a
  stand-alone record, a structurally releasable package's prefix or
  a [consuming package](#consuming-an-existential-record)'s concrete
  implementation. The compiler must know who settles each field.
- In a structurally releasable tree, `free!` releases present children
  in reverse field declaration order, then releases the parent.
  `with-owned` does the same on each exit.
  This adds `read` to the heap's `release write` effects. A nullable
  child uses one word and zero represents absence. Release supports
  at most 128 nested ownership edges, including edges across imports.
  An imported child keeps its release contract. When it requires a
  consumer, the parent also needs one. Use a required link in that
  case. Only structurally releasable trees support `@own?`.
- The compiler expands up to three child links directly, counting
  nested and repeated links. At four it shares a private procedure
  for that layout. Each expanded link counts toward the inline limit.
  A call to shared code leaves its body out of the caller.

To share a small release across exits, name a consuming procedure.
For the segment above, the following spelling calls `dispose` on
both the normal and exceptional paths.

```scheme
(tag (lost))
(func (dispose [s (@own segment)]) (free! s))
(func (visit [s (@own segment)] [fail i32]) -> i32
  (with-cleanup ([p s dispose])
    (when fail (throw lost))
    (point.x (segment.start p))))
```

### Linear fields and split-owned

A checked module or library can store a linear handle in a heap
record. The handle keeps its ordinary representation. A parent
can own that record through a required link. The
[working example](../examples/linear-fields.schwa)
models a connection whose ticket must be acknowledged.

```scheme
(handle ticket i32 (linear))
(layout connection [auth ticket] [received i32])
(layout http [below (@own connection)])

(func (open-http [id i32] [n i32]) -> (@own http)
  (let ([t (wrap ticket id)]
        [c (new-owned connection [auth t] [received n])])
    (new-owned http [below c])))

(func (dispose! [c (@own connection)])
  (split-owned (mem c) ([auth t] [received n])
    (ack! t n)
    (free! mem)))

(func (dispose-http! [h (@own http)])
  (split-owned (mem h) ([below c])
    (dispose! c)
    (free! mem)))

(func (detach [h (@own http)]) -> (@own connection)
  (split-owned (mem h) ([below c])
    (free! mem)
    c))
```

- Initializing `auth` moves an available named `ticket` into the
  connection. The field is fixed. `(connection.auth c)` can supply
  a `(borrow ticket)` parameter, or a `(mut ticket)` parameter when
  access to the parent is exclusive. A loan keeps the whole path
  alive. Even an exclusive loan cannot move or replace the ticket.
- Write `(split-owned (storage owner) ([field local] ...) body ...)`.
  The owner must be a named, unborrowed, manually held `(@own T)`.
  This consumes it. Bind every linear field exactly once. Other
  fields are optional in the pattern. All bindings must be distinct.
  Listed fields are snapshots taken in pattern order before the body.
  A nonempty pattern requires `read`.
- The only use of the storage binding is `(free! storage)`, exactly
  once. This returns just the original allocation and requires
  `release write`. The body can release it before using the snapshots.
  In `detach` the connection outlives the HTTP record. The last
  expression supplies the result. On every completing exit, transfer
  or consume each linear part and release the storage. The usual
  [cleanup rules](#scoped-cleanup) apply to calls and failures.
- A linear handle anywhere in the ownership tree prevents structural
  release. Here `(free! h)` and `with-owned` would lose the ticket.
  Use `(with-cleanup ([h (open-http id n) dispose-http!]) ...)`
  to register a consuming procedure. Only that procedure may consume
  the scoped owner. Keep a manual binding to choose between disposal
  and detaching.
- Splitting requires a local concrete layout, either stand-alone or
  implementing a package with a consuming slot. You cannot split an
  optional child or bind a callback as a split field. A layout needing
  explicit settlement cannot contain optional links or occur behind one.
  Keep these obligations out of frames and raw storage.
  A checked library may export the [opaque owner](#opaque-records)
  and its operations. The handle and the fields remain private.
  Ordinary structural trees retain their existing optional links.

In this example the two field loads in `dispose!` supply the arguments
of `ack!` directly. In `detach` the child stays on the Wasm operand
stack while the call to release its parent executes. Both compilers
match the complete [hand-written module](../tests/reference-linear-fields.wat).
A snapshot used again can still need a local. Releasing and immediately
reusing the allocation never changes a snapshot.

### Checked existential records

A package hides the concrete record behind a shared loan or an owner.
The common prefix holds callback indices. The original address is also
the receiver. The declaration determines which operations are possible.

| Prefix | Construct | What `pack` passes on |
|---|---|---|
| Shared slots, no size | `new` in a frame | A shared loan |
| Size, no consumer | `new-owned` | A structurally releasable owner |
| Consuming slot | `new-owned` | An owner requiring explicit disposal |

#### Hiding a borrowed implementation

In [the borrowed predicate](../examples/borrowed-predicate.schwa), the
caller chooses one of two operations and stores the threshold once.
A walker accepts any implementation through `(@ predicate)`.

```scheme
(layout predicate (exists E)
  [test (fn [x i32] [env (@ E)] -> i32 (effects read))])
(layout threshold (sub predicate) [limit i32])

(macro (make-predicate region flag n)
  (pack predicate
    (new region threshold
      [test (select (function predicate.test above)
                    (function predicate.test below) flag)]
      [limit n])))

(func (run [flag i32] [limit i32] [n i32]) -> i32
  (with-frame (r)
    (walk (make-predicate r flag limit) n)))
```

- Both operations take `[x i32] [env (@ threshold)]` and return `i32`.
  A slot initializer accepts one `function` or a `select` between
  two such functions. Both must implement that exact slot for this
  concrete layout and meet its effect bound, even for a constant
  selector. The test expression runs once in field order.
- With neither a size nor a consumer, every slot takes shared receivers.
  Both layouts admit only shared places and contain no linear fields.
  The first four bytes hold the index. The next four hold the limit.
  The caller needs no heap, allocation metadata or release operation.
- `pack` can hide a direct construction, a frame binding or a shared
  parameter of the concrete type. It preserves the lifetime and leaves
  the original binding usable. Bind the package in a `let` to open it
  locally, or pass it directly. Neither the loan nor an opened callback
  can escape. `free!`, `with-owned` and `unpack-owned` require ownership.
- In `walk`, `(unpack (p f) ...)` introduces a fresh receiver type.
  Save `(predicate.test p)` in a local `test` before the loop and use
  `(call test x p)` on each visit. The table index is loaded just once.
  With a [known predicate](../examples/static-predicate.schwa), an
  inline call needs neither a table nor a record.

#### Hiding an owned implementation

The [owned predicate](../examples/predicate.schwa) adds one word.
It can be returned from a constructor and later released. The
[stream example](../examples/streams.schwa) also uses exclusive loans.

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
  (unpack (p f) (call (predicate.test p) x p)))

(func (run [n i32] [x i32]) -> i32
  (with-owned ([f (make-above n)]) (accepts? f x)))
```

- Declare one witness first. Each `fn` slot requires a receiver of
  the witness type, an explicit effect bound, and optionally numeric
  arguments and a numeric result. Use `(@ E)` for reading, `(@mut E)`
  for exclusive access or `(@own E)` for consumption. Argument order
  is significant. Only shared receivers may repeat in a slot. A second
  receiver alongside an exclusive loan or transfer gives `S6006` at
  the declaration, even if the slot is never called.
- Give each concrete implementation a direct `sub` prefix. Initialize
  every user field. The checker substitutes
  the concrete type in each slot, including unused ones. The slot name,
  receiver permissions and other types must match exactly. The target's
  effects must fit the bound. Ordinary fields can hold numbers or
  non-linear handles. Prefix fields are immutable, even before packing.
- For structural release, put owned children in the common prefix
  and reserve one `allocation-size` field. It holds the read-only
  concrete byte size before the heap rounds up to a multiple of eight.
  The single private heap needs no allocator identifier. If an ABI
  needs a constant word, use an ordinary immutable prefix field such
  as `[who i32]` and initialize it with `[who 1]`. Keep both the package
  and the implementation out of buffers, static rows and embedded
  fields. Only the shared form above admits frame construction.
- On an owner, `pack` consumes the concrete binding. `unpack` borrows a named
  package once. Bind a computed owner with `with-owned` or `let`
  first. Only the former schedules cleanup. The opening can yield
  a scalar or finish without a value. Its receiver and slot values
  stay inside that opening.
- `call` evaluates the slot first, then the arguments left to right.
  A slot can be saved in a local `let`. Every receiver argument must
  come from that same opening, even if two openings borrow the very
  same package. A mismatched receiver or slot reports `S6006`.
  Loan conflicts still report `S6005` and effect mismatches `S6003`.

#### Consuming an existential record

A job carries a ticket. Only its concrete implementation knows how
to settle that ticket. Give the existing callback the receiver by
ownership. A caller needs just the prefix and the callback's contract.

```scheme
(layout job (exists J)
  [finish (fn [p (@own J)] (effects read write release))])

(func (finish! [j (@own job)]) (effects read write release)
  (unpack-owned (p j) (call (job.finish p) p)))
```

In [jobs](../examples/jobs.schwa), the two implementations occupy
8 and 12 bytes. The first word of either allocation is the index of
`finish`. The selected callback receives the original address. It can
use `split-owned` on its concrete record, acknowledge the ticket and
release the storage at its known size. The entire dispatch is

```wat
(call_indirect (param i32) (local.get $p) (i32.load (local.get $p)))
```

- Any slot with an `(@own J)` parameter makes the package linear with
  explicit disposal. This also prevents structural release of a parent
  that owns the package. Use a named consumer directly, transfer the
  owner elsewhere or register the consumer with `with-cleanup`.
- A consuming slot takes a single receiver. Numeric arguments may
  precede or follow it. The slot may return a number. Its declared
  effects apply at the call. An operation that might throw or call the
  host cannot serve as a cleanup. Earlier arguments must remain valid
  until the callee receives them.
- `unpack` still borrows. `unpack-owned` takes a named, unborrowed
  owner of a package with a consuming slot. It moves that owner into
  the fresh receiver. The body can call borrowing slots first. On every
  completing path it must transfer the receiver exactly once through a
  consuming slot from this opening. It can choose between several such
  slots. Neither the receiver nor a saved callback may escape.
- Keep linear handles and owned fields in the concrete tail of a
  consuming package. The common prefix can hold immutable data and
  operations. An optional `allocation-size` adds one initialized word.
  The package still requires explicit disposal when it is present.

The [stream chain](../examples/stream-chain.schwa) builds a chain of
runtime-selected depth. Only a layer has a `[below (@own stream)]`
field. A leaf has no child. Both implement the same previously declared
prefix. A caller registers one cleanup for the outer owner. Each layer
decides what to do before and after consuming its child. Recursive
calls still require host stack space.

### Checked effects and audio profiles

Place `(profile render audio)` after `(checked)` to constrain `render`
and everything it can call. Repeat the clause for other entry points.
Here is [a complete module](../examples/tone.schwa).

```scheme
(module (examples tone) (checked) (profile render audio))
(buffer samples i32 256)

(func (total [xs (slice i32)]) -> i32 (effects read)
  (let ([sum 0])
    (each (p xs) (inc! sum (^ p)))
    sum))

(func (render [n i32]) -> i32
  (total (slice-prefix samples n)))

(expose "render" render)
```

The audio profile rules out `host`, `wait`, `lock`, `alloc`, `frame` and
`throw`. Reading and writing memory are allowed. The bounds check
still traps if `n` exceeds 256 as an unsigned count. The profile
gives no guarantee of termination, latency or freedom from traps.

A checked function has inferred effects. An optional `(effects ...)`
after its result type, or after its parameters if it returns nothing,
sets an upper bound. `(effects)` means none of the listed operations.
Local arithmetic and local assignment need no effect. Inference follows
direct calls through recursion, including tail calls. It checks both
arms of a conditional, macro expansions and unused definitions before
optimization. A direct call within the defining file uses inferred
effects even if the function allows more. Calls across a
[checked library](#checked-libraries) boundary use the declared bound
when present, including calls through a callback or an inline expansion.
An omitted bound publishes the inferred summary.

```scheme
(signature (adjust [n i32]) -> i32 (effects))
(hook (tone [n i32]) -> i32 (effects read))
(impl (tone [n i32]) -> i32 (total (slice-prefix samples n)))
(host-func (clock) -> i32 (effects host wait) "env" "clock")
```

- A checked `signature`, `hook` or `host-func` **requires** a bound.
  Calls through them assume the entire bound. The compiler checks
  each callback target, including constants and static rows, and
  each hook default and replacement. An `impl` inherits its hook's
  bound. Omit the clause from the `impl`.
- Host functions take and return only numeric scalars or return
  nothing. Include `host` and all other possible effects. Review
  the actual host code for those promises and the host contract
  above. The compiler cannot inspect it. End all loans and frames
  before making a host call.
- `read` and `write` cover memory. Taking a module buffer as a view
  counts as reading it. Exclusive access also counts as writing it.
  `with-frame` counts as `frame` even when cleanup disappears.
  `frame-zeroed`, `new` and `vec-of` use `frame write`. A `throw` or
  `rethrow` counts even if caught locally.
- Vector count and views read memory. Reserve, try-reserve and
  append can allocate even if a particular call has enough capacity.
  Allow `alloc frame read write resize`. Clear needs `write reset`
  and pop also needs `read`.
- `resize`, `reset`, `release` and `escape` cover any owner. Scope a
  bound to a vector parameter with `(resize name)` and likewise for
  the other three. The compiler follows aliases and substitutes the
  actual argument at each call. Vectors stay in their frame.
  `new-owned` requires `alloc write` and `free!` requires
  `release write` plus `read` for a packed size or owned child links.
  Use the unqualified `release` for heap owners.
  Cleanup procedures contribute their own inferred effects.

For example, a direct internal function may take a scoped, exclusive
`(mut (vec i32))` parameter. It receives the private header address
in one Wasm word. The call borrows the owner for its duration. Pass
an owner from the innermost frame or forward a parameter without
opening another frame. To lend only elements, pass a slice instead.

```scheme
(func (save [dst (mut (vec i32))] [x i32])
  (effects alloc frame read write (resize dst))
  (vec-append-one! dst x))

(func (copy-first) -> i32
  (with-frame (r)
    (let ([v (vec-of r i32)] [other (vec-of r i32)])
      (vec-append-one! v 37)
      (with-view (xs v)
        (save other (^ (slice-at xs 0))))
      (vec-pop! other))))
```

`copy-first` returns 37. Passing `v` or an alias of `v` to `save`
inside the view gives `S6001`. A wrong bound, missing contract or
profile violation gives `S6003`. For example, calling `copy-first`
from `render` can produce a path through `save` to `vec-append-one!`.
Allocate and reserve outside the audio entry and keep the render
path to operations the profile allows. All effect checks run at
compile time.

### Index proofs and no-checks

A direct unsigned test of a local index against the length of a named
view can justify a later lookup. The test below is the only comparison
needed for the read. The compiler also removes the implicit guard if
you leave out `no-checks`.

```scheme
(func (read-or [i i32] [fallback i32]) -> i32
  (if (<u i (slice-len words))
      (no-checks (^ (slice-at words i)))
      fallback))
```

- The true edge of `(<u i (slice-len xs))` and the false edge of
  `(>=u i (slice-len xs))` establish the same bound. Reversing the
  operands and the comparison works too. A signed test or an
  inclusive upper bound cannot establish this fact.
- The proof follows `not`, the appropriate path through `and` or `or`,
  and branches. A join keeps a bound if every continuing path proves
  it. `select` evaluates both values before its test.
- A successful `slice-at` and the success arm of an immediate
  `if-some` on `slice-at?` also establish the bound. A saved optional
  keeps its private index. Testing it can prove another match of that
  snapshot, even after a write to the original index.
- Copying a view preserves its identity. Each new prefix or subview
  gets its own identity, even on the same buffer. A local with the
  same spelling as an outer index gets its own facts.
- `set!`, `inc!`, `dec!` and `local.tee` invalidate all bounds on the
  written index. An `each` body starts without incoming facts about
  locals written anywhere in the body, including nested walks.
  Test the index inside the loop if it changes between iterations.

`(no-checks body ...)` has the result and evaluation order of `begin`.
It asserts that no implicit bounds, presence or validity guard remains
in the expanded body. A remaining guard or opaque function call gives
`S4002`. Macros are checked after expansion. Explicit comparisons,
traps, loop control and Wasm memory semantics remain. An erased arm
still has to type-check. An impossible required range still gives
`S4001`.

```scheme
(let ([xs (slice-prefix words n)] [s 0])
  (no-checks
    (each (p xs) (inc! s (^ p))))
  s)
```

Here the range check on `n` runs before the assertion. Move the
constructor into the assertion with an unconstrained `n` and the build
fails. For an optional lookup, the implicit test occurs at the match.
A match inside the assertion can fail the cost test even if the
optional was saved outside. A proven hit or a known miss needs no test.

If the program should skip a pair when either element is absent,
test both lengths.

```scheme
(when (and (<u i (slice-len xs)) (<u i (slice-len ys)))
  (no-checks (inc! s (^ (slice-at ys i)))))
```

If a missing second element should trap, keep the first test and
perform the checked lookup before entering the assertion.

```scheme
(when (<u i (slice-len xs))
  (let ([p (slice-at ys i)])
    (no-checks (inc! s (^ p)))))
```

## Libraries and modules

```scheme
(library (kits ui button)          ; kits/ui/button.schwa
  (layer 60)                       ; imports only layers <= its own
  (import (ggg base) (only (ggg math) clamp) (except (ggg gfx) mix)
          (prefix (ggg shell) sh:))   ; (sh:now), not (now)
  (export button-draw button-hit?))

(module (apps starlings)           ; a top file: no layer, no exports
  (import (ggg base) (ggg gfx) (ggg shell)))
```

- A name is its library's own unless exported. A library may export
  what it imports.
- A name means one thing in all of a file. In ordinary files, a local
  definition takes precedence over a whole import, and so does what
  an `(only ...)` names: a library's new name breaks no file that has it
  already. A layout of the file's goes before a library's with all its
  fields. A name that two libraries both give, imported whole, is
  neither's: that is refused where the file uses it, and the mistake
  says how to leave one out, `(except (ggg base) rows)`. Three names
  can't be defined, and are refused: one that an `(only ...)` names; an
  imported hook's, whose body is an `(impl ...)`; and, by what a macro
  writes, any that an import gives.
- Where a file wants a library's name and its own, import the library
  with a prefix: each of its names is then written with the prefix
  before it, and is nothing without (fields, macros and hooks too:
  `sh:frame.w`, `(impl (sh:app-init) ...)`). A prefix may be put on an
  `only` or an `except`.
- A name of schwa's own can't be defined: a form, an operator or an
  instruction's name (`any`, `lane`, `i32.add`), or a macro of the
  prelude (`when`). A word that means something only inside a form,
  `then` or `eq`, may be a name.
- A build starts from one top file and takes every library it reaches,
  each once, and only the definitions that are used. Every function of
  those libraries is checked all the same: a mistake in one that
  nothing calls is said. (A function that is for one kind of module
  says so with a `static-assert` in its body, which is no mistake until
  something calls it.)

## Definitions

### Static rows and field offsets

A layout can be the element type of `data`. Each `row` gives all its
fields once. The compiler evaluates initializers in source order and
puts the results at the field offsets, with zero bytes in the gaps
and at the end of a padded record. There are no startup stores.

```scheme
(layout point [x i32] [y i32])
(data corners point
  (row [x 0] [y 0])
  (row [y 10] [x 20]))
(const y-byte (offset-of point.y))
```

Here `y-byte` is 4. The table takes 16 bytes. Its four `i32` values
are 0, 0, 20 and 10. In an ordinary module `(point.x (+ corners 1))`
reads 20. `offset-of` takes a field name and gives a byte offset at
build time. It needs no record or address. `row` has this meaning
only as a record initializer. Elsewhere it remains an ordinary name.

- Use `u8`, `i8`, `u16`, `i16`, `i32`, `i64`, `f32` or `f64` fields.
  Each value must be known at build time and fit the scalar data rules.
  A negative byte belongs in `i8`. A `u8` must be between 0 and 255.
- Supply inherited fields under their short names. Supply an embedded
  record as another row, for example `[p (row [x 2] [y 3])]`.
  Row data requires a fixed layout of positive size. Counted fields,
  vector fields and layouts with type parameters cannot be initialized
  by rows yet.
- A place field accepts the name of an earlier nonempty buffer or data
  table with the exact element type. A nullable field also accepts
  `none`. Specify it even when the value is `none`. Neither a numeric
  address nor a cast can initialize a place field.

```scheme
(layout edge [from (@ point)] [next (@? edge)] [weight u8])
(data edges edge (row [weight 7] [from corners] [next none]))
```

**Checked modules.** A checked module accepts the definitions above.
`(edge.weight edges)` reads 7. For static storage, a scalar field
read on an unsealed layout requires a named, nonempty buffer or table
of the field's exact layout. It selects the first record. Address
arithmetic, writing a field and following a stored place in static
data are outside the checked subset. See [frame regions](#frame-regions)
for scoped references. Only `i32` buffers supply views.
Checked `const` accepts `offset-of`, `function` and `wrap` with an
integer literal. Checked buffer counts and field counts must be
integer literals.

A checked `buffer` is valid only when all its elements can start out
zero. Numbers and nullable places allow zero. Check inherited fields,
embedded records and array elements recursively. A required place
needs a real target. For example `(buffer links edge 8)` fails with
`S5002` because `edge.from` is required. Use complete `data` rows or
declare a nullable field if absence really is valid.

A malformed row or invalid field offset gives `S5001`. The
[tool](tools.md#checking-a-prefix) points to the offending initializer
and relates it to the layout declaration. This includes unused tables.

### Sealed sums

Use a sealed sum when a record belongs to exactly one of a fixed set
of layouts. The compiler owns the tag. Declare the layouts and seal
them before using their storage, embedding them or taking offsets.

```scheme
(module (examples sealed) (checked))
(layout expr [kind i32])
(layout number (sub expr) [value i32])
(layout argument (sub expr) [index i32])
(sum-layout (expr e) (sealed expr.kind) [1 number] [2 argument])

(data literal number (row [value 42]))
(data pos argument (row [index 7]))

(func (evaluate [e (@ expr)]) -> i32
  (case-is e
    [(n number) (number.value n)]
    [(a argument) (+ 100 (argument.index a))]))

(func (pick [n i32]) -> i32 (evaluate (if n literal pos)))
(expose "pick" pick)
```

`(pick 1)` gives 42 and `(pick 0)` gives 107. Each row occupies eight
bytes. The compiler writes the declared tag at its field offset. There
is no hidden tag or initialization routine.

- Seal a root layout in its own checked module. Name a scalar `i8`,
  `u8`, `i16`, `u16` or `i32` field on that root. List every direct
  subtype once, each with one distinct integer literal that fits.
  Even `-1` and `#xffffffff` name the same `i32` tag. A kind has no
  further subtypes.
- Construct a concrete kind with `row`, including in an embedded
  record. Leave out the tag. Both `expr.kind` and `number.kind` are
  private, including for `offset-of` and `place-of`. A sealed base
  has no rows of its own. A sealed record always needs construction,
  even when one of its tags is zero.
- A nonempty table supplies its first record. An internal function
  can accept a kind as a read-only base, since its fields form an
  identical prefix. A local such as `[x (@ expr) literal]` can also
  hold either kind. Reassigning it leaves earlier matches unchanged.
  A slot of type `(@ number)` still requires a number. No address
  cast, record stepping, field update or raw store is available.
- Use `(is? number e)` for a test. Use `case-is` for a read-only
  snapshot in each arm. Cover every kind or supply an `else`. A
  complete match on `(@ expr)` skips the last comparison. With
  `(@? expr)`, add `[else -1]` for `none` or use `if-some` first.
  In a session, edit the seal and any affected exhaustive matches
  together in a single `begin` or file load.

**External data.** Read tag and payload through a bounded view with
`slice-at?`. Reject missing words, unknown tags and invalid payloads.
Check indices against their target tables. Return a private row only
after validation. The [decoder example](../tests/sealed.mjs) accepts
two exact pairs and returns `-1` otherwise. It never treats bytes in a
caller buffer as a record, so changing those bytes cannot change an
earlier result. General runtime construction is still future work.

Ordinary modules retain the
[computed discriminator](places.md#records-of-several-kinds).
Their authors maintain the tag and storage invariants themselves.

### Handles and checked callbacks

A `handle` gives an `i32` a distinct type. Only the defining library
or module may convert it to and from an integer. In this checked
module the owner issues a texture and chooses a visitor at build time.

```scheme
(module (examples textures) (checked))
(handle texture i32)
(handle sampler i32)
(alias image texture)

(signature (visitor [t texture]) -> i32 (effects))
(func (read-id [t image]) -> i32 (unwrap texture t))
(layout job [target texture] [action visitor])
(data next job
  (row [target (wrap texture 42)]
       [action (function visitor read-id)]))

(func (run) -> i32 (visitor (job.action next) (job.target next)))
(expose "run" run)
```

`(run)` returns 42. The row contains two four-byte words. The call
loads the table index and the handle and performs a Wasm indirect
call. Neither conversion adds an instruction.

- **Identity.** `image` and `texture` mean the same type. A `sampler`
  with the very same bits fails where `texture` is required. Compare
  two handles of the same type with `=` or `!=`. Use explicit initial
  values, even for zero. Arithmetic, casts, truth tests and assigning
  a bare integer all fail. A handle alone says nothing about whether
  a resource still exists or who can use it after release.
- **Ownership.** Ordinary libraries can export a handle type and
  functions that issue or consume it. Neither importing the type,
  giving it another name nor expanding an exported macro transfers
  conversion rights. Use `(wrap texture n)` and `(unwrap texture t)`
  inside the owner. Both forms evaluate their value once. Local
  definitions of `wrap` or `unwrap` take precedence.
- **Callbacks.** In checked code `(function visitor read-id)` checks
  the exact parameter and result types and returns a `visitor`. A
  second signature with the same parameters and result is distinct.
  Keep the same signature across assignments, arguments, results,
  branches and fields. `(visitor f x)` evaluates `f` before `x` and
  calls that saved value. A literal index, even zero, is invalid.
- **Storage.** Use initialized locals, constants and internal calls.
  Checked rows can also store handles and callbacks in individual
  fields. A buffer of such records would skip construction and fails
  with `S5002`, including through an embedded record. There is no
  mutable slot, raw address or host parameter for these values.
- **Effects.** Give the signature a reviewed
  [effect bound](#checked-effects-and-audio-profiles). For example,
  `visitor` permits `read-id` but rules out a target that reads a
  buffer. The call may still trap or diverge. `no-checks` rejects
  both direct and indirect calls. The standalone module keeps its
  table private. A session depends on its host to maintain the table.

Ordinary signatures retain their low-level `i32` index convention for
host, thread and shader code. Keep handle types out of raw signatures,
tables, globals, host interfaces and addressable storage. Use ordinary
typed functions for access across library boundaries.

### Other definitions

```scheme
(const most 4096)                       ; known as the module is built
(const face "sans-serif")               ; a string is a constant too
(consts 0 kind-box kind-line kind-text) ; 0, 1, 2
(var count i32 0)                       ; a global; each thread's own
(layout rec [kind i32] [x f32] [y f32] [name u8 16] [flag u8])
(buffer recs rec most)                  ; static: room for so many recs
(data primes i32 2 3 5 7)               ; static, with values: of u8,
                                        ; i8, u16, i16, i32, i64, f32, f64
(data names (@ str) "one" "two")        ; of places: (^ (+ names 1))
(data boxes rec (1 0.0 2.5 ...) ...)    ; of records, a list for each
(func (area [w f32] [h f32]) -> f32 (* w h))
(func inline (half [x f32]) -> f32 (* x 0.5))
(func (div-rem [a i32] [b i32]) -> (i32 i32) (values (/ a b) (rem a b)))
(func (fail [why (@ str)]) -> never (throw mistake why 0))
(signature (visitor [node i32]) -> i32) ; a kind of function, a type
(host-func (host-log [s (@ str)]) "host" "log")
(hook (app-draw [w f32] [h f32]) (nop)) ; a library calls up
(impl (app-draw [w f32] [h f32]) ...)   ; the app gives the body
(expose "frame" shell-frame)            ; a name for the host
(tag (mistake [message (@ str)] [line i32]))
(macro (twice x) (* 2 x))
```

- **Order.** Definitions are read from the top. A function's body and a
  test may use what is defined further on. Everything else names only
  what is above it: the types in a function's head, a buffer, a
  variable, a constant, `data`, `expose`, `impl`. So layouts and
  constants come first. (A field that is a place may name a later
  layout.) If one stands too low, the mistake says where: `meters is not
  a type: it is defined further down, on line 12`.
- **Positional records in ordinary modules.** Checked modules require
  [named rows](#static-rows-and-field-offsets). An ordinary module can
  also use `(data tracks track ("one" 1.5 12) ("two" 2.5 7))`. This
  gives a layout a list for each record, with what each of
  its fields holds, in the layout's order. `tracks` is an `(@ track)`,
  and `(track.bars (+ tracks 1))` is 7. Each value is of its field's type
  or refused, and a list with too few or too many is too. A field that is
  a place takes a string, a place that is known as the module is built,
  or `none` under `(@? T)`. A field that is a record, or several of a
  thing, takes a list. A macro may write the rows. A layout that takes
  types, and a field that is a vector, have no such data.
- **Layout.** `(rec.x p)` reads a field of the record at the place `p`,
  an `(@ rec)`; a number is refused ([places.md](places.md)). `(set!
  (rec.x p) 1.0)` writes it, `(size-of rec)` is its bytes (of a
  type, `data` or a buffer too; of four, `(* 4 (size-of rec))`: a second
  word is refused), `(place-of (rec.x p))` where the field is. Fields
  are `i32 i64 f32 f64`, `u8 i8 u16 i16`, a vector type, a place (`(@
  rec)`, `(@? rec)`), several of one, `[name u8 16]`, which reads as
  where the first is, or a layout defined before, which reads as the
  place of the record in it: `(layout seg [a pt] [b pt])`, `(pt.y (seg.b
  p))`; or a name that `(alias paint i64)` gives to one of these. A
  number written out that doesn't fit a narrow field is refused.
- **Hooks.** A library below declares `hook`; one library above gives
  `impl`, with the hook's types said again: one that says others is
  refused. The hooks of an app and of a program are below.
  `(show-pointer 0)` hides the host's pointer; `(hold-pointer 1)` has
  the host hold it for the app, unseen and with no edge to stop at, for
  a thing that the mouse turns, and `app-pointer` is told
  `pointer-freed` when a host lets it go. `(input-to-screen)` and
  `(input-to-present)` say how long what the app was told of took to be
  on the screen, and to be given to it, since they were last asked
  (host/README.md, From a key to the screen); 0 where a host can't tell,
  or nothing was.
- **Globals** are set only by their own library's code. In a session
  below the one whose global it is, code may set it too, and sets a copy
  of that session's own ([tools.md](tools.md), "A session at the
  terminal").

An app's entry points are hooks of `ggg/shell`. Each does nothing until
the app gives it a body, `(impl (app-draw [w f32] [h f32]) ...)`:

```scheme
(app-init)                              ; once, when the screen has a size
(app-frame [t f64])                     ; each frame, before the drawing:
                                        ; the time in ms
(app-draw [w f32] [h f32])
(app-pointer [what i32] [x f32] [y f32] [button i32])
(app-key [key i32] [mods i32])          ; down, and again as it repeats
(app-key-up [key i32] [mods i32])
(app-wheel [dx f32] [dy f32])
(app-paste [text (@ str)])
(app-read [buffer i32] [at i32] [from (@ i32)] [words i32])    ; gpu.md
(app-timed [shader i32] [ms f32])                              ; gpu.md
```

A command-line program implements `main` from `(ggg program-base)`.
It returns the program's status, zero for success. For [numeric
options](files.md#arguments), import `(ggg program)` instead.

```scheme
(module (film main)
  (import (ggg base) (ggg host) (ggg program-base)))
(impl (main) -> i32
  (for (i 0 (arg-count)) (host-log (arg none i)))   ; ggg/args
  0)
```

## Expressions

Types are `i32 i64 f32 f64`, vectors ([vectors.md](vectors.md)),
references ("The rest of WebAssembly", below). A literal takes the type
its place wants: `1` beside an `f32` is `1.0`. Whole numbers are written
`42`, `#xff`, `#b101`, `#\a` (a character); truths are `i32`, zero or
not. There are no implicit conversions between variables: `(f32 n)`,
`(i32 x)` (drops the fraction, never traps), `(i64 n)`, `(f64 x)`,
`(f32-u n)`, `(i64-u n)`.

- Operands are worked out in the order written, each once: `(min a
  (local.tee a 9))` is of `a` as it was.
- Both arms of `if` and all clauses of `case` see the same expected
  type. In `(>= n64 (if far 32 64))` both numbers take `n64`'s type.
  Without a context, `(if sun 1 (f64 2))` and `(if (not sun) (f64 2) 1)`
  both give an `f64`. A literal must fit its peer. Two concrete numeric
  types must agree. A branch that always jumps contributes no type.
- A choice of numeric literals can take its type from a later operand,
  as in `(* (if soft 0.5 1.0) x64)` for an `f64` variable `x64`. The
  test runs once. When nesting choices, give the whole expression a
  type if needed, as in
  `(let ([x f64 (if sun (f64 1) (if area 2 4))]) x)`. The first arm
  cannot set the type of a choice inside the second.
- Numbers alone are worked out exactly: `(/ 7 2)` is 3.5, and no whole
  number, so an `i32` place refuses it, and so does a place moved by
  it. `(i32 (/ 7 2))` is 3, as `(i32 x)` of a float is, and as `/` of
  two `i32`s is as the code runs: toward 0. Thus `(* 2 (/ 7 2))` gives
  7 and `(* 2 (/ (i32 7) 2))` gives 6. Type an operand to choose machine
  division. Casting the final product leaves the division unchanged.
- A number from 2^31 up fits an `i32` as its bits, a mask or a color.
  An operator that takes a sign (`< <= > >= / rem shr min max`) refuses
  it beside an `i32`, where it would be a negative number: `<u`, `/u`,
  `rem-u`, `shr-u`, `min-u`, `max-u` take it. Those refuse a negative
  number only beside another number written out, `(<u -1 5)`. Beside a
  variable it is taken as its bits: `(<u a -1)` builds.
- A shift by a literal count is by fewer than the bits there are.
- `mod` and `%` of other languages are `rem`, which is for whole
  numbers. For floats there is `fmod` in `(ggg math)`.
- A value that nothing takes is refused among several forms, and `drop`
  lets it go: `(drop (vec-pop! v))`. The examples in this manual often
  leave the `drop` out.

```scheme
(let ([x 1.5]                 ; f32: a float written out
      [n i64 0]               ; typed
      [(q r) (div-rem 17 5)]  ; several values
      [x (* x 2.0)])          ; a new x from here on
  (set! n (+ n (i64 q)))
  (inc! n) (dec! n 2)
  (if (> x 2.0) q r))         ; a value: both branches one type

(if test (then a b c) (else d e))    ; several forms a branch; either
                                     ; may be one form with no word
(when test ...) (unless test ...)
(cond [a ...] [b ...] [else ...])
(case kind [(0 1) ...] [(2) ...] [else ...])   ; keys are constants
(while test ...) (forever ...)
(for (i 0 n) ...) (for (i n 0 -1) ...)         ; i32, or i64 if an end is
(for (i 0 n)                                   ; on to the next turn,
  (when (bit-and i 1) (continue)) ...)         ; here past the odd ones
(forever ... (when (done?) (break)) ...)       ; out of the loop
(block all (for (i 0 n) (for (k 0 n) ... (br all))))  ; out of several
(block out ... (br out) ... (br_if out test))  ; WAT's, labels checked
(loop top ... (br top i (+ i 1)))              ; back, with i set so;
                                               ; a loop that nothing
                                               ; jumps back to is refused
(return x) (return_call f x)                   ; a tail call
(one-of x 1 4 5)                               ; x worked out once
(select a b test)                              ; both worked out, no jump
(visitor v node)                               ; a call through a value
(function visitor f)                           ; visitor in checked code
```

`(inc! place by)` works out the place once, reads it, works out
`by` once and stores the sum there. `(dec! place by)` subtracts.
Omitting `by` means 1. In `(inc! (array.get (row!) (index!)) (delta!))`
the calls run in that order. A failed read skips the delta. A trap
in the delta skips the store. The update is non-atomic even if it
uses an atomic load and store. Use an atomic read-modify-write
instruction for a shared counter.

A variable with no first value, `[t i32]`, is 0 or none each time that
the `let` is come to, in a loop too. Outside loops that costs nothing. In
a loop, or in an inline function that is called in one, it costs what
`[t 0]` does. A variable that is always a place, `(@ T)`, has nothing to
begin as: give it a value, or say `(@? T)`.

A [guard on a nullable local](places.md#testing-a-local) can prove that
it holds a place. `(unless p (return 0))` lets the next form use `(^ p)`.
An assignment to `p` ends the proof. A `br_if` runs its carried values
before its test, including when the test is false.

`(for (i start end step) ...)` works out its three operands in
order, once each, before binding `i`. They can name an outer `i`.
The step defaults to 1. Count up for a positive step, down for a
negative one, stopping before reaching or crossing the exclusive
end. The counter cannot wrap. A constant zero step is an error.
A dynamic zero traps on the CPU even for an empty range. The
shader's unreachable path exits the function.

The body can read `i` and cannot set it. Use `break` for an early
exit. For an irregular walk, use a `while` or a named `loop` and
advance your own cursor.

`(break)` leaves the innermost loop of the prelude's (`while`, `for`,
`forever`, `each`, `while-some`, `while-is`), and `(continue)` goes on
to its next turn: a `for` counts first, and a walk takes its step. They
are jumps, the bytes of a `(block ...)` and a `(br ...)` written by
hand, and a loop with neither has no block for them. One that is in no
loop is refused, and so is one in a `(loop name ...)` of your own, which
is left by its name. A jump out of `with-clip`, `with-translation` or
`with-transform` restores the [drawing state](#drawing-scopes) of each
scope it leaves.

A block named `break` or `continue` is an ordinary block, even in a
macro. `(br break)` goes to the label in scope. `(break)` exits the
innermost structured loop. The same distinction applies to a table
of jumps. `(br_table (continue) (break) done)` goes to the step on
zero and leaves the loop otherwise. Use the parentheses for those
two targets when migrating an old table.

Operators, by the operands' type: `+ - * / rem min max abs` (and
`/u rem-u min-u max-u` without a sign), `= != < <= > >=` (`<u <=u >u
>=u`), `not and or`, `bit-and bit-or bit-xor shl shr shr-u`, `sqrt
floor ceil trunc nearest copysign`. `+ * min max and or` take any
number of operands. Any instruction is there by name too:
`(i32.clz x)`, `(i32.rotl x n)`, `(i32.load8_u offset=4 p)`.

### Memory in short

Loads and stores are WAT's, of a place: `(i32.load p)` of an `(@ i32)`,
`(f32.store p x)`, `(set! (i32.load p) 1)`; `memory.copy`,
`memory.fill`. A number is cast first, `(i32.load ((@ i32) a))`. The
frame, the heap and the collections are in [memory.md](memory.md).

A string in code is its address: its length, an i32, and then its bytes
(`str-len`, `str-bytes`, `str-byte`, `str=?`). It is a place, an `(@
str)` ([places.md](places.md)). `(= s "text")` would compare addresses,
and is refused: `(str=? s "text")` is whether they hold the same, `(=
(i32 s) (i32 tag))` whether they are one string (a string known as the
module is built is placed once, so a constant makes a tag). `(str+ "a"
name 3)` joins strings and numbers as the module is built, and
`string-of` builds one as it runs, that lasts the frame
([memory.md](memory.md)):

```scheme
(string-of "n = " (int n) ", " (str s))  ; a number, and any string
(string-of (int n 6) (right s 9) (left t 12))   ; in so many columns
(string-of (chr #x2026))                 ; a character by its code
(say "n = " (int n))                     ; the same to the log: ggg/say
(str-find s "=" 0) (str-find-last s "/") ; which byte of it, or -1
(str-before? a b)                        ; the order: ggg/sort
```

A string that is longer than its columns is there whole, and columns are
of characters, not of bytes. `(right (fixed-string x 1) 8)` is a decimal
in 8 of them. `say` takes back what it took of the frame, so that a loop
of any length may say things.

### Exceptions

`(throw mistake "no file" 0)`; `(try body ... (catch (mistake message
line) ...) (catch_all ... (rethrow)))`. A trap (divide by zero, a read
outside memory, `(unreachable)`) is not caught.

## Constants and macros

### Selecting source

Ordinary `if` and `case` check every arm for names, types and permitted
operations. This holds even for `(if 1 42 (missing))`, which fails on
`missing`. A `br_if` must name a surrounding label even if its test is
zero. The operands of `and` and `or` are all checked, and at run time
they still stop at the first answer. This applies in every module,
library and session.

When the compiler knows the answer it can erase code. An erased arm
contributes no instructions, calls, function table entries or static
storage. Its assignments and jumps cannot change what is known about a
place in the code that runs.

Use static selection when only one piece of source should be checked.

```scheme
(static-if 1 42 (missing))               ; just 42
(static-if (shading?) (shader-sin x) (sin-turned x 0))
(static-when (built-for? checks) (verify x) (verify y))
(static-case width [(4) (four x)] [(8) (eight x)] [else (fallback x)])
(block out (static-br_if out (read-x) enabled))
```

`static-if` and `static-case` expand only the selected arm. Every arm
must still be readable and balanced. `static-when` is the prelude's
short form for `(static-if test (then body ...))`. Use `static-if` to
stop a recursive macro that counts down a literal.

`static-br_if` checks and evaluates its carried values once, left to
right, on either path. On true it jumps to the named label. On false
it leaves the values and needs no such label. For example,
`(static-br_if absent 42 0)` gives 42.

Static tests and keys require a whole number known at build time. Use
numeric literals, numeric `const` values, constant arithmetic, scalar
casts, `size-of`, `type-is?` and target queries. A type query can inspect
a runtime variable without running its expression. A local's value, a
call, a storage address or a number known only because a function was
inlined cannot select source. Such a test gives `S3001`. Pass a literal
through a macro or keep both arms valid and use an ordinary `if`.

### Folding constants

The compiler works out arithmetic on numbers alone, such as `(/ pi 2)`
(`pi` is from `ggg/math`). It also folds operations on typed constants,
such as `(+ (i32 2) (i32 3))` or
`(* (f32x4 1.0 2.0 3.0 4.0) (f32x4 0.5))`. It uses the instruction's
precision and works lane by lane on vectors (`+ - * /` on lanes of 32
or 64 bits, and bitwise operations). It leaves operations that could
trap, such as `(/ (i32 1) (i32 0))`, and those involving NaN to the
engine.

A number given to an inline function can be folded until the function
sets the parameter. For example, `(smooth x 0.25 0.75)` has `(- high low)`
as 0.5. The compiler checks the function on its own too, so a parameter
cannot supply a required constant for `unroll`, `static-assert` or a
case's keys. The compiler also keeps the addition in `(+ (f 2) 1)` even
if `f` returns its parameter.

```scheme
(static-assert (= (size-of rec) 32) "a record is 32 bytes")
(static-if (shared-memory?) (lock! at) (nop))
(static-when (built-for? spirv) (spirv-target!))  ; wasm, wgsl, spirv, msl
(type-is? x i64)                        ; a form's type, known then
(unroll (k 0 4) (set! s (+ s (lane v k))))   ; written out four times
```

Other queries are `(interruptible?)` and `(shading?)`.
`(built-for? checks)` is true in a build with checks
([tools.md](tools.md)) and false in every other. A library may put tests
of its own behind it, in a macro too, and other builds have nothing of
them. It is asked in a function's code only.

```scheme
(macro (until test body ...)            ; one rule
  (while (not test) body ...))
(macro cond                             ; several: the first that fits
  [(cond) (begin)]
  [(cond ['else body ...]) (begin body ...)]
  [(cond [test body ...] more ...)
   (if test (then body ...) (else (cond more ...)))])
```

- In a pattern a symbol is a variable, `'word` the word itself, `x ...`
  any number of parts. A template's own names (`out`, `top`) can't clash
  with the user's; `(user x y)` first in a template says which names are
  the user's.
- `body-<field>s` in a template is a name made of what `field` took; so
  is `"the <field>"` in a string. A macro used among definitions writes
  definitions, `export` among them.
- A macro may use itself, and ends by a rule that fits or a
  `static-if`. It can't run code. See [expansion limits](#expansion-limits).

Use a macro to name a place, to take forms that aren't values, to write
definitions. For a helper of values use `func inline`: typed, each
operand worked out once, and no more bytes than the macro where its
operands are variables or numbers ([fast-cpu.md](fast-cpu.md)).

## The rest of WebAssembly

- **Tables and references**: `(table things externref 16 256)`,
  `table.get/set/grow`; `funcref`, `externref`, `exnref`; `(ref.null
  extern)`.
- **What the engine collects**: `(struct point [x f32] [y f32])`,
  `(array bytes u8)`, `struct.new`, `(point.x p)`, `array.get/set`,
  `ref.test`, `ref.cast`. The stack's own libraries use none of it.
  Where a field or an element is always a place, or a reference that is
  never none, `struct.new_default` and `array.new_default` are refused:
  `struct.new` and `array.new` give each a value. Bytes make no array of
  places (`array.new_data`, `array.init_data`).
- **More memories**: `(memory scratch 1 16)`, then a place says its
  memory: `((@ i32 scratch) a)` is a place of an i32 there, which
  `(i32.load p)` reads, and `(rec.x p)` of an `(@ rec scratch)`.
  `(memory film i64 1 262144)` has i64 addresses, and so room past 4
  GB: grown to 5 GB in Node 26, a store at 4.5 GB read back. The
  heap, the frame and the buffers stay in the first memory, and
  `memory.copy` moves bytes from one to another. Not in Safari: keep
  them out of `ggg/` and the demos.
- **The host**: `host-func`, `host-var`, `host-table`, `host-memory`,
  `host-tag`; `(start f)`; `(expose "name" thing)`.
- **Stopping from outside**: `(interruptible)` in a top file makes the
  compiler put a look in every loop and ring of calls.
  `(uninterruptible)` in a library's header has that library's functions
  finish first: see [memory.md](memory.md#stopping-from-outside).

## Expansion limits

One file build shares its allowances across libraries and functions.
In a session each new statement gets fresh allowances. If a limit
is exceeded, the compiler rejects the build or statement in full.
It never shortens a loop or silently drops an inline body.

| Diagnostic | Limit | What counts |
|---|---:|---|
| `unroll count` | 4,096 | Turns of one `unroll` |
| `unroll` | 262,144 | All turns and pairs copied substituting the index |
| `macro` | 1,048,576 | Matching and constructing macro output |
| `inline` | 32,768 | Inline expansions, retries and expanded child links |
| `work` | 2,097,152 | Expression visits and planned ownership edges |
| `macro depth` | 200 | Simultaneous macro uses, including definitions |
| `inline depth` | 128 | Inline call depth or owned links in a release path |

An empty `unroll` body still costs one unit per turn. Macros count
calls, pattern pairs, storage for repetitions, template elements,
interpolated UTF-8 bytes and pairs copied for definitions. A macro can
share a large expression between two operands cheaply. Expanding both
operands still counts toward `work`. The counters measure compiler work,
so totals near a limit can differ. For instance, the self-hosted compiler
also checks functions the Chez compiler may skip as unreachable. The
reader separately limits nesting in a source file to 1,000.

```scheme
(module (out guide))
(func (test)
  (unroll (i 0 4096)
    (unroll (j 0 4096) (nop))))
(expose "test" test)
```

Both counts fit separately. Together they exhaust the build allowance.
The error gives the source location and up to six enclosing forms,
starting at the innermost one.

```text
out/guide.schwa:4: test: expansion limit: unroll (262144)
  expanding unroll <- unroll
```

Use `for` when the index can be a variable. Keep `unroll` for things
like constant lane numbers. A large helper that needs no specialization
can be an ordinary `func`. These limits add no checks to generated loops.

The self-hosted terminal checks for Control-G, Escape or Control-C during
expansion. An `expansion cancelled` error leaves the previous definitions
available. Stopping code that is already running has
[different rules](memory.md#stopping-from-outside).
