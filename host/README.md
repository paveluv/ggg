# Running ggg programs

A module of the stack is WebAssembly, and it runs wherever there is a
host for it: the code that is not WebAssembly, which gives the module
a screen, a GPU, keys, a clock, a device to be heard by. This is the
guide to every way there is of running one, and to those that are
planned. It is kept as the hosts are: a host that is added, or a way
that is tried and given up, changes this file in the same commit.

One thing holds for all of them: **the compiler writes a module's
shaders in the language that the host's GPU takes.** That is WGSL for
a browser, or for a WebGPU library outside one (Dawn, wgpu); SPIR-V for
the host on Vulkan; and MSL for the host on Metal. You name it when you
compile, by a word after the output file: `wgsl`, `spirv` or `msl`,
or several joined by `+`. `./build` writes WGSL; `./build spirv` and
`./build msl` write the others.

## The folders

A folder for each host, and folders for what several share:

- `js/`: what any host in JavaScript does, in a browser or under Node
  with a window: it gives a module its imports, draws its frames by
  WebGPU, rasterizes its fonts, runs its threads. Where it runs is a
  place that it is given, which has what the two have no one way to:
  something to draw on, the keys and the pointer, a sound device.
- `web/`: a browser's own: the page as that place, a module's sound in
  the thread that a browser has for it, and the worker that serves the
  page as isolated from other sites.
- `node-sdl/`: a window under Node as that place, by SDL and Dawn.
- `node/`: Node's, with no screen: for tests, tools and programs of
  the command line.
- `c/`: hosts in C. A program that runs a module in a window, with
  no JavaScript in it; and the host of a command-line program that is
  made a binary. `c/native/` is what stands in for an engine in a
  program that has none, its app made into C.

## The ways, at a glance

- **A browser** (`web/`): works. Everything the stack has.
- **Node, with a window** (`node-sdl/`): works on Linux and on a Mac.
  Everything a browser runs, in a window of the desktop's.
- **Node, with no screen** (`node/`): works. Tests, tools, programs.
- **A binary with no engine in it** (`c/`): works, for programs of
  the command line, threads and all.
- **A program of the machine's own, with no JavaScript** (`c/`): works
  on Linux and on a Mac. Everything a browser runs; and, with no window,
  a program of the command line, which has the GPU to compute with.
- **The same program with no compiler of a shading language in
  it**, on Vulkan itself (`c/`): works on Linux, and on a Mac by
  MoltenVK. Everything a browser runs.
- **The same program on Metal itself** (`c/`): works on a Mac, with
  nothing between it and the GPU. Everything a browser runs; and an
  app as one program with no engine in it.
- **That program with its app's code compiled ahead of time**
  (`c/`), two ways: by an engine that then only runs it, a twentieth
  of the size; and with no engine, the app one program of a third of
  a megabyte. Works on Linux, but for the console; an app with threads
  runs the second way, by a tool that is patched. On a Mac both work,
  the first with the engine that only runs built of its sources, which
  is not among what is released for one.
- **An iPhone's app, an Android's**: planned.

## On a Mac

Every way below was tried on a Mac on 2026-12-09, and one more that
only a Mac has, the host on Metal itself: one machine, an arm64
MacBook with macOS 27.2, its own GPU
and its own screen, two pixels to one of the desktop's units.
`./build test` passes there, each host run unseen and unheard as on
Linux. What a Mac needs is said under each way; all of it at once:

```bash
brew install chezscheme node wabt cmake pkgconf sdl3 freetype \
  fontconfig libpng molten-vk vulkan-loader vulkan-headers
```

What is other there:

- Chez is `chez` as brew has it, and the tree says `scheme`: `./build`
  gives it that name for itself and for what it runs (`out/bin/`). A
  test that is run by hand wants `out/bin` on the path, or a `scheme`
  of one's own.
- The tests' browser is `chromium`: `./build` gives that name to
  Chromium or Chrome where it is an app in `/Applications`, the same
  way. It is run with no window, in its sandbox, with a profile of its
  own that is thrown away.
- Dawn as it is built for a Mac writes Metal's shading language and no
  SPIR-V, and so does its `tint`: the compiler's SPIR-V is not measured
  against tint's there, nor a frame of tint's held to the compiler's.
- A Mac's GPU multiplies floats otherwise than in the order that a
  shader has them (Metal's compiler is let to), so a float may differ
  from the CPU's in its last bits by more ways than on other cards. Two
  checks of `tests/twin.schwa` cut such floats to whole numbers where
  they were as near one as could be, and came out one apart in a
  browser there; they now cut them away from a whole number.
- The host on Metal has no fast way with floats (it asks Metal for
  none), and there the same functions give the CPU's numbers in every
  check of that test as it was (`tests/msl.mjs`).
- What was not done: nobody looked at a window that was shown, nor
  listened. The windows were shown, clicked in and made another size,
  and ran at the screen's 120 frames a second; their frames were read
  back from the GPU, not from the screen.

## A browser

*Works. `host/web/`, with `host/js/`.*

What it runs: everything. Apps and games, their shaders, threads,
sound, the console with the compiler in it.

It needs a browser with WebGPU (Chrome, Edge, Firefox, Safari 26), and
any server of static files. Nothing is installed.

```bash
./build
```

```bash
python3 -m http.server 8417
```

Then open `http://localhost:8417/host/web/`: the demos' page. `?app=`
and a module's name opens that one, as `?app=tailwind`; `&arg=` is an
argument that it is run with, one for each, in their order
(`?app=tailwind&arg=easy&arg=two%20words`), which it reads as a program
reads its own (`(ggg args)`: `arg-count`, `arg`).

`demo/` is a copy of this host with the built modules beside it
(`./build demo`), to be served as it is; GitHub Pages serves it.

An app that runs threads needs a page that is isolated from other
sites. Where the server does not say so, the page has a worker add the
headers (`isolate.js`, above both the pages and the threads' files, as
it reaches no further than its folder) and loads itself again. Such a
page also has a finer clock: `performance.now()`, and so `host-now`,
steps by 5 µs in Chromium, where a page that is not isolated has 100. A
page is heard
only once a key or a button has gone down: that is the browser's rule.

Chromium puts every page's GPU work, and the screen's own, through one
thread of its GPU process, where one that waits makes every page on
the screen miss a frame: so the host asks it for as little as it can.
A frame the same as the last, when nothing else that is drawn has
changed, is not drawn again, and the canvas goes on showing the last.
A frame is timed only if the app asked how long one took
(`(gpu-took)`), and otherwise one in 30: being told when the GPU has
done one costs that thread a turn of its own. Tailwind alone, on an
NVIDIA GPU, takes 125 of its turns a second, where it took 183.

**To step through a module in the browser's debugger**, build it with
its variables' names, which a module leaves out unless it is asked:

```bash
FOR=wgsl+names ./build fireflies
```

Its functions are by their names either way, in the debugger and in
an error's trace; with `names` so are each function's parameters and
variables, where there would be `$var0`, `$var1`. It is the same
module but for that section, 1 to 12 bytes in a hundred bigger.
Any host's module is built so: with `FOR=spirv+names` for a host that
takes SPIR-V.

**To find what a module does wrong with its memory**, build it with
checks, the same way:

```bash
FOR=wgsl+checks ./build fireflies
```

It then stops at a block that is freed twice, or with another size, or
written past, and at what was freed or never set and is used
(`ggg/heap.schwa` says each, and what is not seen). A block is looked
at when it is given back, and as each frame begins some of those that
are kept are looked at. It stops in a function that is named for the
mistake, and every host with a window says the functions that an app
stopped in, the innermost first and twelve at most, in its log and by
the window or the page:

```
ggg: the app stopped: unreachable, in block-freed-twice < block-off!
< block-end! < heap-free < give-back-twice < app-draw < shell-frame
```

A host says the functions as well where a call of its own could not be
answered, as `host-log` of a string whose length is past memory's end.

What an app does wrong as it is heard stops its sound and not the app,
and is said so too: `ggg: its sound: unreachable, in ...`.

Where a mistake is found as a frame begins, the functions are the
libraries' and not those that made it. To find those, put
`(heap-check!)` between the parts of the frame and run it again: the
first call that stops comes after the part that did it. Then do the same
within that part. In a build with no checks the calls do nothing.

`FOR=checks` is the same as `FOR=wgsl+checks`, and `FOR=spirv+checks` is
for a host that takes SPIR-V. `./build native` and `./build spirv` take
`checks` from `FOR` whatever language it says, and `./build program FILE
--checks` is for a program. A program has no frames, so a block that it
never gives back is looked at only if it calls `(heap-check!)`, as at
its end: `./build program` says so of one that does not. `./build demo`
and `./build measure` take no checks. An app that `./build native` makes
says a trap's functions only if it is built so, since the names' code is
9 kilobytes of it. Such a module is slower and takes more memory, and is
for tests: `./build test` builds most of its own both ways.

## Node, with no screen

*Works. `host/node/`.*

What it runs: a module for what it computes. Tests (`tools/test.mjs`),
the compiler (`tools/run.mjs out/schwac.wasm ...`), a session at the
terminal (`tools/repl.mjs`), a game played by nobody for what it says
(`tests/tailwind.mjs`). What would draw does nothing; what would be
heard is made as numbers, and nobody hears it.

A program reads its standard input as it comes, writes its standard
output and error and files a piece at a time, and is told why what
failed failed (`ggg/file.schwa`). One that writes so has its log
written at once as well, so that the two come in the order they were
given; any other logs by `console.log`, which a test may silence. A
trap says what it was and the functions it was in, by their names, the
innermost first, and so does a stack that has no room left, a function
that called itself said once; the program ends with 70. A trap in a
thread names that thread's functions, `... < in-thread < thread-run`,
and ends the program at once, though the first thread waits in the
module for nothing else. No message from a worker reaches a thread
that waits so: the worker tells Node's own thread by the inspector, a
session of its own there, which V8 interrupts that thread for
(`host/node/node-thread.mjs`). `tools/run.mjs` says how the program
ends then; under a runner that does not, the thread's error goes where
any worker's goes.

It needs Node 26: the modules use exceptions as WebAssembly now has
them (`try_table`), which Node 20 does not have.

- Debian and Ubuntu: `apt install nodejs` gives Node 20 on Debian 13,
  which is too old. NodeSource's package of Node 26 takes its place,
  once their script has told apt where it is; npm comes with it.
- Or Node as nodejs.org has it built, with no package: a file of
  `https://nodejs.org/dist/latest-v26.x/`, unpacked anywhere, with its
  `bin` on the path ahead of apt's.
- A Mac: `brew install node`.

```bash
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
```

```bash
sudo apt install nodejs
```

`node --version` is then to say 26 or later.

```bash
node tools/run.mjs out/args.wasm one two
```

```bash
./build test
```

## A binary with no engine in it

*Works, for a program of the command line. `host/c/program.c`.*

What it runs: one module, made into C ahead of time by wabt's `wasm2c`
and compiled with its host into one binary, which needs no engine to
run. It has what a program has under Node: its arguments, files whole
and open, its standard input as it comes, why what failed failed,
threads (`ggg/thread.schwa`, `ggg/pool.schwa`), connections. `./build
schwac-native` makes the compiler so: 763 kilobytes, and three times
as fast to build a module as under Node.

It needs wabt 1.0.37 or later (the first whose `wasm2c` has
`try_table`) and a C compiler.

- Debian and Ubuntu: `apt install gcc`. Debian 13's `wabt` is 1.0.36,
  which is too old: unpack a release from
  github.com/WebAssembly/wabt/releases and say where it is,
  `WABT=/path/to/wabt-1.0.42 ./build schwac-native`.
- A Mac: `brew install wabt`. The build finds wabt's headers and the
  files that its C runs with from where `wasm2c` is. The binary is 715
  kilobytes there.

```bash
./build schwac-native
```

```bash
./build program tests/rows.schwa --native --static
```

`./build program FILE` makes any program so, `out/NAME-program`, and
what comes after the file says how:

- `--native`: for this machine's processor and no other
  (`-march=native`).
- `--static`: a binary that needs no library where it runs. It is
  linked with musl where there is `musl-gcc` (Debian: `apt install
  musl-tools`) and `CC` names no other compiler; else with glibc,
  whose way of looking up a name still wants glibc's libraries where
  it runs.
- `--bounds`: the memory's bounds checked by the code, for a machine
  that gives a program few addresses (below).
- `--strip`: without the names of its functions, which a trap says:
  56 kilobytes of the compiler's 763.
- `--debug`: every function a frame of its own, none written out in
  the one that calls it, and none merged with another whose body is
  the same, so that a trap names each.
- `--checks`: the module is built with `checks` (described above, in
  the browser's part), and `--debug` with it, because the names say the
  mistake. So it is refused with `--strip`.

`CC` and `CFLAGS` say another C compiler and more flags. What a module
needs is seen in its C. Vectors take simde's headers, found as
`./build native` finds them. Threads take the `wasm2c` that `./build
wasm2c` makes (below), since wabt's own stops at a thread's sleep and
says nothing: the build says it. Relaxed SIMD, of which wasm2c makes
no C either, is said so, and the build stops. Numbers are
WebAssembly's to the bit: gcc never makes a multiply and an add one
instruction (`-ffp-contract=off`), as it would for a processor that
has one.

**Its memory.** wasm2c keeps 8 GB of addresses for a module's memory,
of which only what is used is memory, and finds the memory's bounds by
pages that nobody may touch. Where a program may have fewer addresses
than that and 256 MB more (`ulimit -v`, the system's RLIMIT_AS), it
says so as it begins, and ends with 70. (A Mac's limit counts the
hundreds of GB that a process there begins with, the system's own: the
program may have what the limit is above those.) Built `--bounds`, it
checks the bounds in its code and keeps only what it uses; of a memory
that threads share, as much as that may grow to, since it may not move.
The tests run so under a limit of 800 MB, threads and all. That costs
what the module reads and writes of memory: the compiler takes 1.7
times as long to build itself (0.070 seconds to 0.042, the best of
seven), and a picture that threads make (`tests/rows.schwa`) no
longer. Its calls are counted then, and stop at 8,000 deep, which an
8 MB stack holds of the compiler's biggest frames; a program's stack
is the system's (`ulimit -s`, 8 MB as it comes) and each thread's 8
MB. Under Node calls stop at some 15,000 of a small function, and in
a binary built the other way at some 260,000.

**A trap** says what it was and the functions it was in, by their
names, the innermost first, as under Node, and the program ends with
70. The names are the binary's table of symbols, which `--strip`
leaves out. gcc writes many of a module's functions out in the ones
that call them, and a trap names the one it was written in then:
`--debug` names every one. A trap in a thread names that thread's
functions, `in in-thread < thread`, and ends the program. (On a Mac
the names are found by `dladdr`.)

**Which it is.** `out/schwac-native --version` says the commit that it
was built at, as `git describe --always --dirty` says it, and `./build
schwac-native` says the same as it ends; so a binary older than its
sources is seen to be. Any program has it, by `program-built`
(`ggg/program.schwa`); under Node, which builds a module again as its
sources change, it is nothing.

It has no window, no GPU and no sound: an app is made a binary so
with those too, and a program that computes on the GPU, by `./build
native` (code compiled ahead of time, below).

## Node, with a window

*Works on Linux, where it was tried: Debian 13, X11 by way of Wayland's
XWayland, an NVIDIA card; and on a Mac (above). `host/node-sdl/`, with
`host/js/`.*

What it runs: everything that a browser does, in a window of the
desktop's and with no browser. Apps and games, their shaders, threads,
sound, the console with the compiler in it.

It is the browser's host again (`host/js/`), under Node, with three
packages of npm in place of what a browser has. `@kmamal/sdl` is SDL:
a window, keys, the mouse, a sound device, what a copy takes.
`@kmamal/gpu` is Dawn, the WebGPU of Chrome: it takes a module's
shaders as they are, in WGSL, and draws on that window.
`@napi-rs/canvas` draws the glyphs of a font. All three come built,
for Linux and for a Mac, on x64 and on arm: nothing is compiled here.

It needs Node 26, installed as is said under Node with no screen, and
a GPU with a driver for Vulkan; on a Mac, Metal, which is there.

- Debian and Ubuntu: Node 26, and `sudo apt install libvulkan1
  mesa-vulkan-drivers`, or the driver of the card's maker in place of
  Mesa's.
- A Mac: `brew install node`.

The three packages are npm's: there is no package of apt's or brew's
for them. Their versions are in `host/node-sdl/package.json`, and they
go into `node_modules` beside it, some 90 megabytes; SDL and Dawn
come as their packages' own releases have them built, fetched as they
are installed:

```bash
cd host/node-sdl && npm install
```

Then, from the tree's root:

```bash
./build
```

```bash
node host/node-sdl/run.mjs
```

That is the demos' window. A module's name opens that one, and so
does the path of a module:

```bash
node host/node-sdl/run.mjs tailwind
```

`--size 1280x800` says the window's size, `--fullscreen` has it fill
the screen, and `--mute` has nothing heard. What follows `--` is the
app's own, the arguments it is run with (`(ggg args)`).

An app is as large in the window as in a browser's page: the window's
size is counted in the desktop's units, of which a screen of many
pixels has fewer than pixels, and the app is told how many pixels
there are to one. On X11 the desktop says that by a resource of the
screen's, `Xft.dpi`, which `xrdb` reads (`apt install
x11-xserver-utils`, where a desktop has not brought it); `--scale 2`
says it in the desktop's place. On a Mac SDL counts a window in the
desktop's units itself, and says how many pixels it has; `--scale` is
there too the screen's pixels to one of an app's units.

In the window:

- Alt and the left arrow goes back to the app that was left for this
  one, as in a browser.
- F11, or Alt and Enter, has the window fill the screen, or not.
- Control or Command with C, X and V copies, cuts and pastes. The key
  reaches the app too, before the paste does (`app-key`, then
  `app-paste`), in a browser as well: an app that does something at
  every key leaves Control and Command V to the paste.
- An app is heard from the start: no key has to go down first, as in
  a browser.

`node host/node-sdl/shot.mjs tailwind out/shot.png` runs an app in a
window that is never shown, with nothing heard, does what `--do` says
with the keys and the mouse, and writes the frame as a picture.
`./build test` tries the host so (`tests/window.mjs`), where the
packages are installed and there is a screen.

What is known of it, and what is not:

- The window is X11's, which under Wayland is XWayland's. SDL's own
  way to Wayland was not tried.
- A window may be any size. This version of the GPU package loses
  its device when it is asked for a window's surface again, as a
  window that has changed size would have it: so the surface is made
  once, twice as big as the screen each way, and Dawn scales it to
  the window (`window.mjs` says why the frame then comes out pixel
  for pixel; read back from the screen, it did). That is a texture of
  133 megabytes for a screen of 3840 by 2160, filled each frame; and
  on a screen wider than 4096 pixels the largest windows are a little
  soft.
- What is heard is made in the window's own thread, which keeps
  SDL's queue some 45 milliseconds full: a frame that is long in the
  making is heard as a gap.
- How long a frame takes to make is not known here, and an app that
  asks is told so (`(gpu-took)` is -1): this version of the package
  asks the GPU for its answers ten times a second, so when the GPU
  had done a frame is known to a tenth of a second and no nearer. A
  frame is shown as it is given to the GPU, which is not waited for.
- What a key types it learns from SDL's text input still, as the
  host in C did and does no more: the package that it has SDL by
  says what a key is named, and not what it types with Shift, so a
  bracket would be a 9 without the text. Where a desktop has an
  input method its keys may lag for it, as that host's did.
- A window that was shown was read back from the screen, and was the
  frame. The keys and the mouse were tried by events that a test
  makes as SDL would, and not yet by a hand; nor has anyone listened
  to it.

## A program of the machine's own, with no JavaScript

*Works on Linux, where it was tried: Debian 13, X11 by way of Wayland's
XWayland, an NVIDIA card; and on a Mac (above), where Dawn draws by
Metal. All the demos run. `host/c/`.*

What it runs: a module in a window, by a program of the machine's own,
`out/ggg`, with no JavaScript anywhere: apps and games, their shaders,
threads, sound, the console with the compiler in it.

What it is made of, each for what it alone does: wasmtime runs the
module; SDL3 has the window, the keys, the mouse and the sound device;
Dawn, the WebGPU of Chrome, has the GPU, and takes a module's shaders
as they are, in WGSL; FreeType draws the glyphs of a font, and
fontconfig finds the file of a family; libpng reads an image. The
host itself is six files of C, which say again what the files of
`host/js/` say in JavaScript.

It needs a GPU with a driver for Vulkan, as the window under Node
does, and:

- Debian and Ubuntu: `sudo apt install gcc g++ pkg-config libsdl3-dev
  libfreetype-dev libfontconfig-dev libpng-dev`. SDL3 is apt's on
  Debian 13.
- A Mac: `brew install pkgconf sdl3 freetype fontconfig libpng`, and
  the compiler that Xcode's tools bring.
- wasmtime's library for C and Dawn, which are not apt's nor brew's: a
  file of each project's releases, 16 and 26 megabytes, unpacked into
  `host/c/unpacked/`, where they are 100 and 90. These are the two that
  were tried; on a Mac, the same two releases' files for it,
  `wasmtime-v51.0.1-aarch64-macos-c-api.tar.xz` and Dawn's
  `...-macos-latest-Release.tar.gz`:

```bash
mkdir -p host/c/unpacked/wasmtime host/c/unpacked/dawn
```

```bash
at=https://github.com/bytecodealliance/wasmtime/releases/download
curl -fsSL "$at/v51.0.1/wasmtime-v51.0.1-x86_64-linux-c-api.tar.xz" \
  | tar -xJ --strip-components=1 -C host/c/unpacked/wasmtime
```

```bash
at=https://github.com/google/dawn/releases/download/v20261203.214319
file=Dawn-e7dd86c48cc66556df5a09290e7f3d9e9ace9d8b-ubuntu-latest-Release
curl -fsSL "$at/$file.tar.gz" \
  | tar -xz --strip-components=1 -C host/c/unpacked/dawn
```

Then, from the tree's root:

```bash
./build host
```

```bash
out/ggg
```

`./build host` makes `out/ggg`, of 18 megabytes (10 on a Mac), and says
what it lacks if it can't; `WASMTIME` and `DAWN` say where the two libraries
are, if not there. `out/ggg` opens the demos' window, and a module's
name or its path opens that one, as `out/ggg tailwind`. The options
and the keys are the window under Node's: `--size`, `--scale`,
`--fullscreen`, `--mute`; Alt and the left arrow to go back, F11 to
fill the screen, Control with C, X and V. What follows `--` is the
app's own, the arguments it is run with, as a program reads its own
(`(ggg args)`: `arg-count`, `arg`): `out/ggg tailwind -- easy`, and
none of the host's options after it is the host's. `out/ggg --help`
says the options, the steps of `--do` and what the end says, as below;
an option that is none of them is said to be, and nothing is run. An
app is as large as in a page, by the desktop's scale, which SDL3
knows; and it is heard from the start.

**A program, which has no window.** A module with a `main` that makes no
frames (`ggg/program.schwa`) is run by `out/ggg` too, and by the two
hosts below, with no window and none of the options. Its `main` is
called once, and what it returns is the status; what stops it is said as
under Node, with 70. It has what a program has under Node, the network's
wait and its threads among it, and besides the GPU: its buffers, the
runs of its shaders that compute, and `gpu-take`, which waits for the
GPU and reads. So something that computes for hours is a program, which
reads its data from files and writes there what it finds, and no app
whose window is never shown. `gpu-read`, `gpu-time` and what draws are
an app's: there is no frame after which their answer would come.

```bash
node tools/run.mjs out/schwac.wasm tests/compute.schwa out/compute.wasm wgsl
```

```bash
out/ggg compute -- out/cells.bin
```

It begins no window system, but is linked with SDL3 and the fonts'
libraries all the same. A program that asks for no GPU runs where there
is none.

`./build test` builds it and tries it, where the libraries are
unpacked and there is a screen: in a window that is never shown, with
nothing heard (`--hidden`, and `--do`, `--ms` and `--shot`, which are
as `host/node-sdl/shot.mjs` has them). The steps of `--do` are
separated by commas, and each is done 40 ms after the one before:

- `wait:MS`: so long more before the next
- `move:X:Y`: the mouse goes there, in the window's units
- `click:X:Y`, `right:X:Y`: goes there, and the button goes down and up
- `mouse:DX:DY`: moves by so much, as a held pointer is told
- `wheel:N`: the wheel turns, N up, -N down
- `key:NAME`, `up:NAME`: a key goes down, or up: a character, or
  `left`, `right`, `up`, `down`, `return`, `escape`, `space`, `home`,
  `tab`, `backspace`
- `held:NAME`: goes down, as one whose coming up the keyboard never
  says
- `again:NAME`: repeats, as a key that is held does
- `type:TEXT`: each character goes down and up
- `back`: Alt and the left arrow, back to the app left from
- `resize:W:H`: the window becomes so big

For frames that are to be the same each time, as of a film, a clock can
be set in place of the machine's:

- `--frames N` ends after the app's Nth frame, whatever the steps do,
  and `--shot` and `--pixel` are of that frame. If steps are left over,
  a warning says how many.
- `--fps R` gives the app a clock that goes on one second in R frames,
  however long a frame takes to make. The steps and `--ms` go by it
  too. Nothing is heard, and no frame waits for the screen. The GPU's
  times are given to the app as -1, since they differ each time.
- `--record DIR` writes each of the N frames as a PNG, `DIR/00000.png`
  and on.
- `--start S` counts the frames from S seconds on. The app runs until
  then at the same rate, and nothing is written. So frame i is of the
  time S + i/R, and is the same picture as in a recording from the
  beginning.

For example, frames 12 to 15 seconds in, at 24 a second:

```bash
out/ggg fireflies --hidden --fps 24 --start 12 --frames 72 --record film
```

`tests/frames.sh` holds the hosts to this: two recordings of an app are
the same files. That is so of what an app works out for itself. It
isn't so of an app whose shaders append to a buffer from many cells at
once, as Sand and Starlings do: the GPU does that in no fixed order, and
their frames differ a little from one run to the next.

A program that was run with `--ms` says as it ends, in a line of JSON:

- `frames`: how many frames were drawn
- `records`: how many records the last of them had
- `took`: how many ms the last took to make: the app's code and the
  GPU's work, not the wait for the screen
- `mean`: the same, at the mean of all
- `own`: the ms of the app's own code in a frame, at the mean, the
  host's functions that it called not in it
- `waits`: whether frames wait for the screen; `"only"` where the GPU
  has no other way
- `latency`: how many ms what was done with the keys and the mouse
  took to be given to the screen, and to be on it, at the mean; -1
  where nothing was or it is not known (below, "From a key to the
  screen")
- `sound`: if anything was heard, how many frames of it, and the
  loudest, of 1, heard or not

And then `stopped:` and why, where the app stopped; its status is 1
then, and where a shader was refused.

What is known of it, and what is not:

- **A frame and the screen.** A frame waits for the screen's next
  turn as it is shown, which holds an app to the screen's rate, each
  frame shown once. The GPU is let finish a frame's work first, so the
  host knows how long each took to make. One that takes longer than
  the screen turns in would lose by the wait: the next is not begun
  until the last is on the screen, so each takes a whole number of
  turns. The user found it on 2026-12-04, by the sand at 512 cells
  each way: 20 frames a second here, of frames made in 37 thousandths
  of a second each, where the window under Node showed 27. So after
  eight frames in a row that each took longer than a turn, frames are
  shown as they come, with no wait (the newest at each turn where the
  GPU has that way, and at once where it has not, which this desktop
  still shows whole); and after thirty that were each made well
  within a turn, they wait again. Tried unseen, where nothing waits
  for a screen: the sand at 512 is 26.6 frames a second on both
  programs, and a test says how long the screen turns (`--turn`) to
  have the host go one way and the other. On a window that is shown,
  the user then saw the sand at 512 at about 27 on both.
- **How long a frame takes to make** is told an app that asks,
  `(gpu-took)`: from when it was asked for the frame until the GPU
  had done all that it gave it, by this program's clock. The box of
  sand shows it beside its frames a second: at 64 cells each way,
  about 550 millionths of a second here by Dawn and by Vulkan alike;
  at 512, 37 thousandths.
- The GPU's own clock is asked of Dawn as it is. Dawn rounds it to a
  ten-thousandth of a second unless told not to, which read as 0 for
  a step of the sand that takes 15 millionths.
- An app that is interruptible, as the console is, runs in a thread of
  its own, which has the GPU too; the window's thread has the keys.
  What a session runs is not set aside for the screen, as it is in a
  browser that can: the screen waits for it, and Escape or Control-G
  stops it.
- A window may be any size: Dawn itself, unlike the package that the
  window under Node has it by, makes a window's surface again.
- What is heard is made by the module's sound side in the thread
  that SDL's device calls, as in a browser.
- An app's threads are not ended when the app is left for another,
  as a browser ends a page's: one that waits is left waiting until
  the program ends.
- Dawn has no releases but its builds of each night; the one named
  above is the one that was tried. `out/ggg` finds wasmtime's library
  where it was when the program was built.
- The window is X11's, which under Wayland is XWayland's. A surface
  of Wayland's own is written and was not tried. A Mac's is the layer
  of Metal's that SDL gives a window (`gpu_begin`, `gpu-webgpu.c`).
- **A key that stays down.** Whoever flew Starlings had D go on after
  it was let go, until it was pressed again; it was not had again by
  trying. A host tells a key up by the place that it went down at, in
  the page and in the window, and tells all keys up when the window
  is left. Read through, two ways were left. A repeat of a key may
  come after the key came up: a browser makes repeats by a clock of
  its own, and when it is busy one is late; taken for the key going
  down, it left the key down, with nothing after it to say it up. So
  a repeat of a key that is not down is of no key, in the page and
  in the window (`again:NAME` plays one, for the test). And a key may
  come up with no place said, as some input methods have it: the
  page then knows it by what it types. It was in the window that it
  happened. There the app is told of a key as SDL tells it, an event
  at a time, and SDL has room for 65,535 events and drops what comes
  when it is full: slow frames and a mouse that tells of itself
  thousands of times a second fill it. SDL still keeps what the
  keyboard has, so after its events the window asks, and a key that
  the keyboard has up and the app has down is told up (`let_go`;
  `held:NAME` plays such a key, and `GGG_TRACE` writes "key let go"
  when it happens). Whether that was what happened is not known
  either: it was not had again by trying.
- **How long a key takes.** The host asks the desktop for no text. It
  did, to learn what a key types: SDL's text input was on, and while
  a window has that on, SDL on X11 asks the desktop's input method of
  every key, down and up: ibus, on a desktop of GNOME's. Whoever
  tried Starlings by hand found its keys to lag, and its mouse not.
  Now a key is told as it comes, by what the keyboard's layout has
  it type with what is held with it (`typed`, `window.c`): a capital
  with Shift, the sign over a digit, the keypad's digits with Num
  Lock. What takes more keys than one is not typed in this host: a
  letter with an accent that a key before puts on it, and what an
  input method makes of many keys, as for Chinese; a paste brings
  those. A browser's page was so all along. And on Vulkan a frame
  waited longer for the screen than it had to: four images were made
  of the screen's where it asks for three, each a turn of the screen
  in the queue; and the keys were asked before the wait for the
  screen's room, not after it. With three, and the keys asked after
  the wait (`gpu_ready`), a frame is given to the screen 1 to 2 ms
  after its key is read, where it was 16 to 17 ms, and waits behind
  one frame, not two: measured in a window that is never shown, 1280
  by 800, on one machine. With both changes whoever had found the
  keys to lag found them not to; which of the two did most was not
  told apart. On Dawn (`out/ggg`) a frame waited for the screen as it
  took the screen's texture, after the keys and the mouse were asked:
  whoever tried the Widgets app there found a list's row, lit under
  the pointer, to trail it. The texture is taken first now
  (`gpu_ready`, `gpu-webgpu.c`), and a frame is given to the screen
  0.8 ms after its key is read, where it was 16.6, measured as above
  in a window 1000 by 480; how many images Dawn makes of the screen,
  it does not say. `GGG_TRACE=FILE` writes there how long each key took,
  from the keyboard to the window as SDL stamps it, from there to the
  app, and until the next frame was given to the screen; and where the
  GPU says when a frame was on the screen, how long until then, below
  (From a key to the screen).
- The keys and the mouse were tried by events that a test makes as
  SDL would, and not yet by a hand; nor has anyone listened to it.
- A shader goes to 32 memories, textures and samplers at the most,
  all told (`SHADER_MEMORIES`, `gpu.h`), and one that goes to more is
  refused. There were 16, and what was past them was left out: the
  starlings' scene goes to 17, so Dawn refused every frame of it and
  showed black, and Vulkan drew it without the sampler of the sky's
  table.

## The same program, with no compiler of WGSL in it

*Works on Linux, where it was tried: the same machine; and on a Mac
(above), by MoltenVK, which is Vulkan on Metal. All the demos run, the
console and what its session draws among them. `host/c/`.*

Almost all of `out/ggg` is Dawn, and most of Dawn is its compiler of
WGSL with what checks that compiler's work: some 9 of the program's 18
megabytes, where the host's own code is a tenth of one. `out/ggg-vulkan`
is the same host on Vulkan itself, with none of Dawn in it: about
200 kilobytes. Two of its files are other, `gpu-vulkan.c` and
`own-vulkan.c`, in place of the two that speak to a WebGPU library;
the window, the keys, the fonts, the sound, threads and the session
are the same files.

A Vulkan driver takes a shader in SPIR-V, and the compiler in schwa
writes that as it writes WGSL (`schwa/spirv.schwa`): a module built
for `spirv` has its shaders so, in a section named "spirv", and this
host reads that. A module for a browser is as it was, built for
`wgsl`; one built for `wgsl+spirv` runs in both.

It needs what the program above needs, but for Dawn, of which nothing
is used; and Vulkan's headers:

- Debian and Ubuntu: `sudo apt install libvulkan-dev`, besides what
  is said above.
- A Mac: `brew install molten-vk vulkan-loader vulkan-headers`. A Mac
  has no Vulkan of its own: MoltenVK makes Metal's shaders of SPIR-V
  as the program runs, so the compiler of a shading language that this
  program has none of is in that library there. Vulkan tells of such a
  driver only to who asks for it, and the host asks
  (`VK_KHR_portability_enumeration`); SDL is told the file of Vulkan's
  library that the program is linked with, which it would not find by
  its name where brew keeps it. MoltenVK 1.4.2 was tried: it has
  Vulkan 1.3, and all that the suite asks of it. A frame is the one
  that the host by Dawn draws there, to the byte. The program is 162
  kilobytes.

```bash
./build spirv
```

```bash
./build host-vulkan
```

```bash
out/ggg-vulkan
```

`./build spirv` makes each app in `out/spirv/`, with its shaders in a
section "spirv" (`schwa/spirv.schwa` says what is in it).
`./build host-vulkan` makes the program, and `out/ggg-vulkan` runs the
modules of `out/spirv/`, with the options and the keys that `out/ggg`
has. An app with the compiler in it, the console, is built with the
writer of the language that it is built for, and its session's shaders
are written in that as it runs.

What was measured, on 2026-12-04:

- Every shader of the tree, 60, is a module that `spirv-val` takes as
  fit for Vulkan 1.1 (`tests/spirv.mjs`).
- SPIR-V is larger than WGSL, a text: 1.46 times its bytes over the
  tree, and 1.77 times, packed (gzip). A game's module of 86
  kilobytes, 12 of them WGSL, is 91 so. Tint's SPIR-V of the same
  WGSL is twice the compiler's own: it names things, keeps every
  index within its array, and counts the turns of every loop.
- The compiler with both writers is 451,391 bytes, 40,483 more than
  it was with WGSL's alone. The console built for `wgsl` is 520,589,
  for `spirv` 480,208, for both 571,404, and for neither 430,232: the
  writer of SPIR-V is less than half the size of WGSL's, having no
  text to write.
- A scene with depths and four samples to a pixel is drawn to the
  byte as the host by Dawn draws it, and as this host draws it of
  tint's SPIR-V; so is the demos' page. The suite holds the scene to
  both.
- A step of the box of sand's cells takes the GPU 9 millionths of a
  second here, and the box is drawn 62 times a second.

`tools/spirv.mjs` makes SPIR-V of a module's WGSL with tint, which is
how this host was first fed. It builds nothing now, and is kept to
hold the compiler's SPIR-V to. One thing was found by that: tint has a
fragment function's depth kept between two numbers that it expects of
its host (push constants), which Dawn gives and this host does not,
so a depth that such a module wrote was 0 here. The compiler's own
writes the depth as it is.

What is known of it, and what is not:

- A shader in SPIR-V is as the code says, and no safer: a word past a
  buffer's end is the device's to keep harmless, which this host asks
  of it (`robustBufferAccess`), and a loop that never ends is the
  driver's to stop. `SHADERS.md`, "In SPIR-V", has what differs from
  WGSL.
- Each instruction of a shader's, and each of the GPU's own
  functions, is tried one at a time only by WGSL, in a browser
  (`tests/twin.schwa`, `tests/gpu.schwa`): this host has no runner for
  those two. In SPIR-V they are valid, and what the apps and the
  other tests use of them is seen to work.
- It is plain where it could be clever. All that the GPU is asked is
  waited for before the next thing is; and a module's buffers are in
  memory of the card's own that the CPU reaches too, where a card has
  that. Where a card has none, they are in the machine's, and what
  the GPU reads of them it reads slowly: the box of sand's step was
  11 thousandths of a second so.
- Vulkan checks nothing that it is asked, unless its own checks are
  installed (`sudo apt install vulkan-validationlayers`) and
  `GGG_VALIDATE` is set. They were not installed here: what was
  tried, was tried by what came out.
- It needs Vulkan 1.3. Textures kept in blocks other than BC are not
  named in it yet.
- The lines of a shader that say something to its host are read
  twice over, once in each pair of files: that is to be one file.

## The same program, on Metal itself

*Works on a Mac, where it was tried on 2026-12-09: the machine above,
unseen and unheard. All the demos run, the console and what its
session draws among them. `host/c/`.*

A Mac's GPU is Metal's, and each host above comes to it through a
library: Dawn, which is 10 megabytes of the program, or MoltenVK, a
library of 20 beside it. `out/ggg-metal` is the same host with neither:
205 kilobytes, and what it is linked with is the system's. Two of its
files are other, `gpu-metal.m` and `own-metal.m`, which are
Objective-C, as Metal is said in; the window, the keys, the fonts, the
sound, threads and the session are the same files.

Metal takes a shader in its own language, MSL, and the compiler in
schwa writes that as it writes the other two (`schwa/msl.schwa`): a
module built for `msl` has its shaders so, in a section named "msl",
and this host reads that and has Metal compile each as the module
begins. A module built for `wgsl+msl` runs in a browser too.

It needs what the program above needs, but for Dawn and for Vulkan:
`brew install sdl3 freetype fontconfig libpng pkgconf`, wasmtime's
library for C unpacked, and the compiler that a Mac's command line
tools have.

```bash
./build msl
```

```bash
./build host-metal
```

```bash
out/ggg-metal
```

`./build msl` makes each app in `out/msl/`, and `out/ggg-metal` runs
the modules there, with the options and the keys that `out/ggg` has.
And an app is one program with no engine in it, its module made into
C (below), on this host as on Vulkan's: `./build native-metal sand`
makes `out/sand-metal`, 304 kilobytes, and an app with threads,
`out/galaxy-metal`, 203. A program that computes is made so by its
path: `./build native-metal tests/compute.schwa` makes
`out/compute-metal`, which takes its arguments as any command does,
`out/compute-metal cells.bin`.

What was measured there:

- Every shader that `tests/msl.mjs` builds, 70, is one that Metal
  takes; and it runs the tests' own that compute, with no window, for
  what the page's say in a browser (`tests/shade.html`): the same
  functions on the CPU and on the GPU, the GPU's own functions,
  memories of every kind, groups that wait, subgroups.
- MSL is longer than WGSL: 1.35 times its bytes over those shaders.
  A whole number wraps there by being read as one without a sign and
  back, which is said at each sum.
- A frame of a scene that stands still, with depths and four samples
  to a pixel, is the one that the host by Dawn draws, to the byte; so
  is the one of the same app as a program with no engine.
- Sand's frame is made in 4.8 thousandths of a second, and the
  starlings' in 10 to 12, in a window of 1280 by 800 that is never
  shown.

What is other in it than in the hosts above:

- **Nothing is bound and kept.** Metal has a pass told each buffer and
  texture as it draws: the memory of number k is the buffer or the
  texture k, and a sampler is by its place among the shader's
  samplers, of which Metal has 16. The buffers that corners are read
  from are the last of a shader's, 29 and down, so a shader goes to
  26 memories at the most here.
- **What Metal tells no shader, the host does**: how many words a
  memory is, and how many groups a run is of, in a buffer of the
  host's own words, number 30 (`schwa/msl.schwa` says which word is
  which). Of a run whose groups a buffer says, the GPU copies
  them there from the buffer, ahead of the run.
- **What a module writes to a buffer goes in order**, with the runs and
  the passes that Metal was given: it is put in a buffer of the host's
  own, and the GPU copies it from there once it is so far. Nobody waits,
  unless more than 256 MB would be so on the way. Of 1000 runs, with 256
  KB written ahead of each, the whole took 0.1 seconds, where it took
  0.45 as long as the host waited for the GPU at each write. Where the
  GPU has nothing left to do, the host writes the buffer itself.
- **A texture's smaller levels are made by Metal** (`shader-mips`),
  and not by a shader of the host's that draws each: of a format that
  Metal can draw on and sample between.
- **A shader's run is timed with what it was given with**: Metal says
  when the GPU began and ended a set of commands, and a run or a pass
  is given alone.
- A texture of a row of texels is none here, nor a depth of 24 bits:
  that one is of 32.
- Nobody looked at its window, as of the others on a Mac.

## That program, with its app's code compiled ahead of time

*Works on Linux, where it was tried on 2026-12-04, unseen and unheard,
for every app but the console; one with threads, the second way alone.
On a Mac (above) the second way works, threads too, and the first was
not tried. `host/c/`, `host/c/native/`, `tools/native.mjs`.*

The program above compiles a module as it begins, by wasmtime, whose
library is 30 megabytes. A module's code may be compiled before that,
once, where the app is built. Two ways were built, to be held to each
other, both of the host on Vulkan and its own files as they are.

**By the engine, for an engine that only runs.** wasmtime is built
small too, with no compiler in it (`min`, in the same archive): a
megabyte, linked into the program. That is in wasmtime's archive for
Linux and not in the one for a Mac, where it is built of wasmtime's
sources, 51.0.1, by Rust 1.97 or later and cmake, as its release
builds it (`ci/build-release-artifacts.sh`) but with Rust's own
library as it comes, and put at `host/c/unpacked/wasmtime/min`: the
program is 1.4 megabytes there. The program with the compiler writes a
module's code for it:

```bash
./build host-vulkan-ahead
```

```bash
out/ggg-vulkan --ahead sand tailwind
```

```bash
out/ggg-vulkan-ahead sand
```

`--ahead` writes `out/spirv/sand.cwasm` beside the module, which is
still read for its shaders. The host's files are built one way or the
other by what wasmtime's own header says it has: a compiler, threads.

**With no engine.** wabt's `wasm2c` writes the module as C, which gcc
compiles with the host into one program, the app's own: nothing is
read as it runs but the system's libraries. What the host asks of
wasmtime, some sixty of its names, is answered by 430 lines that
stand in for it (`c/native/`), so the window, the sound and the GPU's
files are the same; `tools/native.mjs` writes what is between the
module's C and those, and the module's shaders into the program.

```bash
./build native sand
```

```bash
out/sand-native
```

An app with threads is made so too, once the tool is taught them:

```bash
./build wasm2c
```

`wasm2c` as it is released makes no C of a module whose threads share
its memory, but for the simplest. It stops at a thread's sleep and at
its waking another (`memory.atomic.wait32`, `notify`), with nothing
said; and of a memory that is shared it has no `memory.fill`, `copy`
nor `init`, and no load nor store of a vector. `host/c/native/wabt.patch`
adds those, 250 lines to four of its files, and `./build wasm2c` makes
the tool of wabt's sources with it (cmake, g++; on a Mac, cmake and
Xcode's compiler), in the place of the release's. What a sleep and a
waking do is `native/waits.c`'s: the kernel's
own on Linux (futex), which wakes all who sleep on a place at once,
each on its own core; elsewhere those that sleep are in a row, and
begin one after another.

It needs wabt and simde, the headers that wasm2c's C has its vectors
by: unpacked in `host/c/unpacked/wabt` and
`host/c/unpacked/simde/simde` (releases of github.com/WebAssembly/wabt
and github.com/simd-everywhere/simde, the one named "amalgamated").
wabt 1.0.42 and simde 0.8.2 were used. Debian 13 has both as packages
(`wabt`, `libsimde-dev`), its wabt being 1.0.36, which was not tried.
On a Mac the same two were unpacked, wabt's release for it being
`wabt-1.0.42-macos-arm64.tar.gz`, and Galaxy's 12 threads ran with no
engine: a program of 200 kilobytes.

What was measured, on 2026-12-04, of six apps (demos, fireflies,
tailwind, beeps, boids, which is Starlings now, and sand):

In the table, `engine` is the program that compiles as it begins,
`ahead` the engine that only runs, and `none` the app with no engine.
Sizes are in kilobytes; times in millionths of a second, of a frame.

| | engine | ahead | none |
|---|---|---|---|
| the program | 160 | 1,400 | 195 to 340 |
| the engine beside it | 30,000 | in it | none |
| an app's code, beside it | its module | 45 to 235 | in it |
| building that code, seconds | 0 | 0.007 | 0.3 to 1.4 |
| tailwind's own code | 13 | 13 | 9 |
| the sand's own code | 13 | 14 | 9 |
| a frame of the sand, all told | 600 | 620 | 620 |

- **They draw the same.** A scene that stands still is the same frame
  to the byte in all three, and a test's shaders say the same of the
  GPU (`tests/programs.sh`).
- **gcc's code is faster than the engine's**, by a third, of what the
  module itself does in a frame. It is not seen: that is a few
  hundredths of a frame's making here, the rest being the GPU's and
  the host's.
- **Nothing is gained at the start** that could be told apart: a
  program is about 260 thousandths of a second from its start to its
  first frame in all three, most of it the window's and the GPU's.
- **An app with threads runs with no engine** (Galaxy, its 48
  threads each an instance on one memory), and is told the same of
  its threads as by the engine. A step of it, the middle of runs
  taken in turn on 2026-12-05: 0.82 thousandths of a second with no
  engine, 1.17 by the engine, and a browser showed 1.1. That was with
  24 of the machine's 48 threads busy at other work. A step wants
  them all at once, so what else runs is most of what it takes: 1.5
  with 36 busy, and 5 to 9 with all of them, on any host.
- **So what is gained is the size, and what is needed to run.**

What does not run:

- **An app with threads, by the engine that only runs.** The small
  wasmtime that there is was built with no threads; one built with
  them would have to be made from its sources.
- **The console**, and any app with a session, either way: a
  session's pieces are compiled as it runs.
- A program with no engine is one app: the directory of demos opens,
  and can go to none of them.

Not done: a program of several apps; the same for the host by Dawn,
which nothing stands in the way of; the engine that only runs, on a
Mac.

## What to ship: shaders made ahead, or the compiler

A module carries its shaders ready, in each language that it is built
for. The other way is to carry the sources and a compiler, and make
the code and the shaders where the module is run; or one program that
is the compiler, which is handed any app's sources (the console is
nearly that already). Measured on 2026-12-08, in kilobytes of 1024
bytes, with the same packed (gzip) in brackets:

| | code | WGSL | SPIR-V | sources |
|---|---|---|---|---|
| demos | 7 (4) | 12 (3) | 16 (5) | 93 (28) |
| fireflies | 21 (11) | 12 (3) | 16 (5) | 152 (44) |
| tailwind | 61 (27) | 12 (3) | 16 (5) | 251 (68) |
| beeps | 15 (8) | 12 (3) | 16 (5) | 130 (38) |
| starlings | 13 (7) | 529 (103) | 693 (220) | 393 (106) |
| sand | 16 (8) | 68 (14) | 109 (32) | 164 (47) |
| galaxy | 7 (4) | 12 (3) | 16 (5) | 102 (31) |

An app's sources are its own file and every library that it reaches,
whole, with their comments; the seven's, each file once, are 688
(186). The compiler in schwa, with no writer, is about 217 (89); the
walker and WGSL's writer add about 53 (22) to it, and SPIR-V's
writer about 22 (9): its functions, by the file that defines them.

- **One app, one language: its shaders made ahead.** Tailwind is 73
  (31) for a browser; its sources and a compiler are 520 (179). The
  seven for a browser are 795 (196) made ahead, and 958 (296) as
  sources with a compiler.
- **A shader is long beside the code that it is made of.** The box of
  sand's 13 shaders are 68 as WGSL and 109 as SPIR-V, of sources of
  164 for the whole app. The 2D shader, 12 and 16, is in every app
  that draws: five copies above.
- **Several apps, for several languages, are smaller as sources.**
  The seven made ahead for both languages are 1,680 (489). Their
  sources and one compiler with both writers are 979 (305), little
  more than half of that: the shaders of one app, Starlings, are
  1,221 (323) of it. A third language tips it further to the
  sources; one app, or one language, to what is made ahead.
- **Building takes a moment**: 30 to 40 thousandths of a second for
  an app here, of which 14 are Node starting; the console, which has
  the compiler in it, half a second.

Nothing is changed for this: a module carries its shaders. What it
says for later is that the 2D shader should be carried once for many
apps, and that only a host that runs many apps of three languages or
more would do as well to carry the compiler.

## An iPhone's app, an Android's

*Planned: nothing is built, and what follows is to be checked.*

Two ways for each, and the first is little work:

- **The browser's host in an app's web view.** An iPhone's web view is
  Safari's engine, which has had WebGPU since iOS 26; an Android's is
  Chrome's, which has it on Android 12 and later. The app is a shell:
  a web view, `host/web/` and the modules inside it. Sound, threads
  and the rest are as in a browser. Touch is told to a module as a
  pointer is.
- **A program of the phone's own.** On an iPhone no app may make
  machine code as it runs, outside a web view: so no engine that
  compiles, and the module is made into C ahead of time (`wasm2c`),
  with a WebGPU library on Metal, as the Mac's host has Dawn. On
  Android, the C host through the NDK, with wasmtime or `wasm2c`,
  wgpu-native on Vulkan, and SDL3, which runs there.

## What is not done, and why

- **SDL's own GPU.** It would be one host for Vulkan, Metal and
  Direct3D, and takes a shader in each one's own language: the two
  that the compiler writes, and a third for Windows that it does not.
- **A web view on a desktop.** It is a browser again; and Linux's
  (WebKitGTK) has no WebGPU.
- **Dawn's own package for Node (`webgpu`).** It draws to no window:
  a frame would be read back and copied to one.
- **wgpu-native in Dawn's place, in the host in C.** It was tried
  beside Dawn: given every shader of the tree, 101 of them, Dawn took
  all, and wgpu-native all but the one that needs `subgroups`, which
  it has not; it has 14 of what WebGPU names beyond what every GPU
  has, on the card they were tried on, where Dawn has 22. The host is
  written to WebGPU's own header for C, which both keep to, so the
  other is a small change away.

## From a key to the screen

Every host measures how long what is done with the keys and the mouse
takes to be seen, and an app may show it: `(input-to-screen)` and
`(input-to-present)` (`ggg/shell.schwa`), which Tailwind shows as ITS
under its right panel, or at the bottom of the field where the window
is narrow, beside how many frames it makes a second (FPS). Each thing
that happens that the app is told of, a key down or up, the pointer,
the wheel, a paste, is timed from when it happened, as the system
stamps it, to two moments of the frame that the app drew next: when
that frame was given to the screen, which every host with a screen
knows; and when it was on the screen, which a host knows where its
GPU or its browser says. The first is how long it took at the least;
the second is what is seen, and what Tailwind shows where it has it.

When a frame is given to the screen is when a browser has it
submitted, when the window under Node has swapped it, and when the
program in C has presented it. When it is on the screen:

- in a browser, of a key or a button, by Event Timing: of those that
  took 16 ms or more, to 8 ms; of the pointer's moves, never;
- in the window under Node, and in the program in C on Dawn, never:
  neither says;
- on Vulkan, each frame, by `VK_KHR_present_wait`, where the driver
  has it;
- on Metal, each frame, by its drawable's `presentedTime`.

What each does to keep it short:

- **The program in C**, on any GPU, waits for the screen's room for a
  frame before it asks the keys and the mouse what they did, not
  after: so what they did is as new in the frame as it can be.
- **On Vulkan and on Metal**, a frame that waits for the screen's turn
  would also wait behind others in the screen's queue. So a frame
  first waits for the one before it to be seen, and then for as long
  as leaves just time to make it before the screen's next turn, and
  only then asks the keys and the mouse (`timed_to_screen`,
  `c/window.c`): no frame waits behind another, and each begins as
  late as it can. How long a frame takes is the longest of the last
  32; it is given 3 ms to spare at first, a millisecond more each time
  a frame came a turn late, and a quarter of one less after 120 that
  came in time. A frame that is not seen in a tenth of a second, as
  of a window that is away, leaves the next 120 untimed; frames that
  came a turn late 8 times in a row with no wait of their own, as for
  a desktop that wants a frame long before the screen turns, are
  timed so no more; and an app whose frames take longer than the
  screen's turn has them shown as they come, as before.
- **On Dawn** nothing says when a frame is on the screen, nor keeps
  the screen's queue short: a frame waits in it behind as many as Dawn
  keeps there, which it does not say. Of the programs in C, the one on
  Vulkan is the one to run where it matters.
- **A browser** has the app draw in the page's own thread, in the
  frame that the browser asks for, after it has told it what happened
  since; what the browser does after that is its own. An app that is
  interruptible, the console, runs in a worker, and the page draws its
  frame when the worker sends it, after the browser's turn: a frame of
  the browser's later than an app in the page.

`GGG_TRACE=FILE` has the program in C write there, besides each key,
each frame that the GPU saw on the screen, how long after what it
answered, and each change of the time a frame is given to spare.

None of the timing to the screen has been tried on a screen that is
seen. The tests' windows are never shown, and the GPU says a frame of
one is on the screen as soon as it is given, so such a window's
frames are timed as they were before: what is checked there is how
long they took to be given to the screen, in a browser, under Dawn and
on Vulkan, and in a browser how long a key took to be on the screen.

## What a host does

For whoever writes one. A module imports functions by a group and a
name, and exports what its host calls; each library says what it asks.
A function that a host has none of does nothing and returns 0, so a
host may begin with a few.

A host in JavaScript, where there is WebGPU, need not be written
again: `js/ggg.js` does all of the below, and asks only for a place
to run at. What a place is asked is said where `boot` is, in that
file; `web/page.js` and `node-sdl/window.mjs` are the two there are.

An address comes from a module as a number with a sign, so past 2 GB of
memory it is less than 0 in JavaScript: write `at >>> 0` before it is an
offset. Node's host of programs and `js/ggg-file.js` do. `js/ggg.js` does
not yet, so an app with more than 2 GB of memory would fail there.

- `ggg/host.schwa`: a log, the time, leaving for another app, the
  pointer shown, hidden or held for the app, what a copy takes,
  arguments, files, threads, what the host was built of (`host`
  `built`: the commit, of a binary with no engine). A pointer that is
  held is not seen and
  does not stop at the app's edge: the host tells it on from where it
  was held, by how far the mouse went, and tells the app when it
  holds it no longer (`pointer` with 3). A browser holds one only
  when a key or a button has just gone down, and lets go at Escape;
  the host in C holds it at once (SDL's relative mouse); the window
  under Node can't, and says so.
- A folder's names (`file` `list`) are one answer, as `ggg/host.schwa`
  lays it out: each name with its size and time, a folder's with a
  slash, in the order that the disk has them. The host writes it only
  where all of it fits, and says how big it is either way, so that the
  module can ask again with that much room; the module puts the names
  in order. `js/ggg-file.js` makes it for a host in JavaScript, and
  `c/folder.h` for one in C. Node's host, the window under Node and the
  programs in C list a folder; a browser says -1, which is none.
- A folder made (`file` `make-folder`), and a file given another path in
  the place of what has it (`rename`), in one step, as POSIX has both.
  Node's host of a program and those in C have them.
- Files open, by a handle (`file` `open`, `take`, `put`, `close`): the
  system's number of the file and 1, so that 1, 2 and 3 are a
  program's standard input, output and error, and every thread has the
  same; 0 is what a host that has none of these gives. A read takes
  what has come, up to the room it is given, and sleeps until some
  has: 0 is the end. A write goes on until all of it is written. A
  read from a place in the file (`take-from`, whose place is an i64, a
  BigInt to JavaScript) gives all that was asked for but where the file
  ends, and moves nothing; how long the file is (`how-long`) is an f64,
  so that a host that has none of these may return a plain 0. Each
  function of the files' that fails returns -1, and the host keeps why
  for the thread, until another fails: `file` `error`, a kind that
  `ggg/host.schwa` names, the same on every host, and `error-code`,
  the system's own number. Node's host of a program and those in C have
  them (`c/files.h`), the one with a window for its apps too, and for
  their threads; a page has none, nor has the window under Node.
- `ggg/gpu.schwa`: frames by records, buffers, textures, passes,
  shaders that compute, fonts. A host that can wait for the GPU, as no
  page can, reads a buffer at once (`take`), which is what a program
  has in place of the answer that comes to an app (`read`).
  The shaders are in the module, in a section named "wgsl". A font's
  glyphs are drawn a character at a time, as the module asks (`font`
  `glyph`, by a code of Unicode's), into an atlas of a byte of cover
  for each pixel, 2048 across, in rows, with a pixel to spare around
  each; the module decides which characters there are, and what any
  other is drawn as. A character that the font has not is drawn in a
  font that has it, as a browser does: the host in C asks fontconfig
  for the fonts it would choose for the family, in order, and takes
  the first that has it. One that no font has is some glyph that
  shows: the face's U+FFFD in C. Emptied (`font` `reset`), the atlas
  sends nothing again: the rows drawn on after are sent, and the
  glyphs asked for after are all in them. `js/ggg-font.js` and
  `c/font.c` do so. The rows drawn on since the frame before go to the
  GPU before a pass is run too, as well as with the frame: a pass may
  draw text (`ggg/onto.schwa`). And a shader's
  memories named "records", "extras" and "screen" are the frame's own
  in the frame, but in a pass they are what the module has bound by
  those names, if it has. How long a frame took to
  make (`took`) is the host's to measure, and -1 from one that can't:
  the wait for the screen is not in it, so the GPU's work is to be
  known done apart from the frame's being shown. A host may time only
  some frames, where that costs; it times the one after each that the
  app asked in.
- A session gives its layer shaders again as it runs, those that are
  new or another (the console's pane). One that draws, given in place
  of one that draws, takes over at the next frame or pass that the
  module makes of the layer, and not once it is made: the frame that
  the host has until then was made for the one there was, and is drawn
  by it as often as the screen is, while the new one may ask for a
  memory that the module binds only as it draws anew. So a frame that
  the session made before it gave the shaders is not drawn either.
  What the session asks of the GPU after it gave a shader is done with
  that shader, in the order it was asked: a pass or a run that a
  statement does once is not done again, as a frame is. If the GPU
  refuses the text, it is done with the shader there was. A host that
  makes a shader at once, as the hosts in C do, has nothing to do for
  this. In JavaScript the GPU answers later, so `js/ggg.js` holds what
  the layer's module asks, and what its frames bring, until the answer
  comes, and draws the layer as it was meanwhile. In a browser that is
  about 5 ms for a small shader and 25 ms for the one that draws
  records. In the window under Node it is up to 0.1 s, since its
  package asks for the GPU's answers ten times a second.
  `js/ggg.js` and `js/ggg-app.js`, and `c/session.c` with each GPU's
  files, do so.
- `ggg/shell.schwa`: what the host calls: `resize`, `init`, `frame`,
  `pointer`, `key`, `key-up`, `wheel`, `room` and `paste`.
- How long what the app was told of took to be seen (`host`
  `latency`), since it last asked, at the mean: to the frame's being
  given to the screen (0), and to its being on it (1), or 0 where
  nothing was (From a key to the screen, above). `js/ggg.js` does it
  for a host in JavaScript, which tells it when each key and pointer
  happened; `c/window.c` for one in C, with `gpu_shown` of each GPU.
- How the apps that the host runs draw (`ggg/watch.schwa`, the group
  "watch"), for an app that watches them, as Monitor does: `read`
  writes all that the host tells at a place of the module's, laid out
  as the library says, where it fits, and says how big it is either
  way, or 0 when nothing is new since it last wrote it. The first call
  has the host begin. Of each app, half a second at a time, for two
  minutes: when each frame began, and so those the screen's refresh
  says were missed; how long each frame took to be given to the GPU,
  and to be done by it, of those timed; the frames not drawn again;
  the input's latency; and the memory. `js/ggg-watch.js` does it for a
  browser's pages, a desktop's and one that runs an app alone, which
  tell each other of their apps by a `BroadcastChannel`. The host in C
  and the window under Node tell nothing yet: the function returns 0.
- The windows of a desktop's apps (`ggg/windows.schwa`, the group
  "windows"), for the app that is the desktop alone. `show` is a table
  of the windows, from the lowest to the top one, and which has the
  keys, and the host does as it says. A row says where a window is, how
  high its bar is, whether it is put away, and how it is framed: its
  edge, its corners and its shadow. `keep` is the keys that no app is
  told of; `open` is an app opened for a window, whose number is its
  argument; `close` and `stop` are of one window; and `full-screen`
  takes the whole screen for the desktop, or gives it back. The host
  calls `windows-opened`, with the window that it was opened for and,
  as a pasted text, its app's name, and `windows-closed`, also for those
  there were before the desktop first said a table; `windows-told`, for
  how a window draws, when that changes; `windows-pointer`, for a
  window's bar and edges, and for a button that goes down inside;
  `windows-key`; and `windows-full-screen-left`. What an app is told
  goes to it straight, by the last table, so that it waits for no other
  app. While the desktop can't be told, the host sees to the windows
  itself, with bars of its own.
- What a desktop draws beside its frame (`ggg/faces.schwa`, the same
  group's `face`): a picture for a canvas that the host puts on the
  screen, made of records and extras as a frame is, and drawn by the
  same shader over nothing. A window's number is the face of its bar,
  which moves with the window, and numbers from -3 down are faces of the
  desktop's own, with rows in the table of windows. The desktop says
  every face again at each frame, and the host draws those that changed.
  `js/ggg.js` draws them, and `web/desktop.js` has their canvases;
  another host has no windows, and the functions do nothing.
- The sessions of a desktop's windows (`ggg/sessions.schwa`, the group
  "sessions"), for an app that is a console of one. `join` has the app
  told of a session, first of the last lines that were said of it;
  `ask` asks the compiler something of it, a statement or a list of
  what it has, and is answered later, in order; `stop` breaks off what
  it runs. The host calls `sessions-said`, `sessions-answered`,
  `sessions-changed` and `sessions-ended`, each text written where
  `shell-room` says, as a paste is. A statement is answered once that
  session has run it. `web/desktop.js` does it;
  another host has no such sessions, and the functions do nothing.
- `ggg/sound.schwa`: a second instance of the module, in the thread
  that the sound device calls: `sound-room` for records, a record at
  a time, as the game sent each; `sound-fill` for frames. A module
  that plays recordings has `ggg/clip.schwa` fill both, which is
  nothing to a host.
- `ggg/thread.schwa`: an instance for each thread, on one memory. The
  program in C runs each in a thread of the system's, with a stack of
  8 MB. A session's thread has an instance of each of its pieces, those
  that come later too, and `end` (`threads-end!` in schwa) ends those
  that were started with one function. What a host does so that every
  thread has a piece before anything calls it, and to put right what a
  stop or a trap left half done, is at the head of `js/ggg-thread.js`.
  The code of the libraries that it calls for that, `lock-broken-off`,
  `thread-broken-off`, `pool-broken-off` and `pool-rouse`, it finds
  among the pieces by name, and leaves out where a session has none.
- A session's compiler names the pieces that nothing needs any more, in
  a line `forget` with their numbers: a host counts the `piece` lines
  as they come, the first being 1. It is about the pieces that a host
  keeps to give to a session or a thread that begins later. A host that
  lets go of them has a session that can go on without end
  (`js/ggg-session.js`); one that doesn't know the line may ignore it.
  The program in C ignores it: its console is one session with no
  others below it, and wasmtime frees the instances of a store only
  with the store. So the console in C still grows with every statement.
- The network, `ggg/host.schwa`'s group "net", and `host` `random`
  (NETWORK.md): a name looked up, a connection begun, bytes handed on
  and taken as the system has them, a connection ended, a sleep until
  there is news, and random bytes from the system's source of secrets.
  Nothing more: which address to try and for how long, TLS, HTTP,
  redirects and what a certificate is worth are all the module's
  (`ggg/net/`, `ggg/crypto/`), so a protocol more needs nothing here.
  No call waits but `net-wait`, and that one only where there is no
  screen: a frame is never held up by the network. `js/ggg-net.js`
  does it for a host in JavaScript, by node:net and node:dns; Node's
  host of a program runs that in a worker (`node/node-net.mjs`), as its
  module never lets Node's loop turn; `c/net.h` does it for both hosts
  in C, by sockets that never block and getaddrinfo in a thread. A
  browser has no connections to give: it has `net-fetch`, a URL asked
  of the browser's own fetch, by a request whose head (its first line
  and the app's fields) and body the module wrote, whose answer the
  module reads as HTTP/1.1 would have it, so `ggg/net/download.schwa`
  is the same above it.
