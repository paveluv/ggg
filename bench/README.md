# schwa against C

Thirteen small programs that only compute, each written twice: in C,
built by `gcc -O3`, and in schwa, written as SCHWA.md says fast schwa
is written. Every way of running each gives the same answer, to the
bit: the integers, and the floats too, since the C does its adds and
multiplies in the same order as the schwa and no multiply-add is
fused. The times are in milliseconds, the least and the middle of 21
runs of each way.

```bash
./build bench              # builds and runs all of them: some minutes
./build bench mat4 fib     # some of them
./build bench --why        # the variants of bench/why/, below
./build bench --quick      # a little of the work, to check the answers
```

`bench/bench.mjs` says the other options. The wasm2c column needs wabt
and SIMDe's headers, where `./build native` finds them (WABT, SIMDE);
without them it is left out.

## What is timed

| name | what it does | what it stresses |
|---|---|---|
| fnv | FNV-1a over 256 KiB, 400 times | a byte, an xor, a multiply |
| xxh | xxHash32 over 256 KiB, 2000 times | four words of a record |
| dot | dot product of 16384 floats | one chain of adds |
| dot4 | the same, four sums | f32x4 loads and adds |
| mat4 | 1024 products of 4x4 matrices | f32x4, a lane made four |
| nbody | five bodies, 2 million steps | f64, records in records |
| sieve | Eratosthenes, below 8 million | a byte, a test and a jump |
| sort | quicksort of a million | jumps, calls, swaps |
| tree | binary tree of 524,288 keys | a walk by places in records |
| fib | Fibonacci of 34 by calls | calls, nothing else |
| smooth-call | smoothstep of 16384 floats | a call each, min and max |
| smooth-inline | the same, `func inline` | min and max of floats |
| smooth4 | the same, four at a time | f32x4 min, max and divide |

Each is a file here, `NAME.schwa`, and one in `c/`: the C of `smooth4`
is `smooth_inline.c`, which gcc makes four at a time where it can.

The ways, each a column:

- **gcc**: the C, `gcc -O3`, for this machine's family (x86-64, SSE2).
- **native**: the C, `gcc -O3 -march=native -ffp-contract=off`: every
  vector this CPU has (AVX-512), and no fused multiply-add.
- **V8**: the schwa's module in Node, warmed until TurboFan, V8's
  compiler that takes care, has made all that runs a lot.
- **Liftoff**: the same in V8's first compiler alone
  (`--liftoff-only`): what a page runs in its first moments.
- **wasm2c**: the same module made C by wabt's wasm2c, and that built
  by `gcc -O3`: what the module's own instructions cost, with no engine.

V8 and wasm2c both guard the module's memory with pages that no one
may touch, so no load or store in any of these is checked by an
instruction: there are no bounds checks in the machine code.

## The machine

AMD Ryzen Threadripper PRO 9965WX (Zen 5, 24 cores, 48 threads), the
governor at `performance`; Linux 6.12 (Debian 13). Node 26.14.0, whose
V8 is 14.6.202.34; gcc 14.2.0; wabt's wasm2c 1.0.42. There is no clang
on the machine, so there is no clang column. `perf` is closed to users
here (`perf_event_paranoid` is 3): the machine code was read, from
`node --print-wasm-code` and `objdump -d`, and not sampled.

When this began, a render of video that was not ours kept 33 threads
busy (a load of 34): every free thread shared its core with a busy one,
and runs of one program differed by half. It ended at 21:29, and the
tables below were made after that, with the load at 1 to 2.

## The times

| | gcc | V8 | V8 / gcc | wasm2c |
|---|---:|---:|---:|---:|
| fnv | 77.4 / 79.2 | 77.4 / 77.6 | 1.00 | 77.3 / 77.5 |
| xxh | 34.3 / 34.4 | 34.5 / 34.6 | 1.01 | 34.5 / 34.6 |
| dot | 24.1 / 24.1 | 24.2 / 24.2 | 1.00 | 24.1 / 24.2 |
| dot4 | 23.9 / 24.0 | 24.2 / 24.3 | 1.01 | 24.3 / 24.3 |
| **mat4** | 9.86 / 10.6 | 15.9 / 16.0 | **1.61** | 11.2 / 12.0 |
| nbody | 69.3 / 69.4 | 71.7 / 71.8 | 1.04 | 73.2 / 73.3 |
| **sieve** | 44.6 / 45.0 | 95.9 / 98.4 | **2.15** | 50.7 / 50.9 |
| sort | 135 / 137 | 143 / 144 | 1.06 | 135 / 137 |
| tree | 248 / 256 | 219 / 223 | 0.88 | 223 / 226 |
| **fib** | 4.61 / 4.93 | 8.53 / 9.21 | **1.85** | 3.65 / 3.87 |
| smooth-call | 115 / 115 | 96.7 / 99.1 | 0.84 | 121 / 122 |
| **smooth-inline** | 78.7 / 78.8 | 96.7 / 99.1 | **1.23** | 121 / 121 |
| smooth4 | 78.8 / 79.0 | 76.7 / 77.0 | 0.97 | 56.1 / 56.3 |

The two other columns:

| | native | Liftoff | Liftoff / gcc |
|---|---:|---:|---:|
| fnv | 77.4 / 77.5 | 78.2 / 78.4 | 1.01 |
| xxh | 34.3 / 34.3 | 153 / 154 | 4.5 |
| dot | 24.8 / 25.9 | 145 / 145 | 6.0 |
| dot4 | 40.2 / 40.2 | 145 / 145 | 6.1 |
| mat4 | 3.48 / 4.71 | 22.4 / 22.6 | 2.3 |
| nbody | 68.7 / 68.8 | 98.5 / 99.3 | 1.42 |
| sieve | 40.2 / 40.4 | 152 / 156 | 3.4 |
| sort | 137 / 138 | 187 / 187 | 1.39 |
| tree | 246 / 253 | 244 / 248 | 0.98 |
| fib | 4.24 / 4.41 | 34.5 / 35.2 | 7.5 |
| smooth-call | 103 / 103 | 779 / 796 | 6.8 |
| smooth-inline | 63.9 / 64.0 | 192 / 198 | 2.4 |
| smooth4 | 63.9 / 64.0 | 80.7 / 81.3 | 1.02 |

So, in V8 once it is warm: seven of the thirteen are within 6% of
gcc's time, smoothstep four at a time a little under it; two are
faster than gcc, by 12% and 16% (the tree, and smoothstep with a call,
which V8 writes out and gcc was told not to); and four lose, by 1.23
to 2.15 times. Liftoff is from gcc's time to 7.5 times it: it keeps
every variable in memory, and is the price of the first moments.
`-march=native` gains where newer instructions help: mat4, four
products at once in 512-bit registers (3.48 against 9.86), and
smoothstep, where one of its `?:` becomes one `vminss` (63.9 against
78.7). It loses dot4 by 1.7, taking the four sums apart into 512-bit
vectors and putting them together again.

## Why each loses, and the variants that showed it

Each variant is in `bench/why/` (C ones in `c/`), says at its top what
it changes, and gives the same answer.

| variant | what changed | V8 | was | gcc |
|---|---|---:|---:|---:|
| mat4-shuffle | lanes by `i8x16.shuffle` | 9.36 | 15.9 | 9.88 |
| sieve-while | the marks by a `while` | 87.7 | 95.9 | 44.5 |
| sieve-split | and the count by sixteens | 45.0 | 95.9 | 44.5 |
| smooth-select | `select` for min and max | 79.3 | 96.7 | 78.9 |
| smooth4-pmin | `f32x4.pmin`, `f32x4.pmax` | 36.1 | 76.7 | 78.8 |
| smooth4-folded | and the width a constant | 30.7 | 76.7 | 78.8 |
| nbody-unrolled | both loops by `unroll` | 71.5 | 71.7 | 69.4 |
| dot4-walk | rows walked by places | 24.2 | 24.2 | 23.9 |
| dot4-offset | addresses in the offsets | 24.2 | 24.2 | 24.0 |
| tree-c32 | the C's links 32 bits | 218 | 219 | 244 |
| tree-huge | the C's in 2 MiB pages | 217 | 219 | 239 |

(The least of 21 runs each; the tree's three were timed together.)

### mat4, 1.61: the compiler's output

`(lanes b 2 2 2 2)` is written as `i8x16.swizzle` of `b` by a
`v128.const` of the lane's bytes. V8 sees that the bytes are constant
and makes it one `pshufb`, but it builds the 16-byte constant again at
every use, in the loop: `movabs`, `vmovq`, `vpunpcklqdq` and then the
`vpshufb`, four instructions for each of the sixteen lanes made four in
a product, where gcc has one `shufps`. The same as `i8x16.shuffle` of
`b` with itself, its lanes written in the instruction
(`why/mat4-shuffle.schwa`), is one `vpshufd`: 9.36 ms, 0.95 of gcc's.
wasm2c's gcc makes the swizzle as cheap as the shuffle (11.2 and
11.3).

The fix: `ex-lanes-of` in `schwa/expand.schwa` (the swizzle it writes,
about line 3010) writes `i8x16.shuffle` of the vector and itself, the
sixteen bytes of the lanes asked. Fewer than four lanes leave the rest
"not said" (SCHWA.md, 7), which are zeros now: a shuffle takes them
from any lane, or from a second operand of zeros. It is the same bytes
of module: two reads of the vector and 18, against one read, 18 of the
constant and 2. A shader reads `lanes` back from the swizzle
(`lanes-of!` in `schwa/shade.schwa`, line 2321, and the check at
1864), so that would read the shuffle. `lanes` is the compiler in
schwa's alone (tests/compile.sh says so), so nothing in `meta/`.

### sieve, 2.15: the compiler's output, and a loop that gcc rewrites

Two causes. First, `(for (j (* i i) size i) ...)`, a `for` whose step
is a variable, asks at every turn whether the step is below 0, to know
which way it goes: `for-as` in `meta/prelude.schwa` (line 55), which
both compilers take, writes `(if (< step 0) (> i end) (< i end))`. V8
does not take that out of the loop: each mark is eleven instructions,
three of them jumps, where gcc's is four. As a `while`
(`why/sieve-while.schwa`), 95.9 becomes 87.7 ms. The fix, in `for-as`,
where the step is not known as the module is built: work out once,
before the loop, `m` = `(shr step 31)`, which is 0 or -1, and
`(bit-xor end m)`, and test `(< (bit-xor i m) (bit-xor end m))`, which
is `i < end` going up and `i > end` going down: one instruction more
than a known step, and no jump. Or two loops, one for each way.

Second, gcc splits the loop where marking ends (at the root), and past
it counts the bytes that are 0 sixteen at a time (`pcmpeqb`). V8 does
neither, and schwa writes what the code says: a byte, a test and a
jump, eight million times. Written so by hand (`why/sieve-split.schwa`:
`i8x16.eq`, `i8x16.bitmask`, `i32.popcnt`), it is 45.0 ms, gcc's time.
That is no fault of the compiler's: it is SCHWA.md's "work four at a
time", for bytes, which come sixteen at a time.

### fib, 1.85: the engine

The module is the least it could be: an `if`, two calls and an add.
V8 writes `fib` into itself five deep, but each call that is left
goes through the module's table of jumps, looks at the stack's limit
as it begins, keeps its values in memory across the call, and reads
the instance again after it. gcc turns one of the two calls into a
loop, and does the same to wasm2c's C of the module, which is faster
than gcc's of the C (3.65 ms). Nothing in schwa would write it better:
code that wants speed here is a loop.

### smooth-inline, 1.23: WebAssembly's min and max, which V8 jumps for

`min` and `max` of floats are `f32.min` and `f32.max`, which give NaN
where either is NaN and tell -0 from +0. V8 writes each as `ucomiss`, a
jump where they are unordered, jumps for above and below, and a test of
the sign where they are equal: three or four jumps, which here depend
on the data (a quarter of the inputs are below 0, a quarter above 1)
and are mispredicted. With a `select` of a compare in each's place,
`(select 0.0 t (< t 0.0))`, which is C's `?:`, V8 has a compare and
one jump for each, as gcc has for the first `?:`, and is gcc's time
(`why/smooth-select.schwa`: 79.3 against 78.9). SCHWA.md said that
`select`, `min` and `max` have no jump: of the WebAssembly that is so,
but not of what V8 makes of them for floats. wasm2c pays for `min` and
`max` too, in C (121).

### smooth4: faster than gcc, and could be faster still

Four at a time, schwa in V8 is gcc's time (76.7 against 78.8; gcc
makes no vectors of `smooth_inline.c`, whose `?:` jumps). What is left
on the table:

- **WebAssembly**: `f32x4.min` and `f32x4.max` keep NaN and -0 as the
  scalar ones do, seven and eight instructions each in V8.
  `f32x4.pmin` and `f32x4.pmax` are what C's `?:` is, one `minps` or
  `maxps` each: 76.7 becomes 36.1 ms (`why/smooth4-pmin.schwa`),
  0.46 of gcc's.
- **The compiler's output**: the width of the step, `(- e1 e0)`, is
  of two constant vectors, and nothing folds it. schwa folds numbers,
  `(- 0.75 0.25)` is `0.5`, but not vectors: `(- (f32x4 0.75) (f32x4
  0.25))` is an `f32x4.sub` of two `v128.const`s; and the inline call
  makes each constant vector a variable of its own (18 bytes, read
  twice). V8 folds no vectors either, so it subtracts and divides at
  every turn. With the width a constant by hand, 36.1 becomes 30.7
  (`why/smooth4-folded.schwa`). The fix: fold an operator of constant
  vectors lane by lane, as of numbers: `binary` and `unary` in
  `meta/ops.ss` send any operand with lanes to an instruction, and the
  folds of `schwa/expand.schwa` (`fold-whole` and the rest, from about
  line 647) are of numbers alone.
- **The engine**: V8 builds each constant vector again at every turn,
  three instructions each, and does not make a division by 0.5 a
  multiply. wasm2c's gcc does both: 18.5 ms for the same module.

The scalar case shows the same, less: schwa writes `(f32.sub 0.75
0.25)` in the inline call (its numbers are not "known as the module
is built", by design: `stays!` in `schwa/expand.schwa`, about line
937), and TurboFan folds it, but Liftoff does not.

### nbody, 1.04, and sort, 1.06: the engine

gcc writes out both loops over the five bodies, ten pairs in a
straight line, and works x and y as a vector of two (46 packed adds,
subtracts and multiplies). V8 keeps the loops, a pair at a time, each
number by itself. Unrolled in schwa (`why/nbody-unrolled.schwa`), V8
is no faster: the square root and the division of each pair are most
of the time either way.

In the sort, wasm2c's gcc is gcc's time, so the module is as good as
the C. V8 works out each element's address apart from its load (the
sum must wrap at 32 bits), reads each element twice in a partition's
scans, and looks for an interruption in every loop.

### tree, 0.88: schwa wins, and why is not found

A node is 12 bytes in WebAssembly's memory and 24 in the C, whose
pointers are 8 bytes, but that is not why: with 32-bit links, its
nodes 12 bytes (`c/tree_index.c`), the C is as slow (244). Nor is it
pages: 10 MiB of the C's 12 MiB of nodes were in pages of 2 MiB, and
with all of them so (`c/tree_huge.c`) the C gains 3% (239). wasm2c's
gcc of the module is fast too (223), so it is something of the shape
of the schwa's code, which was not found. Under the video's load the
win was 0.55: the smaller nodes counted when the cache was shared.

## A core shared with another thread

The first runs, under the video's load, lost on xxh (1.37) and dot4
(1.19), which are even on an idle machine. On a core that another
thread shares, an instruction more is a cost, where on a core of its
own it waits on the chain of adds or multiplies anyway. Measured: each
on CPU 5, with a sort of ours on CPU 29, its other thread.

| | gcc | V8 | V8 / gcc | idle |
|---|---:|---:|---:|---:|
| fnv | 77.5 | 78.0 | 1.01 | 1.00 |
| xxh | 38.8 | 40.8 | 1.05 | 1.01 |
| dot | 24.2 | 24.2 | 1.00 | 1.00 |
| dot4 | 24.3 | 28.6 | 1.17 | 1.01 |
| dot4-walk | 24.3 | 24.7 | 1.02 | 1.01 |
| dot4-offset | 24.4 | 24.9 | 1.02 | 1.01 |
| sort | 157 | 165 | 1.05 | 1.05 |

dot4 is the compiler's output: `(f32x4.load (+ ((@ f32x4) xs) j))` is a
load of `(i32.add 16 (i32.shl j 4))`, the buffer's address added to the
count shifted, for each load, which V8 must do as written, the sum
wrapping at 32 bits: four instructions for the two addresses. With the
address in the load's offset (`v128.load offset=16`,
`why/dot4-offset.schwa`, written by hand of the two addresses) one shift
serves both loads, two instructions, and the loss is gone; so it is
walking by places (`why/dot4-walk.schwa`). The module is 5 bytes less,
too. The fix: where
a load's or a store's address is a constant added to something, the
constant goes into the offset, as a field's distance already does
(`ex-field` in `schwa/expand.schwa`, about line 3170; `record-at` and
`memarg-offset` in `meta/schwa.ss`, line 7038). It means what it did,
but for a sum past 4 GiB, which would trap where it had wrapped, as a
field's does now. xxh's 5% is V8's: it loads each word with an
instruction of its own, where gcc's multiply reads memory itself.

## What SCHWA.md said, held to these

- "`select`, `min`, `max`, `abs` have no jump": not `select`, `min`
  and `max` of floats in V8, above; written into SCHWA.md with the
  numbers.
- "V8 writes small functions out itself": so it does; smooth-call is
  the time of smooth-inline in V8, and faster than gcc's C with the
  call kept (0.84).
- "Work four at a time": smooth4 against smooth-inline, 1.26 times as
  fast with `min` and `max`, 2.7 with `pmin` and `pmax`; and bytes
  sixteen at a time, the sieve.
- "Constants are free": of numbers; not of vectors, above.
- "A layout's field is a load with an offset", "a field of a record in
  a record is one load": so they are, in xxh and nbody; and they are
  how far a walk by places goes before a buffer's address is a cost.
