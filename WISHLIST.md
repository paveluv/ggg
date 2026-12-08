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

Decided on 2026-12-05 for places alone (PLACES.md, 8), and no help
here: a layout takes types, and a function is written for any of one,
`(any T)`, where the type is behind a place or the function is
written out at its call. No code is made for a type, and these
functions are other code for each.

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

## A function for any memory

A function says which memory it reads. Today that is the name at each
use, `(bird.at flock r)`; with a place whose type has its memory in it
(PLACES.md), it is the parameter's type, `(@ bird flock)`. Either
way, one that does the same to a bird of `flock` and to a bird of
`next` is written once for each, or is a macro, which has no types
and is written out wherever it is used.

It is the wish above in another place: the definitions would differ
in the memory alone, as those differ in the lanes.

Where, as of 2026-12-05:

- `ggg/matrix.schwa:36`, `matrix-apply`, a vector taken through a
  matrix: a macro of two patterns that differ in a memory's name
  alone, one for the module's memory (2 uses, in the library) and one
  for a memory that is named (6, of the sand's `rules`). With a place
  it is one pattern, a field taking a place in any memory; and a
  macro still, a function's parameter having to say which memory.

No other. The flock reads a bird of `flock` 20 times and writes one
of `next` 8 times, and nothing does both to either
(`apps/boids.schwa`); the sand has one memory of cells; and the
module's own memory is the only one of WebAssembly's outside the
tests, Safari having no other. Where to look for the next:

- A function that reads a record where the CPU fills it and where a
  shader reads it: `rec` is in the module's memory as `recs` and in
  the GPU's as `gpu-recs` (`ggg/gfx.schwa`), and so far the one side
  only writes and the other only reads.
- A step that is run on birds as they are and on birds as they will
  be: a second pass over `next`.
- A function of the CPU's and a shader's both, as `tests/twin.schwa`
  runs them, that goes to memory: those there take numbers.

What it costs today: a macro where a function would do, written out
at each of its 8 uses and with no types of its own. Elsewhere
nothing: what two memories have in common is a thing's number, and a
function may be handed that.

Considered, and nothing chosen:

- A memory as a parameter, `[m memory]`, known where the function is
  called: the compiler writes the function once for each memory it is
  called with, as it would by hand. It costs nothing as the code runs.
  It is a function of several types by another door, with the same to
  come after it.
- A macro, as today.

## How far into a record a field is

A field's place in its record, as a number: C's `offsetof`. One case,
`ggg/arcade.schwa:60`, `arcade-set!`, which says which of a sound's
numbers a field is. It asked `(address-of (arcade.<field> 0))`, of a
record at address 0, which strict code refuses: a number is no place.
It asks now of a record that is nowhere, said by a cast, and takes the
difference:

```scheme
(- ((@ f32) (address-of (arcade.<field> ((@ arcade) 16)))) ((@ f32) 16))
```

That is known as the module is built and costs nothing, but it reads
as a trick. `(offset-of arcade.pitch)` would say it.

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

Where, as of 2026-12-06: the getters of the compiler's forms
(`schwa/forms.schwa`), which read a field of what they are given and
ask nothing. A build in which they look first is made of a constant,
`(const forms-checked 0)`, that a test writes again as 1 in a copy of
the compiler's source (`tests/checked.mjs`): the word that would
build it is that copy.

Considered: a word in a module that builds it with the checks, as
`(interruptible)` builds its own in, at no cost where it is not said.

## A record made with every field

A record in memory is bytes that an allocator hands out, or a
buffer's zeros: each field is whatever was there until it is set, and
nothing says that all were. With a place that can't be none
(PLACES.md, 9), a field of that type, `[what (@ def)]`, is none in a
record that was just made, and is read as a place all the same. A
parameter, a result and a variable of `(@ T)` are never none by
construction; a field is so by its writer's word. What the collector
keeps has no such gap: `struct.new` is given every field.

Where, as of 2026-12-05: no mistake of it yet, the type not being
built. Today's shape of it is a field that is read before it is set,
of which none has been written down. One library makes its records
whole already, by a macro of its own: `form-of`
(`schwa/forms.schwa:68`) defines for each kind of form a function
that is given every field and sets them, four kinds so. Where to look
for more: a record is made by an
allocation and then its `set!`s, some 210 times in the tree, 151 of
them in the compiler, whose definitions are given their fields over
many lines and by more than one function.

What it costs today: nothing that was counted.

Considered, and nothing chosen:

- A form that makes a record and is given every field that can't be
  none, as `struct.new` is, and is refused where one is left out:
  `(mem-new c-who link [what d] [next none])`. A record's place would
  then be come by through the form alone, an allocator's bytes being
  no record. A record that is filled as the work goes would have such
  a field as `(@? T)`, with a `sure` where it is read.
- The checks of "A build that checks", above: a read of a field of
  `(@ T)` that finds none there traps, in a build that asks for it.
- "A table of rows, known as the module is built", below, wants the
  same of the module's own data: a row's fields given at once.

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

Seen again as the games were given places, 2026-12-06: a `data` of
floats that is rows of a layout is read by a cast at each use,
`((@ wave-row) waves-coral)`, the layout written beside the data and
nothing holding the two together. In `games/fireflies.schwa`: the
cracks (points), the pieces of the jar, where the crickets sit. In
Tailwind: a cloud's puffs, and the three tables of waves, whose way
and count are whole numbers written as floats and made whole at each
read, since `data` is values of one type.

Considered: nothing yet. A layout says a row's types already.

## A list read by its shape

The compiler reads what a file says as lists, a part at a time:
`(form-car (form-cdr form))`. A form is one of six kinds (PLACES.md,
7), and each of those reads says, unasked, that what it is given is a
pair. The shape was asked before, but as a count,
`(unless (= (form-length form) 3) (oops "it is (if test branch)"))`,
and a count says nothing to a type: `form` is an `(@? form)` after it
as before. So the getters take a form of any kind, and were looking
at the kind as the code ran until they stopped (below).

Where, as of 2026-12-06, in `schwa/*.schwa`:

- the reads: `form-car` 557, `form-cdr` 651, `form-atom` 161,
  `form-str` 23, `form-set-cdr!` 14, `form-line` 12,
  `form-int-value` 12, `form-float-value` 4, `form-expn` 2. A part
  three deep, `(form-car (form-cdr (form-cdr x)))`, 42 times;
- a shape asked as a count: `form-length` 144 times, 62 of them the
  test that a mistake is said by, as `ex-if` in `expand.schwa` has
  it, with three reads after;
- a kind asked by hand, `(= (form-kind x) kind-pair)` and its like,
  66 times, and `form-id?` or `form-list?` 86;
- and by the forms that name a kind, which give a place of the kind
  to read by its own fields: `if-is` 3, `while-is` 5, `case-is` 7,
  `is?` 5.

What it costs today: no bytes. The getters' looking was 34,002 bytes,
9.9% of the compiler, twelve instructions at each read, and it found
nothing in 2,000 files with a form mangled in each; it is behind
`forms-checked` now, and `tests/checked.mjs` holds a compiler that
looks to the one that doesn't. What is given up is that a read of
another kind, which only a mistake in the compiler makes, is said
where it is.

Decided, 2026-12-06 (your words: "we should go with the type version
... and figure out how to do it properly with list shape. But we can
keep it in the wishlist for now"): this is where the reads go. A
field is read of a place of its kind, `(form-pair.car p)`, and the
kind is asked once; `(sure-is form-pair x)` at each of 1,400 reads
would say the same as a getter and no more, so a list's shape is to
be asked once too, by something that gives its parts.

Considered, and not designed: a form that names a list's parts and
has another branch for any other shape, the count and the reads in
one walk. What it must answer before it is weighed: a part that may
be missing (`if` has three or four), the rest of a list as one part,
a shape inside a shape (`[name type]` in a function's head), the line
that a pair was read on; whether it is a macro of the forms' own
library over `if-is`, a list being the compiler's layout and none of
the language's; and what it costs in bytes against the reads that it
takes the place of.

## A place asked where no form that names it stands

A place that may be none is made one by a form that tests it and
names what it found (PLACES.md, 9): `when-some`, `if-some`,
`while-some`, `some-or`; and of a kind, `is?`, `if-is`, `when-is`,
`case-is`. The compiler's own code was written again with them on
2026-12-07, wherever one stands for what was written by hand at the
same bytes or fewer. What is left says `(sure x)` of a function's
variable 258 times and `(sure-is fn d)` 281 times. Of those, with the
test in sight and no form for it:

- a later operand of an `and`, 32 and 42: `(and last (instr.next
  (sure last)))`. Where the `and` is all of a `when`'s test it is
  written `(when-some (x x) (when rest ...))`, which is three bytes
  less; where its value is used there is no form.
- a clause of a `cond`, 27 and 25: `[d ... (sure d) ...]`.
- after a form that leaves if it is none, 29, or of another kind, 87:
  `(unless (is? fn d) (oops ...))`, and then `(sure-is fn d)` to the
  function's end. `some-or` says the first where the variable is
  bound, and nothing says it after.
- a list's walk, 6 loops left with `while`: the form for it costs
  bytes, and has an entry of its own, "A walk that lends its
  variable".

And 142 and 93 with no test in sight: what was asked in another
function, or never.

What it costs today: no bytes. Those reads are not checked.

Considered: nothing yet.

## A walk that lends its variable

A list's walk asks whether there is another, reads it, and steps to
the one after: `(while-some (at i) ... (set! i (instr.next at)))`.
The name is a variable of its own, set as the place is tested, since
the walk's last form sets what it was read from. That is one
instruction, two bytes, which `(while i ... (sure i) ...)` doesn't
have. It is the one form that names which costs: `when-some` of a
variable costs nothing.

Where, as of 2026-12-07: 15 walks by `while-some` in `schwa/` (6 in
`link.schwa`, 6 in `expand.schwa`), 3 in `ggg/heap.schwa`; 5 by
`while-is` in `schwa/forms.schwa`; and 6 left with `while` and `sure`
for it (`layout-begins?`, `find-bound`, `find-var`, `row-quiet?`,
`shade-row!`, `scan!`).

What it costs today: 47 bytes of the compiler in 20 of its
functions, measured by building it both ways in a copy: two a walk,
four in the three functions that have no other variable. Until
2026-12-07 `while` was a block around its loop, three bytes more than
these forms' loop, and a walk by them was a byte less for it.

Considered: two designs, each built in a copy of the compiler in
schwa on 2026-12-07 and weighed there, and neither built in the tree.
Each costs the compiler more than the walks cost it: the tree has 29,
and one of the two pays for itself at about a hundred.

- **The walk lends its variable.** A walk is written as it is, and
  means what it means: `at` is what was found. It has no variable
  of its own while nothing reads it after `i` is set, and where a
  form does, `(set! i (instr.next at)) (unlink! at)`, it has one as
  today. How: the name is known by a read of the variable, as a
  let's name that borrowed is; and when the branch's code is made it
  is gone through once in the order that it runs, for a read of the
  name after a set of the variable, a loop that sets it twice. What
  is asked is the code, so nothing hangs on the order that forms were
  expanded in. Weight: 644 bytes, 276 of them the going through; 19
  of the compiler's 21 walks by these forms are lent, 45 bytes; 599
  more in all. Not lent: the one that reads the name after it steps
  (`arena-reset!`), and one of a variable that had itself borrowed,
  `(let ([i row]) (while-some (at i) ...))`.
- **The step in the walk's head.** `(while-some (at i (instr.next
  at)) form ...)`, as a `for` says its own step. `at` is `i`, as
  `when-some`'s name is a variable's, and `i` is set to the step as
  the loop goes round. Under it is one new thing: a jump back to a
  loop sets a variable on its way, `(br top i value)`, and the value
  is of the type that the variable had where the loop begins. That
  is why nothing is followed: the jump leaves every form that found
  the variable to be more. A walk that steps in its middle keeps the
  head of two and its own variable. Weight: 202 bytes (the jump 128,
  the loop's variables kept 18, a message 55); 20 of the same 21
  walks, 47 bytes; 155 more in all. With several variables to a
  jump, `[i x] [j y]`, it is 366, and 319 more.

Neither changed the time of a build that could be measured. If one is
built it is the second: a quarter of the bytes, and the walk reads as
a `for` does. The copies are `out/probe/wh/expand-lending.schwa` and
`expand-step-one.schwa`, with `prelude-step-one.schwa`.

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
What that showed is still wanted, and PLACES.md, of 2026-12-05, is a
design for the first three that is being discussed: a place, whose
type says what is there and in which memory, in the index's stead.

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
- A name with `{`, `}`, `|`, `\`, `,` or a backquote in it, or a `#`
  after its first letter, is a name to the compiler in schwa alone:
  to its reader a name is whatever is no bracket, quote nor space.
  The compiler that Chez runs reads as Chez does, to which those mean
  something: `x{y}` is four things, `a\b` is `ab`, `a,b` is `a` and
  an unquote, `a#b` is no number. Found on 2026-12-05, each tried as
  a function's name; nothing in the tree has such a name. The reader
  in schwa is to refuse them, Chez's being as it is.
