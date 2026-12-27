# Safe by construction: what schwa does next

For the changes since this proposal on the schwa/checked branch, see
[Schwa implementation and measurements](SCHWA-CHANGES.md).

A design to decide on, of 2026-12-24. Two parts of it are built, by your
word: `(uninterruptible)`, part 8.2, and the mends of step 1, part 12. The
rest is not in the tree.

**Words used here.** Each part was tried in a throwaway copy, a
*prototype*, and attacked by somebody who had not written it, a *skeptic*.
Then nearly all of them were put together in one compiler, the *joined
compiler*. The tree was moved over to its rules, which makes the *joined
tree*, and the whole suite passed on it. That was attacked too. What broke
is mended, or said here. A *row* is a line of the table in part 1, and a
*step* is one of the commits of part 12. *On record* means in the history of
this repository. Numbers are measured unless they say "estimate"; where they
are of a prototype and not of the joined compiler, the text says so.

It answers two lists. The first was what to design next at no run-time
cost:

- a checked `sure` and checked indexes: build (4, 9.1);
- records made with every field: build (7);
- enums: wait (11);
- distinct types: build, for functions that are kept and for handles (10);
- a type for places of the frame: do not build (8.1);
- undo on every way out: a form that refuses to be left early, in its
  stead (8.1);
- literals in a `let`: leave as it is (11);
- atomic fields: build, as a layout of the library's (10.3);
- contracts: `needs`, in a build with checks (9.2).

The second was what to narrow:

- `(i32.load p)` where `(^ p)` does the same: build, for every plain load
  and store (5.10);
- `consts` used for kinds: a macro, `case-all` (11);
- strings that can be written over: do not build (11).

The centre is what you asked for since: facts that the compiler carries by
itself, so that most uses of `sure` go away and one that is left can be
a warning (3 and 4).

It starts from the tree after the five fixes that are in this branch
(`and` and `or` of compares with no jump, a heap that checks, sizes that
can't wrap, names that are suggested, and the narrowing repair).

Two things of those five are used all through this document. *The heap
that checks*: a module built with the word `checks` after its targets,
`FOR=wgsl+checks ./build NAME`, fills each block with a pattern as it is
taken and as it is given back, and keeps a guard after it. It stops at a
block that is freed twice, freed with another size, or written after it
was freed or past its end; `(heap-check!)` looks at all of them at once. A
normal build has none of it. And *a word after the targets*: `checks` is
one, `places` is one today, and `strict` and `trusted` below are two more.

## Contents

1. [In short](#1-in-short)
2. [What can be promised](#2-what-can-be-promised)
3. [Facts: no `sure` where a test showed it](#3-facts)
4. [A `sure` that is left is a warning](#4-a-sure-that-is-left-is-a-warning)
5. [Mistakes refused at once](#5-mistakes-refused-at-once)
6. [Worked out once](#6-worked-out-once)
7. [Records made whole](#7-records-made-whole)
8. [Begun and ended](#8-begun-and-ended)
9. [A build that checks, and proofs](#9-a-build-that-checks-and-proofs)
10. [Functions, handles, atomic words](#10-functions-handles-atomic-words)
11. [What waits, and what not to build](#11-what-waits-and-what-not-to-build)
12. [Order of work](#12-order-of-work)
13. [From the other review](#13-from-the-other-review)
14. [How it was measured, and what was not](#14-how-it-was-measured)

# 1. In short

**What you would see.**

- `(unless p (return))`, and then `p` is a place. No `(sure p)`.
- A record made with `new` names every field, or says in a word which
  ones it leaves.
- Moving a place by bytes, filling past a buffer's written end, copying
  one kind of record over another: refused as the module is built.
- `(i32.load p)`, `(i32.store p x)`, the plain loads and stores like them,
  and `offset=` are gone. `(^ p)` is the one way to say what a place holds.
- A `return` or a `break` that would leave `with-clip` before it puts the
  clip back: refused, with the edit in the message.
- A texture can't be given for a buffer, nor one kind of callback for
  another.
- A `sure` of what is known already is refused. One that nothing shows is
  a warning, with its file and line.
- A build with checks stops at an index past a buffer, and names the
  buffer, the file and the line. A normal build has no trace of it.

**What it costs the compiler.** Rows 1 to 10, 12 and 13 are in the joined
one:

| | What | Verdict | schwac grows by | Part |
| --- | --- | --- | ---: | --- |
| 1 | Mistakes refused at once | build | 3,130 | 5 |
| 2 | One way to read: no `i32.load`, no `offset=` | build | -170 | 5.10 |
| 3 | `inc!` and `for` work each part out once | build | 700 | 6 |
| 4 | `(uninterruptible)`: ctrl-C leaves no lock held | *built* | 1,086 | 8.2 |
| 5 | `(var x (@ T) unset)` | build | 240 | 3 |
| 6 | Facts from tests | build | 8,250 | 3 |
| 7 | `(new who layout [field value] ...)` | build | 870 | 7 |
| 8 | Forms that can't be left early, `with-frame` | build | 590 | 8.1 |
| 9 | Types for functions that are kept, and for handles | build | 1,620 | 10 |
| 10 | A needless `sure` is refused, a reason is taken | build | 1,970 | 4 |
| 11 | Warnings: unused names, a `sure` not shown | build | 1,250, est. | 4 |
| 12 | A build that checks, but not what is proved | build | 14,110 | 9.1-9.3 |
| 13 | `(proved)`, asked for by a function | wait | 2,510 | 9.4 |
| 14 | A place dies when its vector grows | wait | 7,280 | 9.5 |
| 15 | `room` and `gives`: proofs across functions | wait | 29,100 | 9.4 |
| 16 | A number made a place is said, by `sure` | build | 600 | 9.6 |
| 17 | No buffer of zeros where a place is never none | build | 360 | 9.6 |
| 18 | A layout that only its own library sets | build | 320 | 9.6 |
| 19 | A long written step is no addition | build | 80 | 9.6 |

schwac was 337,341 bytes in this branch, with the five fixes and row 4,
when all this was measured, and was 338,136 after step 1 of part 12. It
was 341,942 before them: the first of the five saves more than the rest
add. With `main` merged into the branch it is 345,180, and on `main` alone
349,322. The joined compiler is 371,157, which is 33,816 more, or 10.0%. Of
that 17,200 are rows 1 to 10, 5.1%, and 16,600 rows 12 and 13, 4.9%. The
sizes of the rows are what each added as it was put in, rounded. Rows 14
and 15 were never put in: each was measured on an earlier compiler. Rows 16
to 19 came last, and are in none of these sums. All four were put into the
joined compiler, in schwac alone: 372,520 bytes, 1,363 more. The tests that
take the place of the last `sure`s by hand add 3,044 more (part 4).

**What it costs the programs.** Nothing, but for two mends of the
libraries: 10 bytes in a module that grows a vector, 22 in one that opens
files. Most of the apps and games came out smaller, by 6 to 263 bytes,
because a written move goes into the load (5.10). The console has the
compiler in it and grows by 21,958 bytes, 6.4%. A test in place of a
`sure` is 4 to 15 bytes, and where that is too much `(sure x "why")` costs
nothing.

**What it costs in time.** The medians of 61 builds by turns, in
milliseconds:

| building | today | joined |
| --- | ---: | ---: |
| Tailwind | 46 | 49 |
| the widgets | 53 | 56 |
| the console | 107 | 122 |
| schwac | 96 | 115 |

20 ms of each are Node's start. So the compiler's own work takes about 10%
longer for an app or a game, and 25% longer for schwac, whose source is 9%
longer as well. Most of it came with rows 5, 6, 10, 12 and 13: with them
alone a self-build went from 106 ms to 119. No one place in the compiler
stands out.

**What it takes away.** `schwa/` has 2,257 `sure`s and `sure-is`es. In the
joined tree 473 are left with no reason, and 9 that have one. The
libraries, the apps and the games go from 83 to 70. Part 4 says what
becomes of those.

## For you to decide

1. *Decided on 2026-12-24, and done:* **the faults that part 12 gives to
   step 1 are mended**. That is 18 here, for 795 bytes of schwac, 0.2%,
   each with its test, but for a part of 17 and of 20. Three more went
   when `main` was merged into this branch, since its sessions had been
   written anew. The worst of all is mended here and still on `main`:
   schwac builds a wrong `case` (fault 1). It waits only for this branch
   to be merged there.
2. **The small ones, rows 1, 3, 5, 7, 8 and 9, for 7.2 KB, 2.1%?** I
   recommend yes. A no leaves four faults silent. Two have happened, three
   times or more: a place moved by bytes, and a field that was never set.
   Two have not yet: a function called by another's signature, and a clip
   that is not put back.
3. **Row 2, the end of the plain loads and stores by name, and of
   `offset=`?** I recommend yes. It is the largest change to how schwa
   reads, 1,106 forms of the tree, and somebody who knows WebAssembly's
   names makes one edit more. What it gives is that no place is moved by
   bytes with no word. It makes the compiler 170 bytes smaller.
4. **Facts and what they do for `sure`, rows 6, 10 and 11, for 11.5 KB,
   3.4%?** I recommend yes. This is the dear one, and most of the time that
   part 1 speaks of. The rules are there a second time in the Chez
   compiler, 630 lines. A no leaves about twice as many `sure`s in
   `schwa/`, every `sure-is` among them, and a guard in new code would
   still need a `sure` after it. 947 of the bytes in row 1 are there for
   facts too (5.6).
5. **Row 12, a build that checks, for 14.1 KB, 4.2%?** I recommend yes. A
   normal build pays nothing for it but schwac's size. Over the whole tree
   it found five false `sure`s, seven places that were none, and no wrong
   index. About 6 KB of it is the walk that proves what needs no test. It
   could be left out: a checked Tailwind would be 115 KB and not 86. But
   the two were only ever tested together, and nothing has to be written
   for it.
6. *Decided on 2026-12-24:* **rows 13, 14 and 15 wait**, and nothing is
   done until then that would make proofs harder. Row 15 is nearest to
   the proofs that you like, so 9.4 says it at length. It brings what can
   be proved from 20% of the functions that touch memory to 67%, and it
   found two reads past what a server had sent. But it is 29 KB, the
   libraries need 741 lines more, and nine kinds of wrong program were
   still taken as proved. Row 13 has no use in the tree without it. Row 14
   would have found none of the three faults of its kind on record. What
   is retired now, for proofs later, is decision 11.
7. **What becomes of a `sure` that nothing shows?** You asked for a warning.
   I recommend that, and that a written reason, `(sure x "why")`, ends it:
   about 15 places are written out everywhere, and there a test costs too
   much. The other way is to refuse a bare `(sure x)` on the day that the tree
   has none left, and so to have one form and no warning: 750 bytes fewer
   (estimate), and a line in each compiler. It would stop somebody who is
   only trying a thing out. It can be had later as well.
8. **Is it right not to build these?** Enums wait: no mistake of their kind
   is on record, and a macro of 14 lines gives the half that matters at no
   byte. A type for places of the frame, literals that stay literals in a
   `let`, and strings that can't be written over: not at all (8.1, 11).
9. **The new words.** In both compilers: `unset`, `with-undo`, `set-all!`,
   `needs`, and three that mostly macros write, `known?`, `repeats?` and
   `every-field`. In libraries, where an import can leave a name out:
   `new`, `with-frame`, `case-all`, and the layouts `texture`, `image`,
   `lock`, `atomic` and their like. After a build's targets: `strict` and
   `trusted`. Is any named wrongly? The other review (part 13) calls
   `needs` `require`, a word that imports in Scheme and in JavaScript.
10. **May two decisions of PLACES.md change?** It says that the compiler
    follows no test (section 9), and that a record's kind is its maker's
    word (section 7). Facts reverse the first, and 5.6 narrows the second.
    I recommend yes: it is what you asked for, and a yes to 2 and 4 means
    it.

11. *Decided on 2026-12-24:* **rows 16 to 19 go in with the rest**, for 1.4
    KB, 0.4%, and with them the three rules of 9.6 that cost nothing. They
    retire what a proof would trip on, and what would break programs if it
    went later. No program pays a byte for it. The work is in `schwa/`,
    where some 1,670 numbers are made places, and most of them have to get
    their types first. Each comes in at its step of part 12, so when it is
    built hangs on the decisions above.

*Decided:* a loop of the heap, a map or a vector finishes before ctrl-C
stops it. The word is `(uninterruptible)`.

# 2. What can be promised

"Safe by construction" can't mean that no schwa program ever goes wrong.
schwa writes to memory by address, and an allocator can't be written
without turning a number into a place. It can mean this:

> **A program that uses none of the open words, and builds with no
> warning, is right in the ways listed below by construction. Every open
> word can be found and counted.**

With this design built, such a program may be sure that:

- what may be none, an `(@? T)`, is tested before it is used as a place;
- a kind was true when it was tested, and no other name of the variable
  makes it another record. Where one plain field of the record tells the
  kind, another kind's number gets there only by an open word, or by an
  index that is out of what it is an index of;
- a record that `new` or `set-all!` made has every field said, or named as
  left;
- a number written in the sum itself, `(+ words 5)`, or as the count of a
  fill or a copy, stays in what the place names: a buffer, a field of
  several, a record in a record, or one field. A count that is written
  there with `size-of`, or as a shift by the thing's size, is refused as
  bytes;
- `mem-new`, `frame-new` and a vector give the room that was asked for,
  or stop;
- the language's own forms and the prelude's work each operand out once,
  no `for` has a step of 0, and nothing in it sets its counter;
- a function's value whose type is a signature's name is called by that
  signature, and one that was never set stops the program;
- a texture is given for a texture, and so with everything that a host
  numbers;
- an `(@ T)` was never a plain number, nor bytes that are said to hold
  places, unless a `sure` says so (row 16);
- a vector's count and room, and what a map, a table of atoms and an arena
  keep of themselves, are set by their own library alone (row 18);
- nothing jumps or returns out of a form that puts something back,
  `with-undo` or `with-frame`, before it does;
- a first ctrl-C leaves the heap and its lock whole. A second one, while
  the first is still unheard, may not (8.2).

Somebody held the joined compiler to this list, but for the two that name
rows 16 and 18, with some 400 programs by hand and tens of thousands at
random. Four things broke, all of them mended in it for 387 bytes, and this
is the list with the words put right.

It may *not* be sure of the rest, and the manual should say so in one
place:

- *That an `(@ T)` which is read was ever set.* A buffer is zeros, and
  says `unset` where that is no place (row 17); a new element holds what
  was there. `new` helps, and checks (9.1).
- *That a record in a buffer, or one that `vec-push!` gives, is of its
  kind before its number is set.* Zeros are the kind whose number is 0.
- *That the last clause of a `case-is` with no `else` is of its kind.* It
  takes what is left. Checks help (9.1).
- *That an index worked out as the code runs is inside its buffer*, or a
  written one that comes by a `let`, a cast, a `for` or a function.
  Checks help, but not in the bytes of a written string: every build takes
  `(set! (^ (+ (str-bytes "abc") 5)) 90)`. An index that is out can read
  any number as a function's value or a handle, too.
- *That a `for` ends.* With a step of more than 1 it goes round for ever
  if its end is within a step of the type's last number, `(for (i 0
  2147483647 2) ...)`.
- *That memory is still there.* The heap that checks helps.
- *That a product `(* w h 4)` did not wrap before it was a size.* A
  `mem-new` that takes the counts apart helps (5.8).
- *That two places given to a function are two things.* Nothing helps.
- *That threads agree on a word.* The library's atomic layout helps
  (10.3).
- *That what a host writes stays inside.* Nothing yet (9.1).
- *That a `memory.copy` or `memory.fill` over a record leaves it right.*
  `new` helps.
- *That nobody sets a library record's fields*, but for the vectors, maps,
  atoms and arenas that row 18 closes. Without it `(set! (vec.count v) 9)`
  is taken, and the vector then gives what is past its end.
- *That a throw or a trap leaves nothing half done.* An undo that it
  passes is not run. Ctrl-C is a trap: it spares the libraries of 8.2 and
  nothing else.
- *That in a session a record made before its layout was given again has
  the new shape.* Make it again.

So the honest sentence is: *an `(@? T)` is asked first, and a kind is true
at its test, by construction. An `(@ T)` that was never set, bounds and
freed memory are found where a run with checks goes. The rest is the
writer's.*

**The open words**, which say that the writer answers for something:

- `(sure x "why")` and `(sure-is k x "why")`: where a test costs too much.
- `unset`: a variable or a buffer that is given before anything reads it;
  in `new`, the fields that are set next.
- `((@ T) x)` of a number, or of a place of another thing: allocators,
  codecs, the host. With row 16 those that can make a false place stand
  under a `sure`, and are counted with them.
- `(host-func ... -> never ...)`: that the host does not come back.
- `(place-of (def.kind d))`, of the field that tells a kind: a kind's
  number that is read from a file.
- `memory.copy`, `memory.fill`, `memory.init`: buffers, codecs.
- `mem-free`, `heap-free`, and what ends in `-free!`, `-drop!` or
  `-reset!`; `frame-mark` and `frame-back!`: who owns memory.
- `mem-new`, `frame-new`, `vec-push!`, `vec-end`, `vec-added!` and
  `map-place!`: room that is filled later.

**What decided each question here.** Your rules, in this order where they
pull apart: no cost in a normal build; what the compiler can find by
itself is welcome; a mark that must be written everywhere is not; layouts
are the writer's, with nothing hidden in them; no old form is left at the
end; the compiler stays small and quick.

And one measure for all of it. *A refusal* goes in without a fault on
record only if it is cheap, nothing is written at right places, and a
promise of the list above rests on it. *A feature* that asks for anything
more waits for a fault.

# 3. Facts

## What the programmer sees

```scheme
(unless (is? fn d) (return none))
(value-taken! (sure-is fn d))     ; today
(value-taken! d)                  ; after

(while (and last (instr.next (sure last)))       ; schwa/expand.schwa
  (set! last (instr.next (sure last))))
(while (and last (instr.next last))
  (set! last (instr.next last)))
```

A test at the top of a function is enough for all that follows. The
module is the same to the byte. The facts refuse one thing that builds
today: a `sure` of what they know (part 4).

And a variable of the module that is given once, before anything reads
it, says so once:

```scheme
(var c-atoms (@? atoms) none)     ; today, and (sure c-atoms) 161 times
(var c-atoms (@ atoms) unset)     ; after, and c-atoms
```

## The rules

**A fact is what is known of the value that a variable has now.** Of a
place there are two: it is not none, and it is of kind K. (Checked builds
know a third, of numbers: part 9.) A variable is the function's or the
module's. All of its names share its facts. A field has none: read it
into a variable.

A fact is no type. `type-is?`, the T of an `(any T)` function and the
type of a `let` stay what they are. A fact is looked at only where the
type alone would be refused.

1. **A set** gives the variable the facts of the new value, whatever name
   it is set by. So do a `let`, a `local.tee` and `(br loop x v)`. A
   place moved by a number is a place if it was one.
2. **A test** tells its variable in each branch: `x`, `(!= x none)`,
   `(is? K x)`, `if-is`, `case-is`. `not` turns it round. `and` tells all
   of its tests where it holds, `or` where it fails. A later part of an
   `and` knows what the earlier ones showed.
3. **Where ways meet**, what each of them knows is kept. A way that never
   comes back does not count: `return`, `break`, `continue`, `br`,
   `throw`, `unreachable`, and a call of a `-> never` function.
4. **A loop** forgets what its body sets. The test in its head tells it
   again at each turn. So a variable that a loop moves must be an `(@ T)`
   by its type. After a test of v write `(let ([p (@ u8) v]) (while (< p
   end) ... (set! p (+ p 1))))`. With `[p v]` p is an `(@? u8)`, and is
   forgotten in the loop.
5. **A call** that is not written out inline ends what is known of the
   module's variables. So does the start of every loop, since a host may
   run code there. A function knows nothing of its caller.
6. **A clause of `try`** knows only what the body could not have changed.
7. **`(sure x)`** and `(sure-is K x)` make it known until the next set.

That is all that the manual needs. A test of the number itself,
`(= (def.kind d) def-fn)`, tells nothing: write `(is? fn d)`, which is
the same bytes where d is an `(@ def)`. A test that is kept in a flag tells
nothing either, `(let ([has (!= a none)]) (if has ...))`: ask `a` itself.
And in the prototype a `let` that only gives a number a place's type, `(let
([q ((@? node) a)]) (when q ...))`, still has a q that may be none in the
body. That is to be mended before this lands.

**`unset`** stands for the first value of an `(@ T)`. It writes 0. The
type is then a promise that no read comes before the first set, made once
where the variable is defined. The promise is for each thread: a variable
is each thread's own, so one that `main` gives and a pool's work reads
stays `(@? T)`, or goes by the work's argument. Only a module's variable
can be `unset` (of a `let`, see 5.9). It is refused for any other type: "x is
unset, which only a place that can't be none begins as". `(set! x v)` of
what may be none is refused, and so is a test of x for none, both as
today. `(var x (@ T))` with no word is not taken, for a promise should be
seen. `((@ T) 0)` as a first value, which is taken today, becomes `unset`
and is refused after that.

## What is said when a fact is missing

Today's words, with one sentence more where the writer did test, and the
fact is gone. Of 493 `sure`s that an earlier form of this left in
`schwa/`, 75 stand after a test of the same thing, so people will meet
this:

```
f: node.value: (@? node) may be none: ...; a test of a module's variable
holds until the next call or loop: read it into a let
f: use wants (@ node), has (@? node); a field is not remembered: read it
into a let
```

Without the sentence the quickest edit that builds is `(sure cur)`. A
third is to be built before this lands, for rule 4 makes it the likeliest
of all, of a variable that a loop sets: "p is set in this loop: say its
type where it is made, [p (@ u8) v]". Today's words there, "a test makes
(@ u8) of it", mislead somebody who did test.

## Where it holds

- *Shaders*: nothing to know; their places are never none.
- *Sessions*: within a function. Nothing is kept between statements.
- *Interruptible modules and threads*: the same rules. No other thread
  sets an instance's variables.
- *Inline functions*: judged once, by themselves, and not again where
  they are written out. An `(any T)` one is asked at each call.
- *Other memories*: a fact is of the variable, wherever it points.

## How it is built

When a function's code is whole, one walk goes over it, forwards. It
needs no solver and no search. The expander leaves notes in the code
("this must be an `(@ fn)`", "if this holds, x is an `(@ fn)`"), and the
walk settles each. Nothing is written for a note. If one is not met, the
function is expanded again with that note refused where it stands, so the
words, the line and the "in" lines are today's.

`schwa/known.schwa` and `meta/known.ss` hold the same rules in the same
order. The Chez compiler needs them too: it builds schwac, whose source
will rely on them. A random generator holds the two together, and each to
a record of what really was in the variable: 16.8 million facts, none
false. The skeptic's own generator, unlike it, checked 120,000 more over
5,800 programs: none false either. Before its repairs the prototype had
faults that these found, so they stay in the suite. One more was found by
hand, in the joined compiler: what an undo set was taken for the value that
waits for it (8.1). It is mended, and the generator writes undos now.

**It rests on two other pieces.** The prototype refused a write to `d`
in `(when-some (e d) (when-is (f fn e) (set! d other) ...))` because `f`
could then refer to a different kind. On `schwa/checked` the match names
keep the address they tested and the assignment to `d` is legal. See
[match semantics](schwa-manual/places.md). Part 5 also requires that a
record's kind be set only through a place of that kind. Without it a write
of another kind's number after the test goes unseen. A build that checks
`sure-is` (9.1) would stop at the one that follows, and with facts there
is no `sure-is` there.

## Cost and sites

These are of the prototype of facts alone, unless a line says otherwise.

| | |
| --- | --- |
| schwac | 237 bytes for `unset`, 8,246 for the walk and its words |
| the console | 9,106 for the two, of its 341 KB |
| time to build | 0.6% more on one source; part 1 has it for all rows |
| the Chez compiler, building schwac | 754 ms, 728 before |
| 110 modules of the tree | the same bytes |
| `sure`s gone by `unset` | 1,268, by changing 93 variables |
| `sure`s gone by tests | 485 in `schwa/`, 28 elsewhere |

Of the 8,246 bytes 283 are the two sentences above, and 572 a report that
lists each `sure` by whether something shows it, by the word `sures` after
the targets. It is for the scripts below, and goes when `trusted` comes
(part 4). Random
programs held the last form to what really was in each variable: 92,816
claims over 4,440 programs, none false. In the joined compiler 1,954 more
functions, with undos in them, were held to 651,422 reads: none false.

`unset` is the best bargain in this document. The walk costs 35 times as
much for fewer, but only it takes the `sure-is`es, and only it helps code
that is still to be written.

## Moving over

First both compilers. Then two scripts, which are written and were run:
`given.py` finds the variables that can be `unset`, by building;
`take.py` asks schwac which `sure`s are known and takes them out. The
moved tree gave the same schwac, by schwac and by the Chez compiler.

`unset` moves a promise from 1,268 places to 93. It does not end it. A
record in the module itself, `(buffer found (vec i32) 1)`, promises
nothing: some 43 of them could be that. It is wrong where somebody keeps
the old record, so a script can't decide it. Do it by hand, later.

## Not chosen

- *Facts of fields.* A call or another thread may change them. 27 sites.
- *Facts that outlast a call.* 7 more of 2,060.
- *Facts kept while the forms expand*, with no walk. It works, for 4,895
  bytes, but numbers need finished code, so there would be two sets of
  rules.
- *`(shown? x type)`*, to ask for a fact in code. Only a test wants it.

# 4. A `sure` that is left is a warning

## What the programmer sees

```
schwa/link.schwa:591: warning: name-in-module: nothing shows that
(def.lib f) is a place: read it into a let and test that, or say why,
(sure (def.lib f) "why")
```

That is of a field, a call or a module's variable. Of a function's own
variable it says "test it, or say why". The edit here is `(let ([home
(some-or (def.lib f) (unreachable))]) ...)`.

The module is written all the same, and the exit status is 0. With the
word `strict` after the targets each is a mistake. `./build test` says
`strict` once the tree is clean, and stays so.

## The rules

1. **A `sure` or a `sure-is` that says what is known without it is
   refused**, always, by both compilers, a reason or not. "worth: sure: n
   is known to be an (@ node): say n; if refused, let [name (@ node) n];
   and so at line 7". One message names all the lines of the
   function. If it stayed, the test above it could be deleted later, and
   the `sure` would turn into a promise that nobody made.
2. One that is written once may be in the code more than once, by a macro
   or by `unroll`. It is refused only if it is needless in every copy.
   What a macro's template makes, the body of an `(any T)` function and
   code that is never reached are not held to rule 1. An inline function
   is judged by itself. If every caller has tested, its parameter should
   be an `(@ T)`.
3. **`(sure x "why")`** says why. The reason is a string, written out and
   not empty. It costs no byte, and it is listed (below), so that somebody
   can read them all.
4. **One that nothing shows, and that has no reason, is a warning.** With
   the word `strict` it is a mistake.
5. A place that is cast to a number, or to a place of bytes, and back to
   a place, `((@ T) (i32 p))` of a p that may be none, is said too. It is
   how one would silence the warning without knowing it. The prototype's
   own author did it twice.
6. Only files under the folder that is built are warned of. Of a library
   found by `--lib`, one line with a count.
7. Up to 20 are said, and then how many more. In a session the warning
   stands with the answer to the definition.
8. schwac says the warnings. The Chez compiler does not: a warning
   changes nothing that is built.

A guard that is added makes the `sure`s below it mistakes. That was tried
on three functions, as a writer would: every message named the right
line, and the edit was to delete one word each time.

Two comparisons go the same way, for the type has answered them. `(= p
none)` of an `(@ T)` is refused, "(@ node) is always a place, and is never
none", and so is `((@ T) 0)`.

**The warning comes last, after the tree's own are gone.** Somebody read
30 of the `sure`s that will be left and wrote a reason for each. 8 were
reasons. The other 22 wanted an edit: a type, a `let`, or `(is? fn d)` in
place of `(= (def.kind d) def-fn)`. A warning that comes first would get 22
strings that say "it is set by now", and hide the 8. So the edits come
first, by hand, and the warning on the day that the tree has none left.

**Should a bare `(sure x)` then be refused**, so that `(sure x "why")` is
the only form? I would wait with that until the warning has been there for
a while. It is one line in each compiler then.

**`trusted`**, a word after the targets as `places` is, lists the open
words of part 2 that a module uses, by file and line: each `sure` with
its reason or without, each `unset`, each cast to a place of a record or
of a place, each `memory.copy` and its like, each `mem-new` and what gives
memory back, and each `place-of` of a field that tells a kind.

**The first use of a warning can be a smaller one**: names and imports
that nothing uses. There are 13 and 74 in the tree, each is cleared by
deleting it, and WISHLIST.md has waited for a kind of message that lets a
module be built.

## What becomes of those that are left

When they were sorted there were 471 in `schwa/` and 119 elsewhere, 69 of
those in tests:

| | `schwa/` | elsewhere |
| --- | ---: | ---: |
| of a module's variable | 189 | 70 |
| of a field | 117 | 29 |
| of a variable of the function's own | 123 | 12 |
| of what a call gives | 33 | 8 |
| of something else | 9 | 0 |

The tests have more now than they had, 175 where it was 74, since they are
of `sure` itself and of functions that a host calls. In this order:

1. A type that says so, `(@ T)` in the field or the result; or read it
   into a variable, and test that. One test often does for many: `(sure
   said)` stands 10 times in one function of `schwa/build.schwa`.
2. Where it can't be none, a test that stops: `(unless x (unreachable))`
   once for all that follows, or `(some-or x (unreachable))`. A script
   made 456 of the 471 into tests: schwac grew by 3,044 bytes, 0.8%, and
   no time could be measured.
3. The other 15 are in getters and macros that are written out everywhere.
   With tests in them too schwac is 28 KB more. Those say why; 9 have
   their reason already.
4. A place and a count, where the count may be 0, such as the text of
   nothing written: give a place that exists, `(if (vec-count t) (vec-at t
   0) (str-bytes ""))`. It is true, no caller changes, and it is 12 bytes
   once. Two of today's false `sure`s are of this kind, `text-start` and
   `queue-start`.

It is hand work, a file at a time, and it finds things: five of today's
`sure`s are false (part 12).

**Numbers made places** are what is left after that. The joined tree has
1,230 casts of a worked-out number to an `(@ T)`, 988 of them in `schwa/`,
whose forms and records are kept as numbers in lists. None is warned of
by the rules above, for an allocator is written so. Most should get their
types, a file at a time: a `(vec (@ form))` in place of a `(vec i32)`. Then
what is left is said under a `sure`. That is row 16, and 9.6 has the
numbers.

## Cost

1,970 bytes: 1,270 for refusing a needless one, 320 for the comparisons
with none, 250 for reasons, and 130 for a set by a name that a test gave.
A build of the widgets takes 1% to 2% longer. The warnings themselves,
`strict` and `trusted` are not built: about 500 bytes for unused names and
750 for the rest, both estimates.

# 5. Mistakes refused at once

Each of these is a mistake that the compiler can see as it stands, at no
cost in a module. They are built in both compilers, and were tried on the
117 modules of the tree that build. All of them are in the joined
compiler. The sizes in the headings add up to 3,763 bytes. Of
those 320 came back, for the shader writer's own check is not needed any
more, and 320 came with row 10. The rest is row 1, 3,130, within a few
bytes. One fault was found in code that is
there, a test's (5.1); the gain is in code still to be written. Three of
the seven memory faults on record were of the first kind.

In all of them, a *written number* is one in the source, a `const` that
is one, or an operator of two of them. A `let`'s variable, a typed number
and what an inline function is given are none, for a program may test
those first. A branch that a written test drops is not looked at.

## 5.1 A place moved by bytes (518 bytes)

`(+ p i)` moves by i things. Here `p` is an `(@ i32)`:

```
f: +: a place moves by things, and this count is of bytes: i things on
is (+ p i), n bytes on is (+ ((@ u8) p) n), and i groups of things
(+ p (* i 4))
  in (+ p (shl i 2))
```

*Rule.* In `+` and `-` of a place whose thing is N bytes, N over 1, an
operand may not say bytes. It does if it is `(size-of ...)`; or `(shl x
k)` of a written k with 2^k = N; or a sum, a difference, a product or a
`shl` with one of these in it.

Three faults of this kind are on record, all of them silent. One was by
`size-of` and two were by a shift. The shift's rule found a fourth, in
`tests/meta.ss`, which had gone four words for each i since its `names`
became a place. Seven right lines of the tree meant groups, of two
channels or of eight words. `(* round 8)` says that better than `(shl
round 3)`, and is as many bytes.

*Not caught:* `(* i 4)`, which is how groups are said, and a count that a
variable brings.

## 5.2 A cast that drops the question mark (171)

`((@ i32) (find))`, where `(find)` may be none, is a `sure` that does not
say so:

```
f: (@ i32): (@? shot) may be none: it is compared by = and !=, and a test
makes (@ shot) of it
```

No site anywhere.

## 5.3 Numbers that can't be right (216)

- `shl`, `shr`, `shr-u`: a written count is from 0 to below the bits of
  the number or the lane. "shl: a shift is by 0 or more".
- `/`, `/u`, `rem`, `rem-u` of whole numbers by a written 0. "/: by
  zero".
- 300 stored by `^` through a place of 8 bits. "300 doesn't fit ^, a
  thing of 8 bits". A field refuses it already.

A constant 0 that is tested in the same `and` after something unknown,
`(if (and (> n 0) (> cells 0)) (/ n cells) 1)`, is refused though the
division never runs. The manual says to test the constant first. No site.

*Not built*: refusing a whole number that a float does not hold
(16777217 for an f32). 297 bytes, no site, and it refuses the usual
`(/ x 4294967295)`. But one fault under it is real: from 2^63 on the two
compilers read a whole number differently, and schwac takes 10^19 as a
negative float. Mend that by itself.

## 5.4 A written end past what a place names (605)

`(memory.fill names 0 32)` of `(buffer names i32 4)`:

```
f: memory.fill: this is past the end of names, which holds 4
```

*Rule.* Of a place that is known as the module is built, a buffer's or
data's name moved by written numbers: a read or a write with all of its
bytes must end inside; and so must
`memory.fill`, both places of `memory.copy`, and where `memory.init`
writes, for a written count. A count below 0 is past the end. A place
that was moved by a number given to an inline function is let go, for the
function may have tested it.

The same holds for a smaller thing that a place names:

```
+: this is past the end of row.cell, which holds 4
  in (+ (row.cell r) 5)
```

*Rule.* A field of several, a record in a record, and one field by
`place-of` are each held to their own bytes. The place just after is one to
compare with. A cast, `((@ i32) (row.cell r))`, says that what follows is
meant. It was a hole in what part 2 promises: `(set! (^ (+ (place-of
(fn.index f)) 1)) 2)` wrote over a record's kind.

*Not caught:* an index that is worked out; the same through a `let`; a
right `(+ cell 5 k)` with k below 0 is refused, and is `(+ cell k 5)`.

No site is past an end.

## 5.5 A copy of one thing over another (223)

```
f: memory.copy: one place is of spot and one of tone: ((@ u8) p) is a
place of bytes
f: memory.copy counts bytes, and this is no whole number of i32: ...
```

*Rule.* The two places are of one thing, or one is of bytes. A layout
and its base are one thing here. A written count is a whole number of the
things at each place. Two lines of tests change
(`tests/clip.schwa:50`, `tests/sound.schwa:63`).

`memory.fill` over a record with an `(@ T)` in it is refused too, once the
makers use `new` or `set-all!` (part 7), for 223 bytes: "memory.fill: pin
holds a place, which is never none". Seventeen fills of the tree did it. Bytes
that are no record yet say so, `((@ u8) p)`.

## 5.6 A record's kind, changed under its name (1,240)

`(if-is (f fn d) ...)` says that f is an `fn`. Anybody can then write
another kind's number into the record. Facts trust such names further than
today, so this comes before them.

```
f: def.kind tells a record's kind: it is set by a place of that kind, to
a number of the kind's that is written out. Of a record that is no kind
yet, (fn.kind ((@ fn) (i32 d)))
```

*Rule.* It is for a family whose kind is one plain field of the record
itself, as `(sum-layout (def d) (def.kind d) ...)` has it. That field may
be set only through a place of a kind that the sum names, to a written
number of that kind's, compared as the field will hold it: 200 in an `i8`
is -56. A layout that begins with a kind counts as that kind. It holds in
the module's own memory; in others no kind can be asked. Nothing is added
to the record. `(^ (place-of (def.kind d)))` is the open word, for a
number that is no kind's or that was read from a file.

*What is right and refused:* a number chosen as the code runs, `(set!
(disc.k d) (if n 1 3))`, also where both are the kind's; a number that an
inline maker is given; a record that becomes another kind, as one that is
freed does. Each takes the open word. No site.

*Sites.* Eight places set such a field, all right. Two change, the
compiler's `def-new` (`schwa/defs.schwa:1006`), which becomes a macro and
takes 17 `sure-is`es with it, and `say-of` (`ggg/sound.schwa:201`).

*Other families.* PLACES.md also lets a kind be some bits of a field, two
fields, or a field of a record in the record. A rule for any expression
was built, 269 bytes more. It still let a wrong kind through where the
field is in an inner record, and could leave a string in the module. One
test of the tree has such a family. The manual says that such a
kind is the writer's word, as today.

*A family has no size.* `(buffer ds def 4)`, where an `fn` is longer than
a `def`, writes over its neighbour when one of them becomes an `fn`. So a
buffer, a field, a vector or a `size-of` of a family with longer kinds is
refused, and so is a copy by such a place, and `(+ b 1)` and `each` where a
longer layout begins as b's does. The `sum-layout` must stand before what
has room for one. This is 293 bytes. A buffer of a base
that others begin with takes a layout of its own, `(layout plain (sub
base))`. No site but the compiler's own `def-room`.

The rule on the number is 947 bytes, and not the 440 that an earlier form
of this document had. 301 of them are the message, which names a kind that
would be right.

This is the dearest of the refusals, for a fault nobody has met. I
recommend it: without it, "a kind is true" is true only until somebody
writes the number.

## 5.7 A vector that nobody began (10 bytes in a module)

A `(vec shot)` held by value in a buffer or a record is zeros until
`vec-begin!`. A push then writes every element at one place, silently,
since a thing is 0 bytes. `vec-reserve!` stops instead, on the way that
grows. 40 vectors are held by value, and all are begun today.

## 5.8 Mends of the libraries, with the rest (0 bytes)

`map-free!` and `atoms-free!` write 0 over the field that they freed, as
`vec-free!` writes none, so that a later use finds nothing rather than
what somebody else keeps there. `vec-add!` and `map-set!` work the value
out before they find the place, so that `(vec-add! v (more! v))` is right.
`mem-new` takes several counts and multiplies them itself with its stop,
`(mem-new who u8 w h 4)`, since a product that is written by hand can
wrap. None of this costs the compiler a byte.

## 5.9 A place that was never given (780)

This document's own reviewers wrote programs that keep to every rule
above and still use address 0 as a place, with no open word. These close
them. All were built in both compilers and tried on every module.

- `(let ([p (@ pt)]) ...)`, `struct.new_default` and `array.new_default`
  of what holds an `(@ T)`, and an `i32.store` of a number through a place
  of a place: refused already, by the fixes of this branch.
- A written 0 or `none` made an `(@ T)`, wherever it stands: "(@ pt): what
  is at 0 is none, and (@ pt) is always a place".
- A cast from one kind of a family to another, which it can never be, and
  `((@ (@ T)) p)` of an `(@ (@? T))`. One walk asks both, and looks through
  places of places and a layout's types: 380 bytes. Four lines of the tree
  change.
- What a host gives may be none, so it says `(@? T)`: the result of a
  `host-func`, a `host-var`, the parameters of a `host-tag`, **and the
  parameters of a function that the host calls**. An argument that
  JavaScript leaves out is 0. "f: what the host gives may be none: say (@?
  u8)". 51 functions change, all in tests. What a host calls by a table or
  a reference is not seen.
- `(each (w words 6) ...)` of a buffer of 4. 116 bytes, the price of
  `known?`, which part 6 needs too.
- `vec-init!` takes the size of a thing as a number, and can be given a
  wrong one. All 32 uses can say `vec-begin!`, which works it out from the
  type, so the library keeps `vec-init!` to itself.

## Not chosen

`(for (i 5 0) ...)`, which runs no turn: harmless, and right inside an
inline function. One host function said with two types: 260 bytes and no
harm to memory. An index that is always outside, found by a walk: none in
the tree.

## 5.10 What a place holds is read by `^` (169 bytes fewer)

```
f: i32.load: (^ p) is what an (@ i32) holds, and (^ (+ p 1)) is the next
  in (i32.load p)
f: offset=400 is not in schwa: (+ p 1) is the place of the next thing, and
what a place is of says how it is aligned
  in (i32.atomic.load offset=400 p)
```

Today `(i32.load p)` and `(^ p)` are one instruction, and `offset=` moves a
place by bytes with no cast: `(i32.load offset=20 names)` of four words is
taken, and reads past them. After this there is one way.

*Rule.*

1. The plain loads and stores have no name in schwa: `i32.load`,
   `f64.store`, `i32.load8_u` and the others like them. `(^ p)` reads and
   `(set! (^ p) x)` writes. For another type, cast the place: `(^ ((@ i8)
   b))`.
2. `f32x4.load` and its five kin, which were words of schwa's own, are
   gone too.
3. `offset=` and `align=` are gone from every instruction. `align=0`
   crashed schwac and hung the Chez compiler.
4. `place-of` is of a field or of a `^`.
5. `(+ p k)` under a load or a store is still one instruction, where k is
   written and the distance is 0 to 16 bytes.

What is left by name is what `^` can't say: atomics, lanes, a load that
spreads or widens, and two narrow ones of an `i64`. 119 are left in the
source, and 1,106 were moved.

*What it costs a writer.* Somebody who knows WebAssembly's names makes one
edit more. `(i32.load8_u p)` checked the width where it was used, and
`(^ p)` trusts the place's type. Anything further on than 16 bytes, or in
another memory, is one addition more than `offset=` was. Of the 235
`offset=` in the tree 22 are further on than that. Row 19 takes the
addition away (9.6).

*What it gives.* Of twenty changed places of `ggg/`, drawn by lot, nine
read better, ten only differently, and one worse, which was mended. So
reading alone would not pay for 1,106 moved forms. The end of `offset=`
does, and a smaller compiler. Refusing only `(i32.load p)` where `^` is the
same to the byte would cost 637 bytes more, and leave two ways.

`fetch` is 322 bytes smaller by it, the widgets 94.

# 6. Worked out once

## What the programmer sees

`(inc! (^ (pick!)))` calls `pick!` once. Today it calls it twice, reads
one cell and writes another, and says nothing. A `for` with a step that
is worked out as the code runs works it out once, writes its body once,
and stops on a step of 0 instead of going round for ever.

## First, a fault of today (157 bytes)

An inline function that is given a number, with a `for` in it, does not
build in a file that has a variable named `end`: "the macro for wrote end,
which is no word of its own". Both compilers take a `let`'s name for a use
of a macro when they look at what an inline function sets. The new `for`
has more such names, `last`, `down` and `by`, and four modules of the tree
have a `last`. So this comes first. It covers `let`, `if-some`, `if-is`,
`case-is` and `unroll`.

## `inc!` and `dec!` (269 bytes)

They stay macros of the prelude. A new word asks whether working the
operands of a form out again only reads and computes:

```scheme
(if (repeats? place)
  (then (set! place (+ place by)))
  (else (let ([at (place-of place)]) (set! (^ at) (+ (^ at) by)))))
```

`repeats?` is known as the module is built. `place-of` takes `^` too. Of
the tree's 834 targets one calls a function, in a test, and no module
grows. A target that only reads,
through a collector's struct or array too, is written twice as today. One that
calls inside such a struct is refused, "place-of: what the collector keeps
is at no place: a let names what finds it"; there is none. Because
`place-of` is the open word of 5.6, the macro first asks that a `set!` of
the place would be taken.

The first design made `inc!` a form of the compiler's own, for 1,070
bytes. The macro gives the same answers in 19 probes for 294, and any
macro of the writer's can use the word. `inc!` is not atomic, and the
manual says so.

## `for` (260 bytes, all for one rule)

`(known? x)`, true where an `if` would know x as the module is built,
lets the prelude choose: a known step makes today's loop, to the byte; an
unknown one makes a single loop that goes by the step's sign. Nine nested
loops by an unknown step go from 33,507 bytes to 518.

- **The body can't set the counter.** "i is const here, as what a for
  counts by is: (break) ends the loop, and a while sets its own". It is
  `const` in the body, which makes no variable and no byte of a module,
  and `each`'s name is too. An inner `let` of the same name is another
  variable. One loop of the tree did it, of 1,476: the linker's, which
  ended itself so, and says `(break)` now.
- A step that is known to be 0 is refused: "for: a step of 0 never comes
  to the end". One that is 0 as the code runs traps; in a shader it ends
  the function for that pixel or vertex. Today a loop over an
  empty range with a step of 0 does nothing; it would stop. No site.
- The step is worked out once. A body that sets the step's variable no
  longer changes the walk. No site.
- A step that names the loop's own variable, `(for (i 1 100 i) ...)`, is
  refused. Today it is read again at each turn, so that loop doubles i
  and runs 7 turns; worked out once it would run 99. No site.
- A loop of a very small body by an unknown step is 17% to 25% slower in
  V8's normal mode. None of the tree's 9 such sites is so small, 7 of
  them in tests, and the sieve is a little faster.

A `for` that ends within one step of 2^31 still wraps, as today. Counting
the turns ahead is right for every range, for 22 bytes a loop; take it if
the wrap is ever met.

## Not chosen

`static-if`, which the other review wants so that a branch left out is
still checked. Every known `if` of the tree was expanded both ways. Of the
59 that are written by hand, one hides a mistake, in a test that means
it.

# 7. Records made whole

## What the programmer sees

```scheme
(func (doc-new) -> (@ doc)
  (new none doc
    [blocks (vec-of none passage)] [words (arena-new)]
    [gathered (text-of none)] [kind doc-text] [depth 0] [mark none]
    [fresh 1] [laid-w 0.0] [laid-px 0.0] [laid-maker none]
    [laid-count -1] [tall 0.0] [wide 0.0]))
```

Leave `[depth 0]` out, and it does not build: "doc.depth is not said".

Three real faults were of a field read before it was set. `doc.depth` is
one of them, still on `main` and mended in this branch: the depth of a
text's first paragraph was whatever the freed memory held.

## The forms

```scheme
(new who layout [field value] ...)                ; every field
(new who layout zero (field ...) [field value] ...)
(new who layout unset (field ...) [field value] ...)
(set-all! layout place [field value] ...)         ; a record that is there
```

`new` is a macro of `ggg/heap.schwa` and `set-all!` one of the prelude.
The compiler gets one form that writes no code, `(every-field layout
field ...)`. It refuses the module unless each field of the layout is
named once.

`zero` fills the record with zeros first and names the fields that stay
so. A bare `zero`, for all the rest, was dropped: a field that is added
later would be 0 with no word said. 35 makers of the tree have such a
list, and 29 of them name 8 fields or fewer.

## The rules

1. The fields stand in any order. Those of a `sub` layout's base are
   said too. "link.n is said twice"; a wrong name is said as today.
2. The values are worked out in the order written, and each is stored
   before the next. 11 places in the tree read a field set just above,
   and want the new value.
3. `zero` can't name a field that is an `(@ T)`, nor one that holds such a
   place somewhere inside: "pt.at can't be zero: it holds a place, which
   is never none". Nor can it name the field that tells the kind, unless 0
   is this kind's own number.
4. `unset (field ...)` names what is left as it is: a vector that
   `vec-begin!` makes next, an array, room for scratch. *Nobody checks that
   it is set later.* It says "left alone", so do not use it for a record
   that a maker has just filled with zeros. `zero` and `unset` may stand
   together, `zero` first. `[(x y) (call)]` sets two fields from one call.
5. The room is taken first. If a value throws, the block is lost to the
   heap, as today; an arena gets it back at its reset.
6. A value must not grow the vector that the place is in:
   `(set-all! pt (vec-push! v) [x 1] [y (more! v)])`. 9.5 would find it.
7. A place that is known as the module is built stays held to its buffer,
   in `set-all!` as in `set!`.
8. `set-all!` asks that its place is of the layout, or of one that begins
   with it. Without that, `(set-all! pin p zero (x y))` of an `(@ i32)`
   would fill past it, with no open word.

In a session, a layout that gets a new field makes each `new` of it a
mistake, so the layout is refused until its makers are given in the same
statement, `(begin (layout ...) (func ...))`. The manual says it.

## Cost and sites

865 bytes of schwac, 20 of them in its own makers. A form of the
compiler's own, which the first design wanted, was 1,868. The checks and
the messages belong in the prelude, where a `static-assert` costs schwac
no byte.

`new` and `set-all!` stand in 133 places of the joined tree, tests apart:
75 say every field, 30 have a `zero`, 23 an `unset`, 5 both. 20 makers
stay by hand:
they go on from a record that another function has filled, and would name
up to 35 fields as left. Modules keep their size, but for the four bytes of
a copy where a maker goes on with its record. The move found two real
faults: a certificate's public key kept as an `(@ T)` that was 0 for a key
of an unknown kind (`ggg/net/x509.schwa`; its size was 0 too, so nothing
was read), and a field of every function, `fn.type`, that nobody ever set
or read.

*Left out:* the name of a base layout for all of its fields, 129 bytes. It
would hide a field that is added to the base, which is what the form is to
catch. *Waits:* a `let` that takes over an inner let's variable, 188
bytes. It ends that copy of four bytes.

**It earned its place when the prototypes were joined.** One had added
fields to records that another had given a `set-all!`. The compiler named
each. The one maker that was still a `memory.fill` said nothing, and was
found by reading.

*What reads worse:* `tls.schwa` names 39 fields in two lists, and sets
none, where one `memory.fill` stood. A bare `zero` would take the names out
of these 35 lists. I would keep them, for the reason above.

`mem-new` stays, for room that is filled later, and is an open word. A
module that has a `new` of its own and imports all of `(ggg heap)` writes
`(except (ggg heap) new)`.

**In a build with checks**, a field that is an `(@ T)` and was never set
is found where it is read (9.1).

# 8. Begun and ended

## 8.1 `with-frame`, and forms that can't be left early (593 bytes)

**Update on schwa/checked.** The implemented
[drawing scopes](schwa-manual/language.md#drawing-scopes)
restore on supported early exits and exceptions. The proposed
`with-undo` restriction below is historical.

```scheme
(let ([mark (frame-mark)]                      ; ggg/json.schwa:337
      [said ((@ u8) (frame-alloc n))])
  (drop (unescape from stop said))
  (let ([same (str-is? s said n)])
    (frame-back! mark)
    same))

(with-frame
  (let ([said (frame-new u8 n)])
    (drop (unescape from stop said))
    (str-is? s said n)))
```

`with-frame` is a macro of `ggg/base`, whose value is its last form's. It
needs nothing of the compiler: the 593 bytes are for the refusal below. It
fits all 11 places of the tree, and the source is shorter at each. The
modules are up to 16 bytes smaller.

**What you see besides.** `with-clip`, `with-transform` and their like set
something and put it back at their end. Today a `return` out of one leaves
it set, with no word, and all that is drawn later is cut by a box that
nobody meant. After:

```
return: it would leave with-clip, which has something to put back at its
end: (block done form ...) in it, and (br done), end it early
```

Nothing is written at a place that is right. Each such macro is made of
one new form:

```scheme
(macro (with-clip (x y w h) body ...)
  (let ([was (clip-push x y w h)])
    (with-undo (clip-pop was) body ...)))
```

*Rules.*

1. `(with-undo undo form ...)` runs the forms, then the undo. Its value is
   the forms', as it was before the undo. It adds nothing to a module.
2. Nothing jumps or returns out of the forms: `return`, `break`,
   `continue`, the `br`s, a jump back to a loop, what a `try_table`
   catches, and the tail calls. A jump to a block that is itself in the
   forms is right.
3. `throw` and traps, ctrl-C too, pass it and undo nothing, as today. For
   `throw` that is meant: messages are made in the frame, and a `with-frame`
   that took it back would have the catcher read a string that is gone.
4. A `check` that fails in a test is over, as a trap is.

*Sites.* Eight macros of `ggg/` with 47 uses, and the 11 of `with-frame`.
None of the 58 was left early, so this mends no fault of today. I
recommend it all the same: the fault is silent and shows far from its
cause, `break` and `continue` are new and make it easy, and the guide's
paragraph that warns of it can go.

*Not caught:* a pair that is begun in one function and ended in another, as
the kit's list views do. There are 26 such begins, and no jump out of any
was found by reading.

*Not chosen:* a form that runs the undo on every way out. It is 1,713
bytes, copies the undo to each, and hides what a `return` runs.

**A type for places of the frame: not built.** It found 3 of 6 planted
faults and none in the tree, would ask for a word on 24 results, and
misses whatever goes through a function. Filling the frame as it is taken
back finds all six, and that is in the heap that checks.

## 8.2 `(uninterruptible)`: ctrl-C leaves no lock held (built)

You approved this one while the rest was being written, so it is built, in
both compilers. It is described in full in the README ("Interrupting
running code") and in schwa-manual/memory.md ("Stopping from outside").

*What you see.* Ctrl-C in a session never hangs the next statement, and
never leaves a map half grown. Before, a session that took blocks of
memory was hung for good after 5 to 15 stops in every run, and a stop in a
growing map lost 24,577 keys. Now 8,400 stops at random moments, in a real
terminal, did no harm.

```scheme
(library (ggg heap)
  (layer 0) (uninterruptible)
```

*Rules.*

1. A library says the word in its header. A module's top file may not.
2. Its functions finish what they have begun, and the first check outside
   them stops the code.
3. They call only the host and libraries that say the word too, and no
   function that is a value. A hook of theirs gets its body only from a
   library that says the word, and they call no hook of a library that
   doesn't: a session could give that one another body. An inline function
   or a macro of any library is fine, since its code becomes theirs.
4. An inline function of theirs is written out in code that can be
   stopped, so it may hold no loop.
5. Both compilers ask all this in every module and every session.
6. **A second request doesn't wait.** The first design had no
   checks at all in such a library, and a reviewer showed what that costs:
   an arena freed three times goes round for ever, and nothing could end
   it. So the checks are there, but they read only the top byte of the
   word that a host raises. A host sets that byte when it is asked again
   and the first request is still unheard. A second ctrl-C, or a second
   Escape in the console, then ends any loop, and the message says that
   something may be half changed. Only what waits in the host itself, as a
   read of a pipe that nobody writes to, can't be ended so.

Six libraries say it: `heap`, `lock`, `base`, `vec`, `map` and `atoms`. The
last two were not in the first plan. `atoms` keeps an index that a stop
could leave half moved, just as a map does, and the others are what these
call.

*With it came* a heap that goes on after a stack that ran out inside it,
in the thread where that happened; a table of names whose old index stays
until the new one is whole; a lock that is let go before the heap says
that memory is used up; a vector that is whole after memory was used up,
in a build with checks too; and a window of the host in C that can be
left while a statement goes round without end.

*Cost.* schwac grows by 1,086 bytes and the console by 1,370. A module that
isn't interruptible is the same, but for 67 bytes where it adds to a table
of names, and some 50 more where it frees one. Looking a name up there got
21% faster, and adding one 11% slower,
4 ns, since both indexes exist while the table grows. A first stop waits
for the library to finish: 2 ms while a map of 200,000 keys grows, 23 ms
for 3 million, 0.3 s for a table of 4 million names.

*The other way that was weighed.* A flag that the library sets as it
begins and clears as it ends needs no rules, and 251 bytes of schwac. But
a library that forgets to set it is wrong in silence, and rules 3 and 4
are what finds that. They are most of the difference in size.

*Left*: `ggg/pool.schwa` holds its lock while it runs the caller's work,
so it can't say the word. A stop there, or a piece of work that throws,
leaves the pool locked. The pool should catch, unlock and throw on; it is
in the list of faults in part 12.

# 9. A build that checks, and proofs

## 9.1 What is checked

```scheme
(buffer shots i32 128)
(func (third [k i32]) -> i32
  (^ (+ shots k)))
```

`(third 200)` returns today what lies after `shots`. Built with `checks`,
the module stops there, and the trace says

```
out/game.wasm: unreachable
  in past:shots[128]:games/game.schwa:3 < third < main
```

The name is the report: what was wrong, of which buffer, how many it
holds, the file and the line. A false `sure` says `sure:FILE:LINE`. No
host changes. The word is the one that the heap that checks has,
`FOR=wgsl+checks`.

*Rules*, outside a shader's code:

1. `(sure p)` stops if p is none. `(sure-is k p)` stops if it is of
   another kind. `case-is` with no `else` stops if no clause fits. (That
   last was in the first prototype, and was lost when all were joined. It
   is to be put back.)
2. A load, a store, an atomic, a lane's load, a field, `^`,
   `memory.copy`, `memory.fill` and `memory.init` stop if they touch a
   byte outside the buffer or data that the place *is of*. The bytes
   touched are what counts.
3. **An `(@ T)` that is none is stopped where it comes to be one**, at
   `none:FILE:LINE`: where a number is cast to it, and where it is read
   from memory or from a variable of the module's. What the host gives is
   an `(@? T)` (5.9). Not where it is used later. So the trace
   names the place that was never set, and not the line that met it.
4. The test stands right before the instruction, after its operands. So a
   store whose value returns or throws is not stopped.

A place *is of* a buffer by how it is written: the buffer's name; what is
made of it by `+`, `-`, a cast, `sure`, `place-of`; a variable that is
only ever given places of that buffer; a parameter of an inline function,
and what an inline function gives. The last matters most: a game writes
`(shot-at i)`, and with it Tailwind goes from 83 tests to 454.

A place that a function was called with, or that was read from memory, is
of nothing, and is not tested. So a test never stops a right program, but
for one that walks two buffers a fixed way apart, which needs a cast
through a number. It may miss a wrong one.

Mistakes that are said as a module is built are the same with checks and
without.

*Not covered.* A string that is written in the code is no buffer and no data
here, and an index past its end is not stopped. A field that is several of a
thing is not held to its own count by an index that is worked out: `(+
(node.marks p) i)` past the field is seen only if it leaves the buffer. The
compiler knows the count, and there are 138 sites. What a host writes is not
looked at: nine host functions write at a place that they are given, at 14
calls. A `needs` before the call would hold the count to the room, but
`args-read` would first have to be told how much there is.

*Cost.* 8,062 bytes of schwac with `needs`, and 2,074 of the console. In
bytes of a module, by the joined compiler, which leaves out what is proved
(9.3). Today's checks are the heap's alone:

| | normal | checks today | checks after |
| --- | ---: | ---: | ---: |
| fetch | 123,000 | 128,622 | 148,830 |
| widgets | 121,826 | 126,570 | 140,899 |
| tailwind | 76,566 | 80,476 | 86,151 |
| fireflies | 34,089 | 37,650 | 41,732 |
| starlings | 557,900 | 561,423 | 563,903 |
| console | 363,085 | 392,785 | 627,908 |
| schwac | 371,157 | 394,120 | 675,858 |

Before the join a schwac with checks built schwac in 193 ms where a normal
one took 121.
A checked frame takes 4 to 6 microseconds more: Tailwind's 12 where it is
7, Fireflies' 9 where it is 4, the widgets' and the downloader's 11 where
it is 6. Nearly all of that is the heap that checks, which a build with
`checks` has today. A game has 16,000 for a frame.

The test for none is the dearest, some 80 KB of the checked schwac. To test
where a place *comes to be*, and not where it is used, makes a checked schwac 5%
larger. It is worth that: it stopped at seven more faults, all of a none
that was called an `(@ T)`. It is what catches an `unset` that is read too
early.

*What it found.* Every program of the tree was built by a compiler that
had checks in it. Run with checks were 15 test modules, the network, the
games, the flock, the sky and two sessions. It stopped at five false
`sure`s, at one record that had no kind, and at no wrong index. Of the two
overruns on record it names one, the gradient of `ggg/gfx.schwa`
(0a14bc1), which wrote past `extras` with no word. The other, a curve's
modulus written a kilobyte away, is caught by the heap that checks, and
5.1 refuses it.

## 9.2 `needs`: what must hold

```scheme
(func (char-at [p (@ u8)] [n i32]) -> (i32 i32)
  (needs (> n 0))
  ...)
```

A normal build has no trace of it. With checks a call that breaks it
stops in `needs:ggg/base.schwa:322 < char-at < ...`. In both, the names
in it are looked up, so it can't go stale when a parameter is renamed.

*Rules.* It stands anywhere in a function's code and has no value. The test
may set no variable: most builds do not run it, and a proof must not rest on
what is not run. Where it is written numbers alone and false as the module
is built, that is a mistake in every build. In a shader it writes nothing.
For a place, write no `needs`: `(@ T)` says it.

It replaces words that are in comments today, about a dozen, and the
guards behind `(built-for? checks)` in the compiler's forms. There is no
`ensure`: a type says what a function gives.

## 9.3 Checks left out where proved

**Nothing has to be written.** The build with checks is smaller and
faster, because the walk of part 3 also knows numbers: from what to what a
variable is. A `needs` tells it more. In

```scheme
(func (total [n i32]) -> i32
  (needs (<=u n 128))
  (let ([t 0])
    (for (i 0 n) (inc! t (^ (+ words i))))   ; no test in any build
    t))
```

i is from 0 to 127, so the read is inside `words`, and no test is made.
Without the `needs` the test stays.

*The rules for numbers*, which go in the manual only if `(proved)` does:

1. A constant is itself. A byte that is read is 0 to 255, and so on for
   the narrow loads. A compare is 0 or 1. `(bit-and x m)` is 0 to m.
   `rem-u` by k is below k. `+ - * shl` work on the ends; if an end
   leaves 32 bits, nothing is known. The rest of the operators work on
   ends that are not negative.
2. `(<u i 128)` gives 0 to 127. `(< i 128)` gives the upper end alone.
3. A loop's variable that is only added to keeps its lower end. The walk
   assumes that, goes through the body, and holds it to each jump back.
   What fails is dropped and the body walked again, four times at most.
4. After a test, what it tested is known.
5. That a place is *one* is known here only by a test, a `sure` or a
   number, and never by its type alone. (The first prototype believed the
   type, and took a branch that runs for dead code.)

Of all lines that touch a buffer 76% are proved. More than half of them are
records at a fixed address, with no index; without those it is 60%. If this
has to be cut, "the address is the buffer's own" is the part to keep: alone it
saves 694 of the 1,169 tests that the whole walk saves.

*Cost.* About 6 KB of schwac, beside 2 KB for the word `(proved)` and its
report (9.4). The console never builds with checks, and hooks leave this
out of it. It takes 29 KB from a checked Tailwind, 26 from the widgets, 21
from the downloader, and 1 to 14 KB from the others. No gain in time was
shown. With all that rows 12 and 13 add beside the expander left out, two
libraries of 13,655 bytes, schwac builds itself 3 ms sooner.

It works: 252 random programs each for ranges and for bounds, and 38,749
places moved by written numbers, with nothing false. I recommend it with the
checks (decision 5). Nothing is written for it, which is what you asked of
facts; and the checks alone were built only once, in an earlier form, that
the random programs did not run on. What speaks against it: a mistake in
the walk leaves a test out in silence, and it found no fault that the tests
don't find.

## 9.4 `(proved)`: a function that asks for it

A function that says `(proved)` is refused, in every build, unless each
read and write in it is shown to be in room that is known. This is what
stops a stranger's bytes from reaching past a buffer *before* a program
runs. Two forms of it were built.

**Alone** (2,510 bytes over 9.3: the word, its messages, and a report,
`proofs`, that lists what is shown). It
knows the module's named buffers, and that a record that a function is
given is one whole record. So 71 of the 354 functions of six libraries that
touch memory can say it. Nothing in the tree would, for the loops that read
a stranger's bytes work on places that they are given.

**With room** (29,100 bytes more). A function says how much room a place
has, and callers are held to it. This reads one item of a certificate:

```scheme
(func (der-next [at (@ u8)] [end (@ u8)]) -> (i32 (@ u8) (@ u8))
  (proved)
  (needs (room at (- end at)))
  (gives (_ body stop)
    (room body (- stop body)) (room stop (- end stop)))
  ...)
```

Take out the test that two bytes are there, or that the body is, and it is
refused: "it gives (room body (- stop body)): it isn't shown here". `(gives
...)` says what is so of the results. The marks add nothing to a module.

*What it brings.* 235 of about 352 functions that touch memory can say
`(proved)`, 67% where it was 20%. Writing them found two real faults, both
in what any server may cause: an alert and a key update of TLS are read up
to two bytes past what came, before their length is tested (fault 17).
Nothing is done with those bytes. They need none of this to be mended.

*What it costs.*

- schwac grows by 29,096 bytes, 8.6%, on top of rows 12 and 13. A build of
  the downloader takes 24 ms more, 75 where it was 51.
- The six libraries are 741 lines longer: 342 `(proved)`, 311 `needs`, 43
  `gives`, 19 of those `sure`, and 102 functions written another way.
- That is a mark to write everywhere, which is what you didn't want.

*And it isn't sound yet.* Nineteen faults that let something false be
proved were found while it was built, and mended. Then a skeptic, who read
the rules and wrote programs by hand, found nine more kinds. The shortest:

```scheme
(layout one [a i32])
(func (g [p i32]) (proved) (set! (one.a ((@ one) p)) 7))
```

The random programs had found none of the nine in 1.9 million: they test
the sums, and the holes are in where a place's room comes from. The joined
compiler, which has `(proved)` alone and a stricter rule there, refuses six
of the nine. It takes three: a `(start g)`, which calls g and shows
nothing; a place in a second memory; and code after a call of a host
function that says it never returns, and does. `each` can't be proved yet
in either form, and `(room p (- end p))` only of bytes.

**So: wait with both, rows 13 and 15.** A word that says "proved" must not
be wrong in nine ways, and what it found today are two reads that harm
nothing. What would change this: a library that reads a stranger's format
and is new, where the marks are written with the code and not after it.
Then:

1. Mend the nine, each with its test, and teach the generators to make
   records that hold places.
2. Make `each` and a room of any type work.
3. Mark `net` and `crypto`, and not the rest.
4. Let the compiler work out `(needs (room p n))` by itself where it can.
   With nothing written in the libraries this form already proves 120 of
   the functions that touch memory, and half of the `needs` that were
   written are of that one shape. That would be a proof that is found and
   not asked for, which is nearer to your rule. It is not designed.

The prototype is kept, with its generators and the nine programs.

## 9.5 A place that its vector left behind

```scheme
(let ([p (vec-at v 0)])
  (drop (vec-push! v))
  (^ p))
```

```
games/game.schwa:12: p, a place that vec-at gave, is used after line 11,
where vec-push! may move what it is in: find it again after that
```

*What is written.* One word in five fields of the libraries, and nothing
in a program:

```scheme
(layout (vec T)
  [data (@? T) owned]
```

*Rule.* An `owned` field holds a block that the record frees or moves. A
place that was worked out from it is gone after a call that may set that
field of that record. A gone place may not be read, written, given or
returned; it may be compared, or set anew. What a call may set is known
from the callee's code. A ring of functions that call each other may set
what any of them does.

It finds the usual shape, all 16 that were planted, and none in the tree. Such
a fault hides well: a vector's first room is for 8 things, so a short one
doesn't move. Where the place is an operand that waits, `(set! (vec-ref v 0)
(more! v))`, the message is to say another edit, "work out what more! gives
first, in a let"; the prototype's doesn't yet.

*What it misses*: one vector by two names, a place kept in a field or a
module's variable, a vector and a place in it given to one call, a push
in a branch that throws, an element that was popped. The heap that checks
finds a late write in most of these.

*Cost.* 7,279 bytes, and 15% to 18% of a build. The first design hoped to
share the walk of part 3. It can't: this one needs every callee's code
first. So it runs in builds with checks and in `./build test`, and a
normal build never pays. It refuses one right line, in a test,
`(inc! (^ (map-place! counts 7)))`, which part 6 mends.

*Verdict: wait.* Three faults of this kind are on record or in part 12's
list, and it would have found none of them. In fault 6 a vector and a place
in it are given to one call. In fault 13 the queue sets no owned field. And
fault 7 is mended for no byte (5.8). The heap that checks, which is in this
branch, stops 13 of the 16 that were planted. For it speaks that nothing
has to run, and that a program writes nothing. Build it when a place kept
over a push has bitten once.

Freed blocks, reset arenas and frames have no static rule worth its
price. The heap that checks stops a block freed twice at once. What is
read from a freed block, a reset arena or a frame given back is `#x7f`
bytes, a wrong number that a test has to notice. Of 16 planted places over
a push it stops 13 at `(heap-check!)`, so end each test with one. It looks
at what was given back to the heap: a late write into an arena that lives
on is not found, and 210 of the 219 vectors of `schwa/` are in one.

## 9.6 Settled now, so that proofs can come later

Rows 13 to 15 wait. This is what would stand in their way, and what of it
is better changed now, while programs have to be changed anyway. Two
rules decided each line:

- *It goes now only if retiring it later would break programs.* What a
  proof can learn to handle by itself waits with the proof.
- *It goes only if what takes its place builds the same code.* Where that
  costs even one instruction, the old way stays as an open word.

**What trips a proof is one thing: a place that is not what its type
says.** Some 30 small programs tried to make one on the joined compiler. A
place of another kind, or of what may be none, was refused where it was
given. This was taken, and rows 16 to 18 close it:

| What is taken today | Retired by | Programs pay |
| --- | --- | ---: |
| `((@ fn) n)`: any number is a place | 16 | 0 |
| `((@ i32) p)` over places, then a write | 16 | 0 |
| `(buffer pf (@ fn) 4)`: four places, all 0 | 17 | 0 |
| `(set! (vec.count v) 9)` from outside | 18 | 0 |

Two ways are left open. One is a place moved past the end by a number
that is worked out, or a few numbers cast to a longer record of numbers.
That is what `room` proves, and nothing has to be retired for it. The
other is a place kept after its memory was given back, and only the heap
that checks finds that (9.5).

### Row 16: a number made a place is said (603 bytes)

```
f: (@ fn): nothing shows what is at a number: (sure ((@ fn) n) "why")
says so
```

*Rule.* A cast stands under a `sure` where it is

1. of a number, to a place;
2. of numbers or bytes, to a place of something that holds places;
3. of something that holds places, to a place of numbers or bytes, for
   those could then be written over.

All other casts stay as they are: the bytes of a record of numbers, words
as floats, a record as what it begins as. `sure` writes no code, and here
it is no new word. Its reason and its warning are those of part 4, so a
number made a place is listed and counted like everything else that nothing
shows. It says what the cast says and no more: `(sure ((@? T) n) "why")` is
an `(@? T)`, and may still be none. Who knows that it isn't casts to `(@
T)`. Today the same words say "this is not none". `schwa/` has three of
those, and the compiler refuses each until it is changed. One name for all
that the writer answers for is what a proof needs: it may lean on a `sure`,
and must then say so.

*First the types are put right*, or `sure` would stand in 1,800 places and
say nothing:

- `heap-alloc`, `mem-alloc`, `frame-alloc` and `arena-alloc` give an `(@
  u8)`, and what frees or resizes takes a place of any type. This was done
  over the tree: 195 callers kept the number by a cast, 124 frees lost
  theirs. **122 of 124 modules are the same to the byte.** The other two
  are tests that quote their own source.
- A place that is kept in an `i32` field, variable or list gets its type.
  A field, a kept place and a read by an index were built both ways: the
  same bytes. A push to a list of strings is even 25 bytes smaller where
  the list holds places and not numbers. The manual advises numbers today.

| Casts left once allocators give places | libraries, apps, games | `schwa/` |
| --- | ---: | ---: |
| of a number | 140 | 1,671 |
| of bytes, to what holds places | 24 | 48 |
| of what holds places, to bytes | 14 | 28 |

Of the 140, 46 go when `vec-of`, `map-of` and the kit's `memo` give their
type themselves, and most of the variables get one. The heap's own 20,
some 10 in streams, and a few in sound, handles and codecs stay, each with
its reason. A record out of an allocator, the second line, is made by
`new`, or by `mem-new`, which is an open word already. In `schwa/` 442 of
the 1,671 are vectors and maps being made, by a few macros, and the rest
are lists and fields that hold places as numbers.

*Why a cast of a number can't go for good.* An allocator rounds an address
up. Said as a place that is moved, `(+ p (bit-and (- 0 (i32 p)) 7))`, it is
3 bytes more. So the word stays, for the five or six libraries that need
it.

### Row 17: no zeros where a place is never none (359 bytes)

```
ggg/gfx.schwa:354: font-table holds a place that is never none, and
begins as zeros: say (@? T) there, or unset after how many
```

A `(var x (@ T) unset)` has to say that it is given later (part 3), and a
buffer does not. After this it says `(buffer big font 1 unset)`, or its
type says `(@? T)`. Neither changes the module. No other word may stand
there, and `unset` stands only where it is needed. 29 buffers of the
libraries, the apps and `schwa/` are of this kind, 20 of them fonts or
lists of them, and 17 of the tests.

### Row 18: a layout that only its own library sets (322 bytes)

```scheme
(layout (vec T)
  (closed)
  [data (@? T)] [count i32] [room i32] [size i32] [who (@? arena)])
```

```
games/game.schwa:12: f: vec.count is set by (ggg vec) alone
  in (set! (vec.count v) 9)
```

Everybody reads the fields. Only the library's code, and what its macros
write, sets one or takes its place by `place-of`. A module's variables
have this rule today.

A proof needs it for one sentence, "a vector's count is at most its room".
Without it 19 of the 43 `gives` of 9.4 had to lean on a `sure`. It can't
come later without breaking somebody.

*Sites.* Nothing in the tree sets a field of a vector, a map, a table of
atoms or an arena from outside. The four were closed, and every program
kept its bytes: only what has schwac in it grew. It is a word in four
layouts, and nowhere else. It is not for every layout: 1,207 sets in
`schwa/` alone are of a record that another library lays out, and that is
how it is meant.

*What it doesn't stop:* a `memory.copy` over the record, which is an open
word. And `str` stays open, for its length is set in `ggg/base` while the
prelude lays it out.

### Row 19: a long written step is no addition (79 bytes)

`(^ (+ p 5))` is one load where the step is up to 16 bytes, and an
addition and a load past that. A field of a record has no such limit. The
limit is there because `p` might be a sum that went below 0: `(+ words i
8)` with an i of -8 is right.

*Rule.* Where `p` is a variable, a field or what a call gives, the step
goes into the load however long it is. Where `p` is itself a sum, 16 bytes
stay the limit.

26 of the 124 modules get smaller and none larger; with checks three grow,
by up to 107 bytes. ChaCha20's block goes from 985 bytes to 892, SHA-512's
from 593 to 548, and the downloader is 289 smaller. No time was measured.
schwac built so builds itself to the same bytes, and the units, the kit's
tests, the numbers and all of the cryptography pass. It rests on the first
rule below.

### Three rules that cost nothing

1. **Where a place may be.** An `(@ T)` that is kept in a variable or a
   field, given, or returned, is the place of a thing, or the one just
   after the last. It is never before the first. Only a sum may pass
   through anything on its way. The manual doesn't say so today, a proof
   has to assume it, and a record's fields rely on it already. And a
   function that takes a place of a record is given a whole record: the
   place after the last is compared with, and not given.
2. **`frame-mark` and `frame-back!` leave the exports of `ggg/base`.**
   `with-frame` is made of them and builds the same code. Then a frame
   ends where its form ends, and "a place of the frame is gone after this"
   is something that can be seen. Outside `ggg/base` and the tests one use
   is left, which gives back the unused end of a string
   (`ggg/decimal.schwa`), and it gets a function of its own.
3. **What only some builds run shows nothing.** A test inside `(when
   (built-for? checks) ...)` may not be leant on after it. And a `needs`
   that isn't shown is always tested in a build with checks, whatever else
   was proved from it.

The third is a fault of the joined compiler. This function needs its
`sure` in a normal build, and is refused for it with checks. So no way of
writing it passes both:

```scheme
(func (f) -> i32
  (let ([p top])
    (when (built-for? checks) (unless p (unreachable)))
    (use (sure p))))
```

`needs` has it right already. Fault 37, to be mended with row 6.

### What stays as it is

A proof can learn these by itself, or refuse them later in `(proved)`
functions alone. No program would break by it:

- an index or an end that is worked out; loops by `each` and by a place
  that walks; sums that go round 32 bits;
- `memory.copy` and `memory.fill` by a count of bytes. The prototype
  proves them, with `(* n 4)`, `(shl n 2)` or `(* n (size-of pair))`;
- places in a second memory, for the type names the memory; `(start g)`
  of a function that has `needs`;
- hooks and functions kept as values: a call through one shows nothing;
- threads: nothing that was read from memory is taken to be so still;
- a block of 2 GB or more, and a place just after memory's last byte,
  which would be 0. The heap can refuse both, on the way where it grows,
  and that breaks nobody.

And one stays because its cure has a cost. A host's function that says `->
never` and comes back runs what stands after the call. To stop there is
an `unreachable`, 1 byte at each call. So it is trusted, as all is that a
host says, and it is on the list of open words.

### All four together

They were joined in schwac, and the whole tree was moved over: 46 `unset`s,
four `(closed)`, and by a script some 1,500 `sure`s, 1,110 of them in
`schwa/` and 148 in the libraries, the apps and the games.

- *Programs pay nothing.* 117 of 124 modules are the same to the byte as
  with row 19 alone. Three of the other seven have the compiler in them.
  Four are tests that quote their own source: their code is as long as it
  was, and only the text grew.
- With checks 56 modules get smaller, by up to 4.8 KB, once allocators give
  places. A number made a place is tested there, and a place is not.
- The compiler builds itself to the same bytes. It is no slower that could
  be measured, in 25 builds by turns.
- The units, the kit's tests, the numbers, Unicode and the cryptography
  pass. So do, with checks, the units, the cryptography, the threads, all
  misuses of the heap and 51 programs written at random. Of the programs with a
  mistake each, none is taken that was refused before.

*Two faults were there only when they met the tree*, and both are mended in
the sizes above. A `sure` inside what another `sure`'s cast is of made the
outer one count as needless. And `(buffer shots shot 4 8)` was taken, with
its 8 passed over. Both are to be tests.

*Not checked.* Rows 16 to 19 are not in the Chez compiler, and the suite
was not run whole. The tree was not searched for a place that is kept
before its first thing. The `sure`s that the script wrote are no answer,
only a measure: how many are left in `schwa/` is known once its lists have
their types.

# 10. Functions, handles, atomic words

Three things are kept as a plain `i32` today, and each can be given where
another is wanted. Each gets a type that costs a module nothing. All three
are in the joined compiler.

## 10.1 Functions kept as values

```scheme
(layout stream [turn i32] [ends i32])                    ; today
(layout stream [turn stream-turn] [ends stream-ends])    ; after
```

Take the two for signatures that take and return the same. (In the tree
the second is `stream-ending`, and returns nothing.) Today a function of
one can be kept and called as the other: nothing traps, and the answer is
wrong. In `ggg/` that is so of six signatures.
After:

```
run: start wants stream-turn, has stream-ends
visitor calls a function's value, as (function visitor f) is, and is given
i32: say visitor where it is kept
```

*Rule.*

1. A signature's name is a type, wherever a type is written. Each
   signature is a type of its own, even where two take and return the
   same. To WebAssembly it is the same `i32`.
2. `(function visitor f)` is a visitor, and so is `none`. No number is
   one, not even 0.
3. `(visitor v ...)` takes a visitor and nothing else.
4. A visitor goes nowhere that an `i32` is wanted. `=` and `!=` compare it
   with another of its signature or with `none`. A test, `not`, `and` and
   `or` take it for whether there is one. `(i32 v)` is its number.
5. `(sure-is visitor n)` makes one of a number. It is the open word, and
   the tree has two: one reads a function back from the GPU's words, one
   takes it out of a glyph's number.
6. A signature's head may name its own type, and places of layouts that
   are defined further on. So it can stand above the layouts that keep it.

There is no `(visitor? v)`, and `when-some` doesn't take a visitor: a test
tells nothing, for the type has no form that is never none. Write `(if v
(visitor v 3) -1)`. Slot 0 of the table is empty, so a call of `none` stops
the program at no cost. In WGSL and MSL it does nothing and
gives 0, as today.

The first design let a plain `i32` be called, so that it would protect
only the fields that say a type. Then nothing would tell an author that a
field should have one, and exactly the swap above would stay open.

*What it does not catch:* a wrong number in `sure-is`; memory that nobody
has written; a `memory.copy` between places of two signatures, which 5.5
refuses; two references to functions of one shape in `call_ref` or in a
table of the module's own; and a host that gives the wrong one.

*Cost.* 1,303 bytes of schwac alone, 1,259 with the rest; 488 are for the
messages. I would keep those: whoever comes from `i32` meets them first. 70
fields, 9 parameters, 2 variables and a result were moved. No fault was
found in the tree. Of 8,900 random programs with two signatures of one
shape, right and wrong ones, one that was taken called the wrong function.
It read past the end of a buffer, where it found another function's number;
a build with checks stops before that call. Two faults of a session came to
light with it and are mended there: a function given again with other types
took the old one's place in the table, so that a kept value called the new
one with no word.

## 10.2 Handles: what a host numbers

```scheme
(layout texture)                        ; a kind of handle: no fields

(host-func (texture-new [w i32] [h i32]) -> (@? texture) "gpu" "new")
(host-func (texture-free [t (@ texture)]) "gpu" "free")

(when-some (t screen) (texture-free t))
```

A texture, a buffer of the GPU, an image, a voice that plays, an open file
and a connection are each a number that a host gives out. Today all of
them are `i32`: a buffer can be given for a texture, and a texture's number
can be added to.

No new form is needed. **A layout with no fields has no bytes and is in no
memory, and a place of one is a handle.** Everything known of places holds:
`when-some` asks whether there is one, a vector keeps them, a family of
layouts is a family of handles. A host still gives and takes numbers.

*Rule.* What would read a handle, write it, step over it or make room for
it is refused: `+`, `-`, `inc!` and `each` over it; a buffer of the layout,
or a field that holds it; `size-of` it, and so `mem-new` and `vec-of`;
`memory.copy`, `memory.fill` and `memory.init` at it. "+: texture has no
bytes and is not in memory: (@ texture) only says which one". And for the
bare name: "texture is not a type: a place of one is (@ texture)".

Such layouts can be written today, and are worse than an `i32`:
`(memory.fill t 0 16)` of a texture is taken, and writes at address 3.

*Moved.* Buffers and textures of the GPU, images, playing voices, open
files, and connections: 304 lines in 29 files. No handle had been given
for another. One thing can no longer be forgotten: a file that did not
open was -1, and `file-take` took it. When neighbouring operands were
swapped in 14 programs of the tree, 175 of 297 swaps were refused before
and 229 of 306 after.

*What it does not catch:* a handle that was given back; a wrong cast;
`<` of two handles; the color and the depth texture of a pass, which are of
one kind; and a failure of the GPU's, which numbers a texture that it
could not make too.

*Cost.* 359 bytes of schwac, and none in a module. A program that opens
files pays 22, since -1 becomes none. The hosts could give 0 for a file that
did not open, and save those; every host would change by a line. In the
prototype `net-lookup`, `net-open` and `net-fetch` still give an `i32`
that their callers cast. They are to give a handle, as `file-open` does.
Until then part 2's line on what a host numbers is not true of them.

*What it costs a reader.* A layout's name is a word that an import brings.
`image`, `heat`, `texture`, `lock` and `atomic` are common ones, and one app
of the tree had to rename a variable. `(except ...)` and a prefix leave
them out.

*Not chosen:* a form `(type texture i32)`. It would need the words for
none, families and vectors all again, at 500 to 700 bytes (estimate).

## 10.3 An atomic word

```scheme
(layout atomic [word i32])              ; ggg/lock.schwa
(layout lock [word atomic])
(layout tally [lock lock] [count atomic] [most i32])

(atomic-add! (tally.count t) 1)
```

A plain read or write of such a field is refused, for it is a record and
not a number. A count can't be given for a lock, nor a lock for a count.
The pool, the locks, the heap's lock and the threads' tests use it. It
costs the compilers nothing. `(set! (atomic.word at) n)` stays, for a
record that no other thread has yet.

# 11. What waits, and what not to build

Each has a design that was tried. This says why it is not in the table.

## Enums: wait

`(enum way up down)` would be a type: a `way` goes where an `i32` is
wanted, an `i32` never goes where a `way` is, and a `case` with no `else`
must name every one. 2,924 bytes.

- No mistake of this kind is on record.
- Two families of code were moved to it. Nothing was found, and when a
  new kind was then added to each of the 17 enums, 16 said nothing,
  because the `else`s had stayed. The gain is in each `case` that is
  rewritten, not in the type.
- It would change what a zeroed record does: with no `else`, the last
  clause takes any number.

**What to do now**, at no byte: a macro of 14 lines, `(case-all first end
k clause ...)`, which refuses a `case` that lacks one of a group's names:
"case-all: a kind has no clause". It was put into `ggg/crypto/hash.schwa`
at the same bytes, and a fourth hash was then refused. 39 `else`s of the
tree stand for exactly one kind. It needs a name for the group's end, and
it speaks only in a function that something calls. Put it in `ggg/base`,
and use it where an `else` really means "the other one".

Build enums on the first day that one kind is given for another.

## Places that say their count, slices, regions: do not build

`(@ f32 (count n))` on a parameter was prototyped, with 277 counts put in
by script. It found no fault, only the counts that were said wrongly. The
better half of the idea is `(needs (room p n))`, in 9.4. A slice is two
words where one is passed today, a hidden word in a record, and loops here
go by an index: 8 `each` and 1,088 `for`.

## A literal that stays one in a `let`: do not build

`(let ([x 7]) (i32 (* 2 (/ x 2))))` is 6, and `(i32 (* 2 (/ 7 2)))` is 7.
Keeping the literal would change results with no word, depending on whether
a `set!` stands anywhere below. Six variables of the tree would be touched,
and no result among them. The manual should say it in two lines, and name
`const` for an exact number.

## Strings that can't be written over: do not build

No write over a written string was found in the tree. A read-only place would
put one more word on some 800 parameters.

## Code that may never reach something: wait

`(never-reaches (sound-fill) (heap-alloc frame-alloc host-func) "why")`:
one form in one library, no mark anywhere else, and the compiler follows
every call from the first list and refuses what comes to the second, with
the way that it came. This is what the other review calls effects. It was
built, for 1,805 bytes, and it found 9 of 11 planted faults.

Eight modules of the tree have a sound side. One broke the rule, a test
that does it on purpose. And the commonest harm has a cheaper cure: frame
memory that an instrument takes is never given back on the sound side, so
the sound ends for good after 64 KB. `sound-fill` can give it back itself,
for 8 to 52 bytes in a game (fault 27 below).

A second rule is known: `(pool-stop!)` inside a piece of the pool's work
waits for that piece, and so hangs for good. But nobody has written that,
and the form would not see the other ways to wait: a loop that spins, or a
lock. Build it when one of these has bitten once.

## `consts` used for kinds

`case-all` above, where every kind must be asked for. `consts` stays for
plain numbers in a row.

# 12. Order of work

Each step is a commit of its own, on which the suite passes. No old form
is left at the end of a step. Step 1 is mostly new work. Steps 2 to 8 and
the first half of 10 are in the joined tree, for schwac and for the Chez
compiler, but for what the end of part 14 lists as not built. It is branch
`all` of `whole-skeptic`, kept as a bundle. So those steps are taken from
there and read again, not written anew. What I would not do is take the
branch as it is: it is some 260 commits of eight trials.

1. **Live faults, before any feature**: *done*, 18 of the list below, and
   three that came from `main`.
2. **Refusals** (part 5), with the kind's number first, and the numbers
   from 2^63 on. `known?` comes here, for `each` of a buffer needs it. 5.2
   waits for step 5: its message, "a test makes (@ shot) of it", is only
   then true. The functions of the tests that a host calls say `(@? T)`.
3. **`inc!` and `for`** (6), with its fault of today first.
4. **`unset`**, then its script over `schwa/`, `ggg/`, `apps/` and
   `tests/`. Of buffers too (row 17).
5. **Facts** (3), in both compilers and with their generator in the suite;
   then the second script; then a needless `sure` is refused (4), on the
   same day, so that none comes back. `(sure x "why")` comes with it.
6. **`new` and `set-all!`** (7), then the makers, a library at a time; then
   refuse a `memory.fill` over a record that has an `(@ T)` (5.5).
   `with-undo` and `with-frame` (8.1), and then the undos that the
   generator of step 5 writes. `case-all`. Then `frame-mark` and
   `frame-back!` leave the exports, and the four layouts are closed (row
   18).
7. **Types for functions, handles and atomic words** (10).
8. **One way to read** (5.10), by its script, with row 19, and with the
   rule on where a place may be in the manual.
9. **The `sure`s that are left, by hand**, a file at a time, then **the
   warning**, and `strict` in `./build test` the same day. Unused names and
   imports first. With them the numbers that are places get their types,
   allocators first, and then row 16's casts are refused.
10. **Checks** (9.1 to 9.3), with the stop of a `case-is` put back.

If you say no to some rows, the steps without them stand, but for two: step
5 needs step 4, and step 9 needs step 5.

*Tests that were needed only when all came together*, and are to be kept:
a `sure` in what another `sure`'s cast is of, a `set-all!` with `zero` of a
record that begins as the layout, an `inc!`
that went round the rule on kinds, a `new` whose kind was in the `zero`
list, `(+ v 1)` of a function's value, and a lane's load that lost its
check. And one on the tests themselves: the new rules refused nearly all
programs that three random tests wrote, one of them built 1 of 60, and it
passed. They fail now unless most programs are built.

**What is written changes in the same commits.** About 45 lines of the
manual, the README, PLACES.md and SHADERS.md show forms that are gone:
loads by name, `offset=`, a function's value and a handle as an `i32`, a
mark of the frame given back by hand. After steps 4, 5 and 9, `places.md`
loses the three points that teach a test and then a `sure`, and gains the
seven rules of part 3. PLACES.md changes in its sections 5, 7 and 9 and in
"What it does not do". These entries leave WISHLIST.md as their step lands:
Variables and imports that nothing uses; A build that checks; A record made
with every field; A place asked where no form that names it stands; Undone
on every way out; the first point of The bytes after a record; the `for` of
Mistakes that are known to be taken.

## Faults found on the way

Each was run again on `main`, or read there where a run needs a server, a
window or a GPU's driver. Three are not in `main`: 31 is of the heap that
checks, 34 of a test that comes with row 12, and 37 of the joined compiler.
Those marked *mended* are mended in this branch, which is not merged into
`main`, so `main` still has them. Those marked *from `main`* went when
`main`, whose sessions had been written anew, was merged into this branch.
The others go with the step that they name. The tests of the mends pass
after that merge, those of a session in the new sessions too. What the
mends cost: schwac grew by 795 bytes, 590 of them for fault 23, and builds
itself in the same time. A program grew by 39 to 155
bytes where it uses a library that was mended. An append to a vector takes
0.16 ns longer; adds, maps and the pool take what they took.

*They harm in silence:*

1. **schwac on `main` builds a wrong `case`.** Where the number is a
   variable that began as another and was set since, it can test the
   other: `(let ([v j]) (inc! v 1) (case v [(0) 100] [else 2]))` gives 2
   for a j of -1. The same in a `for`'s counter that begins at a
   variable. It happens where the `case` has too few keys to be built as a
   table. The Chez compiler is right. No program of the tree is touched:
   67 builds have the same bytes with it mended. *Mended.*
2. Ctrl-C leaves a lock held, and a map without some of its keys (8.2).
   *Mended.*
3. `memory-used-up` stops with the heap's lock held, so the next
   allocation in that session never returns. *Mended.*
4. A TLS private key is 32 zeros if the host's random source fails after
   its first answer: four results are dropped, in `hello-send!` and
   `share-made!` of `ggg/net/tls.schwa`. No known host does this. It
   ends the stream now, before a key is made. *Mended.*
5. A document's first paragraph had no depth. *Mended.*
6. `vec-append!` of a vector to itself reads freed memory,
   `ggg/vec.schwa`. *Mended.*
7. `vec-add!` and `map-set!` find the place before the value (5.8). So
   `(vec-add! v (more! v))` loses what more! added, with no word.
   The value comes first now. *Mended.*
8. `hkdf-expand` told to answer over its own key gives 32 right bytes and
   32 wrong ones, `ggg/crypto/hmac.schwa`. It stops there now, and its
   comment says so. *Mended.*
9. schwac takes a whole number from 2^63 on as negative (5.3). *Step 2.*
10. A `let` of a place with no value is address 0 (5.9). *Mended.*
11. A stack that runs out in `heap-alloc` leaves the lock held (8.2).
    *Mended, in modules that are interruptible.*
12. An inline function that ends with `return_call_ref`: the Chez
    compiler leaves the function around it as well, so `(+ (go n) 100)`
    gives 1 in place of 101. schwac refuses the same right program, with
    a reason that is not the true one. *Mended*, in both.
13. `ggg/net/http.schwa` reads a trailer's line after the line was taken
    out of the queue. In a build with checks what is taken out is filled,
    so every answer in chunks failed there. *Mended*, and the suite runs
    the tests of the network with checks too.
14. In a session, a function that is given again with other types takes
    the old one's place in the table. A value that was kept then calls the
    new one (10.1). Where WebAssembly has one type for both, as for an
    `i32` and a place, it answers wrongly with no word. Else it stops. A
    function of other types has a place of its own now. *Mended*, in both
    sessions.
15. In a session, a layout is not made again when an alias or a layout
    that a field's type names was given again, nor when a field of several
    goes from `u8` to `i8`, as `[tags u8 4]`. One made with `sub` keeps its
    base's old fields, in the joined compiler as well. *Mended*, in both
    sessions, with a hook whose types changed so.
16. `tests/meta.ss` has `(+ names (shl i 2))` of a place of words: four
    words for each i (5.1). It only builds, so nobody saw it. *Step 2.*
17. `alert!` and `key-update!` of `ggg/net/tls.schwa` read up to two bytes
    past what a server sent, before they test how many came. Any server can
    cause it. What is read is dropped, so nothing leaks. The test goes
    first now. *Mended*; only `alert!` has a test of it.
18. `(br_table break continue n)` makes a module that no engine takes.
    *Mended*, in both.
19. A test of the hosts in C could lose some of its steps, and then pass or
    fail by chance: they took the list apart with `strtok`, which NVIDIA's
    driver calls from a thread of its own. The test of the console on
    Vulkan lost steps in 7 runs of 48, and in none of 48 with `strtok_r`.
    Fonts' names were taken apart the same way in any program with a
    window, and the types of a result in a session. *Mended*, all three.

*They are loud, or wait for a caller:*

20. Five false `sure`s: in `load-source!` (`schwa/build.schwa`),
    `konst-instr` and `attend-entry!` (`schwa/expand.schwa`), `text-start`
    (`ggg/text.schwa`) and `queue-start` (`ggg/net/stream.schwa`); and a
    signature's record with no kind, in `bind-late!` (`schwa/link.schwa`).
    *Mended*; only `text-start` has a test of it.
21. A piece that throws leaves the pool locked, `ggg/pool.schwa`.
    What a piece throws goes on from whoever asked, once the other threads
    are done. *Mended.*
22. `align=0` crashes schwac and hangs the Chez compiler (5.10). *Step 8,
    which takes `align=` out.*
23. schwac writes shader constants that WGSL refuses, such as 1.0 / 0.0.
    Right programs were among those refused, `(i32.shl 1 31)` for one. Of
    145 expressions about 60 were refused, and now none that schwac takes.
    *Mended.*
24. A session builds what is stale in the order it was last defined, so a
    new layout can refuse a right function: "g: f wants (@ shot), has (@
    shot)", `stale-units` and `define-statement!` in `schwa/session.schwa`.
    The Chez compiler's session did the same, and is *mended*: all is
    defined before a function is built. *From `main`.*
25. In a session of the Chez compiler, a buffer is not made again when its
    layout is given again, and a `const` made of another keeps its old
    value. schwac's session does both right. *Mended.*
26. An inline function that is given a written number can be refused where
    a name of a `let` in it is also a variable's or a macro's (part 6).
    *Step 3.*
27. The sound ends for good once an instrument has taken 64 KB of frame
    memory in all: nothing gives it back on the sound side,
    `ggg/sound.schwa` and `ggg/clip.schwa`. It is given back after each
    instrument now. *Mended.*
28. `(pool-start! 3)` typed in a session of `tools/repl.mjs` ends the
    session with an error of the host's. *From `main`.*
29. The certificate's key of an unknown kind, and `fn.type` (part 7).
    *Step 6, by `new`.*
30. A session can answer a `(begin ...)` with a piece that has one function
    twice, which no engine takes: it defines c, and then gives b, which c
    calls, another type. The session says "defined c", and a call of c
    stops. The joined compiler does it too. *Mended.*
31. In a build with checks, a stack that runs out inside the heap can
    leave a block that is later said to be used after it was freed. The
    manual says to begin again there. *Not to be mended: the checks' own
    records would need the same care as the heap's, in a build that is
    for finding faults.*
32. An inline function that takes a record, called with a record far on
    from a variable that is negative there, stops a right program: the
    whole distance goes into the instruction's offset, and memory adds
    that without going round. *Mended*, in both.
33. The host on Vulkan crashes, with nothing said, at `(gpu-texture
    "rgba8unorm" 100000 100000)`. It asks the GPU now what it makes, and
    a texture that is too large, has too many levels, layers or samples, or
    finds no room stops the app in words. *Mended.*
34. `tests/bounds.mjs`, a test that comes with the checks, hung as it
    ended, 3 times in 70, by a deadlock in Node 26 itself. It has a pause
    of 300 ms before the exit now, which goes round it. *Step 10.*
35. *Not understood:* the Node window host once ended with "corrupted
    double-linked list", after it had written its picture. It did not come
    again in 140 runs, some with the C library's own checks on. A module
    can't reach that memory, so it is the host's or a driver's.
36. In a session of schwac's, a layout that is given again and refused,
    because a function no longer builds, leaves some of itself behind.
    After it `(pt.y (mk))` says "pt.y is of a record of pt, and is given (@
    pt)". It matters more with `new`, which makes such refusals common
    (part 7). *From `main`.*
37. In the joined compiler a test that only a build with checks has makes
    a later `sure` needless there, while a normal build needs it (9.6).
    *Step 5.*
38. One mistake that some 2,500 functions or constants lean on, a wrong
    field in a layout that they all use, ends schwac with "unreachable",
    and the mistake is never said. Those that follow from it are passed
    over, but each leaves its words in the frame, until its 64 KB are used
    up. The Chez compiler says the mistake. What is kept is copied now, and
    the frame given back after each
    (`said!`, `defined-or-said!` and `check-rest!` in `schwa/build.schwa`).
    *Mended.*

# 13. From the other review

This table records the prototype's decisions about `schwa-review/DESIGN.md`.
For the later implementation of logical binding identities and read-only
match names, see [M1](SCHWA-CHANGES.md). The later
[static row rules](schwa-manual/language.md#static-rows-and-field-offsets)
cover `offset-of` and zero initialization in checked modules.

| Its idea | Here |
| --- | --- |
| one identity for all names of a variable | taken, in the repair |
| an update resolves its place once | taken, by a macro (6) |
| a `for` that works its header out once, one body | taken, nearly (6) |
| a counter that can't be set in the body | taken (6) |
| a range that never wraps near 2^31 | not: 22 bytes a loop |
| facts after a guard, joins, `never`, catch, a loop's start | taken (3) |
| a version for each set of a variable | in part: a set forgets |
| bounds against a length that is a variable | built as `room`; waits (9.4) |
| a tested name that holds the value, never set | not: a copy costs |
| no bare buffer of what can't be zero | not: 30 are so; checks find it |
| a `sure` needs a proof, or goes | taken: refused, or warned of (4) |
| `static-if`, both branches of an `if` checked | not (6) |
| a tool that explains, as JSON | in part: `trusted` |
| a check with no output, codes that stay, ranges | not looked at |
| limits on expansion, with the chain shown | not measured |
| `break` and `continue` found by identity | not looked at |
| an operand kept on the stack | not looked at |
| programs whose bytes must equal ones by hand | worth doing; some are |
| `offset-of` | waits in WISHLIST.md for a second site |
| an array at a record's end | not: 5.1 refuses the mistake |
| one type for both arms of an `if` | not: the second takes the first's |
| a compiler's state in a scoped record | another way: `unset` (3) |
| disjoint parts of a buffer for threads | not |
| `(checked)` as a mode of the language | not: one language, no mode |
| slices, `slice-prefix`, a two-part `each` | not (11) |
| `no-checks`: no test may be left here | in part: `(proved)` |
| "found ..., need ..." in a message | in part, in the messages of 3 to 5 |
| rows of data with named fields | WISHLIST.md has it; not here |
| fields that must all be said | taken, as `new` (7) |
| sealed sums: a tag that nobody else writes | taken, with no mark (5.6) |
| opaque handles | taken, as a layout with no fields (10.2) |
| a signature's identity kept through fields | taken (10.1) |
| loans of places, shared and exclusive | not: a borrow checker |
| regions in types, and `with-frame` | the macro, not the type (8) |
| a vector that can't be grown while looked at | in part (9.5) |
| effects of functions, `(profile audio)` | tried as one form; waits (11) |
| a stream packed with its callbacks | not: function types do half |
| a list of what is trusted | taken, as `trusted` (4) |
| a trial of agents before and after | worth doing; not designed here |

# 14. How it was measured

Some two dozen designs were written, each in a clone of its own with a
prototype in one or both compilers. All but one were attacked by at least
one skeptic who rebuilt the numbers and wrote programs to break it. The
measuring of literals in a `let` (part 11) was not attacked. A map of
everything unsafe in schwa, with 603 small programs, decided the order. Four
more readers attacked an earlier form of this document.

Four choices had first been made so that little code would have to change.
They were taken up again without that, and came out otherwise: function
types strict both ways, handles, one way to read, and a needless `sure`
refused. So did five smaller ones: `with-undo`, the counter of a `for`, a
field of several, what a host calls, `vec-init!`.

**Then all were joined**, but for the warning, `owned` and `room`. The
joined compiler builds the whole tree, moved over; it builds itself to the
same bytes, and so does the Chez compiler; both say the same of every
mistake. The whole suite passed on it in 22 parts, the hosts in C and on
Vulkan and a headless browser among them. Twelve faults were there only
with the pieces together. One more skeptic then held it to part 2 and found
four (387 bytes); after those, the compilers' tests, the mistakes and the
units were run again, and the hosts were not. 124 modules in 372 builds had
the same bytes before and after them.

The designs, the skeptics' reports and every prototype branch are kept in
`out/kept/` of this worktree, which git ignores. **Where a design and this
document differ, this document and the skeptic's report hold.**

| Part | Designs | Skeptics' reports | In `bundles/` |
| --- | --- | --- | --- |
| all | `whole*` | `whole`, `again-small` | `whole-skeptic` |
| 3, 4, 9.3 | `known-*` | `soundness`, `worth` | `again-sure-skeptic` |
| 5 | `refuse-*`, `holes-*` | `refuse`, `holes-makers` | `whole-port` |
| 5.1, 5.10 | `again-oneway` | the same | `again-oneway-skeptic` |
| 6 | `once-*`, `makers-*` | `once`, `holes-makers` | `whole-port` |
| 7 | `records-*`, `makers-*` | `records`, `holes-makers` | `whole-port` |
| 8.1 | `again-small` | `frames`, `again-small` | `again-small-skeptic` |
| 8.2 | `moved-*`, `begun-*` | `moved`, `begun-waits` | `unint` |
| 9.1, 9.2 | `checks-*` | `checks` | `again-sure-skeptic` |
| 9.4 | `room-*` | `room` | `room`, `room-skeptic` |
| 9.5 | `moved-*` | `moved` | `moved` |
| 10 | `again-calls`, `again-handles` | the same | the same, with `-skeptic` |
| 11 | `types-*`, `waits-*` | `types`, `begun-waits` | `types`, `waits` |
| 9.6 | in this document | none | `settled/four.bundle` |
| the map | `u-map-*` | `unsafe` | `u-map` |

*Not checked:* the whole suite on the joined compiler's last commit. The
host on Metal, Safari and Firefox. Nobody has looked at a game built by it,
or listened to one. Times are of a machine that other work used too; they
are good to about 3%.

*Not built:* the warning, `strict` and `trusted` (4); the message on a
variable that a loop sets, and what a test tells of a `let` that gives a
number a place's type (3); whole numbers from 2^63 on (5.3); the stop of a
`case-is` that no clause fits (9.1); handles from the calls that open a
connection (10.2); `case-all` in `ggg/base` (11). `owned` and `room` are
built, but not in the joined compiler (9.4, 9.5).

*Five checkers* then held this document to the compilers and the reports.
They ran its examples, its rules and its faults, and counted its numbers
again: 119 corrections, nearly all of them in it. Of the numbers of 8.2,
which is built, the runs were not kept.

*Two differences are left between the compilers' words*, both older than
this: a macro inside a `set!` adds a line to what the Chez compiler says,
and of a mistake in a body and one in its `expose` it says the second only.
