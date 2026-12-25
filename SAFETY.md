# Elaboration, facts and proofs

This is a design, and its first four steps are built (part 11): the three
stages, the judge with its four facts, and the goals. Each part says where
something in it isn't. How the judge is used is in the manual, in
[places.md](schwa-manual/places.md#what-the-compiler-knows).

It takes the place of an earlier design, which went from fault to fault and
gave each a rule. That one is in the history, at `acb3890`.

schwa has two aims that decide everything else:

- **Zero overhead.** Nothing runs faster when it is written by hand in
  WebAssembly.
- **Safe by construction.** What the compiler can find out, nobody has to
  be careful about. What it can't find out is said aloud in the code.

The two meet in one idea: the compiler knows things about a program, uses
them to accept or refuse it, and writes the same code either way.

# 1. What was missing

Before this, schwac read a form, found its type and wrote its
instructions, all in one go. At that moment it saw one form and its
operands. It saw that an operand is the number 9. It didn't see that a
variable is 9, or that a test ten lines up showed a place to be one.

So its rules went by how the code is written:

| Refused | Accepted, and it means the same |
| --- | --- |
| `(^ (+ names 9))`, a buffer of 4 | `(let ([k 9]) (^ (+ names k)))` |
| `(shl x 40)` | `(let ([n 40]) (shl x n))` |
| `(= s "text")` | `(let ([t "text"]) (= s t))` |
| `(< x 3000000000)` | the same number through a `let` |
| 300 set in a `u8` field | the same number through a `let` |

And it couldn't use what the programmer had just shown it:

```scheme
(unless p (return 0))
(pt.x p)                     ; was refused: p may be none
```

How far this went was measured. A script took the 564 programs that
`tests/mistakes.schwa` had then and named each value in them where it
stands, `(let ([z VALUE]) z)`. That changes no meaning. In 48 programs it
made a refusal go away:

| Programs | What the refusal hangs on |
| ---: | --- |
| 24 | a tested variable and the name it was given are one variable |
| 13 | the number that a place is moved by is written on the spot |
| 8 | a number or a string is written on the spot |
| 3 | a written number takes its type from where it stands, as it should |

The first 45 were patches. They were not careless ones. Each was the best
that could be done at the point where it stood.

It also wrote a wrong program. An inline function's body was typed again at
every call, with what that call gave it:

```scheme
(func inline (half [n i32]) -> f64
  (let ([y (if n 1 2.5)]) (f64 (/ y 2))))

(half 1)                     ; was 0, and it should be 0.5
(half one)                   ; 0.5, where `one` is a variable that is 1
```

The 1 picked a branch, and the type of `y` then came from that branch alone.
Both compilers did this. In the same way, the length of a string somewhere
in a function could decide whether the function was accepted, since it moved
the address that an `if` further on compared.

All of this had one cause: finding out what a program means, checking it and
writing it were one step.

# 2. Three stages

```
 forms --> ELABORATE --> core --> WRITE --> instructions --> LINK
                           |
                         JUDGE --> accepted, or refused
```

**Elaborate** turns forms into *core*, a small language in which nothing is
left to guess: macros are written out, every name is resolved, every value
has a type. It refuses what has no meaning: a wrong shape, an unknown name,
a type that doesn't fit. It never asks what a variable holds.

**Judge** goes through a function's core and works out what is known at each
point. It holds that against what each operation needs. It refuses what is
wrong, and what has to be shown and isn't. It changes nothing.

**Write** makes instructions of core. It writes inline functions out, works
out what is constant, and gives variables their places. It refuses nothing.

**Link** puts the module together, as today. It refuses what only the whole
module shows: a hook that nobody filled, too little memory, a library that
says `(uninterruptible)` and calls what can be stopped.

Three things follow, and they are why it is worth doing:

1. *Zero overhead needs no care.* The judge can't change the code, so no
   fact, test or proof can cost a program anything. It could be left out,
   and the module would be the same.
2. *Each kind of refusal has one place.* Before, 293 refusals stood in one
   file, between the lines that wrote code. Some twenty of them hung on a
   value or on how it is written. Those are the judge's now, where they are
   one table (part 5), or they are gone.
3. *A function is judged by itself*, inline or not, and not again for each
   caller. There are two exceptions, and both are more than one function
   under one name. An inline function of `(any T)` is elaborated and judged
   for each T that it is used at. A function that the CPU and a shader both
   use is so for each of the two.

## The core

A core node has an operation, a type, its operands, and the form that it
came from, for messages. These are all the operations:

| | |
| --- | --- |
| values | a number, a string, `none`, a buffer, a function |
| variables | `let`, read, set; the module's, the function's |
| arithmetic | the operators and conversions, by exact type |
| places | `new`, move by things, field of, retype, `is?` |
| memory | read, write, fill, copy |
| control | `if`, block, loop, jump, switch, return, throw, try |
| calls | of a function, an inline one, a kept one, the host |
| collected | structs, arrays and references |
| claims | `sure`: this holds, though nothing shows it |

Three rules keep the stages apart:

- **A type never depends on a fact.** A test makes no new type. Where the
  type should be another one, a form says so: `(when-is (f fn d) ...)` is a
  test, and then a `let` of f as an `(@ fn)`, which the judge finds to be
  right. So everything can be typed without a judge.
- **A type never depends on a caller.** Both branches of an `if` are typed,
  whatever number a call gives. That is `half`, mended.
- **An address is not a number.** Core has "4 bytes into `room`", and what
  that comes to is known when the module is laid out. It can't choose a
  branch or make a `const`.

A form that works its operand out twice can become right here. This is not
built. `(inc! (^ (pick!)))` calls `pick!` twice, because `inc!` is a macro
that writes its place down twice. Core has one node for a place, so
elaboration can get one form more, `(update! place (old) value)`, which
works the place out once. `inc!` is then a macro of it.

# 3. The law

One rule holds the whole design together:

> **Naming a value changes no answer.** Put `(let ([z VALUE]) z)` where
> VALUE stands, and what was accepted is accepted, and what was refused is
> refused.

A rule that goes by spelling breaks this law, so there can be none. And it
is not a matter of taste: a script checks it in the suite
(`tests/naming.mjs`). It names 3,046 values of the programs in
`tests/mistakes.schwa`, one at a time. One program still breaks the law, and
part 12 asks what to do about it.

The law has three limits, all easy to see in the code:

- *Where a constant is asked for*, a constant has to stand: a buffer's
  count, a lane, a `const`. A `let` is not a constant. The same goes for an
  `if` that chooses as the module is built, such as `(if (built-for?
  checks) ...)`: only the branch that is chosen is elaborated.
- *A written number has no type of its own*, and neither has `none`, nor a
  choice between written numbers, `(if c 1.0 2.0)`. `(/ 7 2)` is 3.5 where
  an f64 is wanted, and a 7 that a `let` named is an i32. The `let` can say
  otherwise: `[z f64 7]`.
- *What is made of numbers alone* is worked out as the module is built, so
  `(/ 7 0)` and `(shl 1 64)` are refused wherever they stand. With a name in
  them they are the judge's, which lets them be where it knows that the code
  is never come to.

The law is about naming, and promises no more than that. The judge follows
values, and not every way of saying one thing. Part 4 lists what it doesn't
see.

# 4. Facts

**A fact is about a value, not about a variable.** A variable has a value
now, and another one after a `set!`. Two variables can have the same value.
That is the ordinary idea of static single assignment, and it does away with
the 24 patches on names:

```scheme
(let ([copy p])
  (when copy
    (pt.x p)                 ; right: copy and p have one value
    (set! p (find))
    (pt.x copy)              ; right: copy has the value it had
    (pt.x p)))               ; refused: p has another now
```

There are four facts to begin with:

| Fact | Comes from |
| --- | --- |
| it is one, or it is none | a test, `new`, an `(@ T)`, `sure` |
| it is of kind K | `is?`, `case-is`, `new`, an `(@ K)`, `sure-is` |
| it is exactly n | a number, and what is worked out from such |
| it is in buffer B, n bytes on | a buffer's name, moved by such numbers |

How they move, in full:

1. **A test tells about the value tested**, in each branch. `not`, `and`
   and `or` are understood. So is a test that was kept in a variable: `(let
   ([found (!= p none)]) (when found ...))`. Where the answer is already
   known, only one branch can be reached, and only that one is judged:
   `(let ([k 40]) (if (< k 32) (shl x k) 0))` is right.
2. **Where two ways meet**, what both know is kept. A way that doesn't come
   back, by `return`, `break`, `throw` or a `never` function, doesn't
   count. So a guard at the top is enough for all that follows.
3. **At the head of a loop**, a variable that the loop sets has a new value
   each time round. The judge assumes that it is still one, and of its kind,
   if it was so before the loop, goes through the body, and drops what the
   body breaks, until nothing more breaks. It doesn't assume this of a
   number, which a loop sets in order to change it.
4. **What is read from memory is a new value each time**, since something
   may have written there. Name it, and test the name. (A later judge may
   see that nothing did.)
5. **A call may set the module's variables**, so they have new values after
   it. The function's own don't. An interruptible module's have new values
   at the head of a loop too.
6. **A function knows nothing of its caller**, but for the types of what it
   is given, and the caller knows nothing of it but its type.

*What it doesn't see*, so that nobody is surprised: a flag that is set by
hand, `(when p (set! ok 1))` and later `(when ok ...)`; that a loop keeps two
variables equal; what a function's answer says of its arguments. The last is
for `gives` (part 8). Nor does it see that a record's kind is changed after
it was tested. That is a hole until setting it is a claim (part 6, step 5).

`when-some` and its like are what they look like: a test, and a `let` of
the name as an `(@ T)`. The name is a variable of its own. That costs
nothing where it doesn't have to: Write gives it a place of its own only if
it is read after the first variable may have been set, or is itself set. No
module of the tree got a byte longer by it.

# 5. Goals

An operation needs something to be so. That is its *goal*. The judge finds
each goal **shown**, **false**, or **open**.

A goal that is false is always refused: the program is wrong whenever it
comes there. What happens to an open one is a column of the table:

| Operation | Goal | Open |
| --- | --- | --- |
| a field, `^`, a call of a kept function | the place is one | refused |
| given, set or returned as an `(@ T)` | it is one | refused |
| given, set or returned as a kind | it is of that kind | refused |
| a place that is moved | in its buffer, or one past its end | accepted |
| a read, a write, a fill, a copy | inside its buffer or field | accepted |
| `shl`, `shr` | a count from 0 to the last bit | accepted |
| `/`, `rem` | not by 0 | accepted |
| a store in 8 or 16 bits | the number fits, with a sign or without | accepted |

The first three are what a type promises, so they have to be shown. The
others are accepted when they are open, as before, since four facts can't
show enough of them. When there are proofs, a line moves from "accepted" to
"refused" by changing one word of this table. No rule is added.

So each pair of part 1 gets one answer. The buffer, the shift and the narrow
number come by this table. `=` of two strings comes by type: `=` is not
defined for strings, whatever way they come. And the rule on `(< x
3000000000)` is gone. An i32 is 32 bits and has no sign, so there is no
promise that this number could break.

All of the table is built but one thing: a call of a kept function has no
goal yet, because such a function is still an `i32` (part 6).

A false goal in code that never runs is refused too, unless the judge can
see that it never runs. Such code is wrong or not needed.

# 6. What a type promises

*This part is step 5, and isn't built.*

A refusal has to follow from a promise. These are the promises:

| Type | Promise |
| --- | --- |
| `i32`, `f64`, a vector | nothing but its bits |
| `(@? T)` | it is `none`, or an `(@ T)` |
| `(@ T)` | it is not `none`, and a T was made there |
| `(@ fn)`, a kind of `def` | the record's kind says `fn` |
| a `u8` field | a number from 0 to 255 |
| `(@ visitor)`, a signature | a function that takes and returns that |
| `(@ texture)`, a layout with no fields | what the host numbered so |

**They hold under three conditions**, and the manual says so in one place:

1. *Every claim is true* (part 7).
2. *What comes from outside is what its type says*: what the host returns,
   and what it gives to a function that is exposed.
3. *Every read and write lands where it should*: in its own buffer, in
   memory that hasn't been given back, with no other thread writing there.
   One write past an end can put anything into any record.

The third is what the open goals of part 5 leave open, and what proofs are
for. schwac can say how far a module is from it. When asked, it lists every
claim, everything from outside whose type promises more than bits, and how
many reads and writes in each function nothing shows to be inside. Nobody
has to write a mark for that.

The last two lines of the table are new uses of what there is. A kept
function and a host's handle are an `i32` today, so any number will do for
one. As places they can be `none`, be tested and be claimed like any other.
Since nothing lies there, they can't be read, moved or filled.

**How memory becomes a T.** This is where the promise of `(@ T)` is broken
today: a field that was never set, a buffer that begins as zeros, a cast.
Every type is of one of three sorts, which the compiler works out:

| Sort | For example | Is a T as it is |
| --- | --- | --- |
| any bits are right | `i32`, a record of numbers | any memory |
| zeros are right | `(@? T)`, a record with one | memory of zeros |
| has to be given | `(@ T)`, a record of a kind | no memory |

Three rules follow:

1. **`(new who T [field value] ...)`** makes a T. A field that isn't said
   begins as zero, and one that has to be given must be said. For a large
   one that is filled next, `[bytes later]` leaves it as it is, where any
   bits are right. What is written is stores or a fill, whichever is
   shorter.
2. **A buffer, or a variable of the module, begins as zeros.** So it can't
   hold what has to be given. Where `main` gives it before anything reads
   it, `(var atoms (@ atoms) later)` claims just that. 93 such words take
   the place of 1,268 `sure`s, by an earlier count.
3. **Making a place in any other way is a claim**, `(sure ((@ fn) n)
   "why")`. That is a cast of a number, and a cast between places, unless
   any bits are right for both. A fill or a copy is one too, unless any bits
   are right there, or it fills with 0 where zeros are right, or it copies
   whole Ts to Ts.

A record's kind is set by `new`. Setting a field that tells the kind later
is a claim, unless the new number is shown to be of the same kind.

A layout can promise more than its fields say: a vector's count is at most
its room. That holds only if nobody else sets them, so a layout can be
`(closed)`: everybody reads its fields. Only its own library sets them,
takes their places, and fills or copies over the record.

**One way to read.** `(i32.load p)` and `(^ p)` are one instruction, and
`offset=` moves a place by bytes, past every rule here. The plain loads and
stores and `offset=` go. What `^` can't say, such as atomics and lanes,
stays. First `(^ (+ p 1))` has to become as short as `offset=` is: today it
adds, and then loads. Since a moved place stays in its buffer, the known part
of a move can go into the load.

# 7. `sure`

**`sure` is the one word for what nothing shows.** It is a claim of the
writer's, and the judge takes it as a fact from there on.

- One that is false is refused: that a place is one where it is known to be
  none, or of a kind where it is known to be of another. This is built.
- One that is shown without it can go. Today schwac lists those when asked,
  by the word `sures` in the place of a language, and says nothing
  otherwise. With step 6 each is a warning.
- `(sure x "why")` will give the reason. A `sure` without one will be a
  warning, with its file and line. This isn't built.
- `later` will be a claim too, except where any bits are right.

# 8. Proofs, later

Proofs are not part of this, but it has to have room for them. They need
four things, and the same judge:

- *More facts*: a number is from a to b, where an end can be another value,
  such as a vector's count.
- *Facts across functions*: `(needs (<u i n))` is a goal for the caller and
  a fact inside. `(gives ...)` is the other way round.
- *Facts about memory*: a field that was read twice, with nothing written
  between, is one value. Without it a caller's test of `(vec-count v)` says
  nothing about the count that the function reads.
- *`(proved)`*, first in a function: there every open goal is refused.

Elaborate has to read the new forms, and core gets one operation more, a
claim that writes no code, for a function's `needs` and `gives` and for a
loop's head. Write passes over it. The rules of part 4 stay as they are,
but for the fourth, which then sees more.

An earlier trial showed what to expect. Without help it proved 20% of the
functions that touch memory, and with `needs` and `gives` 67%.

# 9. What became of the old rules

All of this is built.

| Before | Now |
| --- | --- |
| "x is z here ... test a copy" (24 programs) | gone: facts are of values |
| a written index past a buffer (13) | a goal, however the index comes |
| a written shift or narrow number (4) | goals |
| a written number too large for a sign (3) | gone: an i32 has no sign |
| an inline body typed by what a call gives it | gone: typed by itself |
| `=` of a string and a written one (1) | by type, for any two strings |
| "a loop that nothing jumps back to" | gone: it is a block |
| "is always a place, and is no test" | gone: the test is always true |
| an address that chooses a branch | gone: it is not a number |
| a cast to `(@ T)` of what may be none | a goal: shown, or `sure` |

And what became of the earlier design:

| Earlier | Now |
| --- | --- |
| a place moved by `(shl i 2)` or `size-of` | dropped |
| a record's numbers after it, by hand | a want of its own, in WISHLIST.md |
| a needless `sure` refused | a warning |
| `known?`, `repeats?`, `with-undo`, lists of `zero` | dropped |
| an early way out of `with-clip` | a case of its own, not decided here |
| a build with checks | not now: proofs may do without it |
| a long written step in one load | taken, before `offset=` goes |

# 10. What was tried, and what it costs

**The rules of parts 4 and 5 were tried in a model first**, 455 lines of
Python in `out/kept/elaboration`. It has a small core, the judge, and a
machine that runs programs. On 90,000 random programs:

- No accepted program broke a promise, in 1,080,000 runs.
- Nothing that was refused as false turned out right when a run came there.
- 243,923 values were named, and no answer changed.
- 35 programs by hand got the answer they should.

Then ten rules of the model were broken on purpose, one at a time. The tests
caught all ten. The model is not schwac: it has one function at a time, two
kinds, a buffer read by an index, and no `try`.

**Two readers then attacked the design**, one the language and one the split
of the compiler. They reported 24 things, and the text was corrected.

**What is built is tested by random programs too**, in the suite and, with
other seeds, by the thousand:

- `tests/narrowing.mjs` writes programs of places and kinds. What the judge
  takes is run, and each read must find what its type says. What it refuses
  is claimed by `sure`, and a claim that is said to be false must be false
  whenever the program comes there.
- `tests/knowing.mjs` writes programs of numbers and buffers. Where the
  judge refuses a line because it knows better, that must be so in a run.

They found three faults, which are mended: a name read after a loop that had
set its variable on the jump back, in both compilers; `(- p q)` typed as if
`p` might be none where a test had shown that it isn't; and a place in
another memory asked whether it is one.

**What it costs**, measured on 2026-12-25 against acb3890, which it was
built on:

| | Before | Three stages | With the judge |
| --- | ---: | ---: | ---: |
| schwac, bytes | 345,180 | 353,228 | 365,368 |
| builds the source of schwac, ms | 51.8 | 44.3 | 48.0 |
| builds the console, ms | 62.0 | 54.0 | 58.7 |
| builds Tailwind, ms | 8.4 | 8.6 | 9.1 |

Each row is the median of one source, which all three compilers built in
turns. So the split into stages took time off, since an inline body is typed
once, and the judge takes 6 to 9% of a build.

**A program** pays nothing for the judge, which can't change its code. When
536 `sure`s that it had shown to be needless were taken out of the tree,
every module came out the same to the byte.

**Not worked out yet:** how a vector hands out room for a T that has to be
given.

# 11. Order of work

The first four steps are built.

1. **The law went into the suite**, with 48 programs as a list of what was
   known to break it (`tests/naming.txt`). Eight are left: seven are limits
   of the law, and one breaks it.
2. **What stood in the way was mended, in both compilers.** An inline
   function is typed by itself, and a mistake in it is said of it and not of
   its caller. An address chooses no branch.
3. **Elaborate and Write were taken apart**, in schwac. All modules of the
   tree came out the same to the byte, and every function's first mistake in
   the same words.
4. **The judge**, with its four facts and the table of goals. The patches of
   part 9 are gone. The `sure`s that were shown went by a script, with the
   bytes of every module compared.
5. **Types keep their promises**: `new`, `later`, `closed`, casts as claims,
   kept functions and handles, one way to read. One commit each.
6. **`sure` warns**, on the day that the tree has none without a reason.
7. **Proofs**, by a design of their own.

**A session** keeps the core of inline functions, since others are written
from it. It knows what such a function was made from, and makes its callers
again when that changes.

**The Chez compiler** builds schwac and has to write the same bytes. It
doesn't have to judge, since judging changes no byte. So it kept its shape,
learned the new meanings, and lost its patches. `./build` has the new schwac
judge its own source right after. This halves the work, and it changes a
rule of ours: a mistake that only the judge finds is said by schwac alone.
Of the 665 programs in `tests/mistakes.schwa` those are 37, which
`tests/judged.txt` lists. The suite compares the two compilers' words for
all the others. It stays so (decision 2).

Still owed from the earlier list of faults, each for the step that touches
it: a whole number from 2^63 on is negative to schwac; `align=0` crashes it,
and hangs the Chez compiler; `tests/meta.ss` moves a place four times too
far.

# 12. For you to decide

1. **Steps 1 to 4 as they stand?** Decided on 2026-12-24: yes. They are
   built.
2. **May the Chez compiler leave judging to schwac?** Decided on
   2026-12-25: yes. The judge is written once, in schwac.
3. **What does `new` do with a field that isn't said?** I recommend zero,
   as in Go, where zeros are right. The other way is that every field must
   be said. That catches a forgotten one, and makes 35 makers of the tree
   list up to 39 fields that they only want as zero.
4. **Is a goal of the lower half accepted in silence while it is open?** I
   recommend yes for now. A warning would come at nearly every index that is
   worked out, and could not be answered until there are proofs.
5. **Is every number made a place a claim?** I recommend yes. Without it a
   false `(@ T)` can be written in one word, and nothing lists it. It is also
   the most work: about 140 places in the libraries, the apps and the games,
   and 1,670 in `schwa/`, most of which have to get their types first.
6. **What does a walk with a step set?** `(while-some (at n (node.next at))
   ...)` moves `n` itself, so `n` is none after the walk. With anything but a
   variable in the place of `n`, nothing outside the walk changes. That is
   the one program that still breaks the law. By the law `at` would be the
   walk's own variable, and `n` would stay where it was. I recommend that. It
   costs nothing where `n` isn't read after the walk, once Write can see
   that, and an instruction and a variable where it is. Code that reads `n`
   after a walk has to be found first.
