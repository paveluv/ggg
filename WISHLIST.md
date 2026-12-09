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
  43 by the apps (Starlings 31, Sand 12), 11 by `tests/twin.schwa`. Of
  the 48 calls outside the library and its test, 47 are of three
  lanes: `dot3` 36, `unit3` 7, `mix3` 3, `reflect3` 1; and one is
  `length2`. Eight of the 16 are called by nothing but the test.
- `vec-push-i32!` (`ggg/vec.schwa:130`) and `extra-f32!`
  (`ggg/gfx.schwa:91`): a type in a name, one of each so far.

Beside those, and no want of the language: `ggg/gfx.schwa:523` writes
`dot2` and `length2` again (it does not import `(ggg shader)`), and
Starlings has a `unit3` of its own that differs on purpose
(`apps/starlings/model.schwa:213`).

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
SPIR-V, of 47,000 instructions, and as many again in WGSL.
`spirv-opt` took out 250 of them, where the
address was a number written out or the two shifts were plainly a
pair. `ggg/gfx.schwa` (a record's fields, in `rec-pixel` and what it
calls), `apps/starlings.schwa` (a bird's floats, the cells' lists),
`apps/sand.schwa` (a cell, its neighbours).

What it costs today: an instruction for each word that a shader goes
to, two with the shift that made the address. No mistake has come of
it; the CPU, whose memory is bytes, pays nothing.

Considered: nothing yet. A load by a word's number would be a second
way to say an address, for shader memories only, and a layout's fields
would need to be said in words too.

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
