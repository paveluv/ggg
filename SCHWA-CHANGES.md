# Schwa implementation and measurements

The work started at `acb3890` and was rebased onto `fa5c287`. Earlier
measurements refer to the original commits. The series includes measurement
tools (M0), logical binding identities and snapshots (M1), single
evaluation and bounded expansion (M2), local presence proofs (M3A),
explicit source selection (M3B), read-only queries (M3C) and checked
read-only slices and guard assertions (M4), followed by fixed static
rows and checked zero initialization (M5A), sealed sums (M5B),
nominal handles and checked callbacks (M5C), scoped slice parameters
(M6A), frame regions with cleanup (M6B), checked vectors (M6C),
the M6 review changes (M6R), effects (M6D), linear resources and
explicit cleanup (M6E1), existential records (M6E2), owned fields
(M6E3A), bounded cleanup (M6E3B), checked function imports, loans
of linear handles, checked opaque records, drawing scopes and linear
fields (LF1 and LF2), opaque release contracts (LF3), consuming
existential openings (LF4), private existential records and ownership
across libraries, followed by borrowed existential records. See the
[language guide](schwa-manual/language.md) and
[prelude](meta/prelude.schwa).

## Compiler cost after the rebase

The four changes through `a44a578` recover about two thirds of the
remaining slowdown. A fresh self-build takes about 3 ms longer than
before the rebase on either pinned CPU. With the Wasm modules already
compiled, the candidate builds itself slightly faster than `5606ccf`.
Both compilers still check unused bodies. No language rules, diagnostics,
proofs, limits or reference modules changed.

### Separating the workload from the compiler

| Measure | Pre-rebase 5606ccf | Start a26bb58 | End a44a578 |
|---|---:|---:|---:|
| Compiler bytes | 387,301 | 401,487 | 399,944 |
| Source files | 39 | 40 | 40 |
| Source bytes | 1,725,768 | 1,789,058 | 1,789,004 |
| Bodies queued by `check-rest!` | 315 | 336 | 337 |

Swapping the runner, compiler and source independently put the original
gap in two places. Over 24 fresh rounds per CPU, changing just the Node
runner cost 0.37–0.65 ms on the old build. Using that runner and the old
input, switching to `a26bb58` cost 4.07–4.62 ms. Switching that compiler
to its own input cost 3.47–4.71 ms. These paired medians depend on the
other two choices and need not add up.

After the changes, the compiler still reads 63,236 more bytes than
before the rebase, mostly in expansion and library building. With the
same runner, cached modules, fresh instances and 64 rounds per CPU,
`a44a578` spent 4.66–5.43% less time in `main` than `5606ccf` on the old
input and reproduced all 387,301 bytes. Feeding it its own sources
cost 3.37–4.69% more than feeding it the old sources. The net saving
on self-builds was 0.90–1.45%. These measurements include file I/O.

### Work removed

| Change | Compiler bytes | Delta |
|---|---:|---:|
| 9580731 Read each token with one skip | 401,367 | −120 |
| 1e0def4 Collect numeric agreement during expansion | 400,582 | −785 |
| 590d9b6 Share ordering and simplify linking | 400,241 | −341 |
| a44a578 Reuse encoder buffers and write directly | 399,944 | −297 |

- The reader carries the initial byte into dispatch and scans tokens
  with a local cursor. A quote still checks depth before skipping again.
- Expansion records scalar operand types as it goes. The operator
  groups in `words.schwa` must stay contiguous. The rules for places,
  mutation and replay of checked expressions are unchanged.
- Linking and checking unused bodies share a stable binary insertion
  sort. Ordered entries need one comparison. Others move a run with
  one overlapping copy after all equal keys. Comparisons are bounded
  by O(n log n). Bytes moved can still be quadratic.
- The encoder copies each completed section before reusing its buffer.
  Function bodies use a separate buffer within the code section.
  The driver writes the vector after checking the remaining bodies.
  It preserves the temporary file and rename when `keep` is requested.

| Measure | a26bb58 | a44a578 | Delta |
|---|---:|---:|---:|
| Compiler bytes | 401,487 | 399,944 | −1,543 |
| REPL bytes | 350,659 | 349,376 | −1,283 |
| Tool bytes | 413,556 | 412,092 | −1,464 |
| Self-build arena requests | 1,301,529 | 1,288,150 | −13,379 |
| Peak arena bytes | 42,727,016 | 41,415,848 | −1,311,168 |

On fixed `a26bb58` input the candidate made 9,960 fewer arena requests
and saved 1,179,680 peak bytes. The difference came from 8,218 fewer
vector growth requests and 1,742 fewer vector creations. Counts for
forms, nodes and instructions agreed. Compiler size remains 54,764
bytes above M0 and 11,100 above E2.

### Fresh self-builds

Node 26.14.0, Chez 10.0.0, Linux x86-64, Threadripper PRO 9965WX.
Each build started a fresh Node process with its own tree's runner,
compiler and sources. Six warmups preceded 48 rounds per pinned run,
cycling through all six orders. The unpinned run used 36 rounds.
Each output matched its compiler. Times are median / p95 in ms.
The last two columns are median percentage changes within rounds,
first from `a26bb58` to `a44a578`, then from `5606ccf` to `a44a578`.

| CPU | 5606ccf | a26bb58 | a44a578 | Change | Gap |
|---|---:|---:|---:|---:|---:|
| 19 | 139.60 / 142.73 | 148.52 / 152.19 | 142.64 / 146.53 | −3.94% | +2.24% |
| 24 | 143.31 / 146.51 | 151.68 / 155.89 | 146.81 / 149.22 | −3.27% | +2.11% |
| 19 | 136.03 / 139.12 | 144.34 / 147.65 | 139.62 / 142.89 | −3.47% | +2.24% |
| 24 | 133.76 / 137.70 | 141.65 / 146.70 | 136.68 / 141.07 | −3.83% | +2.25% |
| Any | 101.38 / 105.34 | 106.60 / 111.93 | 102.86 / 105.83 | −3.50% | +1.40% |

The first two rows measured a 6.12–6.36% gap before these changes.
The next two repeated the comparison after the other tests finished.
Pinning also restricts the engine's helper threads. Compare within a
row. The runs establish a fresh-process gap but do not isolate a
particular engine phase.

With `tools/compiler-growth.mjs` over 61 pairs on each CPU, self-build
medians fell 3.46–3.88%, Tailwind fell 0.90–1.45% and the tiny program
varied from −0.68% to +0.58%. With `schwa-review/import-cost.mjs` on
fixed `a26bb58` sources, 101 pairs per CPU in both module construction
orders saved 3.31–5.84% in `main`.

### Scaling and checks

At 8,192 functions, 21 pairs with cached modules took 49.80 → 20.94 ms
when the linker encountered definitions in reverse order, 20.78 →
20.38 ms in order and 19.20 → 4.04 ms with all functions unused.
Every module matched and ran. A generic comparator added 437 bytes
over binary insertion without a clear gain at this size.

Each commit self-hosted byte for byte. Both compilers produced identical
modules for 104 programs on each of two fixed source trees. The reader
agreed on 377 files and ten edge cases. The compiler suite ran in
sections, including the 46 checked commands and independent WAT tests.
All 113 decoder and encoder round trips matched. The instrumented
compiler agreed on 102 programs and 778 diagnostics. Session rollback,
the high heap, CLI tools and mission probes passed. Platform tests
outside this scope, including browser and GPU tests, were not run.

Keep the larger input visible in future measurements. A trial that
trimmed file helpers saved 393,216 peak bytes but only 0.4–0.6 ms
with cached modules. Defer a file library split until a complete
implementation shows a repeatable fresh-process gain.

## Program dependencies and import processing

The starting point was `beeea35`. [Program-base](ggg/program-base.schwa)
supplies the entry hook, argument strings and build identity. The compiler and
inspection tool use it directly. [Program](ggg/program.schwa) re-exports
the same bindings and adds the numeric options. This keeps decimal and
math out of the compiler's input graph without suppressing checks in
unreachable code. The split alone reproduced the compiler, REPL, tool
and all 15 direct command-line fixtures byte for byte.

The [Schwa loader](schwa/build.schwa) selects each binding once and
stages its final name and export slot. It checks for the alphabetically
first conflict before publishing names. When no selected name was
already bound, publication skips a second lookup. The scope, explicit
choices and ambiguities still belong to each library. Session loans,
reloads and rollback use those same tables.

Both loaders index the names in `only` and `except`. Unchecked layouts
include their fields. Checked layouts import only the nominal identity.
Two disjoint selections from the same checked library used to fail with
`S4000` in Schwa when the first included an opaque layout. Selection
now precedes lookup and compares binding identity. A field access still
has to pass the private layout check.

### Space and work

| Measure | Before | Split e5af67c | Final 0327ad0 |
|---|---:|---:|---:|
| Compiler bytes | 401,542 | 401,542 | 401,487 |
| REPL bytes | 350,786 | 350,786 | 350,659 |
| Tool bytes | 413,655 | 413,655 | 413,556 |
| Files opened | 43 | 40 | 40 |
| Source bytes read | 1,888,367 | 1,788,797 | 1,789,058 |
| Bodies queued by `check-rest!` | 458 | 337 | 336 |
| Arena requests | 1,370,433 | 1,309,390 | 1,301,529 |
| Peak arena bytes | 45,271,104 | 43,219,000 | 42,727,016 |

On fixed `beeea35` input the new compiler reproduced the 401,542 bytes
and saved 7,918 arena requests and 524,288 peak bytes. The final
compiler remains 56,307 bytes above M0 and 12,643 above E2.

On fixed split input, temporary counters around `import-table!` recorded
288 tables and 33,699 selected names in both builds. Calls to
`binding-ref` fell from 67,398 to 33,699 and calls to `map-find` fell
from 347,992 to 180,462. Timings below use uninstrumented compilers.

Scratch space holds only atom numbers and slot indices. A recursive
load finishes before the parent acquires the filter. Each filtered
import clears the map, including after a failed import. With 32 clients
selecting 512 of 1,024 exports, allocating a fresh index per client
increased peak bytes from 2,555,904 to 2,752,512. Reusing it brought
the peak to 2,228,224. Clearing costs one walk of the retained capacity.

### Compilation time after the split

Node 26.14.0 and Chez 10.0.0 on a Threadripper PRO 9965WX. Fresh
processes compile each tree's own sources. A four-way run
used 40 rounds per CPU after four warmups, rotating the orders
0132, 1203, 2310 and 3021. Each output matched its own compiler.
The cells give median and p95 in milliseconds.

| CPU | 5606ccf | beeea35 | Split | Final |
|---|---:|---:|---:|---:|
| 18 | 144.11 / 148.24 | 160.55 / 166.21 | 154.09 / 158.78 | 152.75 / 157.94 |
| 22 | 144.52 / 147.96 | 160.94 / 164.70 | 155.10 / 158.22 | 153.23 / 155.86 |

Within rounds, the split saved a median 6.21–6.35 ms. The subsequent
changes saved another 1.49–1.52 ms. The total saving was 4.75–4.80%.
The final build still took 6.07% longer than the pre-rebase branch
on both CPUs.

[Fresh-process comparisons](tools/compiler-growth.mjs) used 61 pairs
per CPU, alternating execution after three warmups. Times include
loading Node, building the module and writing the output.

| Input | CPU | Before | Final |
|---|---:|---:|---:|
| Self | 19 | 151.24 / 153.31 | 143.16 / 146.07 |
| Tailwind | 19 | 60.42 / 62.62 | 60.53 / 62.28 |
| Tiny | 19 | 20.68 / 22.05 | 20.83 / 22.29 |
| Self | 24 | 145.57 / 149.95 | 138.48 / 142.29 |
| Tailwind | 24 | 58.73 / 60.45 | 58.49 / 60.86 |
| Tiny | 24 | 20.21 / 21.78 | 20.60 / 22.21 |

Tiny rose by 1.90% on CPU 24. A repeat of 201 fresh pairs per CPU
gave +0.59% on CPU 19 and -0.08% on CPU 24. With modules cached,
501 pairs per CPU had medians within 0.001 ms of each other. The
cached p95 rose from 0.366 to 0.509 ms and 0.411 to 0.545 ms.
The increase did not persist in 2,001-pair repeats in both module
orders on both CPUs. The p95 difference ranged from -0.007 to
+0.021 ms and paired median changes stayed within 0.61%.

[Fixed-input comparisons](schwa-review/import-cost.mjs) use the same
`beeea35` sources and libraries for both compilers. Each run cached
the two Wasm modules, started a fresh instance per sample and timed
`main` including file I/O. We alternated execution for 101 pairs after
ten warmups and repeated with reversed module construction order.
The change column is the median within-pair percentage change.

| CPU | Built first | Before | Final | Change |
|---|---|---:|---:|---:|
| 19 | Before | 52.05 / 55.74 | 51.27 / 55.03 | -1.58% |
| 19 | Final | 52.39 / 56.03 | 51.61 / 55.14 | -1.45% |
| 24 | Before | 50.43 / 54.41 | 49.12 / 53.53 | -2.20% |
| 24 | Final | 50.34 / 54.98 | 49.99 / 53.67 | -1.17% |

The same runs measured a generated 1,024-export library and 32 clients.
Each client uses one constant. The filters list 512 names. All runs
check the complete output bytes and execute the generated program.
Ranges below cover all four runs.

| Import | Before median ms | Final median ms | Paired reduction |
|---|---:|---:|---:|
| whole | 2.11–2.20 | 1.73–1.78 | 16.52–20.37% |
| only | 6.10–6.47 | 2.03–2.11 | 66.62–67.39% |
| except | 6.13–6.52 | 1.95–2.03 | 68.27–69.03% |
| prefix | 4.00–4.34 | 2.50–2.63 | 37.79–39.59% |

### Import verification

- All 104 module inputs across tests, apps, games and the desktop
  produced identical Wasm with the old and new schwac on each fixed
  source tree. Across trees, only the two programs embedding the
  compiler and the extended map unit tests changed.
- The compiler suite passed, including repeated self-hosting, the
  heap above 2 GiB, all 46 checked commands and the frozen WAT tests.
  The 406 meta checks and 166 instrumented units passed. Both compilers
  agreed on 708 diagnostic fixtures and 70 header cases.
- Checked imports cover private layout identity, re-exports, hooks,
  inherited fields, empty filters and conflicting bindings. Session
  checks include retry after failure, edits, child sessions and sweeping
  on every answer. The compiler built with `checks` agreed with the
  normal build on 102 programs and 778 diagnostic inputs and handled
  240 malformed forms without trapping.

## Rebase onto fa5c287

Replayed 86 commits from the original branch ending at `5606ccf`.
The new main already excluded the competing SAFETY compiler. The
independent GPU test fix filters Dawn warnings. Both compilers still
check ordinary branches, preserve read-only matches and evaluate an
update target once. Checked files require named rows and unambiguous
imports. Ordinary modules may use positional records. The frame macro
takes a region binder in both modes. Tests now run the language card's
checks in test bodies. The profiler tracks the output build's arena.

### Cost against the original branch

The new baseline is `ccb3e4c`. The same compiler built by Chez and by
itself has identical bytes. Each of the 44 replayed commits changing
`meta/`, `schwa/` or `ggg/` also passed that comparison. The frozen
WAT files are unchanged. Both compilers agree on 708 diagnostic cases.

| Bytes | Original | Rebased |
|---|---:|---:|
| Compiler | 387,301 | 401,542 |
| REPL | 337,387 | 350,786 |
| Tool | 399,887 | 413,655 |
| Peak arena, own source | 41,020,320 | 45,271,104 |
| Peak arena, original source | 41,020,320 | 41,741,216 |

The compiler grew 14,241 bytes (3.68%). The Schwa sources in `schwa/`
grew 49,466 bytes. On the original compiler source and libraries, the
new compiler still emits exactly the old 387,301-byte module.

Node 26.14.0 on a Threadripper PRO 9965WX. Each cell below gives the
median and p95 in milliseconds. [Fresh processes](tools/compiler-growth.mjs)
include startup, each tree's own sources and file I/O. Each CPU ran
41 alternating pairs after three warmups.

| Input | CPU | Original | Rebased |
|---|---:|---:|---:|
| Self | 19 | 136.10 / 140.43 | 152.06 / 155.88 |
| Self | 24 | 134.05 / 142.82 | 150.19 / 159.58 |
| Tailwind | 19 | 59.32 / 61.22 | 60.20 / 61.93 |
| Tailwind | 24 | 58.24 / 60.84 | 59.38 / 62.40 |
| Tiny | 19 | 20.65 / 22.07 | 21.39 / 23.26 |
| Tiny | 24 | 20.75 / 24.47 | 21.16 / 24.95 |

[Fixed source](schwa-review/cleanup-cost.mjs) uses the same runner,
original source and libraries, cached Wasm modules and fresh instances.
Each row used 61 alternating pairs after five warmups. The last column
is the median of the percent changes within pairs.

| CPU | Built first | Original | Rebased | Paired |
|---|---|---:|---:|---:|
| 19 | Original | 51.96 / 58.16 | 51.35 / 58.88 | +1.09% |
| 19 | Rebased | 52.18 / 55.46 | 52.80 / 56.58 | +1.51% |
| 24 | Original | 49.03 / 52.86 | 49.32 / 52.84 | +1.24% |
| 24 | Rebased | 48.80 / 53.36 | 49.99 / 54.27 | +2.10% |

Both measurements cross the review thresholds. Investigate the
11.7–12.0% self-build increase separately from the fixed-source
increase. Measure startup with identical host code, then profile the
extra 720,896 peak arena bytes on fixed source. Keep the byte and
diagnostic comparisons in place.

## Hiding a borrowed implementation

The [dynamic predicate](examples/borrowed-predicate.schwa) puts a
function index and threshold in the caller's frame. A `select` chooses
between signed greater-than and less-than. The walker counts matches
on a descending visit to each integer in the unsigned range [0, n).
It borrows the original address, loads the callback once and uses one
indirect call per visit. Hiding the concrete type adds no allocation,
pointer, tag, size field or cleanup.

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
```

With neither a size nor a consumer, the prefix and its direct
implementations admit only shared loans. Each slot must take shared
receivers. Neither layout may contain linear fields. The compiler
checks both targets against the same nominal slot, concrete receiver
and effects, even if the selector is constant. A local or forwarded
loan keeps its original lifetime through `pack`. A fresh `unpack`
ties any saved callback to the exact receiver from that opening.
Both compilers give resource parameters private identities, so a
scalar shadow cannot redirect a saved loan.

### Reproduction and replacement

The [dynamic](tests/reference-borrowed-predicate.wat) and
[direct](tests/reference-static-predicate.wat) targets were frozen
in `0c5c0c3` before the implementation. They use a reserved table
index zero for dynamic dispatch and no table at all for the
[known predicate](examples/static-predicate.schwa).

| Walk | WAT bytes | Checked bytes | Walker body, WAT / checked |
|---|---:|---:|---:|
| Known operation, inline | 96 | 96 | 33 / 33 |
| Dynamic, separate `dec!` and read | 282 | 290 | 44 / 46 |
| Dynamic, `(local.tee n (- n 1))` | 282 | 288 | 44 / 44 |

**The direct target matches completely. The dynamic target stays
open.** Both compilers match the first 238 bytes through the last
instruction, including the shared arena, table, locals, stores and
all five bodies. The custom name section has 50 bytes in Schwa and
44 in the WAT. The only changed name is the arena helper,
`region-object` in Schwa and `reserve` in the WAT. The existing
[point target](tests/reference-point.wat) needs `region-object`.
Keep both references intact. The [comparison](tests/borrowed-predicate.mjs)
checks the executable and accounts for every remaining byte.

Medians on CPUs 7 and 15, in that order, after 18 warmups and 123
timed batches. Rotate the two compiles and three execution batches.
Compile with fresh instances of a cached module including file I/O.
Each execution batch makes 131,072 calls from JS, visiting 64 inputs
per call with thresholds cycling from 0 to 63. The dynamic version
alternates callbacks. The static version always tests greater-than.

| Walk | Compile ms | WAT ns/call | Schwa ns/call |
|---|---:|---:|---:|
| Direct | 0.277 / 0.270 | 15.40 / 15.38 | Same module |
| Dynamic | 0.447 / 0.440 | 23.81 / 23.81 | 23.74 / 23.71 |

- Both compilers agree on the checked modules. Tests exercise signed
  extremes, empty walks, exact field offsets, a canary after byte
  eight and 12,000 calls per entry. A leaking frame would run out
  after 8,192 calls. Another test combines different layouts and checks
  shadowing and single evaluation. The suite rejects 41 invalid uses
  plus four across an opaque import. [Descriptions](tests/checked-tool.mjs)
  publish `borrowOnly` without disclosing the private representation.
- [Both REPLs](tests/existential-session.mjs) roll back adding a size
  to a live frame layout, substituting a different concrete type on
  the unselected arm or exceeding that arm's effect bound. A valid
  callback edit changes the result. They also reject removal of the
  size needed by an existing structural owner.
- A fresh agent received the shared predicate declaration, constructor
  contract and call syntax. Its first caller summed the results for
  `x` and `x + 1`, returning −1 early for negative `x` after construction.
  Without seeing the implementation it worked unchanged with an
  eight-byte threshold and a twelve-byte variant with a field inserted
  before the limit. Both compilers agreed on both programs, each run
  24,000 times. Adding `free!` gave `S6002` in both. That diagnostic
  could identify the originating frame. This was one small exercise.

### Retired allocation-source

On the single heap, `allocation-source` always wrote 1. Release takes
only an address and size. Use an immutable prefix field `[who i32]`
and supply `[who 1]` at construction if a layout needs that word.
The [owned predicate](examples/predicate.schwa) still uses 12 bytes
before rounding, including its true size. A consuming implementation
may omit even the size.

The old compiler built three variants with each spelling. After
12,000 calls per variant, results and complete memories agreed. The
696-byte consuming case without a size also matched byte for byte.
In the 576-byte structural example and 703-byte sized consuming case,
four bytes differ. The ordinary initializer now precedes the generated
size store. The [layout](tests/existential.mjs) and [jobs](tests/jobs.mjs)
tests retain the offsets and immutable fields. A future second heap
would need checked allocator provenance.

### Compiler cost against cross-library ownership

Baseline `21cfb65`. Schwa compiler sources grew 32 lines and 1,477
bytes. The Chez build, bootstrap and successive self-builds agree.
The core is 42,121 bytes above M0 (+12.20%) and 1,543 below E2.

| Metric | Baseline | Borrowed | Change |
|---|---:|---:|---:|
| Core bytes | 387,084 | 387,301 | +217 (+0.056%) |
| REPL bytes | 337,161 | 337,387 | +226 (+0.067%) |
| Tool backend bytes | 399,606 | 399,887 | +281 (+0.070%) |
| Self-build requests | 1,250,831 | 1,251,117 | +286 |
| Requested bytes | 39,545,824 | 39,557,317 | +11,493 |
| Rounded bytes | 39,969,064 | 39,980,608 | +11,544 |
| Peak arena bytes | 41,018,960 | 41,020,320 | +1,360 |

Static sizes fell by 32 bytes each to 144,384, 132,816 and 144,960.
The nine frozen inputs were self, Tailwind, tiny, linear fields,
streams, owned predicate, delivery, jobs and parcel. All binaries and
peak arena sizes were unchanged. A control restoring just the removed
atom accounted for the small allocation deltas on the first three.
Also restoring the old parameter naming rule accounted for the rest.
Keep the private identities. [Repeated layouts](schwa-review/check-mission.mjs)
still produce 517, 705, 809, 915, 1,020, 1,126 and 1,338 bytes.

Node 26.14.0 on a shared Threadripper PRO 9965WX.
[Fresh processes](tools/compiler-growth.mjs) ran 61 alternating pairs
per pinned CPU after three warmups. Paired change is the median of
changes within pairs.

| Input | CPU | Median ms, old → new | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| Self | 7 | 134.99 → 134.50 | −0.37% | 136.89 → 136.97 | −0.28% |
| Self | 15 | 135.33 → 135.47 | +0.10% | 139.28 → 137.93 | −0.09% |
| Tailwind | 7 | 58.26 → 58.50 | +0.41% | 60.29 → 59.51 | 0.00% |
| Tailwind | 15 | 58.23 → 58.06 | −0.29% | 60.15 → 59.69 | −0.52% |
| Tiny | 7 | 20.29 → 20.38 | +0.46% | 22.24 → 21.63 | +0.31% |
| Tiny | 15 | 20.40 → 20.22 | −0.85% | 21.81 → 21.57 | −0.22% |

[Fixed input](schwa-review/cleanup-cost.mjs) used the frozen baseline
compiler sources. Each run used 201 alternating pairs after five
warmups per CPU and module construction order, with fresh instances.

| Run | First | CPU | Median ms, old → new | Change | p95 ms | Paired |
|---|---|---:|---:|---:|---:|---:|
| 1 | Old | 7 | 45.867 → 46.469 | +1.31% | 49.145 → 50.589 | +1.27% |
| 1 | Old | 15 | 45.873 → 46.597 | +1.58% | 50.210 → 49.980 | +1.55% |
| 1 | New | 7 | 46.233 → 46.385 | +0.33% | 50.263 → 50.587 | +0.52% |
| 1 | New | 15 | 46.899 → 46.526 | −0.79% | 50.992 → 50.814 | −0.34% |
| 2 | Old | 7 | 47.253 → 47.191 | −0.13% | 53.964 → 53.975 | −0.04% |
| 2 | Old | 15 | 46.241 → 46.650 | +0.88% | 50.338 → 50.814 | +1.00% |
| 2 | New | 7 | 47.245 → 46.864 | −0.81% | 53.592 → 51.394 | −0.64% |
| 2 | New | 15 | 46.445 → 47.021 | +1.24% | 51.285 → 51.740 | +1.17% |

Three of eight fixed-input medians crossed the 1% review target.
None repeated with the same CPU and order. Sampling 100 builds per
compiler on CPU 12 with Node's profiler put `link-row!`, `ex` and
`put-instr!` first on both builds. Layout definition accounted for
about 0.1% on each. This input compiles ordinary Schwa, so it cannot
isolate the cost of checking a borrowed package. Keep tracking the
variation at the linker review.

## Ownership across libraries

A checked module or library can own a record from another checked
library. The new [parcel library](examples/lib/parcels.schwa) stores
a connection and a header length. It borrows the child to call
`received`. It splits its own record to pass the child to `finish!`.
Only the connection library knows where the ticket lives, how to
settle it and how many allocations to release.

The [caller](examples/parcel.schwa) handles a single obligation.

```scheme
(with-cleanup ([p (enclose (open-connection id n) header) send!])
  (total p))
```

The field uses the same `(@own connection)` type as an argument.
Resolution keeps the original declaration through prefixes and
re-exports. No new syntax or runtime metadata is needed. Building,
splitting or opening the child still requires its defining library.
Foreign implementations of an existential prefix remain out of scope.

### Replacement and exact WAT

The [independent WAT](tests/reference-parcel.wat) was committed first
in `e694443`. It combines the existing heap and three connection
references with the same eight-byte parcel, reader, consumer and
client. The first word stores the child address and the second holds
the header length. Counts and receipts wrap modulo 2³². Both compilers
match every byte using the natural checked spelling.

| Connection | WAT and Schwa | Compile ms | Delivery ns |
|---|---:|---:|---:|
| Flat | 690 bytes | 0.433 / 0.423 | 11.95 / 13.54 |
| Nested | 717 bytes | 0.429 / 0.430 | 15.48 / 15.45 |
| Dynamic | 849 bytes | 0.461 / 0.465 | 13.66 / 13.56 |

The three parcel function bodies are identical at 24, 15 and 15 bytes.
The client keeps the connection on the operand stack from construction
through transfer, saves just the parcel in a local, and keeps the sum
on the stack across cleanup. The dynamic case has four extra callbacks,
so the 22-byte caller uses different function indices.

Medians on CPUs 7 and 15 respectively. We swapped only the connection
file under the same client and wrapper. We rotated the three versions
for 123 timed compiler entries after 18 warmups per case, including
file I/O and using fresh instances of a cached compiler. Before the
compiler change we timed each assembled reference for 63 batches after
12 warmups, rotating the starting version. Each batch made 131,072 JS
calls with ticket 1 and header 7, alternating zero and odd counts.
We checked the sum, receipt and heap after each batch. These timings
characterize this workload. Exactness comes from the byte comparison.

### Safety and client exercise

- [Parcel tests](tests/parcel.mjs) check 72,000 calls across the three
  implementations, including early returns and Schwa exceptions. Every
  call settles its ticket once and restores the full free list. A
  possibly throwing argument after the connection has moved is refused
  because the parcel cleanup cannot yet run. Wasm traps still bypass
  cleanup under the [host contract](MISSION.md).
- [Ownership tests](tests/point-library.mjs) cover mutable loans,
  same-named declarations, optional links, hidden release helpers and
  the 128-edge depth limit across imports. The compiler stops checking
  for local cycles at an acyclic import. It still counts the child's
  full depth and release cost. A child requiring a consumer rules out
  optional storage and structural release of its parent. Diagnostics
  stop at the wrapper field. [Public descriptions](tests/checked-tool.mjs)
  show the requirement and the originating libraries.
- [Session tests](tests/point-session.mjs) replace the child behind an
  unchanged wrapper. Changing its internal layout updates cleanup.
  Changing a loan, widening a reader or consumer effect, or withdrawing
  structural release invalidates the dependent code. Failed edits
  preserve the running program. Switching the caller to the wrapper's
  public consumer lets the new child load. Both engines exercise local
  redefinition. File reload is specific to the self-hosted session.
- An agent with only the public contract and caller doubled the result
  and then added an early return of −9 for a negative total. Both
  compilers accepted all six client and library combinations on the
  first attempt, including a count that overflowed on addition. No
  private source was needed. Both rejected all three extra `send!`
  calls with `S6005` at line 8. As in the previous exercise, the message
  could also identify the `with-cleanup` registration. This small
  exercise does not establish a general success rate.

### Compiler cost against private existential records

Baseline `a74fd5a`. Schwa compiler sources grew by eight lines and
326 bytes. Chez, the baseline bootstrap and successive self-builds
agree. The core is 41,904 bytes above M0 (+12.14%) and 1,760 below E2.

| Metric | Baseline | Ownership | Change |
|---|---:|---:|---:|
| Core bytes | 387,054 | 387,084 | +30 (+0.008%) |
| REPL bytes | 337,131 | 337,161 | +30 (+0.009%) |
| Tool backend bytes | 399,576 | 399,606 | +30 (+0.008%) |
| Self-build requests | 1,250,788 | 1,250,831 | +43 |
| Requested bytes | 39,545,076 | 39,545,824 | +748 |
| Rounded bytes | 39,968,320 | 39,969,064 | +744 |
| Peak arena bytes | 41,018,632 | 41,018,960 | +328 |

Static sizes remain 144,416, 132,848 and 144,992 bytes respectively.
All output bytes and [arena counters](tools/compiler-arena.mjs) match
for eight frozen inputs from the baseline, covering self, Tailwind,
tiny, linear fields, streams, predicate, delivery and jobs. The
[repeated layouts](schwa-review/check-mission.mjs) still produce
517, 705, 809, 915, 1,020, 1,126 and 1,338 bytes.

Node 26.14.0 on two pinned CPUs of a shared Threadripper PRO 9965WX.
[Fresh processes](tools/compiler-growth.mjs) ran 61 alternating pairs
after three warmups. Paired change is the median within pairs.

| Input | CPU | Median ms, old → new | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| Self | 7 | 134.75 → 134.89 | +0.10% | 137.16 → 137.18 | +0.03% |
| Self | 15 | 134.36 → 134.18 | −0.13% | 140.76 → 140.05 | −0.04% |
| Tailwind | 7 | 58.33 → 58.39 | +0.09% | 59.91 → 59.55 | −0.19% |
| Tailwind | 15 | 58.31 → 58.34 | +0.06% | 60.32 → 60.55 | +0.29% |
| Tiny | 7 | 20.35 → 20.43 | +0.39% | 21.51 → 21.90 | +1.00% |
| Tiny | 15 | 20.49 → 20.33 | −0.81% | 21.63 → 21.22 | +0.43% |

[Fixed input](schwa-review/cleanup-cost.mjs) timed compiler entry on
frozen baseline compiler sources. We used fresh instances of cached
modules with 201 alternating pairs after five warmups per CPU and
construction order. All median changes stayed within 1%. They changed
sign with construction order on both CPUs.

| Built first | CPU | Median ms, old → new | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| Baseline | 7 | 46.889 → 46.744 | −0.31% | 53.637 → 52.513 | −0.23% |
| Baseline | 15 | 47.202 → 46.973 | −0.49% | 54.686 → 54.103 | −0.11% |
| New | 7 | 45.962 → 46.343 | +0.83% | 50.230 → 52.012 | +0.88% |
| New | 15 | 46.383 → 46.740 | +0.77% | 50.812 → 51.494 | +0.45% |

## Private existential records

The [delivery client](examples/delivery.schwa) stays unchanged. Compare
the [flat](examples/lib/connections.schwa),
[nested](tests/fixtures/connections.schwa) and
[dynamic](tests/fixtures/dynamic/connections.schwa) libraries. All
five public names, loans, effect bounds and cleanup requirements agree.
The caller borrows through `received` and transfers to `finish!` on
exit. No caller supplies a size, selects a slot or opens a package.

The dynamic implementation chooses a concrete type at construction.
Every record stores two indices and a ticket. Nonzero counts add one
word. The reader and consumer each load an index and pass the original
address to one indirect call. Each concrete consumer settles the ticket
and releases its known 12 or 16 bytes. Both extents round to 16 bytes on
the current heap. There is no extra pointer, tag, size word or thunk.

Both compilers reproduce the entire
[independent target](tests/reference-delivery-existential.wat)
frozen at `a8ba736` before implementation. The natural spelling matches
all 755 bytes. This target uses individual word stores and reserves
table entry zero. The [stream targets](#recursive-stream-targets)
still have their separate gaps. All three delivery modules end in the
same 18-byte client and 4-byte report bodies.

| Library | WAT and Schwa | Compile ms | Delivery ns |
|---|---:|---:|---:|
| Flat | 596 bytes | 0.389 / 0.388 | 7.79 / 7.81 |
| Nested | 623 bytes | 0.390 / 0.391 | 11.15 / 11.12 |
| Dynamic | 755 bytes | 0.427 / 0.420 | 8.93 / 8.43 |

Medians on CPUs 7 and 15 respectively. The compiler processed the
unchanged file with each library in turn. We timed compiler entry
including I/O, with a cached module and fresh instances, 123 samples
after 18 warmups per library. For runtime, we rotated the three
assembled references across 63 batches after 12 warmups. Each batch
called `deliver` 131,072 times from JS with ticket 1, alternating
zero and odd counts. We checked results, receipts and heap recovery
outside the timer. The flat representation was fastest here. The
dynamic case tests the cost of a chosen dispatch scheme when two
implementations must coexist.

### Library boundary and client exercise

Only the defining library may extend a prefix, construct, pack or open
its implementations. Macros expand with the caller's authority over
fields and offsets. Compiler-generated structural release still uses
the defining library's size field, even under a local name collision.
All receiver arguments must come from one opening, so only shared
receivers can repeat. An impossible declaration now gives `S6006`
even without a call. [Public descriptions](tests/checked-tool.mjs)
omit slots, concrete types and unexported place names.

- [Delivery tests](tests/delivery.mjs) compare complete modules and
  check the receipt and free list on every call. Each library runs
  12,000 ordinary and 12,000 early-exit inputs. Another 12,000 calls
  keep both concrete cases live together. A borrowing-only package
  exercises a repeated shared receiver and structural release.
- [Session tests](tests/point-session.mjs) retry failed imports and
  reject invalid client edits in both engines. The self-hosted session
  also reloads the file, rechecking private slots and public permissions
  and effects without changing a Wasm signature. A failed load leaves
  the previous program running. Chez has no file reload command.
- A separate agent saw only the contract and client. It changed the
  result to `3*n+1` and then added an early return of −7 for negative
  counts. All six client and library combinations passed on the first
  attempt with both compilers. Counts 17, 0 and −5 with ticket 4 gave
  receipts 4, 8 and 12. Both compilers refused an extra `finish!` in
  all three libraries and identified the call on line 7. The `S6005`
  message groups scoped and borrowed values together. It could explain
  that `with-cleanup` has already scheduled the call. This exercise
  measures one task and supports no general claim about agent success.

### Cost of private records against LF4

Schwa compiler sources grew by 23 lines and 1,180 bytes. Chez, the
LF4 bootstrap and successive self-builds agree. The core is 41,874
bytes above M0 (+12.13%) and 1,790 below E2.

| Metric | LF4 | Private records | Change |
|---|---:|---:|---:|
| Core bytes | 386,938 | 387,054 | +116 (+0.030%) |
| REPL bytes | 337,015 | 337,131 | +116 (+0.034%) |
| Tool backend bytes | 399,273 | 399,576 | +303 (+0.076%) |
| Core static bytes | 144,416 | 144,416 | 0 |
| REPL static bytes | 132,848 | 132,848 | 0 |
| Tool static bytes | 144,944 | 144,992 | +48 |
| Self-build requests | 1,250,488 | 1,250,788 | +300 |
| Requested bytes | 39,535,962 | 39,545,076 | +9,114 |
| Rounded bytes | 39,959,120 | 39,968,320 | +9,200 |
| Peak arena bytes | 41,018,000 | 41,018,632 | +632 |

All output bytes and [arena counters](tools/compiler-arena.mjs) match
for eight frozen LF4 inputs. They cover self, Tailwind, tiny, linear
fields, streams, predicate, delivery and jobs. The repeated-layout
[series](schwa-review/check-mission.mjs) remains 517, 705, 809, 915,
1,020, 1,126 and 1,338 bytes.

Node 26.14.0 on a shared Threadripper PRO 9965WX.
[Fresh processes](tools/compiler-growth.mjs) ran 61 alternating pairs
after three warmups on each pinned CPU. Paired change is the median
of the changes within pairs.

| Input | CPU | Median ms, LF4 → new | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| Self | 7 | 134.89 → 134.93 | +0.03% | 138.73 → 139.07 | −0.02% |
| Self | 15 | 135.06 → 134.94 | −0.09% | 139.05 → 139.37 | +0.05% |
| Tailwind | 7 | 59.18 → 58.56 | −1.05% | 61.22 → 60.64 | −0.34% |
| Tailwind | 15 | 58.43 → 58.24 | −0.32% | 60.73 → 60.89 | −0.15% |
| Tiny | 7 | 20.60 → 20.43 | −0.83% | 22.41 → 22.58 | +0.13% |
| Tiny | 15 | 20.27 → 20.16 | −0.57% | 21.43 → 21.43 | +0.09% |

[Fixed input](schwa-review/cleanup-cost.mjs) timed compiler entry
on frozen LF4 compiler sources, 201 alternating pairs after five
warmups per CPU and module construction order. Each run used a
fresh instance of a cached module.

| Built first | CPU | Median ms, LF4 → new | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| LF4 | 7 | 48.064 → 48.003 | −0.13% | 52.316 → 52.224 | +0.44% |
| LF4 | 15 | 46.781 → 46.633 | −0.32% | 50.292 → 49.914 | −0.05% |
| New | 7 | 47.349 → 47.411 | +0.13% | 51.968 → 51.592 | +0.07% |
| New | 15 | 46.218 → 45.862 | −0.77% | 50.484 → 50.587 | −0.54% |

A first version checked library extensions separately. On CPU 15 with
the new compiler built first, the fixed-input median rose 2.04% and
then 2.21% on repetition. Folding the check into the existing prefix
validation saved 67 bytes. The slowdown did not recur on the final
build. The measurements do not establish the cause.

## Recursive stream targets

[The roadmap](schwa-review/ROADMAP.md#streams) now starts from a working
[checked chain](examples/stream-chain.schwa). The independent WAT targets
were committed first in `646c678`. Both use the
[reference heap](tests/reference-release-heap.wat), relocated by 16 bytes
as in LF4. A valid call resets a receipt at 16 and builds a chain
bottom up. A leaf owns a ticket. Each wrapper owns a ticket and the
stream beneath it. Offset 0 holds the turn index, 4 the finish index,
8 the ticket and 12 the child address in wrappers only. Indices 1 and 2
serve leaves, 3 and 4 serve wrappers. The table keeps a null entry at 0.

A turn visits every node and returns the depth. Finish marks each node
on entry and each wrapper again after the child returns. A mark stores
`10 * receipt + ticket` modulo 2³². Each node returns its original
extent, leaf first. A full 64 KiB heap holds 4,096 nodes after rounding
both 12 and 16 up to 16. Invalid depths return zero without touching
memory. The host must provide enough stack. Traps bypass cleanup.

### Whole-module comparison

| Construction and dispatch | Reference | Checked | Gap |
|---|---:|---:|---:|
| [Recursive, shared](tests/reference-stream-chain.wat) | 777 | 809 | +32 |
| [Loop, inline](tests/reference-stream-chain-loop.wat) | 782 | 797 | +15 |

**Both gaps remain open.** The first checked version uses named
dispatchers and `with-cleanup`. The second opens at each call site and
explicitly settles the root after saving the result. The turn bound
excludes throws. Both checked versions still build recursively. We tried
replacing the root with a wrapper in a loop. Reassigning the owner with
`set!` fails with `S6005`. The two WAT targets initialize adjacent
callback indices with one aligned `i64.store`. Schwa emits two word
stores. The loop target also reuses the receiver parameter when turning
the child. Construction is iterative there, but turn and finish still
use the call stack.

The shared target and its checked counterpart match in eight complete
bodies, including both 12-byte dispatchers. The remaining five bodies
account for all 32 extra bytes. The independent mark function takes an
address, reads the ticket and returns the address. The checked layer
splits the owner and saves the child and ticket before the first mark.
The checked caller gives the root its own local. Both versions leave the
turn result on the operand stack across cleanup.

| Function body | Shared WAT | Checked | Difference |
|---|---:|---:|---:|
| Build | 68 | 83 | +15 |
| Mark | 23 | 18 | −5 |
| Finish leaf | 10 | 15 | +5 |
| Finish layer | 19 | 34 | +15 |
| Run | 36 | 38 | +2 |

The [test](tests/stream-chain.mjs) compares both compilers byte for
byte for each spelling. It pins the assembled reference bytes by digest
and compares each checked module with its target. All four builds pass
depths 1 through 4,096 on the same instance per build, including receipt,
free-list and invalid-input checks. The final receipt loses information
as it wraps. At six sampled runs through full depth, separate instrumented
copies check every allocation, turn, finish, receipt write and release
in order, including the exact addresses and extents. Depth three marks
3, 2, 1, 2, 3 and releases 12, 16, 16 bytes. Both compilers reject
abandoning the child, consuming it twice or calling `free!` on it.

Run `node tests/stream-chain.mjs` for the regression checks and byte
differences. Add `--exact=shared` or `--exact=loop` to require the
selected target. These stricter checks currently fail. Add `--measure`
for the [timing and stack probe](schwa-review/stream-cost.mjs).

### Runtime and stack

Node 26.14.0 on two pinned CPUs of a shared Threadripper PRO 9965WX.
The table gives median nanoseconds per node for the entire run,
including construction, traversal and cleanup. Each cell gives CPU 7
then CPU 15. We rotated the starting build for 44 timed batches of
65,536 nodes per depth after eight warmups. The loop target was fastest
at every tested depth on both CPUs. The variants change construction
and dispatch together, so these timings cannot isolate either effect.

| Depth | Shared WAT | Loop WAT | Checked | Checked at call sites |
|---:|---:|---:|---:|---:|
| 1 | 8.65 / 8.62 | 6.88 / 6.83 | 8.62 / 8.59 | 7.98 / 7.95 |
| 4 | 9.79 / 8.65 | 6.48 / 6.28 | 9.02 / 9.70 | 8.58 / 8.30 |
| 64 | 12.55 / 12.29 | 6.16 / 6.05 | 9.25 / 11.11 | 8.99 / 8.04 |
| 4,096 | 13.78 / 13.79 | 6.33 / 6.44 | 10.39 / 11.34 | 9.80 / 8.70 |

At depth 4,096 the corresponding p95 ranges across the two CPUs were
13.87–14.17, 6.38–6.67, 10.47–11.54 and 8.80–9.87 ns per node.

| Stack requested | Shared WAT | Loop WAT | Checked | Checked at call sites |
|---|---:|---:|---:|---:|
| 128 KiB | 1,119 | 1,958 | 1,044 | 1,740 |
| 256 KiB | 2,289 | 4,006 | 2,137 | 3,561 |
| 512 KiB | 4,096 | 4,096 | 4,096 | 4,096 |

The probe searches for the deepest successful complete call in V8's
baseline tier with a fresh instance per attempt. Exact limits depend
on the runtime and process. These are observations up to the heap
limit. They neither identify the first failing phase nor guarantee
these depths on another host.

### Compiler cost against LF4

No compiler or runtime sources changed. A clean build of `4cc2614`
and the checkout have identical core, REPL and tool binaries at
386,938, 337,015 and 399,273 bytes. Chez and two self-builds agree.
Peak self-build arena use remains 41,018,000 bytes. Since the compiler
is identical, the table gives absolute times for a single build.

| Input | CPU 7 median / p95 ms | CPU 15 median / p95 ms |
|---|---:|---:|
| Fresh self-build | 133.98 / 135.93 | 134.43 / 136.99 |
| Fresh Tailwind | 59.14 / 62.44 | 59.00 / 60.57 |
| Fresh tiny | 21.61 / 23.34 | 20.55 / 22.37 |
| Cached compiler, LF4 sources | 49.17 / 54.26 | 46.78 / 51.73 |
| Cached compiler, checked chain | 0.566 / 2.082 | 0.556 / 2.239 |

Fresh processes ran 61 times after three warmups. For cached modules we
timed 101 calls to compiler entry after five warmups, including file I/O
and excluding instantiation and byte comparison. Keep LF4 as the
baseline for the next compiler change.

## Consuming existential opening

[LF4](schwa-review/ROADMAP.md#lf4-consuming-existential-opening) lets a
callback take ownership of a hidden receiver. In the
[jobs example](examples/jobs.schwa) both jobs carry a linear ticket.
Only the completed job carries a count. A caller sees the contract of
`finish`, including its effect bound. The concrete implementation knows
how to acknowledge the ticket and how much memory to return.

```scheme
(layout job (exists J)
  [finish (fn [p (@own J)] (effects read write release))])

(func (finish! [j (@own job)]) (effects read write release)
  (unpack-owned (p j) (call (job.finish p) p)))
```

The existing `unpack` borrows. A consuming opening moves a named
owner to a fresh receiver. The checker compares the binding after
macro expansion. It permits transfer only to a consuming slot of that
opening. Existing loan, path and effect checks protect the receiver
even while later arguments are computed. A saved slot holds an index
and carries no extra loan. A consuming slot blocks structural release
through the same layout fact as a linear field. This extends through
parents. The [tool](schwa-manual/tools.md) reports `consumesReceiver`
on the slot and `structuralRelease` on the package.

We wrote the [WAT target](tests/reference-jobs.wat) first. Both
compilers reproduce all 685 bytes, including the private heap, two
table entries and three exports. The 8-byte and 12-byte jobs store
the callback index at offset zero. The entire dispatcher is 12 bytes.
It loads one index and passes the original address to one indirect
call. There is no extra pointer, allocation, tag, size word or thunk.

**Linking.** The first build was also 685 bytes. Four bytes differed
because the linker visited the last export first, reversing the two
callback indices. Reversing the entire traversal changed static data
placement and grew the 708-byte LF2 target to 714 bytes. Both compilers
now expand checked entry points once in `expose` order before following
their dependencies in the existing order. This preserves both targets.
Other checked modules can see different private table indices and
addresses. Ordinary modules keep their old order. Arbitrary table
permutations independent of first use remain an open question.

The [jobs test](tests/jobs.mjs) verifies a running receipt and complete
heap recovery after each of 24,000 calls. It also exercises 36,000 mixed
loans and transfers, 12,000 nested cleanups including early returns and
throws, saved callbacks, alternate consumers and 37 refusals. Both
[session engines](tests/existential-session.mjs) recheck changes in
receiver permissions, offsets, callback effects and structural release
of an enclosing owner. Rejected edits leave the old program runnable.

### Cost against LF3

Baseline `bf3702a`. Schwa compiler sources grew by 59 lines and 3,081
bytes. Chez and successive self-builds agree byte for byte. The core
is 41,758 bytes above M0 (+12.10%) and 1,906 below E2.

| Metric | LF3 | LF4 | Change |
|---|---:|---:|---:|
| Core bytes | 386,431 | 386,938 | +507 (+0.131%) |
| REPL bytes | 336,578 | 337,015 | +437 (+0.130%) |
| Tool backend bytes | 398,672 | 399,273 | +601 (+0.151%) |
| Core static bytes | 144,336 | 144,416 | +80 |
| REPL static bytes | 132,768 | 132,848 | +80 |
| Tool static bytes | 144,848 | 144,944 | +96 |
| Self-build requests | 1,249,171 | 1,250,488 | +1,317 |
| Requested bytes | 39,495,970 | 39,535,962 | +39,992 |
| Rounded bytes | 39,918,704 | 39,959,120 | +40,416 |
| Peak arena bytes | 41,015,192 | 41,018,000 | +2,808 |

For frozen LF3 inputs all seven modules are byte-identical and all
[arena peaks](tools/compiler-arena.mjs) unchanged. The last three
columns give changes in allocation counts and bytes.

| Input | Output bytes | Requests | Requested | Rounded |
|---|---:|---:|---:|---:|
| Compiler | 386,431 | +2 | +81 | +80 |
| Tailwind | 63,550 | −9 | −243 | −264 |
| Tiny | 71 | +1 | +17 | +16 |
| Linear fields | 708 | −1 | −35 | −40 |
| Streams | 864 | +1 | +17 | +16 |
| Predicate | 568 | +1 | +17 | +16 |
| Delivery | 596 | +3 | +69 | +72 |

The repeated-layout [series](schwa-review/check-mission.mjs) remains
517, 705, 809, 915, 1,020, 1,126 and 1,338 bytes.

### LF4 compilation time

Node 26.14.0 on two pinned CPUs of a shared Threadripper PRO 9965WX.
[Fresh processes](tools/compiler-growth.mjs) ran 61 alternating pairs
after three warmups. The last column gives median change within pairs.

| Input | CPU | Median ms, LF3 → LF4 | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| Self | 7 | 134.89 → 135.16 | +0.21% | 138.75 → 137.42 | −0.01% |
| Self | 15 | 135.90 → 136.27 | +0.27% | 138.49 → 137.97 | +0.28% |
| Tailwind | 7 | 58.48 → 58.54 | +0.09% | 59.34 → 59.98 | +0.35% |
| Tailwind | 15 | 59.26 → 59.11 | −0.25% | 61.12 → 60.85 | −0.58% |
| Tiny | 7 | 20.64 → 20.42 | −1.07% | 21.88 → 21.72 | −0.37% |
| Tiny | 15 | 20.73 → 20.67 | −0.33% | 21.72 → 22.04 | −0.61% |

[Fixed input](schwa-review/cleanup-cost.mjs) timed compiler entry on
frozen LF3 compiler sources with cached Wasm modules and fresh instances.
We measured both module construction orders, each with 101 alternating
pairs after five warmups.

| Built first | CPU | Median ms, LF3 → LF4 | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| LF3 | 7 | 46.538 → 46.233 | −0.65% | 50.719 → 51.145 | −0.21% |
| LF3 | 15 | 47.508 → 47.773 | +0.56% | 51.787 → 52.399 | +0.70% |
| LF4 | 7 | 46.921 → 46.933 | +0.03% | 51.254 → 50.955 | +0.16% |
| LF4 | 15 | 47.689 → 47.800 | +0.23% | 52.225 → 51.579 | −0.37% |

Self-build medians stayed within 1.5%. Fixed-input medians stayed
within 1% in both orders. The sign varied by CPU and order.

## Opaque release contracts

[LF3](schwa-review/ROADMAP.md#lf3-opaque-library-composition) lets a
checked library hide a linear handle or an owned tree behind a nominal
type. The existing layout pass knows whether a handle needs settlement
and whether release follows child links. Both compilers use those facts
at each release. [Describe](schwa-manual/tools.md#checking-a-prefix)
publishes `structuralRelease` on the type and on owned results. Where
release is available, `cleanupEffects` gives its bound. A leaf needs
`write release` and a tree also needs `read`, whether the compiler emits
loads directly or shares a helper. Only the defining library may split
the owner. A consumer such as `finish!` has its own effect contract.

The [client](examples/delivery.schwa) registers that consumer with
`with-cleanup`. We chose two private representations and wrote the
corresponding WAT before the Schwa implementations. Both compilers
match the complete assembled targets. The 18-byte `deliver` and 4-byte
`report` bodies are identical across representations. The contract
itself needs no code, pointer, table entry or runtime type information.

| Private representation | Whole module | Reference |
|---|---:|---|
| Ticket and count | 596 bytes | [WAT](tests/reference-delivery.wat) |
| Owned packet | 623 bytes | [WAT](tests/reference-delivery-nested.wat) |

The [delivery test](tests/delivery.mjs) replaces just the imported file.
Across 48,000 calls with the original and early-return clients, it checks
each result, cumulative receipt and complete heap recovery. The
[structural tests](tests/point-library.mjs) mix private fields at
different offsets, absent and present children, qualified imports and
re-exports. They check 10,000 more recoveries. Effect explanations stop
at an imported call so private fields remain hidden.

[Session tests](tests/point-session.mjs) exercise both engines. The
self-hosted session also supports file reload. An inferred owner from
an operations-only import depends on its defining layout even if a
local layout has the same name. Adding a child first invalidates a
caller that excludes reads. Changing a child field from an integer to
a ticket then invalidates structural release with the same Wasm ABI
and offsets. Both failed loads leave the last accepted client runnable.

**Client exercise.** One agent received the public signatures, cleanup
syntax and small client. It doubled the result, returned −1 for negative
input and swapped libraries on the first attempt at each task (3/3).
It needed no private source or client edits for the swap. For counts
17, 0 and −5 with ticket 4, both libraries returned 34, 0 and −1 with
receipts 4, 8 and 12. Deliberately registering `received` as cleanup
exposed a generic linear-use error. Both checkers now say that
`received` must consume `(@own connection)` and return no value.
The tool still highlights the enclosing form. Comparative evaluation
requires the separate held-out tasks.

### Cost against LF2

Baseline `5732f51`. The Schwa compiler sources grew by 21 lines and
1,204 bytes. Chez and successive self-builds agree byte for byte.
The core is 41,251 bytes above M0 (+11.95%) and 2,413 below E2.

| Metric | LF2 | LF3 | Change |
|---|---:|---:|---:|
| Core bytes | 386,170 | 386,431 | +261 (+0.068%) |
| REPL bytes | 336,316 | 336,578 | +262 (+0.078%) |
| Tool backend bytes | 398,294 | 398,672 | +378 (+0.095%) |
| Core static bytes | 144,192 | 144,336 | +144 |
| REPL static bytes | 132,608 | 132,768 | +160 |
| Tool static bytes | 144,624 | 144,848 | +224 |
| Self-build requests | 1,248,932 | 1,249,171 | +239 |
| Requested bytes | 39,494,431 | 39,495,970 | +1,539 |
| Rounded bytes | 39,917,112 | 39,918,704 | +1,592 |
| Peak arena bytes | 41,014,528 | 41,015,192 | +664 |

All four [arena counts](tools/compiler-arena.mjs) and output bytes
are unchanged on frozen LF2 sources, Tailwind, tiny and linear fields
(386,170, 63,550, 71 and 708 bytes). The repeated-layout
[series](schwa-review/check-mission.mjs) is still 517, 705, 809,
915, 1,020, 1,126 and 1,338 bytes.

### LF3 compilation time

Node 26.14.0 on two pinned CPUs of a shared Threadripper PRO 9965WX.
[Fresh processes](tools/compiler-growth.mjs) ran 61 alternating pairs
after three warmups. [Fixed input](schwa-review/cleanup-cost.mjs)
timed compiler entry on frozen LF2 sources with cached Wasm modules
and fresh instances, 101 alternating pairs after five warmups.
The final column gives the median change within pairs.

| Input | CPU | Median ms, LF2 → LF3 | Change | p95 ms | Paired change |
|---|---:|---:|---:|---:|---:|
| Self | 15 | 135.50 → 136.59 | +0.80% | 139.21 → 140.35 | +0.37% |
| Self | 7 | 137.91 → 137.91 | +0.01% | 141.12 → 142.35 | +0.15% |
| Fixed | 15 | 48.044 → 48.468 | +0.88% | 53.693 → 54.609 | +0.37% |
| Fixed | 7 | 49.016 → 49.754 | +1.51% | 52.223 → 53.305 | +1.67% |
| Tailwind | 15 | 60.73 → 60.80 | +0.12% | 61.87 → 62.77 | +0.32% |
| Tailwind | 7 | 59.58 → 59.55 | −0.04% | 61.71 → 62.37 | +0.36% |
| Tiny | 15 | 21.99 → 21.80 | −0.86% | 23.34 → 23.03 | −0.44% |
| Tiny | 7 | 21.05 → 21.25 | +0.98% | 22.84 → 22.37 | +0.05% |

Both self-build medians stayed within 1.5%. Fixed input on CPU 7
crossed the 1% review threshold. We repeated that test for 201 pairs
on each CPU, then ran another 201 pairs reversing only the order of
`WebAssembly.Module` construction. Execution still alternated.

| Built first | CPU | Median ms, LF2 → LF3 | Change | p95 ms | Paired |
|---|---:|---:|---:|---:|---:|
| LF2 | 15 | 49.093 → 49.280 | +0.38% | 52.433 → 53.324 | +0.19% |
| LF2 | 7 | 47.245 → 47.853 | +1.29% | 51.109 → 52.671 | +1.16% |
| LF3 | 15 | 46.062 → 46.094 | +0.07% | 51.235 → 50.285 | −0.16% |
| LF3 | 7 | 48.829 → 48.261 | −1.16% | 52.615 → 52.113 | −1.25% |

The increase on CPU 7 repeated in the original order and reversed in
the control. These runs do not establish a consistent slowdown. Use
both construction orders in future fixed-input comparisons. Run
`node schwa-review/cleanup-cost.mjs "$old" 201` from the new tree,
then repeat with `--new-first` after the count.

## Linear field lowering and exits

[LF2](schwa-review/ROADMAP.md#lf2-exact-lowering-and-exits) closes the
16-byte gap in [linear fields](examples/linear-fields.schwa). The checked
source and allocator are unchanged. The
[reference WAT](tests/reference-linear-fields.wat) gained one line
break. Both compilers reproduce **all 708 bytes** of the original
assembled LF1 reference. The body of `dispose!` goes from 30 to 20
bytes and `detach` from 19 to 13. The other nine bodies stay identical.
Three temporary locals disappear.

Only the checker can introduce the private `let` that marks snapshots.
After checking the body, each expander compares the first call's leading
operands with the bound locals in pattern order. A complete match
places the loads there. The usual `local.tee` rule keeps any value
read again. A single result can also stay below a void call whose
operands only read locals, globals or constants. No extra pass over
ordinary functions is needed. The no-value diagnostic skips lookup
of built-in forms, including a private `let` with no macro expansion.

The [tests](tests/linear-fields.mjs) check 24,000 cancellations and
resumptions, later reads, incomplete and reversed argument matches,
immediate reuse, 63 rejections and session rollback. A separate probe
instruments a copy of the emitted WAT after checking. It compares
each ticket and count, allocation address, original byte extent and
release order. In particular, the wrapper returns four bytes even
though the allocator rounds it up to eight. A failed second acquisition
settles the first owner alone. Normal completion, a jump, early return
and exceptions in the body or the return expression all settle the
registered owners in reverse order. The uninstrumented module runs
the same paths. The [depth series](schwa-review/check-mission.mjs)
remains 517, 705, 809, 915, 1,020, 1,126 and 1,338 bytes.

### Cost against LF1

Baseline `0d3d394`. Sources under `schwa/` grew by 51 lines, including
eight for LF1 line wrapping in `c2f09dd`. Static data stays at 144,192
bytes. Chez and successive self-builds agree byte for byte. The core
is 40,990 bytes above M0 (+11.87%) and 2,674 below E2.

| Metric | LF1 | LF2 | Change |
|---|---:|---:|---:|
| Core bytes | 385,808 | 386,170 | +362 (+0.094%) |
| REPL bytes | 335,954 | 336,316 | +362 (+0.108%) |
| Tool backend bytes | 397,930 | 398,294 | +364 (+0.091%) |
| Self-build requests | 1,247,966 | 1,248,932 | +966 |
| Requested bytes | 39,463,824 | 39,494,431 | +30,607 |
| Rounded bytes | 39,886,288 | 39,917,112 | +30,824 |
| Peak arena bytes | 40,979,424 | 41,014,528 | +35,104 |

All four [arena counts](tools/compiler-arena.mjs) are unchanged on
frozen LF1 sources, Tailwind and tiny. Their output is byte-identical
at 385,808, 63,550 and 71 bytes respectively. On the linear fields
example, requested and rounded bytes each fell by 80. Requests stayed
at 4,993 and the peak at 196,608 bytes.

### Compilation time

Two pinned runs on separate cores of a shared Threadripper PRO 9965WX
used Node 26.14.0. [Fresh processes](tools/compiler-growth.mjs) ran 61
alternating pairs after three warmups.
[Fixed input](schwa-review/cleanup-cost.mjs) timed compiler entry
on LF1 sources with cached modules and fresh instances for 101
alternating pairs after five warmups. The last column gives the
median percentage change within pairs.

| Input | CPU | Median ms, LF1 → LF2 | Change | p95 ms | Paired change |
|---|---:|---:|---:|---:|---:|
| Self | 15 | 143.78 → 145.00 | +0.85% | 301.33 → 280.03 | +0.01% |
| Self | 7 | 138.98 → 140.30 | +0.95% | 223.13 → 236.34 | +0.03% |
| Fixed | 15 | 47.848 → 47.789 | −0.12% | 79.695 → 81.324 | −0.11% |
| Fixed | 7 | 49.932 → 49.972 | +0.08% | 58.983 → 57.190 | −1.00% |
| Tailwind | 15 | 64.60 → 63.88 | −1.11% | 73.79 → 72.57 | −0.74% |
| Tailwind | 7 | 64.59 → 63.83 | −1.18% | 95.37 → 96.47 | +0.16% |
| Tiny | 15 | 21.77 → 21.78 | +0.05% | 24.14 → 24.68 | −0.20% |
| Tiny | 7 | 21.53 → 21.53 | −0.01% | 25.05 → 23.45 | −0.14% |

The self-build rows use the final source formatting. An earlier
61-pair run with the same compiler bytes before line wrapping gave
+0.15% and +0.35% on CPUs 15 and 7. The high p95s and differences
between medians and paired changes warrant caution about small
shifts. All self-build medians stayed within the 1.5% target and
both fixed-input medians within 1%.

**Tiny startup follow-up.** For 61 more pairs, we timed file read,
Wasm compilation and instantiation together after JS imports, then
the first `main()` including lazy work. For 101 pairs, we timed
`main()` with the compiled module cached and a fresh instance. All
times below are median milliseconds.

| Phase | CPU 15, LF1 → LF2 | CPU 7, LF1 → LF2 |
|---|---:|---:|
| Wasm setup | 2.423 → 2.276 | 2.114 → 2.172 |
| First entry | 2.543 → 2.548 | 2.565 → 2.544 |
| Cached entry | 0.1812 → 0.1813 | 0.1895 → 0.1897 |

The earlier 0.37 ms increase on tiny did not repeat. Wasm setup varied
in opposite directions. Neither compiler entry measurement shows a
consistent increase of that size.

## Linear fields

[LF1](schwa-review/ROADMAP.md#lf1-linear-fields-and-consuming-decomposition)
lets a checked heap record carry a linear handle. Both compilers
consume the entire owner in `split-owned`. They snapshot the fields
and keep the right to release the original storage in the linear
checker. A direct or nested ticket rules out implicit structural
release. The layout pass records one affected field for diagnostics.
There is no new client metadata, tag, flag or allocation.

The [two-layer example](examples/linear-fields.schwa) and the
[hand-written WAT](tests/reference-linear-fields.wat) each pass
12,000 cancellations and 12,000 detachments followed by further use.
The [tests](tests/linear-fields.mjs) check the rolling receipt and the
full free interval after each operation. They also cover 60 rejected
programs, loans, shadowing the original owner, reuse before reading
snapshots and rollback after an edit to a nested field. The tool
reports the loan type of a projection and identifies the field
blocking release.

**At LF1 the zero-overhead test remained open.** Both compilers emitted the
same 724 bytes against the 708-byte reference. The reference uses
[the shared heap](tests/reference-release-heap.wat) after the receipt
buffer. Nine of eleven bodies matched. `dispose!` was 30 bytes against
20 and `detach` was 19 against 13. [LF2](#linear-field-lowering-and-exits)
closes both gaps and traces release order separately.
The repeated-layout [mission probe](schwa-review/check-mission.mjs)
retains the 517, 705, 809,
915, 1,020, 1,126 and 1,338-byte series through depth 16.

### Cost against the drawing build

Baseline `26d6a61`. Compiler sources under `schwa/` grew by 112 lines.
Static data grew from 144,032 to 144,192 bytes. Chez and two successive
self-builds reproduce the same core. Tailwind and tiny are unchanged
byte for byte at 63,550 and 71 bytes.

| Metric | Drawing | LF1 | Change |
|---|---:|---:|---:|
| Core bytes | 384,423 | 385,808 | +1,385 (+0.36%) |
| REPL bytes | 334,569 | 335,954 | +1,385 (+0.41%) |
| Tool backend bytes | 396,488 | 397,930 | +1,442 (+0.36%) |
| Self-build requests | 1,244,689 | 1,247,966 | +3,277 |
| Requested bytes | 39,364,120 | 39,463,824 | +99,704 |
| Rounded bytes | 39,785,248 | 39,886,288 | +101,040 |
| Peak arena bytes | 40,842,632 | 40,979,424 | +136,792 |

The [arena probe](tools/compiler-arena.mjs) on frozen compiler input
used five fewer requests and 688 more rounded bytes. Tailwind used 11
more requests and 608 more rounded bytes. Both peaks were unchanged.
Since M0 (`acb3890`), the core grew 40,628 bytes (+11.77%). It remains
3,036 bytes below E2.

The first implementation compared parameter names by loading their
atoms even in ordinary code. Three of four fixed-input median
comparisons crossed the 1% review threshold, with considerable
variation. The final implementation restored the original identity
comparison and assigns private names to checked owners only after
duplicate checking. This keeps the original address valid under
shadowing and costs 35 core bytes relative to the first implementation.

The final [fresh builds](tools/compiler-growth.mjs) used 61 alternating
pairs after three warmup pairs. [Fixed builds](schwa-review/cleanup-cost.mjs)
used 101 alternating pairs after five warmup pairs with cached Wasm
modules and fresh instances. Both compilers emitted the same 384,423
bytes on frozen drawing sources. CPUs 9 and 15 ran sequentially on a
Threadripper PRO 9965WX with Node 26.14.0. Other workloads shared the
machine. The change column compares the two medians. The last column
takes the median of changes within each pair.

| Input | CPU | Median ms | Change | p95 ms | Paired change |
|---|---:|---:|---:|---:|---:|
| Self | 9 | 155.87 → 157.42 | +0.99% | 224.00 → 231.19 | +1.03% |
| Self | 15 | 136.11 → 136.13 | +0.02% | 143.17 → 141.00 | +0.08% |
| Fixed | 9 | 54.115 → 55.085 | +1.79% | 84.699 → 86.565 | +0.09% |
| Fixed | 15 | 49.451 → 49.136 | −0.64% | 60.243 → 57.990 | −0.13% |
| Tailwind | 9 | 65.71 → 63.78 | −2.92% | 83.97 → 69.93 | −0.17% |
| Tailwind | 15 | 58.64 → 58.94 | +0.50% | 62.17 → 64.96 | −0.06% |
| Tiny | 9 | 20.45 → 20.82 | +1.80% | 23.12 → 23.13 | +0.65% |
| Tiny | 15 | 19.65 → 20.02 | +1.89% | 20.92 → 21.55 | +1.12% |

Self-build stayed inside the 1.5% target. CPU 9 crossed the 1%
fixed-input review threshold. The quieter confirmation on CPU 15
and both paired medians give no consistent direction for that change.
Tiny increased by 0.37 ms on both CPUs. Recheck cold start and the
fixed input before attributing the extra time to a compiler phase.

## Drawing scope

The [checked client](examples/drawing.schwa) and both compilers
reproduce the [independent WAT](tests/reference-drawing.wat) byte for
byte. The renderer is a separate zero-argument entry reading a clip
word and two coordinates. The caller installs a world for that call
and restores the incoming one. The 168-byte module has an 11-byte
renderer and a 44-byte caller. Three local snapshots suffice. The
result stays on the operand stack during restoration. The nonthrowing
path adds no handler, heap storage, descriptor, runtime flag or call.

### Design and evidence

- The [first experiment](tests/drawing.mjs) keeps one saved clip word
  in a private linear handle. Two nested `with-cleanup` scopes restore
  on early return. The module is 178 bytes including the private
  acquisition and disposal functions. It has a different contract
  from the three-field reference. Both compilers reject a double
  consumption and an attempt to close the outer scope first.
- For three fields, [with-saved](schwa-manual/language.md#drawing-scopes)
  expresses a linear record with a fixed operation on exit. The library
  names only its own mutable numeric globals. A client cannot name the
  record or its inverse. Direct restoration cannot throw. This avoids
  a general first-class product and a new calling convention.
- Both compilers check exported macro expansions in the caller. The
  instruction audit tracks the exact global and read/write direction
  even through inlining. The contract exposes `read` and `write`.
  A potentially throwing body keeps the existing exception path.
  Traps bypass cleanup under the checked host contract. Both session
  engines reject an incompatible effect edit without replacing the old
  function. The self-hosted session also rechecks macro edits.
- [Transform](ggg/transform.schwa) now exposes only `with-transform`.
  Clip and translation scopes also restore on crossed exits. The
  [unit tests](tests/units.schwa) exercise real record state, argument
  order, a branch across three kinds of scopes and a nested return.
  The low-level clip pair still serves split UI calls. Ordinary code
  retains handlers. Tailwind grew 63,458 → 63,550 bytes (+92).

### Turntable

The [CPU client](examples/turntable.schwa) uses Studio's 60 frames at
20 fps. The [timeline](examples/lib/timeline.schwa) lends a fresh
camera per frame and publishes the heading in whole degrees only on
completion. The movie lives in the caller's buffer. Rendering a GIF
or checking GPU and host behavior is outside this test.

The [tests](tests/turntable.mjs) check every sample, skip the duplicate
endpoint and interrupt frame 3 on 17,000 calls. A nonzero outer world
returns intact. Completed frames are replaced, the interrupted frame
and the rest of the previous movie survive. Returning the camera or
its element fails in both compilers. The current `S4000` explains the
scalar requirement but omits the lifetime of the camera.

One agent received only the client and interface. All three edits
worked with both compilers. It doubled the motion using time, returned
the index before publishing frame 3 and changed the import to an
alternate implementation. The alternate calls both helpers directly
instead of inlining. This is a small interface exercise. It gives no
comparative result about agent performance.

### Cost against the pre-drawing build

Baseline `b9c6a4c`. Compiler source under `schwa/` grew by 108 lines.
Static data grew from 143,888 to 144,032 bytes.

| Metric | Before | Drawing | Change |
|---|---:|---:|---:|
| Core bytes | 382,889 | 384,423 | +1,534 (+0.40%) |
| REPL bytes | 333,038 | 334,569 | +1,531 (+0.46%) |
| Tool backend bytes | 394,947 | 396,488 | +1,541 (+0.39%) |
| Self-build requests | 1,241,325 | 1,244,689 | +3,364 |
| Requested bytes | 39,259,983 | 39,364,120 | +104,137 |
| Rounded bytes | 39,680,144 | 39,785,248 | +105,104 |
| Peak arena bytes | 40,805,912 | 40,842,632 | +36,720 |

On the same frozen compiler sources the [arena probe](tools/compiler-arena.mjs)
recorded unchanged request count and peak, with 24 extra rounded
bytes. Tailwind used 6,272 more rounded bytes, crossing one more
32 KiB chunk to 8,267,848 bytes. The
[mission probe](schwa-review/check-mission.mjs)
kept the repeated-layout series at 517, 705, 809, 915, 1,020, 1,126
and 1,338 bytes at depths 1, 4, 6, 8, 10, 12 and 16.

[Fresh builds](tools/compiler-growth.mjs) used three warmup pairs and
61 alternating pairs per CPU. [Fixed builds](schwa-review/cleanup-cost.mjs)
used 101 pairs on the frozen compiler input with a cached Wasm module
and fresh instances. Both emitted the previous 382,889 bytes. Node
26.14.0 ran on a Threadripper PRO 9965WX. Other verification overlapped
some runs. Small changes in these timings are within run variation.

| Input | CPU | Median ms, before → after | Change | p95 ms, before → after |
|---|---:|---:|---:|---:|
| Self | 9 | 134.51 → 133.58 | −0.69% | 136.57 → 136.19 |
| Self | 3 | 130.20 → 129.47 | −0.56% | 137.71 → 137.19 |
| Fixed | 9 | 45.498 → 45.649 | +0.33% | 50.532 → 49.796 |
| Fixed | 3 | 48.808 → 48.138 | −1.37% | 54.750 → 54.517 |
| Tailwind | 9 | 57.98 → 57.99 | +0.02% | 59.83 → 59.86 |
| Tailwind | 3 | 55.93 → 56.20 | +0.48% | 57.76 → 57.38 |
| Tiny | 9 | 19.65 → 19.76 | +0.58% | 21.12 → 20.89 |
| Tiny | 3 | 19.12 → 19.20 | +0.41% | 21.73 → 20.64 |

Both self and fixed medians stayed within the growth review targets.
The core remains 4,421 bytes below E2. Since M0, it grew 39,243 bytes
(+11.37%). In a separate 61-pair run on CPU 9 against M0, median
self-build fell 143.92 → 139.97 ms (−2.75%). Tailwind and tiny grew
2.73% and 1.00% cumulatively. Retain the
[scheduled inspection](schwa-review/ROADMAP.md#scheduled-compiler-cost-work)
of temporary allocations and emitted handlers.

## Compiler cost before drawing

Compared with the point pilot (`64820ed`), the compiler at `e7570f9`
is **10,374 bytes smaller**. Language rules, runtime,
limits and checks are unchanged. The [word](examples/lib/words.schwa)
and [point](examples/lib/points.schwa) libraries moved to `examples/lib`.
Use `(examples lib words)` and `(examples lib points)` to import them.

### Where the savings came from

An 80-build CPU profile on the fixed point sources with Node
`--no-liftoff` attributed 3.41% of samples to `name-in-module`,
2.89% to `counted-any` and 2.37% to the linker's `reach!`. Inlining
can move samples into a caller. Each change was also timed separately.

- [Linking](schwa/link.schwa) uses the existing definition mark once
  per link. A fresh number separates pieces, whole modules and failed
  attempts. A whole module counts names across all eight definition
  groups once, saturating each count at two. Small session pieces
  already list their definitions in order. A single scan per function
  also establishes its suffix when a library redefines a name.
- [Place types](schwa/defs.schwa) use 64 buckets with vectors allocated
  on demand. The bucket selects candidates. All eight fields still
  participate in identity. The session sweep removes dead entries
  in every bucket. On fixed compiler input, the individual prototypes
  for names, reachability and types saved 4.6%, 4.1% and 3.7% at
  the median in 51 warm pairs each. These numbers do not add.
- Source and generated signatures allocate names and types together.
  A zero-parameter function needs neither. The isolated change removed
  2,219 requests. The [checked pass](schwa/checked.schwa) now shares
  form tests, short row builders and field initialization across the
  two record constructors. The frame path still requires a region and
  the heap path still accounts for pending owners.
- Sharing less frequent reference and lane tests along with the
  preceding changes brought the core to 389,586 bytes (`57202c2`).
  Moving four more tests out of line saved another 508 bytes but
  slowed fresh Tailwind builds by 0.91% and 1.04%. Keep `counts?`,
  `several?`, `lanes-type?` and `int-type?` inline. With them inline
  a separate 81-pair run measured 56.36 → 56.38 ms.
- [String construction](schwa/fail.schwa) saved the final 6,697
  bytes. The compiler expanded a separate writer at each diagnostic
  site. It now evaluates the parts left to right and calls one writer
  per common arity. All 373 conversions matched the old sequence of
  parts after removing the string annotations. The public `string-of`
  macro and formatting of mixed strings and numbers stay as before.

### Size and memory

| Metric | Points | After review | Change |
|---|---:|---:|---:|
| Core bytes | 393,263 | 382,889 | −2.64% |
| REPL bytes | 343,858 | 333,038 | −3.15% |
| Tool backend bytes | 405,427 | 394,947 | −2.58% |
| Self-build requests | 1,320,113 | 1,241,325 | −5.97% |
| Requested bytes | 41,190,988 | 39,259,983 | −4.69% |
| Rounded bytes | 41,646,560 | 39,680,144 | −4.72% |
| Peak arena bytes | 42,741,552 | 40,805,912 | −4.53% |

Code fell 10,633 bytes. Names grew 215, function entries 23, data 16
and globals five. Static memory grew 16 bytes to 143,888. Compiler
source grew 78 lines. The new self-build creates 31,185 fewer form
pairs, 9,815 fewer expression nodes and 7,973 fewer instructions.

The [arena probe](tools/compiler-arena.mjs) on **fixed** point compiler
source shows a smaller effect. Both builds produce the old 393,263
bytes. Requests fell 2,090, requested bytes grew 4,782 and rounded
bytes fell 5,400. Peak stayed at 42,741,552. Tailwind peak stayed at
8,235,080. Most self-build memory savings come from doing less
expansion on the compiler's own source.

One imported walk rose from 98,160 to 99,344 rounded bytes.
This crossed a chunk boundary, taking peak from 98,304 to 131,072.
At 500 walks, peak stayed at 3,899,408. A sparse map for names still
crossed the small boundary and raised fixed compiler peak by 98,312
bytes, so keep the dense module counts. Revisit the short-input
case at the [next review](schwa-review/ROADMAP.md#scheduled-compiler-cost-work).

### Timing and reproduction

[Fresh builds](tools/compiler-growth.mjs) used three warmup pairs,
then 61 alternating pairs per row on Node 26.14.0, Threadripper PRO
9965WX. The two runs on CPU 9 and one on CPU 3 overlapped other
verification to different degrees. All three self-builds improved at
both percentiles. Changes on the two smaller inputs varied in sign.

| Input | CPU | Median ms, before → after | Change | p95 ms, before → after |
|---|---:|---:|---:|---:|
| Self | 3 | 168.83 → 152.51 | −9.67% | 203.05 → 179.44 |
| Self | 9 | 161.40 → 145.45 | −9.88% | 164.16 → 149.18 |
| Self, repeat | 9 | 151.94 → 136.24 | −10.33% | 159.14 → 141.62 |
| Tailwind | 3 | 65.31 → 64.97 | −0.52% | 68.00 → 67.55 |
| Tailwind | 9 | 58.20 → 58.40 | +0.35% | 60.04 → 60.58 |
| Tailwind, repeat | 9 | 58.73 → 58.67 | −0.11% | 61.21 → 60.43 |
| Tiny | 3 | 24.04 → 23.50 | −2.24% | 26.75 → 25.55 |
| Tiny | 9 | 19.98 → 20.04 | +0.28% | 21.63 → 21.29 |
| Tiny, repeat | 9 | 19.92 → 20.01 | +0.45% | 21.15 → 21.63 |

[Warm builds](schwa-review/cleanup-cost.mjs) use a new instance
per compilation and time main with file I/O. On fixed compiler
input, medians in 101 pairs fell 63.589 → 57.929 ms on CPU 3 and
55.231 → 49.712 on CPU 9. A 151-pair repeat on CPU 9 measured
55.461 → 49.452 ms and p95 61.130 → 55.105. That repeat measured
layouts only, deep, wide and 32 sites at 0.299, 0.403, 0.562 and
0.428 ms, within five microseconds of their previous medians.

In 151 [walk pairs](schwa-review/call-cost.mjs) on CPU 9, one inline
walk took 0.274 → 0.275 ms and 500 took 4.372 → 3.950 ms. The latter
p95 fell 5.501 → 4.872. The corresponding calls took 0.332 → 0.335
and 1.013 → 1.014 ms. Both compilers emitted identical modules and
the tests executed empty, nonempty and invalid prefixes.

Chez bootstrap took 929.10 → 906.63 ms at the median in 31 pairs on
CPU 7 and 1,036.80 → 998.83 at p95. Since M0 (`acb3890`), core size
grew 37,709 bytes (+10.92%). In 61 pairs on CPU 9 against M0, fresh
self-build median fell 150.90 → 148.36 ms (−1.69%). Tailwind and tiny
medians were up 2.51% and 2.12% cumulatively.

Run from the reviewed tree with both compilers built. Set `old` to
an absolute path to the point pilot.

```sh
taskset -c 9 node tools/compiler-growth.mjs "$old" 61
taskset -c 9 node schwa-review/cleanup-cost.mjs "$old" 151
walk=schwa-review/call-cost.mjs
taskset -c 9 node "$walk" "$old/out/schwac.wasm" 151 --walks
node "$walk" "$old" --arena --walks
node tools/compiler-arena.mjs --sites
here=$PWD
(cd "$old" && node tools/compiler-arena.mjs schwa/schwac.schwa "$here")
```

### Decisions and checks

- Deferring private release bodies saved 55 microseconds on layouts
  alone, added 247 bytes and gave no saving when an unused procedure
  disposed of the object. Separate plan storage added 83 bytes and
  saved 984 arena bytes on fixed input. Packing the flags saved seven
  compiler bytes and the same 984 arena bytes but required another
  saturation rule. Keep the straightforward representation and
  validation of every user definition.
- A shared scratch context for checked inlining saved 132,000 rounded
  bytes across 500 sites and five compiler bytes. Timing varied with
  no reliable improvement. Keep the independent per-expansion state.
- [Compiler tests](tests/compile.sh) passed in phases, including all
  38 checked commands, byte-identical bootstrap, high memory, file
  and session cancellation. Both compilers agreed on 645 diagnostic
  fixtures. The instrumented compiler agreed on 98 programs and 715
  diagnostic and header cases, and handled 240 malformed variants.
  Forced sweeps and session threads passed. In a separate stress test,
  257 libraries exported one spelling. The old, new and Chez compilers
  agreed on all 10,693 bytes, including the names. The result was 32,896.
- The [mission probe](schwa-review/check-mission.mjs) still produces
  517, 705, 809, 915, 1,020, 1,126 and 1,338 bytes at depths 1, 4, 6,
  8, 10, 12 and 16. Independent WAT comparisons still give 111 and
  137 bytes for walks, 517 and 579 for releases and 643 for points.
  The drawing scope remains the next pilot.

## Second checked library

Against `52ca4ad`, the [point library](examples/lib/points.schwa) adds
opaque layouts, direct functions with place parameters and owned
results, and shared calls on frame records. See the
[contract](schwa-manual/language.md#opaque-records) and
[client](examples/point.schwa). Both compilers retain the defining
declaration through an import, prefix, filter or re-export. Only the
library can construct the object or access fields. A local namesake
cannot capture a loan or change the extent used for release.

### Replacement and reproduction

- The [WAT reference](tests/reference-point.wat) was assembled and
  exercised independently before compiling the example. It includes
  the existing [heap](tests/reference-release-heap.wat), a frame
  allocator and both callers. The [test](tests/point-wat.mjs) compares
  all **643 bytes**. Both compilers matched on the first comparison.
  Bodies in bytes are 42 for the frame allocator, 36/117/163 for
  the heap, 24 for construction, 7 for the shared reader and 20/34
  for the heap and frame callers. The reader takes one address and
  loads one word. Inlining the frame operation adds no wrapper call.
  The test runs 12,000 calls per path with checks on both fields,
  frame reuse and the free list.
- The [connection tests](tests/point-library.mjs) cover an imported
  cleanup action, aliases, early exits and immediate construction in
  argument order. They reject 22 invalid programs. The
  [session tests](tests/point-session.mjs) check both REPLs, including
  rejection of escaping loans and raw access. The self-hosted loader
  also replaces the private layout, changing the offset of `x` from
  0 to 8 and the allocation stride from 8 to 16. It runs the unchanged
  client for 10,000 releases after each edit. A field requiring child
  cleanup, a stronger parameter permission and a wider effect each
  fail atomically. Restoring the original representation succeeds.
- Checked libraries currently admit nonempty scalar layouts. This
  pins cleanup to `write release` without a new effect syntax. A named
  action must meet its own declared bound. The client can take a heap
  owner. The library retains the frame and lends the record inside
  `frame-x`. The client cannot open a frame around arbitrary operations
  on this abstract type yet.
- All commands in [compiler tests](tests/compile.sh) passed in phases,
  including 38 checked commands, self-hosting, high memory and the
  language card. Both compilers agreed on all 645 diagnostic fixtures.
  Session threads and cancellation passed. The
  [mission probe](schwa-review/check-mission.mjs) reports 42 for the
  heap call, frame projection and frame call in both REPLs. Repeated
  layouts at depths 1, 4, 6, 8, 10, 12 and 16 stayed at 517, 705, 809, 915,
  1,020, 1,126 and 1,338 bytes.

### Client exercise

An independent agent received the signatures, client and manual.
It had no need for private source. Moving the client to a scratch
directory required fixing its module name. The diagnostic identified
the mismatch. All three computation edits then compiled on the first
attempt. Adding `y` to the read produced 646 bytes. Returning −1 for
negative `x` after acquisition produced 665 bytes. Switching the guarded
calculation to `frame-x` produced 262 bytes and removed the heap.
Both compilers emitted identical modules. Each passed seven input pairs
and 200,000 repeated calls. An attempted read after release gave
`S6005` on the offending line with the read and addition in context.
This single exercise covers one public interface.

### Compiler cost

| Metric | Linear loans | Points | Change |
|---|---:|---:|---:|
| Core bytes | 392,730 | 393,263 | +533 |
| REPL bytes | 343,331 | 343,858 | +527 |
| Tool backend bytes | 404,493 | 405,427 | +934 |
| Self-build arena requests | 1,319,102 | 1,320,113 | +1,011 |
| Requested bytes | 41,162,827 | 41,190,988 | +28,161 |
| Peak arena bytes | 42,641,544 | 42,741,552 | +100,008 |

Core growth was 0.14%. Code grew 365 bytes and data grew 108.
Static memory rose by 112 bytes to 143,872. The two compiler trees
grew 109 lines net. On fixed compiler and Tailwind input, the output,
request count, requested bytes and peak arena were unchanged.

[Fresh processes](tools/compiler-growth.mjs) used Node 26.14.0 on a
Threadripper PRO 9965WX. Each row used three warmup pairs and 61
alternating pairs pinned to the listed CPU. Both compilers rebuilt
themselves byte for byte. The first two runs overlapped tests.

| Input | CPU | Median ms, before → after | Change | p95 ms, before → after |
|---|---:|---:|---:|---:|
| Self | 3 | 165.46 → 165.16 | −0.18% | 173.66 → 171.74 |
| Self | 9 | 149.40 → 150.20 | +0.53% | 157.20 → 153.05 |
| Self, quiet | 9 | 150.27 → 150.60 | +0.22% | 155.43 → 153.64 |
| Tailwind | 3 | 65.90 → 66.18 | +0.44% | 75.59 → 74.54 |
| Tailwind | 9 | 58.21 → 58.41 | +0.33% | 59.94 → 59.89 |
| Tailwind, quiet | 9 | 57.95 → 58.13 | +0.30% | 60.20 → 59.70 |
| Tiny | 3 | 26.38 → 26.35 | −0.10% | 27.78 → 28.35 |
| Tiny | 9 | 20.04 → 19.90 | −0.71% | 21.29 → 21.11 |
| Tiny, quiet | 9 | 19.82 → 19.79 | −0.17% | 21.15 → 21.38 |

In [101 warm pairs](schwa-review/cleanup-cost.mjs) on fixed compiler
source, medians went from 54.437 to 54.537 ms on CPU 9 (+0.18%) and
57.551 to 57.813 ms on CPU 3 (+0.46%). On CPU 9, layouts only,
deep, wide and 32 sites took 0.299, 0.404, 0.561 and 0.424 ms.
Chez bootstrap time in 31 pairs on CPU 7 went from 834.22 to
836.85 ms (+0.32%) and from 850.07 to 855.13 ms at p95. Since
M0 (`acb3890`) the core grew 48,083 bytes (+13.93%). Fresh median
self-build time in 61 pairs grew from 141.96 to 155.46 ms (+9.51%).

The first complete version with shared parameter validation used
393,286 bytes. Interning the requested place directly and resolving
local ownership without constructing a synthetic type saved 23 bytes.
A separate trial moved the cached effects onto explicit declarations.
It added 27 core bytes. The fixed build requested 7,996 fewer bytes
but saved only 104 after alignment and no peak memory. In 101 pairs,
500 imported calls took 0.400 → 0.398 ms. Keep the current cache.
The [roadmap](schwa-review/ROADMAP.md#scheduled-compiler-cost-work)
retains the next cost experiments.

## Place syntax and linear loans

Baseline `abaa0c1` is the first checked library. Checked place types
now keep the address marker. Replace `(mut (@ T))` with `(@mut T)`,
`(own T)` with `(@own T)` and `(own? T)` with `(@own? T)`. The last
form is for optional owned children. Shared `(@ T)`, nullable `(@? T)`,
mutable slices, vectors and the unrelated shader memory clause
`(own 8)` keep their spelling. There are no compatibility aliases.

### Contract and code

- Any linear handle declared in a checked module can be lent to a
  direct function. Use `(borrow T)` for shared access, `(mut T)` for
  exclusive access and plain `T` to transfer the obligation.
  Both compilers infer the caller's action from the signature.
  The loan checker uses the same binding identities, reborrowing
  rules and evaluation order for records and handles.
- [Checkout](examples/linear-borrows.schwa) lends a registered order
  exclusively to `charge!`, which lends it to `subtotal`. On normal
  return and early exit `finish!` consumes it. A borrower can pass
  on the loan but cannot unwrap, store or consume the order.
  Permissions govern the handle. Effects on the module's state
  are checked separately. External handle validity and issuance
  remain the issuer's responsibility.
- The [new test](tests/linear-borrows.mjs) compares all 98 bytes
  with [WAT](tests/reference-linear-borrows.wat). Bodies are 4, 6
  and 9 bytes. Each loan passes the original integer. There is
  no descriptor, extra pointer, allocation or runtime ownership flag.
  Both compilers reject 51 invalid cases. Both REPLs preserve the
  previous caller after incompatible edits with unchanged Wasm types.
  `describe` preserves the source spelling, mode and address unit.
- Existing linear, composite, stream and predicate examples are
  byte-identical to the baseline with both compilers, at 527, 703,
  864 and 568 bytes. Both phases of [compiler tests](tests/compile.sh)
  passed, including 35 checked commands, self-hosting and high memory.
  Both compilers agreed on all 645 diagnostic fixtures. Cancellation
  and session thread tests also passed. Repeated layouts at depths
  1, 4, 6, 8, 10, 12 and 16 remain 517, 705, 809, 915, 1,020,
  1,126 and 1,338 bytes.

### Compiler growth

| Metric | First library | Loans | Change |
|---|---:|---:|---:|
| Core bytes | 392,710 | 392,730 | +20 |
| REPL bytes | 343,326 | 343,331 | +5 |
| Tool backend bytes | 404,509 | 404,493 | −16 |
| Self-build arena requests | 1,320,120 | 1,319,102 | −1,018 |
| Requested bytes | 41,184,482 | 41,162,827 | −21,655 |
| Peak arena bytes | 42,706,160 | 42,641,544 | −64,616 |

The first working core added 216 bytes. Recognizing the type head
once in storage checks saved 154. Grouping the nominal tags in
permission order saved another 42. The compiler already interns
types by aligned declaration address. Its low bits keep shared,
exclusive and ordinary nominal types distinct through edits. Only
matching declarations can weaken a permission. Wasm sees one i32.

The core code section shrank 58 bytes and data grew 78. Static memory
grew 80 bytes to 143,760. Net source growth in `schwa/` and `meta/`
was 31 lines. On fixed baseline source the arena used three more
requests, 25 more requested bytes and unchanged peak. On Tailwind
it used two more requests, 17 more requested bytes and unchanged
peak. Both outputs remained identical.

[Fresh processes](tools/compiler-growth.mjs) on a Threadripper PRO
9965WX with Node 26.14.0. Three warmups, 61 alternating pairs per
run. Each compiler rebuilt itself byte for byte. The first two
runs overlapped the regression suite.

| Input | CPU | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 3 | 165.82 → 166.79 | +0.59% | 171.20 → 171.50 |
| Self | 9 | 155.96 → 158.06 | +1.35% | 161.69 → 161.91 |
| Self repeat | 9 | 150.65 → 150.59 | −0.04% | 152.93 → 152.79 |
| Tailwind | 3 | 66.23 → 66.15 | −0.12% | 68.54 → 68.44 |
| Tailwind | 9 | 59.63 → 59.91 | +0.47% | 61.68 → 63.72 |
| Tailwind repeat | 9 | 58.27 → 58.98 | +1.22% | 60.68 → 60.68 |
| Tiny | 3 | 25.31 → 25.39 | +0.31% | 27.05 → 26.77 |
| Tiny | 9 | 20.94 → 21.02 | +0.39% | 24.46 → 25.21 |
| Tiny repeat | 9 | 20.10 → 20.15 | +0.26% | 21.41 → 21.49 |

One Tailwind run exceeded the 1% fixed-input review target.
An isolated 151-pair repeat on CPU 9 gave 58.09 → 58.15 ms
(+0.11%) and 59.71 → 60.64 ms at p95. [Warm fixed compiler
builds](schwa-review/cleanup-cost.mjs) on CPU 5 measured
59.454 → 59.992 ms (61 pairs) and 57.034 → 58.214 ms (101 pairs).
The second was +2.07%. Repeating 101 pairs without the regression
suite gave 53.318 → 53.090 ms on CPU 3 and 53.773 → 54.150 ms on
CPU 9. No consistent breach emerged. Temporary call counters showed
683 extra nominal tests in 126,180 type comparisons on fixed compiler
source and 61 in 23,799 on Tailwind. Neither input entered the
handle loan branch. The profiled builds emitted identical bytes.

Chez bootstraps on CPU 5 across 31 pairs took 1,067.71 → 1,055.31 ms
at median and 1,101.10 → 1,107.43 ms at p95. Since M0 the core grew
47,550 bytes (+13.78%). In 61 pairs on CPU 7 fresh self-build median
rose from 138.98 to 151.79 ms (+9.21%). Tailwind and tiny grew 2.59%
and 1.50% respectively over M0.

## First checked library

The [kernel](examples/lib/words.schwa) now owns the walk. The
[client](examples/prefix-sum.schwa) owns the buffer and checks the
length once. The baseline is M6E3B at `cc80e1e`.

### Public contracts

- In Schwa and Chez, a checked library defines direct functions
  over numeric scalars and shared or exclusive i32 slices. Results
  are scalar or void. The same signature limits apply to checked
  `func inline` in a module. Checked imports require checked code
  all the way down. Check unused bodies too. Reject raw imports
  in either direction, `internals`, library globals, host declarations
  and attempts to give an import a reserved name.
- Keep function identity across prefixing, filtering and re-export.
  Check dependencies before clients. A local direct call uses the
  inferred facts. An imported call, including through a callback,
  uses the published bound. Omitting the bound publishes the inferred
  summary. Changing it rechecks clients even with identical Wasm
  types. Explicit `(effects)` remains a promise of no listed effects.
- Check loans in source argument order. Only the leading slice can
  move its snapshots around the call. A library has no way to name
  client storage except via an argument. This lets the compiler
  distinguish its declared reads and writes from ambient buffer
  access. No view escapes or transfers ownership.
- Audit inlined instructions against the operations and declaration
  identities in the expansion. Keep the public call in the effect
  graph. An immutable borrowed buffer base can supply a load or
  store offset. A guarded access one past the buffer still traps
  at runtime. Ordinary address checks are unchanged.
- Both REPLs support imports at startup and in statements. The
  self-hosted REPL also supports file reloads and editing a loaded
  library. Verify all affected definitions before committing code,
  table entries or names. Retire the CLI's independent header filter.
  Chez still has no file reload commands. See the
  [session tests](tests/library-session.mjs).
- [Describe](schwa-manual/tools.md#checking-a-prefix) reports parameter
  permissions, escape, ambient access, the body's effects and the
  published effects, including whether the contract was inferred.

### Exact code and client exercise

Both compilers match both independent modules byte for byte.
The [library test](tests/checked-library.mjs) compiles the actual
client, then changes only the import path and the library's inline
choice in temporary files. Each module runs all 4,097 valid lengths
and four invalid ones. Invalid lengths trap. Memory stays unchanged.
The [original local walk](tests/fixtures/checked-walk.schwa) remains
a control for load evidence and single-module code.

| Form | Complete bytes | Function bodies | Independent WAT |
|---|---:|---|---|
| Inline | 111 | 49 | [Walk](tests/reference-each.wat) |
| Call | 137 | 42 and 18 | [Call](schwa-review/words-call.wat) |

A fresh agent saw the public contract and a client. It doubled the
sum, returned 7 for an empty input and swapped to an ordinary call
by editing only the import. Both builds succeeded on the first try
and passed 14 assertions each, including signed overflow and invalid
lengths. It needed no private source and encountered no diagnostics.
It found outdated manual examples for imports and byte offsets, now
corrected. This was one exercise. It makes no comparative claim
about other languages or tools.

Both phases of [compiler regression tests](tests/compile.sh) passed,
including 34 checked commands, the self-hosting fixed point and
high-memory builds. [The mission probe](schwa-review/check-mission.mjs)
still gives 517, 705, 809, 915, 1,020, 1,126 and 1,338 bytes for
repeated layouts at depths 1, 4, 6, 8, 10, 12 and 16. The scoped
bounded segment stays at 703 bytes.

### Compiler cost

| Metric | E3B | Library | Change |
|---|---:|---:|---:|
| Core bytes | 391,404 | 392,710 | +1,306 |
| REPL bytes | 341,370 | 343,326 | +1,956 |
| Tool backend bytes | 403,015 | 404,509 | +1,494 |
| Self-build arena requests | 1,316,544 | 1,320,120 | +3,576 |
| Requested bytes | 41,079,268 | 41,184,482 | +105,214 |
| Peak arena bytes | 42,571,496 | 42,706,160 | +134,664 |

Core growth is 0.33%, including 1,039 code bytes, 161 data, 99 names
and seven function entries. Static memory grew 160 bytes to 143,680.
Net growth in `schwa/` and `meta/` is 234 lines. The
[arena probe](tools/compiler-arena.mjs) on fixed E3B compiler
source reported unchanged requests and peak with 7,964 extra bytes
requested. Fixed Tailwind used the same 248,116 requests and
8,235,080 peak bytes with 2,664 extra bytes requested. The summary
cache adds one word per function and signature, even in ordinary code.

[Fresh builds](tools/compiler-growth.mjs) on a Threadripper PRO 9965WX
with Node 26.14.0 used three warmups and 61 alternating pairs per run,
including process startup and file I/O. Each compiler rebuilt its
own source byte for byte. Early runs overlapped regression tests.
One Tailwind median crossed the 1% review line. The repeat on the
same CPU with less concurrent work agreed with CPU 9.

| Input | CPU | Median ms, E3B → new | Change | p95 ms, E3B → new |
|---|---:|---:|---:|---:|
| Self | 3 | 162.46 → 162.27 | −0.11% | 170.07 → 169.75 |
| Self | 9 | 166.52 → 167.12 | +0.36% | 171.18 → 171.97 |
| Self repeat | 3 | 154.20 → 154.56 | +0.23% | 158.99 → 158.48 |
| Tailwind | 3 | 66.03 → 66.83 | +1.21% | 69.64 → 69.43 |
| Tailwind | 9 | 62.29 → 62.36 | +0.11% | 65.82 → 65.68 |
| Tailwind repeat | 3 | 60.75 → 60.82 | +0.11% | 63.16 → 64.03 |
| Tiny | 3 | 25.16 → 25.19 | +0.12% | 26.40 → 27.48 |
| Tiny | 9 | 23.63 → 23.51 | −0.51% | 25.28 → 25.75 |
| Tiny repeat | 3 | 21.04 → 20.89 | −0.67% | 22.19 → 22.85 |

On fixed E3B compiler source [warm builds](schwa-review/cleanup-cost.mjs)
had median 63.001 → 63.004 ms, p95 69.549 → 69.509 ms, 61 pairs.
Fresh Chez bootstraps on CPU 5 over 31 alternating pairs took
1,013.85 → 1,002.36 ms at median and 1,075.81 → 1,103.45 ms at p95.
Against M0, core growth is 47,530 bytes (+13.77%). Fresh self-build
median on CPU 7 was 145.00 → 158.19 ms (+9.09%). Tailwind and tiny
medians increased 3.31% and 2.70% respectively from M0.

### Effect declaration cache

[Call measurements](schwa-review/call-cost.mjs) compare the same
library compiler with and without the cache, 392,661 → 392,710 bytes.
The checker, handler decision and inspection backend share one
validated list per revision. Inference still runs after edits.
The probe alternates warm modules with fresh instances for 121 pairs
after five warmups. It uses eight declared effects on a scalar function,
checks each output byte and runs the result. Here are the medians.

| Calls | CPU 11, ms before → after | CPU 5, ms before → after |
|---|---:|---:|
| Local 1 | 0.292 → 0.282 | 0.261 → 0.263 |
| Imported 1 | 0.230 → 0.232 | 0.218 → 0.220 |
| Local 500 | 0.448 → 0.443 | 0.428 → 0.414 |
| Imported 500 | 0.664 → 0.439 | 0.632 → 0.426 |

The last case improved by 32–34%, with p95 0.771 → 0.677 and
0.732 → 0.520 ms. This measures repeated checks of a wide contract.
The [next experiments](schwa-review/ROADMAP.md#scheduled-compiler-cost-work)
cover the cost of the slot on ordinary functions and repeated checks
during inline expansion.

## M6E3B. Bounded cleanup

Both compilers implement [structural destruction](schwa-review/M6E.md)
for finite ownership layouts. The baseline is E3A at `874beef`.
The [roadmap](schwa-review/ROADMAP.md) defers recursive ownership
types and finalizers until after checked libraries.

### What changed

- Count owned edges once per layout revision in reverse declaration
  order. Add a child's cached weight plus one for each field, capping
  each sum at four. Expand at most three edges inline. Larger layouts
  get one private checked function. The linker retains only reachable
  code. Planning uses the work budget and actual child expansions use
  the inline budget. Keep the 128-edge depth limit and cancellation.
- Use the ordinary call graph and instruction audit for helpers.
  Replacing, shrinking or repeating a layout also updates its helper
  in a session. A failed change rolls both back.
- Omit the exception handler around a protected body with no possible
  throw. A call qualifies with a verified explicit bound excluding
  `throw` and `host`. Each argument, later initializer and exit operand
  is checked independently. Changing the declaration invalidates
  existing callers. Calls relying on inference retain their guard.
- On the one private heap, omit `allocation-source` unless requested.
  A declared source still reads 1. Keep `allocation-size` for the
  original concrete extent. The [stream](examples/streams.schwa)
  prefix shrank from 16 to 12 bytes. Counter and stepper allocations
  after rounding fell from 24 and 32 to 16 and 24 bytes. With the
  new layout and declared dispatcher bounds, the stream module went
  from 930 to 864 bytes and the predicate from 601 to 568.

### Checks against WAT and runtime behavior

The [release comparisons](tests/release-parity.mjs) assemble the
[private heap](tests/reference-release-heap.wat) with each caller.
These are complete modules including construction, actual allocation,
release, caller, memory and names. The caller targets were written
before the lowering change. The allocator fragment was aligned with
the existing E3A ABI. Both compilers match every byte.

| Checked spelling | E3A bytes | E3B bytes | WAT bytes |
|---|---:|---:|---:|
| Direct `with-owned`, bounded callee | 549 | 517 | 517 |
| Named `with-cleanup`, two exits | 579 | 579 | 579 |

The second case requests sharing explicitly. Automatic helper
selection on larger graphs has a separate growth test. Each WAT case
runs 12,000 normal calls. The shared case also runs 12,000 exceptions.
Each call must leave one full free interval. A separate
[instrumented build](tests/destruction.mjs) records addresses and
unrounded sizes. It checks one release per owner in reverse field
order across six paths, including branch, failed acquisition and a
throw while evaluating a return operand.

[Session edits](tests/composite-session.mjs) cross the sharing
threshold both ways under a parent which stays shared. The
[guard tests](tests/cleanup-bounds.mjs) include late throws, direct
and indirect bounds, hooks, existential slots, rejection of an
invalid target and repeated full-frame allocations. An understated
release bound fails even when only a generated function reads memory.

The [segment](examples/composite.schwa) now declares both dispatch
bounds. Its scoped caller fell from 101 to 53 bytes and the whole
module from 751 to 703. Manual binding followed by `free!` needs
57 and 707 bytes. Without the bounds it still takes 101 and 751.
The original 43-byte disposal comparison and 420-byte stream probe
continue to pass.

### Cleanup scaling

The [mission probe](schwa-review/check-mission.mjs) allocates one
root with two empty optional children. Each level refers twice to
the preceding layout. Counts include all helpers and names. E3B
retains a 42-byte direct body at depth one. At depth two the first
shared body costs 106 bytes. Subsequent bodies in this series cost
38 each. The explicit `dispose` wrapper costs six bytes.

| Levels | E3A module bytes | E3B module bytes |
|---:|---:|---:|
| 1 | 517 | 517 |
| 4 | 966 | 705 |
| 6 | 2,502 | 809 |
| 8 | 9,793 | 915 |
| 10 | 38,977 | 1,020 |
| 12 | 155,709 | 1,126 |
| 16 | inline limit | 1,338 |
| 32 | over budget | 2,186 |

The [expansion tests](tests/expansion.mjs) cover successful depth
128, rejected 129 and a genuine 32,768-expansion overflow. A cancelled
helper expansion publishes no file. The depth-16 test uses shorter
function names and produces 1,336 bytes.

Run `node schwa-review/cleanup-cost.mjs PATH-TO-E3A 61` from the new
tree with both compilers built. On CPU 11, alternate the order after
five warmups. Use a fresh instance of each cached Wasm module and
time its main function, including file I/O. These are compilation
times in milliseconds. The wide case has two levels of 64 fields.
The repeated case has 32 release sites at depth six. The unused
case keeps a dead disposal definition at depth twelve.

| Input | Output bytes, old → new | Median ms | p95 ms |
|---|---:|---:|---:|
| Small | 517 → 517 | 0.361 → 0.355 | 0.438 → 0.407 |
| Deep | 155,709 → 1,126 | 238.585 → 0.544 | 249.285 → 0.630 |
| Wide | 81,696 → 2,985 | 51.452 → 0.624 | 52.261 → 1.779 |
| Repeated | 77,628 → 1,475 | 55.388 → 0.478 | 55.869 → 0.866 |
| Unused | 62 → 62 | 236.544 → 0.393 | 245.916 → 0.490 |

A second 61-pair run added the same twelve levels with no release
in the source. Both emitted 62 bytes. The median grew from 0.256 to
0.300 ms (+44 microseconds, about 17%), with p95 0.297 → 0.366 ms.
This is a real cost to investigate. The compilers check generated
bodies even if no user function needs one. In that run the deep case
took 236.706 → 0.523 ms, and the small case 0.357 → 0.358 ms.

### Compiler measurements

| Metric | E3A | E3B | Change |
|---|---:|---:|---:|
| Core bytes | 390,848 | 391,404 | +556 |
| REPL bytes | 340,709 | 341,370 | +661 |
| Tool backend bytes | 402,463 | 403,015 | +552 |
| Self-build arena requests | 1,314,856 | 1,316,544 | +1,688 |
| Requested bytes | 40,990,883 | 41,079,268 | +88,385 |
| Peak arena bytes | 42,406,144 | 42,571,496 | +165,352 |

The 556 bytes comprise 484 code, 48 names, 20 data and four function
entries. Static memory rose 32 bytes to 143,520. Net growth in
`schwa/` and `meta/` was 93 lines. The [arena probe](tools/compiler-arena.mjs)
on fixed E3A input saw unchanged request count, 1,476 more bytes
requested and 32,768 more bytes of peak capacity. The three extra
words per layout account for those requests growing in size.

[Fresh Node processes](tools/compiler-growth.mjs) on a Threadripper
PRO 9965WX, Node 26.14.0, warm files, three warmups and 61 alternating
pairs per run. Each compiler rebuilt its own tree byte for byte.
Some runs overlapped other tests. Read the small changes as a range.

| Input | CPU | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 3 | 156.78 → 156.90 | +0.08% | 164.79 → 165.84 |
| Self | 9 | 148.19 → 149.32 | +0.76% | 149.86 → 151.58 |
| Tailwind | 3 | 56.78 → 56.75 | −0.05% | 58.02 → 57.98 |
| Tailwind | 9 | 58.00 → 58.03 | +0.05% | 59.02 → 59.69 |
| Tiny | 3 | 19.65 → 19.79 | +0.72% | 21.49 → 21.08 |
| Tiny | 9 | 19.72 → 19.83 | +0.57% | 21.21 → 21.77 |

On fixed E3A compiler source the warm median was 59.240 → 59.193 ms
and p95 64.903 → 65.235 ms with equal bytes. Fresh Chez bootstraps
on CPU 5 over 31 alternating pairs took 797.94 → 801.23 ms at the
median (+0.41%) and 805.99 → 808.01 ms at p95.

**Cumulative review.** Since E2 the core grew 2,560 bytes (+0.66%).
One 61-pair run on CPU 7 gave +0.15% median self-build, +0.23%
Tailwind and +0.17% tiny, inside the E3 review targets. Since M0
the core grew from 345,180 bytes by 46,224 (+13.39%), above the 5%
review threshold. Median self-build rose 9.09% and 8.52% against
M0 on CPUs 3 and 9 respectively. The p95 increases were 11.59% and
8.74%. The
[scheduled work](schwa-review/ROADMAP.md#scheduled-compiler-cost-work)
targets repeated effect decoding, unused helper expansion and the
representation of release plans. Keep the checks and WAT controls.

## M6E3A. Owned fields and child loans

Commit `584e3ae` implements
[E3A](schwa-review/M6E.md#m6e3a-owned-fields-and-child-loans)
in Schwa and Chez. The baseline is E2 at `33e07a8`. The
[segment example](examples/composite.schwa) and
[language guide](schwa-manual/language.md#owned-fields) show both
required and optional owned fields.

### Decisions

- Generalize composition to ordinary layouts and common existential
  prefixes. An owned field consumes one available named owner at
  construction. An optional field also accepts `none`. Each link
  occupies a single word and can only be initialized once. Every
  child is older than its parent. No runtime cycle check is needed.
- Project a child by borrowing. Track the named ancestor of a path
  through nested reads, writes and arguments. Match an optional
  field with `if-some`. A named exclusive child freezes competing
  paths through its parent. Disjoint siblings remain conservative.
  `describe` distinguishes the stored owner from the projected loan.
- Implement finite release now so accepting composite values cannot
  leak their children. The checker emits one sequence for `free!`
  and uses the existing scope exit machinery for `with-owned`.
  Visit present children in reverse declaration order, then release
  the parent. Preserve the original size for packed children. Charge
  the generated tree to the inline budget, including unused code.
- Allow only complete, earlier child types. Reject recursive edits,
  hidden owners in concrete tails and raw storage of composites.
  E3B later shared destruction code and made allocation-source
  metadata optional. [LF4](#consuming-existential-opening) allows
  hidden obligations and retires the proposed `on-destroy` hook.
  Recursive layouts remain separate.

### Generated code and verification

- Both compilers built the same 751-byte module. The
  [composite suite](tests/composite.mjs) matches three access and
  update bodies (15, 29 and 28 bytes) and a separate 43-byte
  release body against [independent WAT](tests/reference-composite.wat).
  The last case evaluates a computed owner once, conditionally frees
  the end, then frees the start and the segment with sizes 4, 4 and
  8 respectively. Stubs fix the allocator ABI. The checked tests
  exercise the real heap with present and absent children over
  12,000 iterations each. This covers these bodies only. Complete
  recursive destruction and finalizer parity remain future work.
- Both compilers and the instrumented build rejected 80 invalid
  programs. Tested nested paths, aliases, packed parents and
  children, initializer order, early returns, thrown exceptions
  and failure of later acquisitions. The
  [session tests](tests/composite-session.mjs)
  cover field order, type changes, cycle edits, effects and rollback.
  Both REPLs passed, including Schwa with a sweep after each answer.
  The [expansion tests](tests/expansion.mjs) cover depth 128 and
  rejection beyond it or after 32,768 expanded edges.
- Ran `tests/compile.sh` in sections. All 15 groups passed. Chez,
  two self-builds and the high-memory build agreed byte for byte.
  Both compilers agreed on 37 fixtures and 50 common programs.
  All 400 meta checks and 154 units passed, the latter with and
  without instrumentation. Diagnostics matched on 645 programs
  and 70 headers. The instrumented build matched 98 programs and
  715 answers. All 240 malformed inputs completed, 222 refused.
  Rechecked the added 43-byte comparison with both the normal and
  instrumented compiler. The guide snippet also ran and returned 42.
- All 121 fixed E2 CPU builds and 54 builds with shaders retained
  identical bytes. With updated sources, console grew 2,221 bytes
  and desktop core 2,038. Tailwind replay covered 11 games and
  6,178 shots. All 75 SPIR-V shaders passed `spirv-val`. The full
  `./build test`, Tint, Metal compiler and held-out agent trials
  were not run.

### Compiler cost

| Measure | M6E2 | M6E3A | Change |
|---|---:|---:|---:|
| Compiler bytes | 388,844 | 390,848 | +0.52% |
| REPL bytes | 338,685 | 340,709 | +0.60% |
| Tool backend bytes | 400,285 | 402,463 | +0.54% |
| Self-build requests | 1,308,895 | 1,314,856 | +0.46% |
| Requested bytes | 40,821,165 | 40,990,883 | +0.42% |
| Peak arena bytes | 42,299,848 | 42,406,144 | +0.25% |

Growth in `meta/` and `schwa/` was 311 net lines (+458, −147).
Static memory rose from 143,456 to 143,488 bytes. With fixed E2
source the [arena probe](tools/compiler-arena.mjs) counted one
extra request, 496 additional requested bytes and unchanged peak
capacity.

[Fresh processes](tools/compiler-growth.mjs) ran with warm files
on a Threadripper PRO 9965WX and Node 26.14.0. Each compiler built
its own tree over 61 alternating pairs after three warmups. Runs
1 and 2 overlapped the regression suite (−1.83% and −0.50% median
self-build). Run 3 gave −0.27%. The last two runs on CPUs 3 and 9
are close to flat. Percentages use unrounded values.

| Input | Run | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 4 | 151.45 → 151.64 | +0.12% | 156.48 → 155.43 |
| Self | 5 | 148.95 → 148.90 | −0.03% | 151.70 → 152.47 |
| Tailwind | 4 | 59.20 → 59.33 | +0.23% | 61.69 → 61.14 |
| Tailwind | 5 | 57.86 → 58.24 | +0.67% | 59.67 → 60.10 |
| Tiny | 4 | 22.29 → 22.15 | −0.64% | 23.57 → 23.32 |
| Tiny | 5 | 20.60 → 20.80 | +0.98% | 22.28 → 22.50 |

Nested and wide inline probes kept their bytes, changing +0.64%
and −0.17% at the median over 31 pairs. Chez bootstrap medians on
CPU 5 rose 1.50% and 1.20% over two 31-pair runs. The latter gave
838.19 → 848.21 ms. Warm REPL edits on CPU 4 took 7.69 → 7.48
microseconds for an ordinary edit and 7.26 → 7.24 for a checked
frame edit in the last run of 1,001 paired batches of 50 edits
after 100 warmups.

The in-process phase probe used Node `--no-liftoff` on CPU 1,
61 alternating pairs after five warmups. The output had to match
ordinary bytes. The last run measured the following medians in
milliseconds including file I/O. Individual medians need not sum.
Self-build deltas were +1.92% under load, then +1.19% and +1.13%.
Fixed E2 input changed +0.66%, +0.36% and −0.17%.

| Phase | Own sources, old → new | Fixed M6E2, old → new |
|---|---:|---:|
| Setup, files, definitions | 6.61 → 6.64 | 6.60 → 6.61 |
| Read forms | 8.66 → 8.79 | 8.65 → 8.69 |
| Link and trim | 10.90 → 10.99 | 10.85 → 10.74 |
| Expand and type | 29.86 → 30.29 | 29.63 → 29.64 |
| Encode | 6.85 → 7.06 | 6.81 → 6.72 |
| Remaining checks | 2.65 → 2.70 | 2.62 → 2.63 |
| Total | 65.75 → 66.49 | 65.26 → 65.15 |

Checked example medians in microseconds from the last 101-pair
probe follow. The last four rows use E3A alone. Each loan in the
stress case binds `(segment.start s)` in a new `let` and adds
`(point.x q)` to a running total. The segment is acquired once.

| Input | Checked body | Total |
|---|---:|---:|
| Prefix | 5.2 → 5.1 | 143.6 → 142.9 |
| Slices | 7.7 → 7.6 | 158.4 → 158.0 |
| Tone | 6.3 → 6.3 | 147.5 → 147.9 |
| Linear | 9.3 → 9.5 | 260.1 → 259.8 |
| Streams | 18.9 → 19.4 | 309.7 → 312.0 |
| Predicate | 11.3 → 11.6 | 262.6 → 264.7 |
| Segment | 14.0 | 255.6 |
| 1 child loan | 7.1 | 221.3 |
| 128 child loans | 56.7 | 445.7 |
| 512 child loans | 206.7 | 1,638.2 |

**Size review.** Of 2,004 new bytes, 1,818 are code, 134 names,
42 data and 10 function entries. `heap-field!` replaces
`package-field!` (+166 net). `release-tree` and `release` together
grew 267 bytes. Session cycle checking added 147 bytes. Since M0
the compiler has grown from 345,180 to 390,848 bytes (+45,668 or
13.23%). Of this, 36,880 bytes are code, 5,261 data and 3,139
names. The last two 61-pair self-build runs against M0 rose 8.11%
and 8.39% at the median and 9.54% and 8.81% at p95.

**Decision.** Keep the checks. The cumulative size increase remains
above the 5% review threshold. Median self-build growth is below
10%. The E3A measurements leave roughly 3 KB of the proposed 5 KB
E3 target. Prioritize sharing the destruction plan in E3B. The
current finite expansion can duplicate common subtrees and cleanups
at multiple exits, even though it has a hard work limit.

## M6E2. Existential records

Commit `ae35bd7` implements
[gate 2](schwa-review/M6E.md#m6e2-existential-surface)
in Schwa and Chez. The baseline is M6E1 at `93a89e9`. Try the
[mutable streams](examples/streams.schwa) and
[read-only predicate](examples/predicate.schwa). The
[guide](schwa-manual/language.md#checked-existential-records) covers
construction, access and borrowing.

### Decisions

- Give each prefix one hidden type. Each callback gets its own
  nominal signature. Substitute the complete concrete layout at
  construction and check parameter order, receiver permissions,
  result and effects. A slot can have repeated shared receivers.
  Its effect bound counts even when a call is indirect.
- Use a fresh loan as the identity of each opening. A saved callback
  still requires that opening's receiver after shadowing. `pack`
  consumes a complete owner. `unpack` borrows a named package. Bind
  computed owners first to keep the cleanup decision explicit.
  No tag, second pointer, per-implementation wrapper or allocation
  accompanies either operation.
- Move size and source into this gate. Releasing an erased allocation
  already requires its true extent. Fill the two named fields once
  at their declared offsets. The sole private heap has source 1.
  Freeing a packed owner adds `read` to `release write` and loads
  its size. All prefix fields stay sealed even through concrete
  aliases. Owned children and finalization remain M6E3 work.
- Use the existing effect graph and table entries. Always recheck
  prefix edits, including changes with no ABI difference. `S6006`
  covers package errors and mixed openings. The inspection tool
  reports the prefix, qualified slot and effect bound.
- Retire the experimental lowering patch. Both compilers can now
  schedule an index load from a local after plain local reads.
  Other arguments keep their snapshot. The permanent
  [ordinary probe](schwa-review/check-m6e.mjs) requires the entire
  420-byte module and checks a call that replaces its own callback.

### Generated code and verification

- Both compilers agree on all 930 stream bytes and 601 predicate
  bytes. The [tests](tests/existential.mjs) compare five concrete
  callbacks and all three dispatchers to independent WAT, including
  local declarations, type indices and `end`. Turn and rewind each
  use 12 bytes. The predicate uses 14. Both stream implementations
  share one pair of dispatchers. Each body has one index load and
  one indirect call. Whole-caller comparisons with allocation,
  nested destruction and inlining remain in M6E4.
- Exercised both concrete sizes, the predicate, direct free and
  cleanup after a throwing callback over 12,000 iterations. Checked shifted
  metadata, mixed numeric types, saved indices and 128 openings.
  Both compilers and the instrumented build rejected 100 invalid
  programs. [Both REPLs](tests/existential-session.mjs) rechecked
  changed targets, helper effects, receiver permissions, order and
  rollback. The Schwa session also passed with a sweep after every
  answer.
- Ran `tests/compile.sh` in sections. The compilers agreed on 37
  fixtures and 50 common programs, with 13 Schwa-only programs.
  Chez, two self-builds and the high-memory build agreed. All 400
  meta checks and all 154 units passed, the latter with and without
  instrumentation. Diagnostics matched on 642 programs and 70
  headers. The instrumented compiler matched 98 programs and 712
  answers. All 240 malformed inputs completed, 222 refused. The
  broader run used 99 package rejections. The final additions ran
  separately, including the instrumented compiler.
- With fixed M6E1 input, 109 of 119 CPU modules kept their bytes.
  Ten shrank by 4–36 bytes, 108 bytes in total. In 54 builds with
  shaders, 42 were identical and 12 had the same CPU reductions.
  All sections outside code matched in the changed modules. On
  updated inputs console grew 4,500 bytes and desktop core 4,192.
  Tailwind replay covered 11 games and 6,178 shots. All 75 SPIR-V
  shaders passed `spirv-val`. The full `./build test`, Tint, Metal
  compiler and held-out agent trials were not run.

### Compiler cost

| Measure | M6E1 | M6E2 | Change |
|---|---:|---:|---:|
| Compiler bytes | 384,685 | 388,844 | +1.08% |
| REPL bytes | 334,503 | 338,685 | +1.25% |
| Tool backend bytes | 395,948 | 400,285 | +1.10% |
| Self-build requests | 1,296,051 | 1,308,895 | +0.99% |
| Requested bytes | 40,425,327 | 40,821,165 | +0.98% |
| Peak arena bytes | 41,923,240 | 42,299,848 | +0.90% |

Net `meta/` and `schwa/` growth was 629 lines (+699, −70). Static
bytes rose from 143,184 to 143,456. On fixed M6E1 inputs the
[arena probe](tools/compiler-arena.mjs) counted five extra requests
and 552 extra requested bytes with unchanged peak capacity.

[Fresh Node processes](tools/compiler-growth.mjs) ran on a
Threadripper PRO 9965WX with Node 26.14.0, warm files, 61 alternating
pairs after three warmups, each compiler building its own tree.
The first two runs overlapped the regression suite (+1.54%, +1.49%
median self-build). Run 3 had a high p95 of 266 → 269 ms and a
median of 175.27 → 184.22 ms (+5.11%). Runs 4 and 5 below had
less contention, on CPUs 3 and 9 respectively.

| Input | Run | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 4 | 153.27 → 154.84 | +1.02% | 157.82 → 162.26 |
| Self | 5 | 148.17 → 149.76 | +1.08% | 151.72 → 153.77 |
| Tailwind | 4 | 59.69 → 59.73 | +0.08% | 61.16 → 61.95 |
| Tailwind | 5 | 58.79 → 58.86 | +0.12% | 60.37 → 61.06 |
| Tiny | 4 | 22.69 → 22.94 | +1.11% | 24.10 → 24.29 |
| Tiny | 5 | 20.46 → 20.17 | −1.45% | 21.69 → 21.42 |

Nested and wide inline probes kept their bytes and changed +0.82%
and +0.85% at the median over 31 pairs. Chez bootstrap medians
changed +0.30% and −0.10% over two runs of 31 pairs on CPU 5.
The second run had a wide tail (856 → 855 ms median, 1,828 → 1,766
ms p95). On CPU 4 over 1,001 paired batches of 50 edits after 100
warmups the last run gave 7.78 → 7.78 microseconds per ordinary
edit and 7.52 → 7.51 for a checked frame edit.

In-process phase probes on CPU 1 used Node `--no-liftoff` and
61 alternating pairs after five warmups. Instrumented builds had
to reproduce ordinary bytes. Median milliseconds include file I/O.
Phases need not add up. This is the last of three runs. Median
self-build deltas were +1.72%, +1.68% and +1.70%.

| Phase | Own sources, old → new | Fixed M6E1, old → new |
|---|---:|---:|
| Setup, files, definitions | 6.66 → 6.65 | 6.74 → 6.87 |
| Read forms | 8.58 → 8.83 | 8.66 → 8.69 |
| Link and trim | 10.79 → 11.02 | 10.86 → 10.93 |
| Expand and type | 29.81 → 30.36 | 29.85 → 30.27 |
| Encode | 6.80 → 7.00 | 6.78 → 7.08 |
| Remaining checks | 2.65 → 2.64 | 2.66 → 2.68 |
| Total | 65.39 → 66.50 | 65.31 → 66.70 |

The last 101-pair probe gave the following medians in microseconds.
The last five rows use M6E2 alone. For the opening probes, start
with one counter owner and repeat a straight-line addition of
`(unpack (p s) (call (stream.turn p) p))` to an accumulator.

| Checked input | Checked body | Total | Peak arena bytes |
|---|---:|---:|---:|
| Prefix | 5.1 → 5.3 | 148.5 → 150.4 | 98,304 |
| Slices | 7.8 → 7.9 | 163.0 → 164.2 | 131,072 |
| Tone | 6.3 → 6.3 | 152.1 → 154.3 | 98,304 |
| Linear | 7.3 → 9.2 | 259.9 → 261.4 | 163,840 |
| Streams | 15.5 | 284.6 | 196,608 |
| Predicate | 8.5 | 228.4 | 163,840 |
| 1 opening | 14.3 | 249.0 | 196,608 |
| 128 openings | 70.3 | 530.2 | 491,520 |
| 512 openings | 242.5 | 1,995.3 | 1,376,256 |

**Size review.** Of 4,159 new bytes, 3,716 are code, 240 data,
177 names and 26 type and function entries. The largest body changes
are `read-slot` (483), `package-field!` (348), `slot-value` (333),
`define-layout!` (+318) and `open-package` (302). The common
`operation` dispatcher grew 57 bytes. Since M0 the compiler grew
from 345,180 to 388,844 bytes (+43,664 or 12.65%). Of that growth,
35,062 bytes are code, 5,219 data and 3,005 names. The last two
61-pair runs against M0 rose 9.21% and 9.00% at the self-build
median and 9.16% and 8.51% at p95.

**Decision.** Keep the checks and shared lowering. The cumulative
size crosses the 5% review threshold. Self-build growth is close
to the 10% review threshold. Measure M6E3 against both baselines.
Look for shared validation in layout declarations and initializers.
In the 512-opening probe, body checking took 243 microseconds,
expansion and typing 1,188. Profile the latter before optimizing
the identity check.

## M6E1. Linear resources and explicit cleanup

Commit `4dbaace` implements the
[M6E1 rules](schwa-review/M6E.md#m6e1-linear-values-and-explicit-cleanup)
in both [Schwa](schwa/checked.schwa) and [Chez](meta/checked.ss).
The baseline is `2371d56`, with the M6D compiler. Existential
records, dynamic destruction and dispatch lowering remain open.

### Decisions

- Require exactly one transfer or consumption on each completing
  path. A plain binding cannot silently discard a linear value.
  See the [example](examples/linear.schwa) and
  [language guide](schwa-manual/language.md#linear-values-and-cleanup).
  A linear handle uses one integer, a heap owner one address.
  Track each obligation at compile time. The issuer is responsible
  for the meaning and uniqueness of the payload.
- Keep one compiler form, `with-cleanup`. A checked unary consumer
  receives the value on exit. Validate the procedure and its
  effects, even after edits. The [prelude](meta/prelude.schwa)
  implements `with-owned` by supplying `free!`. Cleanup proceeds
  in reverse acquisition order. Traps bypass cleanup.
- The [heap](meta/checked-runtime.schwa) has 64 KiB independent of
  frame storage. Free blocks store their links. Live records have
  no header. The compiler passes their original size on release.
  Blocks round up to eight bytes. A failed allocation traps.
  Neither first fit nor coalescing promises constant time.
- Require both continuing branches to agree. Keep manual owners
  stable across loops, blocks, matches and handlers. Reject a
  possibly throwing operation with a live manual obligation, a
  pending argument transfer or a partially initialized record.
  Scoped records support reborrowing. A registered linear handle
  stays opaque until its consumer runs. No host calls in cleanup.
  `S6005` covers invalid linear uses. Keep vector and slice loan
  diagnostics separate.

### Generated code and verification

- The entire [ticket module](tests/reference-linear.wat) matches
  hand-written WAT, 99 bytes. Removing `(linear)` on the M6D
  input produced those same bytes. The [heap caller](tests/reference-owned.wat)
  matches all 39 bytes with the same allocator ABI. The WAT stubs
  stand in for the allocator. Direct constructor bindings reuse the
  initializer's pointer local. Both cleanup spellings produce the
  same module, including jumps and exception paths.
- [Linear tests](tests/linear.mjs) reject 87 programs in both
  compilers, including discarded values, moves through aliases,
  competing arguments, wrong disposers and missed exits. Tests
  observe the order of user cleanup, failed later acquisitions
  and transfers of independent results. A deterministic placement
  model compared 100,000 heap operations, checking live payloads
  before release and full recovery on 100 cycles. The private
  helpers are exposed only by a [test fixture](tests/fixtures/owned-heap.schwa).
- Ran `tests/compile.sh` in sections. Both compilers agreed on 37
  fixtures and 50 common programs, with 13 Schwa-only programs.
  Chez, two self-builds and the high-memory build agreed byte for
  byte. All 154 units passed normally and with checks. All 400
  meta checks passed. Diagnostics matched for 639 programs and
  70 headers. The instrumented compiler matched 98 programs and
  709 answers. All 240 malformed inputs completed, 222 refused.
  [Five session scenarios](tests/linear-session.mjs) passed on both
  compilers, also with forced sweeping. The language card ran
  141 examples and 366 numeric instructions.
- Both compilers produced identical bytes for the new manual
  examples. All 118 fixed M6D CPU outputs and 54 shader builds
  retained their bytes. On updated inputs console grew 6,995 bytes,
  desktop core 6,540 and units 1,265. Tailwind replay covered
  11 games and 6,178 shots. All 75 SPIR-V shaders passed `spirv-val`.
  The [ordinary dispatch probe](schwa-review/check-m6e.mjs) still
  has two 18-byte bodies against the 12-byte targets for M6E4.
  The full `./build test`, Tint, Apple's Metal compiler and held-out
  agent repair trials were not run.

### Compiler cost

| Measure | M6D | M6E1 | Change |
|---|---:|---:|---:|
| Compiler bytes | 378,193 | 384,685 | +1.72% |
| REPL bytes | 327,943 | 334,503 | +2.00% |
| Tool backend bytes | 389,194 | 395,948 | +1.74% |
| Self-build requests | 1,275,477 | 1,296,051 | +1.61% |
| Requested bytes | 39,817,644 | 40,425,327 | +1.53% |
| Peak arena bytes | 41,246,608 | 41,923,240 | +1.64% |

Net `meta/` and `schwa/` growth was 981 lines (+1,119, −138).
Static bytes rose from 142,768 to 143,184. On the fixed M6D input,
the [arena probe](tools/compiler-arena.mjs) counted three additional
requests, 38 more requested bytes and one extra 32,768-byte chunk.

[Fresh processes](tools/compiler-growth.mjs) ran on CPU 3 of a
Threadripper PRO 9965WX with Node 26.14.0. Both compilers built
their own source trees and wrote output. Each run alternated
61 pairs after three warmups, with warm files. Percentages use
unrounded values. The first two runs overlapped heavy regression
testing and returned −4.79% and +0.85% for the self-build median.
The following two ran with less contention on separate cores.

| Input | Run | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 3 | 148.92 → 150.55 | +1.09% | 153.35 → 156.08 |
| Self | 4 | 148.31 → 150.22 | +1.29% | 150.84 → 152.83 |
| Tailwind | 3 | 59.23 → 59.07 | −0.27% | 60.81 → 60.95 |
| Tailwind | 4 | 59.46 → 59.72 | +0.44% | 61.50 → 61.44 |
| Tiny | 3 | 22.48 → 22.64 | +0.72% | 24.42 → 23.82 |
| Tiny | 4 | 22.11 → 22.39 | +1.27% | 23.55 → 24.52 |

Nested and wide inline probes kept their bytes and changed −0.08%
and +0.40% at the median over 31 pairs. The Chez bootstrap on CPU 5
was more sensitive. A first run under load rose 11.05%. Two further
31-pair runs gave 767.74 → 812.42 ms (+5.82%) and 737.14 → 784.79 ms
(+6.46%), with p95s of 785.74 → 860.07 and 805.23 → 875.52 ms.

On CPU 4, two runs each measured 1,001 paired batches of 50 edits
after 100 warmup batches. Ordinary edits took 8.10 → 8.15 and
7.93 → 7.98 microseconds per edit at the median. A checked frame
edit took 7.59 → 7.84 and 7.53 → 7.69 microseconds.

The in-process phase probe on CPU 1 used Node `--no-liftoff` and
61 alternating pairs after five warmups. The instrumented builds
had to reproduce the ordinary bytes. Median times in milliseconds
include compiler work and file I/O. Phase medians need not add up.

| Phase | Own sources, old → new | Fixed M6D source, old → new |
|---|---:|---:|
| Setup, files, definitions | 6.40 → 6.57 | 6.40 → 6.45 |
| Read forms | 8.46 → 8.51 | 8.41 → 8.32 |
| Link and trim | 9.63 → 9.84 | 9.30 → 9.27 |
| Expand and type | 28.27 → 29.84 | 28.06 → 28.13 |
| Encode | 5.57 → 5.47 | 5.04 → 4.74 |
| Remaining checks | 2.52 → 2.60 | 2.47 → 2.45 |
| Total | 60.90 → 62.82 | 60.23 → 59.48 |

The compiler itself uses ordinary Schwa. On checked inputs the
same probe measured these medians in microseconds over 101 pairs.
The ticket uses a plain handle in M6D and a linear handle in M6E1.

| Input | Checked body, old → new | Total, old → new |
|---|---:|---:|
| Prefix | 5.3 → 5.1 | 143.5 → 143.2 |
| Slices | 6.8 → 7.7 | 158.4 → 158.9 |
| Tone | 5.7 → 6.3 | 148.1 → 149.0 |
| Ticket | 1.5 → 2.4 | 114.5 → 116.5 |

**Size review.** Of 6,492 new bytes, 5,693 are code, 431 data,
332 names, 26 function entries and 10 globals. The largest changes
are `operation` (+812), `resource-type` (366), `choose` (346),
`new-heap` (303) and `cleanup-scope` (303). Since M0 the compiler
has grown from 345,180 to 384,685 bytes (+39,505 or 11.44%).
This includes 31,346 code bytes, 4,979 data and 2,828 names.
Two 61-pair self-builds against M0 rose 7.68% and 6.36% at the
median, 6.74% and 6.59% at p95.

**Decision.** Keep the new checks. The cumulative size increase
crosses the 5% review threshold. Median self-build growth stays
under 10% in both cumulative runs. The fixed-source results suggest
that the larger compiler source accounts for much of the extra
work. Both obligations share the checker, effect graph and exit
lowering. No ownership metadata is emitted. Before adding
more resource forms, profile the growing operation dispatcher and
the cost of loading the Chez checker.

## M6D. Effects that follow calls

Commit `fe89ec9` implements
[checked effects](schwa-manual/language.md#checked-effects-and-audio-profiles)
in both [Schwa](schwa/effects.schwa) and [Chez](meta/effects.ss).
The baseline is M6R (`aafa35a`).

### Decisions and migration

- Put `(effects ...)` after the result type or, for a procedure,
  after its parameters. Ordinary checked functions infer their
  effects and can assert an upper bound. Checked signatures, hooks
  and host declarations **require** one. Migrate existing callbacks
  by reviewing every target before choosing the bound. `(effects)`
  allows no modeled effect. It still allows traps and divergence.
  Reserve the name `effects` in checked declarations so a first
  call cannot turn into an empty contract.
- Direct calls use inferred effects. Hooks, indirect calls and host
  calls use the entire bound. Check every table assignment including
  constants, static rows and unused code. Check hook defaults even
  if an `impl` immediately replaces them. Reject missing or unknown
  effects. A checked host declaration must include `host`, use the
  numeric ABI and honor the host contract. The host implementation
  remains trusted. Checked modules still exclude library imports.
- Collect calls and operations from resolved checked source before
  inlining and constant selection. Start from direct effects and
  propagate each growing summary to callers until recursion reaches
  a fixed point. Keep one predecessor for each effect and owner.
  `S6003` follows it back to the responsible call or operation.
  Audit the lowered instruction trees for unexpected calls, memory
  operations and throws. The private frame and vector helpers have
  an explicit list of permitted operations at the call boundary.
- In sessions retain source evidence, rebuild the reverse edges and
  recheck contracts, profiles, table targets and loans before
  publishing each edit. A callee can gain an effect without changing
  its Wasm type. A failed edit keeps the last accepted program.
  A file reload replaces that file's profiles on success.
- Retire the blanket ban on scalar and callback calls during loans
  and the ban on module buffers in slice helpers. Check overlapping
  reads and writes by named buffer. Hold argument loans through
  later arguments. An indirect memory bound covers every buffer.
  Host calls require an empty loan and frame context. `no-checks`
  still excludes calls.
- A direct helper can borrow an owner as `(mut (vec i32))`. Pass
  one private header pointer. Substitute actual owners in resize,
  reset, release and escape effects through aliases and forwarding.
  The borrow is exclusive even if the helper never grows the
  vector. It cannot overlap another argument or a live view of the
  same owner. A view of `v` can stay live while a helper grows
  `other`. The growing owner must belong to the innermost region.
  Checked vectors remain frame-local. Global buffers have fixed
  extent and there is no checked release or escape primitive.
- `(profile render audio)` follows the
  [sound contract](ggg/sound.schwa#L32). Exclude host calls,
  waits, locks, allocation, frame use and throws, including
  locally caught throws. The [example](examples/tone.schwa) reads
  samples from fixed storage. It can still trap on a bad length.
  The profile gives no deadline guarantee. The ordinary sound
  library itself still uses the unchecked ABI.

### Generated code and verification

The [effect suite](tests/effects.mjs) compares a profiled slice
reader with the same source stripped of bounds and profile and with
[hand-written WAT](tests/reference-loans.wat). All 149 bytes match,
including the necessary guard. The example module also keeps all
143 bytes. On a cycle of 128 functions, only the last reads a
buffer. Both compilers produce the same 3,542 bytes with or without
the profile. M6R produces those bytes on the unannotated input.

An allocating frame now drops the exception handler when it has
no user calls or source throws. Normal and early exits still restore
the mark. Keep the handler across calls even for a currently quiet
callee. A later session edit can introduce a throw. The rule relies
on the private allocators trapping on failure or returning a status.

| Caller body, including locals and end | M6R | M6D |
|---|---:|---:|
| Length of a zeroed frame slice | 38 | 19 |
| [Vector read and append](tests/reference-vectors.wat) | 189 | 170 |
| [Frame around a throwing call](tests/reference-regions.wat) | 39 | 39 |

Both reference callers match WAT. The allocators differ.

- Ran `tests/compile.sh` in sections. The compilers agreed on 37
  fixtures and 50 common programs. Another 13 require Schwa. Chez,
  two self-builds and the high-memory build agreed byte for byte.
  All 150 units passed normally and with checks. All 400 meta
  checks passed. Diagnostics matched for 635 programs and 70
  headers. The instrumented compiler matched 98 programs and 705
  answers. All 240 malformed cases completed, with 222 refused.
- Both compilers and the instrumented build refused 47 effect,
  85 loan, 45 frame and 41 vector cases.
  [Session tests](tests/effects-session.mjs) cover same-type edits through
  calls, hooks and callback values, failed loads, profile removal
  and rollback. Both REPLs passed with normal and forced sweeping.
  The language card checked 137 examples and 366 numeric operations.
- On fixed M6R input, all 117 CPU outputs and 54 shader builds kept
  their bytes. On updated sources, console grew 7,914 bytes and
  desktop core 6,655. Both include compiler code. Units grew 479
  bytes. Tailwind kept all 63,462 bytes. Replay covered 11 games
  and 6,178 shots. All 75 SPIR-V shaders passed `spirv-val`.
  Tint and Apple's Metal compiler were unavailable. The full
  `./build test` and held-out agent repair trials were not run.

### Compiler cost

| Measure | M6R | M6D | Change |
|---|---:|---:|---:|
| Compiler bytes | 371,745 | 378,193 | +1.73% |
| REPL bytes | 321,320 | 327,943 | +2.06% |
| Tool backend bytes | 382,447 | 389,194 | +1.76% |
| Self-build requests | 1,254,387 | 1,275,477 | +1.68% |
| Requested bytes | 39,103,780 | 39,817,644 | +1.83% |
| Peak arena bytes | 40,584,768 | 41,246,608 | +1.63% |

Net `meta/` and `schwa/` growth was 1,023 lines (+1,138, −115).
Static bytes rose from 142,144 to 142,768. On fixed M6R compiler
input the [arena probe](tools/compiler-arena.mjs) counted three
more requests and 30,355 more requested bytes. Peak use was unchanged.

[Fresh Node processes](tools/compiler-growth.mjs) ran on CPU 3 of
a Threadripper PRO 9965WX with Node 26.14.0, warm files and three
warmups. Each row covers 61 alternating pairs. Each compiler built
its own tree and wrote output. The primary runs were separate from
the compiler suite. Changes use unrounded measurements.

| Input | Run | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 1 | 210.65 → 212.08 | +0.68% | 239.39 → 235.67 |
| Self | 2 | 211.08 → 212.66 | +0.75% | 244.00 → 248.58 |
| Tailwind | 1 | 89.46 → 90.45 | +1.11% | 98.40 → 96.76 |
| Tailwind | 2 | 70.94 → 69.50 | −2.04% | 86.80 → 88.02 |
| Tiny | 1 | 31.68 → 31.67 | −0.05% | 35.57 → 35.04 |
| Tiny | 2 | 24.57 → 24.33 | −0.97% | 31.34 → 31.05 |

Over 31 pairs nested and wide inline cases kept their bytes and
moved −2.06% and +0.33% at the median. Chez Scheme 10.0.0 on CPU 5
after three warmups took 1,365.60 → 1,372.75 ms (+0.52%) median
and 1,478.09 → 1,695.71 ms at p95 over 31 pairs. These additional
measurements shared the machine with tests on separate cores.

Warm sessions ran 1,001 paired batches of 50 edits after 100 warmup
batches on CPU 4. Times are microseconds per edit. The checked
function returns the length of a fresh zeroed frame slice.

| Edit | Run | Median, old → new | p95, old → new |
|---|---:|---:|---:|
| Ordinary | 1 | 10.51 → 9.74 | 28.11 → 26.70 |
| Ordinary | 2 | 12.69 → 12.83 | 32.86 → 32.97 |
| Checked | 1 | 12.36 → 11.60 | 25.11 → 23.96 |
| Checked | 2 | 12.16 → 11.25 | 24.50 → 24.37 |

Temporary phase probes used CPU 1, `--no-liftoff` and fresh instances
over 61 pairs after five warmups. Each output matched its ordinary
build. Phase medians need not sum to the whole interval.

| Self-build phase | Median ms, own trees | Median ms, fixed M6R |
|---|---:|---:|
| Setup, files and definitions | 10.68 → 10.92 | 10.58 → 10.82 |
| Reading forms | 13.13 → 13.16 | 13.21 → 13.14 |
| Expansion and typing | 47.18 → 48.41 | 47.32 → 47.31 |
| Link and trim outside expansion | 17.49 → 17.80 | 17.78 → 17.55 |
| Encoding | 10.92 → 11.31 | 10.96 → 11.02 |
| Checking remaining definitions | 4.44 → 4.40 | 4.39 → 4.33 |
| Whole interval | 103.74 → 106.38 | 104.31 → 104.71 |

The compiler has no checked bodies. These separate probes use 101
pairs on identical, unannotated checked input. Times are median
microseconds. The final check includes the effect fixed point.

| Input | Checked bodies | Final check | Whole interval |
|---|---:|---:|---:|
| Prefix sum | 7.0 → 7.2 | 0.6 → 1.4 | 223.5 → 222.7 |
| Slices | 10.8 → 10.9 | 0.9 → 2.0 | 271.6 → 276.4 |
| Tone | 7.9 → 7.3 | 0.7 → 2.0 | 232.8 → 236.8 |
| 128-function cycle | 63.3 → 72.6 | 2.9 → 16.4 | 732.2 → 764.3 |

**Size review.** Of 6,448 added bytes, 5,466 are code, 597 data,
356 names and 29 function declarations. Largest new bodies were
`verify-effects!` (522), `claims` (417), `solve!` (370), `audit!`
(369) and `exceeds` (291). Since M0 the core grew from 345,180 to
378,193 bytes (+33,013 or 9.56%), including 25,653 code, 4,548
data and 2,496 names. Against M0 two 61-pair self-build medians
rose 6.87% and 6.41%. The p95s rose 4.92% and 5.99%.

**Decision.** Keep the checks despite crossing the cumulative 5%
size review threshold. The time increases stayed under the 10%
median threshold. The new code enforces callback and audio contracts
across edits, allows provably disjoint calls and removes 19 bytes
from each of two measured frame callers. For further size work,
measure shared storage for claims and diagnostic paths first.

## M6R. Review of loans, frames and vectors

Commit `bd55ac4` updates the [Schwa](schwa/checked.schwa) and
[Chez](meta/checked.ss) compilers. Comparisons below use M6C
(`36c23cd`) as the baseline.

### Decisions and migration

- Checked operations have one meaning at a call, a tail call and
  a tool query. A conflicting top-level declaration now gives
  `S4000` on its name, including an unused function or a macro.
  Previously, a user `vec-count` could run only via `return_call`
  and a macro named `vec-clear!` could describe a different action
  from the one compiled. Rename those declarations. Local variable
  names and ordinary module declarations are unaffected.
- Checked `each` uses its prelude expansion identity for `break`
  and `continue`. Both end the current element loan and restore
  only crossed frames. Continue advances exactly once. The expander
  drops unused targets. [Tests](tests/loans.mjs) cover nonzero
  offsets, nested walks, shadowing, two crossed frames and reuse
  of the entire arena.
- A [temporary store](schwa-manual/language.md#borrowing-slices)
  checks the destination before computing the value and keeps the
  original address. An exclusive slice keeps the storage stable.
  A helper can write through that slice while computing the value.
  A named element instead holds its own loan and suspends the parent.
  Tests pin this existing distinction, including a bad index,
  reassignment of the index and a throwing value. No runtime loan
  machinery was added.
- Use `with-frame` in place of a handwritten `frame-scope`.
  A throwing restore used to run twice on an early exit. Both
  expanders require a generated reference to the restore defined
  by the private runtime or `(ggg base)`. The trusted restore must
  remain nonthrowing. A same-named user function or macro fails
  (`S6002` in ordinary code). [Cleanup tests](tests/regions.mjs)
  record the order using an instrumented copy of the base library.
- Only `new`, `frame-zeroed` and `vec-of` can first allocate in
  a checked region. Calls cannot name that region. After checking
  the entire body, omit the mark, handler and restores if no such
  allocation uses it. An inner frame still has its own lifetime.
  A frame needs at least one body expression.
- [Vector views](schwa-manual/language.md#checked-vectors) share
  demand for base and count across aliases. Load each needed field
  once at entry. Keep the loan even when both loads disappear.
  A shared whole view may use a comparison with `vec-count` through
  any owner alias. `explain` reports the original comparison.
  A subview, another owner or a newly acquired loan cannot inherit
  this proof. Access through the owner stays forbidden during an
  exclusive loan, even under a shared reborrow.

### Generated code

The probes below compare Wasm body bytes including locals and end.
The guarded read uses the same explicit comparison in both builds.

| Probe | M6C | M6R | Reference |
|---|---:|---:|---|
| `(with-frame (r) n)` | 33 | 4 | Direct `n` |
| `with-view!` returning only `slice-len` | 44 | 36 | `vec-count` |
| Read guarded by `vec-count` | 129 | 117 | Guard by `slice-len` |

The first two now match the entire direct modules, 66 and 213 bytes.
The last matches the 497-byte slice version and now passes `no-checks`.
The [slice module](tests/reference-loans.wat) still matches all 149
bytes. The [throwing frame caller](tests/reference-regions.wat) and
[vector caller](tests/reference-vectors.wat) still match all 39 and
189 body bytes respectively. The frame and vector comparisons cover
the callers only. Their allocators differ.

**Remaining cost.** A frame returning the length of a `frame-zeroed`
slice still takes 38 body bytes, including an exception handler.
Removing handlers from allocating bodies needs a proof that no Wasm
exception can escape the body. Leave this to M6D. The current rule
for calls under loans also stays in force. Trap recovery remains a
host responsibility.

### Verification

- Ran `tests/compile.sh` in sections. Both compilers agreed on 37
  fixtures and 50 common programs. Another 13 require Schwa.
  Chez, two self-builds and the high-memory build agreed byte for
  byte. All 149 units passed normally and with checks. All 400
  meta tests passed. Diagnostics matched for 631 cases and 70
  headers. The instrumented compiler matched 98 programs and 701
  answers. All 240 malformed cases completed without an internal
  trap, with 222 refused.
- Both compilers and the instrumented build rejected 84 invalid
  loan and operation cases, 45 frame cases and 41 vector cases.
  [Vector tests](tests/vectors.mjs) include stale and mismatched
  proofs, calls, optional matches and effects on unused views.
  The index suite passed 27 paths and 33 `no-checks` refusals.
  Both REPLs passed rejected edits and trap recovery with normal
  and forced sweeping. The language card ran 137 examples and
  checked 366 numeric instructions. No held-out agent repair rates
  were measured.
- On fixed M6C input, all 117 CPU outputs and 54 shader builds kept
  their bytes. With updated sources, console grew 833 bytes and
  desktop core 816. Both contain compiler code. The unit suite grew
  390 bytes. Tailwind stayed at 63,462 bytes and replay matched
  across 11 games and 6,178 shots. All 75 SPIR-V shaders passed
  `spirv-val`. Tint and Apple's Metal compiler were unavailable.

### Compiler cost

| Measure | M6C | M6R | Change |
|---|---:|---:|---:|
| Compiler bytes | 370,895 | 371,745 | +0.23% |
| REPL bytes | 320,491 | 321,320 | +0.26% |
| Tool backend bytes | 381,564 | 382,447 | +0.23% |
| Self-build requests | 1,252,148 | 1,254,387 | +0.18% |
| Requested bytes | 39,039,508 | 39,103,780 | +0.16% |
| Peak arena bytes | 40,515,864 | 40,584,768 | +0.17% |

Net `meta/` and `schwa/` growth was 127 lines (+208, −81).
Static bytes rose from 142,080 to 142,144. On fixed M6C compiler
input the [arena probe](tools/compiler-arena.mjs) reported identical
request counts, requested bytes and peak use.

[Fresh Node processes](tools/compiler-growth.mjs) ran on CPU 3
of a Threadripper PRO 9965WX with Node 26.14.0, warm files, three
warmups and 61 alternating pairs. Each compiler built its own
tree and wrote output. Other suites used separate cores. Changes
use unrounded measurements.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 141.17 → 141.17 | −0.01% | +0.11% | 197.64 → 198.66 |
| Tailwind | 57.94 → 57.58 | −0.62% | −0.52% | 60.66 → 59.48 |
| Tiny | 22.49 → 22.38 | −0.48% | −0.65% | 24.11 → 23.48 |

Repeat self-build median was 152.16 → 152.33 ms and p95 was
157.80 → 158.16 ms. Over 31 pairs the nested and wide inline
cases kept their bytes and moved +0.17% and +1.97% at the median.
Chez Scheme 10.0.0 on CPU 4 took 780.68 → 789.44 ms (+1.12%)
at the median and 890.05 → 883.69 ms at p95 over 31 pairs after
three warmups.

Warm REPL measurements used 1,001 paired batches of 50 edits after
100 warmups on CPU 4. Times are microseconds per edit. The checked
function allocates a zeroed frame slice and returns its length.

| Edit | Run | Median, old → new | p95, old → new |
|---|---:|---:|---:|
| Ordinary | 1 | 7.68 → 7.60 | 20.84 → 21.53 |
| Ordinary | 2 | 7.57 → 7.61 | 22.89 → 20.39 |
| Checked | 1 | 7.62 → 7.59 | 16.06 → 16.87 |
| Checked | 2 | 7.49 → 7.57 | 15.99 → 16.19 |

Temporary phase probes used 61 alternating pairs after five warmups
on CPU 1 with `--no-liftoff` and fresh instances. Outputs matched
ordinary builds. Phase medians need not sum to the whole interval.

| Self-build phase | Median ms, own trees | Median ms, fixed M6C |
|---|---:|---:|
| Setup, files and definitions | 6.35 → 6.34 | 6.43 → 6.43 |
| Reading forms | 8.59 → 8.59 | 8.55 → 8.55 |
| Expansion and typing | 29.66 → 29.79 | 30.14 → 30.15 |
| Link and trim outside expansion | 10.72 → 10.71 | 11.11 → 11.08 |
| Encoding | 7.26 → 7.43 | 7.96 → 8.27 |
| Checking remaining definitions | 2.77 → 2.75 | 2.89 → 2.92 |
| Whole interval | 65.33 → 66.00 | 67.51 → 67.62 |

The compiler has no checked bodies. Over 101 pairs the checked
pass took 5.4 → 5.5 microseconds on `prefix-sum` and 6.4 → 6.7
on `slices`. Total medians were 159.3 → 157.0 and 165.9 → 169.7
microseconds. On two 201-pair runs scratch took 227.6 → 230.5
and 228.1 → 227.9 microseconds. The vector caller took 236.3 →
237.9 and 238.4 → 241.3 microseconds.

**Size review.** The 850 added bytes include 695 code, 81 names,
70 data and four in the function section. The largest body increases
were `checked-definition!` (+158), `frame-restore?` (+152),
`comparison` (+93) and `whole-view` (+64). Since M0 the core grew
from 345,180 to 371,745 bytes (+26,565 or 7.70%), including 20,187
code, 3,951 data and 2,140 names. Against M0 the two 61-pair
self-build medians rose 4.65% and 5.12%. The p95s moved +8.24%
and +5.24%.

**Decision.** Keep the 850 bytes despite the cumulative 5% size
review threshold. They pay for consistent declaration resolution,
restricted cleanup and smaller generated code on three measured
paths. The paired self-builds show no material time change from M6C.

## M6C. Checked vectors

Commit `942820a` adds
[checked vectors](schwa-manual/language.md#checked-vectors) to both
CPU compilers. Measurements compare M6B (`505fb2d`, subsequent
documentation at `58b78ae`) with M6C.

### Design decisions

- `(vec-of r i32)` creates a local owner in the innermost frame.
  Its stable header holds a base, a count and a capacity. The
  [Schwa](schwa/checked.schwa) and [Chez](meta/checked.ss) checkers
  keep two separate identities. All aliases share one owner for
  checking loans. Each view gets a fresh identity for bounds proofs.
  A later view of the same owner can have a shorter length or a new
  base. Neither identity has a Wasm representation of its own.
- `with-view` and `with-view!` snapshot base and count into the existing
  slice representation. The first shares the vector and the second
  allows element stores. Neither permits structural changes until
  the loan ends, including changes through aliases or expanded macros
  (`S6001`). Other vectors remain usable. The M6A restrictions on
  calls under loans stay in force pending M6D.
- An owner cannot escape. Growth needs the declaring frame on top
  (`S6002`). Otherwise a reserve could leave a live older header
  pointing into a released younger frame. Pop and clear can still
  shorten an unborrowed outer vector. Raw slot publication, access
  to header fields and manual free are outside checked code (`S4000`).
  Ordinary [vectors](ggg/vec.schwa) keep their current API.
- The [runtime](meta/checked-runtime.schwa) evaluates the append value
  once before reading the count. This includes any nested appends.
  Only after a successful reserve does it load the current base,
  fill the slot and increase the count. A throwing initializer cannot
  publish a slot. The checked API takes a scalar. Bulk self-append
  with a saved source index remains future work.
- Reserve takes an additional count. An unsigned comparison against
  `8192 - count` bounds the addition, power-of-two rounding and byte
  scaling before they happen. A nonempty header rules out a capacity
  of 16,384 words in the 64 KiB arena. Growth starts at eight words,
  copies only the initialized prefix and leaves earlier allocations
  charged to the frame. `vec-try-reserve!` returns 0 before changing
  the mark or header on failure. The trapping variant uses the same
  path. Creation, reserves, append and pop fail `no-checks` (`S4002`).
- The prelude no longer contains private storage helpers. Batch builds
  load the runtime at the first checked form mentioning `with-frame`
  or `macro`, since a macro can synthesize a keyword. A checked session
  keeps one runtime piece across edits. The host resets its mark on
  trap recovery. Both allocators share the same checked bump operation.
  This removed the initial prototype's roughly 13% in-process slowdown
  on two checked examples without frames.

### Evidence

- The [vector gate](tests/vectors.mjs) matches all 189 bytes of the
  [hand-written caller](tests/reference-vectors.wat), including the
  loop, one checked read, two append sites and exceptional cleanup.
  The reference allocator poisons old storage. The comparison covers
  the caller. The two modules use different allocators. The 39-byte
  [frame caller](tests/reference-regions.wat) also matches after
  moving the visitor before the lazily loaded helpers in the WAT.
- Tests cover empty access, growth through 8,192 words, a failed
  initializer in a full frame, impossible sizes, aliasing, mutation
  of a different vector, hidden calls and stale bounds. Both compilers
  and the instrumented build rejected 37 invalid vector cases.
  A unit test looks behind the header to check relocation and the
  unchanged mark, capacity, base, count and data after a failed reserve.
  A separate temporary probe compared 10,000 seeds of 128 mixed
  operations on two vectors with JavaScript arrays. All agreed.
- A rejected [session edit](tests/regions-session.mjs) preserves the
  old definition. Both REPLs reacquired the full arena after a trap,
  also with forced sweeping. The manual example produced identical
  579-byte modules and returned the incremented input on five probes.
- Ran `tests/compile.sh` in sections. Both compilers matched on 37
  fixtures and 50 common programs. Another 13 require Schwa. Chez,
  two self-builds and the high-memory build agreed. Both modes passed
  all 148 units. All 400 meta tests passed. Diagnostics matched for
  627 cases and 70 headers. The instrumented compiler matched 98
  programs and 697 answers. All 240 malformed inputs completed
  without internal traps. The language card ran 137 examples and
  checked 366 numeric instructions.
- On fixed M6B source all 117 CPU outputs and 54 shader builds stayed
  byte-identical. With the updated sources, console grew 1,601 bytes
  and desktop core 1,479. Both include compiler code. The unit suite
  grew 1,246 bytes. Tailwind stayed at 63,462 bytes and matched the
  M6B replay of 11 games and 6,178 shots. All 75 SPIR-V shaders passed
  `spirv-val`. Tint and Apple's Metal compiler were unavailable.

### Compiler cost

| Measure | M6B | M6C | Change |
|---|---:|---:|---:|
| Compiler bytes | 369,403 | 370,895 | +0.40% |
| REPL bytes | 319,007 | 320,491 | +0.47% |
| Tool backend bytes | 380,073 | 381,564 | +0.39% |
| Self-build requests | 1,248,464 | 1,252,148 | +0.30% |
| Requested bytes | 38,927,524 | 39,039,508 | +0.29% |
| Peak arena bytes | 40,446,552 | 40,515,864 | +0.17% |

Net `meta/` and `schwa/` growth was 213 lines (+301, −88). On fixed
M6B compiler input the [arena probe](tools/compiler-arena.mjs)
counted 147 extra requests for 5,081 bytes. Tailwind saved 151
requests and 5,132 bytes. Both checked examples without frames
saved 161 requests and 5,210 bytes each. The M6B scratch example
added 546 requests and 13,181 bytes. All four application peaks
and the fixed compiler peak stayed unchanged.

[Fresh processes](tools/compiler-growth.mjs) used Node 26.14.0 on a
Threadripper PRO 9965WX. Each run used three warmups and 61 alternating
pairs with warm files, writing output on each compiler's own tree.
The first three inputs ran on CPU 3 and scratch on CPU 1. Other
suites used separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 214.93 → 215.09 | +0.07% | −0.10% | 281.97 → 235.15 |
| Tailwind | 89.04 → 89.54 | +0.56% | +0.11% | 125.30 → 108.99 |
| Tiny | 33.75 → 33.79 | +0.13% | −0.33% | 37.18 → 36.34 |
| Scratch | 32.29 → 32.44 | +0.48% | +0.66% | 35.94 → 36.64 |

The repeat self-build median was 217.07 → 216.84 ms and p95 was
304.35 → 299.81 ms. The 31-pair nested and wide inline tests kept
their bytes and moved +1.55% and −0.49% at the median. Chez Scheme
10.0.0 on CPU 4 took 1,244.30 → 1,248.81 ms (+0.36%) at the median
and 1,416.92 → 1,412.23 ms at p95 over 31 pairs after three warmups.

On CPU 4 a warm REPL ran 1,001 paired batches of 50 redefinitions
after 100 warmups. Times below are microseconds per edit. The checked
function allocates a zeroed frame slice and uses its length.

| Edit | Run | Median, old → new | p95, old → new |
|---|---:|---:|---:|
| Ordinary | 1 | 12.80 → 12.79 | 29.71 → 30.26 |
| Ordinary | 2 | 13.05 → 13.29 | 31.76 → 29.04 |
| Checked | 1 | 13.06 → 12.99 | 27.39 → 25.04 |
| Checked | 2 | 12.64 → 12.88 | 27.83 → 27.55 |

Temporary phase probes used 61 alternating pairs after five warmups
on CPU 1 with `--no-liftoff` and fresh instances. Outputs matched
ordinary builds. Phase medians need not sum to the total.

| Self-build phase | Median ms, own trees | Median ms, fixed M6B |
|---|---:|---:|
| Setup, files and definitions | 8.84 → 8.86 | 9.86 → 9.64 |
| Reading forms | 12.97 → 12.92 | 13.42 → 13.30 |
| Expansion and typing | 43.26 → 43.34 | 52.80 → 45.28 |
| Link and trim outside expansion | 15.87 → 16.03 | 17.23 → 17.50 |
| Encoding | 9.30 → 9.15 | 10.25 → 9.89 |
| Checking remaining definitions | 4.04 → 3.99 | 4.19 → 4.19 |
| Whole interval | 94.37 → 94.53 | 118.03 → 110.02 |

The compiler has no checked bodies. On 101 pairs the checked pass
took 6.4 → 7.3 microseconds on `prefix-sum` and 10.7 → 9.7 on
`slices`. Total medians fell from 246.4 to 236.6 and 274.7 to 269.7
microseconds respectively. The new vector caller alone took about
353 microseconds to compile, including eight in the checked pass.

**Time review.** On two 201-pair in-process runs the frame-only
scratch example crossed the 10% threshold. Medians were 308.1 → 358.7
and 303.0 → 356.3 microseconds (+16.4% and +17.6%). The second
profile shows 24.0 extra microseconds for setup and definitions
and 23.6 for reading. Checking the two bodies stayed at 15.0.
Both output modules are 340 bytes. The runtime is parsed once per
checked session. Neither fresh-process builds nor warm edits showed
a comparable rise.

**Size review.** Of 1,492 added bytes, 997 are code, 382 data,
100 names, eight in the function section and five in globals.
The largest new bodies build a view (245 bytes), dispatch operations
(212) and create an owner (156). Since M0 the compiler added 25,715
bytes (+7.45%), including 19,492 code, 3,881 data and 2,059 names.
The two 61-pair self-build medians rose 4.61% and 4.69% from M0.
Their p95s moved +5.42% and −3.32%.

**Decision.** Keep one lazy checked runtime despite the cumulative
5% size threshold and the extra 51–53 microseconds on scratch.
The design shares allocation, recovery and the existing slice ABI.
Splitting it again would add a second dependency decision and session
piece for a small saving confined to builds that load the runtime
without using vectors. Revisit the split if repeated cold in-process
builds of such modules become a common workload.

## M6B. Frame regions and cleanup

[The scratch example](schwa-manual/language.md#frame-regions) uses
both an exclusive slice and a fixed record. Commit `505fb2d` implements
regions in the closed checked CPU subset and shares the exit mechanism
with ordinary code. Measurements compare with M6A at `5e49658`.

### Design decisions

- The [checked pass](schwa/checked.schwa) gives each `with-frame` a
  lexical binding. The innermost region alone accepts allocations.
  A record under construction can only see completed objects here or
  in an enclosing frame. Its fields become immutable. This establishes
  the lifetime rule even through nested rows and required references,
  without a runtime region identifier or a general lifetime solver.
  A nested region cannot append to an older one, even for scalar fields.
- `frame-zeroed` captures the count once and gives a fresh owner to
  the [loan checker](meta/checked.ss). Its count is stable for bounds
  proofs. The [private helpers](meta/prelude.schwa) check the count
  before scaling and available bytes before eight-byte rounding.
  The shared 64 KiB budget matches the default ordinary frame. The
  buffer is placed only when reached. Checking unused prelude helpers
  used to consume address space after linking. The remaining-function
  pass now skips the prelude. The ordinary 4 GiB boundary test caught
  this regression and passes with the fix.
- `new` uses the [row planner](schwa/build.schwa) with a destination
  and an initializer callback. It checks the same field identities,
  duplicates and completeness as static rows. Dynamic initializers
  execute once in source order. This cut supports fixed unsealed
  records, including handles, closed function values and embedded
  records. It excludes narrow, repeated, nullable and SIMD fields.
  No new interface for raw places, captures or scheduled work is
  exposed. `S6002` reports invalid regions and scoped value uses.
- The [Schwa](schwa/expand.schwa) and [Chez](meta/schwa.ss) expanders
  put a marker on the existing label stack. Transfers restore the frames
  between the source and the target. The outgoing values stay on the Wasm
  stack. A synthetic `catch_all_ref` restores the mark and rethrows.
  The exception also stays on the stack. Explicit jumps
  unsupported across a frame fail at compile time. Direct tail calls
  require surviving arguments and no live loan. An exception handler
  starts with no proof about an index that may have been assigned.
- [`number-at`](ggg/decimal.schwa) now uses [`with-frame`](ggg/base.schwa)
  in place of its hand-written save, temporary result and restore.
  Ordinary code gains cleanup but retains responsibility for raw
  addresses. Transform stacks and other resources are unchanged.
- Both session compilers give the private helpers a shared piece.
  After a trap the [JS session host](host/js/ggg-session.js) resets
  the mark at the outer call boundary. Checked code cannot reenter,
  retain a frame address or observe a field before initialization.
  This recovers scratch storage, without undoing writes to user
  buffers. A standalone host should retire the instance after a trap
  unless it provides equivalent reviewed recovery.

### Evidence

- The [frame caller](tests/regions.mjs) matches all 39 body bytes of
  the [WAT caller](tests/reference-regions.wat), including an allocation,
  a base/count call, a result and exceptional cleanup. The reference
  allocator rounds the word count independently. The comparison is
  scoped to the caller. It does not claim optimal allocator code.
  Inlining the two mark operations reduced a separate dynamic-length
  probe from 275 to 222 module bytes. Keeping the exception on the
  stack reduced it again to 216.
- A trace on two nested frames records evaluation, each restore, the
  destination and the handler. It covers fallthrough, return, outward
  branch, partial unwinding, break, continue, direct tail call, throw,
  rethrow and an exception during return evaluation. Checked runs
  reuse a full arena after each transfer and check zeroing, overflow,
  ordered initialization and lifetime restrictions. Both compilers
  and the instrumented build reject 43 invalid cases. The manual
  example builds to 340 identical bytes and returns 2, 1, 16,382 and
  2 for inputs 0, 1, 16,382 and 0.
- The [session regression](tests/regions-session.mjs) dirties the
  arena, traps in an inner allocation and immediately acquires all
  16,384 words with zero in the first slot. Both REPLs also preserve
  the old function after an escaping edit. The tests passed under
  forced sweeping. Load, repair, thread and long-session tests passed.
- Ran `tests/compile.sh` in sections. Both compilers matched on 37
  fixtures and 50 common programs. Another 13 require Schwa. Chez,
  two self-builds and the high-memory build agreed. Both modes passed
  147 units and all 400 meta checks passed. Both compilers agreed on
  623 diagnostic cases and 70 header cases. The instrumented compiler
  matched 98 programs and all 693 answers. All 240 malformed inputs
  completed without an internal trap. The language card ran 128
  examples and 366 numeric instructions.
- Holding M6A source fixed gave identical output for 117 CPU inputs
  and 54 shader builds. With updated source, the decimal pilot added
  15 bytes each to monitor, widgets, Tailwind, numbers and UI.
  Console (+4,063) and desktop core (+3,558) include the compiler.
  Units grew 411 bytes. Tailwind reached 63,462 bytes with identical
  results for 11 games and 6,178 shots. The decimal oracle checked
  63,066 rounded writes, 61,270 shortest writes and 30,020 reads.
  All 75 SPIR-V shaders passed `spirv-val`. Tint and Apple's Metal
  compiler were unavailable.

### Compiler cost

| Measure | M6A | M6B | Change |
|---|---:|---:|---:|
| Compiler bytes | 365,862 | 369,403 | +0.97% |
| REPL bytes | 315,467 | 319,007 | +1.12% |
| Tool backend bytes | 376,396 | 380,073 | +0.98% |
| Self-build requests | 1,236,981 | 1,248,464 | +0.93% |
| Requested bytes | 38,590,394 | 38,927,524 | +0.87% |
| Peak arena bytes | 40,106,744 | 40,446,552 | +0.85% |

Net `meta/` and `schwa/` source growth was 495 lines (+576, −81).
On fixed M6A compiler input the [arena probe](tools/compiler-arena.mjs)
counted three extra requests for 45 bytes. The peak stayed unchanged,
as it did on Tailwind and both checked examples. Parsing the larger
prelude on the two examples cost 174 extra requests each, for 5,429
and 5,469 additional bytes.

[Fresh processes](tools/compiler-growth.mjs) used Node 26.14.0 on CPU
3 of a Threadripper PRO 9965WX. Each run used three warmups and 61
alternating pairs with file output, each compiler on its own tree.
Other suites ran on separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 143.11 → 144.50 | +0.97% | +0.23% | 149.64 → 150.68 |
| Tailwind | 60.90 → 61.14 | +0.40% | −0.68% | 84.97 → 82.89 |
| Tiny | 30.27 → 30.08 | −0.63% | +0.89% | 32.97 → 32.35 |

The repeat self-build median was 152.45 → 152.80 ms with a p95
of 197.16 → 186.62 ms. The 31-pair nested and wide inline cases
retained their bytes, moving +1.01% and +0.62% at the median.

A 15-pair Chez bootstrap sample rose 11.76%. Two repeats of 31 pairs
after three warmups on CPU 4 gave 746.13 → 748.55 ms (+0.32%) and
696.19 → 702.84 ms (+0.96%). Their p95s were 778.71 → 763.42 and
704.65 → 733.87 ms. The initial increase did not reproduce.

Two warm REPL comparisons used 1,001 paired batches of 50 edits
after 100 warmups on CPU 4. Per-edit medians were 7.47 → 7.49 and
7.49 → 7.49 microseconds. Batch p95s per edit were 20.05 → 20.10
and 20.57 → 19.19 microseconds.

Temporary phase probes used 61 alternating pairs after five warmups
on CPU 1 with `--no-liftoff` and fresh instances. Outputs matched
ordinary builds. Phase medians need not sum to the total.

| Self-build phase | Median ms, own trees | Median ms, fixed M6A |
|---|---:|---:|
| Setup, files and definitions | 6.27 → 6.25 | 6.32 → 6.38 |
| Reading forms | 8.24 → 8.40 | 8.36 → 8.35 |
| Expansion and typing | 28.56 → 28.88 | 29.29 → 29.36 |
| Link and trim outside expansion | 10.23 → 10.36 | 10.67 → 10.68 |
| Encoding | 6.69 → 7.07 | 7.49 → 7.67 |
| Checking remaining definitions | 2.71 → 2.70 | 2.84 → 2.81 |
| Whole interval | 63.02 → 63.84 | 65.02 → 65.37 |

The compiler has no checked bodies of its own. On 101 pairs the
checked pass took 5.2 → 4.7 microseconds on `prefix-sum` and 7.1 → 7.7
on `slices`. Total medians rose 156.1 → 163.0 and 167.8 → 176.1
microseconds respectively.

**Size review.** The compiler grew by 3,541 bytes including 3,061
code, 324 data, 144 names and 12 function declarations. The largest
new bodies are field access (462 bytes, replacing an inline case),
construction (295), zeroed allocation (284) and cleanup (284).
Since M0 the core grew by 24,223 bytes (+7.02%), including 18,495
code, 3,499 data and 1,959 names. The two 61-pair self-build medians
rose 3.83% and 4.51% from M0. Their p95s rose 4.65% and 5.15%.

**Decision.** Keep M6B despite the cumulative 5% size threshold.
It closes the lifetime and cleanup gaps, shares the existing row and
control machinery, and keeps unchanged programs byte-identical.
No build-time increase above 10% repeated. Before extending the
prelude again, profile its fixed cost on small checked modules.

## M6A. Scoped access and the slice ABI

The [borrowing example](schwa-manual/language.md#borrowing-slices)
uses a public scalar wrapper to sum and clear a dynamic subview.
Commit `18acdc7` adds slice borrowing to the closed checked CPU
subset. The comparison below uses `9f71589` as the M5C baseline.

- `(slice i32)` shares, `(mut (slice i32))` lends exclusively. The
  same annotations work in `let`. Ordinary buffer bindings still
  share by default. A reborrow can preserve or weaken permissions.
  A call holds each argument loan while evaluating later arguments.
  All arguments, including subview bounds, execute once in source
  order. The compiler rejects results, fields, raw exports, callback
  signatures and forged integer pairs that would bypass this rule.
- The [checker](schwa/checked.schwa) tracks the owner separately
  from the view used for bounds and the identity of each lexical
  loan. Two plain aliases can share a bound while the younger one
  suspends its exclusive parent. Walking the lexical chain checks the
  same owner even behind a shadowing name. The unit of exclusion is
  the whole buffer, including disjoint windows. A branch or iteration
  can only add local loans and releases them on exit. There is no
  operation that consumes, resizes or frees an owner in M6A.
- A checked slice function must receive its i32 buffers explicitly.
  Under a loan, only such direct calls are allowed. This closes the
  path through a global buffer, including through a macro or another
  function. Scalar-only functions and callbacks lack verified effects
  until M6D. The [sealed decoder](tests/sealed.mjs) now borrows the
  input for validation and releases it before calling the reader.
- One element operation replaces the read-only lowering. Both loads
  and stores require a proven element. `set!` requires exclusive
  access and resolves the destination before evaluating the value.
  `S6001` diagnoses conflicts and missing loan permissions. Existing
  proof reuse, invalidation, `S4001` and `no-checks` apply to stores.
- The [head parser](schwa/build.schwa) keeps permissions in the
  internal base type and gives base and count private identifiers.
  Checked declaration validation rejects constructed results before
  multi-result parsing. The [Chez compiler](meta/checked.ss) keeps
  the source signature separately. Both lower one operand to a pair
  of Wasm `i32` arguments, base then count. No runtime loan data,
  descriptor or allocator is needed. Static calls use the same ABI.
  A permission edit changes the source contract even when the Wasm
  signature stays identical. Debug names distinguish count slots
  from user parameters. `describe` shows source arity and permissions.
  `explain` reports the actual store offset and dynamic length.
- Corrected the Chez treatment of unused functions. Isolating
  their layout changes used to suppress `no-checks` errors as a
  side effect. Both compilers now reject an unproved store in an
  unused definition. A statically erased arm still incurs no cost.
  Callback errors use the source signature in both compilers.

### Evidence

- [The dynamic gate](tests/loans.mjs) matches all 149 bytes of
  [independent WAT](tests/reference-loans.wat). The loop body is
  42 bytes and the wrapper 35. Both compilers and the instrumented
  build agree on the call, exclusive writes, optional hits and
  misses, nested reborrowing, traps, evaluation order and debug
  names. They reject 73 invalid uses. The manual's `take(2, 3)`
  returned 12, cleared exactly three words and returned 0 on repeat.
  A separate generated check used two roots and up to five nested
  bindings. Both sessions matched a model of allowed names and
  permissions on 680 expressions, accepting 222 and refusing 458.
- Ran `tests/compile.sh` in sections, comparing 37 fixtures and
  50 common programs. Another 13 require the self-hosted compiler.
  Chez, two generations of self-build and the high-memory build
  agreed. Both modes passed 146 units including the independent
  scalar ABI check. All 400 meta checks passed. Both compilers
  agreed on 619 diagnostic cases and 70 header cases.
  The instrumented compiler matched 98 programs and all 689 answers.
  All 240 malformed inputs completed without an internal trap.
- The language card ran 125 examples and 366 numeric instructions.
  Both [session engines](tests/loans-session.mjs) rejected a change
  from shared to exclusive and kept the caller and its data usable.
  Ordinary edits, file loads, long runs, forced sweeps and thread
  tests passed. No held-out agent repair measurements are available.
- All 117 fixed-source modules and 54 shader builds retained their
  M5C bytes. On updated sources 60 of 63 programs were unchanged.
  Console (+2,775) and desktop core (+2,499) embed compiler code.
  The added unit cost 366 bytes. Tailwind stayed at 63,447 bytes
  with the same 11 games and 6,178 shots. All 75 SPIR-V shaders
  passed `spirv-val`. Tint and Apple's Metal compiler were unavailable.

### Compiler cost

| Measure | M5C | M6A | Change |
|---|---:|---:|---:|
| Compiler bytes | 363,495 | 365,862 | +0.65% |
| REPL bytes | 312,981 | 315,467 | +0.79% |
| Tool backend bytes | 373,870 | 376,396 | +0.68% |
| Self-build requests | 1,230,434 | 1,236,981 | +0.53% |
| Requested bytes | 38,403,910 | 38,590,394 | +0.49% |
| Peak arena bytes | 39,904,352 | 40,106,744 | +0.51% |

The net source change in `meta/` and `schwa/` was +328 lines
(+441, −113). On fixed M5C input [arena use](tools/compiler-arena.mjs)
grew by one request and nine bytes. Peak storage stayed unchanged on
that input, Tailwind and the two checked examples.

[Fresh builds](tools/compiler-growth.mjs) used Node 26.14.0 on CPU 3
of a Threadripper PRO 9965WX. Both runs used three warmups and 61
alternating pairs with process startup and file output. Each compiler
built its own tree. Other suites ran on separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 218.19 → 216.56 | −0.75% | −0.17% | 233.19 → 244.61 |
| Tailwind | 90.56 → 90.37 | −0.21% | −0.37% | 96.68 → 94.58 |
| Tiny | 33.74 → 33.66 | −0.26% | −0.16% | 36.20 → 36.24 |

The repeat self-build median was 219.73 → 219.36 ms with a p95 of
257.82 → 244.14 ms. Two longer runs of 101 pairs gave medians of
211.10 → 212.81 ms (+0.81%) and 139.13 → 140.48 ms (+0.97%).
Their p95s were 219.04 → 220.11 ms and 218.41 → 216.72 ms.
Absolute times varied considerably. Across all four comparisons the
median change stayed within 1% in either direction.

The 31-pair nested and wide inline cases kept their bytes and moved
+0.14% and −0.16% at the median. Chez took 1,296.23 → 1,299.86 ms
in 15 paired bootstraps.

Two warm session runs used 1,001 paired batches of 50 edits after
100 warmups on CPU 4. Medians were 13.33 → 13.08 and 13.22 → 13.26
microseconds per edit. Batch p95s per edit were 35.40 → 33.50 and
30.77 → 30.10 microseconds.

Temporary phase probes used 61 alternating pairs after five warmups,
fresh instances and `--no-liftoff` on CPU 1. Every output matched the
ordinary build. Phase medians need not sum to the total.

| Self-build phase | Median ms, own trees | Median ms, fixed M5C |
|---|---:|---:|
| Setup, files and definitions | 9.43 → 9.46 | 9.34 → 9.31 |
| Reading forms | 13.19 → 13.49 | 13.16 → 13.32 |
| Expansion and typing | 44.19 → 44.78 | 44.15 → 44.18 |
| Link and trim outside expansion | 16.39 → 16.31 | 15.98 → 16.13 |
| Encoding | 9.70 → 9.69 | 9.64 → 9.55 |
| Checking remaining definitions | 4.13 → 4.18 | 4.15 → 4.11 |
| Whole interval | 98.01 → 98.27 | 96.68 → 97.16 |

The compiler has no checked bodies of its own. On 101 paired builds
the checked pass took 6.3 → 6.6 microseconds for `prefix-sum` and
9.1 → 9.3 for `slices` at the median. Each added two requests, for
101 and 161 additional bytes respectively.

**Size review.** The core grew by 2,367 bytes from M5C, including
1,856 code, 378 data, 122 names and 11 function declarations. The
largest new bodies lower arguments (320) and parameters (314). The
261-byte element operation replaces the 178-byte read. Since M0 the
core has grown 20,682 bytes (+5.99%), including 15,434 code, 3,175
data and 1,815 names. The two 61-pair self-build medians rose 3.65%
and 4.38% from M0. The p95 rose 10.23% and 2.95%.

**Decision.** Keep M6A despite crossing the cumulative 5% size
threshold. The added checks prevent competing access and preserve
permissions across calls and edits. The dynamic gate matches WAT,
fixed program bytes are unchanged and no timing run reached the
10% median threshold. Reuse the same loan stack for M6B and profile
it again before adding more owner states.

## M5C. Handles and checked callbacks

[Nominal types](schwa-manual/language.md#handles-and-checked-callbacks)
ship in `0038c2c`. Measurements compare with M5B at `8e06cba`.

### Design decisions

- [Type identity](schwa/defs.schwa) comes from the original declaration.
  A handle uses the existing type-name machinery and points to itself.
  An alias copies its target's identity. A checked signature names
  itself too. A spare tag on the compiler's definition pointer keeps
  these types disjoint from places, GC references and tuples. The
  [Chez implementation](meta/schwa.ss) uses the declaration object.
  Both erase to `i32` when emitting the machine types.
- [The expander](schwa/expand.schwa) checks `wrap` and `unwrap` against
  the library implementing the code. A captured name in an exported
  macro grants no privilege. Literals, omitted initializers, casts,
  truth tests and arithmetic cannot create or expose a handle. Both
  operands of an equality must have the same type. A handle describes
  the kind of resource. It carries no proof of lifetime or ownership.
- [The checked pass](schwa/checked.schwa) admits signatures, constants
  and initialized fields. A callback keeps its signature through
  local mutation, argument evaluation, returns and branch joins.
  The function and signature must agree on all types. Both must
  belong to the same closed checked module. All targets share its
  CPU effect restrictions. There are no unreviewed imports or table
  writes. `no-checks` still refuses opaque calls. More precise
  per-function effects belong to M6D.
- The standalone table is private. The host must preserve static
  records, including their callback slots. A session also trusts its
  host to maintain the table. [Session edits](tests/nominal-session.mjs)
  compare types even if the old and new constants have identical bits.
  Incompatible changes invalidate their users and roll back. A body
  edit that keeps the signature updates the existing callback.
- Ordinary libraries can share handles through typed calls. Ordinary
  signatures keep raw indices for existing low-level protocols such
  as shader dispatch and thread entry. Functions with nominal inputs
  or results cannot cross a raw interface, including `ref.func` and
  element segments. A stored checked handle or callback requires an
  explicit row initializer. There is no public writable slot.

### Verification

- [The gate](tests/nominal.mjs) compares both compilers with
  [hand-written WAT](tests/reference-nominal.wat). The entire 143-byte
  module matches, including the nine-byte indirect call body, table
  contents and four-byte field. No runtime tag, conversion or extra
  load is needed. The gate runs a visitor over a sealed record and
  checks evaluation order. Both compilers and the instrumented build
  reject 79 invalid uses, including a writable covariant slot.
- Ran all sections of `tests/compile.sh`, split after an interrupted
  run. Chez, two self-builds and the high-memory build agreed. All
  37 fixtures and 50 shared programs matched. Another 13 programs
  require the self-hosted compiler. Both modes passed 145 units.
  There were 400 meta checks, 615 diagnostic cases and 70 headers.
  An instrumented run caught a read past a short alias declaration.
  After checking arity first, the instrumented compiler matched 98
  programs and 685 diagnostic and header results. All 240 malformed
  inputs completed without an internal trap.
- The language card ran 124 examples and 366 numeric instructions.
  The manual's texture example returned 42 with both compilers.
  Tool tests distinguish handles from aliases and locate an invalid
  callback index. Both session engines passed incompatible edits and
  rollback. The ordinary session suite, long runs, forced sweeps and
  thread tests passed. There is no held-out agent repair rate for M5C.
- All 117 fixed-input modules and 54 shader builds matched M5B byte
  for byte. On updated sources, 60 of 63 programs retained their
  bytes. Console (+2,537) and desktop core (+2,438) embed compiler
  code. The new unit test added 264 bytes. Tailwind stayed at 63,447
  bytes. Its 11 games and 6,178 shots produced the same transcript.
  All 75 SPIR-V shaders passed `spirv-val`. Tint and Apple's Metal
  compiler were unavailable.

### Compiler cost

| Measure | M5B | M5C | Change |
|---|---:|---:|---:|
| Compiler bytes | 361,174 | 363,495 | +0.64% |
| REPL bytes | 310,585 | 312,981 | +0.77% |
| Tool backend bytes | 371,283 | 373,870 | +0.70% |
| Self-build requests | 1,224,801 | 1,230,434 | +0.46% |
| Requested bytes | 38,234,925 | 38,403,910 | +0.44% |
| Peak arena bytes | 39,702,280 | 39,904,352 | +0.51% |

The core added 2,321 bytes, including 1,727 code, 474 data, 112
names and eight function declarations. The net source change in
`meta/` and `schwa/` was +248 lines (+363, −115). On fixed compiler
input, [arena use](tools/compiler-arena.mjs) grew by two requests and
20 bytes. Peak storage stayed unchanged for that input and Tailwind.

[Fresh builds](tools/compiler-growth.mjs) used Node 26.14.0 on CPU 3
of a Threadripper PRO 9965WX. Each compiler built its own sources.
Each run used three warmups and 61 alternating pairs with startup
and file output. Other suites used separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 136.22 → 137.27 | +0.77% | +0.57% | 151.04 → 204.05 |
| Tailwind | 58.65 → 58.96 | +0.53% | +0.20% | 60.60 → 61.01 |
| Tiny | 21.96 → 22.21 | +1.15% | +0.17% | 29.81 → 30.24 |

The repeat self-build median was 142.70 → 143.51 ms. The p95 moved
in the opposite direction, 179.38 → 155.17 ms. With other suites
finished, 101 pairs gave 137.87 → 138.51 ms (+0.46%) and a p95
of 143.51 → 150.29 ms (+4.72%). Tailwind took 57.17 → 57.35 ms
and the tiny file took 19.86 → 19.67 ms in that run.

In 31 pairs nested calls took 55.52 → 56.49 ms and wide calls took
25.35 → 25.63 ms. Outputs stayed at 1,976 and 531 bytes. Chez took
758.47 → 761.69 ms over 15 pairs on CPU 4.

Warm edits took 15.38 → 15.71 and 12.98 → 14.32 microseconds in
101 paired batches of 50 after 20 warmups on CPU 4. The second
result rose 10.36%. In two longer runs of 1,001 batches after 100
warmups the medians were 7.90 → 7.82 and 7.91 → 7.85 microseconds.
The short-run increase did not persist.

Temporary phase probes used 61 alternating pairs after five warmups,
fresh instances and `--no-liftoff` on CPU 8. Every output matched the
ordinary build. Neither compiler uses checked bodies in its own code.
Phase medians need not sum to the total.

| Self-build phase | Median ms, own trees | Median ms, fixed M5B |
|---|---:|---:|
| Setup, files and definitions | 6.39 → 6.43 | 6.44 → 6.38 |
| Reading forms | 8.62 → 8.67 | 8.71 → 8.70 |
| Expansion and typing | 29.08 → 29.39 | 28.86 → 29.16 |
| Link and trim outside expansion | 10.37 → 10.45 | 10.35 → 10.50 |
| Encoding | 6.76 → 6.87 | 6.66 → 6.78 |
| Checking remaining definitions | 2.79 → 2.81 | 2.77 → 2.78 |
| Whole interval | 64.46 → 64.76 | 64.00 → 64.48 |

**Size review.** The core is 18,315 bytes above M0 (+5.31%).
Cumulative growth includes 13,578 bytes of code, 2,797 of data and
1,693 of names. The largest new bodies since M0 check operations
(1,372 bytes), check definitions (1,001) and plan rows (704).
M5C's largest body increases were handle conversion (172), definition
checking (165) and operator checks (139). Sharing declaration parsing,
type lowering and soft keyword handling brought the 363,735-byte
first draft down to 363,495 bytes while closing raw table escapes.
Fresh self-build medians rose 3.13% and 3.46% since M0.

**Decision.** Keep M5C. The added code enforces module boundaries,
construction and call identity. The dispatch example matches WAT and
the fixed programs show no code growth. Keep profiling both baselines
during M6. Start with the checked pass if it grows further, especially
duplicate syntax and type checks.

## M5B. Sealed sums

[Sealed records](schwa-manual/language.md#sealed-sums) ship in
`77ca84c`. Measurements compare against M5A at `3ce8edd`.

### Construction and dispatch

- [The declaration](schwa/build.schwa) requires a root, a private
  integer field and every direct subtype exactly once. Existing sum
  checks reject missing and duplicate cases. The row writer checks
  tag width and signedness before normalization. The inherited field
  has a stable position in the prefix, so every row plan can supply
  its value before checking the remaining fields. Earlier storage,
  embedding or use of offsets would bypass these rules and prevents
  sealing. Zero-filled buffers require an unsealed element type.
- [The checked pass](schwa/checked.schwa) admits sealed places from
  nonempty tables and internal calls. A place can widen to its base.
  The bytes are read-only, and host signatures stay scalar. Check
  each arm under its own lexical bindings, including code a macro
  wrote. A shadowed match keyword cannot introduce a second unchecked
  expansion. After type resolution, refuse record address arithmetic
  and casts, including increments through a local alias.
- [Dispatch](schwa/expand.schwa) loads the private field directly.
  Reuse the existing match snapshots and coverage check. Skip the
  last comparison on a full non-null match. A single exhaustive arm
  needs no tag load. Computed discriminators keep their evaluation
  even with a single arm because they can have effects. Both forms
  now choose a genuinely unused key for `none`. The previous minimum
  minus one could wrap onto a real tag at the signed i32 extremes.
- [Sessions](tests/sealed-session.mjs) compare the tag field, prefix
  slot, kinds and keys. A private session definition keeps the seal
  available for replay without emitting a runtime function. Retagging
  rebuilds rows and matches. Incomplete edits roll back, including
  when a file adds a case used by a separately defined match. The
  [Chez session](meta/repl.ss) also restores sum metadata on failure.
- The safety boundary is the closed `(checked)` CPU module and its
  host contract. The host must leave record storage untouched. Raw
  modules retain computed sums. Checked code can select a previously
  constructed row after validating external input. Following stored
  pointers, checked imports and constructing runtime payloads are
  outside this step. Nominal types are M5C and `new` belongs to M6.

### Verification

- [The gate](tests/sealed.mjs) compares both function bodies against
  [independent WAT](tests/reference-sealed.wat). The dispatcher takes
  28 bytes with one tag load and one comparison. The one-arm test
  takes seven bytes including the locals count and end, with only a
  payload load. The tests cover all five integer tag types, nested
  rows, snapshots, empty and malformed input, and 81 rejections.
  The decoder checks 36 tag and payload pairs at five lengths and
  returns an explicit error for unknown tags or invalid data.
- Chez, two self-builds and the high-memory build agreed. The full
  compile suite passed with 37 fixtures, 50 shared programs and 13
  self-host-only programs. Other checks passed 400 meta cases, 144
  units in each mode, 612 diagnostics and 70 headers. The instrumented
  compiler matched 98 programs and all 682 results, handled 240
  malformed inputs and repeated the sealed gate. The language card
  exercised 121 examples and 366 instructions.
- The checked file reload fix was verified with both REPL builds,
  the instrumented compiler, session edits, long runs and forced
  sweeps. Desktop core matched Chez. Console uses interruptible mode
  and matched the instrumented compiler.
- On fixed M5A sources, all 117 modules and 54 shader builds kept
  identical bytes. On the updated tree 60 of 63 programs kept their
  bytes. Console (+2,673) and desktop core (+2,518) embed the compiler.
  Units grew 293 bytes. Tailwind stayed at 63,447 bytes. Its 11 games
  and 6,178 shots produced the same transcript. All 75 SPIR-V shaders
  passed `spirv-val`. Tint and Apple's Metal compiler were unavailable.

### Compiler cost

| Measure | M5A | M5B | Change |
|---|---:|---:|---:|
| Compiler bytes | 358,790 | 361,174 | +0.66% |
| REPL bytes | 308,063 | 310,585 | +0.82% |
| Tool backend bytes | 368,828 | 371,283 | +0.67% |
| Self-build requests | 1,216,948 | 1,224,801 | +0.65% |
| Requested bytes | 38,005,741 | 38,234,925 | +0.60% |
| Peak arena bytes | 39,500,080 | 39,702,280 | +0.51% |

The core added 2,384 bytes, including 2,036 code, 238 data, 102 names
and eight function declarations. In `meta/` and `schwa/` the net
change was +370 lines (+497, −127). On fixed M5A compiler input,
[arena usage](tools/compiler-arena.mjs) increased by one request and
490 bytes with the same peak. Tailwind's peak stayed at 8,235,080.

[Fresh builds](tools/compiler-growth.mjs) used Node 26.14.0 on CPU 3
of a Threadripper PRO 9965WX. Each run had 61 alternating pairs after
three warmups, including startup and output. Each compiler built its
own tree. Other tests used separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 141.98 → 142.12 | +0.10% | +0.28% | 192.00 → 193.71 |
| Tailwind | 59.26 → 59.09 | −0.28% | −0.56% | 61.77 → 61.62 |
| Tiny | 22.86 → 22.60 | −1.14% | −1.65% | 24.29 → 24.63 |

The repeat self-build median was 148.79 → 149.21 ms and p95 was
153.50 → 156.62. In 31 pairs, nested calls took 57.61 → 57.79 ms,
wide calls 25.78 → 26.17 ms. Output sizes stayed at 1,976 and 531
bytes. Chez took 752.92 → 764.47 ms over 15 pairs. Warm session edits
took 17.23 → 17.76 and 17.41 → 18.05 microseconds in 101 paired
batches of 50 after 20 warmups on CPU 4. Tail times varied.

Temporary clock probes used 61 alternating pairs after five warmups
on CPU 8 with `--no-liftoff`, fresh instances in one process and
byte comparisons against ordinary output. Neither compiler source
tree uses `(checked)` bodies. Phase medians need not sum to the total.

| Self-build phase | Median ms, own trees | Median ms, fixed M5A |
|---|---:|---:|
| Setup, files and definitions | 6.38 → 6.33 | 6.39 → 6.38 |
| Reading forms | 8.43 → 8.64 | 8.37 → 8.44 |
| Expansion and typing | 28.04 → 28.44 | 27.92 → 27.72 |
| Link and trim outside expansion | 9.56 → 9.76 | 8.47 → 8.46 |
| Encoding | 5.35 → 5.69 | 3.97 → 3.92 |
| Checking remaining definitions | 2.62 → 2.64 | 2.50 → 2.48 |
| Whole interval | 60.69 → 61.55 | 57.76 → 57.38 |

**Decision.** Keep M5B. Since M0 the core grew 15,994 bytes (+4.63%).
Fresh self-build medians increased 3.05% and 2.52%. The 5% size
review point is 1,265 bytes away. Profile M5C against both baselines
if it crosses that point or repeats a 10% time increase.

## M5A. Static rows and zero initialization

[Static rows](schwa-manual/language.md#static-rows-and-field-offsets)
ship in `56a940f`. The baseline is `e8de433`. M5B sealed sums, M5C
nominal types and the M6 dynamic constructor remain separate work.

### Construction

- [The field plan](schwa/build.schwa) resolves names in the layout's
  library, visits each initializer once in source order, rejects a
  duplicate immediately and checks for missing fields in declaration
  order. Embedded records have their own completeness check. Planning
  precedes allocation of the output bytes, so a huge unsupported array
  can be rejected without allocating it. The compiler checks the
  product of row count and stride before multiplying.
- The static consumer shares [scalar writers](schwa/expand.schwa)
  with scalar `data`. An accepted place names a nonempty allocation
  of the right element type, or is `none` in a nullable field.
  Initializers run even for unused rows. Only address placement waits.
  M6 can reuse the field resolution and order. It still needs lifetime
  checks, single evaluation of runtime operands and delayed publication.
- The self-hosted compiler computes zero validity as each layout is
  declared. [Chez](meta/schwa.ss) walks the field types with a visited
  set. Both follow embedded records and array elements, stopping at
  a stored place. A checked buffer with a required place fails with
  `S5002`. An ordinary low-level buffer keeps its earlier semantics.
- [Checked reads](schwa/checked.schwa) allow a scalar field on the
  first record of a nonempty named root. A local shadow, a fabricated
  address or a layout mismatch cannot supply it. These reads emit
  the same bodies as ordinary field reads. Only `i32` buffers enter
  the M4 view machinery.
- [Sessions](tests/rows-session.mjs) track field dependencies and
  element type changes even when sizes and bytes agree. Removing a
  field invalidates its offsets. A rejected edit restores the earlier
  layout. [Tool tests](tests/rows-tool.mjs) check exact byte spans for
  row failures and the related layout in another file.

### Migrations and verification

[Tailwind](games/tailwind/kinds.schwa) uses one definition for the
kind numbers and their rows. The old startup call and six field stores
per kind are gone. The module shrank **63,896 → 63,447 bytes** (−449).
The laid-out memory stayed at 1,502,960 bytes.

- [The isolated table](tests/rows-tailwind.mjs) matched all 360 bytes,
  90 field reads and 14 kind and callback identities, including a
  zero row at index zero. In the complete game the slots moved from
  9–22 to 1–14 because function values are now taken earlier. Each of
  the 14 changed bytes belonged to a slot. Every callback still names
  the same function. The normal flight and all three zone tests
  matched the baseline transcript across 11 games and 6,178 shots.
- [Arcade](ggg/arcade.schwa) now computes an index with `offset-of`
  divided by `size-of f32`. This retires an address cast, a field
  access on a fictitious record and a subtraction. Fireflies kept
  exactly the same Wasm bytes.
- [Row tests](tests/rows.mjs) compare with independent bytes, including
  padding, signed and unsigned limits, nested and inherited fields,
  and static references. Reversed function slots test evaluation
  order. Both compilers refused 43 bad constructions and accesses.
  The memory-checked compiler repeated the row and Tailwind suites.
- Chez, two self-builds and the high-memory build agreed. The suite
  passed 400 meta checks and 143 units in each mode. Both compilers
  agreed on 611 diagnostics and 70 headers. The instrumented compiler
  matched 98 modules and all 681 results, and handled 240 malformed
  inputs. Expansion budgets, cancellation, M4 WAT controls, long
  sessions and forced sweeps passed. The language card exercised
  119 examples and 366 instructions. All 75 SPIR-V shaders passed
  `spirv-val`. Tint and Apple's Metal compiler were unavailable.
- With identical pre-M5 inputs, both compilers agreed byte for byte
  on 13 benchmarks, 37 fixtures, 63 programs, two examples, the
  compiler and REPL, plus 54 shader-target builds. The program set
  contains 50 common programs and 13 self-host-only ones. On their
  own trees, 59 of 63 kept their bytes. In addition to Tailwind,
  the changed programs were units (+412), console (+3,065) and
  desktop core (+2,794). The latter two embed the compiler.

### Compiler cost

| Measure | Before | M5A | Change |
|---|---:|---:|---:|
| Compiler bytes | 356,057 | 358,790 | +0.77% |
| REPL bytes | 305,264 | 308,063 | +0.92% |
| Tool backend bytes | 365,873 | 368,828 | +0.81% |
| Self-build requests | 1,208,509 | 1,216,948 | +0.70% |
| Requested bytes | 37,245,824 | 38,005,741 | +2.04% |
| Peak arena bytes | 38,640,296 | 39,500,080 | +2.23% |

The compiler added 2,733 bytes, including 2,225 code, 386 data,
114 names and eight function declarations. Under `meta/` and `schwa/`
the net increase was 405 lines (+486, −81). On the fixed M4 compiler
input [peak arena use](tools/compiler-arena.mjs) stayed at 38,640,296
bytes. Tailwind's peak fell from 8,267,864 to 8,235,080 on its new
sources.

[Fresh builds](tools/compiler-growth.mjs) used 61 alternating pairs
after three warmups on CPU 3 of a Threadripper PRO 9965WX, with Node
26.14.0. Each compiler built its own tree, including startup and
output. Other jobs used separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 135.78 → 136.63 | +0.63% | +0.21% | 142.74 → 141.13 |
| Tailwind | 55.99 → 55.97 | −0.05% | −0.39% | 57.63 → 57.81 |
| Tiny | 19.58 → 19.53 | −0.28% | −1.78% | 21.63 → 21.06 |

The second self-build run took 135.83 → 136.12 ms (p95 138.26 →
138.51). In 31 pairs, nested calls took 53.60 → 53.68 ms with
p95 55.96 → 60.97. Wide calls took 23.84 → 24.08 ms. Both modules
kept their bytes. The Chez bootstrap took 715.26 → 712.34 ms over
15 pairs. Warm edits took 16.97 → 17.59 and 16.00 → 16.11 microseconds
in 101 paired batches of 50 after 20 warmups on CPU 4. Small changes
and tail times varied between runs.

Temporary clock probes used 61 alternating pairs after five warmups
on CPU 8 with `--no-liftoff`, one process and fresh Wasm instances.
The interval covers `build-file` through `check-rest!`. Each build
matched its ordinary output. The compiler has no checked bodies.

| Self-build phase | Median ms, own trees | Median ms, fixed M4 |
|---|---:|---:|
| Setup, files and definitions | 6.21 → 6.24 | 6.23 → 6.23 |
| Reading forms | 8.25 → 8.36 | 8.35 → 8.25 |
| Expansion and typing | 27.21 → 27.15 | 27.39 → 27.12 |
| Link and trim outside expansion | 8.19 → 8.46 | 8.35 → 8.39 |
| Encoding | 3.66 → 3.57 | 3.88 → 3.80 |
| Checking remaining definitions | 2.47 → 2.43 | 2.48 → 2.44 |
| Whole interval | 56.10 → 56.20 | 56.71 → 56.34 |

**Decision.** Keep M5A. Since M0 (`acb3890`) the core has grown
13,610 bytes (+3.94%) and fresh self-build medians rose 1.62% and
1.91%. The 5% size review point is 3,649 bytes away. Profile again
during M5B if that point or the 10% time threshold is crossed.

## Before M5. Expansion allocations

The M4 review prompted a profile of the main compiler arena. With
**the same M4 input** (`636cd3b`), the new compiler requested 21.18%
fewer bytes and reserved 22.51% less space at peak. Expansion and
typing took 11.08% less time. Both produced the same 363,870-byte
compiler. Building its own sources, the new compiler is **356,057
bytes** and the median self-build time fell 6.52% and 6.72% in two
fresh-process runs. No language rule or compiler limit changed.

### Where the space went

[The profiler](tools/compiler-arena.mjs) counts requests to the
main arena from file loading through checking unused definitions.
Rounded bytes count each request at eight-byte alignment. Peak chunk
bytes include headers and unused space. Neither measure covers other
heaps or process memory. The main arena never reset in these builds.

| M4 source and libraries | M4 compiler | New compiler |
|---|---:|---:|
| Requests | 1,453,748 | 1,228,727 |
| Requested bytes | 48,808,974 | 38,472,426 |
| Rounded bytes | 50,421,064 | 38,905,712 |
| Peak chunk bytes | 51,559,256 | 39,951,536 |

| Allocation site | Calls, old → new | Requested bytes, old → new |
|---|---:|---:|
| Expression nodes | 244,286 → 217,865 | 13,680,016 → 10,457,520 |
| Instructions | 158,461 → 158,461 | 7,606,128 → 6,338,440 |
| Form pairs | 446,728 → 446,728 | 7,147,648 → 7,147,648 |
| Vector storage | 57,249 → 16,021 | 4,902,192 → 3,570,320 |
| Macro bindings | 129,958 → 69,648 | 2,599,160 → 1,114,368 |
| Hash slots | 25,059 → 3,287 | 3,020,288 → 1,427,968 |
| Template identifiers | 68,212 → 68,212 | 818,544 → 1,091,392 |
| Proof facts | 1,641 → 1,641 | 39,384 → 39,384 |

- [Expansion](schwa/expand.schwa) tests known addresses directly,
  avoiding temporary nodes for address checks and coercions. A folded
  place offset and a literal cannot coexist. They share a 64-bit field,
  reducing a node from 56 to 48 bytes. The base still determines when
  the offset is valid. The 32-bit offset check, held ranges, borrowed
  operands and presence and index proofs retain their rules.
- [Instructions](schwa/wasm.schwa) fell from 48 to 40 bytes. A static
  assertion checks that the opcode table fits. The signed hint carries
  a lane type or a marker. The shader writer only needs to recognize
  a word index, so the marker replaces a pointer. All addresses and
  immediates retain their widths. Labels also pack their two flags.
- [Macros](schwa/macro.schwa) store four identifiers in each expansion
  before allocating a map. Each identifier records whether the template
  joined its spelling, using four bytes previously lost to alignment.
  Rounded identifier bytes stayed at 1,091,392. The old joined-name
  vector and unused expansion serial are gone.
- A simple repeated variable now matches and splices a row directly.
  A negative count distinguishes a single form from an empty row.
  Lists, joined names and nested repetitions still use the general
  rules where needed. A splice still charges each output pair and
  replays effects in order. Inline calls allocate their two parameter
  tables together.
- Shared functions replace duplicated compiler code for linking
  operands, testing form and type properties and wrapping instructions.
  Keep simple field getters inline. Widening this change to more small
  helpers saved space in a trial but slowed the fixed-input build.

### Reproducing the counts

Build `out/schwac.wasm` in each tree first. Run these commands from
the M4 input tree, with the new tree at `../ggg-schwa`. The optional
second argument selects the compiler tree. Omit `--sites` for fast
totals. Use the same command from the new tree with no arguments
to measure the new self-build.

```sh
node ../ggg-schwa/tools/compiler-arena.mjs --sites
node ../ggg-schwa/tools/compiler-arena.mjs schwa/schwac.schwa ../ggg-schwa \
  --sites
```

Two temporary library files add probes to a private build. The script
compares its output with the ordinary compiler byte for byte. Site
counts use named Wasm stack frames in Node 26. Timing runs exclude
these allocation probes.

### Build cost

From `636cd3b` to `e749d22`, the core shrank 7,813 bytes (2.15%).
Code fell by 7,907 bytes, names grew by 84, other sections grew by
10 in total and data stayed constant. The REPL fell from 313,413 to
305,264 bytes and the tool from 373,435 to 365,873. Compiler sources
under `schwa/` and `meta/` grew by 32 lines (+169, −137).

For self-builds the new compiler made 1,208,509 requests for
37,245,824 bytes (−23.69%), peaking at 38,640,296 bytes (−25.06%).
Tailwind fell from 9,644,120 to 8,267,864 peak bytes (−14.27%). The
tiny fixture and slice example stayed at 98,304 and 131,072.

[Fresh builds](tools/compiler-growth.mjs) used two sets of 61 alternating
pairs after three warmups, including startup and output, on CPU 3 of
a Threadripper PRO 9965WX with Node 26.14.0. Each compiler built its
own tree. Other jobs used separate cores.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 142.81 → 133.50 | −6.52% | −6.72% | 150.47 → 139.31 |
| Tailwind | 56.45 → 55.62 | −1.47% | −0.80% | 79.86 → 79.11 |
| Tiny | 19.33 → 19.18 | −0.78% | −1.73% | 28.29 → 26.65 |

The second self-build run took 142.56 → 132.98 ms (p95 148.58 →
139.71). Inline stress builds over 31 pairs preserved output sizes
and took 60.07 → 57.19 ms nested and 24.60 → 24.58 ms wide.
The Chez bootstrap took 791.00 → 784.81 ms over 15 pairs. Warm
edits took 12.35 → 10.56 and 10.64 → 10.35 microseconds over 101
paired batches of 50 after 20 warmups on CPU 4. Small gains and
the size of the warm edit effect are sensitive to noise.

Temporary clock probes measured 61 alternating pairs after five
warmups on CPU 8 with `--no-liftoff`. Each compile used a fresh
Wasm instance in one process. The interval runs from `build-file`
through `check-rest!`, excluding startup, instantiation and writing.
Every measured build matched its uninstrumented output. Medians of
individual phases need not sum to the median of the whole build.

| Phase | Fixed M4 input, ms | Own sources, ms |
|---|---:|---:|
| Setup, files and definitions | 6.68 → 6.35 | 6.76 → 6.38 |
| Reading forms | 8.40 → 8.29 | 8.54 → 8.40 |
| Expansion and typing | 32.09 → 28.54 | 32.35 → 28.67 |
| Link and trim outside expansion | 9.31 → 8.51 | 9.67 → 8.65 |
| Encoding | 5.06 → 4.13 | 5.83 → 4.38 |
| Checking remaining definitions | 2.78 → 2.52 | 2.83 → 2.56 |
| Whole interval | 64.53 → 58.57 | 66.06 → 59.06 |

An earlier self-build run took 71.55 → 64.11 ms, with noisy tails.
On the fixed Tailwind input the median fell 10.43 → 10.13 ms but
p95 rose 10.96 → 11.84 ms. The small slice example stayed around
157 microseconds. The compiler itself contains no checked bodies.

### Safety and generated code

- Chez and two successive self-builds agreed byte for byte. The high
  memory build passed. So did 400 meta checks, 142 units in both modes,
  37 compile fixtures, 50 common programs and 13 self-host-only ones.
  Expansion budgets, cancellation, proof invalidation, tool queries,
  long sessions, reloads and forced sweeps passed.
- [Macro tests](tests/units.schwa) check empty rows, a suffix after a
  repetition, replay of effects and shadowing across both identifier
  stores. [Four new rejections](tests/mistakes.schwa) cover empty or
  nested rows missing dots, unequal lengths and accidental capture
  after a name was joined. Both compilers matched 607 diagnostics
  and 70 header cases. The memory-checked compiler reproduced all
  677 results and 98 modules and handled 240 malformed inputs.
- On identical new sources, M4 and the new compiler emitted identical
  bytes for 13 benchmarks, 63 programs, 37 fixtures, two examples,
  the compiler and REPL, plus 54 builds targeting WGSL, SPIR-V or
  MSL. All 75 SPIR-V shaders passed `spirv-val`. Tint and the Apple
  Metal compiler were unavailable.
- The tuned recurrence and rotated sum still match the review's
  hand-written WAT bodies at 42 and 49 bytes. All three recurrence
  variants matched an independent integer calculation for lengths
  0 through 4,096. The checked walk still matches the 49-byte control.
  The checked window retains M4's 71 versus 69 bytes. These checks
  establish parity for the measured kernels only.

**Decision.** Keep the changes. Since M0 (`acb3890`), the core has
grown 10,877 bytes (+3.15%). Fresh self-build medians rose 1.37%
and 1.83%, Tailwind 2.67% and 2.80%. The measured in-process interval
rose from 57.20 to 57.99 ms and peak chunk bytes fell 12.54%.
Both compiler growth measures are back below the 5% size and 10%
time review thresholds. Keep those thresholds for M5.

If expansion grows again, profile form pairs and expression nodes
first. The M4 source still makes 446,728 pairs, nearly half in the
reader and most of the rest in macro templates. Reclaiming them early
would require accounting for shared tails, diagnostics and sessions.
Proof facts use less than 0.1% of the original requested bytes.
There is little space to gain from changing their lifetimes.

## M4 complete. Index proofs and guard assertions

[The language guide](schwa-manual/language.md#index-proofs-and-no-checks)
shows how to assert a loop cost and repair a cross-view lookup. The
[tool](schwa-manual/tools.md#checking-a-prefix) distinguishes explicit
tests, prior lookups and remaining guards. Its `S4002` diagnostic
gives both repair choices for a view mismatch and leaves `edits` empty.

- [Checked lowering](schwa/checked.schwa) marks comparisons, guard
  sites, snapshot captures and loop writes. Only the compiler can
  build those annotations. The [expander](schwa/expand.schwa) resolves
  them in execution order with M3's branch facts. The
  [bootstrap](meta/checked.ss) makes the same decisions.
- A fact relates one logical index binding to one captured view.
  A write replaces the current version and all its bounds. A join
  intersects by binding and view. An `each` discards incoming bounds
  for locals written anywhere in its body before expanding the first
  read. Lexical resolution distinguishes a write to a shadowing name.
- A required lookup can establish a fact for the next read. An
  optional lookup can copy an existing fact to its private snapshot.
  A successful match of a saved optional proves the snapshot and
  leaves the current source index alone. An unused optional evaluates
  its operands without a presence test.
- `no-checks` fails at the surviving operation. It grants no proof
  and changes no successful lowering. Explicit tests, traps and loop
  control remain. Calls are opaque in this subset. The current rules
  recognize direct index comparisons with named views and do no
  general arithmetic reasoning about equivalent ranges.

### Verification

[Cost tests](tests/checked-cost.mjs) compare both compilers and the
asserted, inferred and hand-written bodies. The indexed read matches a
direct guarded read. The asserted walk matches the 49-byte WAT control
including local declarations. All 27 runtime paths, 33 `S4002` cases
and the `S4001` precedence check passed, including with the compiler
built with memory and form checks. Both documented repairs ran against
a short second view. One skipped the pair and the other trapped.

- The prefix and slice suites repeated the WAT comparisons, 4,097
  lengths, 4,096 indices, 6,561 subview pairs and rejection tests.
  The 71-byte window still costs two bytes over the hand-written one.
- Chez, the previous compiler, both self-builds and the high-memory
  build agreed. The suite passed 400 meta checks, 142 units in each
  mode, 37 fixtures, 50 common programs and 13 self-host-only programs.
  The instrumented build matched 98 modules, 603 diagnostics and 70
  header cases and handled 240 malformed inputs.
- The tool passed 60 file comparisons, 118 language card examples,
  366 numeric instructions and the [proof tests](tests/checked-tool.mjs).
  Both checked sessions agreed on 29 statements and 23 pieces. A failed
  assertion preserved the previous definition. Checked terminal output
  matched under forced sweeps. Reloads, threads and long sessions passed.
- Against `397bbfe`, all 13 benchmarks, 37 fixtures and 60 of 63
  programs kept their bytes. Console (+2,251) and desktop core (+2,083)
  embed the compiler. The form reader (+17) includes the updated printer.
  No held-out agent repair suite is available in this tree. The tool
  checks do not measure agent success rates.

### Compiler growth and review decision

From `397bbfe` to `0b2b44e` the compiler grew **361,779 → 363,870
bytes** (+2,091, +0.58%). The REPL grew 311,357 → 313,413 and the tool
backend 371,108 → 373,435. Under `meta/` and `schwa/` the net increase
was 302 lines (+363, −61). Since M0 (`acb3890`) the core has grown
**18,690 bytes (+5.41%)** and the two source trees by 2,722 lines.

[Growth measurements](tools/compiler-growth.mjs) used 61 alternating
pairs after three warmups in fresh Node 26.14.0 processes on CPU 3 of
a Threadripper PRO 9965WX. Each build includes startup and output.
Other work ran on separate cores. High tails varied between runs.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Self | 144.18 → 146.42 | +1.55% | +0.45% | 234.89 → 227.50 |
| Tailwind | 56.11 → 56.71 | +1.06% | −0.10% | 59.19 → 59.17 |
| Tiny | 19.65 → 19.69 | +0.19% | −0.03% | 21.19 → 21.25 |

The repeat self-build took 146.47 → 147.13 ms (p95 154.29 → 151.87).
Two earlier runs before the final tool observations, with identical
core bytes, measured +0.37% and +1.34%. The 31-pair inline runs kept
their sizes and took 58.15 → 57.22 ms nested and 26.11 → 25.23 ms wide.
Chez took 723.96 → 732.49 ms over 15 pairs. Warm session edits took
11.53 → 11.90 and 11.68 → 11.59 microseconds over 101 batches of 50
after 20 warmups on CPU 4.

Against M0, median self-build time rose **7.86% and 8.14%** in fresh
processes. Tailwind rose 4.82% and 3.68%, tiny 0.61% and 1.03%.

**Size profile.** The 5% review threshold was crossed. Since M0 the
code section grew 15,497 bytes, data 1,699, names 1,281 and remaining
sections 213. The checked pass accounts for 6,372 bytes of function
bodies. This step added 1,746 code bytes, 253 data, 86 names and six
function declarations. The largest new bodies were `ex-bound` (374),
`comparison` (321) and `guard-cost` (202).

**Phase profile.** Temporary instrumented libraries used host clock
callbacks on CPU 8 with `--no-liftoff`, a fresh Wasm instance per build
in one Node process and 61 alternating pairs after five warmups. The
interval includes probes from `build-file` through `check-rest!`.
It excludes startup, instantiation and output. Every instrumented
build matched its ordinary output byte for byte.

| Self-build phase | Median ms, previous → new | Median ms, M0 → new |
|---|---:|---:|
| Setup, files and definitions | 6.72 → 6.77 | 6.18 → 6.84 |
| Reading forms | 8.50 → 8.42 | 8.07 → 8.48 |
| Reachable expansion and typing | 32.31 → 32.33 | 28.76 → 32.84 |
| Link and trim outside expansion | 9.47 → 9.54 | 8.70 → 10.00 |
| Encoding | 5.55 → 5.31 | 5.26 → 6.32 |
| Checking remaining definitions | 2.81 → 2.78 | 2.72 → 2.87 |
| Whole measured interval | 65.29 → 64.95 | 59.94 → 67.67 |

The instrumented interval grew **12.91% and 13.72%** since M0. The
largest increase came from expansion and typing, about 4.1 ms in
both runs. The compiler now expands 95 more reachable functions and
reads 152 more top-level forms. Its own source uses no checked bodies.
On `examples/slices.schwa` the checked pass across three functions
took 6.4 → 6.8 microseconds, the whole interval 170.2 → 170.4.

The main arena never reset during a self-build. Peak chunk bytes
including headers and slack rose 51,260,592 → 51,559,256 (+0.58%),
up 16.70% from M0's 44,182,416. A separate count of requested bytes
gave 48,557,381 → 48,808,974 (+0.52%). Tailwind held at 9,644,120
reserved bytes and the slice example at 131,072.

**Fixed inputs.** Compiling the final compiler source with `397bbfe`
and `0b2b44e` took 92.22 → 92.14 ms in a separate instrumented run.
Both reserved 51,559,256 arena bytes and emitted identical Wasm.
M0 predates `static-if` and cannot build that source. On a common
input of 1,000 exported two-argument integer functions with local
arithmetic and a conditional, M0 and the final compiler both produced
the same 57,513 bytes. Median time rose 7.70 → 7.96 ms, expansion and
typing 1.48 → 1.67 ms and reserved bytes 3,901,928 → 4,262,376.
Each loaded its own prelude.

**Decision.** Keep the implementation and retain both review thresholds.
This step preserves direct-read and loop parity and adds a cost
assertion without a second flow pass. The fixed compiler input shows
little timing change for this step. The cumulative in-process slowdown
and arena growth warrant profiling allocations in expansion before
extending the checker.

### Runtime spot checks

On CPU 4 each sample ran 4,096 JS calls summing 4,096 elements. The
window used `(0, 4096)`. Figures are median / p95 ms for 32 rotating
rounds after four warmups, with a separate run for the window. These
observations cover two V8 tiers on one machine.

| Function | Liftoff | Optimizing tier |
|---|---:|---:|
| Hand prefix | 10.890 / 11.501 | 3.345 / 4.451 |
| Checked prefix | 10.796 / 12.236 | 3.345 / 4.465 |
| Review guarded `for` | 10.371 / 10.774 | 3.359 / 4.355 |
| Current guarded `for` | 10.119 / 10.833 | 3.359 / 4.410 |
| Hand window | 9.053 / 9.467 | 3.354 / 5.366 |
| Checked window | 9.059 / 9.666 | 3.443 / 6.820 |

## M4 continued. Subviews and indexed reads

[The example](examples/slices.schwa) exercises `slice-sub`, `slice-at`
and `slice-at?` in the same closed CPU subset as the prefix sum.
The [guide](schwa-manual/language.md#subviews-and-indexed-reads) gives
the surface rules. The host contract is unchanged.

- [Schwa](schwa/checked.schwa) and [Chez](meta/checked.ss) now use
  one rule for prefixes and subviews. Both evaluate the parent first,
  then capture start and count in order. Each level checks start
  against its own parent and count against the remaining length.
  No wrapping end calculation can validate an out-of-bounds interval.
  A valid empty suffix can be walked without creating an address.
- The proof holds an offset in root elements and the subview's length.
  The parent bound can establish an impossible access even when the
  exact length is dynamic. A walk computes the exclusive end once
  after the range checks, when the root bound proves the sum fits.
- A required lookup checks at construction. An optional lookup
  captures the operands and retains a predicate over those immutable
  values. `if-some` uses that predicate directly. Only its successful
  arm can read the new element. An unused optional result still
  evaluates its operands. A known miss keeps the successful arm's
  type check without forming an invalid address there.
- The ordinary constant folder also handles closed integer arithmetic
  in a checked operand. `S4001` diagnoses statically impossible required
  ranges and indices. Mutable inputs get snapshots. A copied view,
  element or optional result keeps its proof. Explicit `(@ i32)` and
  `(@? i32)` local types require matching evidence.
- [Queries](schwa-manual/tools.md#checking-a-prefix) distinguish
  range traps from optional misses and show the root, captured start
  expressions, length and index through aliases. At this stage each
  dynamic lookup still checked its own view.

### Verification

[The slice tests](tests/checked-slices.mjs) compare whole modules from
both compilers. They check all 4,096 valid indices, overflow attempts,
an empty suffix, adjacent roots, order of effects and traps, optional
misses, stale indices, typed copies and 30 rejections. An independent
BigInt oracle checked 6,561 pairs of nested subviews, 70 valid.
The [WAT control](tests/reference-slices.wat) and the checked example
passed the same read and window tests.

| Function | Schwa body | Hand WAT body | Difference |
|---|---:|---:|---|
| `get` | 20 | 20 | Byte-identical |
| `get-or` | 22 | 22 | Byte-identical |
| `sum-window` | 71 | 69 | One private index copy before entry |
| Original prefix sum | 49 | 49 | Byte-identical |

The window body has two range traps and no per-item guard or subview
offset addition in the loop. Hand WAT reuses a dead parameter. Schwa
takes two extra bytes for `local.tee` before entry. Keeping a private
index protects later references to the original start. A general
last-use analysis could recover those bytes. The current implementation
keeps that difference visible in the regression test.

- The prefix pilot compiler, Chez, both self-builds and the high-memory
  build agreed. The suite passed 37 fixtures, 50 common programs and
  13 self-host-only programs. All 400 meta checks, 142 units in both
  modes, 22 expansion cases, cancellation and 60 read-only query
  comparisons passed. The generated card exercised 117 examples and
  366 numeric instructions.
- Both compiler sessions agreed on 24 statements and 19 pieces.
  Shrinking a root rebuilt its readers. Failed edits rolled back.
  Checked terminal output was unchanged with a sweep after every
  answer. Ordinary reloads, threads and long sessions passed too.
- The memory-instrumented compiler passed both slice suites, layout
  checks, 98 module comparisons, 603 diagnostics, 70 header cases
  and 240 malformed inputs. Compared with `fa5f0bc`, all 13 benchmarks,
  all 37 fixtures and 61 of 63 programs kept their bytes. Console
  (+2,243) and desktop core (+2,097) include the compiler.

### Compiler growth

Against `fa5f0bc`, **schwac grew from 359,693 to 361,779 bytes**
(+2,086, +0.58%). The REPL grew from 309,260 to 311,357 bytes and
the tool backend from 368,866 to 371,108. Files under `meta/` and
`schwa/` gained 346 lines and lost 114, a net **+232**.

| Input | Median ms, old → new | Change | Repeat | Third | p95 ms, old → new |
|---|---:|---:|---:|---:|---:|
| Compiler | 147.88 → 148.97 | +0.74% | +0.77% | −0.74% | 159.58 → 157.64 |
| Tailwind | 56.55 → 56.37 | −0.32% | −0.58% | 0.00% | 58.93 → 57.57 |
| Tiny | 22.48 → 22.79 | +1.38% | −13.01% | −4.64% | 24.19 → 25.05 |

[Compiler growth](tools/compiler-growth.mjs) alternated 61 pairs per
run after three warmups, with fresh Node 26.14.0 processes pinned to
CPU 3 of a Threadripper PRO 9965WX. Other cores ran tests during some
samples. The tiny build varied widely. The second and third self-build
medians were 151.05 → 152.22 and 158.03 → 156.86 ms. The 31-pair inline
run kept both sizes, taking 59.94 → 59.82 ms nested and 24.56 → 24.55 ms
wide. Chez bootstrap took 674.74 → 693.47 ms (+2.77%) over 15 alternating
pairs. The warm session tests on CPU 4 took 10.65 → 10.80 and
10.68 → 10.75 microseconds per edit over 101 batches of 50 after
20 warmup batches.

Since `acb3890`, the compiler has grown **16,599 bytes (+4.81%)**
and **2,420 lines** under `meta/` and `schwa/`. Two 61-pair runs
measured self-build changes of +7.46% and +7.51%, Tailwind +3.95%
and +3.57%, and the tiny module −2.06% and −0.48%. There are **660
bytes** left before the 5% size review threshold. Profile growth if
the next step crosses that threshold or repeatedly exceeds 10% in
median build time. Peak arena use, phase costs and agent repair rates
remain unmeasured.

### Runtime spot checks

On CPU 4 the following times include 4,096 calls from JS per sample,
each summing 4,096 elements. The window arguments were `(0, 4096)`.
Numbers are median / p95 milliseconds over 32 rounds after four warmups
with rotating order. The prefix rows use the `--time` option in
[the prefix test](tests/checked-prefix.mjs). The window pair ran
separately with the same inputs and
protocol. These results only describe the two V8 tiers on this machine.

| Function | Liftoff | Optimizing tier |
|---|---:|---:|
| Hand window | 8.229 / 8.853 | 3.296 / 3.696 |
| Checked window | 8.243 / 8.727 | 3.297 / 4.687 |
| Hand prefix | 9.749 / 12.720 | 3.289 / 3.545 |
| Checked prefix | 9.778 / 12.630 | 3.288 / 3.936 |
| Review guarded `for` | 9.016 / 9.238 | 3.299 / 3.611 |
| Current guarded `for` | 9.140 / 9.230 | 3.292 / 3.826 |

## M4 started. One checked prefix sum

The [example](examples/prefix-sum.schwa) runs in a single closed
`(checked)` CPU module. The [language guide](schwa-manual/language.md)
defines the host contract and the subset. Memory is unshared and
exported. A cooperative host may fill declared buffers between calls.
It must avoid memory access and reentry during a call.

- Both [Schwa](schwa/checked.schwa) and [Chez](meta/checked.ss)
  expand expression macros under the existing work budgets and check
  the resulting operations, including unused functions. A lexical
  environment tracks views and elements separately from scalar types.
  Function boundaries accept only scalars. Only a walk can issue a read.
  Imports, stores, raw addresses and the raw three-part walk fail closed.
- The buffer definition identifies the root even under shadowing or
  beside an empty buffer at the same address. The memory, read permission,
  type and four-byte stride are fixed. A prefix keeps its parent's base
  and captures its own count once. An unsigned guard establishes the
  smaller interval before any later operand. The ordinary local borrowing
  rules preserve that snapshot across assignment.
- The index starts at zero. Entry requires a nonempty view and every
  back edge tests the incremented index against the captured count.
  A root contains at most 536,870,911 elements, so a unit step cannot
  wrap. Scaling a valid index by four and loading four bytes stays in
  the root. The compiler folds the constant base into the load offset.
  Views and proofs require no runtime descriptor or separate allocation.
- Every module now checks buffer and repeated-field extents before
  multiplication, including counts large enough to overflow an i64.
  A zero count is valid. Zero stride, overflowing record padding and a
  static end beyond `0xffffffff` are errors. Page rounding and static
  allocation use widened arithmetic. Sessions retain their tighter limit.
- [Tool queries](schwa-manual/tools.md#checking-a-prefix) show guard
  origins, loop bounds and encoded offsets. The summary states the host
  contract. The checked REPL uses no shared interrupt word. A rejected
  edit leaves the previous definition usable. A new buffer declaration
  invalidates dependent functions, including erased length uses.

### Verification

The two compilers produced the same **111-byte module**. Its sole
**49-byte function body** matches [the control](tests/reference-each.wat)
byte for byte, including locals and the final `end`. There is one range
trap before the loop, one load inside, no call and no per-item check.

- [Prefix tests](tests/checked-prefix.mjs) check all 4,097 valid lengths
  against wrapping addition, four invalid inputs and unchanged memory.
  There are 729 three-prefix combinations against mathematical byte
  intervals, adjacent buffers, nested walks, scalar reassignment, aliases,
  shadowing, earlier traps and 38 rejected programs. Both compilers
  also pass [the layout cases](tests/layout-overflow.mjs). The same
  tests passed with the memory-instrumented compiler.
- [Tool tests](tests/checked-tool.mjs) change roots, inspect nested
  guards and check diagnostic ranges. The checked sessions agreed on
  14 statements and 10 pieces. Both terminal hosts ran the statements.
  The self-hosted terminal also checked file reloads and rejected a
  change of mode. Ordinary sessions, threads and forced sweeps passed.
- The compiler suite passed 37 fixtures, 50 common programs and 13
  self-host-only programs. Chez, two self-builds and a high-memory
  build agreed. The 400 meta checks, 142 units in both modes, 22
  expansion cases, cancellation and 60 query comparisons passed.
  The card exercised 113 examples and 366 numeric instructions.
  Both compilers accepted 200 sequential prefix captures in a single
  binding list and diagnosed the 201st.
- All 13 benchmarks, 37 fixtures and 61 of 63 programs kept their M3C
  bytes. Console (+5,675) and desktop core (+5,150) embed compiler code.
  The memory-instrumented compiler matched 98 programs and 673 diagnostic
  and header cases. It handled 240 malformed inputs.

### Kernel timing

Run `taskset -c 4 node --liftoff-only tests/checked-prefix.mjs --time`
and repeat with `--no-liftoff`. Each sample includes 4,096 JS calls
over 4,096 elements. The four implementations rotate after each round.
These are median / p95 milliseconds over 32 rounds after four warmups.

| Implementation | Body bytes | Liftoff | Optimizing tier |
|---|---:|---:|---:|
| Hand WAT | 49 | 10.045 / 12.105 | 3.326 / 3.593 |
| Checked `each` | 49 | 9.855 / 12.269 | 3.376 / 3.590 |
| Review guarded `for` | 57 | 9.181 / 9.525 | 3.336 / 3.570 |
| Current guarded `for` | 49 | 9.161 / 9.317 | 3.400 / 3.639 |

The [historical control](tests/reference-guarded.wat) matches the module
built from the ordinary guarded sum at `64b385c`. That compiler explicitly
initialized two zero locals. Today's ordinary loop saves eight bytes and
still tests at the top. It ran faster on Liftoff here. Even identical
bodies vary in timing. These results cover one V8 version and one CPU.

### Compiler growth

Against `67f9879`, **schwac grew from 354,605 to 359,693 bytes**
(+5,088, +1.43%). The REPL grew from 304,103 to 309,260 bytes and the
tool backend from 363,312 to 368,866 bytes. Changes to `meta/` and
`schwa/` added 776 lines and removed 94, a net **+682**.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Compiler | 144.70 → 144.74 | +0.03% | +0.77% | 147.94 → 149.26 |
| Tailwind | 56.90 → 57.40 | +0.87% | +0.12% | 60.38 → 59.90 |
| Tiny module | 18.72 → 18.78 | +0.33% | −0.02% | 19.98 → 19.98 |

[Compiler growth](tools/compiler-growth.mjs) ran on CPU 3 of a Threadripper
PRO 9965WX with Node 26.14.0. Each run alternated 61 pairs of fresh
processes after three warmups. The repeat self-build median was
142.72 → 143.81 ms. Some runs overlapped other tests on separate cores.
The 31-pair `--inline` test kept both sizes and took 55.86 → 55.90 ms
nested and 24.40 → 23.95 ms wide. Chez bootstrap took 717.97 → 731.73 ms
(+1.92%) over 15 pairs. Two warm-session runs of 101 batches of 50
edits after 20 warmup batches gave 11.08 → 10.92 and 10.89 → 10.79
microseconds per edit. In a separate 61-pair run the current compiler
built the ordinary guarded and checked sums in 24.54 and 24.52 ms
respectively, including process startup.

Since `acb3890` the core has grown by **14,513 bytes (+4.20%)** and
**2,188 lines** under `meta/` and `schwa/`. The two 61-pair runs gave
self-build median changes of +7.21% and +7.13%, Tailwind +3.00% and
+3.87%, and the tiny module +1.42% and +0.15%. The review thresholds
are +5% bytes and +10% median time. The size margin is 2,746 bytes.

### Open at the end of the prefix pilot

At that point `S4001` covered literal prefix counts only. The subview
increment above extends the diagnosis to closed integer expressions.
More than 200 separate dynamic captures in one binding list still hit
an expansion depth limit. Writes require the later permissions work.

## M3C. Read-only queries

Commit `37a6996` adds [schwa-tool](schwa-manual/tools.md#read-only-queries)
and a generated [language card](schwa-manual/language-card.md).
Run `./build tool` from the tree root. The CLI has no destination argument.
Its backend imports file size, read and directory listing only. The CLI
never passes its arguments to the file-writing compiler.

- `check` runs the regular build, in-memory Wasm encoding and check of
  remaining definitions in order. A successful check needs only source
  hashes. A failed check gets a clean traced build, including fresh
  hashes. A unique local spelling correction requires one additional
  successful build with the replacement held in memory. No request
  reuses a session or runs the user's program.
- `describe` uses session metadata and the module's actual lookup rules.
  The use list covers root-module lookups. Effects cover direct
  operations. Examples of user names are uses or declarations. Some
  contextual instructions have no example.
- `explain` associates reader occurrences with expansions, proof origins,
  writes and encoded instructions. It distinguishes ordinary folded
  branches from unexpanded static arms. A repeated expansion has one
  representative trace. Encoded sizes are for whole function bodies.
- The regular [observation macros](schwa/observe.schwa) erase the hooks
  during expansion. Only the [tool build](tools/inspect/schwa/tool.schwa)
  resolves them to host calls. The CLI target parser and cancellation
  poll now live in [command.schwa](schwa/command.schwa).

### Verification

- The [file comparison](tests/tool.mjs) matched 60 real builds including
  all 37 compiler fixtures, ordered library roots, linking, unused
  definitions, inline and macro errors, target combinations, shader-only
  failures and the error cap. The project stayed unchanged. A separate
  comparison reproduced all 603 diagnostic cases and 70 header cases
  from their JSON records, including the order, files and lines.
- [Explanations](tests/explain.mjs) cover repeated symbols, CRLF and UTF-8
  ranges, exact opcode offsets, inlining, proof use and invalidation,
  checked edits, cancellation and a successful following request.
  [Descriptions](tests/describe.mjs) cover prefixes, privacy, filters,
  target constraints, layout, effects, macros and machine instructions.
- [The card test](tests/language-card.mjs) executed 108 examples with
  expected results and 366 additional scalar and SIMD smoke tests.
  It checks the digest of compiler words, instruction signatures,
  prelude templates and evaluation records. The compiler suite runs
  all four tool tests.
- Chez, both self-builds and the high-memory build agreed. The compiler
  suite passed 37 fixtures, 50 common and 13 self-host-only programs.
  All 400 meta checks, 142 units in both modes, 22 expansion cases and
  cancellation passed. The memory-checked compiler matched 98 modules
  and all 673 diagnostic and header cases and handled 240 malformed
  inputs. Both session suites, reloads, threads and forced sweeps passed.
- All 13 benchmarks, 63 programs and 37 fixtures kept their M3B bytes.
- The 92 shader cases, 75 SPIR-V validations, MSL output checks,
  flock, sky and flight clock passed. Combined WGSL and SPIR-V queries
  succeeded on Tailwind and Starlings. Metal and Tint were unavailable.

### Compiler growth

Against `450f57e`, both **schwac (354,605 bytes)** and the **REPL
(304,103 bytes)** remained byte-for-byte identical. The separate
tool backend is **363,312 bytes**. Changes to `meta/` and `schwa/`
added 308 lines and removed 61, a net **+247**. Of those, 150 are the
tool-only definition queries. The full implementation change including
the Node host, tests and generated card is +2,131/−61 lines.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Compiler | 147.11 → 147.10 | −0.01% | +0.44% | 232.28 → 236.08 |
| Tailwind | 56.28 → 56.01 | −0.48% | −0.33% | 59.92 → 58.71 |
| Tiny module | 18.85 → 18.82 | −0.18% | +0.66% | 20.70 → 20.45 |

[Compiler-growth](tools/compiler-growth.mjs) ran on CPU 3 of a Threadripper
PRO 9965WX with Node 26.14.0. Each pass alternated 61 pairs of fresh
processes after three warmups. Tests on other cores overlapped the first
run. The repeat self-build median was 145.54 → 146.18 ms. A 31-pair
`--inline` run kept both sizes and measured 55.84 → 55.40 ms nested and
28.62 → 28.88 ms wide. Chez bootstrap took 680.85 → 691.90 ms (+1.62%)
over 15 alternating pairs after two warmups. The M3B warm-session
experiment gave 9.56 → 9.68 and 9.61 → 9.71 microseconds per edit.

A separate 31-pair comparison on CPU 4 measured the **cost of a
successful query** against a normal build on the same tree. These
include Node startup and the query launcher. A failed query pays for
the traced build too.

| Input | Build median ms | Check median ms | Build p95 ms | Check p95 ms |
|---|---:|---:|---:|---:|
| Compiler | 151.73 | 166.06 | 220.98 | 199.02 |
| Tailwind | 59.44 | 68.53 | 62.79 | 72.03 |
| Tiny module | 21.10 | 27.61 | 22.47 | 29.71 |

Since `acb3890` the core has grown by **9,425 bytes (+2.73%)** and
**1,506 lines** under `meta/` and `schwa/`. The two 61-pair runs gave
self-build median changes of +4.76% and +6.64%, Tailwind +4.86% and
+3.39%, and the tiny module +0.73% and +0.61%. Neither review threshold
was reached. Per-phase timing, peak arena use and agent repair rates
were not measured.

## M3B. Source selection and branch checking

Commit `c1a7bae` makes ordinary branch checking universal. No header
enables or disables it. The `(checked)` spelling is reserved for M4.
The [language guide](schwa-manual/language.md#selecting-source) gives
the source rules and migration examples.

- `if`, `case`, `and` and `or` check source that a constant would have
  hidden. `br_if` resolves a label even for a false test. Short-circuit
  evaluation and constant folding still remove code at build time.
- `static-if` and `static-case` expand only the chosen arm. A false
  `static-br_if` skips label lookup and returns its carried values.
  Both outcomes check and evaluate the values in order. `static-when`
  is a prelude macro for a group of statements.
- `S3001` rejects runtime values in static decisions, including inline
  parameters and addresses, even after layout. A type query examines a
  form in isolation. Target queries allow CPU, shader, threading and
  instrumentation code to be selected explicitly.
- All arms see the same expected type. At the join a literal can fit a
  typed peer on either side. The old rule that passed the first arm's
  type down into the second is gone. An inner choice of two literals
  can need an annotation. A value choice keeps its joined type even
  when its selected arm jumps. A statement that must jump still has
  no continuation, as in `(while 1 ...)`.
- An erased arm costs expansion work and can report errors. Its
  temporary locals, references, jumps, proof uses, writes, function
  table entries and static layout do not reach the program. Layout
  rollback nests inside an existing session transaction.

### Verification

- The [selection suite](tests/selection.mjs) runs the same inputs on
  both compilers. It compares entire binaries to hand-erased controls
  and executes the results for order, type symmetry and literal versus
  machine division. It also runs with the memory-checked compiler.
- The compiler built with the earlier prelude rebuilt the final
  compiler byte for byte. Both self-builds matched Chez, including the
  separate high-memory check. The suite passed 37 fixtures, 50 common
  programs and 13 self-host-only programs. All 400 meta checks, 142
  unit tests in both modes, 22 expansion cases and cancellation passed.
- Both compilers agreed on 603 diagnostic cases. All 70 header tests
  passed. The memory-checked compiler matched 98 modules and all 673
  diagnostic and header cases, and handled 240 malformed inputs.
- [Session tests](tests/again.schwa) exercise a failed ordinary edit,
  a failed static edit and a changed static key. Both sessions kept
  the earlier definition after failure and rebuilt it after the key
  changed. Reloads, threaded sessions and forced sweeps passed.
- All 13 benchmark modules and 37 fixtures kept their M3A bytes. Of 63
  other programs, 59 matched. Console (+2,744 bytes) and desktop core
  (+2,473) include compiler code. The unit suite (+357) added tests,
  and a simpler assertion reduced the heap checks by 9 bytes.
- Combined WGSL and SPIR-V builds of Starlings and Tailwind matched
  M3A byte for byte. All 75 SPIR-V shaders passed `spirv-val`. The MSL
  output checks, 92 shader cases, flock, sky and flight clock passed.
  Metal and Tint were unavailable.

### Compiler growth

Against `c46dc33` the compiler grew from **351,793 to 354,605 bytes**
(+2,812 bytes, +0.80%). The REPL grew from 301,628 to 304,103 bytes.
Changes to `meta/` and `schwa/` added 538 lines and removed 202,
a net **+336 lines**.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Compiler | 169.77 → 166.81 | −1.74% | +0.58% | 234.15 → 240.97 |
| Tailwind | 61.20 → 61.97 | +1.27% | +1.14% | 68.11 → 67.47 |
| Tiny module | 20.97 → 21.00 | +0.17% | +0.17% | 22.73 → 23.05 |

[Compiler-growth](tools/compiler-growth.mjs) used Node 26.14.0 on CPU 3
of a Threadripper PRO 9965WX. Each run alternated 61 pairs after three
warmups. Each build includes fresh process startup. Other suites ran
on separate cores. The repeat measured 144.90 → 145.74 ms for a
self-build. The opposite signs and higher first-run p95 give little
evidence of a consistent change in self-build time.

With 31 pairs, `--inline` kept the same bytes for both inputs. The
nested case took 55.94 → 56.02 ms and the wide case 24.23 → 24.41 ms.
Chez bootstrap took 674.87 → 673.20 ms (−0.25%) over 15 alternating
pairs after two warmups.

To measure the extra checking, a function repeated
`(set! x (if 1 (+ x 1) (+ x k)))` 2,000 times, with two i32 parameters.
M3A took 32.99 ms. M3B took 34.05 ms with `if`, 32.15 ms with
`static-if` and 30.35 ms with just `(+ x 1)` as the right-hand side.
All four emitted the same **10,065 bytes**. These are medians of 31
runs on CPU 4 after three warmups, reversing order each time.

A warm [session](tools/session.mjs) redefined the counted-loop function
from [forever](tests/forever.mjs) in 101 alternating batches of 50 edits
after 20 warmup batches on CPU 4. Median microseconds per edit were
12.02 → 11.37 and 11.35 → 11.56 on repeat. These measure compiler
responses only. Build phase timings, peak arena use and agent repair
rates were not measured.

Since `acb3890` the core has grown by **9,425 bytes (+2.73%)** and
**1,259 lines**. Two separate 61-pair runs measured self-build median
changes of +6.18% and +6.04%, Tailwind +3.98% and +3.82%, and the tiny
module +1.46% and +0.83%. These stay under the review thresholds of
5% core growth and a repeated 10% rise in median build time.

## M3A. Presence across loop turns

Commit `e0f7df7` completes local presence tracking in both compilers.
[Testing before a loop](schwa-manual/places.md#testing-before-a-loop)
shows how a single guard covers every turn and the final load.

- Keep the entry proof for a local unless the expanded loop assigns
  that binding anywhere. This includes writes in nested loops, macros
  and jumps. An assignment through the address leaves the proof intact.
- Expand the loop once. Each incoming proof depends on the original
  test and on the absence of a write. All copies, even those saved on
  early exits, share that dependency. Only an operation that requires
  a non-null value marks it used. A write checks for a prior use and
  a use checks for a prior write, in either order of discovery.
- A join depends on both paths. Each shared proof is marked at most
  once. Schwa walks the graph with an explicit work list. A fresh test
  inside the loop starts a separate proof. Equality, truth tests and
  nullable arguments do not consume an incoming proof.

This is conservative even for a write followed by an immediate exit.
Catch entries still drop all proofs. This change covers local presence.
Bounds and variant facts depend on M4 and M5 respectively.

### Verification

- The [presence suite](tests/presence.mjs) covers 33 guarded functions
  and 35 rejected reads, also with the memory-checked compiler. It
  executes the guarded code and compares whole modules with explicit
  `sure` controls. One test shares proofs across 32 successive joins.
- Removed seven `sure` assertions in `let-borrows?` and `borrowed-set!`.
  Restoring them and building with `0e7cf86` produced the same compiler.
  The new [unit case](tests/units.schwa) also matched its explicit
  control. [Diagnostics](tests/mistakes.txt) cover a later write and a
  saved exit invalidated by a write on a previous turn.
- Both bootstrap generations match Chez byte for byte. The compiler
  suite passed 37 fixtures and 50 common programs, with 13 programs
  specific to the self-hosted compiler. The high-memory build, 398
  meta checks, 141 unit tests in each mode, 22 expansion cases,
  cancellation, session redefinitions and forced sweeps passed.
- The memory-checked compiler matched 98 modules and 667 diagnostic
  cases and handled 240 malformed inputs without a crash.
- Against `0e7cf86` all 13 benchmarks, all 37 fixtures and 60 of 63
  programs kept their bytes. The console (+715 bytes) and desktop core
  (+600) include compiler code. The unit suite (+381) has a new test.

### Compiler growth

Against `0e7cf86` the compiler grew from **351,159 to 351,793 bytes**
(+634 bytes, +0.18%). The REPL grew from 301,037 to 301,628 bytes.
The changes to `meta/` and `schwa/` added 155 lines and removed 54,
a net **+101 lines**.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Compiler | 162.05 → 163.01 | +0.60% | +0.57% | 217.19 → 216.46 |
| Tailwind | 58.37 → 58.10 | −0.46% | +0.24% | 62.77 → 61.64 |
| Tiny module | 20.27 → 20.31 | +0.22% | −0.15% | 21.57 → 22.08 |

[Compiler-growth](tools/compiler-growth.mjs) ran twice with 61
alternating pairs after three warmups on CPU 3 of the Threadripper
PRO 9965WX with Node 26.14.0. The repeat measured 148.44 → 149.29 ms
for the compiler. Both runs show a sub-millisecond median increase.
Other tests ran on separate cores. Measurements include startup.
Phase timings, peak arena use and hot edits were not measured.

The 31-pair `--inline` run kept both outputs identical in size.
The nested case took 58.65 → 58.69 ms and the wide case 26.29 →
26.07 ms. Building the compiler with Chez took 655.91 → 663.75 ms
(+1.20%) over 15 alternating pairs after two warmups.

A separate stress test repeated the following loop 2,000 times after
one guard, with `sum` initially zero, `p` a nullable place of an i32
and `k` an i32 parameter.

```scheme
(loop top (inc! sum (^ p)) (when k (br top k 0)))
```

All three builds emitted the same 48,078 bytes. With `(^ (sure p))`
the old and new compilers took 39.81 and 39.06 ms. With the inferred
proof the new compiler took 38.80 ms. Those are medians of 31 runs
on CPU 4, reversing order each time after three warmups.

Since `acb3890` the compiler has grown by **6,613 bytes (+1.92%)**
and **923 lines**. A separate 61-pair run measured +5.44% for the
self-build, +2.40% for Tailwind and +0.04% for the tiny module.
These remain below the 5% size and repeated 10% time review thresholds.

## M3A. Presence after a local guard

Commit `b1b1d97` starts M3 in both compilers. In this function the
only way to reach the load is to pass the test on the same value of `p`.

```scheme
(func (read [p (@? i32)]) -> i32
  (unless p (unreachable))
  (^ p))
```

This emits the same bytes as writing `(^ (sure p))`. Locals and
parameters retain their declared types. A proof applies to one read
where a non-null place is needed, including loads, fields, stores,
arithmetic and arguments. It does not change an inferred `let` type
or the answer to `type-is?`. See
[testing a local](schwa-manual/places.md#testing-a-local).

### What the compiler keeps

- The M1 binding is the identity. A nullable write creates a new
  version after the right-hand side runs. This includes `local.tee`,
  multi-value assignments and macro-generated writes. An alias
  introduced by a macro resolves to the same binding. A `let` copy
  has a different identity even when the compiler shares its storage.
- Each path holds a persistent list of changed bindings, versions and
  source tests. Restoring a list head restores the whole path. Schwa
  keeps entries in descending scope depth so leaving a scope drops
  its prefix. An intersection reuses the common suffix. A join of
  separately proved versions retains both origins.
- `if`, `cond`, `not`, `and`, `or` and comparisons with `none` propagate
  facts along the appropriate edges. A folded test keeps its selected
  edge. A `never` arm contributes no normal predecessor. Named exits
  contribute the state at the jump. `select` evaluates both arms.
- `br_if` now expands its carried values before the condition, even
  for a constant false test. `array.copy` expands the destination
  index before the source array. Both changes put assignments in
  execution order. Discarded type queries cannot supply facts or
  jump edges to the surrounding code. An inline retry starts fresh.
- The first implementation cleared all incoming proofs at loop heads
  and catch entries. Commit `e0f7df7` subsequently preserved proofs
  for loop-invariant locals. Calls preserve the caller's local facts.
  Globals and field reads never acquire reusable facts.

The expander itself dropped 21 `sure` assertions. Compiling a control
copy with all 21 restored produced the identical compiler binary.
Rebuild this revision from Chez or with a compiler supporting M3A.
Mutable compiler globals such as `c-atoms` still need an initialized
context. No global assumption was added.

### M3A verification

- [Presence tests](tests/presence.mjs) compare 28 guarded functions
  with explicit assertions, compare the complete Wasm from both
  compilers, and execute the results with zero and nonzero inputs.
  Both compilers must reject 29 unsafe reads. The same suite ran
  with the memory-checked compiler.
- The compiler bootstraps byte for byte. The standard suite includes
  the high-memory build, 398 meta checks, 140 unit tests in both
  modes, 22 expansion cases and the cancellation tests.
- The memory-checked compiler reproduced 98 modules and 665 diagnostic
  cases and survived 240 malformed inputs. Session tests covered
  redefinitions, 2,500 steps and forced memory sweeps.
- Against M2, all 13 benchmarks, 37 compiler fixtures and 61 of 63
  programs kept their bytes. The console grew by 2,607 bytes and the
  desktop core by 2,346. Both include compiler code.

### M3A measurements

Against `20ed168` the compiler grew from **348,657 to 351,159 bytes**
(+2,502 bytes, +0.72%). The REPL grew from 298,681 to 301,037 bytes.
Across `meta/` and `schwa/` the diff is +599 and −160 lines, a net
**+439 lines**. The total since `acb3890` is **+5,979 bytes (+1.73%)**
and **+822 lines**.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Compiler | 140.65 → 142.79 | +1.52% | +2.08% | 166.58 → 169.73 |
| Tailwind | 59.06 → 59.80 | +1.25% | +0.64% | 68.20 → 71.20 |
| Tiny module | 20.94 → 20.76 | −0.86% | −0.49% | 23.62 → 22.61 |

Each run used 61 alternating pairs after three warmups with Node
26.14.0 on CPU 3 of the Threadripper PRO 9965WX. Repeat with
[compiler-growth](tools/compiler-growth.mjs) as below, substituting
`20ed168` for the baseline. Other test jobs ran on separate cores.
The second run measured 147.83 → 150.91 ms for the compiler. Both
runs show a small self-build cost. Whole-build times include startup.
No phase timing or peak arena use was measured.

In 31 paired runs with `--inline` the 72-level example took
53.58 → 54.54 ms (+1.80%) and the wide example 22.20 → 21.75 ms
(−2.02%). Both examples kept their sizes and results. Building the
compiler with Chez took 643.97 → 646.24 ms (+0.35%) in 15 alternating
pairs after two warmups on CPU 3.

A separate 61-pair comparison with `acb3890` measured +4.88% for the
self-build, +2.51% for Tailwind and +0.37% for the tiny module. Growth
stays below the 5% size and repeated 10% time review thresholds.

## M2. Expansion budgets and cancellation

Commit `29e323e` completes the expansion work for M2 in both compilers.
See [expansion limits](schwa-manual/language.md#expansion-limits) for
the counting rules and an example. An exhausted budget or a cancellation
ends expansion. Neither is eligible for an initializer retry, ordinary
error recovery or skipping a function while importing a library. The
compiler never emits a shortened body. Earlier session definitions survive.

### Choosing the limits

A disposable build logged the difference between each allowance and
its remaining count at the end of expansion. The table gives counts
for three of 115 modules, including the maximum in each column. The
corpus covered the compiler, REPL, 63 programs, 37 compiler fixtures
and 13 benchmarks. The released counters do no logging.

| Input | Macro | Unroll | Inline | Expression visits |
|---|---:|---:|---:|---:|
| Per build | 1,048,576 | 262,144 | 32,768 | 2,097,152 |
| Compiler | 502,517 | 775 | 14,155 | 208,350 |
| Console | 564,689 | 775 | 15,796 | 248,375 |
| Tailwind | 50,275 | 7,419 | 651 | 45,156 |

The console used 54% of the macro allowance and 48% of the inline
allowance. Review those first as the compiler grows. Counts include
retries and imported code, so moving a helper into a library does not
reset them. A new session statement gets a new budget. A shared tree
can be cheap to construct and still expensive to fold. Counting visits
catches that case even when the final expression is a single constant.

The old expression macro depth of 1,000 could exhaust the Wasm stack
before reporting an error for a recursive macro containing an `if`.
The limit is now 200 active uses everywhere, including definitions
and macros used as places. Inline calls have their own depth of 128.
The limit of 4,096 turns in one `unroll` now handles spans across the
signed i64 extrema without wrapping a large forward span past the check.

### Embedding and interruption

`schwac.wasm` and `repl.wasm` now import `compiler.cancelled() -> i32`.
Supply a synchronous, non-reentrant function returning zero to continue
or nonzero to stop. The Node host defaults to zero. An embedding can
read a shared stop flag, for example with `nodeInstance` from
[host/node/node.mjs](host/node/node.mjs).

```js
const cancelled = () => Atomics.load(stop, 0)
const compiler = nodeInstance(module, [input, output], undefined, {
  compiler: { cancelled }
})
```

[schwaSession](tools/session.mjs) accepts this predicate as its fourth
argument. The self-hosted terminal uses the same shared word for
expansion and execution. A Schwa embedding can implement the
`expansion-cancelled?` hook in `(schwa defs)`. A Chez host can bind the
`expansion-cancelled?` parameter to a zero-argument predicate. The
`--chez` terminal has no new key handler. The C host returns zero and
keeps the usual process-level interrupt.

Polling happens on the first charge and every 256 charge calls after
that. One call can charge a batch, such as storage for repetitions.
This gives no wall-clock deadline and does not cover every build phase.
Cancelling expansion discards the unfinished edit. A stop during
execution leaves effects already performed by the running program.

### M2 measurements

Against `8b7b4ab`, `schwac.wasm` grew from **347,618 to 348,657 bytes**
(+1,039, +0.30%). The REPL grew from 297,387 to 298,681 bytes. Across
`meta/` and `schwa/` the change was +470 lines and −196, a net **+274**.
Since `acb3890` the total is **+3,477 bytes (+1.01%)** and **+383 lines**.

| Input | Median ms, old → new | Change | Repeat | p95 ms, old → new |
|---|---:|---:|---:|---:|
| Compiler | 136.99 → 139.65 | +1.94% | +3.34% | 141.71 → 144.90 |
| Tailwind | 55.07 → 55.51 | +0.81% | +2.32% | 57.08 → 58.30 |
| Tiny module | 21.04 → 20.97 | −0.33% | −0.77% | 22.64 → 22.20 |

Both runs used [compiler-growth](tools/compiler-growth.mjs), Node
26.14.0, CPU 3 on a Threadripper PRO 9965WX, three warmups and 61
alternating pairs. Repeat with the method below and `8b7b4ab` as the
baseline. The self-build ran slower in both runs. A separate comparison
with `acb3890` gave median changes of +3.92%, +2.06% and −0.45%. Growth
remains below the 5% size and repeated 10% time review thresholds.
These are whole builds. Peak arena use and phase times remain unmeasured.

With `--inline`, 31 pairs gave 53.44 → 54.18 ms (+1.40%) for the 72-level
case and 23.68 → 23.15 ms (−2.24%) for 43 constants. Both kept their
bytes and results. All 13 benchmark modules and 61 of 63 programs were
byte-identical to M1. The two programs embedding compiler code grew by
1,120 bytes (console) and 1,250 bytes (desktop core). The review's
446-byte recurrence module kept its bytes too.

### A full-length unroll and the Chez printer

A legal 4,096-turn sum exposed a separate cost in the bootstrap compiler.
The WAT printer flattened every subtree to decide whether it fit on one
line. M1 timed out after 140 seconds. Commit `85116ab` stops at the
margin and caps padding at 78 spaces. The sum took 0.36 seconds, used
1.76 MB of WAT and produced the same 24,586 Wasm bytes as Schwa. The
compiler's own WAT changed only in indentation. In 15 alternating pairs
on CPU 3 after two warmups, the Chez median for building the compiler
fell from 825.09 to 661.09 ms (−19.88%) against `8b7b4ab`.

### M2 verification

- [Expansion tests](tests/expansion.mjs) cover 22 cases in both
  compilers, including every index of the 4,096-turn loop, the sum
  8,390,656, exact and exceeded limits, i64 extremes, duplication,
  deep chains, diagnostics and stale output. A one-shot cancellation
  during a file build leaves no Wasm.
- [Session tests](tests/cancel.mjs) stop a redefinition and interrupt
  the second of two library imports. Retrying produces the same bytes
  and addresses as a fresh session. The terminal worker also sees a
  stop through shared memory. The 2,500-step session and forced sweep
  tests passed.
- Bootstrap, high-memory bootstrap, 398 meta checks, 140 unit tests in
  both modes, 73,522 dynamic and 4,840 constant range cases passed.
  The compilers agreed on 37 fixtures and 50 shared programs.
- The shader checks validated 75 SPIR-V outputs and checked the
  structure of 75 Metal outputs. No hardware execution, Metal compiler
  or native `wasm2c` build was tested. A checked shader's dynamic
  zero-stride policy remains a separate target-specific decision.


## M1. Logical binding identities and snapshots

Commit `0037b4d` goes directly to the value-binding rule in the design.
Both compilers apply it to all Schwa code. The interim restriction on
writes through aliases and the proposed warning period are retired.

```scheme
(when-some (here cursor)
  (set! cursor (node.next here))
  (visit here))
```

`visit` receives the old node, including when `cursor` just became
`none`. The same rule covers `if-some`, `if-is`, named `case-is` arms
and the walks made from them. The original review's `classify` now
returns **1** when `x` moves from an `fn` to a `gvar`. Both `y` and
`z` still name the tested address. Assigning to either is an error.

### Migration

- Use the new name for reads that need the narrower type. The source
  keeps its declared type. If the code needs its new value, test it
  again. With `(when-some (x x) ...)` the inner `x` shadows the source.
- To advance the outer cursor, assign it directly in the match body.
  To advance a private copy, use `(let ([scan (@? node) here])
  ...)`. A `let` binding can change even if its initial value is a
  read-only match.
- Remove any `begin` added to force a copy. The prelude no longer
  needs this trick in `while-some` or `while-is`. See the [place
  guide](schwa-manual/places.md) for stepped walks and loop jumps.
- A snapshot preserves an address. The object can still change through
  it or another pointer. Preventing invalid tags and use after free
  requires additional rules for construction and lifetime.

### Identity and cost

Each resolved binding has a unique identity for its lifetime. Schwa
uses the address of its existing binding record and Chez compares
binding objects by identity. This avoids another ID table. Two bindings
can share a Wasm local without sharing write permissions. Shadowing,
inline parameters and each named arm introduce fresh bindings.

`check-write!` checks the destination before a store can disappear.
It handles read-only matches and counters, including multi-value
assignment, `local.tee`, updates and macro expansions. A jump resolves
its target at the loop head and evaluates its value in the inner scope.
The old search for narrower names sharing a local is gone.

A direct local read carries its binding through expansion. If the
source can change, both compilers examine the emitted instruction order
for a later read of the snapshot. They consider the two arms of an `if`
separately, join the results and allow for another turn of a loop.
A required copy can combine with the test as `local.tee`. A computed
place is evaluated once. This analysis can still keep a conservative
copy, for example when it cannot rule out a loop back edge.

### M1 measurements

Against `495043f` the compiler grew from **347,428 to 347,618 bytes**
(+190 bytes, +0.055%). The two compiler sources and prelude added 425
lines and removed 443, a net reduction of **18 lines**. Since `acb3890`
the total change is **+2,438 bytes (+0.71%)** and **+109 source lines**.

| Input | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|
| Compiler | 133.78 → 136.21 | +1.81% | 139.16 → 140.58 |
| Tailwind | 57.30 → 57.00 | −0.52% | 59.74 → 59.86 |
| Tiny module | 20.83 → 20.88 | +0.20% | 22.42 → 22.78 |

Each row covers 61 alternating pairs on CPU 3 using the method below.
Repeat with `495043f` in the baseline checkout. A second run measured
129.81 → 131.37 ms (+1.21%) for the compiler, +0.21% for Tailwind and
+0.30% for the tiny module. The compiler median rose modestly in both
runs. A separate 61-pair comparison with `acb3890` gave +1.80%, +0.34%
and −1.23%, respectively. These are end-to-end build times. Per-phase
time, peak arena use and edit latency remain unmeasured.

In 31 paired runs with `--inline` the 72-level case took 54.17 → 54.61
ms (+0.82%) and the wide case 24.35 → 24.05 ms (−1.23%). Both modules
kept their bytes and results. The earlier cost of retrying inline
expansion remains a separate issue.

### M1 verification

- The [byte comparisons](tests/compile/borrowed.schwa) now cover 32
  hand-written Schwa pairs, including six new pairs for snapshots.
  The constant suite covers 22 more. The review's tuned recurrence
  and rotated sum still match their 42-byte and 49-byte WAT controls.
  These comparisons establish parity for the tested bodies.
- All 13 benchmark modules were byte-identical to `495043f`. Of 63
  top-level programs, 58 were identical. The only changes in `numbers`
  and `kept-strings` were local indices. The unit tests grew by 632
  bytes. The console and desktop core embed the compiler and grew by
  215 and 193 bytes, respectively.
- Both compilers produced identical modules for 37 fixtures, 50 shared
  programs and four checked builds. Thirteen programs require the
  self-hosted compiler. Repeated self-builds and a heap above 2 GiB
  passed. All 391 meta checks and 140 units in each build mode passed.
- Both compilers agreed on 595 diagnostic cases and 70 header cases.
  The header fixture update in `a0e237a` also matches `495043f`.
  Both REPL transcripts matched and all 35 redefinition checks passed
  in each REPL. A memory-checked compiler agreed on 98 programs and
  the 665 diagnostic cases, and handled 240 malformed inputs.
- `node tests/narrowing.mjs out/schwac.wasm 400` checked 6,800 generated
  functions, including 1,452 expected rejections, 1,670,447 typed reads
  and 48,082 checks of the exact address. All 50 sampled dual builds
  matched byte for byte. The borrowing tests exercised 342,600 calls.
- All 75 SPIR-V outputs passed `spirv-val`. The 75 Metal sources passed
  structural checks. No Metal compiler or physical GPU was exercised.

## Resolved writes in inline calls

Commit `ec1fb34` removes `sets-in`, its separate macro traversal, and the
31-bit mask that limited which arguments the compiler could fold.
There is no new syntax.

```scheme
(func inline (shadow [n i32] [v i32]) -> i32
  (+ (* n n) (let ([n v]) (inc! n) n)))

(func (shadowed [v i32]) -> i32 (shadow 7 v))
```

Only the inner `n` changes. The outer product becomes `49`. A value
passed to a block exit is also a read. A jump that assigns a loop
variable is a write to the binding at the loop head. Resolving the
destination once handles all three cases, including macro expansions.

A second problem affected safety. An earlier call could mark a parameter
as mutable for every later call. The compiler would then accept a known
zero step and the program could trap. In this example, reversing the two
calls used to change whether compilation succeeded.

```scheme
(macro (itself x) x)
(func inline (walk [s i32] [m i32])
  (when m (set! (itself s) 1))
  (for (i 0 1 s) (nop)))
(func (f) (walk 1 1) (walk 0 0))
```

Both orders now diagnose `(walk 0 0)`. The other call can change its
own step without changing the caller's value.

### Why a retry remains

A write to a constant parameter can invalidate arithmetic or a branch
choice that the compiler already made. The compiler gives that parameter
a private local and expands the body again. Each retry removes one
constant from consideration in that call. This bounds retries per call
by the number of constant parameters. It does not bound the total cost
of nested calls.

The compilers remember only writes they actually encountered. They
match the function, concrete parameter types, constant positions and
values. Recursive calls can stay as calls and change which branches
fold. Chez matches the caller stack. Schwa checks the callers that
could affect the inlining decisions leading to a write. A hash selects
candidates and every match is checked. Each REPL statement starts
fresh. All of this happens during compilation.

### Measurements for resolved writes

Against `1429720` the compiler grew from **347,259 to 347,428 bytes**
(+169 bytes, +0.05%). The two compiler source trees added 292 lines and
removed 463, a net reduction of **171 lines**. Since `acb3890` the total
change is **+2,248 bytes (+0.65%)** and **+127 source lines**.

| Input | Median ms, old → new | Change | p95 ms, old → new |
|---|---:|---:|---:|
| Compiler | 141.98 → 141.94 | −0.03% | 147.18 → 148.05 |
| Tailwind | 65.01 → 63.88 | −1.73% | 69.02 → 67.31 |
| Tiny module | 25.03 → 25.10 | +0.27% | 27.03 → 27.18 |

These are 61 alternating pairs on CPU 3 using the method below.
In a separate 61-pair comparison against `acb3890`, the compiler median
went from 135.96 to 135.52 ms, Tailwind from 55.67 to 55.90 ms and the
tiny module from 20.87 to 20.61 ms. Compare within each run. The ordinary
builds show little change. A repeat against the previous commit gave
129.96 → 129.95 ms for self-compilation.

Two generated stress cases exercise dependency checks and repeated
expansion. Each row uses 31 alternating pairs against
`1429720`. The tool also executes each module and checks the answer.

| Inline case | Median ms | Change | Wasm bytes | Result |
|---|---:|---:|---:|---:|
| 72 levels, one write each | 44.92 → 51.54 | +14.74% | 1,992 → 1,976 | 145 |
| 43 constants, 42 writes | 19.16 → 21.68 | +13.18% | 531 → 531 | 903 |

To repeat, use the baseline setup below with `1429720` in place of
`acb3890`. Then run the extra comparison.

```sh
taskset -c 3 node tools/compiler-growth.mjs "$base" 31 --inline
```

These two regressions exceeded the profiling threshold in repeated
runs. Caching by function alone lost diagnostics. Discarding the cache
after each outer call made the 72-level case take roughly 178 ms in
a trial. The next target is to defer folding until the writes are known.
Keep the retry until its replacement passes the order, recursion and
generated-code tests and improves these times.

### Evidence for this change

- [Borrowing tests](tests/compile/borrowed.schwa) compare 26 function
  bodies with hand-written equivalents. [Execution tests](tests/borrowed.mjs)
  independently check the new cases. The constant suite adds 22 pairs.
  The byte comparisons establish the cost of these specific examples.
- Against `1429720` all 13 benchmark modules were byte-identical.
  Of 63 top-level programs, 60 were unchanged. The unit module lost
  11 bytes. Two programs embedding the compiler grew by 186 bytes
  (`apps/console.schwa`) and 190 bytes (`desktop/core.schwa`).
- Both compilers matched all 585 diagnostic cases, including six new
  cases for call order, exposed branches, recursion and hash collisions.
  Both REPL transcripts matched and all 28 redefinition checks passed
  in each implementation.
- The compilation suite passed, including 37 fixtures, 50 shared
  programs, four checked builds, repeated self-hosting and a heap above
  2 GiB. All 140 unit tests passed in both modes. Randomized borrowing
  checks exercised 342,600 calls. The narrowing suite tested 408 functions.
- All 75 SPIR-V outputs passed `spirv-val`. All 75 Metal sources passed
  structural checks. Metal compilation and physical GPU runs remain
  unverified.

## First milestone through `1429720`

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

### First milestone compiler growth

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

### First milestone generated code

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

### First milestone verification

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

## Next retirements

1. **Replace speculative retries.** Measure the cost of keeping resolved
   operations until write information is complete, then folding once.
   Preserve branch diagnostics, argument order, local initialization and
   the byte comparisons above. Retire `known-set` when the replacement
   meets those conditions and improves the stress cases.
2. **Remove redundant assertions.** Use the tool's proof origins to
   identify candidates. Check that each removal preserves all intended
   builds and their output before proposing an edit.

Checked views and lifetime checking across calls remain open.
Single evaluation alone cannot guarantee that an arbitrary delta
leaves a raw allocation alive.
