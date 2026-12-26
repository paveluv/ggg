# Fast code on the CPU

What makes code fast in WebAssembly, and what each form costs. For
shaders, see [fast-gpu.md](fast-gpu.md).

Measure before and after: `node tools/bench.mjs out/app.wasm`, also
with `--liftoff-only` and `--no-liftoff`; a change is worth having if
it helps one and hurts none. For a shader, time frames in a real
browser: a headless one draws in software, which says nothing of a
GPU. Each trick below says whether it was measured.

## Measured

- **`func inline` for a helper that one loop uses; a plain function
  for what many call.** V8 writes small functions out itself, and a
  function that `inline` made too big is then called instead. An
  inlined helper in a function that every polygon calls made a frame
  of Fireflies 15% slower in V8; as a function again it was as fast as
  before, and 15% faster in the engines that write nothing out
  (`tools/bench.mjs`). `(inline f x)` and `(call f x)` decide at one
  call.
- **No call in a hot loop, not even one never made.** V8 stores what
  the loop carries (a sum, say) and loads it again at every turn where
  the loop has a call in it anywhere, on a path taken or not. A loop
  of what is quick, left by a `br` for the rare case, which a loop
  around it does with its calls and comes back, keeps it in a register:
  `chars-width` (`ggg/gfx.schwa`) went from 2.2 to 0.5 ns a character
  with `--no-liftoff`, and from 3.9 to 2.2 with `--liftoff-only`.
  Branch hints, which schwa has not (`WEBASSEMBLY.md`), are the other
  way to say which path is rare.
- **Work four at a time.** `sin4`, four sines as one vector, is 2.4
  times as fast a sine as `sin`. Lay floats in rows (`rows`), load
  with `f32x4.load`, and use masks and `v128.bitselect` for `if`.
- **f64s two at a time, and a sine with its cosine.** `exp-f64x2` is 1.7
  times as fast an exp as `exp-f64`, and `sin-cos-f64x2` 1.4 times as
  fast as `sin-cos-f64`, which is 1.4 times as fast as `sin-f64` and
  `cos-f64` of one angle; each gives the bits of the one alone
  ([numbers.md](numbers.md)).
- **Threads for what is wide.** `parallel-for` over forty million
  sines: 117 ms on one thread, 16 ms on eight.
- **`(interruptible)` costs** 8% on the tightest loop there is (a byte
  read and an add), 5 to 15% on a function that does little but call
  itself, and nothing measurable elsewhere. A game doesn't say it.

- **A voice is cheap, so work sound out as it is heard.** Thirty-two
  voices of `arcade-voice` take 24 to 35 millionths of a second for a
  block of 128 frames, of the 2667 that the block lasts; 45 to 56 with
  `--liftoff-only` (`node tools/bench-sound.mjs`).

What the functions of f64s of `ggg/math.schwa` found
(`tools/math-fits.ss` and the library's section "in f64" say more), by
Node and natively (`./build program`):

- **Time random numbers by a million, each once.** 16,384 random
  angles 64 times over, a branch predictor learns much of: sin of
  angles up to 1000 took 5.6 ns natively so, and 9.3 of a million
  once each.
- **A sign that random bits say is a product, not a jump.** `(* v
  (f64.reinterpret_i64 (bit-or (shl (i64 (bit-and q 2)) 62)
  #x3ff0000000000000)))` is v or -v by bit 1 of q, with no jump: sin of
  a million random angles, 6.4 ns natively and 7.9 by Node, against
  8.7 and 10.3 by an `if`.
- **Choose between floats by a select of their bits** where both are
  worked out anyway, as V8 jumps for a select of floats and not for one
  of whole numbers: `sin-cos-f64` of a million random angles, 6.4 ns
  by Node against 10.8 by `if`s. Not where only one is needed: both
  worked out were 1.3 to 1.7 times slower of numbers in order, and gcc
  makes the select a jump again natively, each value worked out on its
  own path.
- **Estrin's scheme for a polynomial**, `(c0 + c1 x) + x^2 (c2 + c3 x)
  + x^4 (...)`: of 6 or 7 terms, three steps that wait on each other
  where Horner's way has five or six. Add its term last, as it is the
  last ready.
- **A table read as f64s, not as f32s, natively**: wasm2c makes an
  f32 an f64 by way of a test for NaN, a compare and a jump. exp with
  its table's low parts as doubles, 2.24 ns against 2.41.

Against C, by `./build bench` (`bench/README.md` has the table and the
causes): of thirteen small programs, seven are within 7% of `gcc -O3`
in V8, three faster, and three slower, by 1.16 to 1.93 times: a sieve,
Fibonacci by calls, and smoothstep by `min` and `max`. What these
found, each time in V8, the least of 15 or 21 runs:

- **`min` and `max` of floats jump, and so does `select` of floats.**
  WebAssembly's `f32.min` and `f32.max` give NaN for a NaN and tell -0
  from +0, and V8 writes each as compares and three or four jumps;
  `select` of floats is a compare and one jump. Smoothstep of random
  floats: 90.8 ms by `min` and `max`, 75.0 by `select` of a compare,
  `(select 0.0 t (< t 0.0))`, where gcc's for C's `?:` is 78.8.
  `abs` is a mask, with no jump.
- **`f32x4.pmin` and `f32x4.pmax` where a NaN and -0 don't matter.**
  `min` and `max` of vectors are seven and eight instructions in V8;
  `pmin` and `pmax` are one each, and are what C's `?:` is: smoothstep
  four at a time, 75.8 ms by `min` and `max`, 30.6 by these.
- **Four lanes of a vector are one instruction**: `(lanes v k k k k)`
  is an `i8x16.shuffle` of `v` and itself, which V8 makes one
  `vpshufd`. It was a swizzle by a constant until 2026-12-11, which V8
  builds again at every use: 1024 products of 4x4 matrices, 15.9 ms
  then and 9.23 now (gcc's is 9.86 to 10.6). Fewer lanes are still a
  swizzle, the lanes past them 0: four instructions in a loop.
- **A `for` has one body**, even if the direction is unknown until
  the loop starts. A unit step needs only the ordinary comparison.
  Other steps compare the unsigned distance left with the magnitude
  of the step before advancing, so the counter cannot wrap.
- **Bytes sixteen at a time.** A sieve's count of the bytes that are
  0, by `(i32.popcnt (i8x16.bitmask (= (i8x16.load v) zero)))` for
  sixteen: 85.8 ms against 44.4, which is gcc's, whose vectorizer does
  that of itself.
- **Give an inline function its constants, and don't set them.** A
  number or vector that it is given, where its body never sets that
  parameter, is a constant in the body, and an operator of it and
  another constant is worked out as the module is built
  ([language.md](language.md)): `(- e1 e0)` in its body, given `(f32x4
  0.25)` and `(f32x4 0.75)`, is `(f32x4 0.5)`. It was an `f32x4.sub` of
  two variables, which V8 did at every turn: smoothstep four at a time
  by `pmin` and `pmax` was 38.7 ms, and is 32.9 now that the compiler
  works it out (2026-12-11, the two timed against each other on one
  CPU), the time of the width worked out by hand. A write to the
  parameter requires a local. A write to a shadowing binding, a value
  carried by a block exit or a write in a skipped branch leaves the
  constant available. A call result still stays where it is used.
- **On a core that another thread shares, an instruction counts.**
  `(f32x4.load (+ ((@ f32x4) xs) j))` added the buffer's address to
  the count shifted at each load, until the address went into the
  offset (2026-12-11): with the core's other thread busy, a dot
  product four at a time was 28.2 ms against gcc's 24.3, and is 24.9.
  It is so where the buffer is named as it is used: of a `let` that
  names the buffer's place first, the address is a variable, and added.

### `and`, `or` and ranges

`(and a b)` and `(or a b)` of two compares have no jump if the second is
quick: a compare of variables and numbers, with at most one `+`, `-`,
`bit-and` or `abs` in it. Both are worked out then. Anything else is
worked out only if it is needed: a load, a call, a division, a set. With
`=` or `!=` of floats, first or second, the jump stays. No more than two
compares are joined: `(and (< a 3) (< b 3) (< c 3))` has one jump. A range
with its ends written out counts as one compare (below), so `(and (>= c
#\0) (<= c #\9) (< i n))` has none.

An `or` that is a test, as in `(when (or a b) ...)` or `(not (or a b))`,
has no jump for any two numbers, flags too, if the second is a variable, a
number or a quick compare. As a value `(or a b)` keeps its jump, for it is
1 or b. So does `and` of two flags.

This is for data that can't be predicted, where a jump is slow. A range
test of random numbers takes 5.0 ms in place of 8.3, and `or` of two
random flags 0.3 ns in place of 3.3. Where the data can be predicted the
jump was nearly free, and the two compares cost up to half a nanosecond
more, on every engine. So:

- Put the test that settles most of them first.
- In a hot loop where the first test nearly always settles it, write two
  tests, `(when a (return x)) (when b (return x))`, and no `or`.
  `map-find` in `ggg/map.schwa` does so.
- A `while` of two quick tests with a very short body takes 10 to 60%
  longer in V8 (0.27 to 0.32 ns a turn), and up to a third less in
  wasmtime.
- Do not name a costly number before the test that makes it needless:
  `(let ([d (/ a b)]) (and (< i n) (< d 2)))` divides each time. Write
  the division in the test.

**A range with both ends written out is one compare**: `(and (>= c #\a)
(<= c #\z))` is `c - 97`, compared once without a sign. Write it the
plain way, the variable first: `(<= 48 c)` is not seen as an end, nor is
`(not (< c 48))`. Both ends have a sign (`>=`, `<=`), or neither (`>=u`,
`<=u`). They may be constants, in either order, and `or` of what is outside
is one compare too. Other tests may come before the two ends or after
them, but not between. It holds for an `i32` variable of the function; not
for a module's variable, a field, an `i64`, or ends that are variables.

### What needs no care

These cost nothing, so write what reads best:

- a variable whose only read comes right after its set, as in `(let ([x
  (f)]) (g x))`;
- a first value of 0, outside loops;
- `(= x 0)`, `(not (< a b))` of whole numbers, `(!= x 0)` as a test, and
  `(if a 1 0)`, which is `(!= a 0)`;
- `(nop)`, and an `else` with nothing in it. A `when` with nothing in it
  still tests: `(when a (nop))` is 5 bytes.

A variable that is read later, or after another one, costs 4 bytes, and
the first of its type 2 more: `(let ([a (* x 3)] [b (* y 5)]) (- a b))`
is 23 bytes, and `(- (* x 3) (* y 5))` is 13.

## By what the compiler writes (not measured)

- **Constants are free.** What is made of constants alone is folded:
  numbers, constants of a type, vectors, and what an inline function is
  given ("Give an inline function its constants", above). What a call
  leaves is not. [language.md](language.md) has the exceptions. A known
  `if` leaves one branch. Use `static-if` with `(shared-memory?)`,
  `(type-is? ...)` or a constant to check only the selected branch.
- **`return_call`** for a loop written as a function: no stack, and
  where the function is `inline` it is a loop in the caller.
- **A loop that asks first is an `if` in a `loop`**: `(loop top (if
  test (then ... (br top))))`, as `while` and `for` are written. A
  block around the loop, left by `(br_if out (not test))`, is three
  bytes more, two for the block and one that turns the test over:
  two where the test is said the other way. Write `while`, not the
  block: the compiler's own two such loops were eight bytes.
- **A jump back to a loop's start sets a variable on the way**: `(br
  top n (node.next at))` is `(set! n (node.next at))` and `(br top)`,
  the same bytes. What it is for: the value is of the type that `n`
  had where the loop begins, though a form around the jump has found
  `n` to be a place, where `set!` takes no `(@? node)`. The variable
  is one of the function's from before the loop, by its name there,
  and one to a jump. `br_if` and `br_table` back to a loop set none.
  The walks with a step are made of it.
- **A `case` of keys that are close is one jump** (four keys or more,
  spread over at most four times their number); keys that are far
  apart are a test each. Number kinds from 0, with `consts`.
- **`select`, `min`, `max`, `abs` are no jump in WebAssembly**, and
  of whole numbers none is in V8: an `if` between two cheap values can
  be `(select a b test)`, which works both out. Of floats V8 jumps for
  all but `abs` ("Measured", above).
- **A number beside a vector costs an instruction** (a splat) unless
  it is a constant: make it a vector once, outside the loop.
- **A layout's field is a load with an offset**, nothing more. Index
  records of a power of two bytes with `shl`. So is a field of a
  record in a record: `(leaf.value (branch.part (tree.part p)))` is
  one load, by `p`, with the three distances in its offset, and so is
  a record in a record by itself, `p` and one sum
  (`tests/compile/fields.schwa`). Not in a shader's memory, nor where
  a `begin` or what an inline function gives stands between the two:
  no code has wanted those yet.
- **A buffer's thing by a count is a load by the count's bytes**, with
  the buffer's address in its offset: `(^ (+ words i))` is `(i32.load
  offset=16 (shl i 2))`, and so is a field of it, `(shot.x (+ shots
  i))`, and `(f32x4.load (+ ((@ f32x4) xs) j))`. One instruction and a
  byte or three less, and two loads by one count share the shift. Of
  the buffer's first place only, by `+` (`(+ (+ words 2) i)` adds as
  written), not in another memory nor a shader's code
  (`tests/compile/offsets.schwa`). Memory adds the offset without going
  round 32 bits, so a count below 0 stops the module.
- **Memory**: static first, then the frame's (a pointer's bump), then
  an arena, then the heap, which has one lock for all threads.
- **A string costs its bytes and four**, and `data` its bytes: what is
  placed less than eight bytes after other data is one piece of the
  module's data with it, with zeros between, so nothing says where
  each goes. (Each was a piece of its own until 2026-12-07: seven
  bytes, or about twenty where the memory is shared, an instruction
  to put it in memory and one to let it go. The compiler's 2,225
  strings and data are 12 pieces, 11,570 bytes less; the console is
  38,806 less.) A buffer of fewer than eight bytes between two
  strings is zeros that the module writes as it starts, which is
  what a buffer is.
- **An operand is worked out wherever a macro names it.** An inline
  function works each out once. So do `inc!` and `dec!`, which keep a
  computed destination in a local. A plain variable needs no copy.
- **An inline function's call costs what its body does, where its
  operands are variables or numbers written out.** The parameter borrows
  the variable that its operand reads: nothing is copied, no variable is
  made, and the call is the bytes of its body written by hand
  (`tests/compile/borrowed.schwa` holds calls to that, by
  `tests/borrowed.mjs`). A number is written wherever the body reads the
  parameter, unless it would be fewer bytes in a variable: a float read
  three times is, counted after the body's operators of constants are
  worked out. Where the body never sets the parameter, the number is
  known there, and an operator of it and another constant is one
  constant (`tests/compile/known.schwa`, by `tests/known.mjs`). The
  caller's variable is as it was after the call, whatever the body does:
  an operand is copied still where the body sets its parameter, where a
  later operand of the call sets the variable, and where a parameter
  before it has borrowed the same one. A record in a record of a
  variable's, `(game.shots g)`, is borrowed too: where the body reads a
  field of it, that is one load by `g`, so `(vec-count (game.shots g))`
  is the 7 bytes of `(vec.count (game.shots g))`, and was 16. Any other
  operand, `(+ x 1)` or a global, is worked out into a variable of the
  call's, as it was: against a macro whose body names it once that is
  four bytes and a variable: `text-of` was such a call, of the
  compiler's arena, 7 bytes at each use with the block that was then
  around it, until it was made a macro.
- **A new name for a variable in a `let` costs nothing**, `(let ([b
  a]) ...)`, while neither is set: `b` borrows `a` as a parameter
  does. Where either is set, anywhere in the let, `b` has a variable
  of its own, set where the let bound it, and is what `a` was then. So
  `for` to an end that is a variable makes none for the end; and one
  that begins at a variable has its own count, which it sets. Copied
  as before: a number (`[k 5]`), a name for what is itself borrowed,
  and in a function that is written out a name for a parameter that
  borrowed a variable.
- **So a helper of values is a function**, and no macro for its bytes'
  sake. Measured on 2026-12-05, by `./build measure`, with both of the
  above: the compiler's module went from 477,935 bytes to 373,228, its
  code from 284,385 to 237,960 and the names of its variables from
  123,309 to 65,003, for 2,771 bytes of compiler; it builds itself in
  69 thousandths of a second where it took 234, having so many fewer
  variables to make; and the apps and games are 0.3% to 5.4% less,
  Tailwind the most (the console, which has the compiler in it, 20%).
  Their shaders are the bytes they were. Not measured: the time of the
  code itself.
- **Several forms where one value is wanted cost nothing around
  them**: a `let`, a `begin`, a function written out, a block with no
  name, are their code alone, among the operands of what takes the
  value. WebAssembly allows it: the forms before the last leave
  nothing, so the value is where a block's would be, and nothing can
  jump to a block that has no name. Both compilers write them so, Chez's
  in the WAT that it prints (`unblocked`), schwa's as it writes the
  bytes; a block with a name is a block. Each was a block until
  2026-12-19, three bytes: 1,521 of them in the compiler, 4.5 KB of its
  337, and all of the tree's modules 13.7 KB less (`tests/borrowed.mjs`
  holds a let to its bytes).
