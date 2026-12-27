# Schwa’s mission

Imagine writing the most efficient correct implementation of a concrete
program in WebAssembly text (WAT) without ever having heard of Schwa.
There must exist a safe Schwa program that produces exactly that WAT.

Two principles govern the language, its compilers, its tools and the
libraries it relies on. **Both must hold for the same program.**

1. **Zero overhead.** The programmer must be able to reproduce the
   chosen WAT implementation exactly.
2. **Safe by construction.** Schwa aims for
   **compositional type safety with abstraction and local reasoning**.

These principles take precedence over convenience, compatibility and
existing implementation choices. They describe the goal. Today the
[checked CPU subset](schwa-manual/language.md#checked-prefix-pilot)
provides specific guarantees under a documented host contract.
[Checked libraries](schwa-manual/language.md#checked-libraries)
can share scalars, borrowed slices and opaque records with checked
ownership and loan contracts. Ordinary Schwa still permits raw operations.

## 1. Zero overhead

**Choose the reference first.** Fix the task, the target and the
contract, including inputs, results, precision, observable effects,
failure behavior and host assumptions. Write the most efficient WAT
you can, free to choose any algorithm, layout and calling convention
the contract permits. Call this implementation `W`.

**For every such `W`, there must be at least one safe Schwa program
`S` for which `compile(S) = W`.** If several implementations tie for
best, the programmer gets to choose which one to reproduce. Equal
speed, size or behavior alone cannot establish this property.

**Exact means the same WebAssembly module.** This includes the imports
and exports, memory and table definitions, data layout, signatures,
locals and every instruction in order with its operands. WAT comments,
whitespace and other spelling choices disappear during assembly.

**One such program is enough.** The programmer can supply the algorithm,
the representation and the evidence needed to prove safety. Other Schwa
programs that solve the same task may compile differently. The compiler
need not discover the optimal implementation on its own.

**Compile away the abstraction.** Naming a value, proving a bound,
tracking a loan or hiding a concrete type should cost nothing at run
time. A dynamic call may need a table lookup. Hiding the receiver’s type
must not force another pointer, allocation or dispatch. Unused features
must impose no runtime or storage cost.

**Test the claim.** Keep the independent WAT alongside its Schwa
counterpart. Assemble the reference and compare the complete modules
byte for byte using the same encoding. Measure runtime when choosing
a reference. Use exact comparison to establish that Schwa reproduces it.

If Schwa cannot express a choice made in `W`, the language has a gap.
If the compiler changes that choice unconditionally, it needs a way to
preserve it. If the only way to get `W` is to disable safety or assume
a stronger contract, the two principles remain unmet for that case.

## 2. Safe by construction

**Safety is preserved under composition, and composition supports
local reasoning.** A writer can build a component using only the
interfaces of its parts. The compiler checks that their requirements
are satisfied and their guarantees preserved. The resulting component
can itself be used through its interface, recursively, at any level
of abstraction.

Each level should allow the programmer to forget the safety concerns
already resolved at lower levels. Settle each question at the lowest
level that has enough information to answer it. Leave the person or
AI agent at the next level free to make the decisions that belong there.

### The rule of composition

A component’s contract states what it requires and what it guarantees
when those requirements hold. A type can be the whole contract for a
simple expression. A function may also need to say what it borrows,
what it consumes, what it can change and how it can fail. Schwa can
infer these facts as long as its tools can show them.

1. **Build from checked parts.** Use the enclosing contract and facts
   established so far to meet each part’s requirements. One part’s
   guarantee can satisfy another’s requirement.
2. **Check the connections.** Schwa must check that the combination
   keeps its own promises on every path, including early exits and
   failures. Two calls that are safe separately might consume the
   same resource twice.
3. **Use the result as one part.** Expose any remaining requirements
   in its contract and enforce them at each use. A safety rule that
   exists only in a comment leaves the composition unfinished.

Repeat until the only remaining assumptions belong to the explicitly
trusted environment. The goal is simple. **If the program compiles, it
is safe under those assumptions.** For every input, each operation
that executes meets its safety preconditions. Replacing a part with
another that keeps the same contract preserves every caller’s safety.

### What the writer gets to forget

Consider `(evaluate (if n literal pos))` in the
[sealed sum example](schwa-manual/language.md#sealed-sums).

- **Control flow.** Folded `if` takes care of branching and joining.
  Schwa checks the condition and both arms. The writer supplies the
  choice and can use the result as one expression.
- **Data.** The layouts `number` and `argument` extend `expr`. A sealed
  `sum-layout` ties each variant to its tag. Either arm can supply an
  `expr` here. The writer never has to keep a tag and payload in sync.
- **Calls.** The signature of `evaluate` says it accepts a reference
  to an `expr` and returns an `i32`. Changing a private tag requires
  no edits to callers. Adding a variant
  [reveals incomplete matches](tests/sealed-session.mjs) in code that
  depends on knowing all the cases.

**Data abstraction** lets a caller use an interface while the concrete
representation stays private. In the [stream example](examples/streams.schwa),
an existential record keeps a receiver and its operations together.
A caller can turn or rewind a stream without knowing whether it holds
a counter or a stepper.
The compiler checks that each operation accepts the hidden receiver.

### From a film to an operating system

In Studio’s turntable example, the writer directs one camera revolution
in three seconds.

```schwa
(animation "gif" 60 20 (parts frame time turns)
  (orbit! parts)
  (viewpoint! turns)
  (quality! 280 120 2))
```

Studio builds a temporary world for each frame, renders it and appends
the result to the movie. Today its timeline asks the writer to avoid
jumping past cleanup or keeping a pointer into a finished frame.

Schwa should let the library enforce both rules. The movie can outlive
the frame. A reference into the frame cannot. Schwa must arrange cleanup
on a jump out of the frame or reject the jump. The writer can change
the camera motion without learning how an arena works. Schwa supplies
rules for lifetimes and exits. Studio defines what a shot means.

It should be possible to assemble an operating system in one short
Schwa file. Its author decides which services can use which devices.
The driver author deals with the register layout. The same rule of
composition must justify the connections all the way down.

### How Schwa enforces the rule

Prefer construction that establishes a fact once and operations that
preserve it. A slice carries its extent. A loan carries a lifetime.
Reuse a fact only while it holds. After a mutation, call, move or
control-flow join that could invalidate it, require fresh evidence.

Prove each required fact statically where possible. If the contract
allows dynamic failure, check any remaining condition before the
operation and take the specified failure path if it fails. Otherwise
reject the program and identify the missing fact at the point of use.
`no-checks` requires a proof that the guards are unnecessary.

- Memory accesses require permission and must stay within the intended
  live object. Reads require initialized data.
- Values must preserve their invariants. Calls must respect signatures,
  effects and receiver types even when all the operands fit in `i32`.
- Borrows must stay within their lifetimes. Every completing path must
  transfer or discharge each linear obligation exactly once.
- Compilation must preserve evaluation order and count, effects and
  failure behavior, including after macro expansion or an incremental
  edit.

Keep trust explicit and small. State assumptions about the host,
allocator, imports and raw code at their boundaries. Validate incoming
data before treating it as safe. An assertion alone cannot create
ownership, extend a lifetime or make an integer a valid reference.

Safety does not guarantee a correct answer, termination or unlimited
resources. A specified trap can be a safe failure. Wasm traps bypass
cleanup, so the host must discard the instance or follow a reviewed
recovery procedure.

### The type theory behind the rule

These formulas state design obligations under Schwa’s host contract.
A proof for the full language remains open.

**Substitution.** If `M` provides `A` and `N` needs only the interface
`A` to use `x`, binding `x` to the result of `M` preserves the result
type `B` of `N`. We express this principle with a schematic `let` rule.

```math
\frac{\Gamma \vdash M : A \qquad \Delta, x : A \vdash N : B}
     {\Gamma \uplus \Delta \vdash
       \mathbf{let}\ x = M\ \mathbf{in}\ N : B}
```

`Γ` and `Δ` are the assumptions each part needs. The merge `Γ ⊎ Δ`
requires them to be compatible. Shared facts can be reused. Two parts
cannot both spend the same linear resource. The combined contract must
account for both parts’ effects. The binding evaluates `M` once.

In the sealed sum example, `M` is `(if n literal pos)` and `N` is
`(evaluate x)`. The interface `A` is `(@ expr)`. The result type `B`
is `i32`.

**Type soundness.** Write `⊢ C : A` when a closed program’s execution
state `C` is well typed under the overall contract `A`. The state includes
memory and outstanding obligations. Write `C → C′` for one step.

**Preservation** means that if a well-typed state takes a step,
the new state is well typed under the same contract.

```math
\frac{\vdash C : A \qquad C \to C'}{\vdash C' : A}
```

**Progress** means a well-typed state has reached an allowed outcome
or can take another step.

```math
\vdash C : A \quad\Longrightarrow\quad
\operatorname{Final}_A(C) \lor \exists C'.\, C \to C'
```

An allowed outcome is a result or failure permitted by the contract.
A state about to perform a forbidden operation must count as stuck,
even when raw Wasm could execute it. Reading past one object into its
neighbor is forbidden. Trapping before the read can be an allowed
failure. Together, preservation and progress rule out getting stuck
from a well-typed initial state.

## Applying both principles

**A checked prefix sum.** Sum the first `n` words of a 4,096-word buffer
and trap before the first read for an invalid length. One unsigned
comparison at entry establishes the bound for the entire walk. Omitting
it changes the contract. Repeating it for every element wastes work.
The [client](examples/prefix-sum.schwa) and [library](examples/lib/words.schwa)
produce the same 111 bytes as the [hand-written WAT](tests/reference-each.wat),
including the 49-byte function body. Removing `inline` gives the exact
137-byte [ordinary call](schwa-review/words-call.wat). The
[test](tests/checked-library.mjs) compares the complete modules and
checks every valid length and four invalid inputs for both choices.

**Passing a record.** If the caller requests a value copy, changing the
callee’s copy must leave the caller’s fields unchanged. If the caller
lends the original for mutation, those changes must be visible. The
compiler may infer permissions and eliminate unnecessary copies. It
must preserve the chosen semantics, including aliasing and ownership
transfer. Copying a record must never duplicate a linear obligation.

## How to decide

**Start with a practical composition problem. Find the simplest
established theoretical mechanism that solves it. Expose only as much
of that mechanism as the programmer needs.**

For each proposal, ask four questions.

1. What can the writer at the next level now do without understanding
   the implementation? Show the code they would write.
2. Which mistake used to require vigilance? Show how the interface
   prevents it or where Schwa reports it, even after an edit.
3. Can we build this as a library? If we need a language change, which
   general rule is missing?
4. What WAT would we write if Schwa did not exist? Which safe Schwa
   program produces exactly that module?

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
