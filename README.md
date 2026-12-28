# ggg

**[The demos](https://paveluv.github.io/ggg/demo/)**, in a browser with
WebGPU.

ggg is a framework for UI apps and games on WebAssembly. Every function of
a module is written in **schwa**: WebAssembly's text format with names,
types, constants, macros and libraries. A module's code is not compiled
from C or Rust. The compiler turns schwa straight into a `.wasm` file.

All drawing is done on the GPU. A frame of 2D drawing is a list of
records, and one shader draws them all. The idea comes from Schevana,
an earlier project: a desktop in one window, written in Chez Scheme.
An app can add shaders of its own, also written in schwa. The first
game, Fireflies, is ported from Schevana.

## ggg and schwa

This repository holds two projects, with two names.

- **ggg** is the framework: the hosts, which run a module in a browser,
  in a window or as a command-line program (`host/`), and the standard
  library (`ggg/`), with memory, text, math, drawing and the GPU,
  sound, widgets, files, threads, the network and more. The apps and
  games here are built on it.
- **schwa** is the language, and it has two compilers. schwac is
  written in schwa (`schwa/`) and builds itself, the apps and the
  games. The older compiler, written in Chez Scheme (`meta/`) and
  called the Chez compiler below, builds schwac whenever schwac's
  sources change; `./build` does this for you. The tests hold the two
  to the same output: a file compiles to the same bytes with both,
  unless it uses something only schwac has, such as shaders or
  interruptible code. Nothing in a `.schwa` file depends on Chez:
  macros are patterns and templates written in schwa, and the compiler
  works out constants itself.

[Schwa’s mission](MISSION.md) explains how zero overhead and safety by
construction guide language and compiler decisions.

Schwa doesn't depend on ggg: you can write any WebAssembly module in
it, with or without ggg's libraries, and one day it may move to a
repository of its own. Today schwac, as a schwa program, is written
with a few of ggg's lowest libraries (`heap`, `base`, `vec`, `text`
and some others), and runs on one of ggg's hosts: `tools/run.mjs`
under Node, or `host/c/program.c` in `out/schwac-native`. A separate
repository would need those too.

## Running

To build, you need Chez Scheme 10 and Node 26. To run, you need one of
three things: a browser, Node, or a native program in C with no
JavaScript in it. Some ways to build and run need no Node: see
"Without Node" at the end of "To build".

### To build

The compiler is written in schwa (`schwa/`). It is built into a
WebAssembly module, `out/schwac.wasm`, as an app is. Chez builds that
module the first time, and again whenever its sources (in `schwa/`,
`ggg/` or `meta/`) change. Node runs it. A module needs an engine to
run in, and `./build` runs the compiler under Node to build every app
and game. The tests and command-line programs run under Node too. So
you need Node even though nothing that is built is JavaScript.

Node's engine must support the WebAssembly that the compiler and the
tests use. Node 26 does. Node 20, which is what apt installs on
Debian 13, doesn't: it has no `try_table`.

On Debian 13, apt's Chez is version 10, so install it with apt (on
another Debian or Ubuntu, check that apt's Chez is 10). Install Node 26
from NodeSource. Their script adds their repository to apt, so that
`apt install nodejs` installs their Node 26 and not Debian's Node 20.

```bash
sudo apt install chezscheme curl
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt install nodejs
```

Or download Node 26 from `https://nodejs.org/dist/latest-v26.x/`,
unpack it anywhere, and put its `bin` folder first in your PATH. On a
Mac, run `brew install chezscheme node`. Homebrew names Chez `chez`,
and the tree calls it `scheme`, so `./build` makes a link of that name
in `out/bin/` for itself. All of this was tried on Linux, and on a Mac
on 2026-12-09.

Check that `node --version` says 26 or later. Then:

```bash
./build                      # the apps and the games, into out/
./build wat fireflies        # one of them as text too: out/fireflies.wat
```

`./build` builds the compiler if it needs to, and then every app
(`apps/`) and game (`games/`) into `out/NAME.wasm`, with its shaders in
WGSL, for a browser. `./build NAME` builds one of them. `./build wat
NAME` builds one with the Chez compiler, which also writes it as
text. That compiler writes no shaders, so the `out/NAME.wasm` it leaves
is refused by a host if it draws: run `./build NAME` again before you
run it.

To make an app of your own, put its top file in `apps/`, build it with
`./build NAME`, and open it with `?app=NAME`. This is a whole app,
`apps/hello.schwa`; its header must name its path:

```scheme
(module (apps hello)
  (import (ggg base) (ggg gfx) (ggg shell)))

(impl (app-draw [w f32] [h f32])
  (fill-circle (/ w 2.0) (/ h 2.0) 60.0 (rgb #xffc857)))
```

`./build NAME` looks only in `apps/` and `games/`. To compile any other
file, such as a program or a test, run schwac yourself:
`node tools/run.mjs out/schwac.wasm FILE out/NAME.wasm wgsl`. The
[schwa manual](schwa-manual/README.md) says how to write schwa.

For [read-only queries](schwa-manual/tools.md#read-only-queries), run
`./build tool` once, then `./schwa-tool check FILE --jsonl`. Use
`describe FILE NAME` for a definition and `explain FILE --byte N` for
the compiler's decisions at a UTF-8 byte offset. The
[language card](schwa-manual/language-card.md) gives tested examples.

The [checked subset](schwa-manual/language.md#checked-prefix-pilot)
supports bounded read-only access to private `i32` buffers. Try the
[prefix sum](examples/prefix-sum.schwa) and
[indexed reads and windows](examples/slices.schwa), then
[inspect the guards and loads](schwa-manual/tools.md#checking-a-prefix).
Use [`no-checks`](schwa-manual/language.md#index-proofs-and-no-checks)
to make a new implicit guard in a hot loop a build error.

The compiler's module is not kept in the repository: Chez builds it
wherever the tree is built. `./build schwac-native` also makes the
compiler a native binary, `out/schwac-native`, which runs with no
engine. wabt's `wasm2c` turns the module into C, and a C compiler
compiles that with the host of command-line programs
(`host/c/program.c`) into one file of about 760 kilobytes. This needs
wabt 1.0.37 or later (Debian 13 has 1.0.36): the build uses the one
unpacked in `host/c/unpacked/wabt` if there is one, and says how to get
it if it is missing. The build then checks that the binary builds the
compiler to the same bytes as `out/schwac.wasm`. The binary builds the
compiler in about 40 ms, against about 90 ms under Node; a small app
such as Fireflies takes 4 ms, against 36 ms, most of which is Node
starting.
`out/schwac-native --version` prints the commit it was built at, so you
can see when it is older than its sources. Nothing in the tree uses it:
`./build` runs the module under Node.

**Without Node.** These `./build` commands run the compiler's module
under Node, and so need it: `./build` alone or with an app's name,
`test`, `spirv`, `msl`, `program`, `native`, `native-metal`, `demo`,
`repl`, `bench` and `measure`. The others don't use Node: `wat`,
`schwac-native`, `wasm2c`, and those that build the hosts in C (`host`,
`host-vulkan`, `host-metal`, `host-vulkan-ahead`). Without Node you can:

- Compile a file with the Chez compiler alone. `scheme --script
  meta/build.ss FILE [NAME]` writes `out/NAME.wat` and `out/NAME.wasm`.
  It writes no shaders, so a module that it builds can't draw.
- Build `out/schwac-native` and compile with it, shaders and all. The
  word after the two files names the shader languages: `wgsl`, `spirv`
  or `msl`, or several joined by `+`. With none, no shader is written.
  A module for `out/ggg-vulkan` goes in `out/spirv/`, one for
  `out/ggg-metal` in `out/msl/`.

  ```bash
  out/schwac-native apps/sand.schwa out/sand.wasm wgsl
  ```

- Run what you built in a browser, or in a host in C (`out/ggg`,
  `out/ggg-vulkan`, `out/ggg-metal`). A command-line program made by
  `./build program` runs with no Node, though `./build program` uses
  Node to compile it.

### To run in a browser

You need a browser with WebGPU (Chrome, Edge, Firefox, Safari 26) and
any server of static files at the tree's root. With the apps built:

```bash
python3 -m http.server 8417
```

Then open `http://localhost:8417/host/web/`. The page opens on the
directory of the demos, which is an app itself (`apps/demos.schwa`).
Click a card, or choose one with the up and down arrows and press
Return, to open that demo. The browser's Back button returns to the
directory. `?app=name` opens a module directly, and each `&arg=` adds
an argument that it is run with (`?app=tailwind&arg=easy`).

An app that runs threads needs a page that is cross-origin isolated.
A server makes it so with two headers (COOP and COEP). Where the
server doesn't send them, as `python3 -m http.server` and GitHub Pages
don't, the page has a service worker add them, and reloads itself
(`host/isolate.js`). The same worker asks the server about each file on
every load, so a page never runs one of today's files with another kept
from yesterday. A plain server doesn't say how long a file may be kept,
so the browser guesses, and may keep it for hours.

`host/web/desktop.html` is a desktop: apps opened in windows side by
side, each compiled from its source as it opens (A desktop, below). It
needs `./build core` first, and Chromium: it is tried in no other
browser yet: `http://localhost:8417/host/web/desktop.html`, served as
above.

### To run in a window, with no browser

You need Node, three npm packages that give it a window, the GPU and
font glyphs, and a Vulkan driver: Mesa's, if your GPU maker's driver
isn't installed. With the apps built:

```bash
sudo apt install libvulkan1 mesa-vulkan-drivers
(cd host/node-sdl && npm install)
node host/node-sdl/run.mjs
```

Run the second line once. It fetches the packages, with SDL and Dawn
already built, into `host/node-sdl/node_modules`: about 90 megabytes.
The third line opens the directory of the demos in a window. A name
after it opens that module directly:

```bash
node host/node-sdl/run.mjs tailwind
```

In the window, Alt and the left arrow work as the browser's Back
button, and F11 makes the window fill the screen. An app is as large in
the window as in a page, by the desktop's scale, and you hear it from
the start. On a Mac the packages are the same, and Metal takes the
place of the Vulkan driver. It was tried there too.
[host/README.md](host/README.md) has the rest: the options, what was
and wasn't tested, and the other ways to run a module.

### To run with no JavaScript

`out/ggg` is a native program in C. wasmtime runs the module, SDL3
provides the window and the sound device, and Dawn the GPU. It runs
all the demos, including the console with its compiler. You need gcc,
g++, pkg-config, SDL3, FreeType, fontconfig and libpng from apt, and
wasmtime's library for C and Dawn unpacked where
[host/README.md](host/README.md) says:

```bash
./build host
out/ggg tailwind
```

The same program can also be built on Vulkan directly. It has no
shader compiler in it: about 200 kilobytes, where `out/ggg` is 18
megabytes. It also needs Vulkan's headers (`libvulkan-dev`). schwac
writes a module's shaders in SPIR-V for it, as it writes them in WGSL
for a browser. It runs all the demos, including the console and what
its session draws:

```bash
./build spirv
./build host-vulkan
out/ggg-vulkan tailwind
```

On a Mac it is also built on Metal directly, with nothing between the
program and the GPU. The compiler writes the shaders in Metal's
language, MSL, and Metal compiles them when the module starts:

```bash
./build msl
./build host-metal
out/ggg-metal tailwind
```

`out/ggg` and `out/ggg-vulkan` run on a Mac too, `out/ggg-vulkan` by
way of MoltenVK. An app's code can also be compiled ahead of time, into
one program with no engine in it (`./build native sand`): host/README.md
says how, and what doesn't run that way.

A command-line program can be a native binary with no engine, too.
`./build program FILE` turns its module into C with wabt's `wasm2c`,
and compiles that with `host/c/program.c` into `out/NAME-program`:

```bash
./build program tests/streams.schwa --native
echo hello | out/streams-program cat
```

Options after the file:

- `--native`: compile for this machine's processor
  (`-march=native`). The binary may not run on another.
- `--static`: link statically, so that the binary needs no libraries
  where it runs. It is linked with musl where `musl-gcc` is installed.
- `--bounds`: check memory bounds in the code, for a machine that gives
  a program fewer than 8 GB of addresses.
- `--strip`: leave out the names of the functions, which a trap
  reports.
- `--debug`: inline no function and keep every call's frame, so that a
  trap names every function.

The binary can do what a program does under Node. It reads its
arguments, and its standard input as a stream. It reads and writes
whole files, lists folders, and opens, writes, appends to and closes
files (`ggg/file.schwa`). It can tell why a call failed, run threads
(`ggg/thread.schwa`, `ggg/pool.schwa`), and open network connections.
It has no window, GPU or sound (`./build native-metal FILE` makes a
binary that has the GPU, on a Mac). A trap prints what it was and the
functions it was in, and the program exits with status 70. You need
wabt 1.0.37 or later and a C compiler. A program with threads also
needs the patched `wasm2c` that `./build wasm2c` makes.
host/README.md has the details.

### The demos

A page opens a demo by its name, `?app=name`. In a window, give the
name alone: `node host/node-sdl/run.mjs name`. The demos are
`console`, `fireflies`, `tailwind`, `galaxy`, `starlings`, `sand`,
`beeps`, `widgets`, `fetch` and `monitor`, and "The tree" below says in a line
what each is. [DEMOS.md](DEMOS.md) describes each in full: what it
does, its keys, and the checks of those that are manual tests.

### Tests and tools

To build and run every test:

```bash
./build test                 # the sources' rules, schwa, and ggg's library
```

Some tests make their input with the machine's tools: `tests/certs.mjs`
makes its certificates with OpenSSL, and `tests/mp3.mjs` makes its MP3s
with ffmpeg and its LAME encoder (`sudo apt install ffmpeg`, or `brew
install ffmpeg`). The tests of a page run in `chromium`, and the tests of the
other hosts need what each host needs (host/README.md). Where those are
missing, the suite skips their tests and says so.

A test is a function in a module of tests, written in schwa and run
under Node: `(test name ...)` with its `(check ...)`s, or `(test-trap
name ...)` for code that must trap. A test that lets an exception out
fails. `tests/threads.schwa` is a module of its own, because its memory
is shared: its tests start real threads, which count together and wake
one another.

A module can also be a program for the command line, which is run with
arguments and returns a status (`ggg/program.schwa`). `./build test`
makes this one:

```bash
node tools/run.mjs out/read-forms.wasm games/fireflies.schwa out/forms.txt
```

A module can also be built to look at what it does with its memory. It
then stops at a block that is freed twice, or written past its end, or
used after it was freed, in a function that is named for the mistake:

```bash
FOR=wgsl+checks ./build fireflies            # an app
./build program tests/get.schwa --checks     # a program
```

`./build test` runs most of its modules both ways. A build without
`checks` has not a byte of it. [The manual](schwa-manual/memory.md) says
what it finds, and what it doesn't see.

A session builds a module a statement at a time, and runs what it
builds:

```bash
./build repl                 # the session's compiler, out/repl.wasm
node tools/repl.mjs
```

```scheme
> (func (twice [x i32]) -> i32 (* 2 x))
defined twice
> (func (quad [x i32]) -> i32 (twice (twice x)))
defined quad
> (quad 5)
20
> (func (twice [x i32]) -> i32 (* 3 x))
redefined twice
> (quad 5)
45
> (func (twice [x i64]) -> i64 (* 3 x))
then quad no longer builds:
quad: twice wants i64, has i32
  in (twice x)
  in (twice (twice x))
> (const rate 4)
defined rate
> (func (cost [n i32]) -> i32 (* rate n))
defined cost
> (const rate 5)
redefined rate
recompiled: cost
```

A statement is a definition, an `(import (ggg text))`, or a form to
run, whose value is printed. Control-G, Escape or Control-C can
cancel expansion or stop a running statement. Cancelling expansion
keeps the earlier definitions. The session starts with `(ggg base)`
and `(ggg math)`. You can choose other libraries by name, as in
`node tools/repl.mjs "(ggg base)" "(ggg text)"`. The terminal also
reads statements from standard input. See [A session](#a-session)
below for what it is made of.

`demo/` holds the page, the built modules and the libraries' sources,
which the console's compiler reads, side by side. It is kept in the
repository so that it can be served as it is, with no build. GitHub
Pages serves it at `demo/` under the repository's address, where it
opens on the directory. `./build demo` makes it again from the sources.

`tools/shot.mjs` runs a module in headless Chromium and saves a frame
as the GPU drew it. Its header lists what it can do first (wait, move
the mouse, press keys, run JavaScript). The JavaScript may click and
type too, with the browser's own mouse and keys, as a person does
(`await shot('click:X:Y')`):

```bash
node --experimental-websocket tools/shot.mjs fireflies out/fireflies.png
```

With `--film`, it makes a film of the app, which ffmpeg puts together.
The film is made a frame at a time, on a clock of its own. The host has
the app make the frame for a time it is given (`&stepped`), and reads
the frame back however long it took. So a film has as many frames a
second as you ask for, 60 unless `--fps` says another, at any size.
That holds even though the machine that makes it draws in software and
couldn't show it live. `tools/console-film.js` scripts a film of the
console, and its header has the command.
`tools/mandel-film.js` is another, of shaders that are changed as they
draw, and `tools/mandel-film.md` has the same statements to paste by
hand.

`tools/bench.mjs` times an app's frames under Node, with the same game
each run, so that you can measure what a change to the sources costs.
Its header says how to time each of V8's two compilers alone
(`--liftoff-only`, `--no-liftoff`):

```bash
node tools/bench.mjs out/fireflies.wasm
```

`./build bench` builds and times small programs written twice, in C and
in schwa, every way each can be run, and checks that both give the same
answers ([bench/README.md](bench/README.md)). `./build measure` says
what a change to the language costs: the compiler's size and the time
it takes to build itself, and the size of every module and of its
shaders (`tools/measure.mjs`).

## The tree

- `meta/`: the Chez compiler: the older, bootstrap compiler, which Chez
  Scheme runs. `schwa.ss` is the language, `library.ss` its libraries,
  `ops.ss` its operators, `instrs.ss` the table of WebAssembly's
  instructions, and `asm.ss` the assembler. `build.ss` builds a module,
  and `load.ss` loads the compiler. `repl.ss` and `piece.ss` build a session, a
  statement at a time. `prelude.schwa` holds schwa's own macros,
  written in schwa; both compilers read it.
- `ggg/`: ggg's standard library, from `base` up to the widget kit
  (`ggg/ui/`). "The layers" below lists every library in it.
- `schwa/`: schwac, schwa's compiler, written in schwa. `./build` runs
  it. It is itself a schwa program, written with a few of ggg's lowest
  libraries: `heap`, `base`, `vec`, `map`, `atoms`, `text`, `file`,
  `host` and `program`.
- `apps/`, `games/`: one file for each app or game. Its parts, if it
  has any, are in a folder of the same name.
  - Fireflies, a game.
  - Tailwind, a game: a plane that shoots its way through three zones.
    Its shapes, ground, sounds and other parts are libraries in its
    folder.
  - Galaxy, a disc of bodies that pull on one another, to put every
    processor to work.
  - Starlings, a flock on the GPU, with its model beside it.
  - Sand, a box to pour sand, water, stone, leaves and fire into. All
    of it is cells on the GPU, from 16 to 512 each way. It is also a
    manual test: it shows what to do and what you should then see, one
    check at a time.
  - Beeps, sounds made of numbers and computed as they are heard, with
    checks to make by ear. It also plays an MP3, decoded in schwa.
  - Fetch, which downloads a URL and shows each step on the way: its
    time, the status and header fields, how the connection was secured
    and by which chain of certificates, and the body. It is also a
    manual test.
  - Widgets, every widget of the kit in each of its themes, with manual
    checks.
  - Console, a session at a screen, with the compiler in it.
  - Monitor, which shows how every app that it can see draws.
  - Demos, the directory of the demos, which the page shows first. To
    add a demo, add a row to its table.
- `desktop/`: the desktop's own files: its core, which is the compiler
  of all its windows (`core.schwa`); the windows with their bars, the
  taskbar, the menus and the launcher (`desktop.schwa`); its consoles
  (`console.schwa`), whose screen the Console demo has too
  (`console/view.schwa`); and its manual test (`checks.schwa`).
- `host/`: the hosts, in JavaScript and C: the only part of ggg that
  isn't written in schwa. There is a folder for each host, and folders
  for what several share.
  [host/README.md](host/README.md) is the guide to every way of running
  a module, with what each needs installed, and to the ways that are
  planned: an iPhone app and an Android app.
  - `js/`: what any host in JavaScript does, in a browser or under Node
    with a window. `ggg.js` is the host, and is given a place to run
    in. `ggg-thread.js` runs a thread of a module or a session, and
    `ggg-app.js` a module that runs in a thread of its own.
    `ggg-font.js` draws the glyphs, `ggg-session.js` hosts a session,
    `ggg-file.js` gives files, and `ggg-net.js` the network.
    `ggg-core.js` runs a desktop's core, and `ggg-window.js` each of its
    windows. `ggg-watch.js` counts how the apps of a page draw, for a
    window's bar and for Monitor.
  - `web/`: a browser's page as that place (`page.js`), and the desktop
    (`desktop.html`). `ggg-sound.js` is the sound of a module or a
    session, in the thread that the browser's sound device calls.
  - `isolate.js` makes a page cross-origin isolated, which a page must
    be to share memory between threads.
  - `node-sdl/`: a window under Node as that place, with no browser:
    `node host/node-sdl/run.mjs tailwind`.
  - `node/`: Node's host, for what needs no screen: tests, tools and
    command-line programs.
  - `c/`: hosts in C, with no JavaScript. `./build host` makes
    `out/ggg`, which runs a module in a window with wasmtime, SDL3 and
    Dawn: `out/ggg tailwind`. It is `window.c`, with `gpu-webgpu.c` and
    `own-webgpu.c` for the GPU, `font.c`, `sound.c`, and `session.c`
    for a session's pieces. `./build host-vulkan` makes the same host
    on Vulkan itself, with no WGSL compiler in it: `gpu-vulkan.c` and
    `own-vulkan.c` replace the two GPU files. `./build host-metal` does
    the same on Metal, on a Mac (`gpu-metal.m` and `own-metal.m`).
    Each also runs a command-line program, with no window, that
    computes on the GPU. `program.c` is the host of a command-line
    program that is made a binary. `native/` stands in for an engine,
    where a module is made into C and runs with no engine at all.
- `demo/`: a built copy of the host's page and of the modules, ready to
  serve, with the libraries' sources, which the console's compiler
  reads. `./build demo` makes it.
- `bench/`: small programs written twice, in C and in schwa.
  `./build bench` builds them, times them every way they can run, and
  checks that they give the same results
  ([bench/README.md](bench/README.md)).
- `tests/`: the tests, which `./build test` runs.
- `tools/`: scripts for Node, such as `tools/run.mjs`, which runs a
  command-line program, `tools/check.mjs`, which says the mistakes of
  every file of a folder, and `tools/repl.mjs`, a session at the
  terminal.
- `build`: the build script. Its header lists every command.
- `out/`: what `./build` writes. Git ignores it.
- `schwa-manual/`: how to write schwa, for agents and anyone else who
  writes it, and what makes its code fast. It has a file for each topic,
  and `schwa-manual/README.md` says what each covers. It changes with
  the language.
- `WEBASSEMBLY.md` and `SHADERS.md`: the ledgers of what schwa has of
  WebAssembly, and of a GPU.
- `WISHLIST.md`: what writing schwa has shown that it needs and doesn't
  have, with where it bit. Nothing in it is built before it is worth
  its cost.
- `DEMOS.md`: what each demo does, and its keys.
- `NETWORK.md`, `PLACES.md` and `UI.md`: the designs of the network
  libraries (`ggg/net/`) and of places (`(@ T)`, an address that says
  what is there and in which memory), and the guide to the widget kit
  (`ggg/ui/`).

## Libraries

A `.schwa` file is either a library or the top file of a module. It
begins with a header, and the rest of the file is its definitions:

```scheme
(library (ggg shell)
  (layer 50)
  (import (ggg heap) (ggg base) (ggg host) (ggg gfx))
  (export screen-w screen-h now log app-init app-draw ...))

(module (games fireflies)
  (import (ggg base) (ggg math) (ggg gfx) (ggg shell) (ggg sound)
          (ggg arcade)))
```

- A library is what other files import. Its header gives its layer
  and its exports. A module's top file is where a build begins: an
  app's, a game's, a program's or a test's. It has no layer, because
  it is above all of them. It exports nothing, and nothing imports it.
  The module that is built, the `.wasm`, is made from that file and
  the libraries it reaches.
- The library `(ggg shell)` is the file `ggg/shell.schwa`. A library's
  parts are libraries in the folder of its name:
  `(games tailwind ground)` is `games/tailwind/ground.schwa`. To find
  the file, schwac looks in the folder it runs in, and then in each
  folder that `--lib` names (schwa-manual/tools.md).
- A build starts from one top file and loads what it imports, each
  library once. So `./build tailwind` needs no list of files.
- A name belongs to its library unless the header exports it. Two
  libraries may each have a `helper`. Where both end up in one module,
  the WAT calls them `$games/tailwind/ground:helper` and
  `$ggg/ui/kit:helper`.
- `(import (only library name ...))` and `(except library name ...)`
  choose among a library's exports. `(prefix import p:)` gives the
  names of an import with `p:` before each, and they mean nothing
  without it: with `(prefix (ggg shell) sh:)`, the file has `sh:now`,
  and `now` stays free for the file's own use. Fields, macros and hooks
  take the prefix too, as in `(impl (sh:app-init) ...)`. A prefix may
  be put on an `only` or an `except`. Two imports may not give one name
  two meanings.
- A name means one thing where it is written. Both compilers refuse:
  - a definition of a name that is imported or already defined;
  - a definition of a name of schwa's own: a form, an operator, an
    instruction or a macro of the prelude (`any`, `lane`, `i32.add`,
    `when`);
  - two parameters, or two parts of a macro's pattern, of one name;
  - two variables of one name in one binding of several values, such
    as `[(q r) ...]`, or in one catch;
  - two things exposed to the host under one name.

  A function's variable may have any name, even a function's or a
  form's. Where a value is read, the name means the variable; where it
  is called, it still means the function or the form. A `let` binds its
  variables one after another, so a second one of the same name is a
  new variable from there on, as in `[c (* 1.25 c)]`.
- A library may export what it imports. That way a library of several
  files can be one import for its users: its main file imports its
  parts and exports their names again. For example, `(ggg program)`
  re-exports `main` and the argument functions from `(ggg program-base)`.
- A macro's names mean what its own library means by them, even names
  that the user's file can't see. Its operands keep the meaning they
  have where the user wrote them. An inline function works the same
  way: its body is its own library's code, wherever it is written out.
- Only a library's own code sets its globals. A file that imports one
  can only read it. A session below another may set a global of the one
  above: it sets its own copy, in its own memory (see "A session").

A test may import `(internals library)`. That gives it everything the
library exports or defines, and lets it set the globals that the library
defines. So no library has to export a name for a test's sake. The
library may be a module's top file, which is imported in no other way.
Only a test may do this.

## The layers

Every library has a layer, a whole number from 0 up. A library may
import only libraries of its own layer or of lower layers, so it never
names anything of a higher layer. A module's top file has no layer: it
is above them all. That is the whole rule. It is part of schwa, so a
layer's number means the same in every library anyone writes. The
numbers here leave room between them.

- **0**:
  - `base` (`ggg/base.schwa`): memory that lasts a frame, and strings.
  - `lock` (`ggg/lock.schwa`): a lock, for threads that share memory.
  - `heap` (`ggg/heap.schwa`): blocks of memory that are allocated and
    freed, and arenas.
  - `vec`, `map`, `atoms` and `text`: vectors, maps from integers to
    integers, names as numbers, and text that grows, in memory from
    the heap or an arena.
- **10**:
  - `host` (`ggg/host.schwa`): what any module asks of its host: a
    log, the time, random bytes, its arguments, files, threads and the
    network.
  - `file` (`ggg/file.schwa`): a file read as a string, a string
    written as a file, and a folder's names, with their sizes and
    times. A program can also open files, read and write them a piece
    at a time, make folders, rename, and learn why an operation failed.
  - `args` (`ggg/args.schwa`): the arguments that a program or an app
    is run with, by their places or by names, `out=a.wav`.
  - `say` (`ggg/say.schwa`): a line to the host's log, made of parts.
  - `sort` (`ggg/sort.schwa`): records of any size, numbers and strings
    put in order, equals left as they were.
  - `watch` (`ggg/watch.schwa`): how the apps that the host runs draw,
    for an app that watches them, as Monitor does.
- **20**: `wav-file` (`ggg/wav-file.schwa`): WAV files of up to 4 GB
  read and written a piece at a time.
- **20**: schwac's libraries (`schwa/`). They import only libraries of
  layers 0 and 10. Everything else is above them, and they know none
  of it. The top files of schwac and the inspection tool import
  `(ggg program-base)` to run as command-line programs.
- **30**:
  - `math` (`ggg/math.schwa`): the math that WebAssembly lacks: sines,
    cosines, arctangents, logarithms, powers and random numbers, evenly
    drawn or of the normal distribution. Its
    f64 functions give the same bits on every engine. `sin4` and `cos4`
    take four angles at once, as a vector; a sine is some 2.4 times as
    fast that way as one at a time.
  - `thread` and `pool` (`ggg/thread.schwa`, `ggg/pool.schwa`): threads
    that share the module's memory, and work shared out among them.
  - `gpu` (`ggg/gpu.schwa`): what a module that draws asks of its
    host's GPU and fonts.
  - `shader` (`ggg/shader.schwa`): what a GPU has of its own for a
    shader's code, each by a name, and functions of vectors that are
    the GPU's in a shader and plain instructions on the CPU.
  - `matrix` (`ggg/matrix.schwa`): four-by-four matrices, which rotate,
    move and scale the things of a scene, and project it onto the
    screen, in perspective or flat. They are made on the CPU, and a
    shader reads them through the same layout.
  - `sound` (`ggg/sound.schwa`): a module's sound: voices, computed
    sample by sample by the module's own functions, and the waves and
    filters that those are made of.
  - `ggg/crypto/`: SHA-256, SHA-384 and SHA-512, HMAC and HKDF,
    ChaCha20-Poly1305, AES-GCM, X25519, the big numbers of RSA, and the
    curves P-256 and P-384 for ECDSA and ECDH. This is what TLS needs.
    Code that handles a secret runs in constant time.
  - `stream`, `tcp` and `url` (`ggg/net/`, NETWORK.md): streams of
    bytes, which the network's layers stack on one another (TLS over
    TCP, HTTP over TLS); a connection over the host's network; and URLs
    parsed.
  - `decimal` (`ggg/decimal.schwa`): numbers written as decimal text,
    rounded as asked, and read back.
  - `json` (`ggg/json.schwa`): JSON read in place, without building
    anything from it, and strings written as JSON strings.
- **33**: `der` and `x509` (`ggg/net/`): DER and certificates parsed,
  and a chain of certificates checked against the system's trusted
  store for a host name.
- **35**: `tls` (`ggg/net/tls.schwa`): a TLS 1.3 client, which uses
  TLS 1.2 where a server has no 1.3. It is a stream over another
  stream.
- **35**: `record` (`ggg/record.schwa`): a frame as the GPU is given
  it, as records, and the shader that draws them, written as functions
  in the same file.
- **40**:
  - `program-base` (`ggg/program-base.schwa`) supplies `main`, string
    arguments and build identity for command-line programs.
  - `hyperbolic` (`ggg/hyperbolic.schwa`): `sinh`, `cosh` and `tanh` of
    f64s, as `math`'s functions are.
  - `gfx` (`ggg/gfx.schwa`): drawing: shapes, text, paints and clips,
    written as records.
  - `arcade` (`ggg/arcade.schwa`): an instrument that is told by
    numbers what to sound like.
  - `clip` (`ggg/clip.schwa`): recordings: frames in memory that are
    heard as they are sent to the sound side.
  - `wav` and `mp3` (`ggg/wav.schwa`, `ggg/mp3.schwa`): a WAV file read
    and written, and an MP3 decoded, as a clip.
  - `http` (`ggg/net/http.schwa`): HTTP/1.1 over any stream: GET, HEAD,
    or a request of the app's own, with a method, header fields and a
    body. A response's body may have a length, come in chunks, or run
    to the end of the connection.
- **45**:
  - `download` (`ggg/net/download.schwa`): a URL downloaded over http
    or https, with its redirects followed. In a browser, the browser's
    fetch does the work, behind the same functions.
  - `image` (`ggg/image.schwa`): images, pixels in the module's memory,
    which gfx draws as a paint, stretched over any shape; and heat
    maps, numbers shown through a ramp of colors.
  - `transform` (`ggg/transform.schwa`): groups of what gfx draws, each
    moved, turned and sized as one.
  - `onto` (`ggg/onto.schwa`): what gfx draws, drawn onto a texture.
  - `faces` (`ggg/faces.schwa`): what gfx draws, drawn beside the frame
    on a canvas of its own: a window's bar, or a menu over the windows.
  - `unicode` (`ggg/unicode.schwa`): any Unicode character drawn as
    itself. Without it, gfx draws Latin, General Punctuation, the euro
    sign and the signs ≠ ≤ ≥, and any other character as U+FFFD.
- **50**:
  - `shell` (`ggg/shell.schwa`): what a module with a screen is to its
    host: the functions it exposes, and the frame. An app gives bodies
    to the shell's hooks: to start, for each frame, to draw, and for
    the pointer, the wheel, a key going down (with the modifier keys
    held) or up, a pasted text, a GPU buffer read back, and a shader
    timed. A hook does nothing until it has a body, so an app gives
    bodies only to the hooks it needs. An app may hide the host's
    pointer, or have the host lock it. It says what a copy would take,
    and the host passes that on when the user copies.
  - `program` (`ggg/program.schwa`) extends `program-base` with
    [numeric options](schwa-manual/files.md#arguments).
- **55**:
  - `sessions` (`ggg/sessions.schwa`): what a desktop's console asks of
    the session of another window, and what it is told of it.
  - `windows` (`ggg/windows.schwa`): what a desktop asks of its host
    about its apps' windows, and what the host tells it of them.
- **60**: the widget kit, `ggg/ui/` (`UI.md`). Each part is a library
  of its own: `kit`, the core; `themes` and `parts`, the themes and
  what they draw; `controls`; `edit`, typed text; `lists`, lists and
  tables; `dates`; `charts` and `plot`; `pictures`; and `reader`, text
  and Markdown to read. An app's or a game's own libraries are of this
  layer too, as in `games/tailwind/` and `apps/starlings/`.
- **none**: the top files of modules: apps, games, programs and tests.

Below them all is the host: `host/js/ggg.js` in JavaScript, or a host
in C. It gives the module a log, the time, random bytes, its
arguments, files, threads, the GPU and fonts, a sound device, network
connections and name lookups, the clipboard, and a way to leave for
another app. It calls the functions that the shell exposes: `resize`,
`init`, `frame`, `pointer`, `key`, `key-up`, `wheel`, `paste` and a
few more.

The layer rule is about names. A lower layer still calls up, through
a hook: the shell declares `app-draw` with `hook`, an app gives it its
body with `impl`, and the call between them is a direct one.

```scheme
(hook (app-draw [w f32] [h f32]) (nop))   ; in the shell: what it calls

(impl (app-draw [w f32] [h f32])          ; in an app: what that does
  (fill-box 0.0 0.0 w h (rgb #x101020)))
```

A hook is the only function of a library that code above it may give
a body to. It has one body in a module, and the keywords say which is
which:

- An `impl` of what is not a hook is a mistake, so a misspelled hook
  name is caught. An `impl` says the hook's parameters and types
  again, and they must be the hook's.
- A `func` with a hook's name is a mistake too, so a helper that
  happens to have the name doesn't become the hook.
- Outside a session, a second `impl` is a mistake, and the message
  says where the first one is.

A module holds only the code that the functions it exposes to the host
can reach. Fireflies is 34.2 KB. Of that, 12.7 KB is its shader, as
the compiler writes it in WGSL, and about 6 KB is the code of its
sound. A frame costs it about 60 microseconds on the CPU, including the
host's calls to the GPU.

## Schwa

A library is made of definitions: functions, globals, constants,
layouts of memory, macros and a few more (schwa-manual/language.md lists
them). A function's body is WAT in folded form:

```scheme
(layout ff-bug
  [moth i32] [x f32] [y f32] [heading f32] [speed f32] [phase f32]
  [lit f32] [dark f32])

(func (ff-glow [b (@ ff-bug)]) -> f32
  (let ([lit (ff-bug.lit b)]
        [s (fmod (+ ff-clock (ff-bug.phase b)) (+ lit (ff-bug.dark b)))])
    (if (< s lit)
        (min 1.0 (/ s 0.2) (/ (- lit s) 0.2))
        0.0)))
```

- **Names.** A bare name is a local, a global or a constant. A form
  whose head is a function is a call. You can write any WAT
  instruction as it is: `(i32.load8_u offset=4 p)`. "Libraries" says
  which names a definition may take, and which a variable may.
- **Types.** Every form has a type, found bottom-up. `+` on two f32s
  is `f32.add`. Both arms of an `if` see the same expected type.
  A literal can take the type of the other arm in either order.
  There are no implicit conversions between variables.
  A mistake is an error at build time, which names the file, the line,
  and the forms around it.
- **Memory.** `layout` describes a record: each field is an operator
  that reads it, and `(size-of name)` is the record's size. `buffer`
  and `data` reserve static memory at fixed addresses.
- **Places: addresses with a type.** `(@ shot)` is the type of a place
  of a shot, and `(@? shot)` the type of one that may be `none`. To
  WebAssembly each is an `i32`, so it costs nothing at run time.
  `(+ p 1)` is the next shot, and `(- p q)` is how many shots apart
  two places are. `(shot.x p)` accepts only a place of a shot.
  After `(unless p (return 0))` a nullable local `p` can supply
  `(shot.x p)` until reassigned. See
  [testing a local](schwa-manual/places.md#testing-a-local).
  `(when-some (s p) ...)` tests a place that may be none. Only `s`
  has the narrower type. It keeps the tested address even if the body
  changes `p`. Assign to `p` or a fresh `let` variable. The match name
  `s` is read-only. A cast converts between a number and a place,
  `((@ shot) a)` or `(i32 p)`.
  [PLACES.md](PLACES.md) is the design and says what is built of it,
  and [the manual](schwa-manual/places.md) has every form.
- **Sum layouts.** `(layout fn (sub def) ...)` is a layout whose first
  fields are those of `def`.
  `(sum-layout (def d) (def.kind d) [def-fn fn] [def-global gvar])`
  says that a def is one of those kinds, and which number marks each.
  The expression that reads the number is yours, and nothing is laid
  out for you. A place of a kind can go wherever a place of the family
  is wanted. To go down from the family to a kind, use a form that
  tests and names: `(if-is (f fn d) ...)`, `when-is`, `while-is`, or
  `case-is`. A `case-is` with no `else` needs a clause for every kind,
  and the error names the kinds it lacks. Each arm's match name keeps
  the address that passed the test, just as in `when-some`. The sound's
  records, and the compiler's forms and definitions, are families.
- **Walking a list.** `(while-some (at n (node.next at)) ...)` walks a
  list that ends in none, as a `for` counts through numbers. It starts
  at `n`. In the body, `at` is the current node, a place that can't be
  none. `(node.next at)` is the step: the next node, tested before the
  body runs again. `while-is` walks the same way while each item is of
  a kind. Both compile to the same bytes as the loop written by hand.
  A walk may also start from an expression,
  `(while-some (e (^ at) (edge.next e)) ...)`, which is first put in a
  variable of its own.
- **Strings.** A string in the code stands for its address in memory.
  It is placed there if something uses it: its length in four bytes,
  and then its bytes. It is a place, an `(@ str)` of the prelude's
  `(layout str [length i32])`, or an `(@? str)` where there may be
  none. You can name one, `(const face "sans-serif")`; join it to
  others at build time, `(str+ face " bold")`; and write it over
  several lines, with a `\` at the end of a line to carry it on.
  Strings and data that are placed side by side are one piece of the
  module's data. So a string costs its bytes and four for its length,
  and nothing to say where it goes.
- **Assignment.** `set!` sets a variable, or stores where a field or a
  load reads: `(set! (ff-bug.x b) 1.0)`, `(set! (i32.load p) 1)`.
- **Multiple values.** A function may return several values, as a
  WebAssembly function can: `(func (div-rem [a i32] [b i32]) -> (i32
  i32) (values (/ a b) (rem a b)))`. You name them with `(let ([(q r)
  (div-rem 17 5)]) ...)`, set them with `(set! (values q r) ...)`, or
  pass them on as arguments of a call: `(atom! table (str-span
  name))`.
- **Functions that don't return.** `(func (fail [message (@ str)]) ->
  never ...)` says so. A call of one can stand where any value is
  wanted, as a branch can.
- **Function values.** A signature names a kind of function, and is a
  type: `(signature (visitor [node i32]) -> i32)`. `(function visitor
  f)` is the value of `f` as a `visitor`: an i32 that can be kept
  anywhere. `(visitor v node)` calls through a value. The build checks
  that `f` is of the kind; calling 0, or a value of another kind,
  traps.
- **Loops.** `while`, `for`, `forever`, `each` and the walks of lists
  (`while-some`, `while-is`) are macros over `loop`. `(break)` leaves
  the innermost one, and `(continue)` goes on to its next turn: a `for`
  still counts, and a walk still takes its step. A loop that uses
  neither has no code for them. To leave several loops at once, put a
  `block` around them and branch to it.
- **Blocks and branches.** `block`, `loop`, `br`, `br_if` and
  `br_table` are WAT's, and their labels are checked: a branch must
  name a block around it, or the build fails. A branch may carry the
  value of the block that it leaves, `(br found i)`. The branches to a
  block, and the block's end, all have one type: the first branch's,
  or for a reference the type that the block's place wants, and each
  branch may then carry a subtype of it. A loop that only a `return`
  leaves needs no value after it. A loop that nothing branches back to
  is an error, since it would run once, as a block does. A branch back
  to a loop's start carries no value, but may set one variable on the
  way, `(br top i (+ i 1))`: a variable from before the loop, to a
  value of the type that it has there.
- **Case.** `(case kind [(kind-int kind-float) ...] [(kind-pair) ...]
  [else ...])` runs the clause whose keys include the index. The keys
  are numbers known at build time, characters among them. Keys that
  are close together compile to one jump through a table, and keys
  that are far apart to a test each. With an `else`, a case has its
  clauses' value, as an `if` has.
- **Tail calls.** `(return_call f x)` calls `f` in place of this
  function and returns what it returns. So functions that end by
  calling one another can go on for as long as they like. Through a
  function value it is `(return_call visitor v node)`. A function that
  calls itself this way becomes a loop where it is inlined (see
  Inline functions, below).
- **Exceptions.** A tag is a kind of exception and the values that it
  carries: `(tag (mistake [message (@ str)] [line i32]))`. `(throw
  mistake "no such file" 0)` goes to the nearest `try` around it that
  catches the tag, through as many functions as there are between
  them:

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

  A `try` has the value of its forms, and each clause leaves a value
  of the same type. `_` names a value that isn't wanted, `catch_all`
  catches what the others don't, and `(rethrow)` in a clause throws
  again what it caught. Nothing is undone on the way out, so keep what
  may be thrown past in an arena that the catcher frees. A trap is not
  an exception, and nothing catches one. Under `try` is WAT's own
  `try_table`, whose catches branch to blocks: `(try_table (catch
  mistake found) (catch_all other) ...)`. Its `catch_ref` carries the
  exception itself too, an `exnref`, which `(throw_ref e)` throws
  again.

  The host and the module throw to each other. What a host function
  throws is caught by the host's tag, `(catch (host-error what) ...)`,
  as a reference to the error. `(expose "mistake" mistake)` gives the
  host a tag of the module's, so that the host can tell what was
  thrown at it and throw what the module catches. `(host-tag (name
  [value type]) "module" "field")` names a tag that a host has.
- **Threads.** An app says `(shared-memory 16384)`, the most pages
  that its memory may grow to, and several threads can then run its
  module at once. Each thread is an instance of the module of its
  own, and all of them share the one memory. So a `var` is a thread's
  own, and what threads share is in memory. ggg's libraries are made
  for this: the heap is every thread's, under a lock, and each thread
  has frame memory of its own.

  ```scheme
  (func (add-squares [from i32] [to i32] [at i32])
    (let ([sum i64 0])
      (for (i from to)
        (inc! sum (* (i64 i) (i64 i))))
      (drop (i64.atomic.rmw.add ((@ i64) at) sum))))  ; nobody's sum is lost

  (buffer total i64 1)

  (pool-start! (- (thread-cores) 1))
  (parallel-for (function range-body add-squares) 0 1000000 (i32 total))
  ```

  - `parallel-for` (`ggg/pool.schwa`) shares a range of numbers out,
    in pieces, among a pool of threads and the caller, and returns
    when all are done. Sines of forty million numbers take 117 ms on
    one thread and 16 ms on eight. With no pool, or in a module whose
    memory is not shared, the caller does all of it, so code written
    with `parallel-for` runs anywhere. `parallel-each` does the same
    one number at a time, each thread taking the next when it is done:
    for a few pieces of very unequal work.
  - `(thread-start (function thread-body f) arg)` (`ggg/thread.schwa`)
    starts a thread that calls `f` with `arg`, for work that is the
    thread's own to the end.
  - `(lock! at)` and `(unlock! at)` (`ggg/lock.schwa`) keep what is
    between them to one thread at a time; a lock is an i32 in memory.
    A place that threads only add to or swap needs no lock.
    WebAssembly's atomic instructions, `(i32.atomic.rmw.add at 1)` and
    the rest, are each done whole, and `(place-of (rec.field r))`
    gives one the place of a field. A thread can sleep on a number in
    memory until another thread changes it and wakes it.
  - `(shared-memory?)` is known at build time, so what is only for
    threads costs a module without them nothing: its locks compile to
    no code at all.

  In a browser and under Node a thread is a worker; in the hosts in C
  it is a thread of the system's. In a browser a thread starts only
  once the code that started it has returned to the browser. So the
  caller does a job alone until the pool's threads have started. And
  the browser's first thread may not sleep, so it asks again where
  another thread would wait.

  The host makes a shared memory and gives it to each thread's
  instance; the module gives the size in a custom section. The
  module's data is kept aside and put in memory once, by the first
  instance. So a thread that starts later doesn't write the module's
  first values over what has changed since. A session has threads too,
  and they run what you define as it goes (see "A session" below).
- **Interrupting running code.** Nothing outside a module can stop its
  code, or make it wait, short of ending the thread that it runs in:
  the code has to check. A module whose top file, or one of its
  libraries, says `(interruptible)` checks a word of its memory
  wherever its code may repeat: at the top of every loop, and on entry
  to every function that is in a cycle of calls or calls a function
  value. Whoever wants the code's attention sets bits of the word, from
  any thread. The code then takes the word and passes the bits to the
  host's `"host" "attention"`. That returns 0 to go on, at once or
  after a wait, or anything else to stop the code there, as a trap.
  The module can be called again. What the code had begun to change
  stays as it was at that moment, perhaps half changed, unless it is
  inside a library that says `(uninterruptible)` (below). To ggg's
  hosts, bit 1 means stop, and the top bit means stop at once. Three
  more bits are for a session: bit 4 is a bell for its threads, bit 8
  says that the session is over, and bit 16 that a key which stops was
  pressed.

  - The compiler puts the checks in (`schwa/expand.schwa`,
    `schwa/link.schwa`), so you write the code as any other. A
    library is built either way, by the module that holds it. A module
    that doesn't say `(interruptible)` has none of it, so a game pays
    nothing.
  - A check is a read and a jump. Of three loops measured under Node,
    two take no longer with it. The tightest loop there is, a byte
    read and an add each turn, takes 8% longer. A function that does
    little but call itself takes 5 to 15% longer. The compiler itself,
    built interruptible, is 6% larger and builds itself in 10% more
    time.
  - The module says that it is interruptible in a custom section,
    `interruptible`, which holds the word's address. A host reads it
    to know where to write, and may refuse a module that has none: the
    session's host refuses every piece without it.
  - Another thread sees the word only in a memory that threads share.
    So a module that is to be stopped from another thread says
    `(shared-memory pages)` too. `(interruptible?)` is known at build
    time, as `(shared-memory?)` is: a thread of such a module sleeps
    for at most a fiftieth of a second before it checks.
  - Under an engine with JSPI, the host's answer may be a promise. The
    code waits for it while the host does its own work, and then goes
    on (`tests/stops.mjs` does this under Node).
  - What a check doesn't reach: a host function that doesn't return, one
    instruction that fills or copies a great deal of memory, and a wait of
    the module's own (`memory.atomic.wait32`) with no limit. The waits of
    `ggg/lock` have one.
  - A library that says `(uninterruptible)` in its header finishes what
    its functions have begun before the code stops. The heap, locks,
    frame memory, vectors, maps and tables of names say it. Without it, a
    stop could leave the heap locked for good, or a map without some of
    its keys. The price is that a stop waits for the function to finish:
    2 ms while a map of 200,000 keys grows, 23 ms for one of 3 million,
    and 0.3 s for a table of 4 million names.
  - The checks in such a library read only the top byte of the word. A
    host sets the top bit when it is asked to stop code that was asked
    already and hasn't checked since. So a second Control-C stops the
    code at once, even in a loop of the heap that has no end. What it was
    changing may then be half changed. A key that is held down doesn't
    count as pressed again, except at a terminal, which can't tell.
  - Such a library may call only the host and other libraries that say
    the word, and no function that is a value, since that code could be
    stopped. A hook of it can get its body only from a library that says
    the word. Both compilers refuse anything else, in every module.
  - Macros and inline functions are written out in the code that uses
    them, and are stopped or finished as that code is. So such a library
    may use those of any library, and an inline function of its own may
    have no loop.
  - The stack can run out inside any call, and no check is involved. In
    an interruptible module the heap stays whole then too, and can be
    used again, unless the module is built with `checks`.
- **References.** A reference points to what isn't in memory: a
  function (`funcref`), a host object that the module can't look
  inside (`externref`), or an exception that was caught (`exnref`).
  It is a value, in variables, parameters and globals, and never in
  memory. `(ref.null extern)` is none, and `(ref.is_null r)` tests for
  it. A table keeps references by number, and memory can hold the
  number:

  ```scheme
  (table things externref 16 256)         ; 16 places, 256 at most

  (table.set things 3 thing)              ; kept by a number
  (table.get things 3)
  ```

  `table.size`, `table.grow`, `table.fill` and `table.copy` are there
  too, as WAT has them. A function value, the i32 that a signature
  calls through, is still its index in a table of the module's own. A
  table of an app's own can hold functions too: `(elem-aside doings f
  g)` keeps some aside, `(table.init callers doings 0 0 2)` puts them
  in, and `(call_indirect callers kind place x)` calls the one at an
  index. `(elem callers 1 f g)` says what the table holds when the
  module starts. `(table name i64 externref 8)` numbers its entries
  with i64s.
- **Garbage-collected types.** `(struct point [x f32] [y f32])` and
  `(array bytes u8)` define types whose values the engine keeps, not
  in memory. One lasts as long as a reference to it does, and nobody
  frees it. A variable of the type is a reference to one, or none.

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

  A struct's fields are read and set as a layout's are. An array's
  elements are read with `(array.get a i)` and set with `(array.set a
  i x)`, and there are `array.new`, `array.len`, `array.fill` and
  `array.copy`. You don't repeat the array's type: the array has it.
  Every such reference is an `anyref` too, and `(ref.test point r)`
  and `(ref.cast point r)` find out what one is. `(ref.i31 n)` is a
  small number as a reference.

  - `(struct point3 (sub point) [z f32])` is a subtype of `point`: it
    has the fields of `point` and then its own, and can stand where a
    `point` is wanted. `[name (const i32)]` is a field that is set
    once, when the struct is made.
  - `(ref point)` is the type of a reference that can't be none, where
    `point` alone may be. What `struct.new` makes is one, and
    `(ref.as_non_null r)` turns `r` into one, trapping if it is none.
  - `(ref null kind)`, of a signature, is a reference to a function of
    that kind: `(call_ref kind (ref.func kind f) x)` calls it with no
    table and no check.
  - `br_on_cast`, `br_on_cast_fail`, `br_on_null` and `br_on_non_null`
    branch on what a reference turns out to be, carrying it as that
    type.
  - A global reference starts as none, or as what is made of
    constants when the module starts: `(var home (ref point)
    (struct.new point 0.0 0.0))`, `(var doer funcref (ref.func f))`.

  ggg's own libraries use none of this: their memory is the module's,
  allocated and freed.
- **More than one memory.** `(memory scratch 1 16)` defines a memory
  besides the module's own, of pages that start as zero: its own
  bytes, from address 0. A place's type says which memory it is in,
  `(@ i32 scratch)`, and `((@ i32 scratch) a)` is the place at address
  `a` there. Whatever goes to a place goes to its memory: a load, a
  store, a layout's field, `(memory.fill p byte n)`, `(memory.init
  data p from n)`, and `(memory.copy to from n)`, whose two places may
  be in two memories. `memory.size` and `memory.grow` name the memory
  itself: `(memory.size scratch)`. `(memory far i64 1)` is a memory
  with i64 addresses. A place there is an i64, which an i32 or an i64
  moves; `(i64 p)` is its address, and it can't be kept in memory. The
  module's own memory, where ggg's libraries are, keeps its i32
  addresses. Safari has neither more memories nor i64 addresses, so
  `ggg/` and the demos use the module's own memory alone
  (WEBASSEMBLY.md).
- **Globals from the host, and a start function.** `(host-var scale
  f32 "host" "scale")` names a number that the host gives when the
  module is instantiated, and `(host-var name (mut i32) ...)` one that
  both can set. `(expose "name" var)` gives the host a global of the
  module's, as it gives a function, a table, a memory or a tag. A
  `var` may start as what the host gives, with additions and
  multiplications: `(var twice f32 (* scale 2))`. `(start f)` has a
  function run when the module's instance is made.
- **Tables and memories from the host.** `(host-table lent funcref 4 8
  "group" "name")` is a table that the host gives, used as one of the
  module's own. `(host-memory)` says that the module's own memory is
  one that the host gives it, as it gives a memory that threads share.
  So a host can put several modules in one memory. `(host-memory name
  1 2 "group" "name")` is another memory from the host, beside the
  module's own, where the engine has more than one.
- **Vectors.** A vector is 128 bits that an instruction reads as
  lanes, and its type says which: `f32x4` is four floats, and `i8x16`,
  `i16x8`, `i32x4`, `i64x2` and `f64x2` are what their names say.
  `f32x2`, `f32x3`, `i32x2` and `i32x3` are the first lanes of four,
  with the instructions of four; what the lanes past them hold is
  unspecified. A `v128` is a vector whose lanes aren't given: it takes
  the lanes of the vector beside it, or of its place. To WebAssembly
  all of them are `v128`; the lanes are schwa's, and two kinds of
  lanes don't mix. The operators take vectors as they take numbers,
  and stand for the instruction of those lanes; so does `clamp` of
  `ggg/math`. `schwa-manual/vectors.md` has the details.

  ```scheme
  (func (sum-floats [p (@ f32x4)] [n i32]) -> f32   ; n is a multiple of 4
    (let ([sums (f32x4 0.0)])
      (for (i 0 (/ n 4))
        (set! sums (+ sums (v128.load (+ p i)))))
      (+ (f32x4.extract_lane 0 sums) (f32x4.extract_lane 1 sums)
         (f32x4.extract_lane 2 sums) (f32x4.extract_lane 3 sums))))
  ```

  - A number beside a vector, or where a vector is wanted, is in every
    lane: `(* v 0.5)`. Of a number that varies, `(* v dt)`, that costs
    one instruction more.
  - `(f32x4 a b c d)` makes a vector, and so do parts, numbers and
    vectors whose lanes join: `(f32x4 rgb a)`, `(i32x3 x yz)`. `(f32x4
    x)` of a number puts it in every lane; of a `v128` it names the
    lanes, at no cost; of an `i32x4` it converts integers to floats,
    and `(i32x4 x)` of floats does the reverse. `(v128 x)` drops the
    lanes, so `(i32x4 (v128 x))` is the same bits read as other lanes.
  - `(lane v 1)` is one lane of any vector, a number. `(lanes v 2 3)`
    is a vector of the lanes of `v` with those numbers, in that order:
    two to four lanes of 32 bits, or both lanes of an `f64x2` or
    `i64x2`, `(lanes v 1 0)`.
  - A compare leaves a mask, not a truth value: each lane all ones
    where it held. It is for `v128.bitselect`, `v128.any_true`,
    `i32x4.all_true` and the like, not for an `if`. Of a vector of two
    or three lanes, those test its own lanes only.
  - Every vector instruction of WebAssembly is there by its own name,
    and takes any vector: its name says what lanes it reads. A lane's
    number comes first, known at build time: `(f32x4.extract_lane 2
    v)`. The relaxed instructions are there too, but Safari doesn't
    have them. `(f32x4.load p)` is a `v128.load` that names its lanes,
    and is a place, as any load is.
  - What is written for numbers serves vectors as it is. `(rows body
    6000 x y)`, of `ggg/base.schwa`, defines rows of floats, with
    `(body-x i)` for one and `(body-x4 j)` for four. `poly`, the macro
    of `ggg/math.schwa` that evaluates a series, takes a number or a
    vector alike: `sin` uses it on one number, and `sin4` on four at
    once. Fireflies works out its stars and its grass four at a time.

### Constants

Anything made of numbers alone is evaluated at build time, and a
constant may be a string too. `(/ pi 2)` in a body is one constant,
and so is the size of a buffer, as in `(buffer recs rec (* 4 most))`.
Integers stay integers, and one divided by another is an integer if it
divides evenly and a float if not: `(/ 7 2)` is 3.5, an error where an
`i32` is wanted, and `(i32 (/ 7 2))` is 3. An operator on constants of
a type, such as `(+ (i32 2) (i32 3))`, or on vectors of constants, is
evaluated at build time too, to what its instruction would give.
`schwa-manual/language.md` says which operators, and the exceptions.

`(consts 0 kind-box kind-segment kind-polygon)` names integers in a
row, for kinds that only have to differ.

`(str+ "const N: u32 = " count "u;")` joins strings and integers into
one string at build time.

`(data name i32 1 2 3)` puts numbers in memory when the module starts:
`u8`, `i8`, `u16`, `i16`, `i32`, `i64`, `f32` or `f64`. `(size-of
name)` is its size in bytes, and a buffer's too. `(data names (@ str)
"one" "two")` is data of a place's type, here a table of strings:
`names` is an `(@ (@ str))`, and `(^ (+ names 1))` is the second
string. Data of places holds strings, places known at build time, or
`none` under an `(@? T)`. In `i32` data a string is its address, read
back with a cast: `((@ str) (i32.load p))`. `(data tracks track ("one"
1.5 12) ("two" 2.5 7))` is data of a layout, a list for each record, of
what its fields hold in their order: `tracks` is an `(@ track)`.
`(data-aside name i32 1 2
3)` keeps numbers aside instead, in no memory, until `(memory.init name
to from n)` copies them to a place, as often as you like: for example,
the first values of what a program resets to how it began. `(data.drop
name)` releases them.

`if` and `case` check every arm. When the test is known at build time
the compiler emits just the chosen arm. A `br_if` needs a label even
when the jump can never run.

Use [static selection](schwa-manual/language.md#selecting-source) to
check only the chosen arm. `static-if` and `static-case` require a
build-time decision. `(static-if 1 42 (missing))` gives 42. A false
`static-br_if` still evaluates its carried values but needs no label
in scope. `(static-assert test "message")` stops the build unless the
test holds, in a function or among a library's definitions.

- `(type-is? form i64)` tells whether a form's value is of a type, and
  is known at build time too. So a macro can do one thing for an i32
  and another for an i64, with a `static-if` on it. That is how `for`
  counts in i64s if either of its ends is one.
- `(unroll (k 0 4) form ...)` writes the forms out once for each
  number, with `k` replaced by that number in each; it is not a
  variable. So it can be a lane's number, `(lane v k)`, or, given to a
  macro, a part of a name. One `unroll` can take up to 4,096 turns.
  The whole build also has
  [expansion limits](schwa-manual/language.md#expansion-limits).
  Use `for` for a large loop whose index can be a variable.

### Inline functions

```scheme
(func inline (clamp [x f32] [lo f32] [hi f32]) -> f32
  (max lo (min hi x)))
```

A call of a function can be inlined: its body is written out in place
of the call. Each argument is evaluated once, in order, and then the
body, which sees its parameters and nothing of the caller's. A
`return` in it leaves the inlined body, not the caller. That is what a
small helper wants. Where a macro would do, a function has types, and
never evaluates an argument twice. A macro is still the way to name a
place, to take forms that aren't values, to write definitions, and to
take numbers of any type: `clamp` of `ggg/math` is a macro, so that it
takes vectors too.

Such a call costs what its body does, when its arguments are
variables or numbers written out. A parameter borrows the caller's
variable, and a number is written wherever the body reads the
parameter. If the body never sets that parameter, the number is a
constant there, so an operator on it and another constant, or an `if`
on it, is evaluated at build time. The caller's variable is unchanged
after the call all the same: where the body sets the parameter, or a
later argument sets the variable, the parameter gets a variable of its
own. Any other argument is evaluated into a variable that the call
makes. A `let` that only gives a variable another name, `[b a]`,
borrows the same way. Borrowing cut a fifth off the compiler's own
module, and two thirds off the time it takes to build itself.
`schwa-manual/fast-cpu.md` has the exact rules.

Each call decides whether it is inlined. A function's `inline` is only
the default, for calls that don't say:

```scheme
(clamp x 0.0 1.0)           ; as clamp says: written out, it being inline
(call clamp x 0.0 1.0)      ; a call, whatever clamp says
(inline blend a b t)        ; written out, whatever blend says
```

So any function with a body, a hook among them, can be inlined in the
one loop that wants it and called everywhere else. A host function
has no body, so inlining one is an error. A function is still a
function where it is called, where its value is taken, and where it is
given to the host. The exception is an inline function that takes any
type, `(any T)`: it has no code except where it is inlined, so its
value can't be taken, and `(call f ...)` of it is an error.

A function is not inlined inside itself: there, a call of it is a
call. So a function that calls itself is inlined once, and calls
itself from there. But one that calls itself last, with `return_call`,
becomes a loop where it is inlined:

```scheme
(func inline (power [x f32] [n i32] [acc f32]) -> f32
  (if (= n 0) acc (return_call power x (- n 1) (* acc x))))
```

All the arguments are evaluated, then become its parameters, and its
body starts again. That is a loop in the caller, with no call in it,
which takes no more stack however long it runs. You say it with
`return_call`; the compiler doesn't guess it. Whether a function loops
or calls itself can be read off the page, and doesn't change with the
code around the call.

Inlining is for what is smaller than a call. A browser's optimizing
compiler inlines small functions itself, by its own count of their
size, and calls a function that grows past that count. With `extra!`
inline in `poly-point`, which every polygon calls, a frame of
Fireflies was 15% slower in V8. With `extra!` a function again, the
same sources are as fast there as before schwa had inline functions,
and 15% faster in the compilers that inline nothing themselves. So
inline a helper that one caller uses, and keep a function that many
call small.

### Macros

A macro is patterns and the templates they stand for, written in
schwa. These two belong to the prelude. Only its macros can introduce
the labels that `(break)` and `(continue)` target.

```scheme
(macro (while test body ...)
  (block break
    (loop continue
      (if test
          (then body ...
                (br continue))))))

(macro cond
  [(cond) (begin)]
  [(cond ['else body ...]) (begin body ...)]
  [(cond [test body ...]) (if test (then body ...))]
  [(cond [test body ...] more ...)
   (if test (then body ...) (else (cond more ...)))])
```

- In a pattern, a symbol is a variable, `'else` is the word itself, a
  number or a string is itself, and `part ...` matches any number of
  parts. The first rule that fits is used.
- A variable or a block that a template makes is its own: `top` above
  can't be mistaken for one of the user's, nor for another `while`'s.
  The template's other words mean what they mean in the macro's
  library.
- A recursive macro can end with a matching rule or a `static-if`,
  as in `(macro (power x n) (static-if (> n 0) (* x (power x (- n 1)))
  1))`. At most 200 macro uses may be active at once, in both
  expressions and definitions. Exceeding a limit stops the build.
- A template that begins `(user word ...)` says that those words are
  its user's: a variable of the user's that it reads or sets, one that
  it makes for the user's forms to name, or a block for them to leave.

  ```scheme
  (macro (with-jar body ...)
    (user x y)
    (let ([x ff-x] [y ff-y]) body ...))
  ```

  A word that is neither the macro's own nor declared as its user's is
  an error, even where the user has something of that name: a macro
  takes no name by accident.
- A symbol in a template may hold variables in angle brackets. It is
  then the name made by writing what each matched in its place:
  `body-<field>s`, where `field` matched `vx`, is `body-vxs`. A string
  may hold them the same way: `"the <field>s"`.
- A macro used among a library's definitions writes definitions, as if
  they were written there:

  ```scheme
  (macro (rows name count field ...)
    (begin
      (buffer <name>-<field>s f32 count)
      (macro (<name>-<field> i)
        (f32.load (+ <name>-<field>s i))))
    ...)

  (rows body 6000 x y vx vy)       ; body-xs, (body-x i), body-ys, ...
  ```

  `(export name ...)` among the definitions exports names as the
  header does, for a macro that makes them: the table of instructions
  exports its 564 `op-` names this way. No macro can have the name of
  a word that defines, such as `table` or `data`: among the
  definitions, a use of it would be the word, never the macro.

The prelude's macros live in `meta/prelude.schwa`. They include `when`,
`static-when`, `unless`, `cond`, `while`, `for` and `forever`. A `for`
works out its start, end and step once in order, counting down for a
negative step. Its counter is read-only. Use `(break)` to leave early.

The others are `one-of`, which evaluates its subject once, `when-some`,
`while-some` and `some-or` for places that may be none, `when-is` and
`while-is` for sum layouts, `each` for walks and `check-near` for tests.
No other definition may take one of their names.

The compiler handles `inc!` and `dec!` directly. Each evaluates its
destination once, reads it, evaluates the change and writes the result.
See [updates and loops](schwa-manual/language.md) and the
[migration notes](SCHWA-CHANGES.md).

A macro can't yet run code of its own at build time. That waits until
schwac and a module's code are in one place, as they are in an app
that has a compiler.

### A session

A module can't be added to once it runs. So a session is built of
pieces: small modules, one for each library and one for each
statement, which share one memory and one table of functions. schwac
makes a piece as it makes a module (`schwa/link.schwa`).
`schwa/session.schwa` is the session's compiler, and
`schwa/repl.schwa` makes it a module of its own, `out/repl.wasm`
(`./build repl`), apart from the pieces that it builds. The host writes
it a statement and calls it. It answers in lines: the pieces to make,
what to run, what to tell you, a mistake, and the shaders that
changed. `tools/repl.mjs` is that host, under Node. One compiler lays
out the memory of every piece, so an address means the same in all of
them. A piece imports what its code names from the pieces before it.

The session's table of functions is as long as the places that its
pieces fill and call, and grows as they come. Each piece says how long
it needs the table to be: on its import of the table, and again in a
section of its own, "table", because a browser can't read an import's
size. A host makes the table longer before it makes the piece. Places
are given out one after another for every session, so a session's table
is as long as the last place given when its last piece was made. The
desktop's sessions need 20 to 255 places. Before, each had a table of
65,536 places, which took 1.1 MiB in Chromium.

At the terminal, the session runs in a thread of its own
(`tools/repl-worker.mjs`), and the terminal's thread keeps the keys.
The session is interruptible, on a memory that the two threads share:
it begins with `(interruptible)` and `(shared-memory pages)` among its
libraries, as a module's top file says them, and every piece is built
that way. Control-G, Escape or Control-C raises a word in that memory.
The self-hosted compiler checks it during expansion. If it stops, it
says "expansion cancelled" and discards the unfinished edit. Once the
code is running, a stop says "it was stopped". Effects already executed
remain. The heap, vectors and maps stay whole. If the statement is
changing one, the stop waits for it to finish. A second key stops it
at once.

A session has threads, at the terminal, in a console in a browser and in
a desktop's window. `(pool-start! 7)` and then `parallel-for` do there
what they do in a module (`host/js/ggg-thread.js`). Each thread is a
worker with an instance of every piece, on the session's memory, with a
table of its own. When you define something again, all of them run the
new definition from then on:

- A piece that a statement makes is made in every thread before anything
  after it runs. A thread that is working, or asleep in its code, gets no
  messages. So the first thread raises a bell in the word that the
  thread's code checks, and the thread then looks at a shared memory,
  where the piece's bytes are. The pool's threads are woken for that. A
  definition of one line takes 0.1 ms with no threads, 0.7 ms with 3
  threads, and 6 ms with 47 (under Node).
- The data of a session's piece is put in memory once, as a module's is,
  and not by every thread that starts. The word at 8 counts how much of
  it is there.
- A statement that is stopped may leave a lock of the program's own held,
  or a pool working on a job that nobody waits for. The heap finishes
  what it is doing before a stop (`(uninterruptible)`, above), but a
  trap, or a second stop, may leave its lock held too. The host has the
  libraries put that right. `thread-broken-off` releases the locks that
  the thread held (`lock-broken-off`, `heap-broken-off`) and gives back
  its frame memory. `pool-broken-off` ends the pool's threads and starts
  as many again. A thread that doesn't check the word within a quarter
  of a second, as in a loop of the host's, is ended where it is.
- A thread that traps stops the statement that waits for it. The
  statement says "it stopped: a thread of it:" and why, and what the
  session draws stops too.
- In a pool with nothing to do, each thread checks fifty times a second:
  47 of them take 2% of one core.
- A session that starts no thread does none of this. The compiler is 82
  bytes bigger for it, and the session's compiler 703.

The host in C has one thread for a session. A pool there has no threads,
and the code that asks for the work does it. `tests/session-threads.mjs`
has jobs that end only if every thread works on them at once. They are
defined again as they run, and stopped and trapped in a lock and in a
job.

The console (`apps/console.schwa`) is a session at a screen. It is an
app with the compiler in it, which calls `session-begin` and
`session-statement` as its own functions. The compiler tells it about
the session's definitions as text (`schwa/shown.schwa`). Its screen is a
library that knows no compiler (`desktop/console/view.schwa`), which the
desktop's consoles use too (see "A desktop" below). The app is
interruptible, so the browser's host runs it in a thread of its own
(`host/js/ggg-app.js`). The page's thread has the GPU and the keys. It
sends the app what happens, and draws each frame that comes back, the
records as the app wrote them. The app can't make a module or call
into one, so its host does that (`host/js/ggg-session.js`, the import
group "session"). Given what the compiler answered, the host makes the
pieces, runs what is to run, and tells the app each line that comes of
it. The compiler reads the libraries from the tree that the page came
from. The console runs the same way in a window under Node. In the
host in C, `host/c/session.c` does the same work. There a statement
runs in the app's thread and the screen waits for it, but Escape or
Control-G still stops it.

The session has the shell among its libraries, so it is an app being
written: its hooks, `app-draw`, `app-frame`, `app-pointer` and the
rest, are the session's to define. Each frame, the console tells its
host where on the screen the session's drawing goes. The host then
calls the session's shell as a host calls an app's: it gives the size,
calls `init` once, and then asks for a frame. The session's code has
the GPU, the fonts and shaders as an app has them, with a glyph atlas
of its own. Its frame goes to the page as a second layer, drawn over
the console's in that part of the screen; the shader is told where the
part begins. If what the session draws stops, by a trap or at Escape,
the console says so, and asks it for no more frames until you enter a
statement. The pointer over that part goes to the session's app.

The app and the code it runs share one thread. With everything that
the page sends, a key or a frame to draw, the page raises the word
that the session's code checks. The session's host answers the check
with a promise: the statement waits a turn, in which the app handles
what was sent, and then goes on. So the keys and the screen stay live
while a statement runs, and Escape reaches the app, which asks its host
to stop the statement. The screen waits only while a function of an
`(uninterruptible)` library works, mostly for less than a millisecond. A
second Escape ends one that hangs. This needs JavaScript Promise Integration
(JSPI), which lets the engine suspend a call. Without it, the screen
waits for the statement, and Escape still stops it. Two long statements can't
run at once: a statement entered while another runs is built at once,
and runs after it.

The Chez compiler has a session too (`meta/piece.ss`, `meta/repl.ss`;
`node tools/repl.mjs --chez`). What it runs can't be stopped, since
its code doesn't look at the word. The two compilers are held to each
other where they do the same thing: sent the same statements, they
must answer the same, a piece to the byte and a mistake to the word
(`tools/sessions.mjs`, `tests/pieces.schwa`). Only schwac says where a
function can run, so those lines are left out of the comparison. The
two differ when a statement changes more than a function's body. The
Chez compiler then builds every function of the session again, and of
the rest what names something that changed; `tests/depends.schwa` tests
what schwac does instead. What must be right in both is in
`tests/again.schwa`. Under schwac, the session's test
(`tests/session.schwa`, 148 statements) runs more than five times as
fast as under the Chez compiler.

- A function of the session's own is called through its place in the
  table. Defined again, it is the one that everything calls from then
  on, though its callers were built before it. A hook is called the
  same way, so `impl` gives a library's hook its body, and can give it
  another later in the session. A library's own functions are called
  directly: a library is as its file is.
- A statement is built whole or not at all. After a mistake the
  session is as it was, and only that first mistake is said. A name
  that isn't defined is a mistake. So two functions that call each
  other are defined in one `(begin ...)`, or the second is declared
  first, as a `hook`.
- Several statements can be entered at once, as a paste. They are built
  and run in turn, up to the first that has a mistake. Those before it
  stay, as if you had entered each alone, and those after it are left
  out. If the text itself can't be read, as when it has a bracket too
  many, none of it is built.
- An `import` brings in all the libraries it names, or none. If the
  second isn't there, or a file has a mistake in it, the session has no
  name of the first, and keeps nothing of what was loaded for it: no
  hook's body, no shader. So you can mend the file and import it again.
- The session knows what each of its definitions was made of: every
  name that was looked up as it was built. When a statement defines
  something again and it is not as it was, everything made of it is
  built again in the same statement, and what was made of that in
  turn, each after what it is made of. This covers a constant made of
  a constant, a buffer of a layout's size, a struct with a field of a
  struct, and a function that calls one whose parameters or result
  changed, or that has a macro or an inline function written out in it
  whose body changed. Nothing else is touched. If one of them no longer
  builds, the statement is refused. To change a global and what uses
  it together, define them in one `(begin ...)`: each form in it is a
  definition of its own.
- A global defined again with the type it had is only set to its new
  first value, as by `set!`. Any other definition written just as it
  was changes nothing. One that is built again because of another
  keeps what it holds, where that is the same: a global its value, a
  buffer its bytes, a table its elements. Where it isn't, it begins
  again: a buffer of a layout with one field more, or a global whose
  first value is a constant that has changed. A function with a new body
  takes the old one's place, and nothing is built again but what holds
  the function itself: a reference to it, or elements kept aside. One
  whose parameters or result are of other types gets a place of its
  own: a value of the old function that was kept still calls the old
  one. A
  field that a layout or a struct no longer has is taken out with it,
  and so is a name that a macro's use no longer makes.
- The answer to a statement says what it did:
  - "defined": a name that had no definition;
  - "redefined": a name that had one, and has another now;
  - "unchanged": a definition written just as it was, which did
    nothing;
  - "implemented": a hook that an `impl` gave its first body;
  - "reimplemented": a hook that had been given a body before;
  - "recompiled": what else was built again because of the statement;
  - "begun again": the variables and the memory among those, which no
    longer hold what they held;
  - "no longer defined": what the statement took out;
  - "imported": the libraries that an `(import ...)` brought in.

  A function that only has a new body is "redefined", and nothing is
  recompiled: its callers find it where the old one was. After the
  names, the session says where each function that it defined can run,
  if not on both the CPU and the GPU ("cpu-only", "shader-only"), and
  which shaders the statement wrote or rewrote (see "Shaders" below).
- A session has 16 MB for its buffers, data and strings; what is
  allocated as it runs comes after them. Each is placed when a
  statement first uses it. Once the 16 MB are used up, what has been
  defined again since gives its room back (see "A session has no end"
  below), and a statement that needs more than that is refused. A
  library's function that needs more is left out of the session, and
  naming it says why. If the library's own globals need it, the whole
  library is left out, which the import says.
- A session is a module's top file being written. Its statements, put
  in a file, build as any module does, with every call direct.

A session may have sessions below it, as a desktop has its apps: each
with a memory and a table of its own, and its own state, which has the
names of the sessions above it and names of its own, and none of a
sibling's. `session-child` begins one below the session that
statements are for, with libraries of its own besides, and statements
are for it then; `session-use` says which session they are for, by its
number, and `session-end` ends one, with those below it. At the
terminal those are `:child (ggg text)`, `:use 1` and `:end 1`
(`tests/tree.schwa`, with `tests/tree.txt`).

- What a session defines again is what the sessions below it call
  from then on, and what they made of it is built again in the same
  statement, each in its own session. If one of them no longer builds,
  the statement is refused, and says which session's it was: "then
  four of (repl 1) no longer builds". Every session is then as it was.
  A session that loaded a file is called by it: "then its of (apps
  widgets) no longer builds".
- A name that a session defines means one thing in every session below
  it: a session below can't define it again, and a session can't
  define a name that a session below it has already. Siblings may each
  have a name of their own that is the same.
- A name that a session only imports is lent to the sessions below it.
  One of those may define or import something else by that name, for
  itself and those below it, as if the name were not there: so an app
  that builds alone also loads below a desktop, whatever the desktop
  imports. What had been made of the lent name is built again with the
  new one, in the same statement.
- State is each session's own. One below begins with the definitions
  above it and their first values, and not with what the session above
  has set them to since; a global of the session above is set below as
  the one below's own.
- A library is loaded once, for all the sessions, and every session's
  memory has every library's piece, though only those that import it,
  or are below one that does, can name it.
- A hook's body is the nearest one up the tree. A session below
  another may give a hook of a library's, or of a session above it, a
  body of its own, as an app gives the shell's hooks theirs: that
  session and those below it call it, and nothing else does. A body
  that the first session gives the hook reaches every session that
  gave none of its own, and not the others. A body that a library
  gave is the hook's in every session, and can't be given another.
- Each session's shaders are its own, written for it as its pieces
  are: of the libraries that it reaches, by its imports and those of
  the sessions above it, and with a hook's body the one that it calls.
  A paint of a sibling's is in none of them, nor a paint of a library
  that only a sibling imports, though every session's memory has that
  library's piece. A line `shader` comes after a `to` that says whose
  it is, and a session is given the shaders that a statement made
  another of its own, and no others. Sand and Starlings, Widgets and
  Tailwind, each loaded into a session below the first beside the
  other, are each given the shaders of their modules, but for the
  numbers of the shaders and of a paint's place in the table
  (`tests/side.mjs`).

A session may take a program's files as its own: `session-load`, at
the terminal `:load (games tailwind)`, loads a module's top file into
the session that statements are for, as one statement. Its imports and
definitions are the session's, as if they had been typed, and the
libraries that it imports whose names begin with its own, `(games
tailwind field)` and the like, are loaded open: each keeps its names,
its imports and what it exports, as its file says, but its functions
are called through the table, and what it defines is defined again as
a session's is. Other libraries, ggg's, are loaded once for all as
ever. A library's file may be loaded so by itself, and is imported
then (`tests/load.mjs`, with `tests/load.txt`).

- Loaded again, the files are defined again form by form, as a
  statement's forms are: what is written as it was is "unchanged" and
  keeps what it holds, a global its value and a hook the body that it
  was given; what is not is "redefined", and what was made of it
  "recompiled". A variable whose first value is another begins again
  with that, and is "begun again" too. A load that doesn't build is
  refused whole, and says the file and line. A name that a file no
  longer defines stays.
- The forms of a load, and of a `(begin ...)`, are all defined before
  any is built, so a function may call one that is defined after it,
  as in a file.
- What is said is a line for each file, "loaded (games tailwind
  field): 35 defined", and then by name what was defined again.
- What an open library doesn't export is its own, and is not the
  session's to name. What it exports is defined again in the library:
  a statement that defines it is refused, and says where it can be.
- A statement may be for an open library: `session-in`, at the terminal
  `:in`, takes the library's name and then the statements, as many as
  come after it.

  ```
  :in (games tailwind fliers) (const red (rgb #x30d060))
  ```

  They have all the names that the library has, those that it doesn't
  export too, and what they define is defined there: this makes your
  plane's red nose and wing tips green, and says "redefined in (games
  tailwind fliers): red" and what was recompiled. A form to run
  answers its value, so `:in (games tailwind fliers) red` looks at what
  no other code can name. A new name is private to the library, since
  only its file says what it exports. A name that it exports is
  exported as it is now, a layout with its new fields. If something that
  uses it no longer builds, the statement is refused and everything is
  as it was. The file itself is not changed: loaded again, it brings
  back its own version of what it defines. `:in` is not a form of the
  language, so it can't be written in a file.
- Another program loaded into the same session is the session's too,
  in the same names: one that defines a name of the first again, as
  something that the first's code can't use, is refused, and says
  where: "games/tailwind.schwa:150 defines bonus again: then show no
  longer builds". A program of its own goes in a session of its own.
- Programs side by side go in sessions side by side, each giving the
  shell's hooks bodies of its own: Fireflies and Tailwind, each loaded
  into a session below the first, are played a frame of one and then a
  frame of the other, and each draws the frames of its own module.
- An open library is the session's that loaded it. One below has its
  names and its state, and can't load it again; a sibling loads one of
  its own, with state of its own.
- What a top file says of the module that is the session's,
  `(interruptible)` and `(shared-memory n)`, was said as the session
  began: a file that says otherwise is refused.
- A function that goes to a shader's memory is read as a shader makes
  it, with `(shading?)` so, and so is what it calls: `sin` is then the
  GPU's, and a `case` no table in memory. So such a function is
  shader-only, as a module's shaders have it, and not "could run
  nowhere" by its CPU form; Sand and Starlings load so.
- Tailwind loaded so draws the frames that its module draws, to the
  byte, alone and beside Fireflies (`tests/open.mjs`). Its nine files
  load in 18 ms and are 90 KB of pieces, made in 10 ms more; loaded
  again unchanged, in 3 ms, with no piece. A frame of its game takes
  10.7 µs of the CPU, against 9.2 µs as its module, a call through the
  table costing that much more (Node, the median of 3,000 frames).

A library that every session has, as they all have ggg's, is loaded
again in the same way, for all of them at once. Change how a button is
drawn in `ggg/ui/controls.schwa`, save the file, and enter `:load (ggg
ui controls)` in any console. The buttons of every open app, of the
desktop and of the consoles are drawn the new way from the next frame,
and each app goes on where it was:

```
> :load (ggg ui controls)
loaded (ggg ui controls): 1 redefined, 60 unchanged
redefined in (ggg ui controls): ui-button
recompiled: 2 functions in (ggg ui controls), 3 in (ggg ui lists),
3 in (ggg ui dates), 8 in (apps widgets)
```

- Each session keeps what its variables and memory hold, but for what
  is of another type or size now, or begins with another value. That
  begins again in every session, and the answer names it, "begun again
  in (ggg ui kit): ui-theme". A session's own body for a hook stays,
  though the library's changes.
- If an app no longer builds with the change, nothing changes anywhere,
  and the answer says which app and what of it: "(ggg ui lists) has no
  ui-tree-item to import now: then page-lists of (apps widgets) no
  longer builds". So it is with a mistake in the file.
- A name that the file no longer exports is gone, if nothing uses it. A
  new one is there for all that import the library, and a library that
  the file imports now and none had is loaded. A session that begins
  later has all of it as the file says.
- What a library's functions call of another library's, they call
  directly, which is why those of the libraries over the changed one
  are recompiled too. The compiler takes 2 ms for the button above,
  with four sessions open, and 7 ms for one field more in the theme's
  layout, of which 16 pieces are made. A library loaded again as it was
  takes 1 ms, and nothing is made (Node, medians of 30).
- Shaders are written again where they have changed, each session's its
  own. The sound of an app goes on by the new library, and so do its
  threads (`tests/desktop-reload.js`, `tests/desktop-sound.js`,
  `tests/desktop-threads.js`).
- `:in` is for the libraries that a session loaded as its own, and not
  for these: change the file. `(meta prelude)`, the language's own
  macros, isn't loaded again.

The compiler lays memory out and gives places in the table for all the
sessions at once: what one session placed is room that the others don't
use, of the 16 MB that they all have together. A statement that is
refused, at whichever of its pieces, gives back what it placed, and a
session that ends gives back all that it had.
So the data that a statement placed, and the places of a library's
functions whose value it took, go to every session, in a piece before
the statement's own, and a session's own pieces go to it and to those
below it. A lone session's answer is as it was; once there is a
session below, each piece comes after a line that says which sessions
it is for, `to` and their numbers, and a new session is said with
`session`, its number, the name its pieces go by, and the number of
the session above it: a host gives the new one a memory, a table, and
every piece that the one above was given, in order.

Not there yet: a session's threads in the host in C; a statement that
runs while another does; keys, the wheel and pasting for what a session
draws; and saving a session as a file.

A library's function that doesn't build in the session is left out,
and naming it says why: `thread-start` in a session begun without
`(shared-memory pages)`, for one.

Garbage-collected types are written in groups, each group the types
that refer to one another. To the engine a type is its group. So a
struct is the same type in every piece that has it only if each of
those pieces has just what the struct needs with it.

### A session has no end

You can work in one session, or in one desktop, for as long as you
like: open and close apps, define things again, load libraries again.
What is no longer used is given back as you go, and there is nothing
that you have to do.

- **The compiler's memory.** When an answer begins and enough has been
  made since the last time, the compiler frees what it no longer needs
  (`schwa/sweep.schwa`). That takes about 8 ms, once in some 2,500
  statements, in the compiler's own thread, so no app misses a frame.
  The compiler's memory stays at about 30 MB: it was as much after 900
  apps opened and closed, and after 60,000 statements.
- **The 16 MB of buffers, data and strings.** What a session had is
  free once the session has ended. What you define again takes new room
  first, since a program may still hold the address of the old one.
  Only once there is no new room is the old used again, the oldest
  first. The answer then says so: "there is no new memory left to lay
  out, so this took what buffers, data and strings had that are defined
  again since: a program that still uses one may go wrong until it is
  opened again".
- **The table of functions.** A function that is defined again keeps
  its place, and the places of a session that ended are given to the
  next functions.
- **The host's modules.** Each statement makes a few modules
  ("pieces"), and a session that begins later is given those of the
  libraries. The compiler names those that nothing needs any more, in a
  line that begins with `forget`, and the host lets go of them.
- **A console's lines.** A console keeps the last 5,000 to 6,000 lines
  that were said, and lets the older ones go.
- **The GPU's shaders.** This one is up to the browser. Chromium keeps
  about 0.2 MB for each shader that it has made, though nothing holds
  the shader any more, until the app's window is closed. So an app whose
  shader you have changed 1,000 times holds 200 MB more, until you close
  it and open it again. (Measured with the GPU in software, which is
  what Chromium has without a screen, in a page of WebGPU alone.)

What is there at one time is still limited: a statement that needs more
than the 16 MB with all else that is defined is refused.

`tests/forever.mjs` defines things again at random in sessions that
begin and end, until the 16 MB have been used many times over, and
checks after each step that everything still has its value. Then it
opens an app 300 times, changes a library 3,000 times and enters 24,000
statements, and checks that the compiler takes no more memory for it.
`tests/swept.sh` runs the tests of sessions with a compiler that frees
at every answer, and overwrites what it frees.

### A desktop

`host/web/desktop.html` is a desktop in a browser: a tree of sessions,
a window for each. Its first statement begins the tree; the desktop
(`desktop/desktop.schwa`) is loaded into a session below the first,
from its source. It draws the ground under the windows, a bar on each
window, and a taskbar along the bottom. F1 opens the launcher: type a
part of an app's name, and Return opens the app, as a page opens
another (`open-app`). The desktop says which app, by its file, and the
page has it loaded into a session below the desktop's, in a window of
its own. To try all that a desktop does, open Checks in the launcher: it
shows one check at a time, what to do and what you should then see.

- The compiler of the tree is the core, a module of its own
  (`desktop/core.schwa`, `./build core`): the session's compiler, with
  each session's shaders written in WGSL. It runs in a worker
  (`host/js/ggg-core.js`), and reads the tree's files from the server.
  It makes a module of each piece once, and sends it to each session
  that it is for, by a port of the session's own.
- Each session is run by a worker of its own (`host/js/ggg-window.js`),
  which is handed its window's canvas: it has its own memory and
  table, its own GPU device and its own shaders, and draws its frames
  on the canvas itself as the screen is ready for each, with no thread
  between it and the screen. The session's host makes its pieces and
  runs them (`host/js/ggg-session.js`), and `ggg.js` draws what it
  draws, a session in a module's place (`boot`, `options.session`).
  Once its app has given the shell's hooks their bodies, it is asked
  for frames and told what happens, as a module is.
- A window's shaders are made by its own GPU device, and each of their
  pipelines apart from all else that the GPU is given, by another of
  its threads: what the session asks of the GPU that needs a pipeline
  still being made waits for it, as its code can be made to wait, and
  nothing else of the session's runs meanwhile. So an app that opens
  with many long shaders holds up no other window. With Starlings
  opening beside Fireflies, Fireflies waited 278 ms at most between two
  frames, where it waited 3.6 s when every pipeline was made at once
  (headless Chromium, a GPU in software). A page's module makes its
  pipelines at once, as ever: its code can't wait.
- A window's canvas is as big as the window, or bigger, in steps of 256
  pixels: a window made bigger or smaller keeps its canvas, and each
  frame is drawn in the canvas's top left corner, as big as the window
  is. So while the next frame is being drawn, the window shows the
  last as it was, a part of it, or with room beside it, and not
  stretched to its new size; a canvas is made anew only when the window
  grows past it.
- A window whose session says something is to be heard
  (`ggg/sound.schwa`) is heard as a module is, by a sound side of its
  own (`host/web/ggg-sound.js`): the session's pieces, made again in
  the thread that the browser has for a sound device, with a memory
  and a table of their own. The compiled code is the same in both: the
  sound side costs only its own memory and its instances, about 4 MiB
  in Chromium here (most of it two of the 2 MiB pages that Linux gives
  memory in, for what is written in them). Every session has the
  sound's library, so the sound side is made when the session first
  says something is to be heard, and a window that says nothing has
  none: the desktop's own session, or Starlings. The page has one
  device for all the windows, made for the first that is heard, once
  a key or a button has been pressed, as a browser lets a page be
  heard then; what a window says before that is not heard. The
  window's worker holds what it says until its sound side is made,
  sends that every piece in order, and then what is to be heard,
  straight there.
- An app's window begins once the app is loaded: until then its
  session has the bodies that the desktop gave the shell's hooks, and
  would begin as the desktop does. An app that can't be loaded is
  said, and its window goes.
- The desktop says where the windows are, which is over which, how each
  is framed, and which has the keys, as one table (`ggg/windows.schwa`),
  and the page does as the table says. So all of it is schwa, in
  `desktop/desktop.schwa`:
  - A window that you click comes to the top and has the keys. Its bar
    moves it, and its edges and corners make it bigger or smaller. Two
    clicks on its bar have it fill the desktop, or put it back.
  - The buttons on a bar open the window's console, stop its app, put
    the window away, have it fill the desktop, and close it. Rest the
    pointer on a button, and a tip says what it does.
  - The taskbar has a button for each window. It brings the window to
    the top, or puts it away if it is there already. A window that is
    put away is given no frames.
  - A click of the right button on a bar, or on the window's button in
    the taskbar, opens a menu for the window. On the ground, it opens
    the desktop's menu, which also puts the windows side by side.
  - These keys are the desktop's, and no app is told of them: F1 for the
    launcher, Alt+N for the next window, Alt+M to put a window away,
    Alt+Return to have it fill the desktop, Alt+F to give it the whole
    screen, Alt+G to put the windows side by side, and Alt+W to close
    one. A row of a table in `desktop.schwa` says what each key does.
- What the desktop draws over and around the windows is on canvases of
  its own (`ggg/faces.schwa`): a strip for each window's bar, one for the
  taskbar, a small one for a tip, and one as big as the screen while a
  menu or the launcher is open. The page moves a window's bar and its
  app's picture together, so neither is ever a frame behind the other.
  The desktop draws all of them with its one GPU device, and a canvas
  whose picture is the same as before is not drawn again.
- Alt+C, or the arrow on a window's bar, opens a console for the
  window, beside it. What is typed there changes the app as it goes
  on. Try it with Fireflies: `(const ff-jar-r 60.0)`, and Return, and
  the jar is bigger. Alt+C goes back to the app, and to its console
  again; a console closes with its window.
- A console lists what the app has defined, in the order of its files.
  A click on a name shows its code as the file has it, comments and
  all, with what it was made of and what was made of it; a click on the
  code puts it where you type, to be changed and entered. Code of one
  of the app's own libraries, as most of Tailwind is, comes with `:in`
  and the library's name before it, which has it defined there:

  ```
  :in (games tailwind fliers)
  (const red (rgb #xd8402c))
  ```

  The file itself is not changed: to keep a change, make it there too.
- The console shows all that the app's session says, whoever asked: what
  it logs, a mistake, a statement typed elsewhere, and the last 200
  lines from before it was opened. `:load (games fireflies)` loads the
  file again, as it is on the disk now, and what changed in it is
  defined again. `:load (ggg ui controls)` does so with a library of
  ggg's, for every app and the desktop at once. An app waits while a
  statement of its session's runs, as the two share its memory; Escape
  breaks the statement off. Control-G in a console stops the console's
  app.
- The desktop has a console too: click the ground, then Alt+C. All of
  the desktop is defined again as it runs, so this says where the next
  window goes:

  ```
  (func (desk-place! [p (@ win-place)] [k i32])
    (desk-put! p 420.0 90.0 300.0 210.0))
  ```

  And `(const desk-bar-h 50.0)` makes every window's bar higher at once.

- The desktop, the windows' bars, the consoles and every app drawn by
  the widget kit share a theme, which one function of the desktop's
  writes. Alt+T is the next of the kit's four, and any other is typed
  in the desktop's console:

  ```
  (func (desk-theme! [t (@ theme)])
    (paper t)
    (set! (theme.accent t) (rgb #x2a6f97)))
  ```

  All of them are drawn in it from their next frame. An app in which a
  theme was chosen, as T does in Widgets and Monitor, keeps that one,
  until "Desktop" is chosen there. An app that draws in colors of
  its own, as the games do, is as it was. A desktop's theme that traps
  stops every app that is drawn in it; they go on once it is defined
  again. The kit asks for the theme by a hook, `theme-wanted!`, at each
  frame (`UI.md`, Themes), and the desktop gives that hook its body:
  what a session defines is what reaches the apps below it, and not
  what it sets a variable to.
- A console is an app like any other (`desktop/console.schwa`, 31.8 KB
  as a module), in a window with a thread of its own, so it goes on
  while its app doesn't. It has no compiler: what it asks of another
  window's session (`ggg/sessions.schwa`), a statement built and run,
  a list of what there is, the page passes to the core, and tells the
  console the answer. A statement is answered once the window's session
  has run it.

- What happens in a window goes to its app straight from the page, by
  the table that the desktop last said, and not by way of the desktop:
  the pointer and the wheel to the window under them, the keys, a paste
  and a copy to the one that has the keys. A key or a button that is
  down is let go in the app that was told of it, though the keys are
  another's by then, and only the window that has the keys may hold the
  pointer. From the pointer to the GPU, Tailwind takes 8.2 to 8.6 ms in
  the desktop, and 8.5 to 9.0 alone in a page (headless Chromium at 60
  Hz, three rounds of 300 moves): the wait for the next frame.
- With no desktop, or while it is broken or busy, the page sees to the
  windows itself. It draws plain bars with a few buttons, moves the
  windows and gives them the keys, and shows those that were put away;
  there is no taskbar, launcher or menu. So a statement can mend the
  desktop. Once it can be told again, the windows are as it last said,
  and it is told what was opened and closed meanwhile.
- The square on a window's bar, or Control-G, stops its app: the frame
  it is making is done, and it is given no more; it is told nothing of
  the keys and the pointer; and its sound is quiet. The window shows
  its last frame, and its bar and Monitor say "stopped". Its session is
  there as before, so a statement can look at what it has, or change
  it. The square is a triangle then, which has the app go on from where
  it was; it is told of a key that was let go meanwhile. Code that
  never ends keeps the window from answering, and after half a second
  is broken off at its next look, as every session is interruptible, on
  a memory that its threads share. In a stopped window that is a
  statement: its bar says "no answer for 3 s", and the button stops it
  until it is broken off. Pressed again before that, the button stops it
  at once, even inside a library that is `(uninterruptible)`.
- An app in a window has threads as it has in a page of its own: Galaxy
  is in the launcher, and a step of it on the machine's 48 threads
  takes 1.1 ms there and 1.0 to 1.1 alone. Stopped, its threads wait
  where they are, but while a statement runs. A thread that traps stops
  what the app draws, and a statement that mends it has it go on, with
  as many threads as before.
- Closing a window ends its session and those below it: their workers
  are ended, and their memories with them. A browser lets a worker that
  is at work go on for a while (Chromium for two seconds), so the word
  of the session is raised as well, and its threads stop at their next
  look, 5 ms after in a test.
- The core has a console of its own, which needs no desktop: a line at
  the foot of the page. Control-` shows it and puts it away. It shows
  itself when there is no desktop, and when something goes wrong that no
  open console tells. It takes a statement for the window that has the
  keys, or for the desktop if none has. `:load (games tailwind)` loads
  a file into that session, `:in (games tailwind field)` and a statement
  is for that library of its app's, and `:open (games tailwind)` opens a
  file in a new window.
  `?open=games/tailwind,apps/sand` opens apps as the page begins, and
  `?desktop=` leaves the desktop out.
- A window's bar says how it draws, of the last two seconds: frames a
  second; the screen's frames that it missed, a frame that comes two
  refreshes after its last having missed one, and so on; and how long
  from a key or the pointer until the frame that answers it is given to
  the GPU, at the mean: "60 fps · input 8.1 ms" for Fireflies in
  headless Chromium, or "58 fps · 3.3% missed" when it missed some. The
  page counts, and tells the desktop, which says it on the bar. A
  window that has drawn nothing for a second, as while a long statement
  runs in it, says so: "no frame for 3 s". The time for which it was
  stopped is not missed. The screen's refresh is what the page's own
  frames wait, mostly. When a window's frame is on the screen, no
  browser says, of a canvas drawn by a worker: the only measure a
  browser has (Event Timing) is the page's, and ends at the page's own
  next frame. The page tells a window when a key went down by its own
  clock, and the window's thread has one of its own, which began when
  the thread was made: the window counts from the page's, so what an
  app says of it ("host" "latency", Tailwind's ITS) is right in a
  window too.
- Each window draws with a GPU device of its own, and Chromium puts
  every device's work, and the screen's own, through one thread of
  its GPU process: where one of them waits there for the driver, as
  one now and then does, every window on the screen misses the
  refresh. So the windows ask that thread for as little as they can.
  A window that isn't seen, the core's own session's or any while the
  page is hidden, is given no frames. A frame the same as the last,
  when nothing else that is drawn has changed, is not drawn again,
  and the screen goes on showing the last: the ground, whose picture
  stands still, costs the GPU nothing. And a frame is timed only if
  its app asked how long one took (`gpu-took`), and otherwise one in
  30, as being told when the GPU has done one costs that thread a
  turn of its own, half again what the frame costs it. Tailwind in a
  window on the ground, on an NVIDIA GPU at 60 Hz, had that thread
  take 369 turns a second, and takes 127: as many as alone, 125.
- Monitor (`apps/monitor.schwa`), in the launcher, shows every
  window as a row of a table and a line on each of six charts. The
  page counts how each window draws, half a second at a time, and
  keeps each one's last two minutes (`host/js/ggg-watch.js`). An app
  that calls `watch-read` (`ggg/watch.schwa`) is sent all of that
  twice a second, and has the host write it into its memory, laid out
  as the library says. No other window is sent anything, and no other
  app pays a byte for it. Pages of the site that run apps tell each
  other of them by the browser's `BroadcastChannel`, while one of them
  has an app that watches: so Monitor in the desktop sees an app in a
  page of its own beside it, and Monitor in a page of its own sees a
  desktop's windows. Monitor's picture changes twice a second; its
  frames between are the same as the last, and not drawn again. It is
  55.8 KB.
- Two windows told the pointer and the keys apart, one closed, one
  stopped and gone on by their buttons, and one made smaller, each
  saying on its bar how it draws, are a test (`tests/desktop.js`); and
  so are the ground and two games that each draw
  (`tests/desktop-apps.js`); windows placed, dragged, filled and given
  the keys by the desktop, one of its functions defined again, and then
  broken and mended (`tests/desktop-windows.js`); the buttons of the
  bars, the taskbar, the menus, the launcher and the full screen
  (`tests/desktop-bars.js`); and Beeps in a window, heard as a coin as
  loud as its module's is, made a sound side by its first coin, which
  the desktop's own session never is (`tests/desktop-sound.js`); and
  Monitor, told of every window, itself marked, and of Tailwind alone
  in a page beside the desktop, and reading what it was told as the
  host wrote it (`tests/desktop-monitor.js`); and a console, which
  changes Fireflies, shows and edits what it is made of, and stops a
  statement that never ends, with the desktop's own, which mends the
  desktop after a statement broke it (`tests/desktop-console.js`); and
  a theme that Widgets, Monitor, a console and the bars all follow,
  that Widgets leaves for one of its own, and that is broken and mended
  (`tests/desktop-theme.js`); and Galaxy with every thread of the
  machine at one job at once, its own job made one that never ends and
  mended, and a thread that waits while its app is stopped and ends
  with its window (`tests/desktop-threads.js`). Each is run in headless
  Chromium by `tools/shot.mjs`, which clicks and types for it as a
  person would, with the browser's own mouse and keys.

Not there yet: the host in C; and Monitor told of the apps by the host
in C and by the window under Node, which tell it nothing yet. Opening
Starlings still holds the other windows up a little: what is left is
likely its shaders being read, which the GPU does in one thread for all.

### schwac, the compiler in schwa

schwac is written in schwa (`schwa/`). It runs as a program on the
command line, and inside an app that has a compiler in it, as the
console does; a game has none of it. It is the compiler that `./build`
runs. The Chez compiler builds it whenever its sources change. It can
also build itself, to the same bytes, and the tests check that it does.

- `schwa/forms.schwa`: what source is once it is read. A form is the
  address of a record: a symbol (one for each name), a whole number, a
  float, a string, or a pair with the line it was read on. An
  identifier is a name that a macro's template wrote, and knows which
  use of the macro it came from.
- `schwa/reader.schwa`: text into forms.
- `schwa/float.schwa`: a number written in decimal, read as the float
  nearest to it, whatever its digits. Few digits and a small power of
  ten take one multiply or divide of floats. Anything else is worked
  out in whole numbers of as many bits as it takes.
- `schwa/instrs.schwa`: WebAssembly's instructions as a table: each
  one's name, its bytes, the shape of what follows them, and the types
  it takes and leaves. An instruction is a number: `op-i32.add` is one.
- `schwa/wasm.schwa`: a module as a tree: rows of its types, imports,
  functions and the rest. A function's code is a row of instructions,
  each of which may hold the instructions that compute its operands.
  The compiler makes this tree of a program, with no text in between.
- `schwa/encode.schwa` writes a tree as a module's bytes, and
  `schwa/decode.schwa` reads a module's bytes into a tree, both by the
  one table. `schwa/bytes.schwa` reads and writes the bytes themselves.
- The compiler itself:
  - `schwa/words.schwa`: the words it knows, as numbers;
  - `schwa/defs.schwa`: types, definitions and libraries;
  - `schwa/macro.schwa`: macros, each use written out as the form it
    stands for;
  - `schwa/expand.schwa`: the expander, which makes a function's forms
    into instructions and finds every form's type;
  - `schwa/build.schwa`: what reads a file's definitions and those of
    the libraries it imports;
  - `schwa/link.schwa`: the linker, which makes a module of what the
    host is given, or a piece of a few definitions for a session.
  - `schwa/trim.schwa`: takes out of a function's code what it can do
    without, as the linker comes to it: jumps, variables that are read
    once, tests of tests;
  - `schwa/suggest.schwa`: what was meant, where a name is not defined.
- `schwa/shade.schwa`, `schwa/fits.schwa`, `schwa/wgsl.schwa`,
  `schwa/spirv.schwa` and `schwa/msl.schwa`: shaders, where a function
  can run, and the three shading languages (see "Shaders" below).
- `schwa/session.schwa` and `schwa/repl.schwa`: a session (above).
- `schwa/fail.schwa`: a mistake in what is being built is thrown, with
  what is wrong and its file and line. Whoever asked for the work
  catches it: a program says it and returns a status, and an app can
  show it and carry on.
- `schwa/schwac.schwa` is the compiler as a program:

  ```bash
  node tools/run.mjs out/schwac.wasm tests/compile/one.schwa out/one.wasm
  ```

  After the two files you can name the languages of the module's
  shaders: `wgsl`, `spirv` or `msl`, or several joined by `+`, as
  `wgsl+spirv`.
  `names` keeps the names of the module's variables, for a debugger.
  `--lib FOLDER` adds a folder to look for libraries in.

It is a rewrite, part by part, of the Chez compiler. It builds itself:
the module that it makes of its own sources is the one that the Chez
compiler makes of them, to the byte, and that module, built by itself,
builds itself the same again. Its sources are about 31,400 lines
(34,200 with the libraries they import), and its module,
`out/schwac.wasm`, is 345 KB. Under Node it builds itself in about a
tenth of a second, start to finish; the Chez compiler takes eight
times as long.

It has all of the language:

- functions, calls and inline functions; globals, hooks, functions as
  values, and tail calls;
- numbers, every operator on them and the conversions, and what is
  worked out of numbers that are written out;
- `let`, `if`, `set!`, `begin`; blocks, loops and the jumps that leave
  them, `case` and `return`; several values at once;
- constants, buffers, data, strings and layouts, placed in memory where
  something first names them; instructions by their own names; macros,
  with all that "Macros" above says;
- libraries, their headers, imports, exports and layers, and the
  prelude;
- tags, `throw` and `try`, and `try_table` as WAT has it, with the
  exception itself as a value;
- what the host gives: functions, tags, a global and a memory;
- vectors, their lanes, the operators and conversions on them, and the
  instructions that name a lane;
- shared memory: a module whose memory is the host's and is shared
  between threads, with its data kept aside and a start that fills the
  memory once; and the atomic instructions;
- tables, the module's own and the host's, what is in them as the
  module starts, elements kept aside, and calls through a table;
- garbage-collected types: structs and arrays, a struct that is a subtype
  of another, references to them and to functions of a signature,
  nullable or not, and the instructions that make, read, set, test and
  cast them; a jump on what a reference turns out to be; an array made
  of data or of elements kept aside;
- memories besides the module's own, one with i64 addresses among
  them; data kept aside; and a global's first value made of constants
  as the module is made, or a vector;
- a test's `test` and `check`.

A jump names its block by a record in the tree. The encoder writes it
as how many blocks out the block is, which isn't known until the code
around the jump is. The module's types are written as the Chez
compiler writes them: those that refer to one another in one group. A
reference's type is a record until the module is linked; then it has a
number.

The Chez compiler prints a module as `.wat`, and `meta/asm.ss` then
assembles that text, read by WAT's own rules: it knows the subset that
schwa prints. schwac writes no text. It builds a module as a tree and
writes the bytes from that, which are the bytes that the Chez
compiler's text assembles to.

`meta/instrs.ss` is WebAssembly's instructions as tables. The expander
checks operands against them, and the assembler writes bytes from
them. schwac has the same table in `schwa/instrs.schwa`. The tests also
hold the tables to sources outside: the vector instructions' numbers to
the list that the proposals give (`tests/simd-opcodes.txt`), the atomic
instructions' numbers to the threads proposal's
(`tests/atomic-opcodes.txt`), and every instruction's operands and
result to the engine, which is given a module that uses each one once
(`tests/instrs.ss`).

Some things only schwac does: it builds modules that are
interruptible, writes shaders, and has vectors of two and of three
lanes, `lanes` that picks two or three lanes, and a vector made of
parts. Built for no host, every program of the tree that uses none of
these comes out of it as the module that the Chez compiler makes, to
the byte: apps, games and tests. `./build` builds all the apps and
games in about half a second, each in a Node process of its own:
Fireflies in four hundredths of a second, start to finish, where the
Chez compiler takes a third of a second.

The Chez compiler is still there: it builds schwac (see "To build"),
and the tests hold the two to each other. `tests/meta.ss` checks what
the Chez compiler refuses. And it is the one that writes a module as
text (`./build wat fireflies`).

What the two say of a mistake is held to one text,
`tests/mistakes.txt`: the same words, and the line that the mistake is
on, for each program of `tests/mistakes.schwa`. A mistake in a file's
header is held the same way: `tests/headers.mjs` builds each file of
`tests/fixtures/headers.schwa` with both, and what they say is held
to `tests/fixtures/headers.txt`. schwac goes on after a mistake:
it leaves out the definition that has it (of a function with a
mistake in its body, the body), and builds the next. It says up to
20 mistakes, in the order of the definitions, a library's before
those of the files that import it, and none that only follows from
one it said. It then writes no module, and its status is 1. The Chez
compiler, and a session, stop at the first. schwac alone also checks
the functions that a module did not take, once the module's bytes
are made: a mistake in a function that nothing calls is said too.

Where a name is not defined, both say which library exports it, or the
nearest name that is there (`schwa/suggest.schwa`, `meta/suggest.ss`).
And both take the same things out of a function's code once it is made
(`schwa/trim.schwa`, `meta/trim.ss`). Each pair holds the same rules in
the same order, so change both together: `tests/compile.sh` compares
their bytes, `tests/mistakes.mjs` their words, and `tests/trimmed.mjs`
holds what trimmed code returns to JavaScript.

Each part is held to the Chez one it replaces (`tests/programs.sh`):

- The reader reads every file of schwa in the tree, its own among
  them, into what the Chez compiler's reader makes of the same file.
  It reads over four thousand floats too, the ones that rounding gets
  wrong among them, each to the bit. The Chez compiler's reader
  (`meta/reader.ss`) is schwac's reader written again in Scheme. It
  isn't Chez's own reader, which reads Scheme, where a dot makes a
  pair and `#;` starts a comment. So the two say a mistake in reading
  in the same words, on the same line.
- The decoder reads every module that the tests build, the one with
  every instruction among them, and the encoder writes each back as the
  bytes it was. So the encoder writes what Chez's assembler writes.
- A test builds a module's tree by hand, encodes it, and runs it in
  the engine.
- The table of instructions is held to the Chez compiler's
  (`tests/meta.ss`).
- The two compilers build every file of `tests/compile/`, and must make
  the same module of each, to the byte (`tests/compile.sh`). A file is
  added there for each part of the language that schwac learns. The
  same test has both build every program of the tree that both can
  build, and has schwac build itself, twice over.

To make the same bytes, the Chez compiler does its work in the order
the source is written, though Chez's own `map` goes through a list
from its end. What one of its own tables holds is taken in the order
it was defined in, or sorted by name.

A mistake shows the form it is in and the form around that, as the
Chez compiler's does. A float there is written as the shortest decimal
that reads back as the same float (`schwa/float.schwa`). Schwa's
writer of floats is held to Chez's on every float that the reader's
test reads.

## Drawing

A drawing function writes a 32-byte record: a kind (box, segment,
polygon or glyph), a paint, four coordinates and two more numbers. A
frame is its records in order, and the host draws them all in one
instanced call. The shader makes a rectangle for each record. It covers
the rectangle's pixels by their distance to the record's shape, and
colors them by the record's paint: a color, a gradient, or a function
of the app's own (see "An app's own paints" below). What doesn't fit in
a record, such as a gradient's stops or a polygon's points, goes to a
second buffer, the extras.

The drawing functions are in `ggg/gfx.schwa`. Coordinates are logical
pixels from the screen's top-left corner.

- Shapes: `fill-box`, `fill-round-box`, `stroke-box`, `fill-circle`,
  `stroke-circle`, `draw-line`, `pen-to` and `line-to`, and a polygon
  by `poly-begin`, `poly-point` and `poly-fill`.
- Paints: `rgb`, `alpha`, `mix`, `linear-gradient`, `radial-gradient`
  and `shaded`.
- `with-translation` moves the origin, and `with-clip` keeps what is
  drawn within a box.
- `with-transform` (`ggg/transform.schwa`) moves, turns, sizes and
  mirrors everything drawn inside it, as a group. Groups can be inside
  groups: a hand moves with its forearm and still turns about its own
  wrist. Text in a group is drawn from the glyphs that the atlas
  already has, so a word that grows or turns needs no new ones. A
  module that doesn't import the library has none of its code, on the
  CPU or the GPU.
- `draw-onto` (`ggg/onto.schwa`) draws with gfx onto a texture instead
  of the screen. A shader of the app's own can then use the texture as
  a label on an object in a 3D scene.
- An image (`ggg/image.schwa`) is a paint too: pixels in the module's
  memory, stretched over any shape by the same shader, in order among
  the frame's other shapes.

Text is UTF-8. Each glyph is a record too, whose coverage the shader
reads from an atlas. The host draws a glyph into the atlas the first
time the app draws or measures that character, so the atlas holds only
characters that were shown. A font is made with `font-init!`, from a
CSS family, a size and a CSS weight. Every font has these characters:
ASCII's printing characters, Latin-1 Supplement, Latin Extended-A,
General Punctuation up to the single guillemets (spaces, dashes,
quotes, the ellipsis), the euro sign, and the signs ≠ ≡ ≢ ≣ ≤ ≥. That
covers German, French, Polish, Czech, Hungarian and similar languages.

Any other character is drawn as one stand-in, the font's U+FFFD, unless
the module imports `ggg/unicode`. Then each character is drawn as
itself, in the font or in another font that has it: Greek, Cyrillic,
Chinese, Japanese and Korean, arrows and symbols. The glyphs go one
after another from left to right. Letters that join or change order,
and marks placed on letters, are not shaped. `ggg/unicode` takes 40
bytes for each character of each font, as the characters are first
drawn. A module that doesn't import it has none of its code. Bytes that
are not valid UTF-8 are always drawn as the stand-in.

`draw-text` and `text-width` take a string, and `draw-chars` and
`chars-width` take UTF-8 bytes. `char-advance` and `char-box` return a
character's advance and the box of its ink. `font-ascent`,
`font-descent` and `font-height` return a line's measures. `char-at`
(`ggg/base`) reads one character of UTF-8 and returns how many bytes it
takes.

### Shaders

A shader is made of schwa functions. It uses the same language, the
same constants, layouts and helpers as the code beside it, so there is
no second file in a second language to keep in step. The shader that
draws a frame's records is at the end of `ggg/record.schwa`:

```scheme
(shader-memory gpu-recs rec "records")          ; a buffer of the GPU's

(func (plain-corner [corner i32] [which i32])   ; a record's corner
  -> (f32x4 i32 i32 f32x4 f32x2)
  (let ([r (+ gpu-recs which)]
        [head (rec.head r)]                     ; by the CPU's own layout
        ...

(hook (rec-corner [corner i32] [which i32])     ; what a library above
  -> (f32x4 i32 i32 f32x4 f32x2)                ; may give another body
  (plain-corner corner which))

(shader rec-shader rec-corner rec-pixel)
```

A hook works in a shader as it does elsewhere: `ggg/transform.schwa`
gives the two hooks bodies that turn and size a record's group, and a
module that doesn't import it has the plain shader.

Nothing in a function's definition makes it a shader. A module names
its shaders, as many as it needs:

- `(shader name function)` is a compute shader. Its function runs for
  each cell of a grid.
- `(shader name vertex fragment)` is a shader that draws. The vertex
  function places each corner of what is drawn, and the fragment
  function colors each pixel.

The compiler (`schwa/shade.schwa`) writes those functions, and every
function they call, for the GPU. It works from the same code that it
makes of any function. So a macro, a constant and an inline function
mean the same in a shader as anywhere else, and a function of numbers
runs on both the GPU and the CPU. The shader's name is a constant, the
shader's number. The module's code passes that number to its host to
say which shader to run.

What a GPU can't do is refused where it is found, by name. A shader
reads and sets no global, and nothing it calls may call it back. Its
numbers are `i32`, `f32`, and vectors of two, three and four of each.
An `inline` function that calls itself last, with `return_call`,
becomes a loop where it is written out, in a shader too.

The aim is that whatever a GPU can do, a shader in schwa can say: every
instruction on those numbers, the GPU's built-in functions and
textures, every kind of memory it has, and every way it has of writing
pixels to what is drawn on. [SHADERS.md](SHADERS.md) is the ledger of
that, with what is still owed. The schwa manual says how to
[write a shader](schwa-manual/shaders.md), how to
[draw with it](schwa-manual/gpu.md), and what makes it
[fast](schwa-manual/fast-gpu.md).

- **A shader's data is in shader memories.** A GPU buffer is a
  shader memory, `(shader-memory name type)`, holding things of a
  type. Its name is the place of the first thing. A place says which
  memory it is in, so the instructions that read and write memory, and
  a layout's fields, work there as they do on the module's own memory:
  `(rec.head (+ gpu-recs k))`. So the CPU writes a record and the
  shader reads it by the same layout. `(shader-memory name type "its
  name")` is a memory that the host knows by another name. The
  compiler knows no buffer by name: each shader lists the memories it
  uses ahead of its text, and the host binds them by their names. The
  memories of the shader that draws records, and their names, are
  agreed between `gfx.schwa` and the host. A shader memory is not the
  CPU's: the module's own code can't use it.
- **A shader reaches its memory by places.** A GPU buffer is made of
  32-bit words and has no byte addresses. A place there, such as `(+
  gpu-recs k)`, is kept as the number of its word. A field or a load
  then finds the word with no arithmetic in the shader's text, and
  nothing in such code works in bytes. Adding a number to a place moves
  it by whole things. Two places of one type can be compared or
  subtracted. A memory of `u8` or `u16`, or a place of bytes, `(@ u8
  name)`, reads its value out of a word by a shift.
- **Where a function runs** depends on what it is made of. Nothing in
  its definition says it.
  - A function of numbers alone runs on both the GPU and the CPU.
  - A function is shader-only if it uses a shader memory, calls one of
    the GPU's built-in functions, or calls a shader-only function. The
    module has none of its code, and a call to it from the module's
    own code is refused. Its value is still a function value, an entry
    in the module's table with no code behind it: that is how the
    module passes a function to a shader.
  - A function is cpu-only if it reads or sets a global, uses the
    module's memory, calls the host, calls itself, or has an
    instruction that no shader has. A shader that calls one is
    refused.

  A build finds these out as it comes to them. A session says them of
  each function as it is defined, with the reasons, by name:

  ```
  > (func (fill [x i32] [y i32]) (i32.store (+ counts x) y))
  defined fill
  shader-only: fill (goes to counts, a shader's memory)
  > (impl (app-frame [now f64]) (set! t (f32 now)))
  implemented app-frame
  cpu-only: app-frame (sets t, a global; has f32.demote_f64, that no shader has)
  ```

  A session says nothing of a function of numbers alone. The reasons
  go on one line where they fit, and one to a line where they don't. A
  function that could run nowhere, because it uses a shader memory and
  reads a global, is refused, with both reasons.
- **The stages.** A compute function takes its cell, across and down.
  It may also take four numbers given to the run, as an `f32x4`. A
  vertex function takes the corner's number (0 to 5, for a rectangle's
  two triangles, unless the form says `(corners n)`) and the number of
  the thing drawn. It returns where the corner is, an `f32x4`, and then
  the values that each pixel is given. A fragment function takes where
  the pixel is and those values, and returns the pixel's color. It may
  instead return a color for each texture it draws on, and after those,
  if it likes, the pixel's depth (an `f32`) and its sample mask (an
  `i32`).
- **What else a shader's form says.** After its functions come forms,
  one for each setting:
  - `(group across down)`: how many cells of the grid run together, 8
    by 8 unless said.
  - `(flat name ...)`: values that a pixel takes as the first corner
    of its triangle returned them, named as the fragment function
    names them. A float that is not named so is blended between the
    three corners, as a GPU does by default. Whole numbers are never
    blended.
  - `(linear name ...)`, `(centroid name ...)`, `(sample name ...)`
    and `(either name ...)`: the GPU's other ways to interpolate.
  - `(clips n)`: the last n floats that the vertex function returns
    are distances inside planes, past which nothing is drawn.
  - `(dual)`: the fragment function's first two colors both go to the
    first target's blend.

  The compiler passes any other form to the host as it is: `(corners
  3)`, `(shape strip)`, `(blend add one one)`, `(depth less)`,
  `(stencil equal keep)`, `(cull back)`, `(vertices name stride
  parameter format place ...)` (`ggg/gpu.schwa` lists them). A compute
  function may take a cell of three numbers, for a 3D grid, with
  `(group 4 4 4)`. A vertex function may take, after its two numbers,
  values that buffers give each corner, which the GPU reads for it.

  ```scheme
  (shader rec-shader rec-corner rec-pixel (flat box ab))
  (shader steering steer (group 64 1))
  ```
- **A function is passed to a shader by its value**, as to anything
  else: its entry in the module's table, a number in a buffer. A GPU
  has no table, so in a shader a call through a value is a `switch`
  among the functions of that signature whose value was taken.
- **The host decides the language.** A browser's GPU takes WGSL,
  Vulkan takes SPIR-V, and Metal takes MSL. The compiler writes the
  shaders in the languages it is told, by the word after the two files
  (`out/schwac-native file.schwa out.wasm wgsl`): `wgsl`, `spirv`, or
  `msl`, or several joined by `+`, as `wgsl+spirv`. `./build` writes
  `wgsl` unless the environment variable `FOR` names others
  (`FOR=wgsl+spirv ./build starlings`), and `./build spirv` and
  `./build msl` build the apps for the other hosts. Each language's
  shaders go beside the module's code, in a section named for the
  language. A host looks for its section before it makes an instance,
  and refuses a module that draws and has none.
  A module built for no language has no shaders in it, and is
  otherwise the same. A module with the compiler in it asks its host
  which language it takes, `(gpu-shading)`. Its session's shaders are
  written in that language and sent with the session's first pieces.
  It has the writers of the languages that it was itself built for,
  which it asks with `(built-for? spirv)` as it is built.
- **Each language is one file.** `schwa/shade.schwa` goes through a
  shader's code once. It knows what a shader may have, refuses the
  rest by name, and writes nothing. For each thing in the code, it
  calls the language in hand, a record of functions:
  - `schwa/wgsl.schwa` writes plain, long text: each value is a `let`
    of its own, in the order it is computed.
  - `schwa/spirv.schwa` writes SPIR-V's words: a number for each
    value, and no names.
  - `schwa/msl.schwa` writes MSL, text again. Its functions are the
    functions of one struct, because MSL has no variable outside a
    function.

  Another language would be another such file. In all of them, a name
  given one value, as a `let`'s is, is that value, and a name that is
  set again is a variable. The compiler counts the instructions that
  set each name as it makes them. A block that nothing can jump to is
  just its code, and a block with a name is a loop that is left at its
  end.
- **Atomic instructions.** The cells of a run go at once, and when two
  write one word, either may win. A compute shader has WebAssembly's
  atomic instructions for that, on a shader memory as on the module's
  own. `(i32.atomic.rmw.add (+ tally k) 1)` adds to a word and returns
  what it was, which no other cell gets. So do `sub`, `and`, `or`,
  `xor`, `xchg`, `cmpxchg`, `load` and `store` of an `i32`. A memory
  that a shader uses with one of them is atomic in all of that shader,
  its plain loads and stores too. To another shader that only reads
  it, it is an ordinary memory. So the flock's birds are listed by the
  cells of space they are in, many at a time: each bird puts itself at
  the head of its cell's list with `i32.atomic.rmw.xchg`, and keeps the
  old head as its link (`apps/starlings.schwa`).
- **Other kinds of shader memory.**
  - `(shader-memory name i32 64 own)` is 64 words that each run of a
    shader's function has to itself, all 0 at the start: room to work
    in, which no buffer is.
  - `(shader-memory name i32 256 group)` is shared by the cells of one
    workgroup. They wait for each other with
    `(shader-workgroup-barrier)`, which every cell of the group must
    reach. The compiler refuses one, by name, where only some cells
    would reach it.
  - `(shader-memory name i32 16 uniform)` is a buffer of that size
    which shaders only read, and which a GPU may read faster.

  All of them are read and written as any memory is. A fragment
  function may write memories, atomically too. A vertex function only
  reads them: a GPU lets it write none.
- **The GPU's built-in functions.** `(shader-func (name [x f32]) -> f32
  "sin")` names something the GPU has built in, by the GPU's name:
  - any of its functions of numbers and of vectors (a `v128`
    parameter takes any lanes);
  - a value that a stage is given, as a function of no arguments:
    `(shader-func (facing) -> i32 "front_facing")`;
  - something that returns no value, such as `"discard"`.

  One that works on a word of a memory takes the word's place first,
  `[at (@ i32)]`, in any of a shader's memories, as an instruction
  does: `(shader-atomic-max (+ tally i) x)`. One that works on a whole
  memory takes its name: `(shader-words tally)`. `ggg/shader.schwa`
  names them all, each as `shader-` and its name. Each is for the
  stages that have it, and is refused in a function that another stage
  reaches. Where a GPU lacks something that must be asked for
  (subgroups, `(clips n)`, `(dual)`, `shader-primitive-index`), the
  host refuses the shader by name.
- **One function, two ways.** `(shading?)` says whether the code is
  being made for a GPU. It is known as the module is built, as
  `(interruptible?)` is. `sin`, `cos`, `asin`, `acos`, `atan2`, `ln`,
  `log2`, `log10`, `exp` and `pow` of `ggg/math.schwa` ask it: in a
  shader they are the GPU's built-in functions, and on the CPU they are
  computed in schwa. So do `dot3`, `cross3`, `length3`, `unit3` and their kin in
  `ggg/shader.schwa`, which are one GPU function in a shader and a few
  instructions on the CPU.
- **Vectors.** A compare of vectors gives a mask, as on the CPU.
  `v128.bitselect` chooses by it with no branch, and `v128.any_true`
  and `i32x4.all_true` test it. A `case` whose keys are close together
  becomes the GPU's own jump table, a `switch`. `tests/twin.schwa` runs
  66 checks, covering every instruction that a shader has, on the GPU
  and on the CPU, and the two must agree.

### Buffers and compute shaders

A module has buffers of its own on the GPU, and runs its compute
shaders over them (`ggg/gpu.schwa`):

- `(gpu-buffer words)` makes a buffer.
- `(gpu-write buffer at from words)` writes it from the module's
  memory. `(gpu-buffer-of type count)` and `(gpu-write-of buffer type
  from count)` do the same, counted in things of a type, not in words.
- `(gpu-bind name buffer)` says which buffer the shaders use as the
  shader memory of that name. A module may say it again, to swap two
  buffers that are read and written in turn. `gpu-bind-to` does the
  same with the name as a string.
- `(gpu-compute shader across down a b c d)` runs a compute shader for
  each cell of a grid, ahead of the frame being drawn, with four
  numbers for a function that takes them. `gpu-compute-deep` does the
  same over a 3D grid.
- `(gpu-read buffer at words)` asks for words of a buffer back. A GPU
  answers when its work is done, so the words arrive later, at the
  shell's hook `app-read`, in the module's memory.
- `(gpu-take buffer at to words)` waits for the GPU and reads the words
  at once. It is for a command-line program, which the hosts in C run
  with no window: `out/ggg-metal NAME -- ARGS...`. On a page, which may
  not wait, it does nothing and returns 0.
- `(gpu-most-words)` is the size of the biggest buffer the GPU allows,
  in words.
- `(gpu-free buffer)` frees a buffer, or a texture.

What a shader writes stays on the GPU, for the shaders after it: a
paint reads it as it colors.

You can do all of this at the console, one statement at a time. The
escape count of the Mandelbrot set is an ordinary function, which the
prompt answers on the CPU. A compute shader runs it for each cell, and
a paint colors by what that wrote:

```scheme
> (func (escape [cr f32] [ci f32]) -> i32
    (let ([zr 0.0] [zi 0.0] [n 0])
      (while (and (< n 300) (<= (+ (* zr zr) (* zi zi)) 4.0))
        (let ([r (+ (- (* zr zr) (* zi zi)) cr)])
          (set! zi (+ (* 2.0 (* zr zi)) ci))
          (set! zr r))
        (inc! n))
      n))
defined escape
> (escape 0.0 0.0)
300
> (shader-memory counts i32)
defined counts
> (func (mandel [x i32] [y i32] [with f32x4])       ; cx cy step across
    (i32.store (+ counts (+ x (* y (i32 (lane with 3)))))
               (escape (+ (lane with 0) (* (lane with 2) (f32 x)))
                       (+ (lane with 1) (* (lane with 2) (f32 y))))))
defined mandel
shader-only: mandel (goes to counts, a shader's memory)
> (shader mandel-counts mandel)
defined mandel-counts
the shader mandel-counts is written, with escape, mandel
```

Then you add a paint that reads `counts`, a buffer bound to that name,
and an `app-draw` that runs the shader and paints with the paint. If
you define `escape` again, it changes on the CPU and the GPU at once.

### Textures and render passes

A texture is texels in rows, which a GPU samples between. A shader has
one as a name, `(shader-texture name word ...)`. The words say what it
is: a 2D texture of floats unless they say otherwise (`row`, `volume`,
`cube`, `layers`, `i32`, `u32`, `depth`, `samples`, `(storage
format)`). They also say how it is sampled (`nearest`, `linear`,
`mips`, `repeat`, `mirror`, `clamp`, `(compare less)`, `(anisotropy
n)`). The GPU's built-in functions read and write it, with its name
first:

```scheme
(shader-texture picture mips)
(shader-texture board (storage rgba8unorm))

(func (show-pixel [at f32x4] [uv f32x2]) -> f32x4
  (shader-sample picture uv))                 ; between its texels

(func (stamp-cell [x i32] [y i32])
  (shader-store board (i32x2 x y) (f32x4 1.0 0.5 0.0 1.0)))
```

The module makes textures and binds them to names, as it does buffers
(`ggg/gpu.schwa`):

- `(gpu-texture "rgba8unorm" w h)` makes a texture. `(gpu-texture-of
  format w h layers levels samples volume)` makes one with layers (or
  the slices of a volume), mip levels, or several samples to a pixel.
- `(gpu-paint texture level layer from bytes w h)` writes a level of a
  layer from the module's memory.
- `(gpu-mips texture)` makes the smaller levels.
- `(gpu-bind picture texture)` binds it to the shader's name.

Shaders that draw may draw on textures, in a pass, ahead of the frame:

- `(gpu-pass color depth clear)` begins a pass. `(gpu-pass-on color
  layer level depth clear)` begins one on a level of a layer. With 0
  for the color, a pass draws depths alone, as for shadows.
- `(gpu-pass-also color)` adds one more texture to draw on.
- `(gpu-pass-resolve color)` names the texture that a multisampled
  pass is resolved into. `(gpu-pass-resolve-on color layer level)`
  resolves it into a level of a layer of a single-sample texture, of
  the pass's format and of its size at that level.
- `(gpu-pass-draw shader count)` draws, and `(gpu-pass-end)` runs the
  pass.

The frame's own shaders, or a paint, then sample what was drawn. A
texture of layers is drawn on a layer at a time, a pass each, and read
by `shader-texel-layer` and `shader-sample-layer`.
`tests/pictures.schwa` does all of this, including a multisampled pass
resolved into a texture's second level, and three layers drawn one by
one and read back.

A draw may number its corners by a buffer's words, so that a corner
that triangles share is computed once (`gpu-pass-draw-by`,
`draw-with-by`). It may draw as many things as a buffer says
(`gpu-pass-draw-from`), as `gpu-compute-by` runs as many groups of
cells as a buffer says. It may begin at a given thing
(`gpu-pass-draw-range`, `draw-with-range` and the `-by-range` forms):
the vertex function is told the things' numbers from there, and the
`(instances ...)` buffer is read from there, so one buffer can hold the
things of several draws. A pass also has a stencil, a viewport and a
scissor rectangle (`gpu-pass-view`, `gpu-pass-clip`), and the rest of a
GPU pipeline's settings. A texture can be read back
(`gpu-read-texture`) and made from an image file (`gpu-image`). A
shader's run is timed by the GPU's own clock (`gpu-time`), and a frame
by the host's (`gpu-took`). `tests/meshes.schwa` does these.

`(draw-with shader count)` draws with a shader of the app's own in the
frame on the screen, over what the frame has so far and under what
comes after. The frame on the screen can have a depth for each pixel
and four samples to a pixel, if the app says so: `(gpu-frame 4 1)`. A
shader that says `(depth less)` in its form is then held to the depths,
and what is drawn has smooth edges. The shader that draws the frame's
records ignores depth. `(gpu-frame-keep texture x y)` keeps a part of
the frame in a texture of the format `"screen"`, once all of the frame
is drawn, for later frames to sample. That gives a magnifying glass
over the screen's pixels, or a frame made from the one before. With
the matrices of `ggg/matrix.schwa`, it gives a 3D scene:

```scheme
(buffer m matrix 3)
(matrix-perspective! m (/ pi 3.0) (/ w h) 0.1 100.0)
(matrix-look-at! (+ m 1) eye at (f32x3 0.0 1.0 0.0))
(matrix-times! (+ m 2) m (+ m 1))
(gpu-write-of seen matrix (+ m 2) 1)    ; for the vertex function, which
(draw-with slabs 2)                     ; says (matrix-apply view at)
```

`tests/solid.schwa` draws two squares this way, the near one in front,
each by a draw of its own (`draw-with-range`). It also draws a disc cut
out of a square by its alpha, taken as coverage (`(coverage)`).

### An app's own paints

An app can color pixels with functions of its own, as many as it
likes. Any function with the signature `paint-of` is a paint:

```scheme
(func (rings [p f32x2] [with f32x4]) -> f32x4          ; on the GPU
  (let ([c (- p (* 0.5 (lanes with 1 2)))]
        [d (sqrt (+ (* (lane c 0) (lane c 0)) (* (lane c 1) (lane c 1))))]
        [v (* 0.5 (+ 1.0 (sin (- (* 0.08 d) (* 3.0 (lane with 0))))))])
    (f32x4 (* v 0.31) (* v 0.82) (* v 0.77) 1.0)))

(impl (app-draw [w f32] [h f32])                        ; on the CPU
  (fill-box 0.0 0.0 w h (shaded rings t w h 0.0)))
```

`(shaded f a b c d)` is a paint, and can go wherever a color can. `f`
runs for each pixel painted with it, given the four numbers and the
pixel's place as the app draws: in logical pixels, from the origin as
it was when the paint was made. The shader that draws records calls
`f` by its value. Like any function of a shader, a paint reads nothing
of the app's memory: what it needs to know of the app comes in the four
numbers. It may read the module's shader memories and sample its
textures, among them one that a pass drew on in the same frame.

In a session, you define a paint again as you would any function. The
session then rewrites the shaders that have it, and sends its host
those shaders and no others. So what colors the pixels changes while
the app runs, one statement at a time. The host draws with the new
shader from the session's next frame on, once its GPU has taken the
text, and with the old one until then. The frame on the screen until
then was made for the old shader, and the new one may read a memory
that the next frame binds. If the GPU refuses a text, which is a
mistake of the compiler's, the old shader goes on drawing. A statement
that would leave a shader with something a GPU can't do is refused,
and changes nothing.

A new paint is added to the shader that draws records by the first
statement that paints with it, whether that statement defines something
or only runs. The host gets the shader before the statement runs, since
what it draws may be drawn only once, as with `draw-onto`. A statement
that paints with nothing new has no shader written. An `import` also
sends the shaders that the library adds or changes. If a GPU can't do
one of the library's paints, the import stays, the session says why,
and the shaders are left as they were.

Nothing in how a function is defined says that it runs on the GPU. It
does when a shader's function calls it, however far down. So the
session says when that happens, in which shader, and by which calls:

```
> (impl (app-draw [w f32] [h f32])
    (fill-box 0.0 0.0 w h (shaded rings t w h 0.0)))
implemented app-draw
the shader rec-shader is rewritten, with rings
> (func (rings [p f32x2] [with f32x4]) -> f32x4
    (f32x4 (f32 (i32.load ((@ i32) 64)))))
then the shader rec-shader no longer builds:
rings: a shader has no memory but a shader's: (shader-memory name type)
  it is in rec-shader by way of rec-pixel, paint-at, shaded-at, rings
```

The console also says, of each function in the session, which shaders
it is in (`in rec-shader`). It lists a shader as a shader, with whether
it draws or computes, and by which functions.

## Sound

A sound is computed as it is needed, one sample at a time, by a
function of the module's own: an instrument. (A module can also play a
recording: see "Recordings" below.) `ggg/sound.schwa` plays
instruments, and `ggg/arcade.schwa` is one instrument, which you tell
what to sound like with numbers:

```scheme
(buffer coin arcade 1)
(arcade! coin [pitch 988.0] [hold 0.04] [release 0.3]
         [jump 5.0] [jump-at 0.07])     ; in app-init
(arcade-play coin)                      ; where the coin is taken
```

A sound's numbers say its wave (a square, a saw, a triangle, a sine or
noise), its pitch, how it begins and fades, and what its pitch does
meanwhile: it slides, jumps, wavers or starts over. Others set a
low-pass filter, a high-pass filter, and a square wave's duty cycle
(`low-pass`, `high-pass`, `duty`). A number left at 0 does nothing.
`arcade-play-at` says how loud, where between the left and the right
ear, and at how many times its pitch. A sound that is held plays until
`sound-stop`, and `sound-set` and `arcade-set!` change any of its
numbers while it plays. `arcade-play-after` starts a sound after a
delay, which the sound side counts in frames of sound. So notes that
are started together, each with its own delay, follow one another
exactly, however the game's frames fall. A level of Fireflies begins
with four such notes.

**Two sides.** A sound device asks for samples when it wants them,
some hundreds of times a second, and can't be kept waiting. A frame of
the game comes when it can. So a host that has a device makes a second
instance of the module for it, with its own memory, in the thread that
the device calls: the module's sound side. The game side says what is
to be heard, one record at a time, and the host carries each record
across, as it carries a frame's records to the GPU. The sound side
keeps the voices, up to 32 at once. When the host calls `sound-fill`,
it makes the next frames of sound from all of them. An instrument is
named by its function's value, which is the same number in both
instances, so no list of instruments is needed:
`(sound-play (function instrument bell) numbers loud pan pitch)`.

**An instrument** is a function that writes a voice's next samples and
returns whether the voice goes on. It reads the voice's numbers, keeps
what it needs in the voice's state, and is built from the library's
shapes: `wave-sine`, `wave-triangle`, `wave-saw` and `wave-square`
(the last two with their steps rounded, so that a high note stays
clean), `noise!`, and a filter that can ring. Read `ggg/arcade.schwa`
before you write another. `ff-cricket` in `games/fireflies.schwa` is a
small instrument of a game's own: a voice that goes on, keeps its own
time in frames of sound, and makes its own random choices, so that a
cricket keeps chirping while the game's frames stall.

**The sound side must not wait.** It has no heap, because the heap has
a lock, and no frame memory: what it keeps is in buffers. It has no
clock except the frames it has been asked for. It makes the same
samples however they are asked for, one at a time or a thousand, and
a test holds it to that, to the bit. Nothing checks this rule yet: it
is written down only (`WISHLIST.md`, "Code that may not wait").

**A source.** A module's sound is one source among any number: stereo,
floats, full scale at 1 and -1, at the rate it is told. Nothing in it
assumes that it is alone. Whoever has the device adds the sources up
and keeps the sum within 1, with a guard that follows the loudest
frames and turns them all down where that is over 1. A module that is
alone does this itself. So a desktop could mix its windows, each with
its own volume, and add sounds of its own; none of that is built.

**The hosts** have the device and know nothing of what is heard. Each
makes the sound side from the module's bytes, sends it the records,
and asks it for frames. A page or a window that is hidden is silent.

- In a browser (`host/web/ggg-sound.js`), the sound side runs in the
  browser's audio thread, which asks for 128 frames at a time. A
  browser lets a page make sound only after a key or a button has been
  pressed, so the device is opened then.
- In a window under Node (`host/node-sdl/sound.mjs`), sound plays from
  the start. SDL's device plays a queue, which the window's thread
  keeps about 45 milliseconds full.
- In the program in C (`host/c/sound.c`), on any GPU and as an app
  with no engine, the sound side runs in the thread that SDL's device
  calls, as in a browser, and sound plays from the start.
- Node with no screen has no device, and one instance of the module is
  both of its sides. So sound is tested as numbers, exactly
  (`tests/sound.schwa`): a pitch is how often a wave rises through 0,
  and a sound that is over is zeros.

A game is also played there for the sounds it makes.
`tests/fireflies.mjs` steps Fireflies a frame at a time, with a jar
that stays still and then moves, and reads each sound as the game
starts it, in order. The module is two instances there, as in a
browser: the game and its sound side. A third instance plays a cricket
alone, to count its pulses to a chirp, its note and its rests.
`tests/tailwind.mjs` flies Tailwind the same way, with a scripted
player that doesn't look at the screen: it holds the gun's key down,
moves from side to side, and drops a bomb now and then, through games
that end and begin again. It also flies copies of the game that start
in each of its zones with the zone's great machine first, and stays
under the machine until one is shot down.

**Recordings** are clips (`ggg/clip.schwa`): frames of sound in the
game's memory, sent to the sound side a piece at a time, about half a
second ahead, and added there to the voices. A module makes a clip
itself, or reads one from a WAV file (`ggg/wav.schwa`) or an MP3
(`ggg/mp3.schwa`). The MP3 decoder is written in schwa: MPEG-1, 2 and
2.5, layer III. It decodes some 2,000 times as fast as the sound
plays, and every sample is within 1 of ffmpeg's (`tests/mp3.mjs`).
98 seconds of speech, an MP3 of 1.6 MB, decode in 50 milliseconds; the
same sound as a WAV would be 8.7 MB to read. A clip can be limited to a
range of its frames, so that one recording holds many lines and each is
played by itself.
`schwa-manual/sound.md` lists the functions.

Making the frames is cheap. A block of 128 frames lasts 2,667
microseconds. 32 voices take 24 to 35 of those in Node (45 to 56 with
V8's first compiler alone), and one voice about 1
(`tools/bench-sound.mjs`). So every voice is worked out as it is
heard, and none is stored as samples.

## Memory

ggg has no garbage collector of its own: what a program takes
from the module's memory, it gives back. That memory is of three
kinds:

- **Static**: a buffer, data or a string at a fixed address, laid out
  when the module is built, and only for what the module uses.
- **A frame's** (`frame-alloc`): handed out from a buffer that the
  next frame takes back whole. Each thread has its own.
- **The heap** (`ggg/heap.schwa`): blocks that a program asks for and
  gives back as it runs. A block has no header: whoever frees it gives
  its size again, as a vector knows its capacity. An arena is for many
  blocks that are freed all at once. A vector, a map, a text or a
  table of atoms can live in either: you tell it where its memory
  comes from.

A frame that runs out traps in `frame-used-up`, and a heap that can't
grow traps in `memory-used-up`, so a trap's report says which.

Fireflies uses the first two kinds and allocates nothing as it plays.
Its module still has the heap's code, because the shell keeps a text
pasted into an app in a block of the heap (`ggg/shell.schwa`).

An app can also have the engine keep structs and arrays for it, which
the engine's garbage collector frees (see "Garbage-collected types"
under "Schwa"). They are not in the module's memory, and ggg's
libraries use none of them.

## When a module stops

A module stops while it runs when it traps: at a read or a write
outside its memory, a divide by zero, an `unreachable`, an indirect
call to a missing function or one of the wrong type, or a stack with
no room left. It also stops when it throws something that nothing in
it catches. WebAssembly unwinds it there, and what it was doing is
left half done.

- In a browser, the host (`host/js/ggg.js`) doesn't call an app again
  once it has stopped, whether it stopped in a frame, at a key or the
  pointer, or in one of its threads. The page shows the reason over
  the app's last frame: `fireflies stopped: memory access out of
  bounds`. An app that stops before its first frame is reported as one
  that can't run here.
- In a window, under Node or in the program in C, the host does the
  same and puts the reason in the window's title.
- A program of the command line, under Node (`tools/run.mjs`) or as a
  binary with no engine (`./build program`), prints what the trap was
  and the functions it was in, by name, innermost first, and exits
  with status 70. A trap in a thread does the same, and ends the
  program at once, even while the first thread waits in the module.
- In a session (the console, or `tools/repl.mjs` at the terminal), the
  statement that stopped says why, and the session goes on. What the
  statement changed before it stopped stays changed.
- If the module's sound side stops, the app goes on without sound.

Only a trap is caught. A write through a stray address that lands
inside the memory is not a trap, and neither is a read at address 0:
the memory is one run of bytes, and only its end is checked. A loop
that never ends is never stopped, unless the module is interruptible
(see "Interrupting running code" under "Schwa") and something asks it
to stop. The console and a session at the terminal are interruptible:
Escape or Control-G stops what runs, and so does Control-C at the
terminal.

## Where a module runs

A module runs only where the engine has everything that it uses, and
not every engine has all of WebAssembly. As webassembly.org listed
them on 2026-11-30 (`tools/ledger.json` keeps that table), Safari,
which is every browser on an iPhone, has no second memory, no memory
or table with 64-bit addresses, and no relaxed vector instructions. It
has had threads since 14.1, vectors since 16.4, tail calls and
garbage-collected types since 18.2, and exceptions as schwa throws them
since 18.4. Chrome, Firefox, Node and Wasmtime have everything
that schwa writes.

So ggg's own libraries keep to what every engine has. A feature
that isn't everywhere is in a module only if its app asks for it by
name: a second memory, by defining one. `tests/portable.sh` builds the
apps and the games, and fails if one uses what Safari lacks.

A binary with no engine (`./build program`, `./build native`) is the
module made into C by wabt's `wasm2c`. That tool makes no C of relaxed
vector instructions, so the build says so and stops. A module with
threads needs the `wasm2c` that `./build wasm2c` patches and builds
(host/README.md).

[WEBASSEMBLY.md](WEBASSEMBLY.md) is the ledger of it all: every feature
of WebAssembly, how schwa writes it, where it runs, and what is left
out and why. Its rule is that schwa has whatever every engine ships.
`tools/ledger.mjs` compares the ledger with webassembly.org's table as
that changes, so that schwa can keep up.

## Conventions

- Every line of every source file, Markdown included, is at most 80
  characters, counted as Unicode characters. `tests/sources.ss` checks
  it, as the first check of `./build test`. The WAT that a build
  prints keeps to the same width wherever a form can be broken.

## Known gaps

- Past the characters that every font has (see "Drawing"),
  `ggg/unicode` draws one glyph for each character, from left to
  right. Scripts whose letters join or change order (Arabic, the order
  of Hebrew, the scripts of India), a letter written as a base and a
  combining mark, and emoji made of several characters are not shaped,
  and emoji are drawn in one color. Without `ggg/unicode`, every other
  character is the stand-in.
- A font has one size: text that grows is a new font each time, since
  there are no glyphs that scale (by distance fields, say).
- Text is drawn only in the frame, not into a pass's texture.
- The glyph atlas is 2048 pixels square. Once it is seven eighths
  full, it is emptied as the next frame begins, so that it holds what
  that frame shows, and the glyphs shown are drawn again in that frame.
  A frame that shows more than fits draws those that fit, and every
  frame like it draws them all again. The characters that every font
  has, in five fonts of 20 pixels, fit up to a scale of 3; of Chinese
  characters of 16 pixels, 13,251 fit at a scale of 1, 4,040 at 2 and
  1,917 at 3.
- A character that no font has is drawn as the host draws one: the
  font's U+FFFD in C, a box in a browser.
- The console places a line's colored pieces, its caret and its
  highlights by bytes: after a character beyond ASCII, they sit one
  column further on for each of its bytes after the first.
- In a group that is wider than it is high (`with-transform` with two
  sizes), the soft edge of a shape is a pixel wide on average: a little
  more in one direction and a little less in the other.
- A shader is written in WGSL for a browser, in SPIR-V for Vulkan, and
  in MSL for Metal. Each instruction and each of the GPU's built-in
  functions is tried alone on a GPU in WGSL, in a browser
  (`tests/twin.schwa`, `tests/gpu.schwa`), and Metal runs the shaders
  of those two tests that compute, on a Mac. In SPIR-V, only what the
  apps and the other tests use is tried on a GPU. A buffer and a
  texture are the module's to free. A paint and a run each get four
  numbers, and a buffer for more. What a GPU can do that a shader in
  schwa can't say yet is in `SHADERS.md`, under "Owed". For example,
  there is no 16-bit float type, no external texture (such as a
  video's frame), and no override constants (numbers set when a
  pipeline is made).
- Vectors of two and of three lanes, `lanes` that picks two or three
  lanes, and a vector made of parts are built only by schwac. The Chez
  compiler knows the types' names and builds nothing of them. It does
  build `lane` of a 128-bit vector, and `lanes` of four lanes (or of
  both lanes of an `f64x2` or `i64x2`).
- A frame is drawn every time, whether or not anything changed.
- There is one app per module, and ggg has no windows of its own: an
  app has the whole screen.
- With more than 32 voices at once, the oldest of those started in the
  last four seconds is cut short. A voice that has lasted longer, like
  an engine or a cricket, is kept; if every voice has, the new one
  doesn't start.
- Sound is effects and recordings: there is no music made of notes
  yet, which needs a sequencer on the sound side that counts frames. A
  recording is read from WAV or MP3, not from Ogg or Opus
  (`WISHLIST.md`). Sound has not been tried in Safari, nor from an app
  that runs in a thread of its own. How it sounds is checked only by
  ear, by hand, with the checks of Beeps.
- A browser without WebGPU shows a note and nothing else.
- An import can't rename a single name. It can leave names out
  (`only`, `except`) or put a prefix on all of them (`prefix`).
- The browser's host has no files, except for an app that runs in a
  thread of its own, which reads the tree that its page came from.
  Files opened by a handle (`ggg/file.schwa`: standard input as it
  comes, a file written a piece at a time) are a program's, under Node
  and as a binary; the hosts with a window don't have them yet.
- The console's statement is typed with no undo, and a copy takes what
  is chosen in the statement, or one whole line of the session. Copy
  and paste go through the browser's own events, or the window's
  clipboard, which the tests don't reach.
- A session never frees its memory, or schwac's, while it lasts: even
  what a refused statement made is kept until the session ends.
- A session says where a function runs when it is defined. It doesn't
  say it again when a function that it calls is redefined as another
  kind: the shader that would contain it still refuses it, by name.
- When the GPU refuses a shader's text, the host says so only in its
  own log (in a browser, the browser's console), and the session is
  not told: the console says that the shader was rewritten.
- The Chez compiler, and a session, stop at the first mistake; schwac
  reports up to 20.
- Only the first thread draws: the GPU and the fonts are its own.
- The heap has one lock, which threads that take many small blocks at
  once will wait on; an arena is the way around it for now. Each
  collection (`vec`, `map`, `atoms`, `text`) is used by one thread at
  a time.
- A thread that traps, or a piece of shared work that throws
  (`ggg/pool.schwa`), ends a program of the command line with status
  70. In a browser or a window the app is stopped, but a thread that
  waits for that work may wait for ever. A session's pool is put right,
  and goes on.
- The module's own memory has 32-bit addresses, and so do ggg's
  libraries: a memory with 64-bit addresses is another memory, for
  bytes. A memory besides the module's own belongs to one thread, and
  ggg's hosts give none.
- The network (`ggg/net/`, NETWORK.md) is HTTP/1.1 over TCP, with TLS
  1.3 and 1.2 written in schwa. It has no server, no datagrams, no
  HTTP/2, no compression, no connection kept for a second request, and
  no proxy. A module's threads and its sound side have no network. In
  a browser, the browser's own fetch makes the request, and a site can
  be read only if it allows other sites to read it (CORS).
- An app compiled ahead of time (`./build native`, or
  `out/ggg-vulkan-ahead`; host/README.md) can't run a session, as the
  console does. Under `out/ggg-vulkan-ahead`, whose wasmtime has no
  compiler, it can't have threads either.
- The hosts outside a browser have been tried on Linux and on a Mac
  only. No host of a phone's own is built yet; host/README.md says
  what is planned.
- What schwa leaves out of WebAssembly is in `WEBASSEMBLY.md` (see
  "Where a module runs"). What writing schwa has been found to want,
  and the language doesn't have yet, is in `WISHLIST.md`.
- Schwa's numbers, strings and comments are written as Scheme's,
  because its first reader was Chez's. Both compilers now read only
  that part of Scheme that schwa uses (see `schwa/reader.schwa`):
  there are no `#|` or `#;` comments, no fractions such as `1/2`, and
  no dotted pairs.
