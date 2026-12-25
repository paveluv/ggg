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
  (`ggg/record.schwa:99`): a type in a name, one of each so far.
- `ggg/math.schwa`, 2026-12-17: `ln`, `log2`, `log10`, `exp`, `pow`
  of an f32 and `ln-f64` ... `pow-f64`, `sin-f64` and `cos-f64` of an
  f64, five names twice and two once more (`sin` and `cos` are of an
  f32). The f32's are the f64's rounded; in a shader they are the
  GPU's own, which has no f64. An app that writes `(ln x)` of an f64
  is refused for the type and writes `-f64`.

Beside those, and no want of the language: `ggg/record.schwa:235` writes
`dot2` and `length2` again (it does not import `(ggg shader)`), and
Starlings has a `unit3` of its own that differs on purpose
(`apps/starlings/model.schwa:213`).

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
  `distance` are taken (`ggg/gfx.schwa:64`, of paints;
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

No other. A GPU's own function of a word, `shader-atomic-max`, was
one until 2026-12-08: it takes a place in whichever of a shader's
memories, as an instruction does, by a rule of the GPU's functions
alone (PLACES.md, "Of the tenth ring"). The flock reads a bird of
`flock` 23 times and writes one of `next` 8 times, and nothing does
both to either (`apps/starlings.schwa`); the sand has one memory of
cells; and the
module's own memory is the only one of WebAssembly's outside the
tests, Safari having no other. Where to look for the next:

- A function that reads a record where the CPU fills it and where a
  shader reads it: `rec` is in the module's memory as `recs` and in
  the GPU's as `gpu-recs` (`ggg/record.schwa`), and so far the one side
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
numbers a field is. It asked `(place-of (arcade.<field> 0))`, of a
record at address 0, which strict code refuses: a number is no place.
It asks now of a record that is nowhere, said by a cast, and takes the
difference:

```scheme
(- ((@ f32) (place-of (arcade.<field> ((@ arcade) 16)))) ((@ f32) 16))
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

Built in part, 2026-12-23: the word is `checks`, and the heap and the
frame look at what is done with their memory (schwa-manual/memory.md,
"Memory with checks"). The getters of the compiler's forms
(`schwa/forms.schwa`), which ask nothing, look first in such a build
too. Not caught yet: an address of 0 that is read, and an index past a
buffer's end. The numbers are wrong, or a trap comes far from the
mistake.

Where, as of 2026-12-24: a gradient that was begun when a frame's
`extras` were nearly full wrote up to 20 bytes past that buffer, over
what was next, unseen (`ggg/gfx.schwa`, mended in 0a14bc1). What is
wanted is a build that catches a load or a store outside its `buffer`.

Considered: a word in a module that builds it with the checks, as
`(interruptible)` builds its own in, at no cost where it is not said.
A place made of a buffer is held to that buffer as the module is built
(`node.held`, `*held-origins*`): where its index is not known until
the code runs, such a build could look at each load and store through
it against the buffer's two ends.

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

Where, as of 2026-12-18: the same of a signature and a layout. The
signature of a stream's turn, `(signature (stream-turn [s (@ stream)])
-> i32)`, is refused above `(layout stream ...)`, "(@ stream): a place
is of a layout's record ...", and so it stands after the layout whose
fields hold such functions (`ggg/net/stream.schwa`).

## A kind's own record, from its family's

A family of layouts that other libraries add to, a layout and the
layouts that are `(sub ...)` of it, has no checked way down. A
sum-layout's `sure-is` knows its layouts, all said in one place; a
kind that another library adds is of no sum. So `ggg/net/stream.schwa`
has a stream, and each kind of stream is a layout of its own library
whose turn is given an `(@ stream)` and takes it for its own by
`((@ tcp) (i32 s))`, which the compiler takes on the writer's word. A
function of one kind, stored by mistake in a stream of another, reads
that one's record as its own.

Where, as of 2026-12-18: each kind's turn and ending, in
`ggg/net/tcp.schwa` (`tcp-turn`, `tcp-ending`), `ggg/net/http.schwa`
(`http-turn`, `http-ending`), `ggg/net/download.schwa`
(`download-turn`, `download-ending`, `fetched-turn`,
`fetched-ending`, and `download-http`, of the stream below); before,
`schwa/forms.schwa:218` and `schwa/link.schwa:402`. TLS will add its
two, and every protocol that is written on streams two more.

What it costs today: no byte; the cast is free, and unchecked.

Considered, and nothing chosen:

- An open sum: the family's first layout has a tag that each kind
  sets, and `sure-is` compares it and traps: an i32 a record, and a
  compare at each cast.
- The tag being a function that the family has already, its turn:
  `(sure-is tcp s)` compares `(stream.turn s)` with tcp's own, and the
  record needs no field more.
- A function value of a signature taken of a function whose parameter
  is a sub layout of the signature's, `(function stream-turn tcp-turn)`
  where `tcp-turn` takes an `(@ tcp)`: nothing ties the value to the
  record it is called with, and so it checks nothing.

## Every bit turned

There is no `bit-not`. A word with every bit turned is written
`(bit-xor x -1)`, which is what WebAssembly is given for it in any case,
having no `not` of its own; and what of a word is not in a mask,
`(bit-and x (bit-xor m -1))`. The -1 is read as a not at each.

Where, as of 2026-12-18: `ggg/ui/kit.schwa:276` and `:769` (a bit taken
out of a set), `apps/starlings.schwa:4703` (the same), and
`tests/units.schwa:1119` (of lanes). Four of the S-box's gates in
`ggg/crypto/aes.schwa`, at 101 to 107, are an xor and a not, written
`(bit-xor a b -1)`, which reads well enough. The choice by a mask of
Poly1305's end, in `ggg/crypto/chacha.schwa`, was written with five
nots, and is now `(chosen a b mask)`, a xor of a and of what of a xor b
is in the mask, which needs none.

What it costs today: no byte.

Considered, and nothing chosen: `(bit-not x)`, of any whole type and of
lanes; `(bit-and-not x m)`, which lanes have as `v128.andnot` and a
whole number as nothing; a macro of the tree's, which would be as many
bytes as the xor.

## The bytes after a record

A record whose numbers follow it in the same block is found, and its
numbers after it, by `(+ (i32 m) (size-of modulus))`: an address, a
count of bytes, and a cast back. Written `(+ m (size-of modulus))`, of
the place, it moves by that many records, as `+` of a place does, and
the numbers are laid out a kilobyte away, over other blocks of the
heap. So they were in `ggg/crypto/big.schwa` and `ggg/crypto/ec.schwa`
(2026-12-18): the tests of the primitives passed, nothing else being
there, and the certificates' failed, a curve's prime written over by an
RSA key's, three tests later. A block has no bounds to trap at.

Where, as of 2026-12-18: written right, `ggg/clip.schwa:87` and
`ggg/heap.schwa:243`; written wrong and mended, `ggg/crypto/big.schwa:222`
and `ggg/crypto/ec.schwa:95`.

What it costs today: no byte; a mistake that nothing finds until the
memory it was laid over is used.

Considered, and nothing chosen:

- `(+ p (size-of T))` of an `(@ T)` refused, as what it means is never
  meant: one check of the compiler's, of a form whose operand is the
  size of the place's own layout.
- A layout's last field of none, `[words i32 0]`, read as where the
  record ends, as C's flexible array member is: `(modulus.words m)`
  the numbers' place, with no cast and no size written.
- A heap that checks, in a build for tests: a guard after each block,
  looked at when the block is given back.

## Two libraries with one name

`(only ...)` and `(except ...)` leave one of the two out, and
`(prefix ...)` (2026-12-19) names all of a library's with a prefix.
To give one name of a library another, `rename`, is still put off.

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

And as the tables of strings were given their type, 2026-12-08
(`(data names (@ str) ...)`, PLACES.md): `demos` in
`apps/demos.schwa` is rows of two strings and three numbers, so it
is `i32` still, with a cast where a string of it is read.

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
`(built-for? checks)` now, and `tests/checked.mjs` holds a compiler that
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
`while-is`, `case-is`. The compiler's own code was written again with
them on 2026-12-07, wherever one stands for what was written by hand
at the same bytes or fewer, and its lists' walks once a walk said its
step in its head. What is left says `(sure x)` of a function's
variable 249 times and `(sure-is fn d)` 281 times. Of those, with the
test in sight and no form for it:

- a later operand of an `and`, 32 and 42: `(and last (instr.next
  (sure last)))`. Where the `and` is all of a `when`'s test it is
  written `(when-some (x x) (when rest ...))`, which is three bytes
  less; where its value is used there is no form.
- a clause of a `cond`, 27 and 25: `[d ... (sure d) ...]`.
- after a form that leaves if it is none, 31, or of another kind, 87:
  `(unless (is? fn d) (oops ...))`, and then `(sure-is fn d)` to the
  function's end. `some-or` says the first where the variable is
  bound, and nothing says it after. And `some-or` is two bytes more
  a site than the guard, measured as strings were given their type
  (2026-12-08): the form keeps what it found in a variable of its
  own, beside the one that the let binds. So `load-library!`,
  `build-file` and the like in `schwa/build.schwa` kept their guards,
  `(unless path (fail ...))`, with `(sure path)` at each read after.
  What would cost nothing: an `if-some` whose else never comes back
  lending the let its variable.

And 142 and 93 with no test in sight: what was asked in another
function, or never.

What it costs today: no bytes. Those reads are not checked.

Considered: nothing yet.

## A contract said once

A hook says its types, and each `impl` says them again. On 2026-12-03
an `impl` by its names alone was built and taken back: what a
definition takes is to be on the page where it is read. It is here so
that it is not proposed again without a case that is new.

## A module's variables, all of them

Code can't go over the variables of a module, as over a kind's fields
or a list's words: each is named by hand.

Where, as of 2026-12-24:

- The compiler sweeps its memory (`schwa/sweep.schwa`), and has to be
  told of every variable that holds a place. 7 libraries of `schwa/`
  each list theirs, 131 in all, in a form `(roots (name!) var ...)`.
  One that is left out is no mistake that a build finds: what it holds
  is freed under it. `tests/sweep.ss` reads the sources and compares.

A form that stands for all the variables of a library that hold a place
would do away with the lists and with the test.

## A case of strings

`case` chooses by numbers known as the module is built. A choice by a
string's bytes is a `cond` of `str=?`, the string named again in each
clause: `[(str=? name "position") 15]`.

Where, as of 2026-12-20: the compiler's writers of shaders, 276
clauses, `schwa/spirv.schwa` 171 (builtins, a function's name to its
instruction), `schwa/msl.schwa` 86, `schwa/shade.schwa` 17,
`schwa/wgsl.schwa` 2.

What it costs today: no byte, the `cond` being what a case of strings
would be built as; the name again in every clause.

Considered, and nothing chosen: a macro of `ggg/base`, `(case-str name
[("position") 15] [("front_facing" "facing") 17] [else 0])`, the name
worked out once, which would be the same bytes as the `cond`.

## Undone on every way out

What is set for a while and must be set back, the frame's top or a
library's current arena, is set back by hand at each way out: after
the body, before each `return`, and in a `catch_all` that throws on.

Where, as of 2026-12-20: `(frame-mark)` and `(frame-back! mark)` in
`ggg/decimal.schwa` (3), `ggg/pool.schwa` (2), `schwa/session.schwa`
(2), `schwa/build.schwa` and `ex-check` of `schwa/expand.schwa`.
Beside them, 2026-12-23: gfx's `with-clip`, `with-translation` and
`with-transform` put back after the body alone, and a `(break)`,
`(continue)` or `(return)` out of one leaves the clip or the group as it
is for what is drawn after. No drawing here leaves one early.

What it costs today: the setting back at each way out, and a way out
that forgets it, which nothing checks.

Considered, and nothing chosen: `(with-frame body ...)`, the frame set
back after the body, at a `return` in it, and as an exception goes
through; and its general form, `(undo-after (set-back form) body
...)`.

## Recordings of Ogg and Opus

Not the language's: a library's, kept here as the next format that a
clip may be read of, if one is wanted. MP3 is decoded in schwa since
2026-12-19 (`ggg/mp3.schwa`). Opus is smaller for speech
at the same quality, and is two coders in one, SILK's for speech and
CELT's, with a coder of ranges under both, in Ogg's pages: a decoder
several times the size of MP3's.

## Which way a branch mostly goes

A loop with a call in it anywhere, even on a path that is never taken,
has V8 store what the loop carries and load it again at each turn
(schwa-manual/fast-cpu.md, "No call in a hot loop"). Today such a loop
is written as two: a loop of what is quick with no call, left by a `br`
for the rare case, inside a loop that does that case and goes back. A
branch hint (`branchHinting`, in Chrome, Safari and Node 26 by default,
Firefox behind a flag) says the same with no second loop.

Where, as of 2026-12-19: `chars-width` and `draw-chars` of
`ggg/gfx.schwa`, text whose glyphs are drawn against a glyph not drawn
yet, or a character past ASCII.

Considered: nothing yet; it is not measured whether V8's hint does
what the second loop does.

## Smaller code still to be had

What `schwa/trim.schwa` leaves. Each is less than its code would take
today, or needs a design. In schwac, measured on 2026-12-23:

- `(and p compare)` where p is no compare, by `select`: about 20 sites,
  64 bytes.
- The arms of an `if` swapped to lose an `eqz`: 161 bytes.
- Two or more values that are set one after another and then read in that
  order, each once, could stay on the stack: 11 sites, about 100 bytes.
- A variable that is set once and read once, but not at once: 2,688 of
  schwac's 6,356 variables. Most can't go without moving code past other
  code, so it must be known that neither can change the other.
- `not` of two compares that were joined: about 40 bytes.
- Ranges of an i64, of a module's variable, and with another test between
  the ends.

## Suggestions for more names

Where a name is not defined, the compilers say what was meant
(schwa-manual/tools.md, "Mistakes"). They say nothing yet of:

- a name in an import;
- a name after `place-of`, `(sub ...)`, `is?` and `case-is`, a `data`'s
  type, and the name of a block;
- `shot-speed` or `s.speed` for `shot.speed`: about 250 bytes, and none
  of 127 mistakes that were written down;
- `(improt ...)` at a session's prompt;
- more words of other languages: `<<`, `>>`, `logand`, `null?`,
  `foreach`, `progn`. Each is a row of a table.

`(ggg math-fits)` exports coefficients called `log-2`, `atan-2`, `exp-2`,
`sin-1` and `cos-0`, so who writes `log-2` for a logarithm is sent there.
Names such as `fit-log-2` would end it.

## A for in the end of a for

`for` asks the type of its ends, which expands them once more. So a `for`
in the end of a `for` is expanded twice, and n of them, one in another's
end, 2^n times: 16 take 400 MB. Only a macro would write so many.

## Mistakes that are known to be taken

Not wishes: each is to be refused, with a part of
`tests/mistakes.schwa`.

- A `for` whose step is written out as 0 never ends.
- A library whose header exports one name twice.
- `call_indirect` by a signature that names another type of place than
  the function in the table does.
- `ref.test` and `ref.cast` between struct types of one shape, which
  WebAssembly takes for one type.
- Memory that nothing has written, read as a record: a kind's number that
  was never set, a field of `(@ T)` that is still 0. SAFETY.md has what
  is planned.
- A name with `{`, `}`, `|`, `\`, `,` or a backquote in it, or a `#`
  after its first letter, is a name to the compiler in schwa alone:
  to its reader a name is whatever is no bracket, quote nor space.
  The compiler that Chez runs reads as Chez does, to which those mean
  something: `x{y}` is four things, `a\b` is `ab`, `a,b` is `a` and
  an unquote, `a#b` is no number. Found on 2026-12-05, each tried as
  a function's name; nothing in the tree has such a name. The reader
  in schwa is to refuse them, Chez's being as it is.
