# Fast code on the GPU

What makes a shader fast, and what each form costs. Most costs here are
counts of instructions; where a time was measured, it is given. How to
measure, and code for the CPU, are in [fast-cpu.md](fast-cpu.md).

## Timing a shader

Time a shader with `(gpu-time shader)` before its run: the GPU's own
clock answers `(app-timed shader ms)`, where the GPU tells time.

`(gpu-took)` is how long the last frame took to make, in milliseconds
(an `f32`), by the host's clock: the app's turn and the GPU's work on
what it was given, without the wait for the screen. Frames a second
say nothing of an app that is shown as fast as the screen turns; this
does. It is -1 where a host can't tell (`host/README.md`): show it
only when it is not.

## What is slow to compile or to run

- **A GPU's compiler writes a function out wherever it is called.** A
  large function called at two places is twice as long to compile, and
  a small one called at twenty is twenty of it. Where the calls differ
  by their numbers alone, go through one call in a `for`, with the
  numbers by `if` or `cond` on the loop's count (`water` calls `lit`
  so, for glass and for ruffled water; `row`, `sheet-dense`). A
  browser with no GPU was 4.1 s at one shader and is 1.8 s for this
  and the next; `tests/shade-time.html` times each shader of a module,
  by `tools/shot.mjs --page`. A paint is a call too: an app's paints
  are all in the 2D shader, and two paints that ask the same large
  function have it there twice (Starlings had its whole scene twice
  so, half of that shader's time; one paint with a number that says
  which it is has it once).
- **No loop within a loop by way of a call, in a shader for every
  pixel.** A browser that draws by the processor lost its GPU, with no
  word why, at a fragment function whose loop called a function with
  a loop of eight in it; found by trying the app there with one part
  and another left out (`tools/shot.mjs` with `GGG_CHROMIUM_FLAGS`).
  Give the inner call a twin with no loop where what it is asked
  there allows one (`land` and `land-again`). Such a GPU is minutes
  at a long shader's first frame: a test that looks at no picture
  takes none (`tools/shot.mjs --no-picture`).
- **A shorter text is not a sooner start.** A noise's four grains by a
  loop of four, for four calls, made the scene's shader 35,200 lines
  for 49,700 with every call written out; a driver was 8.5 s and
  8.3 s at them. Time the start on a driver that has not seen the
  shaders: change a number in them, and time the first run and the
  second.
- **No `rem` of whole numbers in a shader that is run for every
  pixel**: it is what a GPU's compiler is longest at, and a GPU is
  slow at it. A number is taken round by floats, which are whole to
  sixteen million: `(- x (* a (floor (/ x a))))` (`grain`).

## By what an optimizer did to the tree's shaders

Measured on 2026-12-04, in instructions and not in time: the 59
shaders of the tree as the compiler writes them in SPIR-V were given
to `spirv-opt`, a kind of pass at a time, to see what it would take
out. What it took, and what that says to whoever writes a shader:

- **A `let` costs nothing, and neither does a function that is
  written out.** A name that is given one value is that value in a
  shader, in both languages, and a parameter that nothing sets is the
  parameter. It was not so at first: every name was a variable,
  loaded where it was read, and 41 of every 100 instructions were
  those loads and stores, all of which the optimizer took out. The
  compiler writes none of them now: 31,200 instructions where there
  were 47,000.
- **`set!` makes a variable.** A name that is set again is a place,
  loaded at each read and stored at each set; and so is the value of
  an `if`, or of a block that something jumps out of, which comes one
  of several ways. The tree has 761 of these, and with their loads
  and stores they are 11% of its instructions. A GPU's compiler makes
  values of them, so they cost bytes and no time. A new name in a
  `let`, `[c (* 1.25 c)]`, costs neither, and `(select a b test)` is
  a value where an `if` is a variable.
- **What is left for the writer is small**: beyond those, 3.5% of
  the instructions were numbers that could be worked out ahead, and
  1.7% the same thing worked out twice. The 2D shader lost 17
  instructions of 797. So the tricks below are for the inner loop of
  a shader that is run for every pixel or cell, and nowhere else.
- **Multiply by a number written out, and don't divide by one.** `(*
  x 0.2)` for `(/ x 5.0)`: the optimizer made 21 of the 38 divisions
  in the flock's steering so, and 86 across the tree. A GPU's compiler may
  do the same, and the CPU's never does: a division there is several
  multiplies' time. The last bit may differ: where the CPU and the GPU
  must agree to the bit (`tests/twin.schwa`), write it one way for
  both.
- **A place in a shader's memory is its word's number**, not an address
  in bytes ([shaders.md](shaders.md)), so nothing is shifted to find the
  word. A place that is written out costs nothing: it is worked out as
  the shader is written. (This made the tree's shaders a tenth shorter.
  It didn't make them faster: four kernels on an RTX 5090, by bytes and
  by words, took 1503 and 1505, 932 and 932, 544 and 544 millionths of a
  second, and 3819 and 3795 where each read waits for the one before.)
- **Read a word of a memory once, into a `let`.** Every load and
  store finds where its word is before the load itself, with one more
  instruction of a memory that is `own` or `group`, whose word is
  kept within the memory. In the sand's falling, 82 of 929
  instructions were repeats, most of them the same word found again.
  A layout's field read twice is found twice.
- **Keep a shader memory's fields whole words**, `i32` and `f32`. A
  word read is three instructions; a byte read (`u8`, `i32.load8_u`)
  is seven, and a byte written a dozen, its word read, changed and
  written back: two cells that write neighbouring bytes of one word
  at once lose one of them. Pack small numbers into a word yourself,
  with one load and shifts, where a cell owns the word.
- **Take a lane once.** `(lane v 0)` twice is two instructions; so is
  the same index, `(+ x (* y w))`, worked out at each use. Bind it.
- **`(i32 x)` of a float is two instructions on a GPU**: it is kept
  within an `i32`'s range first, as on the CPU. `(i32.trunc_f32_s x)`
  is one in SPIR-V, and is for a float that is known to fit: out of
  range it is any number there, and stops the CPU. (In WGSL both are
  kept within.) There were 133 in the tree.
- **A shift by a number written out is one instruction**; by a
  variable two, its count being kept to five bits first. A turn
  (`i32.rotl`) is three, and six by a variable.
- **`/u` and `rem-u` are four instructions in SPIR-V**, casts about
  one, where `/` and `rem` are one. A compare without a sign (`<u`)
  costs nothing more than one with. These are counts, not times: `rem`
  is slow on a GPU ("No `rem` of whole numbers", above).
- **Leave a loop from where it is.** A `br`, or a `return` in a
  function that is written out, that leaves more than one block at
  once sets a variable, which every block on the way out then tests.
  One function of the tree's 268 does it. An `if` about the rest of a
  loop's body is cheaper than a jump out of the middle of two blocks.
- **Several forms where one value is wanted cost nothing**: a
  `begin`, a `let`, a function written out with no `return` in it are
  their code alone, in both languages (756 of the tree's 806 blocks).
  A `for` or a `while` is one loop; a `for` whose step is a variable
  is two, one each way, its body written in each: give a long body
  a step that is written out, or call a function from it.

## Not measured

- **Use the GPU's own functions.** `dot3`, `cross3`, `length3`, `unit3`
  and the `shader-` names are one built-in each in the shader; the
  same written lane by lane is as many operations as it looks.
  `shader-x-each` does a vector's lanes in one.
- **Name what is the same at every corner `flat`.** A float that isn't
  is blended for every pixel, and its last bits change.
- **`select` over `if`**: masks with `v128.bitselect`, `(select a b
  test)`, `min`, `max` keep a shader free of jumps. A `case` of close
  keys is the GPU's own `switch`.
- **A call through a function's value is a `switch`** among every
  function of that signature whose value is taken: keep a signature
  to one purpose, so the choice is short.
- **Keep atomic words in a memory of their own.** A memory that one
  atomic instruction goes to is atomic for all of that shader, its
  plain loads too.
- **What shaders only read, if small, goes in a `uniform` memory;
  scratch goes in an `own` memory**, never in a buffer that other
  cells could reach.
- **Group size**: `(group 64 1)` for a list, 8 by 8 (the default) for
  a grid; a group that shares memory is as big as what it shares.
  Cells past the grid's edge are not run, except in a shader that
  waits, where every cell of a group runs: check the edge yourself.
- **Read a texel with `shader-texel` where you mean one**, and give a
  texture its levels (`gpu-mips`, and `mips` in its form) when it is
  drawn smaller than it is.
- **Number shared corners with a buffer** (`gpu-pass-draw-by`,
  `draw-with-by`): a corner that six triangles share is then worked
  out once, where without the numbers it is worked out six times.
- **A subgroup's sum needs no memory and no wait**:
  `shader-subgroup-add` and its like, in place of a memory that a
  group shares and a barrier, for what a few cells have together.
- **Do the work once.** What every pixel of a rectangle needs is
  worked out in the vertex function and handed on `flat`; what every
  bird needs each frame, in one computing shader, kept in a buffer.
- **Don't read back each frame.** `gpu-read` waits for the GPU; what
  the screen needs stays there, for the next shader. And a program's
  `gpu-take` leaves the GPU idle until the next run: not at each step.
- **Share the model.** A function of numbers alone is the same on
  both sides: test it on the CPU (`tests/flock.schwa`), and hold the
  two to each other as `tests/twin.schwa` does.
- A shader's text is long, every value a `let`: the GPU's compiler
  folds that. Read it with `tools/wgsl.mjs` when a shader misbehaves;
  a GPU's refusal is in the browser's log. Its SPIR-V is read with
  `spirv-dis`, and asked of with `spirv-val` (`tests/spirv.mjs` takes
  a module's section apart).
