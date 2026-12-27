# Schwa’s mission

An expert should be able to take the fastest correct WebAssembly they
know how to write, express it safely in Schwa, and get that code back.

Two principles govern the language, its compilers, its tools and the
libraries it relies on. **Both must hold for the same program.**

1. **Zero overhead.** Writing WebAssembly text (WAT) by hand should
   buy no performance advantage over writing Schwa.
2. **Safe by construction.** For every input, the compiler must ensure
   that each operation in a safe program meets its safety preconditions
   before it executes.

These principles take precedence over convenience, compatibility and
existing implementation choices. They describe the goal. Today the
[checked CPU subset](schwa-manual/language.md#checked-prefix-pilot)
provides specific guarantees under a documented host contract. Ordinary
Schwa still permits raw operations.

## 1. Zero overhead

**The programmer controls the work.** If a choice of data layout,
calling convention, memory access, control flow or Wasm instruction
makes a correct implementation faster, Schwa must let the programmer
make that choice. Requiring a switch to unchecked code to reach it
leaves a gap in the language.

**Compile away the abstraction.** Naming a value, proving a bound,
tracking a loan or hiding a concrete type should cost nothing at run
time. A dynamic call may need a table lookup. Hiding the receiver’s type
must not force another pointer, allocation or dispatch. Unused features
must impose no runtime or storage cost.

**Compare the same task.** Define the contract before choosing the
implementation. Keep the same inputs, results, precision, observable
effects, failure behavior and target features. Hold layout and the
calling convention fixed where the contract requires them. Where they
are free choices, a better representation is a legitimate improvement.

The compiler need not discover a better algorithm. The programmer must
be able to express it. If a faster equivalent WAT implementation exists,
ask what prevents Schwa from matching it. A missing way to express it
is a language problem. Avoidable work in the emitted code is a compiler
problem. Keep the faster implementation as a regression test.

Inspect the generated Wasm. Count loads, stores, copies, branches,
calls, allocations and extra storage. Compare with independently written
WAT, byte for byte where the target code is specified. Measure runtime
on the relevant engines when performance is in question. Identical bytes
establish parity for that case. A smaller binary alone proves little
about execution time.

## 2. Safe by construction

**Design out invalid states.** Prefer a constructor that establishes
an invariant once and operations that preserve it. A slice carries
its extent. A loan carries a lifetime. Neither should rely on every
caller remembering a rule in a comment.

For every input and every path to an operation, the compiler must do
one of three things.

1. Prove the necessary facts from the program and its contracts.
2. If the contract allows dynamic failure, check the condition at run
   time. On failure, take the specified failure path without performing
   the invalid operation.
3. Reject the program and identify the missing fact.

Use the strongest fact already established. Reuse it while it holds.
If a mutation, call, move or control-flow join could invalidate it,
require fresh evidence before relying on it. A request such as
`no-checks` asks the compiler to prove that the guards are unnecessary.
If it cannot, compilation fails. The request never disables safety.

The obligations include the following.

- **Memory.** An access requires permission and must stay within the
  bounds of the intended live object. Reads require initialized data.
  An address inside Wasm memory can still be outside that object.
- **Values and calls.** Construction must establish the invariants of
  a value. A callback must match its signature, its receiver and its
  allowed effects. Two values represented by `i32` need not be
  interchangeable.
- **Resources.** A borrow must stay within its lifetime. Each linear
  obligation must be transferred or discharged exactly once on every
  completing path. Check early returns, jumps and exceptions too.
- **Compilation.** Preserve evaluation order, the number of evaluations,
  observable effects and when failures occur. Apply the same rules
  after macro expansion and after an incremental edit as in a clean
  build.

**Trust must be explicit and small.** Document what the compiler assumes
about the host, allocator, imports and any raw implementation. Keep
those assumptions visible at the boundary. Validate incoming data
before treating it as a safe value. A programmer’s assertion alone
cannot create ownership, extend a lifetime or turn an arbitrary
integer into a valid reference.

Safety does not guarantee a correct answer, termination or unlimited
resources. A specified trap can be a safe failure. Wasm traps bypass
cleanup, so the host must discard the instance or follow a reviewed
recovery procedure. State these limits alongside the guarantee.

## Applying both principles

**A checked prefix sum.** Sum the first `n` words of a 4,096-word buffer
and trap before the first read for an invalid length. One unsigned
comparison at entry establishes the bound for the entire walk. Omitting
it changes the contract. Repeating it for every element wastes work.
The [Schwa example](examples/prefix-sum.schwa) and the
[hand-written WAT](tests/reference-each.wat) produce the same 49-byte
function body. The [test](tests/checked-prefix.mjs) also checks every
valid length and four invalid inputs.

**Passing a record.** If the caller requests a value copy, changing the
callee’s copy must leave the caller’s fields unchanged. If the caller
lends the original for mutation, those changes must be visible. The
compiler may infer permissions and eliminate unnecessary copies. It
must preserve the chosen semantics, including aliasing and ownership
transfer. Copying a record must never duplicate a linear obligation.

## How to decide

For a proposal, answer four questions.

1. What can a caller rely on, including when an operation fails?
2. What is the best hand-written implementation we know, and what
   work does Schwa add?
3. What prevents each invalid use? Explain why the rule holds and
   test attempts to violate it, including across calls and edits.
4. How can a programmer inspect the cost and understand a rejection?

If the answers conflict, change the representation, expose the missing
information, narrow the feature or defer it. Never silently weaken a
guarantee to win a benchmark. Never declare avoidable work necessary
just because the current compiler emits it.

Among designs that satisfy both principles, prefer the one that keeps
the compiler small and fast and makes correct programs easiest for
people and AI agents to write, inspect and repair. Bound compilation
work. Measure [compiler size and build time](SCHWA-CHANGES.md).
Prefer one rule that explains many cases. Retire special cases when
that rule covers them, even when existing programs need to migrate.
