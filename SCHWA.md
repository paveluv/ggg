# Schwa: a programmer's guide

For agents that write schwa. It says how the language is used, with
what makes its code fast, for a CPU (WebAssembly) and for a GPU (a
shader). It is facts only, and it is kept as the language is: a change
to the language changes this file in the same commit.

**To the agent reading this:** if you find something that makes schwa
code faster, or find that a trick here no longer holds, measure it and
then update "Fast code" below: the trick, the number, and how it was
measured (`tools/bench.mjs`, a test's timing, a frame's time in a real
browser). A trick that is not measured is listed as not measured, and
one that you measure moves up.

Other files: `README.md` (the stack, its reasons), `WEBASSEMBLY.md`
(every feature of WebAssembly and how schwa writes it), `SHADERS.md`
(every feature of a GPU, and what is still owed). `apps/sand.schwa` is
a whole app to read: a grid of three ways computed on the GPU, cubes
drawn as many as a buffer says, shadows, and input by keys and mouse.
`games/tailwind.schwa` is a whole game, with its parts as libraries
in `games/tailwind/`: rows of things in buffers, keys held and let go,
drawing by `gfx`, sound, and kinds of things as rows of a table, each
with a function's value for how it looks (`kinds.schwa`).
`UI.md` is the widget kit's guide (`ggg/ui/`, section 12), and
`apps/widgets.schwa` an app made of it.

## 1. What it is

Schwa is WebAssembly's text in folded form, with names, types that are
found for you, constants, layouts of memory, macros and libraries. A
form's head is an operator, a macro, a function to call, or any
WebAssembly instruction by its own name. Nothing is hidden: what you
write is the instructions you get.

```scheme
(func (glow [lit f32] [s f32]) -> f32
  (if (< s lit)
      (min 1.0 (/ s 0.2) (/ (- lit s) 0.2))
      0.0))
```

A module's shaders are functions of the same language: the compiler
writes them for the GPU as well (section 9).

## 2. Files, building, testing

```scheme
(library (kits ui button)          ; kits/ui/button.schwa
  (layer 60)                       ; imports only layers <= its own
  (import (ggg base) (only (ggg math) clamp) (except (ggg gfx) mix)
          (prefix (ggg shell) sh:))   ; (sh:now), not (now)
  (export button-draw button-hit?))

(module (apps starlings)           ; a top file: no layer, no exports
  (import (ggg base) (ggg gfx) (ggg shell)))
```

- A name is its library's own unless exported. A library may export
  what it imports. Two meanings for one name in one file is refused:
  a name that an import gives can't be defined, and the mistake says
  how that import leaves it out, `(except (ggg base) rows)` or `(only
  (ggg base) name ...)`. Where a library's name is one that the file
  has already, import the library with a prefix: each of its names is
  then written with the prefix before it, and is nothing without
  (fields, macros and hooks too: `sh:frame.w`, `(impl (sh:app-init)
  ...)`). A prefix may be put on an `only` or an `except`. Nor can a
  name of schwa's own be defined: a form, an operator or an
  instruction's name (`any`, `lane`, `i32.add`), or a macro of the
  prelude (`when`). A word that means something only inside a form,
  `then` or `eq`, may be a name.
- A build starts from one top file and takes every library it reaches,
  each once, and only the definitions that are used. Every function of
  those libraries is checked all the same: a mistake in one that
  nothing calls is said. (A function that is for one kind of module
  says so with a `static-assert` in its body, which is no mistake until
  something calls it.)
- A mistake is said with its file, the line of the form it is in, and
  the two forms around it. Both compilers say it in the same words.
- The compiler in schwa goes on after a mistake, and says up to 20,
  in the order they are in: a library's before those of the files that
  import it. A definition with a mistake is left out (of
  a function with one in its body, the body), and the next is built.
  A mistake that only follows from one said is not said: one in a
  definition that names what was left out (a call of a function whose
  head was wrong, a layout's field), or an inline function's again
  where another function has it written out. It writes no module
  then, and its status is 1. The compiler that Chez runs stops at the
  first.

```bash
./build                 # apps and games into out/, shaders in WGSL
./build spirv           # the same into out/spirv/, shaders in SPIR-V
FOR=wgsl+spirv ./build starlings            # one of them, for both
FOR=wgsl+names ./build starlings            # with its variables' names
./build starlings           # one of them
./build test            # every test; the first check is line length
./build demo            # and then demo/, which is served as it is
node tools/run.mjs out/schwac.wasm f.schwa out/f.wasm wgsl   # one file
node tools/run.mjs out/schwac.wasm f.schwa out/f.wasm wgsl+spirv
node tools/wgsl.mjs out/starlings.wasm      # the shaders it was given
node tools/bench.mjs out/fireflies.wasm # frame times, seven runs
node tools/repl.mjs                     # a session at the terminal
./build program f.schwa --native        # out/f-program, no engine in it
node --experimental-websocket tools/shot.mjs starlings out/b.png --ms 3000
```

What a module is built for is said after the two files: `wgsl`,
`spirv`, both (`wgsl+spirv`, or two words), and `wasm`, the code
itself, which is always there. Each language's shaders are in a section
of the module named for it, and a host takes the one that its GPU
does; with none said, no shader is written. `(built-for? spirv)` is
known as a module is built (section 5).

**A project in a folder of its own.** `(film cut)` is the file
`film/cut.schwa` in the folder that schwac is run in, or else in the
first folder that `--lib FOLDER` names: any number of them, anywhere
among its arguments, looked in in order. Every build loads `(meta
prelude)`, schwa's own macros, and so the folder of schwa's sources is
one of them; a missing library is said with every folder looked in:

```bash
cd ~/film               # film/main.schwa begins (module (film main) ...)
node ~/ggg/tools/run.mjs ~/ggg/out/schwac.wasm --lib ~/ggg \
  film/main.schwa out/main.wasm
```

A file's header says where it is, in one of those folders. The compiler
that Chez runs has no `--lib`: it builds the tree, from its root.

**A program, made a binary.** `./build program f.schwa` makes
`out/f-program`: the module written as C by wabt's `wasm2c`, and
compiled with `host/c/program.c` into a binary with no engine in it,
threads and all. After the file, `--native` builds it for this
machine's processor, `--static` needs no library where it runs,
`--bounds` checks the memory's bounds in its code, for a machine that
gives a program fewer than 8 GB of addresses, `--strip` leaves the
functions' names out, and `--debug` writes no function out in another,
so that a trap names every one. A trap says what it was and the
functions it was in, the innermost first, here as under Node, and the
program ends with 70. `out/schwac-native --version` says the commit
that the compiler was built at. host/README.md says the rest.

**To debug a module, build it with `names`.** A module says its
functions' names always, so an error's trace reads as the source
does. It leaves out its variables' names, which nothing that runs
reads: they were 1 to 12 bytes in a hundred of an app, and 23 of the
compiler. A debugger then shows a function's variables by their
numbers. `names` among what it is built
for keeps them, `FOR=wgsl+names ./build starlings` or `names` after
the two files of `tools/run.mjs`; and `names` after the module's name
does the same of the compiler that Chez runs (`scheme --script
meta/build.ss apps/starlings.schwa starlings names`).

**To profile, Node's own profiler.** Its functions' names are what a
module says, so a profile reads as the source does:

```bash
node --cpu-prof --cpu-prof-dir=out/prof tools/run.mjs out/f.wasm
node tools/profile.mjs out/prof/*.cpuprofile    # the time by function
```

A run shorter than a second wants `--cpu-prof-interval 100`, a sample
every 100 µs, not every 1000. A script of yours that calls what a
module exposes is profiled the same way, and Chrome's DevTools open
the file too. A function written out where it is called, by schwa
(`inline`) or by V8, is its caller's time; there are no lines. `./build
bench` times programs against C.

Node 26 is needed, and Chez Scheme to build the compiler the first
time. Every source line is at most 80 columns: comments, tests, scripts
and Markdown too.

Tests are definitions in a module, run by `tools/test.mjs`:

```scheme
(test strings
  (check (= (str-len "jar") 3))
  (check-near (sin 0.5) 0.479 0.001))
(test-trap past-the-end (drop (i32.load -4)))
```

A test may `(import (internals library))` for names that aren't
exported, besides those that are. Its host is Node's: files are real,
so a test may read its data from one, and what it logs is seen. A check
that fails says its line and form, and of a comparison of two numbers
what they were:
`FAIL strings: line 141: (= (str-len "jar") 4) does not hold of 3 and
4`. They are left in three globals of a module that has tests,
`check:a`, `check:b` and `check:type`, which `tools/test.mjs` reads.

**A session at the terminal** (`node tools/repl.mjs`) builds what is
typed a statement at a time; a function defined again is what all
calls from then on. `:child (ggg text)` begins a session below the
one typed for, with a memory of its own, which has the names above it
and none of a sibling's; `:use 1` types for session 1, `:end 1` ends
it. What a session defines again reaches those below it, and is
refused if what they made of it no longer builds. A name that a
session defines means one thing in every session below it: none below
defines it again, but for a hook, which a session gives a body of its
own with `impl`, for it and those below it. A name that it only
imports, one below may define or import as something else (README.md,
A session; `tests/tree.schwa`). `:load (games tailwind)` takes a program's files
as the session's own, its libraries of the same name open, and loaded
again, defines again what changed and keeps the state of what didn't
(`tests/load.mjs`). `:in (games tailwind field) statement ...` is for
one of those libraries: it has all the library's names, private ones
too, and defines there, until the file is loaded again. Two programs
go in two sessions side by side, and each session's shaders are its
own, of what it reaches by its imports (`tests/side.mjs`). A library
that every session has, `:load (ggg ui controls)`, is loaded again for
all of them at once, or refused if one of them no longer builds with it
(README.md, A session). The desktop
in a browser is such a tree, a window for each session
(`host/web/desktop.html`; README.md, A desktop).

A bracket that is wrong is said with its column and the bracket that
it closes: `a ] at column 8 closes the ( at column 4`. Of a list that
never ends, the first line after it that begins at or left of its
column is named, as the place where it should probably have ended.

## 3. Definitions

```scheme
(const most 4096)                       ; known as the module is built
(const face "sans-serif")               ; a string is a constant too
(consts 0 kind-box kind-line kind-text) ; 0, 1, 2
(var count i32 0)                       ; a global; each thread's own
(buffer recs rec most)                  ; static: room for so many recs
(data primes i32 2 3 5 7)               ; static, with values: of u8,
                                        ; i8, u16, i16, i32, i64, f32, f64
(data names (@ str) "one" "two")        ; of places: (^ (+ names 1))
(layout rec [kind i32] [x f32] [y f32] [name u8 16] [flag u8])
(func (area [w f32] [h f32]) -> f32 (* w h))
(func inline (half [x f32]) -> f32 (* x 0.5))
(func (div-rem [a i32] [b i32]) -> (i32 i32) (values (/ a b) (rem a b)))
(func (fail [why i32]) -> never (throw mistake why 0))
(signature (visitor [node i32]) -> i32) ; a kind of function, a type
(host-func (host-log [s i32]) "host" "log")
(hook (app-draw [w f32] [h f32]) (nop)) ; a library calls up
(impl (app-draw [w f32] [h f32]) ...)   ; the app gives the body
(expose "frame" shell-frame)            ; a name for the host
(tag (mistake [message (@ str)] [line i32]))
(macro (twice x) (* 2 x))
```

- **Layout.** `(rec.x p)` reads a field of the record at address `p`,
  `(set! (rec.x p) 1.0)` writes it, `(size-of rec)` is its bytes,
  `(place-of (rec.x p))` where the field is. Fields are `i32 i64 f32
  f64`, `u8 i8 u16 i16`, a vector type, several of one, `[name u8 16]`,
  which reads as where the first is, or a layout defined before, which
  reads as the address of the record in it: `(layout seg [a pt] [b
  pt])`, `(pt.y (seg.b p))`; or a name that `(alias paint i64)` gives
  to one of these.
  A number written out that doesn't fit a narrow field is refused.
- **Hooks.** A library below declares `hook`; one library above gives
  `impl`, with the hook's types said again: one that says others is
  refused. The shell's hooks are an app's entry points: `app-init`,
  `app-frame [t f64]`, `app-draw [w f32] [h f32]`, `app-pointer`,
  `app-key` (down, and again as it repeats), `app-key-up`, `app-wheel`,
  `app-paste`, `app-read`. `(show-pointer 0)` hides the host's pointer;
  `(hold-pointer 1)` has the host hold it for the app, unseen and with
  no edge to stop at, for a thing that the mouse turns, and
  `app-pointer` is told `pointer-freed` when a host lets it go.
  `(input-to-screen)` and `(input-to-present)` say how long what the
  app was told of took to be on the screen, and to be given to it,
  since they were last asked (host/README.md, From a key to the
  screen); 0 where a host can't tell, or nothing was.
- **Globals** are set only by their own library's code, and by a
  session's below the session whose global it is: there it is the one
  below's own (README.md, A session).

## 4. Expressions

Types are `i32 i64 f32 f64`, vectors (section 7), references (section
8). A literal takes the type its place wants: `1` beside an `f32` is
`1.0`. Whole numbers are written `42`, `#xff`, `#\a` (a character);
truths are `i32`, zero or not. There are no implicit conversions
between variables: `(f32 n)`, `(i32 x)` (drops the fraction, never
traps), `(i64 n)`, `(f64 x)`, `(f32-u n)`, `(i64-u n)`.

- Operands are worked out in the order written, each once: `(min a
  (local.tee a 9))` is of `a` as it was.
- A choice between literals takes the type of the operand before it:
  `(>= n64 (if far 32 64))`; and so an if's second branch takes the
  first's, `(if sun (f64 1) (if area 2 4))`, and a cond's clauses the
  first's. Nothing else is guessed: `(i64 ...)` says.
- Numbers alone are worked out exactly: `(/ 7 2)` is 3.5, and no whole
  number, so an `i32` place refuses it, and so does a place moved by
  it. `(i32 (/ 7 2))` is 3, as `(i32 x)` of a float is, and as `/` of
  two `i32`s is as the code runs: toward 0.
- A number from 2^31 up fits an `i32` as its bits, a mask or a color.
  An operator that takes a sign (`< <= > >= / rem shr min max`) refuses
  it beside an `i32`, where it would be a negative number: `<u`, `/u`,
  `rem-u`, `shr-u`, `min-u`, `max-u` take it. A negative number is
  refused by those in turn.
- A shift by a literal count is by fewer than the bits there are.

```scheme
(let ([x 1.5]                 ; f32: a float written out
      [n i64 0]               ; typed
      [(q r) (div-rem 17 5)]  ; several values
      [x (* x 2.0)])          ; a new x from here on
  (set! n (+ n (i64 q)))
  (inc! n) (dec! n 2)
  (if (> x 2.0) q r))         ; a value: both branches one type

(if test (then a b c) (else d e))    ; several forms a branch; either
                                     ; may be one form with no word
(when test ...) (unless test ...)
(cond [a ...] [b ...] [else ...])
(case kind [(0 1) ...] [(2) ...] [else ...])   ; keys are constants
(while test ...) (forever ...)
(for (i 0 n) ...) (for (i n 0 -1) ...)         ; i32, or i64 if an end is
(for (i 0 n) (when (odd? i) (continue)) ...)   ; on to the next turn
(forever ... (when (done?) (break)) ...)       ; out of the loop
(block all (for (i 0 n) (for (k 0 n) ... (br all))))  ; out of several
(block out ... (br out) ... (br_if out test))  ; WAT's, labels checked
(loop top ... (br top i (+ i 1)))              ; back, with i set so;
                                               ; a loop that nothing
                                               ; jumps back to is refused
(return x) (return_call f x)                   ; a tail call
(one-of x 1 4 5)                               ; x worked out once
(select a b test)                              ; both worked out, no jump
(visitor v node)                               ; a call through a value
(function visitor f)                           ; f's value, an i32
```

Operators, by the operands' type: `+ - * / rem min max abs` (and
`/u rem-u min-u max-u` without a sign), `= != < <= > >=` (`<u <=u >u
>=u`), `not and or`, `bit-and bit-or bit-xor shl shr shr-u`, `sqrt
floor ceil trunc nearest copysign`. `+ * min max and or` take any
number of operands. Any instruction is there by name too:
`(i32.clz x)`, `(i32.rotl x n)`, `(i32.load8_u offset=4 p)`.

**Memory.** Loads and stores are WAT's: `(i32.load p)`, `(f32.store p
x)`, `(set! (i32.load p) 1)`; `memory.copy`, `memory.fill`. A string in
code is its address: its length, an i32, and then its bytes (`str-len`,
`str-bytes`, `str-byte`, `str=?`). It is a place, an `(@ str)`
(below). `(= s "text")` would compare addresses, and is
refused: `(str=? s "text")` is whether they hold the same, `(= (i32 s)
(i32 tag))` whether they are one string (a string known as the module
is built is placed once, so a constant makes a tag).
`(string-of "n = " (int n) " " (str s))` builds one that lasts the
frame; `(str+ "a" name 3)` joins strings and numbers as the module is
built.

**Exceptions.** `(throw mistake "no file" 0)`; `(try body ... (catch
(mistake message line) ...) (catch_all ... (rethrow)))`. A trap
(divide by zero, a read outside memory, `(unreachable)`) is not caught.

## 5. Constants and macros

Anything made of numbers alone is worked out as the module is built:
`(/ pi 2)`, a buffer's size, a `case`'s keys. An `if`, `case` or
`br_if` whose test is known is the branch it takes, and the other is
not even checked: that is how code is chosen at build time.

So is an operator of two constants of a type, `(+ (i32 2) (i32 3))` or
`(* (f32x4 1.0 2.0 3.0 4.0) (f32x4 0.5))`: it is the constant that its
instruction would leave, an f32's as an f32 does, a vector's lane by
lane (`+ - * /` of lanes of 32 or 64 bits, and the operators on bits).
Not where the instruction would trap, `(/ (i32 1) (i32 0))`, nor where
a NaN is in it: those are left to the engine. And a number given to an
inline function is such a constant in its body, where the body never
sets that parameter: `(smooth x 0.25 0.75)` has `(- high low)` as 0.5,
and an `if` or `case` of the parameter is the branch that it takes.
Not where the module must know a number (`unroll`, `static-assert`, a
case's keys): an inline function's body is checked alone too, where
it is given none. Nor what a call leaves: `(+ (f 2) 1)` is an add
though `f` returns its parameter.

```scheme
(static-assert (= (size-of rec) 32) "a record is 32 bytes")
(if (shared-memory?) (lock! at) (nop))  ; also (interruptible?), (shading?)
(when (built-for? spirv) (spirv-target!))    ; wasm, wgsl, spirv
(type-is? x i64)                        ; a form's type, known then
(unroll (k 0 4) (set! s (+ s (lane v k))))   ; written out four times
```

```scheme
(macro (until test body ...)            ; one rule
  (while (not test) body ...))
(macro cond                             ; several: the first that fits
  [(cond) (begin)]
  [(cond ['else body ...]) (begin body ...)]
  [(cond [test body ...] more ...)
   (if test (then body ...) (else (cond more ...)))])
```

- In a pattern a symbol is a variable, `'word` the word itself,
  `x ...` any number of parts. A template's own names (`out`, `top`)
  can't clash with the user's; `(user x y)` first in a template says
  which names are the user's.
- `body-<field>s` in a template is a name made of what `field` took; so
  is `"the <field>"` in a string. A macro used among definitions writes
  definitions, `export` among them.
- A macro may use itself, and ends by a rule that fits or a known
  `if`. One that never ends is stopped and said, 1000 uses deep (200
  among definitions). It can't run code.

Use a macro to name a place, to take forms that aren't values, to write
definitions. For a helper of values use `func inline`: typed, each
operand worked out once, and no more bytes than the macro where its
operands are variables or numbers (section 11).

## 6. Memory

No collector. Three kinds, cheapest first:

- **Static**: `buffer`, `data`, strings. Free; fixed addresses. Each
  is placed as it is first used: a string at a multiple of 4, its
  length as a u32 and then its bytes; the others at a multiple of 16.
- **A frame's**: `(frame-alloc n)`: a bump of a pointer, all taken back
  when the next frame begins (`string-of` uses it). A program of the
  command line has one frame for all it does: what it builds there in
  a loop it takes back, `(let ([mark (frame-mark)]) ... (frame-back!
  mark))`, keeping what lasts elsewhere. A frame used up traps in
  `frame-used-up`, and a heap that can't grow in `memory-used-up`, so
  that the trace says which.
- **The heap** (`ggg/heap.schwa`): `(heap-alloc n)`, `(heap-free p n)`:
  the size is said again on freeing, no header. `(arena-new)`,
  `(arena-alloc a n)`, `(arena-reset! a)` for many blocks given back at
  once. `mem-alloc who n` takes from the heap (`who` 0) or an arena.
  Each of these gives an address, a number: nothing is there yet.
  `(mem-new who shot)` takes room for a shot and gives its place, an
  `(@ shot)`; `(mem-new who shot 64)` the place of the first of 64.
  `(frame-new shot)` is the same of the frame's memory.

Collections, each told who gives its memory: `vec`, `map` (i32 to
i32), `text` (a string that grows), `atoms` (names as numbers).

A vector says what it holds, `(vec shot)`, `(vec i32)`, `(vec (@
shot))`, and what comes out of it is a place of that:

```scheme
(layout game [shots (vec shot)] [foes (@? (vec (@ foe)))])
(vec-begin! (game.shots g) who)      ; a field or a buffer made empty
(vec-of who (@ foe))                 ; a new one: an (@ (vec (@ foe)))
(vec-push! v) (vec-at v i)           ; an (@ shot), for its fields
(vec-add! foes e) (vec-ref foes i)   ; a number or a place, itself
(vec-count v) (vec-pop! v) (vec-shorten! v n) (vec-free! v)
```

A vector, a map or a text is made as a place that says what it
holds, by `vec-of`, `map-of` or `text-of`: no maker gives a number.
`vec-begin!` of a field copies the field's place, as an inline call
copies what is no variable; `(vec-init! (game.shots g) who (size-of
shot))` is the same with no copy. A vector that is all zeros, as in a
buffer, must be begun before anything is added to it: if it wasn't, the
first push traps. `(vec-i32 v i)` and `(vec-push-i32! v x)` are of whole
numbers.

A map says what its values are, numbers or places, four bytes each:

```scheme
(map-of who (@ def))                 ; a new one: an (@ (map (@ def)))
(map-set! defs atom d)               ; puts a value
(map-ref defs atom other)            ; the value, or `other` with no key
(map-at defs atom)                   ; where it is: an (@? (@ def))
(map-place! defs atom)               ; where it is to be: an (@ (@ def))
(map-has? m key) (map-remove! m key) (map-count m)
(map-next m i) (map-key-at m i) (map-place-at m i)   ; going through it
```

A `(map i32)` has `(map-get m key default)` and `(map-put! m key
value)` too. A text is a `(vec u8)`, `(text-of who)`, and an `atoms`
has a layout of that name.

**Places.** An address may say what is there. `(@ shot)` is the type
of a place of a `shot`, a layout's record; `(@ f32)` of a float, or of
what else a field can be; `(@ (@ shot))` of a place that is kept in
memory. `(@? shot)` is a place of a shot, or `none`. Each is an `i32`
to WebAssembly, and costs nothing as the code runs. `(^ p)` is what a
place holds, C's `*p`: read by the instruction that its type says.

```scheme
(buffer shots shot 128)              ; 128 shots: no size by hand
(layout node [value i32] [next (@? node)]   ; a field that is a place,
  [marks u8 6])                             ; and one of several things

((@ shot) a)                         ; the place that an address is
(i32 p)                              ; its address
(+ p n) (- p n)                      ; n shots on, or back; of an i32
                                     ; address, n bytes: keep a place
(- p q)                              ; how many shots from q to p
(= p q) (< p q)                      ; of two places of one thing; <
                                     ; is unsigned, right past 2 GB
(shot.x p) (set! (shot.x p) 1.5)     ; a field, of a place of its layout
(i32.load p) (f32.store p x)         ; of a place of what is read there
(^ p) (set! (^ p) x)                 ; what a place holds, by its type
(place-of (shot.x p))                ; an (@ f32): where the field is,
                                     ; in the memory that p is in
(memory.copy p q n) (memory.fill p 0 n)   ; places of anything; n bytes,
                                     ; each place in its own memory
(memory.init kept p 0 n)             ; data kept aside, put at a place
((@ u8 far) a) (i64 p) (+ p n)       ; in a (memory far i64 1) a place
                                     ; is an i64; an i32 or i64 moves it
(v128.load32_lane 0 p v)             ; a lane, at a place of what it is
(mem-new who shot) (mem-new who shot 64)  ; memory for one, or for 64

(layout (row T) [data (@? T)] [count i32])   ; a layout that takes types
(@ (row shot))                       ; a place of a row of shots
(func (row-first [r (@ (row T))]) -> (@? T)  ; a function for any type
  (any T)
  (row.data r))

none                                 ; no place
(var raster (@? u8) none)            ; a place to be given later: never
                                     ; 0, which is no place either
(when-some (s (find i)) ...)         ; s is an (@ shot) in the body
(if-some (s m) (then ...) (else ...))
(while-some (at n (node.next at)) ...)   ; a list's walk: at is n,
                                     ; set to the step on the way back
(while-some (e (^ at) (edge.next e)) ...)  ; a walk from what is no
                                     ; variable: from one of its own
(while-some (job (next-job)) ...)    ; any other place, read each time
(some-or m other)                    ; m if it is one, and else other
(sure m)                             ; said to be one: nothing looked at
(each (s shots 128) ...)             ; s is each of 128 shots in turn

(layout def [index i32] [kind i32])  ; what each of several begins with
(layout fn (sub def) [params i32])   ; a layout that begins as another
(layout gvar (sub def) [type i32])   ; does: fn.kind is def.kind
(sum-layout (def d) (def.kind d)     ; a def is one of these, and this
  [def-fn fn] [def-global gvar])     ; number of it says which
(if-is (f fn d) (then ...) (else ...))   ; f is an (@ fn) in the then
(when-is (f fn d) ...)
(while-is (p pair l (pair.cdr p)) ...)   ; a list's walk, the same
(case-is d [(f fn) ...] [(g gvar) ...])  ; a jump by the number
(is? fn d)                           ; the test alone
(sure-is fn d)                       ; said to be one: nothing looked at
```

- **A layout may take types, and a function be written for any.**
  A layout's head names them, `(layout (row T) ...)`, and a field has
  one only behind a place, `[data (@? T)]`: the record is the same
  bytes whatever T is. `(row shot)` is then what a place may be of, a
  buffer hold, or a field be; `row` alone is none, but `(size-of row)`
  is its size. A function says `(any T ...)` first in its body, and
  each T is in some parameter's type: what a call gives it says what T
  is there, and what comes back is of that. Nothing is made for a
  type:
  - a function that is compiled once knows nothing of T. It can pass a
    place of one on, compare it, cast it and say its address; `(^
    p)`, `+` and `(size-of T)` are refused;
  - a `func inline` knows T at each call, and all of those work. It
    has no code but where it is called: its value can't be taken, and
    `(call f ...)` of it is refused.
- **A form that names a place costs what its test does.** `if-some`
  is the compiler's own and the three beside it are made of it. Of a
  variable `m`, `(when-some (s m) ...)` copies nothing: `s` is `m`
  there, and `m` is an `(@ T)` by its own name too, so neither is set
  to none in the body, and what sets one sets the other. Of anything
  else `s` is a new variable, set as it is tested: so of a module's
  own, `(var boss (@? foe) none)`, which a call in the body may set.
  That is one instruction more than testing it, and the body reads
  the function's variable, not the module's again. Write them, and
  keep `sure` for what no test shows.
- **A list's walk says its step in its head**, as a `for` does:
  `(while-some (at n (node.next at)) ...)`, and `(while-is (p pair l
  (pair.cdr p)) ...)`. `at` is `n`, an `(@ node)` in the body by
  either name, which nothing there sets to what may be none; and the
  step, which may be, is what `n` is set to on the way back to the
  test. It is the bytes of `(while n ... (set! n (node.next (sure
  n))))`. The variable is the function's, from before the walk; a
  walk from anything else, `(while-some (e (^ at) (edge.next e))
  ...)`, is from a variable of its own that it is put in first. With
  no step, `(while-some (at place) ...)`, the place is read each time
  round and the name is a variable of its own, two bytes more, and
  four where the function has no other: for a place that is no
  variable, and for a walk that steps in its middle, `(set! n
  (node.next at)) (free! at)`.
- **`(break)` and `(continue)` are of the innermost loop** of the
  prelude's: `while`, `for`, `forever`, `each`, `while-some`,
  `while-is`. A `continue` goes on to what the loop does as a turn
  ends: a `for` counts, a walk takes its step. They are jumps, the
  bytes of a `(block ...)` and a `(br ...)` written by hand, and a
  loop with neither has no block for them. One that is in no loop is
  refused, and so is one in a `(loop name ...)` of your own, which is
  left by its name. A jump out of a form that puts something back
  after its body (`with-clip`, `with-translation`, `with-transform`)
  skips that, as a `br` or a `return` does: leave the loop after it.
- **Ask by the form, not by hand and then `sure`.** Of a function's
  variable each of these is the same bytes as the test written out,
  and the compiler then checks the reads: `(when m ...)` with `(sure
  m)` in it is `(when-some (m m) ...)`; `(and d (= (def.kind (sure
  d)) def-fn))` is `(is? fn d)`; a `case` on a family's number is
  `case-is`. A `when` whose test is such a test and more is the form
  around a `when` of the rest, `(when-some (m m) (when (live? m)
  ...))`, which is three bytes less than the `and`. A list's walk
  by `while` and `sure` is `while-some` with its step in its head.
- **To read a module's variable again at each use, with nothing
  kept, say `sure` at each read**: `(when boss ... (foe.x (sure
  boss)) ...)`. It is the code as it was before places, to the byte,
  two less than the form that names it, and as unsafe: after a call
  that sets `boss` to none it reads what is near address 0, with
  nothing said. `tests/sure.mjs` holds both ways to their bytes.
- **A layout may be one of several, a sum.** Where records of
  several layouts are told apart by a number, say it once:
  `(sum-layout (def d) (def.kind d) [def-fn fn] ...)`. The expression
  is yours, of the place `d`: a field, some bits of one, two fields
  together; a kind may have several numbers, `[(3 4) curve]`. Nothing
  is laid out for you and no mark kept, and making a record of a kind
  is yours: write what says its kind. It is said in the library that
  the family's layout is in.
  - A kind is any layout. One that begins as the family does says
    `(sub def)`, and has the family's fields by its own word too;
    every layout that says `(sub def)` is one of def's kinds.
  - A place of a kind is taken wherever the family's is wanted, with
    nothing said, and two kinds in an `if`'s branches are the
    family's. Down is by a form that tests and names: `if-is`,
    `when-is`, `case-is`. A `case-is` with no `else` has a clause for
    every kind, or is refused and told which it lacks; its last
    clause is then what is left, untested. `[(_ sig tagdef) ...]` is
    a clause of several kinds, with no name.
  - Each costs what the test written by hand does: the expression is
    written out where it is asked, a compare, or a `case`'s jump.
    Where the place is a variable the name is that variable.
  - **A place that may be none is of no kind.** `is?`, `if-is`,
    `when-is` and `while-is` take an `(@? def)` too, and none is not
    of the kind: one test of the place, and then the number's, as
    `(and d (= (def.kind d) def-fn))` is by hand. So a list that ends
    in none is walked by `(while-is (p pair l (pair.cdr p)) ...)`. A
    `case-is` of such a place has an `else`, which none goes to.
  - `((@ fn) d)` is refused: say `(sure-is fn d)`. So are `(is? fn
    x)` of an `(@ fn)`, which is one always, and of an `(@ gvar)`,
    which never is; and `(+ d 1)` of a family whose kinds are bigger
    than it.
- **All code is strict.** A number is no place and a place no number
  without the cast, `((@ shot) a)` and `(i32 p)`; an `(@? T)` is no
  `(@ T)`, nor a test that can't fail a test; and a buffer's name, a
  `data`'s, a constant made of either, a record in a record, a field
  of several, and `place-of` are all places. A header says no
  `(strict)`: that was a library's word while code could be loose,
  and is refused now.
- **A place moves by things, so take the scale off every add to
  one.** `(+ rows (shl i 2))` of a `(buffer rows f32 64)` builds, and
  is sixteen bytes a step: nothing says so. In code brought from
  numbers to places, look for each `(+ name (shl` and `(+ name (*` of
  the name, and compare the module's functions with what they were:
  one that changed and should not have is this.
- **What follows a record in its block is at `(+ (i32 m) (size-of
  T))`**, an address and bytes, then cast: `(+ m (size-of T))` of the
  record's place is that many records on, and builds. A modulus's
  numbers were laid out so, a kilobyte away over other blocks, and a
  curve's prime was written over three tests later (WISHLIST.md, The
  bytes after a record).
- **Giving a function's result or a field a place's type, look at
  every caller.** `(+ (array-elem a) 4)` built before and builds
  after, and is four slots on, not four bytes: a session answered
  wrongly for two commits by this. Compare
  the functions of every module that holds a caller with what they
  were, not of the one you are in alone (`out/repl.wasm` holds all of
  the compiler's).
- **A function that is of a kind keeps the kind's types**: one whose
  value is taken, `(function does-2 end!)`, and an `(impl ...)` of a
  hook. Where the kind says numbers it names what it is given again
  in a let around its body, `(let ([m ((@ memdef) m)]) ...)`: the
  same name, and no instruction.
- **A string is a place of `str`**, the prelude's `(layout str
  [length i32])`, with its bytes after its length. A string that is
  written out is an `(@ str)` wherever a value stands:
  given, returned, chosen by an `if`, a variable's, a field's. Where
  there may be none it is an `(@? str)`, which a written string and
  `none` are both given for. It is the address that it was, and no
  instruction (`tests/strings.mjs`). `(str-bytes s)` is its bytes, an
  `(@ u8)`; `(i32 s)` its address. `(string-of ...)` is told what
  each part is still: `(str s)` of an `(@ str)`, `(int n)`.
- **A table of strings says so**: `(data names (@ str) "one" "two")`
  is data of a place's type. `names` is an `(@ (@ str))`, `(^ (+
  names k))` the string there, with no cast and no scale written;
  `(size-of names)` is four bytes a value. The type is any `(@ T)`
  or `(@? T)` of the module's own memory, and a value is a string, a
  place known as the module is built (`(+ shots 2)` of a buffer,
  another table), or `none` under `(@? T)`. Any other is refused. It
  costs nothing: the bytes are those of `(data names i32 "one"
  "two")`, and the read those of a load and a cast
  (`tests/strings.mjs`). Rows that mix
  strings and numbers are `i32` still, a string read with a cast,
  `((@ str) (i32.load p))`; and data kept aside is of numbers only.
- **A vector of strings is numbers, with a cast where one is read**:
  a `(vec i32)`, `(vec-push-i32! v (i32 s))` and `((@ str) (vec-i32
  v i))`. Neither cast is an instruction, and a `(vec (@ str))` is
  three bytes more a push.
- **Where the code leaves if a place is none, test it and then say
  `sure`**: `(unless path (fail ...))`, and `(sure path)` at each
  read after, is the code as it was. `[path (some-or found (fail
  ...))]` reads better and is two bytes more a site, the form's own
  variable; a let that names it again, `[path (sure found)]`, four.
- **Refused in any code**: a place of one thing where a place of
  another is wanted; a field of a place of another layout; a load or
  a store of a place of something else (`(i32.load p)` takes an `(@
  i32)`, `(i32.load8_u p)` an `(@ u8)`); anything done to a place but
  the forms above; anything done to an `(@? T)` but `=`, `!=`, a test
  and the forms that name it.
- A place that is known as the module is built is one number in the
  code: `(shot.x (+ shots 3))` is a load from a constant. It is held
  to its buffer, where that says what it holds: of `(buffer shots
  shot 128)`, `(+ shots 128)` is the place after the last and is
  taken, `(+ shots 129)` is refused, and so is `(shot.x (+ shots
  128))`. It is held to the buffer that it was made of even where
  another begins just after that one, and through a cast, a part of
  a record and `sure-is`: a field is read only where all of its bytes
  are in that buffer. A place that is worked out as the code runs is
  not looked at; but one of a buffer's first place by a count below 0,
  `(^ (+ words i))` where `i` is -1, is past what memory has and stops
  the module, since the buffer's address is the load's offset
  (section 11).
- `(@ node)` inside `node` is of the layout being defined; and a
  field may be a place of a layout that its library defines further
  on, so two layouts can name each other. (A field of several of one
  can't: its size is not known yet.)
- To write a library again with places, ask the compiler what its
  numbers are used as: `node tools/run.mjs out/schwac.wasm top.schwa
  out/x.wasm places` says, a line for each, `ggg/vec.schwa: vec-at: v
  is used as (@ vec)`, of every name that code with no place's type
  gives to a field's word or to a load. `(word ...)` there is what a
  field or a function gave.
- The names are open: `sure`, `none`, the four that end
  `-some`, `each`. PLACES.md is the design, and says what is built.

Threads: `(shared-memory pages)` in the app; `(parallel-for (function
range-body f) from to arg)` shares a range among a pool, a stretch to
a thread, and `parallel-each` the same a piece at a time, each thread
taking the next as it is done, for pieces whose work is unlike;
`(i32.atomic.rmw.add at 1)` and the other atomic instructions; `lock!`
/ `unlock!`. A `var` is each thread's own; what is shared is in memory.
In a session too: after `(import (ggg pool))` and `(pool-start! 7)`,
what is defined again is what every thread runs.

Files (`ggg/file.schwa`), by a path as the host has it: a file is read
whole, and a folder's names are listed at once, in memory from `who`:

```scheme
(file-string who "notes/a.txt")      ; an (@? str); none: not read
(file-save "out/b.txt" s)            ; whether it was written
(file-write "out/c.png" bytes n)     ; n bytes, ggg/host: 0 if written
(when-some (f (folder-list who "notes"))    ; none: no folder there,
  (each (e (folder-at f 0) (folder.count f))  ; or a host that lists
    (listed.name e) (listed.size e) (listed.time e))   ; none
  (folder-free! who f))
(path-join who "notes" "a.txt")      ; "notes/a.txt"; "notes/" too
```

The names are in the order of their bytes, the same on every host. A
folder's ends in "/" (`listed-folder?`), and its size, an i64, is -1,
as is any that the host can't tell. The time is when it last changed,
as `host-now` says a time (thousandths of a second since 1970), or -1.
That time goes by a clock that is never set back, on every host: from
when the host began by the system's clock, as `performance.timeOrigin
+ performance.now()` in JavaScript, so the time between two calls is
what passed.
The host is asked once, with room for some dozens of names, and again
with room for all if there are more. A browser lists none, nor does a
thread that a module starts in a window's host.

A program's files open, read and written a piece at a time, are a
handle each: `std-in`, `std-out` and `std-err` from the start, and
what `file-open` gives, the same in every thread.

```scheme
(let ([h (file-open "out/log.txt" open-append)])   ; or open-read,
  (when (> h 0)                          ; open-write; -1, or 0: none
    (drop (file-put-str h "a line\n"))   ; whether all of it went
    (drop (file-close h))))
(file-take std-in at room)   ; bytes that came, up to room; 0: the end
(file-put std-out at bytes)  ; all of them, or -1: nothing is added
(file-rest who std-in)       ; the rest, an (@? str); none: not read
(file-error-text (file-error))         ; "no such file or folder"
```

A read sleeps until something has come, of a pipe or a terminal. What
`host-log` says and what goes to `std-out` come in the order they were
given. Each function of the files' that fails returns -1 (`file-rest`
and `file-string` none), and `(file-error)` says why the last that
failed in the thread did: `no-such-file`, `no-permission`,
`is-a-folder`, `not-a-folder`, `no-room`, `too-many-open`,
`broken-pipe` (the reader of a pipe is gone: a program that writes
until it is told so stops there), `bad-handle`, `name-too-long`,
`file-busy`, `device-failed`, or `failed-otherwise`; 0 where none has
failed. `(file-error-code)` is the system's own number, errno. The
programs' hosts have these, Node's and the one in C; a host with none,
a browser's or a window's, returns 0 of each, which reads as the end.
`(program-built who)` (`ggg/program.schwa`) says the commit that a
binary was built at, and is "" under Node.

## 7. Vectors

`f32x4 i32x4 i8x16 i16x8 i64x2 f64x2` are 128 bits read as lanes;
`f32x2 f32x3 i32x2 i32x3` are the first lanes of four (the rest is not
said). `v128` is a vector whose lanes aren't said, and fits any.

```scheme
(let ([p (f32x3 1.0 2.0 3.0)]           ; lane by lane
      [q (f32x4 p 1.0)]                 ; parts: also (f32x4 xy zw)
      [s (* p 0.5)]                     ; a number is every lane
      [k (i32x3 p)]                     ; floats to whole numbers
      [m (< p (f32x3 2.0))])            ; a mask, i32x3: all ones or 0
  (lane p 1)                            ; a number
  (lanes q 2 0 1)                       ; a vector of those lanes
  (lanes (f64x2 a b) 1 0)               ; both of two lanes: swapped
  (v128.bitselect p (f32x3 0.0) m)      ; p where m, else 0: no jump
  (v128.any_true m) (i32x4.all_true m) (i32x4.bitmask m)
  (i32x4 (v128 p)))                     ; the same bits, other lanes
```

Operators work on vectors as on numbers (`+ - * / min max abs sqrt
floor`, compares, `bit-and`, `shl` by one count), and so does `clamp`
of `ggg/math`, `(min (max x lo) hi)` of any type that those two take:
`(clamp c 0.0 1.0)` of an `f32x3` too; a `lo` above `hi` gives `hi`,
as a GPU's clamp does. `(f32x4.load p)` /
`(set! (f32x4.load p) v)` read and write four floats; `(rows body 6000
x y vx)` of `ggg/base.schwa` lays floats out in rows, with `(body-x i)`
for one and `(body-x4 j)` for four.

Every SIMD instruction is there by its own name, a lane's number first
where it takes one, and an offset before that where it reads memory:
`(i32x4.extract_lane 2 v)`, `(v128.load32_lane offset=8 0 p v)`. Its
operands take any vector, as its bits are. What it leaves has the
lanes that its name begins with: `(i16x8.add_sat_s a b)` an `i16x8`,
`(f64x2.convert_low_i32x4_s v)` an `f64x2`; a compare of floats its
mask, `f32x4.lt` an `i32x4`. Of the `v128.` ones, `and or xor not
andnot bitselect` keep their first operand's lanes, the loads leave a
`v128`, `any_true` an `i32`. What the operators don't say, by what it
does:

| Does | Instructions (`_s` and `_u` where both are) |
|---|---|
| ints to floats | `f32x4.convert_i32x4`, `f64x2.convert_low_i32x4` |
| floats to ints | `i32x4.trunc_sat_f32x4`, `i32x4.trunc_sat_f64x2_*_zero` |
| floats | `f64x2.promote_low_f32x4`, `f32x4.demote_f64x2_zero`, |
| | `ceil floor trunc nearest`, `pmin pmax` |
| wider | `extend_low_* extend_high_*`, `extmul_low_* extmul_high_*`, |
| | `extadd_pairwise_*`, `i32x4.dot_i16x8_s` |
| narrower | `i8x16.narrow_i16x8`, `i16x8.narrow_i32x4`: by saturating |
| saturating | `add_sat sub_sat` of i8x16 and i16x8, `i16x8.q15mulr_sat_s` |
| ints | `avgr_u`, `min_u max_u`, `i8x16.popcnt` |
| lanes | `i8x16.swizzle` by a vector, `i8x16.shuffle` by 16 constants |
| masks | `all_true`, `bitmask` (each lane's top bit), `v128.any_true` |
| memory | `v128.load8x8 load16x4 load32x2` (widening), `load8_splat` |
| | `.. load64_splat`, `load32_zero load64_zero`, `load8_lane` .. |
| | `load64_lane`, `store8_lane .. store64_lane` |

`_low` is of lanes 0 and 1 of four: lanes 2 and 3 as doubles are
`(f64x2.convert_low_i32x4_s (lanes v 2 3 2 3))`, one shuffle more.
`relaxed_` ones are there too, and aren't in Safari.

## 8. The rest of WebAssembly

- **Tables and references**: `(table things externref 16 256)`,
  `table.get/set/grow`; `funcref`, `externref`, `exnref`; `(ref.null
  extern)`.
- **What the engine collects**: `(struct point [x f32] [y f32])`,
  `(array bytes u8)`, `struct.new`, `(point.x p)`, `array.get/set`,
  `ref.test`, `ref.cast`. The stack's own libraries use none of it.
- **More memories**: `(memory scratch 1 16)`, then a place says its
  memory: `((@ i32 scratch) a)` is a place of an i32 there, which
  `(i32.load p)` reads, and `(rec.x p)` of an `(@ rec scratch)`.
  `(memory film i64 1 262144)` has i64 addresses, and so room past 4
  GB: grown to 5 GB in Node 26, a store at 4.5 GB read back. The
  heap, the frame and the buffers stay in the first memory, and
  `memory.copy` moves bytes from one to another. Not in Safari: keep
  them out of `ggg/` and the demos.
- **The host**: `host-func`, `host-var`, `host-table`, `host-memory`,
  `host-tag`; `(start f)`; `(expose "name" thing)`.
- **Stopping from outside**: `(interruptible)` in a top file makes the
  compiler put a look in every loop and ring of calls.

## 9. Shaders

A shader is functions of schwa, named by a form. Nothing in a
function's definition says GPU: it runs there when a shader's function
calls it, and a function of numbers alone runs on both.

The compiler writes a shader in WGSL, for WebGPU; in SPIR-V, for
Vulkan; and in MSL, for Metal: whichever the module is built for
(section 2). It reads a shader's code once, in `schwa/shade.schwa`,
which knows what a shader may have and writes nothing; a language is a
file beside it that writes what it is asked (`schwa/wgsl.schwa`,
`schwa/spirv.schwa`, `schwa/msl.schwa`). A compiler has the languages
that its top file imports and says (`(wgsl-target!)`):
`schwa/schwac.schwa` has all three, and an app with a session in it
has those that it is itself built for (`apps/console.schwa`). What
differs between the languages is in `SHADERS.md`, "In SPIR-V" and "In
MSL".

```scheme
(shader-memory cells i32)                   ; a buffer of the GPU's
(func (escape [cr f32] [ci f32]) -> i32 ...)        ; CPU and GPU
(func (fill [x i32] [y i32] [with f32x4])           ; a cell of a grid
  (i32.store (+ cells (+ x (* y 256)))
             (escape (+ (lane with 0) (f32 x)) (f32 y))))
(shader filling fill)                       ; computes: one function

(func (corner [corner i32] [which i32]) -> (f32x4 f32x2 i32) ...)
(func (pixel [at f32x4] [uv f32x2] [kind i32]) -> f32x4 ...)
(shader drawing corner pixel)               ; draws: vertex, fragment
```

- **A computing function** takes its cell, across and down (and deep,
  of a grid of three ways), and four numbers of the run if it likes;
  returns nothing.
- **A vertex function** takes the corner's number (0 to 5 of a
  rectangle's two triangles unless `(corners n)`) and the number of
  the thing drawn, and after those what buffers give each corner, if
  the form says `(vertices ...)`; returns the corner's place, then
  what pixels get.
- **A fragment function** takes the pixel's place, then those values;
  returns a color, or `(f32x4 f32x4 ... f32 i32)`: a color for each
  thing drawn on, then a depth and a sample mask if it likes.
- **Refused in a shader**, by name: `i64`, `f64`, globals, the module's
  own memory, the host's functions, recursion (a `return_call` of
  itself in an `inline` function is a loop, and fine).
- **An `if` or a `cond` leaves one value in a shader**, a number or a
  vector. A function may return several, but an `if` can't choose
  between two calls that do: give each value its own `if`, or make two
  shaders that share what they can. One function may be the fragment
  function of several shaders (`apps/starlings.schwa`: `trees` and
  `reeds` have one).
- **An `if` is a branch in a shader too**: the side not taken is not
  worked out. A fragment function skips what is costly where it would
  be for nothing: `(when (> share 0.001) (set! wet (+ wet (lit ...))))`
  (`apps/starlings.schwa`, `water`: a pixel of glass does not work out
  ruffled water).
- **A shader's function loops** with `for`, and `set!`s what its
  `let` names: a sum over waves, or a texture read at several places
  with `shader-sample-level`, which may be anywhere
  (`apps/starlings.schwa`, `face` and `seen-again`).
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

The shader's form says more, after its functions:

```scheme
(shader steering steer (group 64 1))        ; cells in a group: 8 8
(shader filling3 fill3 (group 4 4 4))       ; of a cell [x] [y] [z]
(shader drawing corner pixel
  (flat kind tint) (linear u) (centroid c) (sample s)  ; by the names
  (corners 3) (shape strip) (blend add one one)        ; the fragment
  (depth less) (cull back) (front cw))                 ; function has
```

A float from the corners is blended across the triangle unless named
`flat`; whole numbers are always the first corner's. The rest of what
a form may say, each handed to the host as it is:

```scheme
(clips 2)                       ; the vertex function's last 2 floats
                                ; are distances inside planes
(dual)                          ; the fragment's first two colors are
                                ; both for the first target's blend
(blend none) (blend add src-alpha one-minus-src-alpha)
(depth less) (depth less keep) (bias 2 1.5 0.0)
(stencil equal keep) (stencil always replace keep keep)
(write rgb) (coverage)
(vertices points 20 place float32x3 0 uv float32x2 12)   ; a buffer
(instances things 4 tint unorm8x4 0)                     ; by its name
```

`(vertices name stride parameter format place ...)` feeds the vertex
function's parameters after its first two from a buffer bound as
`name` (`(gpu-bind-to "points" buffer)`), a part for each corner;
`instances`, a part for each thing drawn.

**Memories.** A shader has no memory but a shader's. Each says what it
holds, how many, and how it is kept, and its name is the place of the
first thing in it (section 6, "Places"): what reads there names no
memory.

```scheme
(layout bird [at f32x4] [going f32x4])
(layout scene [seen view] [hawks hawk 8]) ; one of several kinds

(shader-memory flock bird)            ; birds, as many as are bound
(shader-memory seen scene 1)          ; one record
(shader-memory rules rule 1 uniform)  ; one, only read
(shader-memory room i32 64 own)       ; each run's own scratch, zeroed
(shader-memory shared i32 256 group)  ; shared by the cells of a group
(shader-memory atlas u8 "atlas")      ; bytes, by a host's name

(+ flock k)                           ; the bird of number k
(bird.going (+ flock k))              ; a field of it: m0[u32(p) + 4u]
(i32.load (+ room 3)) (^ (+ room 3))      ; a word; m1[3u]
(rule.dt rules)                       ; of the one record
(hawk.at (+ (scene.hawks seen) k))    ; a part of a record, and on
(- p flock)                           ; how many p is from the first
(func (after [p (@ bird flock)]) -> (@ bird flock) (+ p 1))
```

- **A place there is kept as its word's number**, where its thing is
  whole words, and is read with no arithmetic but the field's own. So
  make it once and keep it: `(let ([b (+ flock k)]) ...)` multiplies
  k by a bird's words once, where each `(bird.x (+ flock k))` would
  again. It has no address: `(i32 p)` is refused, and a number is no
  place there; `(- p flock)` is its number.
- **What a memory may hold**: a thing of whole words, or `u8` or
  `u16`, whose places count bytes and are read by a shift.
- **A place in one memory is none in another**, so the wrong memory is
  refused. A number says the same thing in two: `(+ flock i)` and
  `(+ next i)`. No function is written once for both (WISHLIST.md).
- A place that is written out is worked out as the shader is written,
  and is held to how many its memory says it holds.
- The CPU may work out a place there and keep it, a number. Only a
  shader reads or writes at one.
- The CPU's side of a buffer counts things too: `(gpu-buffer-of bird
  most)`, `(gpu-write-of buffer rule rule-here 1)`.
- The atomic instructions work on a shader's memory
  (`(i32.atomic.rmw.add (+ tally k) 1)`); a memory touched by one is
  atomic for all of that shader.

The forms as they were are refused by both compilers (PLACES.md 16):
`(shader-memory cells)`, which said nothing of what it holds; `(own
64)`, a form where a word and a count are; a memory named first,
`(i32.load cells at)` or `(bird.at flock a)`, where a place says its
memory; an index, `(nth bird)`, which counted things where a place
counts words; `(buffer name bytes)`; and a field of bytes, `[name
(bytes n)]`, which is `[name u8 n]`.

A wait (`shader-workgroup-barrier`, `shader-group-load`) must be come
to by every cell of a group: not inside an `if`, a loop or after a
`return` that depends on the cell's place, on a value a stage is
given, or on a memory the shader writes. The compiler refuses one
that isn't, by name. What a `uniform` memory, a buffer that is only
read, or `(shader-group-load p)` gives is the same for every cell,
and may decide.

**The GPU's own**, by `shader-func`; `ggg/shader.schwa` declares all
of them as `shader-` names, and a module may declare its own:

```scheme
(shader-func (gpu-pow [x f32] [y f32]) -> f32 "pow")
(shader-func (gpu-unit [v v128]) -> v128 "normalize")   ; any lanes
(shader-func (facing) -> i32 "front_facing")            ; a stage's value
(shader-func (give-up) "discard")
(shader-func (most [at (@ i32)] [x i32]) -> i32 "atomicMax")
(shader-atomic-max (+ tally i) x)     ; a word's place, in whichever
                                      ; of a shader's memories
(shader-words cells)                  ; a memory's name: how many words
```

What a GPU must be asked for is refused by the host, by name, where
the GPU has none: subgroups (`shader-subgroup-add`, `-min`, `-max`,
`-add-before`, `-all`, `-any`, `-elect`, `-size`: what the cells run
side by side have together, with no memory and no wait), `(clips n)`,
`(dual)`, `shader-primitive-index`.

Functions: `shader-sin` ... `shader-pow`, `shader-smoothstep`,
`shader-mix`, `shader-fract`, each with an `-each` form for vectors;
`shader-dot`, `shader-cross`, `shader-length`, `shader-normalize`,
`shader-reflect`; `shader-dpdx`, `shader-fwidth`; bit and packing
functions. Values: `shader-position`, `shader-front-facing`,
`shader-local-id`, `shader-local-index`, `shader-workgroup-id`.
`shader-discard`, `shader-workgroup-barrier`. On both CPU and GPU:
`dot2/3/4`, `cross3`, `length2/3/4`, `unit2/3/4`, `distance2/3`,
`reflect2/3`, `mix2/3/4`, and `sin`, `cos`, `asin`, `acos`, `atan2`,
`ln`, `log2`, `log10`, `exp`, `pow` of `ggg/math`.
Write your own twin with `(if (shading?) (shader-x ...) (cpu ...))`.
A session reads a function that goes to a shader's memory as a shader
makes it, `(shading?)` so, and what it calls too: so such a function
is shader-only there, as in a module, though its CPU form isn't.

**Textures.**

```scheme
(shader-texture picture)                      ; 2D, floats, linear, clamp
(shader-texture tiles nearest repeat mips)
(shader-texture sky cube) (shader-texture stack layers)
(shader-texture fog volume) (shader-texture ids u32)
(shader-texture far depth (compare less))
(shader-texture board (storage rgba8unorm))   ; shaders write its texels

(shader-sample picture uv)                    ; fragment functions only
(shader-sample-level picture uv 0.0)          ; anywhere
(shader-texel picture (i32x2 x y) 0)          ; no sampling
(shader-store board (i32x2 x y) color)
(shader-texture-size picture)
```

**The host's side** (`ggg/gpu.schwa`, `ggg/gfx.schwa`):

```scheme
(let ([b (gpu-buffer words)] [t (gpu-texture "rgba8unorm" 256 256)])
  (gpu-write b 0 from words)            ; from the module's memory
  (gpu-paint t 0 0 from bytes 256 256)  ; level, layer
  (gpu-mips t)
  (gpu-bind cells b) (gpu-bind picture t)   ; by the shader's names
  (gpu-compute filling 256 256 a b c d)     ; a grid, and four numbers
  (gpu-compute-deep filling3 16 16 16 a b c d)
  (gpu-compute-by filling counts at a b c d)  ; groups: 3 words of a
  (gpu-read b 0 16)                         ; buffer. Comes later, to
  (gpu-read-texture t 0 0)                  ; (app-read id at from words)
  (gpu-time filling))                       ; to (app-timed shader ms)
(gpu-image "art/sky.png")               ; a texture; its size to app-read
(gpu-pass color depth #xff000000)       ; draw on textures; -1: no clear
(gpu-pass-also color2) (gpu-pass-stencil 1) (gpu-pass-clip x y w h)
                                        ; a clip within what is drawn
                                        ; on, or the pass is refused
(gpu-pass-draw drawing count)
(gpu-pass-draw-range drawing first count)  ; things first to first+count
(gpu-pass-draw-by drawing indices from corners count)  ; corners by a
(gpu-pass-draw-from drawing indices counts at)         ; buffer's words;
(gpu-pass-end)                                         ; counts by one
(gpu-pass t 0 #xff000000) (gpu-pass-resolve-on mipped 0 1)  ; samples
                                        ; made one on level 1, layer 0
(gpu-pass-on layered k 0 0 clear)       ; draws on layer k, level 0
(gpu-pass 0 depth 0)                    ; depths alone: what a light sees
(draw-with drawing count)               ; in the frame, on the screen
(draw-with-range drawing first count)   ; (instances ...) from `first`
(draw-with-by drawing indices from corners count)
(draw-with-from drawing indices counts at)  ; as many as a buffer says
(gpu-frame 4 1)                         ; the screen's frame: 4 samples
                                        ; to a pixel, and a depth each
(gpu-frame-keep (gpu-texture "screen" 64 64) x y)  ; a part of the frame
                                        ; in a texture, once it is drawn
(gpu-most-words)                        ; the biggest buffer there may be
(gpu-took)                              ; ms the last frame took to make
(gpu-free b)                            ; a buffer or a texture, gone
(fill-box 0.0 0.0 w h (shaded rings t w h 0.0))   ; a paint: any
                                        ; function of paint-of's kind
```

A compute run, a pass and a write happen in the order they are said,
ahead of the frame being drawn. A draw's `first` is its first thing:
the `(instances ...)` of a vertex buffer are read from there, and
`shader-instance` counts from it, so one buffer holds the things of
several draws. A pass's samples are made one on a level of a layer of
a texture of one sample (`gpu-pass-resolve-on`, of the pass's format
and of its size at that level), which may have levels of its own. A
texture of layers (`gpu-texture-of format w h layers levels samples
0`) is drawn on a layer at a time, by a pass each, and read by
`shader-texel-layer` and `shader-sample-layer`; `(coverage)` asks
nothing where a pass has one sample. Swap two buffers by binding them the
other way round. A paint (`shaded`) is a shader's function like any
other: it reads the module's shader memories and samples its textures,
one that a pass has drawn on in the same frame among them. A pass
takes several draws, each of its own shader (`apps/starlings.schwa`:
the birds, the trees and the reeds are drawn upside down on two
textures, which the lake's shader reads for what it gives back).

**Images** (`ggg/image.schwa`): pixels of the module's own, stretched
over a box by the frame's own shader, so drawn in order among the
frame's shapes and cut by `with-clip`. An image is a paint, and goes on
any shape. Pixels are written in the module's memory, and what was
said to have changed is sent once, as the frame goes to the screen.

```scheme
(let ([img (image-new 64 32)])          ; its number; 0: no room
  (set! (^ (image-pixels img)) #xffff0000)  ; w * h colors, row by row
  (image-changed! img)                  ; or (image-rows-changed! img
  (draw-image img x y w h image-smooth) ;  row rows); or image-sharp
  (fill-circle cx cy r (image-paint img x y w h image-sharp))
  (image-free! img))
(let ([heat (heat-new 256 64)])         ; numbers, not colors
  (set! (^ (heat-numbers heat)) 0.5)    ; (@ f32)
  (heat-ramp! heat 0.0 1.0 well accent ink)  ; low, high, 3 paints
  (draw-image heat x y w h image-smooth))
```

A heat picture's ramp is the GPU's: it is smooth in the numbers, and
new colors are 9 words sent. All images are one buffer of the GPU's,
made again bigger when one doesn't fit; 256 at most. A module that
never draws one has none of it in its shader, and pays a call a frame.

**A picture that is developed.** For what a lens does to light (a
glow about what is very bright), no shader takes the screen's curve
for itself: the scene is drawn as light in a pass on an
`"rgba16float"` texture that is said with `mips`, `(gpu-mips t)`
gives it its levels after the pass, and one shader draws the screen
of it with `shader-sample-level`: level 0 for the picture, some of
the higher levels for the glow, and then the curve, once for all of
it (`apps/starlings.schwa`: `vista` and the strokes, then
`developing`). It cost no frames at 3840 by 2160.

**Shadows of thin things.** The sun's picture is a depth texture that
a pass draws on with no color (`(gpu-pass 0 depths 0)`, shaders that
say `(blend none) (depth less)`), and a place asks it by
`shader-sample-compare-level`, which may be said in a vertex function
too: a stroke is lit or shaded once, at its corners, and not at every
pixel. Draw a thing as wide as it is, though a texel be wider: it is
then in some texels and not in others, and four askings about the
place, each between four texels (`linear` in the texture's form),
give what the thing covers; made a texel wide it would shade three
times what it does. Where what is drawn is a few of what is there
(reeds), shade the rest in closed form, as a mist of stems
(`apps/starlings.schwa`: `sunned`, `stroke-shade`, `bed-sunned`).

**A library may have textures and shader memories of its own**, and
export their names for the app to bind (`apps/starlings/sky.schwa`:
the sky's tables). A function of it that reads a table in a shader
works the same out the long way on the CPU, `(if (shading?)
(shader-sample-level table at 0.0) (the-long-way ...))`: so a test
holds on the CPU what the GPU reads from tables (`tests/sky.mjs`). A
table is filled by a pass that draws one rectangle over all of its
texture, the fragment function taking the texel from its place (`at`,
in pixels).

**Three ways** (`ggg/matrix.schwa`). A matrix is four `f32x4` columns,
64 bytes by the layout `matrix`. The CPU makes it in the module's
memory and writes it to a buffer; a shader reads it by the same layout
and takes its corners through it. A place is `(x y z 1)`, a way `(x y
z 0)`; the eye looks down -z, y up; depths are 0 (near) to 1.

```scheme
(buffer m matrix 3)                                    ; three of them
(matrix-perspective! m (/ pi 3.0) (/ w h) 0.1 100.0)   ; angle, w/h
(matrix-look-at! (+ m 1) eye at (f32x3 0.0 1.0 0.0))   ; f32x3 each
(matrix-times! (+ m 2) m (+ m 1))                      ; through the
(gpu-write-of seen matrix (+ m 2) 1)                   ; second first
;; in the vertex function, of (shader-memory view matrix):
(matrix-apply view (f32x4 x y z 1.0))                  ; its place
(matrix-apply at v)                                    ; on the CPU
```

Also `matrix-identity!`, `matrix-move!`, `matrix-scale!`, `matrix-turn!
to axis angle`, `matrix-transpose!`, `matrix-inverse!` (returns whether
there is one), `matrix-flat!` (far as big as near), `matrix-copy!`. A
shader that says `(depth less)` is held to the frame's depths once the
app has said `(gpu-frame samples 1)`.

`gpu-frame-keep` copies the part of the frame that is as big as the
texture, with its corner at (x, y) in the screen's own pixels
(`gfx-scale` of them to a logical one), after all of the frame is
drawn: a shader samples it from the next frame on. The texture's
format is `"screen"`, the screen's own, whichever that is. A buffer's
size is a number as the app runs, so a world may be made again bigger:
`gpu-free` the old, `gpu-buffer` the new, `gpu-bind` it; shaders read
the size from a buffer of rules, and take it as a power of two to
shift by in place of multiplying and dividing.

## 10. Sound

A sound is worked out (`ggg/sound.schwa`), or a recording (below). By
numbers, with the instrument of `ggg/arcade.schwa`:

```scheme
(buffer zap arcade 1)                   ; 96 bytes; what is 0 does nothing
(arcade! zap [wave wave-is-saw] [pitch 1400.0] [hold 0.04]
         [release 0.16] [slide -6.0])   ; once, in app-init
(arcade-play zap)                       ; half as loud as can be, middle
(arcade-play-at zap loud pan pitch)     ; pan -1 to 1; pitch: times its own
(arcade-play-after 0.09 zap loud pan pitch)   ; in 0.09 seconds, to the
                                        ; frame: for notes in a row
(let ([id (arcade-play-at hum 0.6 0.0 1.0)])   ; hum has [hold -1.0]
  (sound-set id sound-pitch 1.5)        ; also sound-loud, sound-pan
  (arcade-set! id low-pass 900.0)       ; any field, as it is heard
  (sound-stop id))                      ; it dies away; (sound-hush): all
```

Fields, in seconds and turns a second: `wave` (`wave-is-square`,
`-saw`, `-triangle`, `-sine`, `-noise`), `pitch`, `attack`, `hold`
(below 0: until stopped), `release`, `slide` (octaves a second),
`slide-more`, `jump` (half tones) at `jump-at`, `vibrato` (half tones)
and `vibrato-rate`, `duty` and `duty-sweep`, `again` (the pitch begins
over so often), `low-pass` with `low-pass-sweep` and `ring`,
`high-pass`.

An instrument of your own is a function of the kind `instrument`:

```scheme
(func (bell [v (@ voice)] [out (@ f32)] [frames i32] [rate f32]) -> i32
  ;; writes `frames` floats at `out`, all of them, silence after the
  ;; voice's end; returns whether the voice goes on
  ...)
(sound-play (function instrument bell) numbers loud pan pitch)
(sound-play-after wait (function instrument bell) numbers loud pan pitch)
```

`(voice.numbers v)` is the 96 bytes it was played with, floats, and
`(voice.state v)` 96 bytes of its own, all 0 when `(voice.age v)` is
0: an instrument says what each is by a cast, `((@ arcade)
(voice.numbers v))`, a layout of its own. `(voice.age v)` is the
frames made so far, `(voice.pitch v)` what to multiply its pitch by,
and `voice-released` in `(voice.flags v)` says it was stopped. What it
plays is given as floats: `((@ f32) (+ songs k))` of a record of a
layout that is all floats. Shapes take a place in the turn, 0 up to 1,
and the turns to
a frame: `(wave-sine p)`, `(wave-triangle p)`, `(wave-saw p dt)`,
`(wave-square p dt duty)`; `(noise! at)`; a `filter` with
`filter-tune!`, `filter-low`, `filter-high`. Read `arcade-voice`
first, and `ff-cricket` of `games/fireflies.schwa`: a small one of a
game's own, a voice that goes on and keeps its own time.

The module is instantiated twice: the game calls `sound-play` in one
instance, and instruments run in the other, on the device's thread,
with a memory of their own. So in an instrument, and in anything it
calls:

- **Nothing of the game is there.** Not its variables, not its
  buffers: only the voice. What an instrument needs is in its numbers.
- **No heap, no frame memory, no host's functions, no clock.** Time is
  `(voice.age v)` over `rate`. Never suppose a rate, or how many
  frames are asked for: the same samples must come of any.
- **Keep state in locals while the frames are made**, and write it
  back once, as `arcade-voice` does.

`(sound-sample! by numbers pitch out frames rate)` makes a voice's
samples where it is called, for a picture or a test; a test of sound
counts them (`tests/sound.schwa`).

### Recordings

A clip is frames in the game's memory (`ggg/clip.schwa`). As it plays,
it is sent across a piece at a time, half a second ahead, into a ring
on the sound side, one of `clip-decks` (4); there it is made to the
device's rate and added to the voices. Nothing it does is a click:
what was heard dies away under what begins, over a hundredth of a
second, and so does a change of how loud.

```scheme
(clip-new who frames rate sides kind)   ; silent, to be written in: kind
                                        ; clip-whole (i16) or clip-floats
(clip-init! c at frames rate sides kind)   ; of frames that are the app's
(clip-play c)                           ; from where it stands; 0 if four
                                        ; are heard already
(clip-stop c)                           ; it stands where it was heard
(clip-seek c seconds)                   ; and is heard from there, if it is
(clip-range c first end)                ; only these frames, or all: 0
                                        ; and (clip.frames c)
(clip-loud c 0.5)                       ; as it plays; 1 as recorded
(clip-now c)                            ; seconds: where it is heard now
(clip-on? c) (clip-seconds c) (clip-free! who c)
(impl (app-frame [t f64]) (clips-feed!))   ; once a frame, or nothing more
                                           ; is sent
(wav-load who path) (wav-read who at bytes)   ; a clip, or none
(wav-save who path c) (wav-size c) (wav-write! c at)
(mp3-load who path) (mp3-read who at bytes)   ; a clip of 16-bit frames
```

`(clip-range c first end)` keeps what is heard within the frames from
`first` up to `end`: an end past the last is the last. The clip's time
stays the recording's: `clip-seconds` is all of it, and a seek is to a
place of the whole, brought within the range; a clip that comes to the
range's end stops there, and played again begins at `first`. It may be
said as the clip plays, and what was sent already and is past the new
end is not heard.

A WAV is what a clip keeps, 16-bit or float, one side or two, so it is
read and written as it is. The game side is never told what the sound
side heard: where a clip is, is the clock's, and one whose frames ran
out there (a long frame, a hidden page) goes on where they did.
`(sound-hush)` leaves clips alone. A module that imports `ggg/clip` has
its sound side fill `sound-room` and `sound-fill`, hooks of
`ggg/sound`; one that doesn't pays nothing for it.

An MP3 is decoded here, whole, as it is read (`ggg/mp3.schwa`): MPEG-1,
2 and 2.5 of layer III, one side or two, at any rate of bits or of
samples, its ID3 tags passed over. A file of LAME's or of ffmpeg's is
as long as what was encoded, to the sample: what the encoder added
before and after, which its first frame says, is left out. Every
sample is within 1 of ffmpeg's (`tests/mp3.mjs`). Decoding is some
2,000 times as fast as the sound plays: 98 seconds of narration, an
MP3 of 1.6 MB, in 50 thousandths of a second (1,100 times with V8's
first compiler alone). It adds 19 KB to a module, and 47 KB of memory
for its tables, which the first file makes; a file is decoded in 30 KB
of memory that `who` gives for that while.

## 11. Fast code

Measure before and after: `node tools/bench.mjs out/app.wasm`, also
with `--liftoff-only` and `--no-liftoff`; a change is worth having if
it helps one and hurts none. For a shader, time frames in a real
browser: a headless one draws in software, which says nothing of a
GPU. Each trick below says whether it was measured.

### On the CPU, measured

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
- **f64s two at a time, and a sine with its cosine.** `exp-f64x2` is
  1.7 times as fast an exp as `exp-f64`, and `sin-cos-f64x2` 1.4 times
  as fast as `sin-cos-f64`, which is 1.4 times as fast as `sin-f64`
  and `cos-f64` of one angle; each gives the bits of the one alone
  (section 13).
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
in V8, three faster, and three slower, by 1.15 to 1.93 times: a sieve,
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
- **A `for` whose step is a variable asks the step's sign once**, and
  is a loop each way (since 2026-12-11; it asked at every turn, which
  was 9% slower). A sieve's marking: 85.8 ms, and 88.2 by a `while`.
- **Bytes sixteen at a time.** A sieve's count of the bytes that are
  0, by `(i32.popcnt (i8x16.bitmask (= (i8x16.load v) zero)))` for
  sixteen: 85.8 ms against 44.4, which is gcc's, whose vectorizer does
  that of itself.
- **Give an inline function its constants, and don't set them.** A
  number or vector that it is given, where its body never sets that
  parameter, is a constant in the body, and an operator of it and
  another constant is worked out as the module is built (section 5):
  `(- e1 e0)` in its body, given `(f32x4 0.25)` and `(f32x4 0.75)`, is
  `(f32x4 0.5)`. It was an `f32x4.sub` of two variables, which V8 did
  at every turn: smoothstep four at a time by `pmin` and `pmax` was
  38.7 ms, and is 32.9 now that the compiler works it out (2026-12-11,
  the two timed against each other on one CPU), the time of the width
  worked out by hand. A body that sets the
  parameter, even once, has a variable of it, and nothing of it is
  worked out; nor of what a call leaves.
- **On a core that another thread shares, an instruction counts.**
  `(f32x4.load (+ ((@ f32x4) xs) j))` added the buffer's address to
  the count shifted at each load, until the address went into the
  offset (2026-12-11): with the core's other thread busy, a dot
  product four at a time was 28.2 ms against gcc's 24.3, and is 24.9.
  It is so where the buffer is named as it is used: of a `let` that
  names the buffer's place first, the address is a variable, and added.

### On the CPU, by what the compiler writes (not measured)

- **Constants are free.** Anything of numbers alone is folded (not of
  vectors, nor in an inline function of what it is given: above), and
  a known `if` leaves one branch: choose with
  `(shared-memory?)`, `(type-is? ...)` and constants, not with a
  variable.
- **`return_call`** for a loop written as a function: no stack, and
  where the function is `inline` it is a loop in the caller.
- **A `case` of keys that are close is one jump** (four keys or more,
  spread over at most four times their number); keys that are far
  apart are a test each. Number kinds from 0, with `consts`.
- **`select`, `min`, `max`, `abs` are no jump in WebAssembly**, and
  of whole numbers none is in V8: an `if` between two cheap values can
  be `(select a b test)`, which works both out. Of floats V8 jumps for
  all but `abs` (measured, above).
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
- **An operand is worked out wherever a macro names it** (`inc!` names
  its place twice); an inline function works each out once.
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
  caller's variable is as it was after the call, whatever the body
  does: an operand is copied still where the body sets its parameter,
  where a later operand of the call sets the variable, and where a
  parameter before it has borrowed the same one. A record in
  a record of a variable's, `(game.shots g)`, is borrowed too: where the
  body reads a field of it, that is one load by `g`, so `(vec-count
  (game.shots g))` is the 7 bytes of `(vec.count (game.shots g))`, and
  was 16. Any other operand, `(+ x 1)` or a global, is worked out into a
  variable of the call's, as it was: against a macro whose body names it
  once that is four bytes and a variable: `text-of` was such a call,
  of the compiler's arena, 7 bytes at each use with the block that
  was then around it, until it was made a macro.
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

### On the GPU (none measured on a real GPU yet: add the numbers)

Time a shader with `(gpu-time shader)` before its run: the GPU's own
clock answers `(app-timed shader ms)`, where the GPU tells time.

`(gpu-took)` is how long the last frame took to make, in milliseconds
(an `f32`), by the host's clock: the app's turn and the GPU's work on
what it was given, without the wait for the screen. Frames a second
say nothing of an app that is shown as fast as the screen turns; this
does. It is -1 where a host can't tell (`host/README.md`): show it
only when it is not.

### On the GPU, by what an optimizer did to the tree's shaders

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
- **Go to a shader's memory by an index, and not by an address**
  (section 9). An address in bytes is shifted to find its word, at
  every load and store; an index is the word's number, and a record's
  field is the index times the record's words, plus the field's. An
  address or an index that is written out costs nothing in either
  language: the place is worked out as the shader is written. The
  time is the same (four kernels on an RTX 5090 on 2026-12-04, by
  bytes and by words: 1503 and 1505, 932 and 932, 544 and 544
  millionths of a second, and 3819 and 3795 where each read waits for
  the one before); what is gained is the text and the instructions.
  The sand's shaders went from 86,650 bytes of WGSL to 69,049 by
  indexes and places worked out, and the 2D shader that every app has
  from 13,916 to 12,245; the tree's, from 392,316 to 352,180, and in
  SPIR-V from 528,079 to 512,719, with a shader more.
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
  (`rotl`) is three, and six by a variable.
- **`/u` and `rem-u` are four instructions in SPIR-V**, casts about
  one, where `/` and `rem` are one. A compare without a sign (`<u`)
  costs nothing more than one with.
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
  the screen needs stays there, for the next shader.
- **Share the model.** A function of numbers alone is the same on
  both sides: test it on the CPU (`tests/flock.schwa`), and hold the
  two to each other as `tests/twin.schwa` does.
- A shader's text is long, every value a `let`: the GPU's compiler
  folds that. Read it with `tools/wgsl.mjs` when a shader misbehaves;
  a GPU's refusal is in the browser's log. Its SPIR-V is read with
  `spirv-dis`, and asked of with `spirv-val` (`tests/spirv.mjs` takes
  a module's section apart).

## 12. Widgets

The kit (`ggg/ui/`, guided by `UI.md`) is immediate: a widget is a
call, made where the app draws, that draws it and returns what the
person did. The app keeps its own values, and the kit only what lasts
between frames, by the id the app gives each widget.

```scheme
(impl (app-key [key i32] [mods i32])
  (unless (ui-key key mods) ...))       ; and so the pointer, wheel, paste
(impl (app-draw [w f32] [h f32])
  (ui-begin w h)
  (when (ui-button id-ok x y 90.0 (ui-control-h) "OK" ui-primary) ...)
  (set! volume (ui-slider id-volume x y2 200.0 (ui-control-h) volume
                          0.0 100.0))
  (ui-end))                             ; popups and tips over all
(theme-begin! (function maker paper))   ; in app-init: a desktop's comes
                                        ; before it, if there is one
(theme-use! (function maker glass))     ; any time: the next frame shows
                                        ; it, and it is kept
```

- **Ids** are `consts`, one a widget; `(ui-id id k)` for a list's rows.
- **Sizes are the theme's** (`ui-control-h`, `ui-row-h`, `ui-gap`,
  `ui-pad`), and change with it and with the text size: read them each
  frame, never keep them.
- **A field's text is a text** of `ggg/text` that the app made and
  keeps: `string-of` lasts a frame.
- **Data of records is refused**, so a table's columns are given as
  data side by side: titles, widths and flags, each its own `data`.
- **A widget of your own** is `focusable!`, `ui-interact` (state and
  what happened, as flags), `each-key`, `memo-of` (a record of its own
  between frames), and `ui-part` to draw it by the theme.
- **A theme is a maker**, a function that writes the record `theme`:
  colors, fonts, sizes and a part for each kind of thing drawn.
  `(part! t part-button f)` puts one of your own over another
  theme's.
- `(alpha p a)` leaves a gradient or a shaded paint as it is: fade its
  colors before it is made.
- **Data is placed where it is first used**, so two `data` are never
  one run: numbers read as one run (a chart's series, one after
  another) are one `data`.
- **A chart of the app's own** is `(ggg ui plot)`: `(plot-begin! x y w
  h x0 x1 log y0 y1)` with f64 axes (across in octaves where `log`
  is), then `plot-across!` and `plot-up!` for the numbered grid, and
  marks by their numbers (`plot-line`, `plot-area`, `plot-bar`,
  `plot-dot`, `plot-level!`); `plot-x-at` and `plot-y-at` are the
  pointer's numbers. What it is over is said with `(ui-readout s)` and
  `(ui-readout-key s paint)`, lines drawn at the pointer as the frame
  ends.
- **A text to read** is `(ggg ui reader)`: `(doc-markdown! d bytes n)`
  reads plain Markdown into blocks, and `(ui-reader id d x y w h)`
  shows them in a scroll view, laid out again only when the width, the
  theme or the text size changes.
- **Pictures** are `(ggg ui pictures)`: `(ui-image img x y w h how)`
  draws an image of `ggg/image` in a box the theme rounds and edges,
  and `(ui-heat img x y w h low high)` a heat picture through the
  theme's well, accent and ink. A plot's `plot-title-x` and
  `plot-title-y` come after its marks, on a patch of the card's color.
- **A glyph of the app's own** is a `glyph-drawing` function: `(own-glyph
  (function glyph-drawing bell))` is its number, for `with-glyph` and
  a nav list, beside the kit's (`glyph-play`, `glyph-pause`,
  `glyph-stop`, `glyph-sound` and the rest).
- **Room for names**: `(ui-segmented-w names n)` is how wide a
  segmented choice wants to be, as `ui-button-w` is for a button; a
  name too long for its part is cut short inside it, as a button's
  label is.

## 13. Numbers

`ggg/decimal` writes numbers as text and reads them back, and
`ggg/math` has the elementary functions of f64s, which give the same
bits on every engine. Neither costs an app a byte until it calls them.

```scheme
(text-fixed! t 9.96 1)                  ; "10.0": decimals, 0 to 17
(text-figures! t 0.00125 2)             ; "0.0013": digits that count
(text-fixed! t 0.125 2)                 ; "0.12": a half to the even one
(text-shortest! t 0.1)                  ; "0.1": the fewest that read back
(text-clock! t 187.4 1)                 ; "3:07.4"; from an hour 1:02:05
(string-of (str (fixed-string db 1)) " dB")   ; strings of the frame
(shortest-string x)                     ; also figures-, clock-string
(let ([(x end) (read-number at limit)]) ...)  ; end = at: no number
```

- **Written as rounded exactly**, from the double's own value, a half
  to the even digit, as C's `printf`, Python and `read-number` do:
  0.125 to "0.12", 0.375 to "0.38", 2.5 to "2", and a clock's 62.5 s
  to "1:02". Only what is exactly a half is a half: 1.005, a little
  less, is "1.00", and 2.675 "2.67". JavaScript's `toFixed` and
  `toPrecision` differ only there: they round a half away from 0.
  What rounds to 0 has no sign; `nan`, `inf`, `-inf`. From 10^19 up,
  and with figures below a millionth, with an exponent: `1.5e21`,
  `2.5e-9`. `tests/numbers.mjs` holds the writers to the number
  worked out exactly, and that working out, a half away, to
  `toFixed` and `toPrecision`.
- **Shortest**: the fewest digits that `read-number` (or `Number`)
  reads back as the same f64, and of those the nearest, a half to the
  even one: as JavaScript's `String` writes a number, plain from 1e-7
  to below 1e21 and with an exponent past that (`1e21`, `5e-324`, no
  plus), and -0 as `-0`. Exact: in whole numbers of 128 bits (the high
  half of a product by `mul-high-u64`) where x is m 2^e of e from -86
  to -1, some 60 ns; else in limbs, Burger and Dybvig's way, up to
  1 µs at the ends of the f64s. 58,000 numbers in `tests/numbers.mjs`
  are written as `String` writes them and read back.
- **Read** is a sign, digits with a point, an exponent (`-2.5e3`,
  `.5`, `1E+21`), to the nearest f64 and a half to the even one, of
  however many digits, as `Number` reads: 17 figures written are read
  back the same. `read-int` reads an i64. `skip-blanks` and `word-end`
  walk a line. Each returns where it stopped.
- **Of f64s**, the type in the name: `sin-f64`, `cos-f64`,
  `sin-cos-f64` (both, the bits of each alone, for 40 to 75% of the
  time of the two), `tan-f64`, `asin-f64`, `acos-f64`, `atan-f64`,
  `atan2-f64`, `exp-f64`, `ln-f64`, `log2-f64`, `log10-f64`,
  `pow-f64`. Of adds, multiplies, divides, square roots and bits only,
  each rounded as WebAssembly says, so every engine gives the same
  bits, and so does a native build (`-ffp-contract=off`;
  `tests/same-bits.schwa`). Written from their definitions, by a
  textbook's ways (the library's section "in f64" says which), and
  every constant, polynomial and table worked out by
  `tools/math-fits.ss`, which writes `ggg/math-fits.schwa`; an angle
  of any size is brought near 0 exactly (Payne and Hanek's, by whole
  numbers). Within an ulp of the exact value: the worst
  `tools/ulps.mjs` found over 20,000 to 40,000 numbers each, against
  values worked out exactly (`tests/elementary.ss`), is sin 0.77, cos
  0.72, tan 0.58, asin 0.73, acos 0.70, atan 0.52, atan2 0.55 (V8's
  1.38), exp 0.57, ln, log2 and log10 0.50 (V8's log10 1.55), pow 0.52
  (V8's 0.50); 96 to 99.97% rounded right. `tests/elementary.schwa`
  holds each to its bound (0.51 to 0.8) at values kept in
  `tests/elementary-values.schwa`. C's edges: 1 to any power is 1, and
  so is -1 to an endless one, where JavaScript says NaN. Of f32s,
  `ln`, `log2`, `log10`, `exp`, `pow` are the f64's rounded, and a
  GPU's own in a shader.
- **How fast**, ns a call of a million random numbers, by Node and
  natively: sin or cos of angles up to 1000 7.9 and 6.3 (4.6 and 3.6
  of angles in order), `sin-cos-f64` 6.4 and 6.9, `tan-f64` 11.5 and
  10.6, `asin-f64` 8.3 and 6.5, `atan2-f64` 11.9 and 8.1, `exp-f64`
  3.9 and 2.3, `ln-f64` 4.1 and 3.4, `pow-f64` 12.2 and 10.3; of
  angles past 2^24, 30 and 24. Against fdlibm's ways, which they
  replaced: `pow-f64` some 3 times as fast, `atan2-f64` 1.6 to 2
  times, small angles natively 2.2 times; slower only natively, tan of
  far angles 1.17 times and `acos-f64` 1.05.
- **Two lanes**: `exp-f64x2` and `sin-cos-f64x2`, each lane as the
  f64 one gives it, to the bit, by the same polynomial; a lane that
  needs the rare way (a far angle, exp near the ends) has both done
  one at a time. `exp-f64x2` is 2.4 ns a value against 3.9 by Node,
  1.6 against 2.3 natively; `sin-cos-f64x2` 8.5 a pair against 12.8
  by Node, 7.2 against 13.9 natively.
- **`fma-f64`**: a b + c rounded once, as an FMA instruction: in
  WebAssembly there is none of f64s, and `relaxed_madd` may round
  twice. Dekker's product and Knuth's sum where they are exact (a b
  from 2^-960 to 2^960, c no more), 4.2 ns against 0.6 for `(+ (* a b)
  c)`, 3.5 as `(inline fma-f64 a b c)`; else whole numbers, 27 ns.
  `fma-f64x2` is 6.4 ns a pair. A native build could have the
  machine's own: C's `fma()` rounds once too, so the bits are the
  same. `mul-high-u64` is the high 64 bits of a product of u64s, 128
  bits, as wide arithmetic would give it (`WEBASSEMBLY.md`).
- **What it costs**, in bytes of a module: a writer some 2.3 KB (the
  three 2.9 KB), shortest 3.5 KB alone and 2.3 KB more with another,
  `read-number` 2.1 KB, `read-int` 0.3 KB; `sin-f64` 1.5 KB
  (`sin-cos-f64` 1.7), `tan-f64` 1.8, `atan2-f64` 1.6, `asin-f64` and
  `acos-f64` 0.6, `atan-f64` 1.1, `exp-f64` 0.9, a logarithm 2.0 (1.5
  of it a table that the three and `pow-f64` share), `pow-f64` 3.6,
  `fma-f64` 1.7, all thirteen 13.0 (fdlibm's ways took 9.2).

## 14. The network

`ggg/net/` downloads, and `ggg/crypto/` is what TLS is made of, all in
schwa; a host gives only connections, names looked up, a sleep until
there is news, and random bytes (NETWORK.md, host/README.md). So a
protocol more is a library more, and no host's change.

```scheme
;; an app: started once, moved by net-turn! once a frame
(var d (@? download) none)
(set! d (download-start none "https://example.org/"))
(impl (app-frame [t f64]) (drop (net-turn!)))
;; then, in the drawing: (download.step d), (download.got d),
;; (download.size d) or -1, (download.status d), (download-body d),
;; (download-why d), (download.tls d) and its (tls.path t)

;; a program: (download-wait! d) sleeps in the host until it is done

;; a request of its own, which the download frees at its end
(let ([r (request-new none "POST")])
  (request-field! r "Content-Type" "application/json")
  (text-str! (request.body r) "{}")     ; its body, a text
  (set! d (download-send none "https://example.org/" r)))
```

- **Nothing waits.** A stream is turned, moves what it can both ways,
  and returns; `net-turn!` turns every stream that is watched. A
  program's `net-wait-turn!` and `download-wait!` sleep in the host
  between turns; an app's frame never does.
- **A protocol is a kind of stream** (`ggg/net/stream.schwa`): a
  layout `(sub stream)` with what it keeps, made by `stream-init!` with
  its turn and its ending, `(function my-turn)`, and the stream it is
  carried on. Its turn takes what came up from below (`stream-came`,
  `stream-take!`), gives what it makes of that to the layer above
  (`stream-give!`), takes what that layer put (`stream-going`,
  `stream-gone!`) and puts it below (`stream-put!`), turns the one
  below, and says `stream-opened!`, `stream-end!` or `stream-fail!`
  with a reason in words. TLS (`tls-open`, 1.3 or 1.2 as the server
  has) is such a stream over TCP,
  HTTP (`http-ask`) one over either. Read what came before looking at
  a failure below: the last bytes may have come with it.
- **A failure is said in words**, for a person: "the certificate for
  localhost ran out on 2025-06-01", "nothing listens at 127.0.0.1 port
  8443". Write the reason where it is known, with what it was about.
  A thing built of many calls, as a request is of its fields, keeps the
  first that was wrong (`request.why`), and what it is given to fails
  with it, unsent: no call of it needs checking.
- **What a program may never use, it carries as function values**: a
  function is in a module only where something calls it or takes its
  value, so a choice that some programs never make goes in a function
  that what makes the choice sets, as `request-new` sets a request's
  `(function request-writes written!)`, and the download calls it
  through the request. What is asked of it on every path is kept as
  numbers, worked out as it is made (`request.kind`), not asked by a
  call. A program that only GETs then has none of a request's code:
  0.42 KB where calls of it had cost 1.37 (NETWORK.md, ring 10).
- **Secrets** (`ggg/crypto/bytes.schwa`): a branch or an index of
  memory never depends on a secret; tags and MACs are compared by
  `same-secret?`, whose time is the length's alone; a key, a share, a
  traffic secret are `wipe!`d once done with, and so are a stream's
  keys at its ending. Big numbers are of words with every word worked
  on, whatever its value: the time of a private key's use is of its
  size alone.
- **Where a key and what it makes are in one buffer**: `hkdf-expand`
  keys its HMAC again for each block it writes, so its key and its
  output must not be the same bytes. TLS's "derive a secret from the
  last" goes through a buffer apart.
- **Reading DER** (`der-next`): a failure gives the end, not where it
  stopped, so that every walk over a cut or a changed certificate ends.
  A walk over what the server sent is fuzzed so (tests/certs.mjs, 400
  cut or changed).
- **Testing**, with no internet: each primitive is held to RFC
  vectors and to `node:crypto` with random inputs (tests/crypto.mjs);
  chains are made by `openssl` and checked (tests/certs.mjs);
  downloads go to Node's own servers of TLS and HTTP, made in the test
  with certificates of its own, and through a proxy that cuts or
  trickles (tests/tls.mjs, tests/http.mjs). By hand: `node
  tools/serve-tls.mjs` and the Fetch app's checks.
- **What it costs**, in bytes of a module, as measured (NETWORK.md
  has each): the crypto TLS needs 24 KB, X.509 with the store 10 KB,
  TLS 1.3 and 1.2 13.6 KB, and streams, TCP, URLs, HTTP and the
  download 16 KB: a program that downloads over https is 68 KB
  (tests/get.schwa). A handshake with an RSA chain takes 1.2 ms, with
  a P-256 one 2.4 ms; 10 MB came over TLS from this machine's own
  server in 160 ms.

## 15. JSON and arguments

`ggg/json` reads JSON where it lies: a value is the place in the text
where it begins, an `(@? u8)`, none for no value, and nothing is built
of it. A file of a million bytes asked for forty numbers is walked,
and left as it was.

```scheme
(json-in! bytes n)                      ; the text read from now on
(let ([top (json-top)]                  ; its value
      [list (json-key top "list")])     ; an object's, by name, or none
  (json-kind list)                      ; json-array; json-none of none
  (json-count list) (json-item list 2)  ; an item by number, from 0
  (json-first list) (json-next item)    ; a walk: an array's items, or
                                        ; an object's names, then none
  (json-value name)                     ; the value after a name
  (json-f64 v 0.0) (json-i32 v -1)      ; a number, or what is given
  (json-is? v "Ada")                    ; what a string says, compared
  (json-str who v)                      ; it, as a string: é is é
  (json-text v))                        ; its bytes as written: where,
                                        ; how many
(json-quote! t s)                       ; s written as JSON, to a text
```

- A string says what its escapes mean: `\n` a new line, `é` an é
  in UTF-8, a pair of `\u`s one character, and half of a pair alone
  U+FFFD. A name is compared by what it says.
- Nothing is read past the text's end, and what is written wrongly is
  not complained of: a walk that meets what it does not know ends, and
  gives none.
- An item is found by walking those before it, a name by walking the
  names: where a program comes back to them many times, it notes where
  they are, as `(json-first ...)` and `(json-next ...)` find them.

`(ggg args)` has the arguments that a module is run with, each a
string: `(arg-count)`, and `(arg who i)` from 0. A program's are what
follows its module on the command line; an app's what follows `--` in
the host in C and under Node (`out/ggg app -- a b`), and `&arg=` in a
browser's page, one for each (host/README.md). `(ggg program)` hands
them on.

## 16. Text

Text is UTF-8: a string, a `text` of `ggg/text`, and what `draw-text`,
`draw-chars`, `text-width` and `chars-width` (`ggg/gfx`) take. A
character is a code of Unicode's, an i32.

```scheme
(buffer big font 1)                     ; a font is a static buffer
(font-init! big "sans-serif" 24.0 700)  ; again as it was: costs nothing
(draw-text x y "„Grüße“ – Straße …" ink big) ; returns where it ends
(text-width "Öl" big)                   ; logical pixels
(char-advance #xdf big)                 ; how far ß moves the pen
(char-box #xe4 big)                     ; ä's ink: left of the pen, top
                                        ; above the baseline, w, h
(font-ascent big) (font-descent big) (font-height big)
(char-at bytes n)                       ; ggg/base: a character's code,
                                        ; and how many of the n bytes
```

- **What a font has**: ASCII's printing characters, Latin-1
  Supplement, Latin Extended-A, General Punctuation up to U+203A
  (spaces, dashes, quotes, the ellipsis, per mille, primes, ‹ ›), €,
  and ≠ ≡ ≢ ≣ ≤ ≥ (U+2260 to U+2265). Bytes that are no UTF-8 (each
  run that begins a character and goes no further, as a browser reads
  them) are drawn as one stand-in,
  the font's U+FFFD, and as wide. The list is `glyph-index` in
  gfx.schwa: a run more is a line there and 28 bytes a font for each
  character.
- **Any other character is the stand-in, unless the module imports
  `ggg/unicode`**: then it is drawn as itself, in the font or in
  another that has it, a glyph for each character, left to right (no
  joining, reordering or marks on letters). Nothing else is asked of
  the app. Its slots are 40 bytes for each character of each font, as
  characters are first met; a module that doesn't import it has none
  of its code, as gfx's hook `glyph-past` has the stand-in for its
  body until a library above gives it another. `(unicode-glyphs)` says
  how many slots there are.
- **A glyph is drawn as it is first asked for**, drawn or measured: the
  host draws it into the atlas then, so the atlas holds what is shown.
  A font made otherwise, a new scale, or an atlas seven eighths full,
  has every glyph drawn again, as asked, from the next frame on.
- **What it costs**, in V8: printing ASCII whose glyphs are drawn is
  read by a loop with no call (section 11, "No call in a hot loop"),
  0.5 ns a character to measure and 1.5 to draw; a character past it
  is a call to `char-at` and one to `glyph-of`, some 3 ns more. German
  text is measured at 1.2 ns a character, and Chinese, with
  `ggg/unicode`, at 8.4: its slot is found by a hash.
- **Measure with the accessors**, never the font's record, whose
  layout is gfx's own. `char-box` is in logical pixels and on whole
  device pixels; a character with no ink, a space, has a box of no
  size.
- **Walk text by characters**: `(char-at p n)` is the character at p
  of n bytes, and how many it takes; a byte `(bit-and b #xc0)` = #x80
  goes on a character, and is never where one is cut.
- **A font is of one size.** One made again at another draws its
  glyphs again, so text that grows or turns is drawn in a group
  instead (`with-transform`, below), from the glyphs that there are:
  make the font as big as the word is to be, and begin small.

**Groups** (`ggg/transform.schwa`): what gfx draws, moved, turned and
sized as one.

```scheme
(with-transform (x y angle scale) ...)  ; about (x, y): radians, clockwise
(with-transform (x y angle across down) ...)  ; -1.0 across: mirrored
(with-transform (elbow-x elbow-y bend 1.0)
  (forearm)
  (with-transform (0.0 long twist 1.0)  ; the hand goes with the arm, and
    (hand)))                            ; turns about its own wrist
```

- All of gfx is drawn so: shapes, text, images, paints, clips. What is
  in a group is said in its own lengths. A gradient is made in the
  group that it paints in. What an app draws by its own shader
  (`draw-with`) is in no group.
- A clip in a turned group is a turned box, and holds with those
  around it.
- What it costs: 7.8 KB of a module, by the import; of the CPU's time,
  12 ns a group and 14 more a clip in one, in V8; and of a frame, 11
  words of the extras a group and 17 a clip. A record in a group is 32
  bytes as any is. A pixel outside every group asks one thing more: 2
  to 3% of the GPU's time in a frame of nothing but full screens.

**Gfx onto a texture** (`ggg/onto.schwa`): text on a thing of a scene
is painted on a texture first, and the scene's shader samples it.

```scheme
(draw-onto (label w h #x00000000)       ; a texture, its pixels across
  (drop (draw-text 8.0 4.0 "Étude" ink big)))  ; and down; cleared to a
                                        ; color, or -1: over what is there
(gpu-pass canvas 0 #xff000000)          ; or in a pass of the app's own,
(gpu-pass-draw picture 1)               ; in order with its other draws
(draw-in-pass (w h) (fill-circle 20.0 20.0 9.0 ink))
(gpu-pass-end)
```

It is done at once, ahead of the frame, as any pass is, so a label
that doesn't change is drawn once. The lengths are logical pixels: the
texture has `gfx-scale` times as many each way. Its colors are
premultiplied. The label may be a paint of the frame's (`shaded`, of
a `shader-texture` that the texture is bound to), and bound as it is
drawn onto: a paint finds it empty in that pass. An app's own shader
that has it is refused there, by WebGPU. The import is 0.6 KB of a module, and
the first use makes 1.3 MB of buffers on the GPU.
