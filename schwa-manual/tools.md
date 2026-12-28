# Building, testing and debugging

How to build, run, test, debug and profile a module, and how mistakes
are reported.

## Commands

```bash
./build                 # apps and games into out/, shaders in WGSL
./build spirv           # the same into out/spirv/, shaders in SPIR-V
./build msl             # the same into out/msl/, shaders in MSL
FOR=wgsl+spirv ./build starlings            # one of them, for both
FOR=wgsl+names ./build starlings            # with its variables' names
FOR=checks ./build starlings                # looks at its memory's use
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

What a module is built for is said after the two files: `wgsl`, `spirv`,
`msl`, or several (`wgsl+spirv`, or two words), and `wasm`, the code
itself, which is always there. Each language's shaders are in a section
of the module named for it, and a host takes the one that its GPU does;
with none said, no shader is written. `(built-for? spirv)` is known as a
module is built ([language.md](language.md), "Constants and macros").

## Read-only queries

Build the tool once from the tree root, then run it from your project
directory. Rebuild after changing compiler sources. The launcher uses
Node and `out/schwa-tool.wasm`. Queries take **no output path**. Keep
using `schwac` for file builds. Its second path is an output it removes
before building.

```sh
./build tool
./schwa-tool check tests/compile/one.schwa --jsonl
./schwa-tool check tests/shade.schwa wgsl+spirv --jsonl
./schwa-tool describe tests/compile/prefixed.schwa s:spot-area --jsonl
./schwa-tool explain tests/compile/one.schwa --byte 171 --jsonl
./schwa-tool explain tests/compile/prefixed.schwa \
  --file tests/compile/lib/shapes.schwa --byte 887 --jsonl
```

Each command builds the root module from scratch. Pass `--lib DIR`
as often as needed, in lookup order. Wasm is always included. Options
are `wgsl`, `spirv`, `msl`, `checks`, `names` and `places`. A combined
set can select different source from either individual build. Check
each set you ship.

- **check** builds, links and encodes in memory, then checks remaining
  CPU definitions. It respects target exclusions and generates reachable
  shaders. Run external shader validators separately. On a failure it
  repeats the build with source tracing and uses that run's results.
- **describe** looks up a visible name in the root module, including
  prefixes and import filters. Inspect `definition`, `signature`, `params`,
  `evaluation`, `mutations`, `invalidation`, `failure` and `constraints`.
  A null unit means no unit is known. `usesPartial` marks root lookups.
  When `effectsPartial` is true, only direct operations are covered.
  For checked functions `checkedEffects` includes calls and reviewed
  bounds. Look at `profile` for an audio entry and `signature` for
  owner restrictions. Traps and termination remain separate.
  `exampleKind` distinguishes tested
  expressions, checked uses and source declarations. An example may need
  `exampleContext` or be absent for a contextual instruction. Queries
  never execute user code.
- **explain** picks the smallest source form containing `--byte N` in
  the root or a loaded dependency given by `--file`. Byte 171 in
  `one.schwa` selects `42`. The four-byte function body includes local
  declarations and the final `end`, with `i32.const` at offset one. A fused
  expression has no separate byte cost. `instructions` lists attributed
  Wasm operations with body-relative `instructionOffsets`. `functionBytes`
  excludes the body length prefix. A source-only form has no expression
  type. `contextRange` identifies an enclosing expression when needed.
  One source form may expand more than once. The tool prefers a linked
  expansion and shows its call stack.

`facts` records local presence on entry, its origins and whether the
expression used or invalidated it. `guards` gives the origins of used
facts. `choice.arm` is zero-based. For an `if`, zero selects the true
arm. A folded ordinary arm can be erased and still have a type. A
skipped static arm has none. An unlinked CPU function has no encoded
size. `arithmetic` distinguishes literal and machine operations.
`literal` is text so a 64-bit integer survives JSON.

### Reading a reply

Each line is a JSON object with `v` equal to 1. `--jsonl` is the default.
A successful check emits just a `summary`. The other queries add a
`description` or `explanation`. A `diagnostic` carries a code, severity,
message, file, range, related locations, expansion steps and edits.
Type mismatches can include `expected` and `actual`. A macro's call and
definition have separate locations. A location can be unavailable for
a module-wide error.

All ranges are half-open UTF-8 **byte** offsets into the original file.
Preserve CRLF. The last line gives `success`, `errors`, `truncated`,
`cancelled`, `targets` and `sources`. Truncation means the compiler hit
the 20-error limit. Each source revision is the SHA-256 digest of the
loaded bytes. Discard stale replies if any input has changed. A spelling
edit requires one error, one local candidate and a successful clean
recheck with the replacement in memory. The tool applies no edits.

Exit status is 0 on success, 1 for a source error, invisible name or
missing form, and 2 for invalid arguments, cancellation or tool failure.
For an editor worker, import `request` from
[the Node host](../tools/schwa-tool.mjs). It returns `{status, records}`.
A synchronous callback can read a shared cancellation flag during
expansion. The next request starts with a new instance.

```js
const reply = request(['check', file], () => Atomics.load(stop, 0) !== 0)
```

The [language card](language-card.md) and `describe` share descriptions.
Run `node tests/language-card.mjs` to test the examples. After reviewing
a language change, update the descriptions and run the same command
with `--write` to regenerate the card.

## Checking a prefix

The `(checked)` module header selects the
[checked subset](language.md#checked-prefix-pilot).
`schwa-tool check` validates the module in its declared mode.
The separate `checks` build option instruments memory use for debugging.

```sh
./build tool
./schwa-tool check examples/prefix-sum.schwa --jsonl
./schwa-tool describe examples/prefix-sum.schwa total --jsonl
./schwa-tool explain examples/prefix-sum.schwa --byte 130 --jsonl
./schwa-tool explain tests/fixtures/checked-walk.schwa --byte 169 --jsonl
node tools/run.mjs out/schwac.wasm examples/prefix-sum.schwa out/sum.wasm
```

The summary includes `checked` and, for a checked module, `hostContract`.
Byte 130 selects `(slice-prefix words n)` in the client. Its `view`
records the root `words` and the captured count. Its `guards` list
contains one unsigned check, `n <=u 4096`. The caller is 49 bytes.
For the equivalent local loop in the fixture, byte 169 selects `(^ p)`.
Its `access` reports `i32.load offset=16` with zero item guards.
The loop establishes `i <u n` on each iteration.

For an imported function, `checkedEffects` describes the implementation.
`publishedEffects` is the client's contract. `effectSource` is
`declared` or `inferred`. Here both lists contain `read`. An explicit
bound can be wider. The library has no ambient access to client
globals and cannot retain a slice, recorded as `ambientAccess` and
`sliceEscape` both set to `none`. Inspect `params` for each permission.

Library functions can also read or write their own private numeric
globals. Those effects appear in the same lists. For a
[drawing scope](language.md#drawing-scopes), inspect the public
macro pattern and the effects of a concrete use.

```sh
./schwa-tool describe examples/drawing.schwa with-world --jsonl
./schwa-tool describe examples/drawing.schwa draw --jsonl
```

For [opaque records](language.md#opaque-records), try

```sh
./schwa-tool describe examples/point.schwa point --jsonl
./schwa-tool describe examples/point.schwa make-point --jsonl
./schwa-tool describe examples/point.schwa read-x --jsonl
```

The layout has `opaque` set to true. Descriptions of checked imports
omit private source, layout size, existential slots and concrete
implementations. When a library exports operations but keeps the
type name private, `(@ ...)`, `(@mut ...)` and `(@own ...)` show the
permission. The dots are display text. Let the compiler infer the type
from the constructor. The defining library identifies the origin
through a prefix or re-export. Look at `typeLibrary` on
parameters and `resultLibrary` on an owned result. A parameter's
`mode` is `shared`, `exclusive` or `consume`. A loan has `loanEscape`
set to `none` on the function. The constructor returns ownership
(`resultMode` is `own`). Its call permits `alloc write`. The layout
and the constructor both report `structuralRelease` as true. Their
separate `cleanupEffects` of `write release` apply where the owner is
freed. A release that follows child links also requires `read`.

Compare an owner that requires explicit settlement.

```sh
./schwa-tool describe examples/delivery.schwa connection --jsonl
./schwa-tool describe examples/delivery.schwa open-connection --jsonl
./schwa-tool describe examples/delivery.schwa finish! --jsonl
```

Here `structuralRelease` is false on the type and constructor.
`cleanupEffects` is absent because there is no legal `free!` action.
The client can use `finish!`, whose parameter mode is `consume` and
whose `publishedEffects` are `read write release`. Neither the private
field nor the underlying handle type appears in the contract.

To follow an ownership transfer across libraries, run
`./schwa-tool describe examples/parcel.schwa enclose --jsonl`.
The first parameter consumes a connection. Its `typeLibrary` is
`(examples lib connections)`. The returned owner has `resultLibrary`
`(examples lib parcels)`. Its `structuralRelease` is false because
the child needs explicit settlement. Describe `send!` for the parcel's
consuming operation.

For a function that [borrows slices](language.md#borrowing-slices),
`describe` lists one parameter per source argument. Its `type` retains
the full slice type, `mode` is `shared` or `exclusive`, and `unit` is
`elements`. The Wasm count parameter is private. Inside the function,
`explain` names the parameter as the root. A dynamic root has `null`
for `elements` and a symbolic length such as `len(xs)`. Select the
whole `set!` to see `write` permission and the encoder's `store`
operation, byte offset and width. A conflicting loan gives `S6001`.

For [frame regions](language.md#frame-regions), try `describe` on
`with-frame`, `frame-zeroed` and `new`. Select a read through a fresh
slice in `explain` to see the captured count and both allocation
checks. `frame-zeroed` as the root identifies private storage.
An invalid region or escaping record gives `S6002`. A request above
capacity traps at run time, even for a literal count.

For [linear values](language.md#linear-values-and-cleanup), run
`./schwa-tool describe examples/linear.schwa redeem! --jsonl`.
The parameter modes are `exclusive` for the account and `consume`
for the voucher. A shared record parameter has mode `shared`.
In `examples/linear-borrows.schwa`, compare `subtotal`, `charge!` and
`finish!`. Each takes an order as its first argument. The modes are
`shared`, `exclusive` and `consume`. The types are `(borrow order)`,
`(mut order)` and `order`, all passed as one integer.
Describing `voucher` gives `linear` set to true. An invalid transfer
reports `S6005`. Inspect `with-owned` for heap cleanup and
`with-cleanup` for a user-defined consumer.

For [owned fields](language.md#owned-fields), run
`./schwa-tool describe examples/composite.schwa segment.end --jsonl`.
Here `storageType` is `(@own? point)`, `projection` is `borrow` and
`returns` is `(@? point)` for a shared receiver. Use `if-some` to
borrow the child. The field occupies four bytes at offset four.

For [linear fields](language.md#linear-fields-and-split-owned), run
`./schwa-tool describe examples/linear-fields.schwa connection.auth --jsonl`.
The field stores a `ticket` and lends a `(borrow ticket)` through a
shared connection. Describe `http` to see `linearField` identify
`connection.auth` as an obligation that prevents structural release.
Describe `split-owned` for a tested example of consuming the record.

For [existential records](language.md#checked-existential-records),
run `./schwa-tool describe examples/streams.schwa stream.turn --jsonl`.
The result includes `slot`, `offsetBytes` and the slot's `checkedEffects`
upper bound. Describing `stream` gives `existential` set to true.
Inspect `pack`, `unpack`, `unpack-owned` and `call` for executable
examples. `S6006` covers invalid declarations, sealed fields and mixed
openings. `S6005` covers unspent or already consumed receivers.

In [jobs](../examples/jobs.schwa), `describe` reports
`structuralRelease` as false on `job` and `consumesReceiver` as true
on `job.finish`. Call it inside `unpack-owned`. With a size word and
only borrowing slots, `structuralRelease` is true and `cleanupEffects`
includes `read` for the concrete size.

In [the frame example](../examples/borrowed-predicate.schwa), both
`predicate` and `threshold` report `borrowOnly` as true. They permit
shared loans only. There is no cleanup contract. An imported opaque
type publishes the same restriction while hiding the slots and size.

For [checked vectors](language.md#checked-vectors), try `describe`
on `vec-of`, `with-view!` and `vec-try-reserve!`. Inside a view of
`v`, use `explain` on a `slice-at` read or store. The root has
`storage` set to `vector` and `capturedLength` reads `vec-count(v)`.
This is the count at view entry. An attempted append through an
alias during the loan gives `S6001` at the append.

For the shared whole-vector example in the guide, select the read.
`explain` shows `(<u i (vec-count v))` as the origin of the reused
fact and zero item guards. If a checked module defines a function
or macro named after a checked operation, `check` and `describe`
point to the conflicting declaration name (`S4000`).

For [subviews and indexed reads](language.md#subviews-and-indexed-reads)
try the following queries.

```sh
./schwa-tool describe examples/slices.schwa slice-sub --jsonl
./schwa-tool explain examples/slices.schwa --byte 91 --jsonl
./schwa-tool explain examples/slices.schwa --byte 206 --jsonl
./schwa-tool explain examples/slices.schwa --byte 369 --jsonl
```

Byte 91 selects a required read. Its `guards` entry says `trap` in
`onFailure`. Byte 206 selects the successful optional read, whose
miss yields `none`. Byte 369 shows both ordered subview guards and
zero item guards. On the constructor itself (byte 300), `view` reports
the root, captured length and starts relative to each parent. A lookup
also records its index, optionality and known or dynamic outcome.
The labels use the original expressions even when a local has since
changed. The proof refers to the captured values.

For a [proved lookup](language.md#index-proofs-and-no-checks), the
bounds fact has `reused: true` and `origins` lists the tests or earlier
lookups that justified the read. `access.explicitChecks` lists the
source tests separately. They still execute. The lookup contributes
zero item guards. An untested dynamic optional has outcome `deferred`.
Each match reports its own cost at the read.

`S4002` points at an implicit guard or opaque call that would remain
inside `no-checks`. When another view has a proof for the same index,
`related` locates that proof and `required` gives the missing bound.
`repairs` describes how to skip missing pairs or keep the original
failure behavior. These differ on short inputs, so `edits` is empty.

For [static rows](language.md#static-rows-and-field-offsets), `S5001`
marks an invalid field or row. A missing field points at the entire
row. `S5002` marks a checked buffer that cannot start zeroed. When
there is a layout, `related` identifies its definition, including in
another file. `describe` also accepts `offset-of`.

For [sealed sums](language.md#sealed-sums), `S5003` reports an invalid
seal, an unrepresentable tag or access to a private tag. Check the root
field, direct subtypes and tag numbers. Put the declaration before
storage and offset queries. Use `case-is` to read a variant. Supplying
its tag in a row gives `S5001`. A zeroed buffer gives `S5002`.

For [handles and callbacks](language.md#handles-and-checked-callbacks),
`describe` distinguishes a `handle` with representation `i32` from a
transparent `alias`. A callback constant shows its declared signature.
Use `describe` on `function`, `wrap` or `unwrap` in a checked module
for executable examples. `S5004` marks invalid declarations, illegal
conversions, literal indices and operations such as arithmetic on a
handle. For a mismatched argument, check the reported expected and
actual types. An invalid initializer inside a row gives `S5001`.

For [effects](language.md#checked-effects-and-audio-profiles), try
`./schwa-tool describe examples/tone.schwa render --jsonl`.
The profile is `audio`
and the only inferred effect is `read`. Follow the call path in an
`S6003` error to the prohibited operation or the declaration that
permits it. Verify host behavior before narrowing a contract.

Run `./build repl` and then `node tools/repl.mjs '(checked)'` to use the
same subset at the terminal. Try `:load (examples prefix-sum)`, `(sum 0)`
and `(sum -1)`. A session can load a module of the same mode only. The
Chez session accepts checked statements with `--chez` and has no
`:load` or `:in` commands. Both sessions accept imports at startup
and as statements. For example, start with
`node tools/repl.mjs '(checked)' '(import (examples lib words))'`,
then enter `(buffer words i32 4)` and `(total words)`.
Add `'(profile render audio)'` after `'(checked)'` to check
`render` as soon as it is defined. A complete file must define its
profile entries. Edits recheck callers even when parameter and result
types are unchanged. Failed edits leave earlier definitions and
profiles in force.

Checked sessions use unshared memory without the ordinary
execution interrupt word. Both session engines restore the empty
frame mark after a trap before accepting the next statement. They
keep earlier buffer writes. A standalone checked host should discard
a trapped instance unless it implements reviewed recovery.

## A project in a folder of its own

`(film cut)` is the file `film/cut.schwa` in the folder that schwac is
run in, or else in the first folder that `--lib FOLDER` names: any
number of them, anywhere among its arguments, looked in in order. Every
build loads `(meta prelude)`, schwa's own macros, and so the folder of
schwa's sources is one of them; a missing library is said with every
folder looked in:

```bash
cd ~/film               # film/main.schwa begins (module (film main) ...)
node ~/ggg/tools/run.mjs ~/ggg/out/schwac.wasm --lib ~/ggg \
  film/main.schwa out/main.wasm
```

Keep `meta/checked-runtime.schwa` alongside `meta/prelude.schwa` in
the trusted compiler sources. A checked build loads the private
runtime when it encounters `with-frame`, `vec` or a macro definition
that could generate them. Checked sessions load it at startup for future
edits. No user import is needed.

A file's header says where it is, in one of those folders. The compiler
that Chez runs has no `--lib`: it builds the tree, from its root.

**To check every file of a folder**, run `node ~/ggg/tools/check.mjs` in
it, or name files and folders after it. It writes no module. It says what
is wrong with every module and every library, one that nothing imports
too, and each mistake once. So it shows which programs a change of a
library has broken. Its status is 1 if there is a mistake. A project of
200 files takes some seconds. `--lib` is as for schwac, and `wgsl` is
said where there are shaders. Of one file, `schwac --check f.schwa` does
the same.

**A build that fails takes the module there away**, so that nothing runs
what it was. With `keep` after the two files, or with a `+` among the
other words, the old module stays until the new one is made, and the new
one takes its place at once.

## A program, made a binary

`./build program f.schwa` makes `out/f-program`: the module written as C
by wabt's `wasm2c`, and compiled with `host/c/program.c` into a binary
with no engine in it, threads and all. After the file, `--native` builds
it for this machine's processor, `--static` needs no library where it
runs, `--bounds` checks the memory's bounds in its code, for a machine
that gives a program fewer than 8 GB of addresses, `--strip` leaves the
functions' names out, and `--debug` writes no function out in another,
so that a trap names every one. A trap says what it was and the
functions it was in, the innermost first, here as under Node, and the
program ends with 70. `out/schwac-native --version` says the commit that
the compiler was built at. host/README.md says the rest.

## Debugging and profiling

**To debug a module, build it with `names`.** A module says its
functions' names always, so an error's trace reads as the source does.
It leaves out its variables' names, which nothing that runs reads: they
were 1 to 12 bytes in a hundred of an app, and 23 of the compiler. A
debugger then shows a function's variables by their numbers. `names`
among what it is built for keeps them, `FOR=wgsl+names ./build
starlings` or `names` after the two files of `tools/run.mjs`; and
`names` after the module's name does the same of the compiler that Chez
runs (`scheme --script meta/build.ss apps/starlings.schwa starlings
names`).

`names` keeps those of the variables that are left: a variable that the
compiler took out ([fast-cpu.md](fast-cpu.md)) is not there to be shown.

**To find what a module does wrong with its memory, build it with
`checks`.** It then looks at its heap and its frame as it runs, and stops
in a function that is named for the mistake; every runner says that name
first, and then who called it ([memory.md](memory.md), "Memory with
checks"). `(built-for? checks)` is true in it. Use it for tests, and when
a value is wrong and you don't know why. A plain build has not a byte of
it.

```bash
FOR=wgsl+checks ./build fireflies      # an app; FOR=checks is the same
./build program f.schwa --checks       # a program
node tools/run.mjs out/schwac.wasm f.schwa out/f.wasm wasm+checks
scheme --script meta/build.ss f.schwa NAME checks
```

The compiler built so takes 1.4 times as long, and half as much memory
again. A program that takes and frees many big blocks is slower still. A
module with a small `(shared-memory N)` may need a bigger N. `./build
test` runs most of its modules both ways. Checks are refused for what is
measured or shipped (`demo`, `bench`, `measure`), and with `--strip`,
since the names say the mistake.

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

## A session at the terminal

`node tools/repl.mjs` starts a session: it builds and runs what you type,
one statement at a time. When you define a function again, everything that
calls it calls the new one from then on. A few commands begin with a
colon:

- `:child (ggg text)` begins a session below this one, with the
  libraries that are named.
- `:use 1` types for session 1 from now on.
- `:end 1` ends session 1.
- `:load (games tailwind)` loads a program's files as the session's own.
- `:in (games tailwind field) statement ...` runs statements inside one
  of the loaded libraries.

**Sessions below others.** A session below another has a memory of its
own. It can use every name of the sessions above it, and none of a
session beside it. When you define something again, the sessions below
get the new one. If something they built from it no longer builds, the
new definition is refused.

A name that a session defines means the same in every session below it,
so none of those can define it again. There are two exceptions:

- A session can give a hook a body of its own with `impl`. That body is
  used in the session and in those below it.
- A name that a session only imports can be defined, or imported as
  something else, in a session below it.

README.md ("A session") says how this works, and `tests/tree.schwa` tests
it.

**Loading files.** `:load` takes a program's file, and with it the
libraries whose names begin as the program's does. When you load them
again, what changed is defined again, and what didn't change keeps its
state (`tests/load.mjs`). `:in` can use all the names of a library, those
that it doesn't export too. What you define with it lasts until the file
is loaded again.

Two programs can be loaded in two sessions side by side. Each session has
the shaders that it can reach through its imports, and no others
(`tests/side.mjs`).

`:load (ggg ui controls)` loads a library that every session has. It is
loaded again for all of them at once, or refused if anything in one of
them no longer builds with it.

The desktop in a browser is such a tree of sessions, with a window for
each (`host/web/desktop.html`; README.md, "A desktop").

**Stopping.** In the self-hosted terminal, Control-G, Escape or
Control-C can [cancel expansion](language.md#expansion-limits) and
keep the previous definitions. Once the code runs, Control-C stops it
and the session goes on. Control-C again stops it at once
([memory.md](memory.md), "Stopping from outside").

## What the tree needs

Node 26 is needed, and Chez Scheme to build the compiler the first
time. Every source line is at most 80 columns: comments, tests, scripts
and Markdown too.

## Tests

Tests are definitions in a module. Build it as any other, and run them
with `node tools/test.mjs out/f.wasm`, whose status is 1 if one fails:

```scheme
(test strings
  (check (= (str-len "jar") 3))
  (check-near (sin 0.5) 0.479 0.001))
(test-trap past-the-end (drop (i32.load ((@ i32) -4))))
```

A module in the folder `tests/`, `(module (tests strings) ...)`, may
`(import (internals library))` for names that aren't exported, besides
those that are; no other module may. `library` may be a module's top file
too, which nothing else imports: a program's own functions are tested so.
What counts is the name, which begins with `tests`: a study that looks
into a library may be such a module with an `(impl (main) ...)`, run by
`tools/run.mjs` with its arguments.

A test's host is Node's: files are
real, so a test may read its data from one, and what it logs is seen. A
check that fails says its line and form, and of a comparison of two
numbers what they were: `FAIL strings: line 141: (= (str-len "jar") 4)
does not hold of 3 and 4`. A `check-near` that fails says the value, and
how far it is from what it should be, below 0 where it is too small:
`(check-near (level) 25.5 1.5): 23.1 is -2.4 from 25.5`. Of a check that
calls a function of yours, such as `(near? x 25.5)`, it can't say what x
was: compare in the check itself. A check that fails ends the test, and
so stands in the test
itself: in a function that a test calls it is refused, and such a
function returns a truth, which the test checks. A test that takes over a
second is said with its time, and with `--times` after the module each
is, the slowest first. Each test begins with
the frame's memory as the first does: what one took and didn't give back
is taken back for it. The numbers are left in three globals of a module
that has tests, `check:a`, `check:b` and `check:type`, which
`tools/test.mjs` reads, as it does `check:frame` and `check:frame-from`,
of `ggg/base.schwa`. What is exposed by a name that begins with `check:`
is given to the host only by a module that has tests, and uses it.

## Mistakes

- A mistake is said with its file, the line of the form it is in, and
  the two forms around it. Both compilers say it in the same words.
- The compiler in schwa goes on after a mistake, and says up to 20, in
  the order they are in: a library's before those of the files that
  import it. A definition with a mistake is left out (of a function with
  one in its body, the body), and the next is built. A mistake that only
  follows from one said is not said: one in a definition that names what
  was left out (a call of a function whose head was wrong, a layout's
  field), or an inline function's again where another function has it
  written out. It writes no module then, and its status is 1. The
  compiler that Chez runs stops at the first.

**A name that is not defined** is said with where it is, or with what was
probably meant:

```
clamp is not defined: (ggg math) exports it
thing-cuont is not defined: the nearest name is thing-count
clamp is not defined: the nearest name is m:clamp
cut-far is not defined: (film cut) has it, and doesn't export it
meters is not a type: it is defined further down, on line 12
mod is not defined: schwa has rem, for whole numbers
```

The compiler looks in the libraries that are loaded and in the files
beside them, and names only what can stand there and what the file may
import. A near name is one slip away: a letter more, less or other, or
two swapped; a plural or a singular; the same name with other capitals or
marks (`- _ ! ? *`). Of three names that are equally near it says none.
No suggestion doesn't mean that there is no such thing: search for it.
Fields are found only for the layouts of loaded libraries. A library that
is named may still make a circle through a third file. None of this costs
a build that has no mistake.

In a session, a library that has a mistake can be mended and imported
again: what the first try had set is taken back.

A bracket that is wrong is said with its column and the bracket that
it closes: `a ] at column 8 closes the ( at column 4`. Of a list that
never ends, the first line after it that begins at or left of its
column is named, as the place where it should probably have ended. Of a
`)` too many the place is a guess, and the message says what it is made
by: which list ends where, though the line after it is indented as a part
of it.
