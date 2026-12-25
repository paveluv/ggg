# schwa against C

Thirteen small programs that only compute, each written twice: in C,
built by `gcc -O3`, and in schwa, written as the manual says fast schwa
is written (`schwa-manual/fast-cpu.md`). Every way of running each gives
the same answer, to the bit: the integers, and the floats too, since the
C does its adds and multiplies in the same order as the schwa and no
multiply-add is fused. The times are in milliseconds, the least and the
middle of 15 runs of each way.

```bash
./build bench              # builds and runs all of them: some minutes
./build bench mat4 fib     # some of them
./build bench --why        # the variants of bench/why/, below
./build bench --quick      # a little of the work, to check the answers
```

`bench/bench.mjs` says the other options. The wasm2c column needs wabt
and SIMDe's headers, where `./build native` finds them (WABT, SIMDE);
without them it is left out.

Three of the four causes that were the compiler's are mended (below,
"The fixes"); the tables are of the compiler as it is now, with V8's
time before the fixes beside it.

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

Jobs that were not ours kept 32 or 33 threads busy (a load of 34) at
times, on 2026-12-10 and again on the 11th: every free thread shared its
core with a busy one, and runs of one program differed by half. The
tables were made with the load at 1 to 2: the first ones before the
fixes, on the 10th after 21:29; these on the 11th at 00:37.

## The times

| | gcc | V8 | V8 / gcc | V8 before | wasm2c |
|---|---:|---:|---:|---:|---:|
| fnv | 77.4 / 77.4 | 77.4 / 77.4 | 1.00 | 77.4 | 77.4 / 77.4 |
| xxh | 34.3 / 34.4 | 34.6 / 34.7 | 1.01 | 34.5 | 34.6 / 34.6 |
| dot | 24.1 / 24.1 | 24.2 / 24.2 | 1.00 | 24.2 | 24.1 / 24.2 |
| dot4 | 23.9 / 24.0 | 24.1 / 24.1 | 1.01 | 24.2 | 24.3 / 24.7 |
| mat4 | 10.6 / 10.6 | 9.23 / 9.35 | 0.87 | 15.9 | 11.2 / 12.1 |
| nbody | 69.3 / 69.4 | 71.7 / 71.8 | 1.03 | 71.7 | 73.3 / 73.3 |
| **sieve** | 44.6 / 45.0 | 85.8 / 87.9 | **1.93** | 95.9 | 50.5 / 50.6 |
| sort | 134 / 136 | 143 / 143 | 1.07 | 143 | 135 / 136 |
| tree | 240 / 245 | 215 / 217 | 0.90 | 219 | 219 / 225 |
| **fib** | 4.80 / 4.84 | 8.53 / 9.23 | **1.78** | 8.53 | 3.79 / 4.01 |
| smooth-call | 115 / 116 | 90.7 / 91.2 | 0.79 | 96.7 | 121 / 121 |
| **smooth-inline** | 79.1 / 79.3 | 91.7 / 91.9 | **1.16** | 96.7 | 122 / 122 |
| smooth4 | 79.0 / 79.3 | 75.8 / 76.0 | 0.96 | 76.7 | 56.2 / 56.4 |

gcc's mat4 is 9.86 or 10.6 from one run of the bench to the next, the
15 runs of a bench all one or all the other; against 9.86, V8's is 0.94.

These are after fixes 1 to 3, but for smooth-inline and smooth4, which
fix 4 changed (their constants are worked out now): those two are from
a run after it, on the 11th at 15:39, the load at 2.

The two other columns:

| | native | Liftoff | Liftoff / gcc | Liftoff before |
|---|---:|---:|---:|---:|
| fnv | 77.4 / 77.4 | 77.5 / 77.5 | 1.00 | 78.2 |
| xxh | 34.4 / 34.4 | 153 / 154 | 4.5 | 153 |
| dot | 24.8 / 24.9 | 145 / 145 | 6.0 | 145 |
| dot4 | 40.2 / 40.2 | 145 / 145 | 6.1 | 145 |
| mat4 | 3.65 / 4.70 | 16.5 / 16.7 | 1.56 | 22.4 |
| nbody | 68.7 / 68.8 | 98.3 / 98.5 | 1.42 | 98.5 |
| sieve | 40.1 / 40.3 | 143 / 150 | 3.2 | 152 |
| sort | 136 / 137 | 186 / 187 | 1.39 | 187 |
| tree | 241 / 245 | 241 / 245 | 1.00 | 244 |
| fib | 4.32 / 4.51 | 34.3 / 34.8 | 7.1 | 34.5 |
| smooth-call | 103 / 108 | 790 / 809 | 6.9 | 779 |
| smooth-inline | 64.0 / 64.3 | 176 / 180 | 2.2 | 192 |
| smooth4 | 64.1 / 64.3 | 77.1 / 77.5 | 0.98 | 80.7 |

So, in V8 once it is warm: seven of the thirteen are within 7% of
gcc's time, smoothstep four at a time a little under it; three are
faster than gcc: the tree by 10%, smoothstep with a call by 21% (V8
writes the call out, and gcc was told not to), and the matrices by 6
to 13%; and three lose, by 1.16 to 1.93 times: the sieve, fib and
smoothstep written out. Before the fixes four lost, by 1.23 to 2.15,
and two were faster. Liftoff is from gcc's time to 7.1 times it: it
keeps every variable in memory, and is the price of the first moments.
`-march=native` gains where newer instructions help: mat4, four
products at once in 512-bit registers (3.65 against 10.6), and
smoothstep, where one of its `?:` becomes one `vminss` (63.9 against
78.7). It loses dot4 by 1.7, taking the four sums apart into 512-bit
vectors and putting them together again.

## The fixes

Made on 2026-12-11, in both compilers where both have the form; every
module of the tree is the same in both, and the compiler builds itself
as Chez builds it, and the same again (`tests/compile.sh`).

1. **`(lanes v a b c d)`, four lanes, is an `i8x16.shuffle`** of `v`
   and itself, its sixteen bytes in the instruction (`ex-lanes-of` in
   `schwa/expand.schwa`): one `vpshufd` in V8, where the swizzle by a
   constant was four instructions. mat4 is now the module that
   `why/mat4-shuffle.schwa` was, to the byte: 15.9 ms became 9.23.
   It is the same bytes where `v` is a variable or a number; where `v`
   is worked out it is kept in a variable, two bytes more. Fewer than
   four lanes stay a swizzle: the lanes past them are 0, which code
   counts on (`tests/twin.schwa`), and against a vector of zeros a
   shuffle is four instructions in V8 too. A shader's code keeps the
   swizzle, which `schwa/shade.schwa` reads as the lanes asked. The
   compiler is 137 bytes more; no module of the tree but mat4 has four
   lanes of one vector. `lanes` is the compiler in schwa's alone, so
   nothing in `meta/`. Tested by `tests/lanes.schwa`, of the new
   compiler and of the old.
2. **A `for` whose step is a variable asks its sign once** and tracks
   the distance left. See the [current sieve comparison](../SCHWA-CHANGES.md).
   The earlier experiment below used two copies of the loop body.

   In that experiment, where the step is written out,
   which way is known as the module is built, and there is the one
   loop, as before: the compiler and every module of the tree are the
   same bytes, but the sieve, the one `for` of the tree whose step is
   worked out, 25 bytes more for its body twice. 95.9 ms became 85.8.
   One loop by xor (`why/sieve-xor.schwa`: `m` is the step's sign as
   all ones or 0, and `(< (bit-xor j m) (bit-xor end m))` is the test
   either way) is the same time, 86.8 against 85.8 idle and 92.4 and
   92.4 under a load, and two bytes more than the loop that asked at
   each turn; but a macro cannot tell a step that is written out from
   one that is worked out, and the xor would cost every `for` whose
   step is written out a variable and an instruction. Tested in
   `tests/units.schwa` (`for-by-a-variable`).
3. **A buffer's thing by a count is a load or a store by the count's
   bytes, with the buffer's address in its offset**: `(^ (+ words i))`
   is `(i32.load offset=16 (shl i 2))`, where it was `(i32.load
   (i32.add (i32.const 16) (shl i 2)))`; so is a field of it, `(shot.x
   (+ shots i))`, and so are the atomic instructions
   (`by-offset!` and `offset-base` in `schwa/expand.schwa` and in
   `meta/schwa.ss`). Two loads by one count share its shift. Of the
   buffer's first place only, `(+ words i)` or `(+ i words)`, and not
   in another memory, nor in a shader's code. dot4 on a core that
   another thread shares went from 28.2 ms to 24.9, against gcc's
   24.3; smoothstep, written out or by a call, from 96.7 to 90.8
   idle. Not where the buffer's place is given a name by a `let` first,
   `[x4 ((@ f32x4) xs)]`, which is a variable (a let of a number is
   one): smooth4's loop is so, and is the time it was. The code for it
   is 462 bytes of the compiler, and saves 321 of its own, so the
   compiler is 141 more; the apps and games of the tree are 432 bytes
   less in all (tailwind 139, galaxy 86, fireflies 64, beeps 59, sand
   40, demos 32, starlings 12), and the console 268 more, which carries
   the compiler. Tested by
   `tests/compile/offsets.schwa` and `tests/offsets.mjs`, which hold
   eleven functions to their bytes and run them.

   It changes what one thing means: memory adds the offset to the
   address without going round 32 bits, so a count below 0, which is
   before the buffer, is now past what memory has and stops the
   module, where it read what was before the buffer. Nothing in the
   tree's tests did that.

The compiler is 339,523 bytes before and 339,801 after, 278 more.

4. **A constant of a type is known as the module is built, and so is
   a number given to an inline function whose body never sets the
   parameter** (made on the user's word, in both compilers). An
   operator of two constants, one instruction each that leaves a
   number or a vector, is the constant that its instruction would
   leave (`fold-typed` in `schwa/expand.schwa` and in `meta/ops.ss`):
   an f32's worked out as an f64 and made an f32, which for `+ - * /`
   is what the f32's instruction gives; a vector's lane by lane, of
   `+ - * /` of lanes of 32 or 64 bits and of the operators on bits;
   not where the instruction would trap, nor where a NaN is in it. And
   before the body of an inline call is written out, the compiler reads
   it, its macros written out, for a `set!`, a `local.tee` or a jump
   back to a loop that names a parameter, or for the function's own
   name, which goes round (`params-set`): a number given to a parameter
   that none of those names is known in the body, and so an operator of
   it and another constant is one constant, and an `if` or a `case` of
   it is the branch that it takes. Should the compiler set one that it
   took for unset, it stops, and says so. Not in what must be known
   (`unroll`, `static-assert`): the compiler in schwa expands every
   inline function alone as well, to find its mistakes, and there it
   is given no number. Not what a call leaves, still (`stays!`).

   smooth4's width `(- e1 e0)` is the vector `(f32x4 0.5)` now, and
   smooth-inline's `(f32.sub 0.75 0.25)` is 0.5. `why/smooth4-pmin` is
   now, to the byte, the module that `why/smooth4-folded` is, which
   folded the width by hand. Timed idle, the module before against the
   module after, run by run on one CPU, 40 runs each: smooth4-pmin
   38.7 ms became 32.9, the time of the width folded by hand; smooth4,
   whose `min` and `max` are the most of its time, 82.2 became 81.3;
   smooth-inline is the same in TurboFan, which folded the subtraction
   itself, and 3% less in Liftoff (189 became 184), and smooth4 4% (86.3
   became 82.7). In the tables, smooth4-pmin is 30.6 ms, 0.39 of gcc's.
   A number is counted where it is read after the
   body's constants are worked out, to say whether a variable would be
   fewer bytes: one that two reads folded into one is written out
   once.

   The code is 3,219 bytes of the compiler, and saves 7,046 of its own:
   the compiler is 335,974 bytes, 3,827 less. The tree's modules are
   less too: the sound tests 750 bytes, beeps 308, tailwind 306,
   fireflies 84, galaxy, sand and the shader tests 12 each, starlings
   6; the console, which carries the compiler, 268 more (built
   interruptible, the code is 3,582 there, and saves 3,314). The two
   tests of the engine's instructions on two vectors written out
   (`tests/compile/vectors.schwa`, `tests/units.schwa`) keep them by
   named instructions and variables, beside the same folded. Tested by
   `tests/compile/known.schwa`, 14 functions held to the bytes of the
   same by hand, and `tests/known.mjs`, which holds 3,614 operators of
   two constants, of each type and some vectors, at the edges and at
   random, to what the engine's instructions leave of the same numbers
   in variables: 3,409 are worked out as one constant and 21, which
   trap or meet a NaN, are left to the engine. Broken on purpose
   (`shr-u` taken with a sign), it fails at once.

## Why each loses, and the variants that showed it

Each variant is in `bench/why/` (C ones in `c/`), says at its top what
it changes, and gives the same answer.

| variant | what changed | V8 | the program | gcc |
|---|---|---:|---:|---:|
| mat4-shuffle | lanes by `i8x16.shuffle` | 9.37 | 9.23 | 9.87 |
| sieve-while | the marks by a `while` | 88.2 | 85.8 | 44.6 |
| sieve-xor | one loop either way, by xor | 86.8 | 85.8 | 44.5 |
| sieve-split | and the count by sixteens | 44.4 | 85.8 | 44.5 |
| smooth-select | `select` for min and max | 75.0 | 90.8 | 78.8 |
| smooth4-pmin | `f32x4.pmin`, `f32x4.pmax` | 30.6* | 75.8* | 78.7* |
| smooth4-folded | and the width a constant | 30.8* | 30.6* | 78.9* |
| nbody-unrolled | both loops by `unroll` | 71.5 | 71.7 | 69.4 |
| dot4-walk | rows walked by places | 24.1 | 24.1 | 23.9 |
| dot4-offset | addresses in the offsets | 24.2 | 24.1 | 23.9 |
| tree-c32 | the C's links 32 bits | 215 | 215 | 235 |
| tree-huge | the C's in 2 MiB pages | 216 | 215 | 234 |

The least of 15 runs each, after the fixes; "the program" is the one
the variant changes, as the compiler now builds it. *After fix 4, which
makes smooth4-pmin the bytes of smooth4-folded, on the 11th at 15:39:
there "the program" is smooth4-pmin's time. Before it, smooth4-folded
was 30.7 and smooth4-pmin 36.1, idle, 0.85; and smooth4 76.5.

### mat4, 1.61 before, 0.87 now: the compiler's output (fixed)

`(lanes b 2 2 2 2)` was written as `i8x16.swizzle` of `b` by a
`v128.const` of the lane's bytes. V8 sees that the bytes are constant
and makes it one `pshufb`, but it builds the 16-byte constant again at
every use, in the loop: `movabs`, `vmovq`, `vpunpcklqdq` and then the
`vpshufb`, four instructions for each of the sixteen lanes made four in
a product, where gcc has one `shufps`. The same as `i8x16.shuffle` of
`b` with itself, its lanes written in the instruction
(`why/mat4-shuffle.schwa`), is one `vpshufd`: 9.36 ms then, 0.95 of
gcc's. The compiler writes that now (fix 1). wasm2c's gcc made the
swizzle as cheap as the shuffle (11.2 and 11.3).

### sieve, 2.15 before, 1.93 now: a loop that gcc rewrites

Two causes. First, `(for (j (* i i) size i) ...)`, a `for` whose step
is a variable, asked at every turn whether the step is below 0, to
know which way it goes: `(if (< step 0) (> i end) (< i end))`. V8 did
not take that out of the loop: each mark was eleven instructions,
three of them jumps, where gcc's is four. As a `while`
(`why/sieve-while.schwa`), 95.9 became 87.7 ms. Mended (fix 2): 85.8.

Second, gcc splits the loop where marking ends (at the root), and past
it counts the bytes that are 0 sixteen at a time (`pcmpeqb`). V8 does
neither, and schwa writes what the code says: a byte, a test and a
jump, eight million times. Written so by hand (`why/sieve-split.schwa`:
`i8x16.eq`, `i8x16.bitmask`, `i32.popcnt`), it is 44.4 ms, gcc's time.
That is no fault of the compiler's: it is the manual's "work four at a
time", for bytes, which come sixteen at a time.

### fib, 1.78: the engine

The module is the least it could be: an `if`, two calls and an add.
V8 writes `fib` into itself five deep, but each call that is left
goes through the module's table of jumps, looks at the stack's limit
as it begins, keeps its values in memory across the call, and reads
the instance again after it. gcc turns one of the two calls into a
loop, and does the same to wasm2c's C of the module, which is faster
than gcc's of the C (3.79 ms). Nothing in schwa would write it better:
code that wants speed here is a loop.

### smooth-inline, 1.15: WebAssembly's min and max, which V8 jumps for

`min` and `max` of floats are `f32.min` and `f32.max`, which give NaN
where either is NaN and tell -0 from +0. V8 writes each as `ucomiss`, a
jump where they are unordered, jumps for above and below, and a test of
the sign where they are equal: three or four jumps, which here depend
on the data (a quarter of the inputs are below 0, a quarter above 1)
and are mispredicted. With a `select` of a compare in each's place,
`(select 0.0 t (< t 0.0))`, which is C's `?:`, V8 has a compare and
one jump for each, as gcc has for the first `?:`, and is faster than
gcc (`why/smooth-select.schwa`: 75.0 against 78.8). The manual said that
`select`, `min` and `max` have no jump: of the WebAssembly that is so,
but not of what V8 makes of them for floats. wasm2c pays for `min` and
`max` too, in C (121). Fix 3 took 6% off both, and off the select:
each loop's two buffers are by offsets now (96.7 became 90.8).

### smooth4: faster than gcc, and could be faster still

Four at a time, schwa in V8 is gcc's time (75.8 against 79.0; gcc
makes no vectors of `smooth_inline.c`, whose `?:` jumps). What is left
on the table:

- **WebAssembly**: `f32x4.min` and `f32x4.max` keep NaN and -0 as the
  scalar ones do, seven and eight instructions each in V8.
  `f32x4.pmin` and `f32x4.pmax` are what C's `?:` is, one `minps` or
  `maxps` each: 75.8 becomes 30.6 ms (`why/smooth4-pmin.schwa`),
  0.39 of gcc's; it was 36.2 before fix 4, below.
- **The compiler's output (fixed, fix 4)**: the width of the step,
  `(- e1 e0)`, was of the two constant vectors given to the inline
  function, which it kept in variables of its own: so `f32x4.sub` of
  two variables, which V8, folding no vectors, did at every turn. With
  the width a constant by hand it was 15% less
  (`why/smooth4-folded.schwa`), and the compiler now writes it so:
  `why/smooth4-pmin.schwa` went from 38.7 ms to 32.9, timed against
  each other on one CPU.
- **The engine**: V8 builds each constant vector again at every turn,
  three instructions each, and does not make a division by 0.5 a
  multiply. wasm2c's gcc does both: 18.5 ms for the same module.

The scalar case showed the same, less: schwa wrote `(f32.sub 0.75
0.25)` in the inline call, which TurboFan folds and Liftoff does not;
it is 0.5 now (fix 4).

### nbody, 1.03, and sort, 1.07: the engine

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

### tree, 0.90: schwa wins, and why is not found

A node is 12 bytes in WebAssembly's memory and 24 in the C, whose
pointers are 8 bytes, but that is not why: with 32-bit links, its
nodes 12 bytes (`c/tree_index.c`), the C is as slow (235 against 240
in this run; 244 against 248 in the first). Nor is it pages: 10 MiB
of the C's 12 MiB of nodes were in pages of 2 MiB, and with all of
them so (`c/tree_huge.c`) the C gains 2 to 3%. wasm2c's gcc of the
module is fast too (219), so it is something of the shape of the
schwa's code, which was not found. Under the first load the win was
0.55: the smaller nodes counted when the cache was shared.

## A core shared with another thread

The first runs, under that load, lost on xxh (1.37) and dot4 (1.19),
which are even on an idle machine. On a core that another thread
shares, an instruction more is a cost, where on a core of its own it
waits on the chain of adds or multiplies anyway. Measured: each on
CPU 5, with a sort of ours on CPU 29, its other thread.

| | gcc | V8 | V8 / gcc | idle | V8 before |
|---|---:|---:|---:|---:|---:|
| fnv | 77.5 | 78.0 | 1.01 | 1.00 | 78.0 |
| xxh | 38.8 | 40.7 | 1.05 | 1.01 | 40.7 |
| dot | 24.2 | 24.2 | 1.00 | 1.00 | 24.2 |
| dot4 | 24.3 | 24.9 | 1.02 | 1.01 | 28.2 |
| dot4-walk | 24.3 | 24.6 | 1.01 | 1.01 | 24.7 |
| dot4-offset | 24.4 | 24.9 | 1.02 | 1.01 | 24.9 |
| sort | 157 | 165 | 1.05 | 1.05 | 165 |

(dot4, its variants and xxh were timed again after the fixes, the
module as it was and as it is, run by run, and gcc's dot4; the rest
were not, their modules being the same or their loops unchanged.)

dot4 was the compiler's output: `(f32x4.load (+ ((@ f32x4) xs) j))`
was a load of `(i32.add 16 (i32.shl j 4))`, the buffer's address added
to the count shifted, for each load, which V8 must do as written, the
sum wrapping at 32 bits: four instructions for the two addresses. With
the address in the load's offset (`v128.load offset=16`), one shift
serves both loads, two instructions, and the loss is gone; so it is
walking by places (`why/dot4-walk.schwa`). The compiler writes that now
(fix 3), as `why/dot4-offset.schwa` did by hand; the module is 12 bytes
less. xxh's 5% is V8's: it loads each word with an instruction of its
own, where gcc's multiply reads memory itself.

## What the manual said, held to these

- "`select`, `min`, `max`, `abs` have no jump": not `select`, `min`
  and `max` of floats in V8, above; written into the manual with the
  numbers.
- "V8 writes small functions out itself": so it does; smooth-call is
  the time of smooth-inline in V8, and faster than gcc's C with the
  call kept (0.79).
- "Work four at a time": smooth4 against smooth-inline, 1.21 times as
  fast with `min` and `max`, 3.0 with `pmin` and `pmax`; and bytes
  sixteen at a time, the sieve.
- "Constants are free": of numbers, and since fix 4 of constants of a
  type and vectors too, and of a number given to an inline function
  whose body never sets the parameter. Not of what a call leaves.
- "A layout's field is a load with an offset", "a field of a record in
  a record is one load": so they are, in xxh and nbody; and since fix
  3 a buffer's thing by a count is one too.
