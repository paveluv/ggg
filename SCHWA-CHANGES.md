# Schwa implementation and measurements

Branch `schwa/checked` starts at `acb3890`. This is the first part of the
improvement plan. It adds measurement tools (M0), exercises the narrowing
repair already on main (M1), and implements the update and counted loop
rules (M2) in both compilers. See the [language guide](schwa-manual/language.md)
and the [prelude](meta/prelude.schwa).

## Three things to retire now

### Expanding an update into two copies of a place

```scheme
(inc! (^ (pick!)))
(dec! (array.get (row!) (index!)) (delta!))
```

The old macro wrote the destination twice. The first example could call
`pick!` twice and use a value from the wrong cell. Both updates are now
core forms. The compiler keeps computed operands in order, reads the
old value, evaluates the delta, then stores through the same place.
A failed read prevents the delta. A failed delta prevents the final
store. This is a non-atomic operation.

The ordinary setter still checks mutability, ownership and type. The
address calculation keeps a Wasm memory offset on both instructions.
Turning it into a wrapping addition could let a negative index write
before a buffer. A local increment has the same bytes as explicit
addition. See [place tests](tests/compile/updates.schwa) and the
[execution checks](tests/updates.mjs).

Remove temporary bindings introduced solely to avoid repeated evaluation.
Keep explicit bindings when the address is used again or the code needs
another evaluation order.

### Duplicating a loop body to choose its direction

```scheme
(for (i (start!) (limit!) (stride!))
  (when (skip? i) (continue))
  (when (done? i) (break))
  (emit i))
```

The old implementation repeated the step expression and emitted a copy
of the body for each direction. Now the header evaluates once in order,
even for an empty range. The counter is bound only in the body. An outer
`i` in the header keeps its meaning. The end is exclusive. A known zero
step is rejected. Dynamic zero traps on Wasm before the entry test.

For a dynamic step, choose direction once. On entry, let `left` be the
unsigned distance to the end and `distance` the unsigned magnitude of
the step. Both fit even at signed extrema. After the body, including
on `continue`, advance only if `distance < left` and reduce `left` by
`distance`. The next mathematical counter is then strictly between the
current counter and the end. It cannot overflow. Unit steps keep the
simple comparison. A known larger step needs only one direction.

**Migration.** Use `break` where code used to assign the end to the
counter. The [linker](schwa/link.schwa) now does that and drops two
redundant tests. For a cursor that changes direction, skips a variable
number of entries or wraps, use a named `loop` and own its updates.

### Giving label spellings special power

A macro that emitted `(block break ...)` could catch the caller's
`(break)`. A regression case returned 25 when it should have returned 2.
Only the prelude can introduce structured loop targets. Named branches
use lexical labels, even if the label is spelled `break` or `continue`.

```scheme
(block break
  (for (i 0 n)
    (when (stop-all? i) (br break))
    (br_table (continue) (break) (done? i)))
  (finished!))
```

Here `(br break)` exits the outer block. A zero table index continues
the loop, any other index leaves the loop and reaches `finished!`.
Migrate bare loop targets in `br_table` to `(continue)` and `(break)`.
The three uses in this tree have been migrated. The names `for-step`
and `for-turn` are reserved for the prelude. Diagnostics show the source
forms, including `for` and `when`, in place of prelude machinery.

## Compiler growth

Compared `acb3890` with `fde7d9e`. Together the two compiler sources
and shared prelude added 408 lines and removed 110, net **298 lines**.
The self-hosted Wasm compiler grew from **345,180 to 347,259 bytes**
(+2,079 bytes, +0.60%). The measurement tool is outside the compiler.

| Build | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|
| Compiler | 129.69 → 129.65 | −0.04% | 133.04 → 132.08 |
| Tailwind | 53.26 → 53.55 | +0.56% | 55.57 → 55.71 |
| Tiny module | 18.13 → 17.96 | −0.95% | 19.43 → 20.15 |

Node v26.14.0, AMD Ryzen Threadripper PRO 9965WX, Linux CPU 3.
Each tree built its own sources. Three warm-up pairs preceded 61
alternating pairs per input. Each sample includes a fresh Node process,
loading files, compiling and writing Wasm. Self-builds must reproduce
the compiler bytes. Percentages use unrounded times. These small timing
differences do not establish a speedup or slowdown.

To repeat from this checkout with Chez Scheme and Node installed, use
a separate baseline directory. Choose an available core for `taskset`.

```sh
base=$(mktemp -d)
git clone --quiet --no-hardlinks . "$base"
git -C "$base" switch --detach acb3890
(cd "$base" && scheme --script meta/build.ss schwa/schwac.schwa)
scheme --script meta/build.ss schwa/schwac.schwa
taskset -c 3 node tools/compiler-growth.mjs "$base" 61
```

For each milestone, compare with the previous milestone and with
`acb3890`. Suggested triggers for profiling are 5% growth in compiler
bytes or a 10% rise in median build time repeated in a second run.
These are review thresholds. The [tool](tools/compiler-growth.mjs)
reports all deltas. Phase timings, peak arena size and incremental edit
latency remain to be instrumented.

## Generated code

One exported function takes `n` and `s`. It nests `for` loops from zero
to `n` and adds the innermost index to a local once per visit. Sizes
below include the entire module. All unit-step outputs matched the
baseline byte for byte.

| Depth | Dynamic step, old | Dynamic step, new | Step 1, both |
|---:|---:|---:|---:|
| 1 | 128 | 156 | 92 |
| 3 | 490 | 334 | 140 |
| 5 | 1,930 | 510 | 190 |
| 7 | 7,709 | 686 | 238 |
| 9 | 33,825 | 862 | 286 |

A single dynamic loop costs 28 more bytes in this example. At depth
nine there is one copy of the addition instead of 512. The regular
[range test](tests/ranges.mjs) caps a larger module containing the
nest and two trace functions at 2 KiB. It currently takes 1,257 bytes.

The first single-body version recomputed direction-dependent distance
every turn. The [sieve](bench/sieve.schwa) slowed by about 14% on V8.
Carrying the remaining distance added 11 compiler bytes and brought
the median to **10.49 ms per sieve** versus **10.90 ms** on the original
compiler. This was a local run of 41 alternating pairs of three sieves
after six warm-up pairs. Each sieve found 539,777 primes. Its module
grew from 284 to 312 bytes.

The review's tuned recurrence and rotated sum still have the exact
42-byte and 49-byte function bodies of the hand-written WAT controls.
The sum also passed all 4,097 valid lengths and four invalid inputs.
These checks establish parity for those specific implementations.

## Verification and remaining work

- `sh tests/compile.sh` compared 37 fixtures, 50 shared programs and
  four checked builds byte for byte. Thirteen programs are specific to
  the self-hosted compiler and excluded from the cross-check. The suite
  also tested repeated self-hosting and a heap above 2 GiB.
- 140 unit tests passed in each of the ordinary and checked builds.
  Both compilers agreed on 579 diagnostic cases. The REPL session and
  dependency transcripts matched. All 28 redefinition checks passed
  in each REPL.
- The integer model checked 73,522 dynamic and 4,840 constant step
  cases across i32 and i64. Long walks use bounded prefixes. The
  tests cover signed extremes, breaks, continues and zero-step traps.
- All 75 SPIR-V shaders passed `spirv-val`. All 75 Metal sources passed
  structural checks. A separate dynamic-step compute shader also passed
  SPIR-V validation. There was no physical GPU run or Metal compilation.
  Shader zero-step handling exits the function. Require a proven nonzero
  step in checked shaders before promising equivalent failure behavior.
- This branch leaves the bundled `demo/` release snapshot alone.
  Rebuild it together with its bundled compiler at release time.

### Next retirements

1. **Replace the syntax scan for writes.** Today `sets-in` must learn
   about each new writing form and each place a name can be bound.
   Record writes against resolved bindings during expansion, including
   macro destinations and branch assignments. Compare the results with
   the existing borrowing tests. Retire the scan and the `known-set`
   retry only when inline calls can use the same information without
   losing constant substitution or requiring repeated expansion.
2. **Make narrowing independent of spelling.** The baseline already
   rejects a write through `x` that invalidates `z` in a nested
   `if-some` and `if-is`. Testing a copy returns the original kind, 1.
   Keep that protection. Give narrowed names snapshot semantics and
   require an explicit write to change the original. Then remove the
   special behavior that distinguishes `x` from `(begin x)`. Test alias
   chains and jump writes before removing the current checks.
3. **Replace individual `sure` assertions with checked facts.** Start
   with non-null and range facts that can be invalidated by writes and
   calls. Expose those reasons in diagnostics. Use the WAT sum as the
   first cost test for a checked view. Retain an explicit escape hatch
   at foreign boundaries until those contracts are available.

Expansion budgets, checked views and lifetime checking across calls
are still open. The single-evaluation rule by itself cannot guarantee
that an arbitrary delta leaves a raw allocation alive.
