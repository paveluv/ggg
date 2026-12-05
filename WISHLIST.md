# Wishlist

What writing schwa has been found to want, and the language does not
have. It is a ledger and no plan: nothing here is built until it has
bitten often enough to be worth what it costs.

schwa is to stay small, quick to build with, and of no overhead: there
is to be nothing that runs faster written as WAT or WGSL by hand. Its
compiler is shipped inside some apps, so they pay for its size and for
the time of every build. What only spares mistakes, as a richer type
system does, is taken when what has happened asks for it, and not
before: one such feature asks for the next, and a language that
follows them all is another language.

How it is kept:

- A pain is written down when it is met: what it was, and where, by
  file and line, so that the cases can be counted.
- When it bites again, the case is added to its entry.
- A design is made once an entry's cases are worth one. It is weighed
  in the compiler's bytes and in the time of a build, both measured.
- An entry that was built, or that turned out not to matter, leaves.

What a compiler should have refused and took is no wish: it is a
mistake of the compiler's, fixed where it is found, with a part of
`tests/mistakes.schwa`. The last section lists those that are known.

## A function of several types

A function that is the same for several types is written once for
each, with the type in its name.

Where, as of 2026-12-03:

- `ggg/shader.schwa`, lines 374 to 443: 16 definitions for 6 names
  (`dot2/3/4`, `length2/3/4`, `unit2/3/4`, `distance2/3`,
  `reflect2/3`, `mix2/3/4`). But for `dot`, the definitions of a name
  differ in the type alone.
- They are called 69 times: 10 by each other, 5 by `ggg/matrix.schwa`,
  43 by the apps (Boids 31, Sand 12), 11 by `tests/twin.schwa`. Of
  the 48 calls outside the library and its test, 47 are of three
  lanes: `dot3` 36, `unit3` 7, `mix3` 3, `reflect3` 1; and one is
  `length2`. Eight of the 16 are called by nothing but the test.
- `vec-push-i32!` (`ggg/vec.schwa:130`) and `extra-f32!`
  (`ggg/gfx.schwa:91`): a type in a name, one of each so far.

Beside those, and no want of the language: `ggg/gfx.schwa:523` writes
`dot2` and `length2` again (it does not import `(ggg shader)`), and
Boids has a `unit3` of its own that differs on purpose
(`apps/boids/model.schwa:138`).

What it costs today: a new function of vectors is written two or
three times. A call says its width, which its writer knows, and a
wrong one is refused by the types; no mistake has come of it.

Considered:

- `(where T f32x2 f32x3 f32x4)` first in a body: a type that stands
  for any of a list, the function checked once for each. Put off on
  2026-12-03: it asks for more after it (a type that follows from
  another, types of several shapes), and each is more of the compiler
  and of every build.
- With no change to the language, a macro for each name that picks by
  `(type-is? a f32x2)`. The definitions stay as many. `mix` and
  `distance` are taken (`ggg/gfx.schwa:123`, of paints;
  `ggg/math.schwa:29`, of four floats), and `type-is?` works its
  operand out again each time it asks, so calls inside calls multiply
  the work of a build. Not built: on 2026-12-03 the sites were
  counted, as above, and the numbered names were left as they are.

## Names for kinds of i32

A buffer, a texture, a shader, an address of a record and a
function's value are each an i32, and one given for another is taken.

Where: no mistake of this kind has been written down yet. The first
one is to be put here, with its line.

Considered: `(type buffer i32)`, a name that goes wherever an i32 is
wanted and is got only by saying it, `(buffer n)`, or from a result,
a field or a variable declared so; signatures and layouts the same
way. It touches every place where either compiler compares types.

## Variables and imports that nothing uses

A variable of a `let`, a parameter, or a library that is imported and
never used is taken with no word. A value worked out and then left,
with another used in its place by mistake, hides there.

Where: none written down yet.

Considered: refusing it, which is in the way while code is being
written; or saying it and building all the same, which needs a kind
of message that the compilers do not have.

## A build that checks

An address of 0 that is read, an index past a buffer's end, and a
block given back to the heap with another size than it was taken with
are not caught: the numbers are wrong, or a trap comes far from the
mistake.

Where: none written down yet.

Considered: a word in a module that builds it with the checks, as
`(interruptible)` builds its own in, at no cost where it is not said.

## Constants in any order

A constant is known from its line on: `(const a (+ b 1))` above
`(const b 2)` is refused, "b is not defined". A function may be
called above its definition.

Where: none written down yet.

## Two libraries with one name

`(only ...)` and `(except ...)` leave one of the two out. To have
both, one would be given another name where it is imported: `rename`
and `prefix`, put off on 2026-12-01.

Where: `mix` of `ggg/gfx.schwa` and `distance` of `ggg/math.schwa`
are why the vectors' functions above could not be `mix` and
`distance`.

## Code that may not wait

A module's sound is made in the thread that a device calls, where
nothing may wait: no lock, so no heap, and nothing of the host's. A
shader is held to what a GPU can do, by name; nothing holds an
instrument, or what it calls, to this.

Where, as of 2026-12-03: the rule is in words alone, at the head of
`ggg/sound.schwa`. No mistake has come of it yet.

Considered: nothing yet. The compiler already follows what a shader's
functions reach.

## A table of rows, known as the module is built

`data` is values of one type. A table whose rows have a function's
value, floats and whole numbers, as the kinds of a game's things do,
is a buffer that code fills as the module starts, a row at a call.

Where, as of 2026-12-04: `games/tailwind/kinds.schwa` (14 rows: how a
kind looks, its size, what it takes, its worth) and
`games/tailwind/ground.schwa` (7 rows), each by a macro of its own
that writes a row's stores, and a function that the game must call
first.

What it costs today: some two hundred bytes of stores in the module
for each table, a call at the start, and a table that is 0 until
then. No mistake has come of it.

Considered: nothing yet. A layout says a row's types already.

## A shader memory's word by its number

A memory is bytes, and an address counts them; a GPU's buffer is words
of 32 bits, and has no bytes. So every load and store of a shader's
finds its word of an address, a shift by two, in the shader as it
runs; and most addresses were made by the opposite shift a line
before, `(shl i 2)`, or by a layout's field at a place in bytes. A
compiler after ours can't take the pair out: `(i << 2) >> 2` is `i`
only for an `i` below a quarter of what an `i32` holds, which it does
not know.

Where, as of 2026-12-04: every load and store of a shader memory in
the tree. The 59 shaders have 752 such shifts as they are written in
SPIR-V, of 31,000 instructions, and as many again in WGSL.
`spirv-opt` took out 250 of them, where the
address was a number written out or the two shifts were plainly a
pair. `ggg/gfx.schwa` (a record's fields, in `rec-pixel` and what it
calls), `apps/boids.schwa` (a bird's floats, the cells' lists),
`apps/sand.schwa` (a cell, its neighbours).

What it costs today: an instruction for each word that a shader goes
to, two with the shift that made the address: about 990 in the tree,
one in twenty of its shaders' instructions that do something, and 3%
of their bytes. No mistake has come of it; the CPU, whose memory is
bytes, pays nothing.

What it costs as a shader runs, measured on 2026-12-04 on the one GPU
here (an RTX 5090, by Vulkan): nothing that can be seen, but in a
chain of reads. Four shaders that compute were each written twice,
with addresses in bytes and with the words' own numbers, the second
with the shift taken out of its SPIR-V by hand, which is what the
compiler would write if an address counted words. Each pair wrote the
same, over a grid of a million cells, timed by the GPU's own clock
some 325 times:

- 1024 words of a table summed, each at a place that the sum made:
  1503 millionths of a second by bytes, 1505 by words.
- 512 records of eight floats, six read of each: 932 and 932.
- 256 such records whose numbers a list in memory has, as the flock's
  birds are listed: 544 and 544.
- 512 reads each of which says where the next is, so that a read
  waits for the one before and the shift is on the way: 3819 and
  3795, less by 0.6%.

So on this GPU the case for words is the bytes and the plainer code,
and no time. A weaker GPU, a phone's, was not there to be tried.

Considered: that every shader memory's addresses count words, as its
sizes do already (`(own 8)`, `gpu-buffer`, `gpu-write`). It is one
rule, and it makes `i32.load` mean two things by the memory it is
given. Not done.

Built instead, on 2026-12-04: an index, a number whose type says what
it counts, `(nth f32)` or `(nth bird)` (SCHWA.md, section 9). A load,
a store or a layout's field that is given one finds the word by the
number; an address in bytes means what it always did. The 2D shader,
the flock and the sand were written again with it, some 60 lines.
What that showed is still wanted:

- **Records after a header.** The flock's `scene` is a `view` and
  then eight `hawk`s: `(hawk-place k)` is `(+ (size-of view) (* k
  (size-of hawk)))`, bytes, and its fifteen reads and writes are the
  only ones in the tree's shaders that still shift (`apps/boids.schwa`).
  An index has no place to begin at but 0. Considered: a layout's
  field that takes `offset=` as a load does, which wants a number
  written out where `(size-of view)` is a form; a memory of two parts
  as two memories, which costs a binding. Nothing chosen.
- **The CPU's memory by an index.** Refused today: there a thing's
  place is an address and a number, `(+ recs (* i (size-of rec)))`,
  as in `ggg/gfx.schwa`, the same want as the header's. With it, code
  that fills a buffer and the shader that reads it would say the one
  thing; and a native lowering would have its scaled index.
- **`for` over indexes.** `for` counts with an `i32` or an `i64`, by
  asking which (`type-is?`), so a loop over records counts a number
  and makes the index inside: `(for (k 0 n) ... (nth-bird k))`, three
  times in the flock. Small; a `for` that took its counter's type from
  where it begins would do it.
- **The bootstrap** takes an index as the `i32` that it is, and
  checks nothing of one (`meta/schwa.ss`): it builds no shader's code.

## A contract said once

A hook says its types, and each `impl` says them again. On 2026-12-03
an `impl` by its names alone was built and taken back: what a
definition takes is to be on the page where it is read. It is here so
that it is not proposed again without a case that is new.

## Mistakes that are known to be taken

Not wishes: each is to be refused, with a part of
`tests/mistakes.schwa`.

- A `for` whose step is written out as 0 never ends.
- A library whose header exports one name twice.
