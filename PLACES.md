# Places: an address that says what is there, and in which memory

*A design to read and discuss, of 2026-12-05, written again the same
day around the place alone, where the first had an index beside it.
Where it says "I propose", that is the part to argue with; "Open" marks
what I have no firm answer to. What is built of it is said first.*

## What is built

On the branch `places`, each step a commit that the suite passes.

- **The first ring** (16): `./build measure`.
- **Of the second ring**, the type in the module's memory, in both
  compilers and held to the same words by 79 parts of
  `tests/mistakes.schwa`:
  - `(@ T)` and `(@? T)`; the cast, `(i32 p)`, `+` and `-`, the
    compares (4);
  - fields and loads by type, `(^ p)`, `place-of` (5);
  - a field that is a place, of its own layout and of one that is
    defined further on, so that two layouts name each other (1); and
    a field of several (6);
  - `(buffer name type count)`; a buffer's name, data's and a
    constant made of them as places, which are one number in the
    code, and are held to the buffer: one written out past its end
    is refused, and a read of the place after its last (3);
  - `none`, `sure` and `if-some`, and the prelude's `when-some`,
    `while-some`, `some-or` (9) and `each` (12);
  - `(strict)` in a header (14), which held a module's variable to
    its type in its first value too, and a constant that is `none`
    to being none. Since the tenth ring all code is so, and the word
    is refused.
  - the report (15): `schwac file out places` says what each name
    is used as a place of by code that gives it no place's type,
    1,559 lines of the compiler itself.
- **The second ring is whole**, but for `mem-new` (8), which waits
  for the ring that the allocators are written again in.
- **Of the third ring**, a shader's memories, in both compilers:
  `(@ T m)`; `(shader-memory name type count kind)`, the forms as
  they were being taken until the tenth ring; a memory's name as the
  place of its first thing; a record's part as a place in the record's memory
  (2). The 2D shader and the sand are written with them; a buffer of
  the GPU's is made and written by things (`gpu-buffer-of`,
  `gpu-write-of`); and a browser's GPU runs a shader that goes by
  places (`reached`, in `tests/gpu.schwa`). The flock was written
  again on another branch (`murmuration`) as `apps/starlings.schwa`,
  and by places when it was merged, on 2026-12-08 (10). `nth` went
  with the second half of the tenth ring.
- **What it has cost**: the compiler is 477,956 bytes, which were
  451,391: 26,565 more, 5.9%. Of them 17,157 are the second ring's,
  7,112 the third's so far, 1,562 `if-some` (9), and 720 the fourth's:
  the runs of bytes (5) and a field's address. (All of these with
  its variables' names in it, and with every operand of a call that
  is written out copied, as a module then was: with the names left
  out unless a build asks for them, and nothing copied, it is
  322,739.) It builds
  itself in between 215 and 223 thousandths of a second, which were
  212, the runs differing by more than the steps did. After the
  second ring every module was the bytes that it had been. After the
  third the eight modules' shaders are 16 bytes less in WGSL and
  2,016 less in SPIR-V, and each module that has one 2 to 8 bytes
  less.
- **The fourth ring**, the libraries with no vector, is whole: all
  twelve are strict. Lines written again, of each library's own:

  | | lines | written again |
  |---|---|---|
  | `lock` | 62 | 7 |
  | `heap` | 278 | 91 |
  | `base` | 219 | 32 |
  | `host` | 93 | 4 |
  | `file` | 24 | 1 |
  | `thread` | 69 | 1 |
  | `math` | 228 | 0 |
  | `matrix` | 202 | 38 |
  | `pool` | 163 | 3 |
  | `sound` | 497 | 102 |
  | `gpu` | 332 | 1 |
  | `shader` | 443 | 0 |

  281 of 2,610. Most of a library is what it works out, and not
  where it keeps it: `math` and `shader` go to no memory at all. What
  changed is a list's walk (the heap), rows of floats (the matrix's
  inverse, a sound's frames), and a record that is one of two layouts
  (what the game says to the sound side).
  - `mem-new` is beside the heap's allocators and `frame-new` beside
    the frame's (8).
  - In both compilers `memory.copy` and `memory.fill` take a place of
    anything in the module's memory (5), which strict code could not
    give them; and the address of a field of a record whose place is
    known is one number to strict code, as a part of such a record
    was.
  - **The code of every app and game is what it was before the
    ring, or less**: 6 bytes less in the heap, and 9 less where a
    voice is looked for. A module carries its variables' names, and
    with the heap's three new ones each is 5 to 14 bytes more.
- **The fifth ring**, a layout that takes types (8), is whole. In
  both compilers, and held to the same words by 24 parts of
  `tests/mistakes.schwa`: a layout's head with type names; `(vec
  shot)` wherever a thing is named, in a place's type, a buffer's, a
  field's, and in `size-of`; `(any T ...)` first in a function's body,
  the types found at each call from what it is given; T not known in
  a function that is compiled once, and known in one that is written
  out. The four collections are written with it, and strict:
  - `vec`: `(vec shot)`, `(vec i32)`, `(vec (@ shot))`;
  - `text`, which is a `(vec u8)`;
  - `atoms`, whose names are a `(vec i32)` until a string is a place,
    and whose index is places of numbers;
  - `map`: `(map i32)` or `(map (@ shot))`, a map saying what its
    values are, four bytes each. A value is reached by where it is,
    `(map-at m key)` an `(@? V)` and `(map-place! m key)` an `(@ V)`,
    with `map-ref` and `map-set!` macros of `^` on those; a map of
    numbers has `map-get` and `map-put!` as it had.
  - **Its cost**: 8,107 bytes of the compiler, 2.5%: it is 331,295,
    and was 323,188. It builds itself in 72 to 74 thousandths of a
    second, which were 71. Every app and game is the module that it
    was, to the byte, with the four collections written again under
    them.
  - **Code that is not strict is as it was**, which was not settled:
    it gives a vector's address as a number, T is then not said, and
    what comes back of a T that nothing said is a number. So
    `vec-at`, `vec-push!` and the rest keep their names and are given
    types where they stand; none of their 1,300 calls changed.
  - **What takes a type has a name of its own beside what takes a
    size**, while both are called: `(vec-begin! v who)` beside
    `(vec-init! v who size)`, and `(vec-of who shot)` beside `(vec-new
    who size)`. Section 8 had the first by the old one's name.
    (`vec-new` went after the tenth ring: see "No maker gives a
    number".)
  - **A function for any type that is written out has no code of its
    own**: its body needs its types, which only a call says. It is
    not checked by itself, as a macro is not, and `(call f ...)` of it
    is refused.
  - **What a place holds was `(held p)`, and is `(^ p)`** (5): a
    variable is called `held` in the unit tests, in Tailwind and in
    the flock, and a macro that wrote the word, as `vec-ref` and
    `vec-add!` do, was refused where its user had such a name, since
    a macro takes nothing of its user's.
  - **`[x T]`, a parameter that is the thing itself**, is not built:
    `vec-add!` and `vec-ref` are macros of `^`, which knows what a
    place holds. Nothing has wanted it yet.
  - An element is found by its size as the code runs, a multiply. A
    function that is written out knows the size as the module is
    built, and could shift: not done, and worth measuring.
- **The sixth ring**, the rest of the stack, is whole: `program`,
  `shell`, `gfx` and `arcade`; the five apps that are not the flock;
  and the two games with Tailwind's eight libraries. Every file of
  `ggg/`, `apps/` and `games/` is strict, the flock since it was
  merged (10).
  Lines written again, of 8,450: 418, one in twenty. Of the console's
  1,143 they are 76, of Tailwind's 1,996 they are 116, of the sand's
  1,159 they are 34; Tailwind's four libraries that only draw say
  `(strict)` and nothing else.
  - **Its cost**: nothing of the compiler but a refusal said more
    fully, below, which is 122 bytes. All eight modules are 747,911
    bytes, 5 more than after the fifth ring, and with that refusal
    out of the console, which has the compiler in it, they are less:
    the console's own code is 105 bytes less, Tailwind's 10, and
    the 2D library's 3 in each module that paints a gradient; the
    sand is the bytes it was; and in Fireflies six functions shift
    where they multiplied, the same size. The shaders are what they
    were.
  - **What a game writes** now: its rows as `(buffer foes foe 64)`
    and `(foe-at i)` a place of one; a font as `(buffer big font 1)`
    and a sound as `(buffer zap arcade 1)`; a record's function
    taking `[f (@ foe)]`. The products by a record's size are gone
    from both games, and with them the constant that said a record's
    bytes.
  - **What may be none says so**: Tailwind's `foe-new` and `foe!`
    give an `(@? foe)`, and each of the six places that are handed
    one names it by `when-some` before setting anything of it, where
    it tested a number. The great machine is an `(@? foe)`:
    `(when-some (boss boss) ...)` where its fields are read, and once
    `(sure boss)`, in a `cond`'s test after `(and boss ...)`, where
    no form fits.
  - **Naming a module's variable costs one instruction**, two
    bytes: `(when-some (boss boss) ...)` of a global keeps what it
    found in a variable of the function, set as it is tested, since a
    call in the body may set the global to none; a function's own
    variable is named in place. What is read in the body is then the
    function's variable, which an engine keeps where it likes, and
    not the module's, which it must read again after every call. It
    was 6 bytes at each of two places in Tailwind, and four of the six
    were not the form's: the next. Whoever wants the two bytes, and
    the module's variable read again at each use as it was, says
    `(sure boss)` at each read after a test of it: that is the old
    code to the byte, and reads through none after a call that sets
    it (`tests/sure.mjs` holds both ways to their bytes). In V8's
    optimized code the two are the same instructions where only
    stores are between the reads, and after a call the kept one is a
    load less; in its first, unoptimized code the kept one is two
    loads less at every read.
  - **A function's variables are declared with each type's
    together**, in both compilers (`tests/runs.mjs`). A module says
    them in runs of one type, two bytes a run, and both compilers
    said them in the order that the code made them: the variable
    that names the machine, a whole number made among floats, made
    three runs of one. Every module is less by it, Tailwind 322
    bytes, Fireflies 122, Beeps 64, and the eight together 124, the
    console's 446 more counted: it has the compiler in it, which is
    293 more for the code that numbers them. It builds itself in the
    time it did. Built by one compiler, Tailwind strict is 21 bytes
    less than Tailwind as it was.
  - **An instrument takes places.** `instrument`, the sound's
    signature, is `[v (@ voice)] [out (@ f32)]`, the arcade's and the
    cricket's being strict: what the fourth ring left. A function
    written with numbers is refused as one, and the refusal says both
    now, in both compilers: `bell is not of the kind instrument: it
    takes (i32 i32 i32 f32) and returns i32, and the kind takes ((@
    voice) (@ f32) i32 f32) and returns i32`. The shell's hooks that
    take an address, `app-read` and `app-paste`, wait: tests that are
    not strict give them bodies (10), and a pasted text is a string
    (9).
  - **Where the compiler is called, a place is given as its
    number**: the console is strict and `schwa/` is not (8), so its
    texts and its panel's memory cross as `(i32 t)`, and a vector
    that comes back is cast, in two helpers.
  - **A vector of the module's own is a static buffer**, `(buffer
    lines (vec line) 1)`, begun by `vec-begin!`: the console's eight,
    which were variables holding what `vec-new` gave.
  - **A group of records in two buffers became one record**
    (Tailwind's flights: how many are left, whether any got away),
    where the two were read by one number scaled by hand.
  - **Floats in `data` that are rows of a record** are read by a
    layout and a cast, `((@ wave-row) waves-coral)`: seven tables in
    the two games. `data` can't say a layout; the case is in
    WISHLIST.md, with the tables of rows.
  - **How far into a record a field is** has no word: `arcade-set!`
    takes a difference of two casts (WISHLIST.md).
  - **A scale left on an add is taken, and wrong.** Once `(buffer
    names i32 9)` says what it holds, a `(+ names (shl i 2))` that
    was missed still builds, and reads sixteen bytes a step. One was
    missed in Beeps, written over two lines, and found only because
    each module's functions were compared with what they were. Before
    the eighth ring, which is 22,600 lines of this, the report of 15
    could list them: a place added a shift, or a product by a size.
- **The seventh ring**, a layout that is one of several (7), is
  whole: in both compilers, held to the same words by 29 parts of
  `tests/mistakes.schwa` and to the same bytes by
  `tests/compile/sums.schwa`:
  - `(layout fn (sub def) ...)`, a layout that begins as another
    does, with the other's fields by its own word too;
  - `(sum-layout (def d) (def.kind d) [def-fn fn] ...)`, a kind told
    by one number or by several;
  - a place of a kind taken where the family's is wanted; two kinds
    in an `if`'s branches being the family's;
  - `if-is`, `case-is`, `is?` and `sure-is`, the compilers' own, and
    the prelude's `when-is`;
  - what 7 says is refused.
  - **Its cost**: 12,428 bytes of the compiler, 3.7%: it is 344,129,
    and was 331,701, and builds itself in 78 thousandths of a second,
    which were 74. The console, which has the compiler in it, is
    14,431 more; the three modules that have sound are 2 less each,
    and the rest are what they were.
  - **What they compile to is the code written by hand**: `(if-is (f
    fn d) (then (fn.params f)) ...)` is a load of the kind, a compare
    and an `if`, and `f` is `d`. A family's expression is kept as an
    inline function of its library, `def:kind`, and written out where
    it is asked, so a test costs what any inline helper does.
  - **`if-is` is the compilers' own, and not a macro** as 7 had it:
    made of `let`, `is?` and `sure-is` it copied the place, a `let`
    that names a variable again not borrowing through another such
    `let`. 4 bytes, where it was looked at.
  - **A `case-is` with no `else` takes its last clause for what is
    left**, and so has a value as one with an `else` does: the sum
    says that the number is one of the kinds', and it is not asked
    whether it is the last one's.
  - **The first family is the sound's**: what the game says to the
    sound side, a record that was one of two layouts by a cast at
    each use, is `said`, with four kinds. A stop and a hush are each
    a layout that begins as a number's does and adds nothing, so that
    one `case-is` chooses among the four as the `case` did: written
    as one kind of three numbers, with a `case` of those inside, it
    was 9 bytes more. As it is, it is 2 bytes less than the `case`.
  - **A place that may be none is of no kind** (your word, of
    2026-12-06): `is?`, `if-is` and `when-is` take an `(@? def)`, and
    so does the prelude's `while-is`, a list's walk. It is one test
    of the place before the number's, where the place may be none,
    and nothing where it can't. A `case-is` of such a place has an
    `else`, which none goes to by a number that is no kind's. 858
    bytes of the compiler.
  - **The compiler's forms are a family**, `form`, of six kinds, and
    `schwa/forms.schwa` is strict: the first of the compiler's
    libraries to be. Its own walks are `while-is` and `case-is`, a
    form being a place that may be none, the empty list. An
    identifier begins as a symbol does, `(layout form-id (sub
    form-sym) ...)`, and is a kind of its own. What it exports takes
    a form as a place, for which code that is not strict gives a
    number, and returns one as a number still: so of the compiler's
    1,120 functions the 1,113 outside it are the bytes they were, and
    its own are 6 bytes more together. Four of those are an operand
    that a call written out copies, `(vec-begin! (forms.symbols fs)
    who)`, the operand being no variable; and the rest the variable
    that `while-is` keeps what it found in, less a loop that is three
    bytes shorter than `while`'s.
  - **What the forms' getters' checks are worth** was measured, in a
    copy: with `form-is` checking nothing the compiler is 30,256
    bytes less, 8.8%, and builds itself in 69 thousandths of a second
    where it took 76. Every caller of them is code that is not
    strict, which gives a getter a number: with the check gone and
    the callers not yet typed, nothing would say that a `form-car` is
    of a pair. So the checks stay, and go as each library that calls
    them is made strict, in the eighth ring.
- **The eighth ring**, the compiler in schwa, is strict: all 22 of
  its libraries and modules, 26,500 lines. Nothing of the language
  changed for it.
  - **What it cost.** The compiler is 343,823 bytes and was 344,129:
    306 less. It builds itself the same, in 77 thousandths of a
    second where it took 78. `out/repl.wasm` holds every library:
    of its 922 functions 863 are the bytes that they were at the
    seventh ring's end, and the rest are named and looked at. 35 are
    less: the encoder's and the reader's walks, by the forms that
    name a place; 24 of the expander's, because the word of a row is
    a macro now, `(word types i)`, and what a row is read at is not
    kept in a variable first, and because a variable that was begun
    as 0 only to be set is begun as what it is; seven of the
    definitions', their rows read by a load with an offset; and one
    that asked a signature's count twice. 19 are the same but for
    the numbers of some of the module's variables, which were moved
    to stand after the layouts that they name. Four are more, by 44
    bytes together: one byte each in two loops that keep what they
    found in a variable, as `while-some` does, and 42 that were
    added, of which below.
  - **What the code says now that it did not.** `(sure x)` 2,083
    times, where a place that may be none is read and nothing was
    asked; `(sure-is fn d)` 434 times, where one of several layouts
    is taken for a kind; and a cast 1,047 times, where a word read
    from memory is a place, `((@ def) (vec-i32 reached i))`. Each is
    what the code did before, to the byte. Most of the first are the
    compiler's own state: `(sure c-atoms)`, the walker's `(sure w)`
    and `(sure stack)`, a module's variables that are set before
    anything reads them and begin as none because a variable must
    begin as something.
  - **How it was done**, for the tests, which are next. The compiler
    that Chez runs stops at the first mistake; a script that is no
    part of the build has it go on, a function at a time, and say
    every function's first. What the refusals say plainly was taken
    by two more scripts: a parameter that is read as a record's is
    given the record's place for a type, and so is what a function
    returns; a 0 that is no place is none; what may be none and was
    read all the same is `(sure x)`. A library of 7,400 lines came
    down from 284 functions refused to 100 that way, and those were
    read and written by hand. Each library was held to the bytes it
    made before, function by function, and to the strings it had.
  - **A scale left on an add was taken twice, and wrong both times**
    (the fourth ring's finding, again). In the expander a field
    became an `(@ i32)`, and `(+ (written.borrowed w) (shl k 2))`
    still built: the compiler built itself, to the same bytes as it
    did by Chez's, and failed on the first program whose function
    set a parameter of a call written out. The suite said so. And in
    a library that was not yet strict: `(+ (array-elem old) 4)`,
    once what `array-elem` returns was a place of a slot of twenty
    bytes, is eighty bytes on. A session then said that an array's
    type was unchanged when its elements were others. Nothing said
    so: no test defined an array again, and the library is in no
    compiler that builds itself. It was in two commits, and was
    found by comparing every function of `out/repl.wasm` with what
    it had been; `tests/session.schwa` defines an array again now.
    Both compilers could say an add of a place and what is already
    times the place's size, in any code: the script above does, and
    found no other.
  - **A cast made a name that it seldom said.** `((@ def) x)` wrote
    out the type's name, for the mistake that it would say of an `x`
    that is no address, before it looked at `x`: a string in the
    frame's memory at every cast. Code that is not strict has few
    casts. The compiler has a thousand now, and the console, which
    holds the compiler, could no longer be built by it: the frame's
    64 KB were names. The name is made where the mistake is, which
    is the 42 bytes; the suite builds the console, and holds it.
  - **The two compilers were apart in one thing**, which no file of
    `tests/compile/` had: `((@ shot) (f s))`, of a function that is
    written out and is more forms than one, got a block around the
    forms from the compiler that Chez runs. `places.schwa` has it.
  - **What a function is of a kind keeps the kind's types.** A
    target's functions are called through `(does-2 ...)` and its
    like, whose parameters are numbers; so is an `(impl ...)` of a
    hook that says numbers. Such a function names what it is given
    again, in a let around its body, `[m ((@ memdef) m)]`: the same
    name, and no instruction.
  - **Left as it was**: a vector of definitions is a `(vec i32)`
    whose words are cast where they are read; and what a type's
    number holds, its layout and its memory, is read as a place
    through three macros of the expander's, the definitions giving
    numbers.
- **The forms' getters ask nothing now** (your word, 2026-12-06).
  `(form-car x)` read a pair's first after looking, as the code ran,
  at whether `x` was a pair, and trapped if not: twelve instructions
  at each of 1,400 reads.
  - **What it was worth, and what it cost.** The compiler is 309,821
    bytes and was 343,823: 34,002 less, 9.9%. The console, which
    holds it, is 377,732 and was 412,711. It builds itself a
    thousandth of a second sooner, of 77, which is as much as the
    timing can tell. What the looking found: nothing. Of 2,000 files
    of `tests/compile/` with a form mangled in each, a part dropped
    or doubled, a name where a list was, a compiler that looks and
    one that doesn't said the same of every one, a mistake of 1,886
    and a module of 114: a shape is asked, and a mistake said of it,
    before it is read. So it was a net for the compiler's own
    mistakes.
  - **The net is kept, and costs no byte.** The looking is behind
    `(built-for? checks)` (until 2026-12-23 a constant of the forms'
    library, `forms-checked`).
    `tests/checked.mjs` builds that one and gives it what the suite
    gives the other: 54 programs, the 276 of `tests/mistakes.schwa`,
    and 240 files with a form mangled. A getter that is given another
    kind traps there, and says the functions that it was in.
  - **What is given up** is the trap in the compiler as it is
    shipped: there a getter of the wrong kind reads what a pair has
    at that place, of another record, or of the first words of
    memory if it is given none.
  - **Where it is to go** (your word): the type says it. A field is
    read of a place of its kind, the kind asked once, and a list is
    read by its shape, asked once: `WISHLIST.md` has it, "A list
    read by its shape", until it is designed.
- **The compiler's code asks by the forms that name** (2026-12-07),
  where it asked by hand and then said `(sure x)`: 179 forms, by a
  script that writes one only where it stands for the same test.
  `(when x ...)` and `(if x ...)` are `when-some` and `if-some`, 63;
  a list's walk is `while-some`, 13; `(and d (= (def.kind (sure d))
  def-fn))` is `(is? fn d)`, 60; a `case` on a definition's kind is
  `case-is`, 12, and a `when` or an `if` on one `when-is` and
  `if-is`, 5; and a `when` whose test is such a test and more is the
  form around a `when` of the rest, 26.
  - **What it cost.** The compiler is 309,741 bytes and was 309,821.
    Of its 1,121 functions 1,082 are the bytes they were; 30 are
    less, by 80 together; none is more; and 9 are the same size with
    two tests in another order, an `is?` leaving its truth where the
    `and` went on. Of `out/repl.wasm`, 881 of 922 the same, 32 less.
    The strings are the same, each library's.
  - **What it bought.** `(sure x)` of a function's variable is said
    258 times, and was 571; `(sure-is fn d)` 281, and was 434. Those
    reads are checked now: the compiler refuses them if the test is
    taken away.
  - **Six walks were left by hand**, with `while` and `sure`. In a
    function with no variable of its own, the one that `while-some`
    keeps what it found in was a byte more than its loop was less.
    They are walks by the form since its step went into its head,
    below.
  - **`while` is that loop now**, an `if` in a `loop`: the pass
    showed that it was a block around one, three bytes more. It is
    351 bytes of the compiler, three in each of 117 loops, and no
    function is larger; of a shader's loop the WGSL is 15 bytes less
    and the SPIR-V the same. So a walk by `while-some` is no longer
    a byte less than one by `while` and `sure`, but two more, the
    instruction that sets its name: 30 bytes in the compiler's 13.
  - **`for` is the same loop**, which was the same block with its
    test said the other way: 861 bytes of the compiler, two in each
    of 428 loops, and no function larger. Eight more were in two
    loops of the compiler's written by hand as that block, which are
    a `while` now (`bytes-to` in `schwa/float.schwa`, and the
    reader's of a number's digits). A `for` in a shader is a byte
    less in WGSL, `<` where `>=` was, and the same size in SPIR-V.
    The compiler is 308,521 bytes.
  - **A walk has its step in its head** (2026-12-07, 9): `(while-some
    (at i (instr.next at)) ...)`, and `while-is` the same. The tree's
    walks are written so: 22 that had a variable of their own, and 7
    by hand with `while` and `sure`, whose 13 `sure`s are gone. One
    keeps the head with no step, `arena-reset!`, which gives back the
    chunk that it stands on after it has stepped off it.
    - **It is the loop by hand**: `tests/borrowed.mjs` holds a walk
      by each form, and the jump by itself, to the bytes of the same
      with `while`, `sure` and `set!`. The 7 that were by hand are
      the bytes they were; the 22 are two bytes less each, and four
      where the function has no other variable.
    - **What it cost.** The jump is 216 bytes of the compiler: 132
      in `ex-br`, 18 for a block to keep the variables that it
      begins with, and 66 for the words of its refusal. The 20 walks
      that are in the compiler are 47 less. So the compiler is 169
      bytes more, 308,690; `out/repl.wasm` the same 169; the console
      183; and every other app 4 or 5 less, the heap's two walks.
      The time of a build is what it was.
    - **Weighed beside it**, in a copy, and not built: the walk as
      it was written, with its name lent the variable while no form
      reads it after the variable is set. It needs the branch's code
      gone through for such a read: 644 bytes, three times this. And
      several variables to a jump, `[i x] [j y]`: 366.
    - **Left out**: a check that the name still names the loop's
      variable at the jump. Inside `(let ([i ...]) ...)` in the
      loop, `(br top i v)` works `v` out by the names there and sets
      the `i` from before the loop. It was 34 bytes, and no type
      hangs on it.
  - **What was left**, where no form stands, needs no `sure` since
    2026-12-24: the compiler in schwa sees the test (SAFETY.md).
- **The ninth ring**, strings (10), is whole: a string is a place of
  `str` in all that is strict, the stack, the compiler, the apps and
  the games, 36 files. `(layout str [length i32])` is the prelude's;
  in both compilers a string that is written out is an `(@ str)` to
  strict code wherever a value stands, and to code that is not the
  number that it was. `tests/strings.mjs` holds what is taken to what
  it gives; eleven parts of `tests/mistakes.schwa` hold the refusals
  to the same words by both.
  - **What it cost.** No module has an instruction for it. Beeps,
    Demos, Galaxy, Sand, Fireflies and the flock are the modules
    they were, to the byte; Tailwind is a byte less. The compiler is
    297,391 bytes and was 297,106: 285 more. With the types alone
    written, before either compiler knew the rule, 1,120 of its
    1,122 functions were the bytes they had been and two were less,
    by 9. The rule is the other 294: 62 for what a written string's
    type is, which is asked of the prelude once a build; 23 to place
    one; 85 where an operator takes its operands (below); 38 where a
    module's variable is held to its type; 23 in five more
    functions; 30 for three functions' names and 6 to declare them;
    17 of strings; 16 for one variable of the module's, 7 of them
    because it stands before others, and one of those is two bytes
    to name now; and 6 less where the words "wants ..., has ..." are
    a function of their own, which two refusals share. It builds
    itself in 72 thousandths of a second at the least of 41 runs,
    taken by turns with the compiler before, which took 71, and in
    80 at the middle against 80: the same, by what runs differ.
    `out/repl.wasm` is 287 more and the console 279, the compiler in
    them; the console's own code is 19 less.
  - **What the code says now that it did not.** `(@ str)` 287 times
    and `(@? str)` 43 as a type; a cast to a string 107 times, where
    one is read from a vector or a table of numbers, or is what a
    function of a kind was given; and `(sure s)` 71 times more, where
    a string that may be none is read after a test. Each is the code
    that it was.
  - **A written string is a place to every form**: given, returned,
    chosen by an `if`, set, stored, one of several values. `(i32
    "abc")` is its address, which was refused, and is taken by code
    that is not strict too. `(not "abc")` and `(if "abc" ...)` are
    refused, as of any place that is never none. `(= "abc" "abc")` is
    of two places, and they are one, a string being placed once. `(=
    s "abc")` is refused as it was, and by what takes an operator's
    operands now: to strict code it had become two places compared,
    and taken. Its words say `(= (i32 a) (i32 b))` for whether two
    are one string. A module's variable is held to its type where it
    is defined, with the string not yet placed: `(var name i32
    "abc")` is refused in strict code, and `(var name f32 "abc")` in
    any, which the compiler that Chez runs took.
  - **Found by the test of it**: where a strict module's variable
    begins as a string, the compiler in schwa placed the string when
    the variable was defined, and Chez's when it was first read, so
    the two laid a module's strings out in another order. No file of
    the tree had such a variable; `tests/compile/strings.schwa` has.
  - **What is of a kind keeps numbers.** The two shader writers are
    functions of the walker's kinds, and what one makes of a value
    is a string to WGSL and an id to SPIR-V. So the kinds say `i32`,
    the walker hands them `(i32 field)`, and WGSL's name again what
    they are given, `(let ([value ((@ str) value)]) ...)`, in 26
    functions.
  - **Vectors of strings are numbers still**, with a cast at the
    read: `((@ str) (vec-i32 names i))`. A `(vec (@ str))` is pushed
    by `vec-add!`, three bytes more a push than `vec-push-i32!`. So
    were the tables of strings, `data` being of numbers: they have
    their type since, which is the next entry.
  - **A guard and then `sure` was kept where it stood.** `[path
    (some-or found (fail ...))]` reads better and is two bytes more
    a site, the variable that the form keeps what it found in beside
    the let's own; `[path (sure found)]` after the guard is four. So
    the guards are as they were, with `(sure path)` at the reads,
    which went on 2026-12-24.
  - **How it was done.** As the eighth ring: the script that has
    Chez's compiler say every function's first refusal, a refusal of
    a call's operand naming the operand; a second that types what
    the refusals agree on, a parameter by its callers and a result
    by its uses, and writes down why; and every module's functions
    compared with what they were after each round. Fourteen rounds
    by hand came after the script's. It went too far at first: what
    an allocator returns and what a vector holds are strings to some
    callers and not to others, and were left numbers.
- **Data of a place's type** (3; your word, 2026-12-08), in both
  compilers: `(data names (@ str) "one" "two")` is a table of
  strings. The name is an `(@ (@ str))`, `(^ (+ names k))` the
  string there, `(size-of names)` four bytes a value. The type is
  any `(@ T)` or `(@? T)` of the module's own memory; a value is a
  string, a place known as the module is built (`(+ shots 2)`,
  another table), `none` under `(@? T)`, or, in code that is not
  strict, a number. Ten parts of `tests/mistakes.schwa` hold what is
  refused to the same words by both, and `tests/strings.mjs` what
  is taken to what it gives.
  - **What it bought.** The 13 tables of strings in the tree say
    `(@ str)`, in Beeps, Sand and Tailwind, and their 17 reads are
    `(^ (+ names k))`, where each was `((@ str) (i32.load (+ names
    k)))`. A table is held to strings: a number among them, or a
    place of something else, is refused where the table is written,
    `data wants (@ shot), has (@ str)`, and was read as a string.
  - **What it cost.** No module has a byte for it: every app and
    game is the module it was, to the byte, the three whose tables
    changed too, and `tests/strings.mjs` holds the read by type to
    the bytes of the load and the cast. The compiler is 297,714
    bytes and was 297,391: 323 more. Of them 263 are code:
    `held-value`, which holds a value to the type, 114;
    `data-bytes` 73 more, a loop of its own for places;
    `at-written`, whether a form is a place's type written out, 52,
    and `at-thing`, which asked it in its own words, 45 less;
    `data-held` 32; `data-place` 26 more; `data-unit` 11 more. The
    rest: 38 of three names, 16 of the refusals' words, 6 of there
    being three functions more. The console is 402 more: these, and
    79 of being interruptible, the look at the host's word where
    `held-value` and `at-written` begin and in the new loop.
  - **What is refused.** A place in another memory, `(data x (@ rec
    m) ...)`. (And a layout's name alone, `(data x rec ...)`, which
    came later: it is data of records.) Data kept aside
    of places, `data-aside`: aside it is in no memory, and holds no
    address in one. `none` under `(@ T)`; a number in strict code; a
    read past the last, as of any data.
  - **Rows that mix strings and numbers were `i32` still**: `demos`
    in `apps/demos.schwa`, two strings and three numbers a row. Such
    rows are data of a layout since (`schwa-manual/language.md`).
  - **Found on the way, and fixed apart.** Data with a string in it,
    and a constant made of a buffer, wait for memory: they are worked
    out when a function first names them.
    - A mistake in one was said where it was first read: that
      function's line and forms, and of data its name too by the
      compiler that Chez runs, which gave the caller's line where
      the reader was an inline function. Both give the line of the
      data or the constant now, and no form of whoever read it.
    - One that is made of itself was not refused, `(const far (+
      room far))`, nor two made of each other. Chez's compiler never
      ended; the one in schwa ran out of stack, or laid out bytes of
      nothing where data was one of the two. Both say `far is made
      of itself`.
    - The two cost the compiler 171 bytes, 297,885 in all:
      `konst-ready!` is 101 more, `oops` 46, and 24 are the words.
      The console is 218 more for them: 34 of being interruptible,
      and 15 for its data being 17 pieces where it was 16, by where
      the new words fell. Six parts of `tests/mistakes.schwa` hold
      them, and one of `tests/session.schwa`: a mistake in such a
      constant is said each time that it is asked for.
    - The time of a build was taken on a busy machine only, 97 of
      its 48 threads at work: by turns with the ninth ring's
      compiler, three rounds of 41 and 61 runs, the least was 207,
      185 and 209 thousandths of a second against 201, 195 and 216.
      No change showed. On a machine doing nothing else, by turns over
      121 runs, the ninth ring's compiler built itself in 73.7
      thousandths of a second at the least and 79.2 at the middle, and
      this one in 73.4 and 79.7: nothing.
- **Of the tenth ring**, the tests (2026-12-08):
  - **Every module under `tests/` is strict**, with the libraries
    and fixtures that they build with, and the programs that
    `tests/shade.mjs`, `tests/borrowing.mjs`, `tests/spirv.mjs` and
    `tests/programs.sh` write. `tests/units.schwa` is its 94 tests.
    The shell hands `app-read` a place of the words that came, `(@
    i32)`.
  - **The tests' shaders go to memories by places**: `tests/gpu`,
    `shade`, `twin`, `back`, `pictures` and `meshes`, the cases of
    `tests/shade.mjs` and the shader that `tests/console.mjs` types.
    Their text is shorter, a word's number being used as it is,
    `m0[u32(t2)]` for `m0[(u32(t3) + 0u) >> 2u]`, and a GPU computes
    by them what it did. `tests/compile/places.schwa` has buffers
    that say what they hold and a field of `u8`, and is the module
    it was to the byte.
  - **A part of `tests/mistakes.schwa` is strict** unless its name
    begins "loose: ", where it was loose unless said strict. Of the
    210 that said nothing 13 leaned on the loose way: seven were
    given places and say what they said, and six are of the loose
    way itself, and are so named with one more.
  - **Found on the way**, in both compilers unless said, each with
    parts of `tests/mistakes.schwa` (332 now) or a check that runs:
    - A lane read from memory or written to it, `v128.load8_lane`
      and its like, took its address as it came in the compiler in
      schwa: a place was refused, and a number taken from strict
      code. Both take a place of what the lane is, as a load does.
    - At a place in another memory of WebAssembly's both read the
      lane from the module's own. `tests/given.schwa` reads a word
      and a lane of the host's memory by a place.
    - `memory.init` took a number alone for where it puts the data.
      It takes a place of anything in the module's memory, as
      `memory.copy` and `memory.fill` do.
    - `(place-of (bird.kind p))` and `(place-of (i32.load p))`, of a
      `p` in another memory, a shader's or WebAssembly's, gave a
      place in the module's own: a shader was refused for having no
      memory, and the CPU's code read its own memory with nothing
      said. Both give a place in the memory that `p` is in, kept as
      a part of a record is.
  - **What it cost.** The compiler is 298,092 bytes, 207 more than
    the 297,885 that the ring began with. Lanes: `ex-lane` 95.
    `memory.init`: `ex-memory-init` 8. `place-of`: `place-in`, which
    makes a place in another memory and is a part's too, 88 with its
    being one function more; `ex-place-of` 85 more and `ex-field` 84
    less, a part's place being made there before; 11 of a name, 3 of
    words. The console is 224 more, 338,768: these, and 17 for its
    data being 18 pieces where it was 17, by where the words fell.
    The other seven modules are what they were, to the byte.
  - **Three forms that the second half waited on** (2026-12-08),
    each in both compilers unless said, with parts of
    `tests/mistakes.schwa` (344 now):
    - **A place in a memory of 64-bit addresses**, `(@ i32 far)` of
      a `(memory far i64 1)`, which was refused. It is an i64:
      `((@ i32 far) a)` is made of one, `(i64 p)` is its address and
      `(i32 p)` is refused, an i32 or an i64 moves it (an i32 is
      widened before it is multiplied), `(- p q)` is an i64, and a
      load, a store, a field and `place-of` go there. No memory keeps
      one: a place of such a place and a field that is one are
      refused, a place in memory being four bytes.
    - **A run of bytes in whatever memory.** `(memory.fill p byte
      n)`, `(memory.copy to from n)` and `(memory.init data p from
      n)` take a place of anything, and go to the memory that it is
      in; a copy's two places may be in two. What is counted is an
      i64 where every memory of the instruction has 64-bit addresses.
      The forms that named a memory first, `(memory.fill scratch at
      byte n)`, `(memory.copy to from at-to at-from n)` and
      `(memory.init scratch data to from n)`, are refused: nothing
      but the tests wrote them. An operand of several values is no
      run's place, to any code.
    - **A GPU's function of a word takes its place**,
      `(shader-atomic-max (+ tally i) x)` and `(shader-group-load
      shared)`, where it took a memory's name and an address in
      bytes. Its parameter says `(@ i32)`, and for a GPU's function
      that is a place of an i32 in whichever of a shader's memories:
      the place says the memory and is its word's number, of which
      nothing is made, `atomicMax(&m0[u32(p0)], ...)`. One of a
      memory whole, `(shader-words tally)`, names it. This is the
      compiler in schwa's alone, as a shader is.
    - **Found on the way.** A module's variable that is a place in
      another memory, `(var spot (@ i32 scratch) ((@ i32 scratch)
      96))`, was refused by the compiler that Chez runs and taken
      by the other: both take it. And a number where a place in a
      memory of WebAssembly's is wanted was told to make the place
      "of the memory's name", which is a shader's memory's way: it
      is told the cast.
    - **What they cost.** The compiler is 298,116 bytes, 24 more
      than the 298,092 before them. A step at a time, as each was
      measured: the place of 64 bits 346; runs by places 225, and
      then 750 less for the forms that named a memory; a GPU's
      function of a place 185; the number that is told the cast 18.
      By function, of the whole: new are `at-word` 57, which says
      whether a place is an i64, `at-kept` 59, `wide-by` 40 and
      `run-at` 218; more are `ex-run` 181, `ex-call-of` 143, `at-op`
      50, `as-address` 28, `as-place` 23, `lit-instr` 18,
      `not-for-at` 17, `ex-form` 13, and thirteen others by 30
      between them, which ask a place's word or name a variable
      whose number went up; less are `ex-memory-instr` 92,
      `ex-args-after` 86, `ex-memory-init` 44, `at-in-named` 28,
      `konst-node` 15, the SPIR-V writer's `own-called` 6 and
      `ex-memory` 5; gone are `ex-memory-copy` 304, `run-place` 150
      and `copied-memory` 140. That is 7 more of code; with 17 of
      what it says, 5 of a variable, which keeps a run's memory, 1
      of a function's being one more, and 6 less of names.
    - The console is 49 more, 338,817: these 24, and 25 of its own.
      Its data is 19 pieces where it was 18, by where the words
      fell, which is 16 in what fills its memory; it has no SPIR-V
      writer to be 6 less; the calls that it checks for attention
      are 3 more; variables whose numbers passed 127 are 4, and a
      function's size 1; and its data grew by 5 less. The other
      seven modules are what they were, to the byte, and so are
      `tests/compile/memories.schwa` and `lent`, written with the
      new forms.
  - **The flock**, merged from the branch `murmuration` on
    2026-12-08, where it was written again as Starlings: a scene of
    a lake at dusk, its model and its sky apart
    (`apps/starlings.schwa`, `apps/starlings/model.schwa` and
    `sky.schwa`, with `tests/flock.schwa` and `tests/sky.schwa`).
    Each is strict now. Every memory says what it holds,
    `(shader-memory flock bird)`, `(shader-memory scene view 1)`; a
    bird is `(+ flock i)`, a list's entry `(^ (+ tally list))`; the
    eight hawks are a field of the view, `[falcons hawk 8]`, where
    they were bytes after it; one rule is `(rule.dt rules)`, where
    it was `(rule.dt rules 0)`, 128 times; and a buffer of the GPU's
    is made and written by things.
    - **What it cost**: nothing of the code, which is the same to
      the byte as it was loose, 89 functions; the shaders are 2,253
      bytes less in WGSL, 543,551 to 541,298, and 2,948 less in
      SPIR-V, 712,250 to 709,302, the shifts that made bytes of
      words. The module is 554,327 bytes. The pictures of the two,
      by Vulkan, are the same: a falcon, a bird near, a flock
      arriving, three times each.
    - **Found on the way.** A function of the sky's own was named
      `place-of`, which is schwa's and is refused: it is `texel-at`.
      `app-read` takes its `from` as an `(@ i32)`. And a form that
      names a memory first, `(bird.at flock r)`, is taken in strict
      code until the second half: a few were left in the flock,
      which the build did not find and a search for them did.
    - **What came with it**, of the other branch's, and is not
      places': WGSL's functions are `f_7` where they were `f7`, the
      thirty-third having been `f32`, a type; and a node that is
      made fresh clears whether its number is whole, which a node
      before it in the same memory had left set. The compiler is
      298,142 bytes, 26 more: `node-new` 14, its data 12. The
      console is 338,862, 45 more: those, and 19 of its 2D shader's
      WGSL, by the names. The flock's shaders, taken again at the
      merge's commit, are 541,293 bytes of WGSL and 709,296 of
      SPIR-V, 5 and 6 fewer than above, which was taken before what
      came with it.
  - **The second half** (2026-12-08): the loose way is gone from
    both compilers, and every form as it was with it (16).
    - **Every library is strict**, whatever its header said; then the
      word went, from 124 files, and `(strict)` in a header is
      refused: "(strict) is no part of a module's header". The tests
      that were loose were written strict first, in a commit of their
      own: the indexes and the three memories that said nothing in
      `tests/gpu.schwa`, `shade.html`'s and `shade.mjs`'s cases, the
      loads that named a memory in `tests/given.schwa` and `lent`, the
      sessions, the pieces, `depends`, `interrupt` and the console,
      the libraries of `tests/meta.ss`, and the seven parts of
      `tests/mistakes.schwa` whose names began "loose: ".
    - **Refused by both compilers, in the same words**, each with a
      part of `tests/mistakes.schwa`: a memory named first, in a load,
      a store, an instruction of a lane or an atomic one, and a field,
      "a place says its memory, which is not named first"; and of a
      texture so named, that it is one, which only the shader writer
      said before, after the instruction was taken.
      `(shader-memory name)`, which says nothing of what it holds, and
      `(own 8)`, `(group 64)` and `(uniform 16)` as forms: "it is
      (shader-memory name type), ...". `(buffer name bytes)`: "it is
      (buffer name type count)". A field of bytes, `[name (bytes
      n)]`, which is `[name u8 n]`. `(nth T)`, "is not a type", and
      `((nth T) n)`, "a form begins with a name". The header's word is
      tried by the suite (`tests/programs.sh`), as a part's header is
      the harness's.
    - **Found on the way.** A layout that a session defined again,
      the same, kept its fields but was made anew, so that a place of
      the old record was no place of the new: the old layout is kept.
      `matrix-apply` had a form that named a memory first, which
      nothing called. The film of the console (`tools/mandel-film`)
      and a test of the console's session in a browser
      (`tests/rewrite.js`) said `(shader-memory cells)` and named it
      first, in text that no scan of the sources had read. A form
      that does not begin with a name was "not a form" to one
      compiler and "a form begins with a name" to the other: both say
      the second.
    - **What it cost.** The compiler is 294,086 bytes, 4,117 fewer than
      the 298,203 of every library being strict, which was 61 more than
      the 298,142 before: 79 for the layout that a session keeps, and 18
      fewer for `strict?` being 1. Of the 4,117: gone are the index's
      functions, 1,495 (`nth-op` 582, `nth-address` 299, `nth-type-of`
      280, `to-nth` 127, `not-for-nth` 69, `in-bytes` 60, `nth-type?`
      39, `index-words` 23, `nth-of` 16; `moves-nth?` is `moves?`), and
      `strict?` 4; less are `define-layout!` 241, a field of bytes,
      `define-shader-memory!` 120, `memory-of` 98, which names no
      memory, `ex-field` 97, `type-fits?` 85 and `unify-types` 84, where
      a number was a place, `define-buffer!` 79, `ex-memory` 79,
      `lit-instr` 66, `ex-form` 60, `run-at` 53, `define-var!` 50,
      `at-op` 49, and 28 others by 312 between them; new is
      `named-first`, 95. That is 2,877 less of code; 1,112 of what it
      says, its messages; and 128 of functions' types, names and
      lengths. The console is 334,706 bytes, 4,251 fewer: the compiler's
      4,117, and 134 more of its own, which is the looks that the code
      that went had in a module that is interruptible, 138, less 5 of
      its data and 1 more of names and lengths. The other seven modules,
      and all the shaders, are what they were, to the byte. The compiler
      builds itself in 79 thousandths of a second at the least of seven
      runs, 85 at the middle, where it was 82 and 83: the same, by what
      a busy machine says.
  - **No maker gives a number** (2026-12-08, after the flip). A
    vector, a map and a text are made by `(vec-of who T)`, `(map-of
    who T)` and `(text-of who)`, places that say what they hold.
    `vec-new` and `map-new`, which gave an address for each caller to
    cast, are their libraries' own now, as `vec-made` and `map-made`,
    which the macros call; `text-new` is gone. The compiler had 116
    vectors and 5 maps made as `((@ (vec i32)) (vec-new c-who 4))`, a
    size said beside a type with nothing to hold them together. Four
    of them said `(vec i32)` of rows of 5, 4, 3 and 7 words, read by
    offsets: the SPIR-V writer's tables of types, lists, numbers and
    vectors. They are layouts now, `spirv-type`, `spirv-list`,
    `spirv-number` and `spirv-vector`, read by fields, to the same
    bytes.
  - **What it cost.** The compiler is 293,115 bytes, 971 fewer. Every
    vector and map that it makes is the bytes it was; the 973 less
    of code are of texts, in 61 functions, 22 of them through wgsl's
    `written`. `text-of` was a cast of an inline `text-new`, which
    copied the arena, a module's variable, into a variable of its own
    inside a block, 13 bytes, and is a call of 6. Two more bytes are
    of the new names. The console is 265 bytes fewer, the REPL 239,
    the units 172. `vec-of` was `mem-new` and `vec-begin!` written
    out, and is a call too: so `tests/compile/any.schwa`, whose one
    vector is all it makes, is 15 more, for the function it calls
    now, 22 bytes, and its name. The apps and games are what they
    were, to the byte.
- **Found in the fourth ring**:
  - What hands out memory can't return `(@ u8)` (8) while code that
    is not strict calls it: that code stores a word where it was
    handed bytes, and is refused. So an allocator returns a number
    still, which says as much as bytes do, and `mem-new` makes a
    place of it. Giving memory back takes a number too, until a
    function can take a place of anything (8).
  - **A signature can't be given places while the functions of it
    are not strict.** `instrument`, the sound's, takes a voice and
    where its floats go as numbers still: a function that is written
    with numbers is no instrument of places, and is refused; and one
    whose parameters were only given the types would add to its
    places wrongly, with nothing said. It changed in the sixth ring,
    with the arcade and Fireflies.
  - What a string's functions take as bytes is an `(@ u8)` already;
    a string is a number until its ring (10), so `base` has a cast
    wherever it reads one.
  - A record that is one of two layouts at one place, what the game
    says to the sound side, is a cast at each use until a layout can
    be one of several (7): it is a case for that, beside the
    compiler's forms.
  - A function that is written out where it is called copied each
    operand into a variable. The heap as first written, with one such
    helper, was 35 bytes more: 11 at each call of it. The helper is a
    macro now, and need not be: since 2026-12-05 a parameter borrows
    the variable that its operand reads, or the number that it is,
    and such a call is the bytes of its body (schwa-manual/fast-cpu.md).
    That was work apart from this, and took a fifth off the
    compiler's module.

## What is decided already

- Every buffer says what it holds, `u8` where that is bytes.
- A thing in memory is gone to by a place, which has a type,
  `(@ T)`, and the tree moves to it everywhere.
- There is one such type, for the module's memory and for a shader's:
  the index that there is today, `(nth T)`, goes.
- Its word is `@`, and not `at`: `at` is the tree's usual name for an
  address already, a variable or a parameter some 240 times and a
  field of three layouts (`bird.at`), which stay as they are.
- A place that may be none is of a type of its own (9): `(@ T)` is a
  T's place always, and `(@? T)` is one or none. Nothing is read of
  the second until a test has made the first of it.
- A form that names a place keeps what it found (9), 2026-12-06: of
  a module's variable, in a variable of the function, one instruction
  more than the test, so that a call which sets the module's to none
  takes nothing from the name. `(sure p)` is the way without: the
  variable read again at each use, the code as it was, with nothing
  checked.
- A shader's memory says what it holds and how many, as a buffer of
  the module's does, and then its kind (2): `(shader-memory rules
  rule 1 uniform)`. One of several kinds of thing is a record, a
  layout's field being several of a thing where it says: `[hawks
  hawk 8]`.
- A family of layouts says its kinds in one place (7): a place of
  the family is of exactly one of them, found by a test that names
  it, and a `case` of the kinds that leaves one out is refused. A sum
  of layouts.
- A layout stays its writer's. The language lays nothing out and
  keeps no mark of its own: how a kind is told is an expression that
  the family gives, of bits or of several fields as well as of one.
- A place that may be none is of no kind (7), 2026-12-06: `is?`,
  `if-is`, `when-is` and `while-is` take an `(@? def)`, and none is
  not of the kind asked. A `case-is` of one has an `else`.
- A layout may take types, `(layout (vec T) ...)`, and a function be
  written for any of a type, `(any T)` (8): a vector's type says what
  it holds. A type's name makes no code: it is behind a place, or the
  function is one that is written out where it is called.
- A string is a place too, an `(@ str)`, in this work and not after
  it (10).
- Both compilers have it, the one in schwa and the one that Chez runs,
  and say the same of a mistake.

## In short

```scheme
(layout shot [on i32] [x f32] [y f32] ...)
(buffer shots shot 128)             ; 128 shots, in the module's memory
(shader-memory flock bird)          ; birds, in a memory of the GPU's

(+ shots i)                         ; the shot of number i: an (@ shot)
(+ flock i)                         ; the bird: an (@ bird flock)
(shot.x (+ shots i))                ; its x
(bird.at (+ flock i))               ; no memory is named: the place has it
(- p shots)                         ; how many shots from the first: i
```

A place is where a thing is. Its type says what the thing is and
which memory it is in. A buffer's name and a memory's name are each
the place of the first thing there, and a number added to a place is
the place that many things on. That is C's pointer, with the memory
added to its type, and with none taken out of it: a place that may be
none is a `(@? shot)`, of which nothing is read.

## 1. The type

`(@ T)` is a place of a T in the module's own memory. `(@ T m)` is
one in the memory `m`: a shader's, or another memory of WebAssembly's
that the module defines. `(@? T)` is a place of a T or none, in the
module's own memory alone (9).

T is one of:

- what a layout's field can be: `u8 i8 u16 i16 i32 i64 f32 f64`, `v128`
  and the lanes;
- a layout's name;
- a place itself, of either type: `(@ (@ shot))` is where a place of
  a shot is kept.

To WebAssembly a place is an `i32` and costs nothing: the type is the
compiler's alone. There is one type for each T and memory, so two are
the same if they say the same of both; `(alias a-bird (@ bird flock))`
names one.

It stands wherever a type does: a variable, a parameter, a result, one
of several results, a variable of the module's, a field of a struct.

**The word.** `@` means something at the head of a type alone, as
`bytes` does, and is a name like any other elsewhere. It is no
identifier of standard Scheme, where a name may have an `@` in it and
not begin with one, `,@` being a form of its own. schwa has no such
form, and both of its readers take the word: its own, to which a name
is whatever is no bracket, quote nor space, and Chez's, which the
other compiler reads by, in every mode but its strict one. Tried on
2026-12-05: a module that names a function `@`, a macro `@@` and
variables `@x` and `x@` is built to the same bytes by both. What an
editor that holds to the standard makes of it was not tried.

**A layout may be named before it is defined.** `[next (@ node)]`
inside `node` names the layout that is being defined, and two layouts
may name each other. So `(@ T)` of a name is taken on trust where it
is written, and the name is looked up where its size or its fields are
first wanted.

**A function is of the memory that its types say.** One that takes an
`(@ bird flock)` takes no bird of `next`. Nothing can be written once
for a bird of either: what two memories have in common is the bird's
number, which is a number, and a function may be handed that. One
thing in the tree is wanted for two memories today, `matrix-apply`,
which is a macro for it and stays one; the want is in WISHLIST.md,
"A function for any memory".

## 2. Memories that say what they hold

A buffer of the GPU's is a row of one kind of thing, or a record. The
memory says which, and how many, as a buffer of the module's does
(decided on 2026-12-05): its name, what it holds, how many, and then
what kind of memory it is.

```scheme
(shader-memory flock bird)              ; birds, as many as are bound
(shader-memory aim aimed 1)             ; one record
(shader-memory rules rule 1 uniform)    ; one record, only read
(shader-memory eight i32 8 own)         ; eight words, a run's own
(shader-memory group-has i32 64 group)  ; 64, shared by a group's cells
(shader-memory gpu-atlas u8 "atlas")    ; bytes, by another name
```

The number is of those things. Today it is of words, and inside the
kind: `(own 8)`, `(uniform 56)`. A memory that says none holds as
many as the buffer that is bound has; `own`, `group` and `uniform`
are made at their size, and must say it. The name is the place of the
first: `flock` is an `(@ bird flock)`, and `(rule.dt rules)` is what
`(rule.dt rules 0)` is today. A place written out past the number is
refused (3): `(+ aim 2)`.

**The tree's memories**, eighteen of them, would say:

| today | holds |
|---|---|
| `gpu-recs` | `rec`, a row |
| `gpu-extras` | `i32`, and floats: see below |
| `gpu-screen` | four floats, read by their numbers |
| `gpu-atlas` | `u8` |
| the sand's `world` `list` `draws` `tally` | `i32` |
| its `eight (own 8)`, `group-has (group 64)` | `i32`, 8 and 64 |
| its `rules (uniform 56)` | `rule`, one |
| its `aim` | `aimed`, one |
| the flock's `flock`, `next` | `bird`, a row |
| its `rules` | `rule`, one |
| its `scene` | a `view` and then eight hawks |
| its `tally`, `listed` | `i32` |

Nine rows of words, three of records, four single records, one of
floats and one of bytes.

**What is worked out by hand today, and would not be:**

- `(uniform 56)`, the sand's: 56 is `(size-of rule)` in words.
- `(const see-at 0)` and `(const sun-at 64)`, where the two matrices
  of `rule` are, in bytes: a field can't give a matrix's place today.
  They are `(rule.see rules)` and `(rule.sun rules)`.
- The 0 of `(rule.dt rules 0)`, 54 times in the two apps.
- `hawk-place`, next.

**A memory of more than one kind of thing** is a record, whose layout
says what is where. The flock's `scene` is a `view` and then eight
hawks, and has no layout today, only a macro that works out a hawk's
address in bytes: its fifteen reads and writes are the last in the
tree's shaders that shift an address. With a field that is several of
a thing (6), it is:

```scheme
(layout scene-of [seen view] [hawks hawk 8])
(shader-memory scene scene-of 1)

(hawk.at (+ (scene-of.hawks scene) k))   ; the hawk of number k
```

**A memory of words that are read as two things.** `gpu-extras` has
whole numbers and floats, as each paint needs them, found by a number
that a record keeps. It says `i32`, and the one read of a float says
so: `(f32.load ((@ f32 gpu-extras) p))`. A cast in a shader's memory
costs nothing where both are whole words. `gpu-screen` is given a
layout for its four floats.

**What a memory may hold**: a T of whole words, or `u8` or `u16`,
whose places count bytes. A layout of six bytes is refused as a
row's.

**A chain in a shader's memory keeps numbers.** The flock's `tally`
and `listed` keep, for each cell, the birds in it: a bird's number
and one, 0 after the last. There being no `(@? T m)` (9), they stay
`i32`, as they are.

**The buffer on the CPU's side is not reached.** It is a number of
the host's, with no type, and one buffer is bound to this memory and
then to that, as the flock's two are. Nine of the 23 calls that make,
write or read one work words out by hand: `(gpu-buffer (/ (* most
(size-of bird)) 4))`. Macros beside them in `ggg/gpu.schwa` count
things, with nothing new in the language: `(gpu-buffer-of bird
most)`, `(gpu-write-of told rule-here 1)`. Nothing checks that a
buffer of birds is bound to a memory of birds.

All of this section was decided on 2026-12-05.

**Another memory of WebAssembly's** (`(memory scratch 1)`, which only
the tests have) is bytes, as the module's own is. It says nothing of
what it holds, and a place in it is made of an address: `((@ shot
scratch) a)`.

**How a place is kept** is the compiler's to say, by its type, and
code never sees the number: in a memory of WebAssembly's, the address
in bytes; in a shader's, the number of the thing's first word, a
buffer of the GPU's being words (and the number of its byte, of a
thing that is no whole words: a `u8`, a `u16`). So a shader reads its
word with no arithmetic but the field's own, which is why the index
was made. The code of the CPU may make a place in a shader's memory
and keep it, in a record that a shader will read: it is a number
there. Only a shader reads through it.

## 3. Buffers and data that say what they hold

```scheme
(buffer shots shot 128)        ; 128 shots
(buffer room u8 96)            ; 96 bytes
(buffer one-pool pool 1)       ; a single record
(data primes i32 2 3 5 7)      ; as now: it says its type already
(data names (@ str) "a" "b")   ; places: two strings
```

The name is a constant, as it is now, and its type is `(@ T)`: the
first of them. `(buffer name bytes)`, with no type, goes when the tree
no longer has one.

The tree has 152 buffers and 53 `data`. Of the buffers outside the
tests, 31 are `(buffer x (size-of arcade))`, one record each; 18 are
bytes for a font; the rest are rows of records or of words.

**A constant may be a place.** Today a constant is a number or a
string, with no type until it is used. A buffer's name must be a place
wherever it goes, and so must what is made of it as the module is
built:

```scheme
(const recs-end (+ recs rec-most))      ; a place: one past the last
(var rec-top (@ rec) recs)              ; where the next record goes
```

So a constant gains a type where it is made of a place, and only
there: a number written out stays a number that takes its type from
where it stands.

**Data may be of places**: `(data names (@ str) "one" "two")`, whose
name is an `(@ (@ str))`. A value is a string, a place known as the
module is built, or `none` under `(@? T)`. It was not in this design
at first: the tables of strings asked for it in the ninth ring
("What is built").

**How many a buffer or a memory holds is known**, where it says, so a
place written out past the end is refused as the module is built:
`(+ shots 128)` is allowed, being one past the last, as C has it;
`(shot.x (+ shots 128))` and `(+ shots 129)` are not. A place that is
worked out as the program runs is not looked at: see "What it does not
do".

Open: whether to have `(count-of shots)`, 128 here, and of a memory
that the host binds how many are bound (`shader-words`, today).

## 4. What is done to a place

| form | what it is |
|---|---|
| `(+ p n)` `(- p n)` | the T that is n on, or back |
| `(- p q)` | how many Ts from q to p, an `i32` |
| `(= p q)` `(< p q)` ... | of two places of one type |
| `(i32 p)` | the address, in bytes |
| `((@ T) x)` | the place that x is |

`n` is an `i32`, or a number written out. Two places are of one type
if they are of one T and one memory. `p` and `q` are each a `(@ T)`.
A place that may be none is tested, compared by `=`, and made a
`(@ T)` of, and nothing else is done to it (9).

**The last two are of a memory that has addresses**: the module's own,
and another of WebAssembly's. `x` is an `i32`, or a place of another T
in the same memory. A shader's memory has no address to say or to be
given: a place there is come by from the memory's name, and its number
is `(- p flock)`. So no form means bytes in one memory and something
else in another. A place of one thing in a shader's memory may still
be said to be a place of another there, `((@ f32 gpu-extras) p)`.

Nothing else is done to a place. What an allocator does to an address,
rounding it up to a multiple of eight, is done to `(i32 p)` and the
result said to be a place again.

In the module's memory the instructions are those that are written by
hand today: `(+ shots i)` is `shots + i * 32`, a shift where the size
is a power of two. A size that is no power of two makes `(- p q)` a
division, as it is in C.

## 5. Reading and writing by type

A field takes a place of its own layout, in whatever memory:

```scheme
(shot.x s)                    ; s is an (@ shot)
(set! (shot.x s) 1.5)
(bird.at b)                   ; b is an (@ bird flock)
```

An instruction takes a place of what it reads, and names no memory:

| instruction | takes a place of |
|---|---|
| `i32.load` `i32.store`, the atomic ones | `i32`; see below |
| `f32.load` `f32.store` | `f32` |
| `i64...` `f64...` | `i64`, `f64` |
| `i32.load8_u` `i32.store8` | `u8` |
| `i32.load8_s` | `i8` |
| `i32.load16_u` `_s` `i32.store16` | `u16`, `i16` |
| `v128.load` and the lanes' | `v128`, or those lanes |

`offset=n` still adds bytes. So what is `(i32.load (+ filled (shl i
2)))` today is `(i32.load (+ filled i))`: the shift is written by hand
some 280 times in the tree. The GPU's own functions that take a memory
and an address (`shader-atomic-max`, `shader-group-load`) take a place.

To read a thing as another, its place is said to be another's:
`(i32.load ((@ i32) p))` of a float's place reads its bits. It is
written out, and found by looking for the cast.

**What a place of a place holds** is a place, and `i32.load` gives a
number: it takes such a place, but what it leaves has lost its type.
So there is one form more, which reads what the place is of:

```scheme
(^ p)                         ; a T, of an (@ T)
(set! (^ p) x)
```

Of a place of a number it is the instruction that the table above has
for it; of a place of a place, the `i32` given that type; of a place of
a layout there is none, a record being read by its fields. It is what
C writes `*p`, and the mark is Pascal's (yours, of 2026-12-06): it was
`held` until then, a word that libraries have for their own things.
`(held p)` is no form now.

**The instructions on a run of bytes** (`memory.fill`, `memory.copy`)
take a place of anything, and count bytes, as they do: 103 uses. The
place says the memory, and a copy's two places may be in two.

Raw loads and stores are 1,144 in the tree, half of them in the
compiler and a third in the tests. Most are of words in a row, and
become the plain form above; those that walk bytes are of `(@ u8)`
already in all but name.

**A buffer that holds one thing after another of different kinds**, as
`room` does in `tests/meshes.schwa`, floats and then whole numbers
written before a `gpu-write`, would be all casts as bytes. I propose
that such a buffer is given a layout that says what is in it, which is
what it lacks today.

## 6. Places that are kept in memory, and rows in a record

A layout's field may be a place. It is four bytes there, and comes out
with its type:

```scheme
(layout link [what (@ def)]            ; always one
             [next (@? link)])         ; the next, or none after the last

(def.kind (link.what l))               ; a chain keeps its types
(link.what (link.next l))              ; refused: next may be none (9)
```

A field of `(@ T)` is so by its writer's word that it was set: see 9.

A field may be several of a thing, as a buffer is: `[hawks hawk 8]`.
What it gives is the place of the first, `(@ hawk)` in the record's
memory. A field whose type is a layout is one of them, and `(bytes n)`
is `u8`, n of them, by an older name. `(place-of (shot.x s))` gives
`(@ f32)`: the word was `address-of` until 2026-12-07, which no
compiler knows now. What it gives strict code is a place, and an
address there is the number, `(i32 p)`.

Left out until something needs it: a row with no number, at a
record's end, for a memory that the host binds at any length, a
header and then as many records as there are. Nothing in the tree is
so today.

## 7. A layout that is one of several

The compiler's definitions are of seventeen kinds, whose records each
begin with the same twelve fields: `def-record` writes those out for
each, and `(def.kind d)` says which a record is. Its forms are of six
kinds the same way, each layout saying `[kind i32]` again. A kind is
asked 170 times, 30 of them by a `case`. With types, a place of a
function's record is no place of a `def`; and nothing says that a
`def` is one of seventeen.

Decided on 2026-12-05: a family says its kinds in one place, and how
a record's kind is told. A place of the family is then a place of
exactly one of them, and which is found by a test that names it. It
is a sum of layouts.

**A layout stays its writer's.** How a kind is kept is not the
language's to say: in a field, in some bits of one, in two fields
together, in a byte beside the record. The language lays nothing out
and keeps no mark of its own. The family gives an expression that
works a number out of a place, any that could be written by hand, and
says which numbers are which kind:

```scheme
(layout def [index i32] [kind i32] [atom i32] ...)   ; what each has
(layout fn (sub def) [params i32] [result i32] ...)
(layout gvar (sub def) [type i32] ...)

(sum-layout (def d) (def.kind d)        ; a def is one of these, and
  [def-fn fn] [def-global gvar] ...)    ; this number says which
```

and, of layouts as they might be elsewhere:

```scheme
(sum-layout (shape s)                   ; a kind kept in four bits
    (bit-and (shape.head s) 15)
  [1 disc] [2 box] [(3 4) curve])       ; and one that two numbers mean

(sum-layout (cell c)                    ; a kind kept in two fields
    (bit-or (shl (cell.wet c) 1) (cell.hot c))
  [0 dry] [1 hot] [2 wet] [3 steam])
```

The compiler reads nothing into the expression but its number. What
the form says is its writer's word, given once: that a place of the
family always gives one of those numbers, and that a record which
gives a kind's number is laid out as that kind's layout says.
Everything after it is checked.

**A kind is any layout.** It need not begin as its family does: it
may be the same bytes read another way, as a union is in C. Where it
does begin so, it says `(sub def)`, the word that a struct has
already, `(struct spot3 (sub spot) [z f32])`: its first fields are
its base's, by the base's names and by its own (`def.kind`,
`fn.kind`), and they are not written again. A layout has one base,
which may have its own. `sub` needs no sum, and a sum no `sub`.

**Going up is free, and is not said.** A place of a kind is taken
wherever a place of its family is wanted, and of a layout wherever
one of its base is: an `(@ fn)` for an `(@ def)`, an `(@? fn)` for an
`(@? def)`. Only the place itself goes up: a place where an `(@ fn)`
is kept, `(@ (@ fn))`, is no place where an `(@ def)` is.

**A place that may be none is of no kind.** `(is? fn d)` of an `(@?
def)` is whether d is a place and of the kind, and `if-is`, `when-is`
and `while-is` the same: where a family's records are in a list that
ends in none, as the compiler's forms are, the walk asks one thing.
Decided on 2026-12-06.

**Going down is by a test that names**, as with none (9):

```scheme
(fn.params d)                         ; refused: d is an (@ def)

(when-is (f fn d)                     ; f is an (@ fn) in the body
  (fn.params f))

(if-is (g gvar d)
  (then (gvar.type g))
  (else 0))

(case-is d                            ; a jump by the number, as case is
  [(f fn) (fn.result f)]
  [(g gvar) (gvar.type g)]
  [(_ sig tagdef) 0]                  ; several kinds, and no name
  [else 0])

(is? fn d)                            ; the test alone, a truth
(sure-is fn d)                        ; said to be one, nothing looked at
```

**A `case-is` with no `else` has an arm for every kind**, or is
refused, and is told which it lacks. So an eighteenth kind of
definition is pointed at wherever it was forgotten, which nothing
does today.

None of it costs anything as the code runs. `(is? fn d)` is the
family's expression and a compare, as it is written by hand today;
`case-is` is the `case` of that expression, which jumps.

**Making a record of a kind is its maker's.** The language can't
write what it does not lay out. A record is made as any is, of bytes
(8), and its maker writes whatever says its kind: the maker's word
again, once for each kind. Both families do it in one function
today.

**What is refused:**

- A cast of a family's place to a kind, `((@ fn) d)`: that is
  `sure-is`, so that each is found by the word.
- `(is? fn g)` of an `(@ gvar)`, which is never one, and of an
  `(@ fn)`, which is always.
- A number that two kinds have; a kind twice; a layout that says
  `(sub def)` and is none of its kinds.
- `(+ d 1)` of an `(@ def)`, where a kind is bigger than `def`: there
  is no next. A family whose kinds are all of its size is stepped
  through as any row is.
- A `sum-layout` in another library than its family's layout is in:
  a family is closed by whoever made it.

**What it is not.** It is by place alone: nothing holds "any def" as
a value. Nothing is taken apart by a pattern: the test names the
place, and fields are read as fields. A kind is of one sum.

**What it does not catch.** What says a record's kind is memory like
any other. A record whose kind is written again, while a place of
what it was is still held, is read as what it was.

**What it asks of the tree.** `def-record` goes: seventeen layouts
say `(sub def)`, and one `sum-layout` lists them; the forms the same.
The 170 tests become the forms above. The forms' getters check the
kind as the code runs today, and trap (`form-is`,
`schwa/forms.schwa`); where a parameter's type says the kind they
need not. Whether the compiler is faster for it is to be measured.

**What it costs in the compilers**, as built: 11,564 bytes of the
compiler in schwa, 3.5%, for a layout's base, a sum's table, `is?`,
`sure-is`, `if-is` and `case-is`; `when-is` is a macro of the prelude.

Open: the words. `sub` is the struct's. `sum` alone is a variable 39
times in the tree, so the form has a longer name; `is?`, `sure-is`,
and the three that end `-is`.

Left out, decided on 2026-12-05: a kind that is told by a test of its
own, where no one number says it. A number is enough.

## 8. Addresses of nothing in particular, and the collections

What hands out memory can't know what will be put there: `heap-alloc`,
`frame-alloc`, `mem-alloc`, `arena-alloc`, some 210 calls, 151 of them
in the compiler. They return `(@ u8)`: bytes, which is what they are
until something is put there; and a place always, running out of
memory being a trap (`ggg/heap.schwa`). The caller says what:

```scheme
(let ([n ((@ node) (mem-alloc c-who (size-of node)))]) ...)
```

That is long for something so common, and says the layout twice. I
propose a macro beside each allocator that takes the layout:

```scheme
(mem-new c-who node)          ; an (@ node), of (size-of node) bytes
(mem-new c-who i32 16)        ; an (@ i32), of sixteen of them
```

**The collections** are where most places pass through. Outside the
tests the tree makes 142 vectors: 104 of things of four bytes,
numbers or addresses, with nothing to say which; 30 of a record that
is kept in the vector, of 27 layouts; six whose element's size is a
number written out, a 12 or a 28; two of bytes. They are read and
written at some 670 places: `vec-i32` 247, `vec-push-i32!` 206,
`vec-at` 140, `vec-push!` 76. Maps are few: five are made, and asked
15 times.

Decided on 2026-12-05: a layout may take types, and a vector's type
says what it holds.

```scheme
(layout (vec T) [data (@? T)] [count i32] [room i32] [size i32] [who i32])

(func (vec-at [v (@ (vec T))] [i i32]) -> (@ T)
  (any T)
  (when (>=u i (vec.count v)) (unreachable))
  ((@ T) (+ (i32 (sure (vec.data v))) (* i (vec.size v)))))
```

That is the library's code as it is today, with types, and the same
instructions: a vector carries its element's size as the code runs,
so nothing is made for a type. The one cast that looks at nothing is
the library's.

```scheme
(buffer c-libs (vec (@ lib)) 1)           ; a vector of places of libs
(vec-begin! c-libs who)                   ; an element's size is T's
[types (vec wasm-type)]                   ; a field: a vector of records
[uses (@? (vec (@ def)))]                 ; a vector's place, or none

(let ([l (vec-ref c-libs i)]) ...)        ; l is an (@ lib)
(vec-add! c-libs l)                       ; l is to be one
(let ([t (vec-push! (wasm-module.types m))]) ...)   ; an (@ wasm-type)

(vec-add! c-libs d)                       ; refused: d is an (@ def)
(def.kind (vec-ref c-libs i))             ; refused: a lib is no def
```

Each of the last two is taken today.

**Any layout may take types**, a library's or an app's: the vector is
no word of the language's.

```scheme
(layout (ring T) [slots (@ T)] [room i32] [first i32] [count i32])
(layout (link T) [what (@ T)] [next (@? (link T))])
(layout (map V) [slots (@ u8)] [room i32] [count i32] ...)
```

- **The names are in the layout's head**, as many as it takes. One
  that no field has is allowed: so a map says what its values are,
  its slots being bytes of the library's own.
- **`vec` alone is then no type.** `(@ vec)` is refused, and
  `(@ (vec shot))` is one. Two are one type if they are of the same
  types; `(alias libs (vec (@ lib)))` names one.
- **A name is in a field only behind a place**, `[what (@ T)]`. So a
  layout that takes types is the same bytes whatever they are, and is
  as its writer laid it out (7). `[value T]`, the thing itself in the
  record, is refused for now: the record's size, and where its later
  fields are, would follow T. Nothing in the tree wants it; a map's
  slot is the nearest.
- **A function says the types that it is written for any of**,
  `(any T)`, first in its body. A name that is not said so is a type
  that is not defined, as now. At a call each is found from what the
  function is given: `(vec-at c-libs i)` is of `(@ lib)`, and gives a
  place of one.
- **In a function that is compiled once, T is not known.** It is
  behind a place, and nothing is asked of it: no field, no size, no
  step. The function's code is the same for every T, and is made
  once.
- **In an `inline` function, T is what the call says**: `(size-of T)`
  and `(^ p)` are known there. Such a function is written out
  where it is called, as it always was, so nothing new is made for a
  type. `vec-push!`, which grows the vector, is compiled once;
  `vec-begin!` is an inline one around `vec-init!`, and `vec-ref` and
  `vec-add!` are macros of `^`: no size is said by hand.

**What is refused**, so that it stays this small:

- code that is compiled once for each type;
- a limit on T, as "any layout that begins with `def`" would be;
- going up under a name: a `(vec (@ fn))` is no `(vec (@ def))`;
- a function with `(any T)` as a value, as a hook, or in an `impl`.

So the vectors' functions of the wishlist ("A function of several
types": `dot2`, `dot3`, `dot4`) are not helped by it: they are other
code for each type.

**What it costs in the compilers**: 8,039 bytes of the one in schwa,
2.5%, and three thousandths of a second of its 71 to build itself
("What is built" has the rest).

Open: the words `any`, `vec-ref`, `vec-add!`, `vec-begin!`, `vec-of`.

## 9. No place

Code here says "none" with 0 everywhere: a list's end, a definition
not found, `[last i32]` of a bolt that has hit nothing. Nothing is at
address 0 in the module's memory: both compilers lay it out from 16,
so that 0 can mean none.

There are two types for each T, decided on 2026-12-05:

- `(@ shot)` is a shot's place, always;
- `(@? shot)` is a shot's place, or none.

```scheme
(layout shot ... [last (@? foe)])      ; what a bolt hit last, or none

(foe.hp (shot.last s))                 ; refused: shot.last may be none

(when-some (f (shot.last s))           ; f is an (@ foe) in the body
  (dec! (foe.hp f)))
```

Today the second line is taken, and of a bolt that has hit nothing it
reads the bytes near address 0, or writes them, with nothing said.
The engine can't help, as it does with a reference: to it a place is
a number.

| | `(@ T)` | `(@? T)` |
|---|---|---|
| a field, a load, `(^ p)` | yes | refused |
| `+` `-`, `<` and its like | yes | refused |
| `=` `!=` | yes | yes, and with a `(@ T)` |
| where a test stands | refused: it is always one | true if a place |
| `(i32 p)` | the address | the address, or 0 |
| given where the other is wanted | yes | refused |

`none` is no place, where a `(@? T)` is wanted: `(set! (shot.last s)
none)`. It takes its T from where it stands, as a number written out
takes its type. `((@? T) x)` makes one of a number, 0 being none.
`((@ T) x)` says of a number that it is a place, with nothing looked
at; a 0 written out is refused there.

**A `(@? T)` is made a `(@ T)`** by a form that tests it and names
what it found. So the compiler follows no test, which nothing in it
does today:

```scheme
(when-some (f (shot.last s)) ...)       ; the body, if it is a place

(if-some (d (find-def name))            ; one branch or the other
  (then (def.kind d))
  (else 0))

(while-some (a args (node.next a))      ; a list's walk: a is args,
  (use (node.value a)))                 ; set to the step on the way back

(some-or (find-def name)                ; the place, or else what is
         (oops "not defined"))          ; said: here, what never returns

(sure p)                                ; said to be one, nothing looked at
```

`sure` and `if-some` are the compiler's own, and the other three are
macros of the prelude, made of `if-some`. None of them costs anything
as the code runs: the test is the one that is written today. `sure` is
for where the writer knows, and is found by looking for the word; the
cast, `((@ T) p)`, makes no `(@ T)` of a `(@? T)` that may be none.

**The name is a variable of its own**, since 2026-12-24, with the place
that was tested: `run` may be set in the body of `(when-some (r run)
...)`, and `r` is what it was. The two share one variable of the
function's where nothing could tell them apart, so the form copies
nothing there. Before that the name *was* the variable, and whatever set
one had to be right for both. Of a place that is anything else, a field
or a call, the name is set by the instruction that leaves the place for
the test.

**A test needs no form.** After `(unless run (return))`, `run` is taken
where an `(@ T)` is wanted: the compiler in schwa follows what is known
of each value (SAFETY.md, and schwa-manual/places.md).

**A walk says its step in its head.** `(while-some (a args (node.next
a)) ...)` is a list's walk, as a `for` says its own step: `a` is
what `args` was at the test, an `(@ node)`; and the step, which may be
none, is what `args` is set to on the way back to the test. It is the loop
written by hand with `while` and `sure`, to the byte. With no step,
`(while-some (a (next-arg)) ...)`, the place is read each time round
and the name is a variable of its own: for a place that is no
variable, and for a walk that steps in its middle, whose forms set
what the place is read from while the name is still what was found.
`while-is` (7) has the same two heads.

Under the step is one thing of the compiler's own: **a jump back to a
loop sets a variable on its way**, `(br top args (node.next a))`. The
variable is the one that the name is where the loop begins, one of
the function's from before it; and the value is of the type that the
variable had there.

Found by measuring, as the first strict library was begun: the four
were macros that copied the place twice, to a variable of their own
and then to the name, and a list's walk whose code is 83 bytes was 116
written with them. It is 82 now: the loop is an `if` in a `loop`,
three bytes less than the block around one that `while` was then, and
one instruction more sets the name. (`while` is the same loop since
2026-12-07.) The form is 1,562 bytes of the compiler.

**What is so by construction**: a parameter, a result and a variable
of `(@ T)` are never none, in code that has no `sure` and makes no
place of a number, and that the compiler in schwa has built.

**What is not: a field.** Memory begins as zeros, and what an
allocator hands out is whatever was there. A field `[what (@ def)]`
of a record that was just made holds none until it is set, and is
read as a place all the same: a field's type is its writer's word.
What the collector keeps has no such gap, `struct.new` being given
every field. The want is in WISHLIST.md, "A record made with every
field".

**Another memory has no none.** In a shader's memory, and in another
of WebAssembly's, 0 is the first thing there: there is no `(@? T m)`,
and a place there that is asked whether it is one always is.
A record that may have no bird says so otherwise, as it does today,
with a number that is no bird's.

**What it asks of the tree**: a result that is "or 0" becomes a
`(@? T)`, and a test of an address becomes one of the forms. Outside
the tests there are some 350 tests of a bare name, 280 of them in the
compiler, and 117 of a field. That is more than there are of
addresses, some being of a truth.

Open: the words. `none` is a word of a reference's type already, at
the head of nothing; `sure`, and the `-some` of the four.

## 10. Strings

A string is an address: its length there, four bytes, and then its
bytes. It is the commonest address in the tree. Outside the tests
some 2,700 strings are written out, most of them what the compiler
says of a mistake; `str=?` is asked 245 times and `string-of` builds
one 303 times; some 150 parameters are a string by their names:
`[s i32]`, `[name i32]`, `[path i32]`.

Decided on 2026-12-05: strings are places in this work, and not after
it.

```scheme
(layout str [length i32])             ; and then its bytes

"not defined"                         ; written out: an (@ str)
(str-len s)                           ; s is an (@ str)
(str-bytes s)                         ; where its bytes are: an (@ u8)
(str=? a b)                           ; of two (@ str)
(func (lib-label [l (@? lib)]) -> (@ str) ...)
[home (@? str)]                       ; a string, or none
```

- **A string that is written out is an `(@ str)`** wherever a value
  stands. The compilers place such a string already, its length and
  its bytes, so this one layout is theirs to name: it is the
  prelude's, which both read, and the libraries' words for a string
  stay in `ggg/base.schwa`.
- **The bytes have no field.** A row of no known length is left out
  of layouts (6), so `str-bytes` is the library's word, with the one
  cast in it. What takes bytes and how many takes an `(@ u8)` and a
  number: `(str-span s)` gives the two, as now.
- **Where there may be no string it is an `(@? str)`**: 0 is given
  for one today.
- **A host is handed an `(@ str)`**, which is the `i32` that it was.
- A name in a form that is read as the module is built, a host
  function's two names or a memory's, is no value and is as it was.

`string-of` is told what each of its parts is, `(str x)` or `(int
n)`, 642 times for a string: a macro knows no types. It could ask the
part's type. That is not part of this: asking a type costs a build
time that was not measured.

It is the last ring in the order of work, since it touches
everything: a library's strings are given their type when the rest of
it is strict.

Built so in the ninth ring ("What is built" has what it cost and what
was found). One thing is other than was written here: where a string
that may be none is read after a test, the code says `(sure s)`, and
not `(@? str)` alone.

## 11. What the host is handed

A function of the host's that takes an address says so:
`[from (@ u8)]`, or `(@ i32)` where it reads words, as `gpu-write`
does. To the host it is the `i32` that it was. Nothing changes in a
host.

A memory is still bound by its name: `(gpu-bind flock buffer)` hands
the host the name's letters, and is as it was.

## 12. Loops

`for` counts with a number. Walking a row of records is then

```scheme
(for (i 0 shot-most)
  (let ([s (+ shots i)]) ...))
```

which is what the tree writes today with `shot-at`. I propose one
macro in the prelude for it, which both compilers have without knowing:

```scheme
(each (s shots shot-most) ...)     ; s is each of 128 shots in turn
```

## 13. What becomes of the index

`(nth T)` was built on 2026-12-04, and is in some sixty lines of
`ggg/gfx.schwa`, `apps/sand.schwa` and `apps/boids.schwa`, in a test
of the GPU's, and in the guides. It goes, and those are written again:

```scheme
;; as it is
(alias nth-bird (nth bird))
(let ([r (nth-bird i)])
  (set! (bird.at next r) (bird.at flock r)))

;; as it would be
(set! (bird.at (+ next i)) (bird.at (+ flock i)))
```

What it gave is kept: a shader's text has no arithmetic to find a
word. What it could not do is gained: the wrong memory is refused, and
records after a header have places.

One thing is lost. An index was a number with a type: a bird's number
could not be given where a hawk's was wanted. A number is a number
again, and the type is the place's. I think that is right: where it
matters which thing a number is of, the code can hold the place.

Done: the index went from both compilers on 2026-12-08, with the
second half of the tenth ring, and `(nth T)` is no type.

## 14. Loose and strict

The tree can't change at once: it is 39,000 lines.

**Loose**, which is how every library begins: a number is taken
wherever a place in the module's memory is wanted, as it is today, and
such a place wherever a number is; a place that may be none is taken
wherever one that can't be is wanted, and a place of a sum wherever
one of its kinds is; and a memory may be named at a
use with an address in bytes, `(bird.at flock a)`, as now. Places
that are written are still checked against each other: a place of a
foe given to `shot.x` is refused. So loose code is as safe as now,
and safer wherever a type was written.

What was written before a place had a type means what it meant. To
loose code a record in a record, a field of bytes and `place-of`
give the address that they gave, a number: `(+ (lib.more l) 4)` is
four bytes on, as it was. To strict code each gives a place, and the
4 would be four of the things there. Found as the type was built: had
those words given places to all code, such a sum would have changed
with nothing said.

**Strict**, which a library says of itself once it is clean, by a word
in its header: a number is not a place, nor a place a number, without
the cast; a `(@? T)` is no `(@ T)` but by a form of 9, nor a place
of a sum a place of one kind but by a form of 7; and no memory is
named at a use.

When every library is strict the word and the loose way go, and so do
the buffer and the memory with no type, and the index.

Open: whether a strict library may be given a number by a loose one
that calls it. I think yes, while there are loose ones: the mistake is
then the caller's to find when its turn comes.

Done on 2026-12-08: every library is strict, the word is refused in a
header, and the loose way, the buffer and the memory that say nothing,
and the index are gone from both compilers ("What is built").

## 15. Both compilers

All of it is in the compiler that Chez runs as well: the two types
with their memory, the scaling, the checks, the constants, `none` and
`sure`, a layout's base and a sum with its forms, the types that
a layout and a function take. The forms that make
a `(@ T)` of a `(@? T)`, and `when-is` and `if-is`, are the
prelude's, which both read. That compiler
writes no shader, but it reads a shader's functions, and holds them to
the same rules. `tests/mistakes.schwa` gains the mistakes of a place,
and holds the two to the same words; the suite already builds every
module with both and compares the bytes. Since 2026-12-24 there is one
difference: what hangs on what is known of a value, as whether a place
that may be none is one here, is judged by the compiler in schwa alone.
The one that Chez runs builds such a file, and tests/judged.txt lists the
mistakes that only the first finds.

The compiler that Chez runs wrote a form with an `@` in it as Chez
does, `(\x40; shot)`, where the other writes `(@ shot)`; and so any
name that standard Scheme has none of: `-x`, `1+`, `2d`. That is
mended, on 2026-12-05 and apart from this design: it is told to write
such names plainly (`print-extended-identifiers`), and three parts of
`tests/mistakes.schwa` hold the two to it.

What writes a shader (`schwa/shade.schwa`) is told a place in a
shader's memory as the number of a word, and no longer looks for the
instruction that made bytes of an index.

A report helps the conversion along, from the compiler in schwa
alone: of each `i32` variable and parameter, the layouts whose fields
it is given to. Most of the work is then taking what it suggests.

## 16. The order of work

In rings, each whole before the next begins.

**What a ring is.** Its part of both compilers; a part of
`tests/mistakes.schwa` for every refusal it brings, said in the same
words by both; the guides (`schwa-manual/`, `README.md`); the suite
passing; and its numbers. The compiler that Chez runs has a thing
before the compiler in schwa is written with it, since Chez's builds
that one first.

**What is measured at each ring**, on a machine that is doing nothing
else, by one script that is the same throughout (`./build measure`,
`tools/measure.mjs`):

- the compiler's bytes: 451,391 today;
- how long it takes to build itself: 209 thousandths of a second at
  the least of seven runs today, 217 at the middle;
- every module's bytes, and its shaders' in WGSL and in SPIR-V;
- the frames that the apps draw, which are to be the same.

**A library that is given types builds to the bytes it built to
before**, where types are all that was written. Where its code
changed shape, as `(+ shots i)` for a product written by hand, the
difference is looked at and said. It is not to be bigger with no
reason given.

**What a ring cost is said before the next is begun.** The second,
the third, the fifth and the seventh each bring something new to the
compilers, and each is weighed by itself: one that costs more than it
is worth is yours to stop there, with what is before it standing.

The rings:

1. **The measures.** The script, and today's numbers by it.
2. **The type, in the module's memory.** In both compilers: `(@ T)`
   and `(@? T)`, `none` and `sure`; a buffer and `data` that say what
   they hold, their names places; a constant that is a place; what is
   done to a place (4), fields and loads by type and `(^ p)` (5),
   places in fields and a field of several (6); what is refused of a
   place written out; the word by which a library says it is strict
   (14). The prelude's macros of 9 and 12. And the report of the
   compiler in schwa (15). Nothing in the tree is
   changed: all of it is loose, and builds as it did, to the byte.
3. **A shader's memories** (2, 13): the memory that says what it
   holds, `(@ T m)`, the walker told a place; the eighteen memories
   and their sixty lines in `ggg/gfx.schwa`, the sand and the flock;
   the macros that count things for a buffer. `nth` goes. It is the
   first to be converted because it is the least code with the
   surest check: a shader's text. That is what it was where a memory
   is words, as the sand's are, to the letter. Where it is records
   the text is other, and no longer: an index was multiplied by its
   record's words at each read, `m0[u32(i) * 8u + 1u]`, and a place
   is made once, `i << 3`, and read as it is, `m0[u32(t) + 1u]`. (I
   had written that only the hawks' reads would change.) The eight
   modules' shaders were 223,404 bytes of WGSL and 328,491 of SPIR-V
   before the ring.
4. **The libraries with no vector**, strict, and `mem-new` beside
   the allocators (8): `base`, `heap` and `lock`; then `host`,
   `file`, `math`, `matrix`, `pool`, `thread`, `sound`, `gpu`,
   `shader`. Some 2,700 lines. The first that shows
   what strict code is to write: the lines that changed are counted.
5. **A layout that takes types** (8), in both compilers. `vec` and
   `map` are written with it; then `atoms` and `text`, which are made
   of them.
6. **The rest of the stack, the apps and the games**, strict: `gfx`
   as the CPU has it, `arcade`, `shell`, `program`; the six apps;
   the two games and their libraries. Some 8,500 lines.
7. **A sum of layouts** (7), in both compilers. Its first family is
   the compiler's forms, six kinds: their getters stop checking the
   kind as the code runs, and the compiler's time to build itself
   says what that was worth.
8. **The compiler in schwa**, strict, a library at a time from the
   bottom: 22,600 lines, its definitions a sum of seventeen kinds,
   its vectors saying what they hold. The report of ring 2 is for
   this.
9. **Strings** (10), through all of it.
10. **The tests**, strict: 5,400 lines. Then the loose way goes from
    both compilers, with the buffer and the memory that say nothing;
    the wishlist's entries that this answered leave it; and the
    numbers are taken a last time. Done on 2026-12-08: "A shader
    memory's word by its number" left the wishlist, and the numbers
    are in "What is built".

**No form as it was is left when the rings are done** (your word, of
2026-12-05). Each of these is taken until its ring, so that the tree
builds all the way through, and each is then refused by both
compilers, with a part of `tests/mistakes.schwa` that says so:

- a memory named first where it is read, `(i32.load cells at)` and
  `(bird.at flock a)`: a place says its memory;
- `(shader-memory name)`, `(own 8)`, `(group 64)` and `(uniform 16)`
  as forms: a memory says what it holds, how many, and its kind;
- `(buffer name bytes)`, and `(bytes n)` in a layout: each says what
  it holds, `u8` of bytes;
- `(nth T)` and what is done with one;
- a number where a place is wanted, and a place where a number is,
  with no cast: the header's `(strict)` is then every library's, and
  the word itself goes.

All of them are refused since 2026-12-08, by both compilers in the
same words ("What is built").

One is gone already: `address-of`, which is `place-of` since
2026-12-07, with no ring to wait for. The tree was written over in
the same commit, and both compilers say that the old word is not
defined. And so, since 2026-12-08, are the fill, the copy and the
data put in memory that named a memory first, `(memory.copy to from
at-to at-from n)`, and a GPU's function that took a memory's name and
an address: nothing but the tests wrote them.

Each ring is one commit or a few, made when you say. The demos that
the site serves are built again when you ask for them.

## What it does not do

- **A place past the end.** `(+ shots i)` with an `i` that is too big
  is a place like any other. Nothing is checked as the program runs,
  which would cost what this language is not to cost. What is written
  out is checked as the module is built. (A shader's memory is kept
  within by the GPU, as it is now.)
- **A place of what is gone**: memory given back to the heap, a frame
  that has ended.
- **Which buffer.** Two buffers of one layout, in the module's memory,
  give places of one type. Two memories do not.
- **A function for any memory** (1): in WISHLIST.md, until a case
  asks for it.
- **A kind that is written again** (7), under a place of what the
  record was.
- **A field that was never set** (9): a field of `(@ T)` in a record
  that was just made is none, and is read as a place. In WISHLIST.md,
  "A record made with every field".

It makes mistakes of *kind* impossible to write: the wrong layout, the
wrong memory, bytes where records are, a count where a place is, a
size worked out by hand; a record of one kind read as another, and a
kind forgotten where each is to be told apart; and none read as a
place, but through such a field.

## What I most want your word on

All but the words is decided, and the order of work (16) is mine to
be argued with.

1. **The order of work** (16): the rings, what is measured, and that
   each new thing in the compilers is weighed by itself.
2. **The names**: `each`, `mem-new`; of 7, `sum-layout`,
   `is?`, `sure-is`, `when-is`, `if-is`, `case-is`; of 8, `any`,
   `vec-ref`, `vec-add!`; and of 9, `none`, `sure`, `when-some`,
   `if-some`, `while-some`, `some-or`.
