# ggg

**[The demos](https://paveluv.github.io/ggg/demo/)**, in a browser with
WebGPU.

A stack for UI apps and games on WebAssembly, written in WebAssembly's
own text format. There is no C and no Rust underneath: every function of
a module is WAT, written in **schwa**, which is WAT with names, types,
constants, macros and libraries, all resolved as a module is built. What
comes out is a plain `.wat` file and the `.wasm` assembled from it.

Schwa is built by Chez Scheme for now, and nothing in a `.schwa` file is
Chez's: its macros are patterns and templates written in schwa, and its
constants are worked out by the compiler itself. That is so that schwa
can come to build itself.

Everything is drawn on the GPU, by one shader, from a list of records:
the idea of Schevana's drawing, carried over. The first game is
Schevana's Fireflies, ported.

## Running

It needs Chez Scheme 10 to build, and a browser with WebGPU to run.
Node is used by the tests and by programs for the command line. Its
engine must have the WebAssembly that the tests try: Node 26 does, and
Node 20 doesn't (it has no `try_table`).

```bash
./build                      # the apps and the games, into out/
python3 -m http.server 8417  # any static server, at the tree's root
```

Then open `http://localhost:8417/host/`. The page opens on the
directory of the demos, which is an app itself (`apps/demos.schwa`): a
click on a card, or Return, opens that demo, and the browser's Back
comes back. `?app=name` opens a module straight away.

`?app=fireflies` is a game, which begins as it opens: the mouse or the
arrow keys move the jar, and the moths set out when it is first moved.

`?app=galaxy` is six thousand bodies that pull on one another, their
pulls worked out as vectors and shared out among threads: as many as
the machine runs at once, which the up and down arrows make twice or
half as many, and T one or all. On a machine of 24 cores, a step takes
14.6 ms on one thread in Chromium, 2.4 on eight and 1.0 on thirty-two;
its 48 threads, two to a core, are no faster than 32. An app that runs
threads needs a page
that is isolated from other sites, which a server says with two
headers; where it doesn't, as this one and GitHub Pages don't, the page
has a service worker add them, and loads itself again (`host/isolate.js`).

```bash
./build test                 # the sources' rules, schwa's, and the stack
```

A test is a function of a module of tests, written in schwa and run
under Node: `(test name ...)` with its `(check ...)`s, or `(test-trap
name ...)` for what must trap. An exception that a test lets out fails
it. `tests/threads.schwa` is a module of its own, since its memory is
shared: its tests start real threads, which count together and wake
one another.

A module can also be a program for the command line, which is run with
arguments and returns a status (`ggg/program.schwa`):

```bash
node tools/run.mjs out/read-forms.wasm games/fireflies.schwa out/forms.txt
```

`demo/` holds the page and the built modules side by side, kept in the
repository so that it can be served as it is, with no build: GitHub
Pages serves it at `demo/` under the repository's address, where it
opens on the directory. `./build demo` makes it again from the
sources.

`tools/shot.mjs` runs a module in headless Chromium and saves a frame as
the GPU drew it. Its header lists what it can do first (wait, move the
mouse, press keys, run JavaScript):

```bash
node --experimental-websocket tools/shot.mjs fireflies out/fireflies.png
```

## The tree

- `meta/`: the meta layer, in Chez. `schwa.ss` is the language,
  `library.ss` its libraries, `ops.ss` its operators, and `asm.ss` the
  assembler. `prelude.schwa` is schwa's own macros, written in schwa.
- `ggg/`: the stack's own libraries, from `base` up to `shell`.
- `schwa/`: the compiler, being written again in schwa. So far it has
  the forms that source is read into, and the reader.
- `kits/`: libraries for apps to build on. There are none yet.
- `apps/`, `games/`: one file per app or game, with its parts, if it has
  any, in the folder of its name: Fireflies, a game; Galaxy, which is
  there to work the processors; and Demos, the directory of them, which
  is what the page shows first. A demo is added to it as a line of each
  of its four lists.
- `host/`: the hosts, the only code that isn't WebAssembly: the
  browser's (`ggg.js`, and `ggg-thread.js` for a thread of it), and
  Node's for what needs no screen (`node.mjs`, `node-thread.mjs`).
- `demo/`: a built copy of the host's page and the modules, to serve.
- `tests/`, `tools/`.

## Libraries

A `.schwa` file is a library, or the top file of a module. It begins
with a header, and the rest of the file is its definitions:

```scheme
(library (ggg shell)
  (layer 30)
  (import (ggg base) (ggg host) (ggg gfx))
  (export screen-w screen-h now log app-init app-draw ...))

(module (games fireflies)
  (import (ggg base) (ggg math) (ggg gfx) (ggg shell)))
```

- A library is what others import: it says its layer, and what it
  exports. A module's top file is what a build begins from, an app's or
  a game's or a test's: it has no layer, being above them all, it
  exports nothing, and nothing imports it. The module that is built,
  the `.wasm`, is that file and every library it reaches.

- The library `(ggg shell)` is the file `ggg/shell.schwa`. A library's
  parts are libraries in the folder of its name: `(games chess board)`
  is `games/chess/board.schwa`.
- A build starts from one top file and loads what it imports, each
  library once. `./build chess` would need no list of files.
- A name is the library's own unless the header exports it. Two
  libraries may each have a `helper`; where both end up in one module,
  the WAT calls them `$games/chess:helper` and `$kits/ui:helper`.
- `(import (only library name ...))` and `(except library name ...)`
  choose among a library's exports. Two imports may not give one name
  two meanings.
- A library may export what it imports. That is how a kit of several
  files is one library to its users: its main file imports its parts
  and hands their names on.
- A macro writes names as its own library means them, even ones the
  user can't see, and its operands keep their user's meaning.
- A global is set only by its own library's code: an importer reads it.

A test may import `(internals library)`, which gives everything the
library defines, so that no library exports a name for a test's sake.

## The layers

A library is of a layer, a whole number from 0 up, and names nothing of
a layer above its own: it imports only libraries of its own layer and of
the layers below it. A module's top file has no layer, and is above
them all. That is the whole rule, and it is schwa's own, so a layer's
number means the same in every library anyone writes; the numbers here
leave room between them.

- **0**: `base` (`ggg/base.schwa`): memory that lasts a frame, strings.
  `lock` (`ggg/lock.schwa`): a lock, for threads that share memory.
  `heap` (`ggg/heap.schwa`): blocks of memory taken and given back, and
  arenas. `vec`, `map` and `atoms`: vectors, maps from numbers to
  numbers, and names as numbers, in memory from either. `math`
  (`ggg/math.schwa`): sine, cosine, arctangent, random numbers, which
  WebAssembly lacks; and the sines of four angles at once, as a vector
  (`sin4`, `cos4`), some 2.4 times as fast a sine as one at a time.
- **10**: `host` (`ggg/host.schwa`): the functions the module imports.
  `file` (`ggg/file.schwa`): a file read as a string, a string written
  as a file. `thread` and `pool` (`ggg/thread.schwa`,
  `ggg/pool.schwa`): threads on a memory that they share, and work
  shared out among them.
- **20**: `gfx` (`ggg/gfx.schwa`, `ggg/gfx.wgsl`): drawing, as records,
  and the shader that draws them.
- **30**: `shell` (`ggg/shell.schwa`): the functions the module exports,
  the frame, and the hooks an app fills. `program`
  (`ggg/program.schwa`): the same for a program with no screen, a
  `main` and its arguments.
- **100 and up**: kits, the libraries for apps to build on, and the
  compiler's own (`schwa/`).
- **none**: the top files of modules: apps, games and tests.

Below them all is the host, `host/ggg.js`. It gives the module a log,
the time, threads, the GPU and fonts, and a way to leave for another
app; and it calls the module's `resize`, `init`, `frame`, `pointer`
and `key`. The rule is about names, and a layer still calls
up, through a hook: the shell declares `app-draw`, an app defines it,
and the call between them is a direct one.

A module holds only what its exports to the host reach. Fireflies is
19.1 KB, about 6 KB of which is the shader's source, and a frame costs
it about 60 microseconds on the CPU, the host's calls to the GPU
included.

## Schwa

A library is made of definitions: functions, globals, constants,
layouts of memory, and macros. A function's body is WAT in folded form:

```scheme
(layout ff-spark [x f32] [y f32] [at f32])

(func (ff-glow [b i32]) -> f32
  (let ([lit (ff-bug.lit b)]
        [s (fmod (+ ff-clock (ff-bug.phase b)) (+ lit (ff-bug.dark b)))])
    (if (< s lit)
        (min 1.0 (/ s 0.2) (/ (- lit s) 0.2))
        0.0)))
```

- **Names.** A bare name is a local, a global or a constant, and a form
  whose head is a function is a call. Any WAT instruction can be written
  as it is: `(i32.load8_u offset=4 p)`. A variable is never what a
  form's head names, so it may be called `block` or `min` and those
  forms still mean themselves.
- **Types.** Every form has a type, found bottom-up. `+` on two f32 is
  `f32.add`, a literal takes the type its place wants, and a mistake is
  an error at build time, with its file and line and the form.
- **Memory.** `layout` gives a record's fields as operators, and
  `(size-of name)` its size; `buffer` and `data` reserve static memory
  at fixed addresses.
- **Strings.** A string in the code stands for its address in memory,
  where it is placed if something uses it. One can be named, `(const
  face "sans-serif")`; joined to others as the module is built, `(str+
  face " bold")`; and written over several lines, a `\` at a line's end
  carrying it on.
- **Places.** `set!` sets a variable, or stores where a field or a load
  reads: `(set! (ff-bug.x b) 1.0)`, `(set! (i32.load p) 1)`.
- **Several values.** A function may return several, as WebAssembly's
  can: `(func (div-rem [a i32] [b i32]) -> (i32 i32) (values (/ a b)
  (rem a b)))`. They are named with `(let ([(q r) (div-rem 17 5)])
  ...)`, set with `(set! (values q r) ...)`, or given to a call that
  takes as many: `(atom! table (str-span name))`.
- **Functions that don't return.** `(func (fail [message i32]) ->
  never ...)` says so, and a call of one can stand where any value is
  wanted, as a jump can.
- **Function values.** A signature names a kind of function, and is a
  type: `(signature (visitor [node i32]) -> i32)`. `(function visitor
  f)` is the value of `f` as one, an i32 that can be kept anywhere, and
  `(visitor v node)` calls through a value. That `f` is of the kind is
  checked as the module is built; calling 0, or a value of another
  kind, traps.
- **Blocks and jumps.** `block`, `loop`, `br`, `br_if` and `br_table`
  are WAT's, and their labels are checked: a jump names a block that is
  around it, or the module isn't built. A jump may carry the value of
  the block it leaves, `(br found i)`; what the jumps to a block carry
  and what its end leaves are one type. A loop that only a `return`
  leaves needs no value after it.
- **Case.** `(case kind [(kind-int kind-float) ...] [(kind-pair) ...]
  [else ...])` runs the clause that has the index among its keys, which
  are numbers known as the module is built, a character among them.
  Keys that are close together are found by one jump through a table,
  and keys that are far apart by a test each. With an `else`, a case
  has its clauses' value, as an `if` has.
- **Tail calls.** `(return_call f x)` calls `f` in this function's
  place and returns what it returns, so functions that end by calling
  one another go on for as long as they like. Through a function's
  value it is `(return_call visitor v node)`.
- **Exceptions.** A tag is a kind of exception and the values that one
  carries: `(tag (mistake [message i32] [line i32]))`. `(throw mistake
  "no such file" 0)` goes to the nearest `try` around it that catches
  the tag, out of as many functions as are between them:

  ```scheme
  (try
    (build path)
    0
    (catch (mistake message line)
      (report message line)
      1)
    (catch_all
      (clean-up)
      (rethrow)))
  ```

  A `try` has its forms' value, which each clause leaves too. `_` names
  a value that isn't wanted, `catch_all` catches what the others don't,
  and `(rethrow)` in a clause throws on what it caught. Nothing is
  undone on the way out, so what may be thrown past is kept in an arena
  that the catcher frees. A trap is not an exception, and nothing
  catches one. Under `try` is WAT's own `try_table`, whose catches jump
  to blocks: `(try_table (catch mistake found) (catch_all other) ...)`;
  its `catch_ref` carries the exception itself too, an `exnref`, which
  `(throw_ref e)` throws on.

  The host and the module throw to one another. What a function of the
  host's throws is caught by the host's tag, `(catch (host-error what)
  ...)`, as a reference to the error; and `(expose "mistake" mistake)`
  gives the host a tag of the module's, to tell what was thrown at it
  and to throw what the module catches. `(host-tag (name [value type])
  "module" "field")` names a tag that a host has.
- **Threads.** An app says `(shared-memory 16384)`, the most pages its
  memory may grow to, and its module is one that several threads run
  at once. Each thread is an instance of the module of its own, with
  the one memory that all of them have: so a `var` is a thread's own,
  and what threads share is in memory. The stack is made for it: the
  heap is every thread's, under a lock, and each thread has frame
  memory of its own.

  ```scheme
  (func (add-squares [from i32] [to i32] [at i32])
    (let ([sum i64 0])
      (for (i from to)
        (inc! sum (* (i64 i) (i64 i))))
      (drop (i64.atomic.rmw.add at sum))))       ; nobody's sum is lost

  (pool-start! (- (thread-cores) 1))
  (parallel-for (function range-body add-squares) 0 1000000 total)
  ```

  - `parallel-for` (`ggg/pool.schwa`) shares a run of numbers out
    among a pool of threads and whoever asks, in pieces, and returns
    when all are done. Sines of forty million numbers take 117 ms on
    one thread and 16 ms on eight. With no pool, or in a module whose
    memory is its own, whoever asks does all of it: what is written
    with `parallel-for` runs anywhere.
  - `(thread-start (function thread-body f) arg)` (`ggg/thread.schwa`)
    starts a thread that calls `f` with `arg`, for work that is a
    thread's own to the end.
  - `(lock! at)` and `(unlock! at)` (`ggg/lock.schwa`) keep what is
    between them to one thread at a time; a lock is an i32 in memory.
    A place that threads only add to or swap needs none: WebAssembly's
    atomic instructions, `(i32.atomic.rmw.add at 1)` and the rest, are
    each done whole, and `(address-of (rec.field r))` gives one the
    address of a field. A thread sleeps on a number in memory until
    another changes it and wakes it.
  - `(shared-memory?)` is known as the module is built, so what is
    only for threads costs a module without them nothing: its locks
    are no code at all.

  A thread is a worker, in a browser and under Node. In a browser it
  begins once the code that started it has returned to the browser, so
  a job is done by whoever asks until the pool's threads have come; and
  the first thread may not sleep, so it asks again where another would
  wait.

  The host makes a shared memory and gives it to each thread's
  instance; the module says the size in a section of its own. Its data
  is kept aside and put in memory once, by the first instance, so that
  a thread that starts later doesn't write the module's first values
  over what has changed since.
- **References.** A reference is to what isn't in memory: a function
  (`funcref`), a thing of the host's that the module can't look inside
  (`externref`), or an exception that was caught (`exnref`). It is a
  value, in variables, parameters and globals, and never in memory;
  `(ref.null extern)` is none, and `(ref.is_null r)` asks. A table
  keeps references by number, which memory can hold:

  ```scheme
  (table things externref 16 256)         ; 16 places, 256 at most

  (table.set things 3 thing)              ; kept by a number
  (table.get things 3)
  ```

  with `table.size`, `table.grow`, `table.fill` and `table.copy`, as
  WAT has them. A function's value, the i32 that a signature calls
  through, is as it was: its place in a table of the module's own. A
  table of an app's own holds functions too: `(elem-aside doings f g)`
  keeps some aside, `(table.init callers doings 0 0 2)` puts them in,
  and `(call_indirect callers kind place x)` calls the one at a place.
  `(elem callers 1 f g)` says what the table holds as the module
  starts. `(table name i64 externref 8)` numbers its places by an i64.
- **What the collector keeps.** `(struct point [x f32] [y f32])` and
  `(array bytes u8)` define types that are made where the engine keeps
  them, and not in memory: one lasts for as long as a reference to it
  does, and nobody gives it back. A variable of the type is a reference
  to one, or none.

  ```scheme
  (struct link [value i32] [next link])

  (func (links-sum [l link]) -> i32
    (let ([sum 0])
      (while (not (ref.is_null l))
        (inc! sum (link.value l))
        (set! l (link.next l)))
      sum))

  (links-sum (struct.new link 1 (struct.new link 2 (ref.null link))))
  ```

  A struct's fields are read and set as a layout's are, and an array's
  elements by `(array.get a i)` and `(array.set a i x)`, with
  `array.new`, `array.len`, `array.fill` and `array.copy`; the array's
  type isn't said again, being the array's own. Every such reference is
  an `anyref` too, and `(ref.test point r)` and `(ref.cast point r)`
  find what one is. `(ref.i31 n)` is a small number as a reference.

  - `(struct point3 (sub point) [z f32])` is a kind of `point`: it has
    its fields and then its own, and stands where a `point` is wanted.
    `[name (const i32)]` is a field that is given once and not set.
  - `(ref point)` is the type of a reference that can't be none, where
    `point` alone may be; what `struct.new` makes is one, and
    `(ref.as_non_null r)` asks for one.
  - `(ref null kind)`, of a signature, is a reference to a function of
    that kind: `(call_ref kind (ref.func kind f) x)` calls it with no
    table and nothing checked.
  - `br_on_cast`, `br_on_cast_fail`, `br_on_null` and `br_on_non_null`
    jump on what a reference turns out to be, carrying it as that.
  - A global reference begins as none, or as what is made of constants
    as the module is: `(var home (ref point) (struct.new point 0.0
    0.0))`, `(var doer funcref (ref.func f))`.

  The stack's own libraries use none of this: their memory is the
  module's, taken and given back.
- **Memories.** `(memory scratch 1 16)` defines a memory besides the
  module's own, of pages that begin as zero: its own run of bytes from
  0. The instructions that read and write memory take its name first,
  `(i32.load scratch offset=4 p)`, as do `memory.size`, `memory.grow`
  and `memory.fill`; `(memory.copy to from at-to at-from n)` copies
  between two, 0 being the module's own. `(memory far i64 1)` is one
  whose addresses are i64. The module's own memory, where the stack's
  libraries and a layout's fields are, keeps its i32 addresses.
- **The host's globals, and a start.** `(host-var scale f32 "host"
  "scale")` names a number that the host gives as the module is made,
  and `(host-var name (mut i32) ...)` one that both set; `(expose
  "name" var)` gives the host a global of the module's, as it gives a
  function, a table, a memory or a tag. A `var` may begin as what the
  host gives, added to and multiplied: `(var twice f32 (* scale 2))`.
  `(start f)` has a function run as the module's instance is made.
- **The host's tables and memories.** `(host-table lent funcref 4 8
  "group" "name")` is a table that the host gives, used as one of the
  module's own, and `(host-memory)` says that the module's own memory
  is one the host gives it, as it gives a memory that threads share:
  so a host can put several modules in one memory. `(host-memory name
  1 2 "group" "name")` is another memory of the host's, beside the
  module's own, where the engine has more than one.
- **Vectors.** A vector is 128 bits that an instruction reads as lanes,
  and its type says which: `f32x4` is four floats, and so are `i8x16`,
  `i16x8`, `i32x4`, `i64x2` and `f64x2` what they say. A `v128` is a
  vector whose lanes aren't said. To WebAssembly all of them are
  `v128`; the lanes are schwa's. The operators take vectors as they
  take numbers, and stand for the instruction of the lanes:

  ```scheme
  (func (sum-floats [p i32] [n i32]) -> f32   ; n is a multiple of 4
    (let ([sums (f32x4 0.0)])
      (for (i 0 (/ n 4))
        (set! sums (+ sums (v128.load (+ p (shl i 4))))))
      (+ (f32x4.extract_lane 0 sums) (f32x4.extract_lane 1 sums)
         (f32x4.extract_lane 2 sums) (f32x4.extract_lane 3 sums))))
  ```

  - A number written beside a vector, or where one is wanted, is in
    every lane: `(* v 0.5)`. A number that varies is put there by
    asking, `(* v (f32x4 dt))`, since that is an instruction.
  - `(f32x4 x)` gives a value lanes: a number, in every lane; a `v128`,
    its lanes now said, at no cost; an `i32x4`, its numbers as floats.
    `(f32x4 a b c d)` is a vector of the four. `(v128 x)` forgets the
    lanes, so `(i32x4 (v128 x))` is the same bits read as other lanes.
  - A `v128` takes the lanes of the vector beside it, or of its place.
    Two kinds of lanes don't mix: an `i32x4` where an `f32x4` is wanted
    is refused as the module is built.
  - A compare leaves a mask, a vector of whole numbers that are all
    ones where it held, and not a truth: it is for `v128.bitselect`,
    `v128.any_true`, `i32x4.all_true` and the like, and not for an
    `if`.
  - Every vector instruction of WebAssembly is there by its own name
    too, the relaxed ones among them, and takes any vector: its name
    says what lanes it reads. A lane is written first, and is known as
    the module is built: `(f32x4.extract_lane 2 v)`.
  - What is written for numbers serves vectors as it is. `poly`, the
    series' macro of `ggg/math.schwa`, makes the sine of one angle and
    of four at once from the same lines, and Fireflies works its stars
    out four at a time.

### Constants

What is made of numbers alone is worked out as the module is built
(a constant may be a string too):
`(/ pi 2)` in a body is one constant, and so is a buffer's size, as in
`(buffer recs (* rec-most (size-of rec)))`. Whole numbers stay whole,
and one over another is whole if it goes evenly and a float if not.

`(data name i32 1 2 3)` places numbers in memory as the module starts.
`(data-aside name i32 1 2 3)` keeps them aside instead, in no memory
until `(memory.init name to from n)` puts them there, as often as that
is wanted: the first values of what a program sets back to how it
began. `(data.drop name)` lets them go.

An `if` whose test is known then is the branch it takes, and the other
is never looked at; so it is with a `case` whose index is known, and a
`br_if`. `(static-assert test "message")`, in a function or among a
library's definitions, refuses to build the module unless the test
holds.

### Macros

A macro is patterns and the templates they stand for, written in schwa:

```scheme
(macro (for (i from to) body ...)
  (let ([i i32 from]
        [end i32 to])
    (block out
      (loop top
        (br_if out (i32.ge_s i end))
        body ...
        (set! i (i32.add i 1))
        (br top)))))

(macro cond
  [(cond) (begin)]
  [(cond ['else body ...]) (begin body ...)]
  [(cond [test body ...]) (if test (then body ...))]
  [(cond [test body ...] more ...)
   (if test (then body ...) (else (cond more ...)))])
```

- In a pattern a symbol is a variable; `'else` is the word itself; a
  number or a string is itself; `part ...` takes any number of parts.
  The first rule that fits is used.
- A variable that a template makes is its own: `end`, `out` and `top`
  above can't be mistaken for the user's, nor for another `for`'s. Its
  other words mean what they do in the macro's library.
- A macro may use itself, and a known `if` is how it ends:
  `(macro (power x n) (if (> n 0) (* x (power x (- n 1))) 1))`.
- A word that means nothing in the macro's library is the user's
  variable of that name, for the macro that wants one.

A macro can't yet run code of its own as the module is built. That is
for when schwa builds itself, and its compiler and a module's code are
in one place.

`meta/asm.ss` then assembles the `.wat` text, read by WAT's own rules,
so the text is the module's source of truth. It knows the subset that
schwa prints, and nothing else is needed to build.

`meta/instrs.ss` is WebAssembly's instructions as tables, which the
expander checks operands against and the assembler writes bytes from.
The tests hold the tables to the outside: the vector instructions'
numbers to the list the proposals give (`tests/simd-opcodes.txt`), and
every instruction's operands and result to the engine, which is given a
module that uses each one once (`tests/instrs.ss`). The atomic
instructions' numbers are held to the threads proposal's the same way
(`tests/atomic-opcodes.txt`).

### Schwa in schwa

The compiler is being written again in schwa (`schwa/`), to run as a
program on the command line and, later, inside an app that wants one;
a game has none of it. Chez builds it until it can build itself.

- `schwa/forms.schwa`: what source is once read. A form is the address
  of a record: a symbol (one for each name), a whole number, a float, a
  string, or a pair with the line it was read on.
- `schwa/reader.schwa`: text into forms. A float is read exactly or
  refused: its digits make a number under 2^53, times or over a power
  of ten up to 10^22.
- `schwa/fail.schwa`: a mistake in what is being built is thrown, with
  what is wrong and its file and line. Whoever asked for the work
  catches it: a program says it and returns a status, and an app can
  show it and carry on.

Each piece is held to the Chez one it replaces. The reader reads every
file of schwa in the tree, its own among them, into what Chez's reader
makes of the same file, to the bit of every float
(`tests/programs.sh`).

## Drawing

A drawing procedure writes a 32-byte record: a kind (box, segment,
polygon, glyph), a paint, four coordinates and two more numbers. A
frame is its records in order, and the host draws them in one
instanced call. The shader (`ggg/gfx.wgsl`) makes a rectangle for each
record, covers its pixels by the distance to the record's shape, and
colors them by its paint, a color or a gradient. What doesn't fit a
record (a gradient's stops, a polygon's points) goes to a second
buffer, the extras. Glyphs come from an atlas that the host draws once
per font. The constants the two sides share are defined once, in
`gfx.schwa`, and written into the shader's source.

## Memory

The stack has no garbage collector of its own: what a program takes
of the module's memory, it gives back. That memory is of three kinds.

- **Static**: a buffer, data or a string at a fixed address, laid out
  as the module is built, and only for what the module uses.
- **A frame's**: handed out from a buffer that the next frame takes back
  whole.
- **The heap** (`ggg/heap.schwa`): blocks that are asked for and given
  back as a program runs. A block has no header: whoever frees it says
  its size again, as a vector knows its room. An arena is for many
  blocks that are given back all at once. A vector, a map or a table of
  atoms lives in either: it is told who gives its memory.

Fireflies uses the first two and allocates nothing as it plays; the
heap's code is not in its module.

An app may also have the engine keep structs and arrays for it, which
the engine's collector takes back (see Schwa, above). They are not in
the module's memory, and nothing of the stack's is made of them.

## Where a module runs

A module runs where the engine has everything that it uses, and not
all of WebAssembly is everywhere. As webassembly.org lists them at the
time of writing, Safari, which is every browser on an iPhone, has no
second memory, no memory or table of 64-bit addresses, and no relaxed
vector instructions; it has had threads since 14.1, vectors since 16.4, tail
calls and the collector's types since 18.2, and exceptions as schwa
throws them since 18.4.
Chrome, Firefox, Node and Wasmtime have all of what schwa writes.

So the stack's own libraries keep to what all of them have, and a
feature that isn't everywhere is in a module only if its app asks for
it by name: a second memory by defining one. `tests/portable.sh`
builds the apps and the games and refuses one that holds what Safari
lacks.

[WEBASSEMBLY.md](WEBASSEMBLY.md) is the ledger of it all: every feature
of WebAssembly, how schwa writes it, where it runs, and what is left
out and why. Its rule is that what every engine ships, schwa has; and
`tools/ledger.mjs` compares it with webassembly.org's table as that
changes, so that schwa can keep up.

## Conventions

- Every line of every source file is at most 80 characters;
  `tests/sources.ss` checks it. The WAT a build prints keeps to the same
  width wherever a form can be broken.

## Known gaps

- Text is ASCII only, and from the browser's fonts.
- No clips, turns or images yet; one shader variant draws everything.
- A frame is drawn every time, whether or not anything changed.
- There is one app per module and no windows.
- WebGPU only: a browser without it shows a note and nothing else.
- An import can't rename what it brings, or give it a prefix.
- The browser's host has no files.
- A macro stands for code in a function, not for a definition.
- The compiler in schwa stops at its first mistake, and says only that
  one.
- Only the first thread draws: the GPU and the fonts are its own.
- The heap has one lock, which threads that take many small blocks at
  once will wait on; an arena is the way around it for now. The
  collections (`vec`, `map`, `atoms`, `text`) are one thread's at a
  time.
- A piece of work that throws, or a thread that traps, leaves the pool
  waiting for it.
- The module's own memory has i32 addresses, and so have the stack's
  libraries: a memory of i64 addresses is another memory, for bytes.
  A memory besides the module's own is each thread's own, and none is
  given by the host.
- Of WebAssembly, schwa writes what every engine ships. What it leaves
  out on purpose, and what waits for the engines, is in the ledger,
  `WEBASSEMBLY.md`.
- Schwa's reader is still Chez's, so its numbers, strings and comments
  are written as Scheme's.
