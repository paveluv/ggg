# Running ggg programs

A module of the stack is WebAssembly, and it runs wherever there is a
host for it: the code that is not WebAssembly, which gives the module
a screen, a GPU, keys, a clock, a device to be heard by. This is the
guide to every way there is of running one, and to those that are
planned. It is kept as the hosts are: a host that is added, or a way
that is tried and given up, changes this file in the same commit.

One thing holds for all of them: **a shader is WGSL.** The compiler
writes a module's shaders in WGSL and in nothing else, so that it
stays small, and a host is one whose GPU takes WGSL: a browser's, or a
library that is WebGPU outside a browser (Dawn, wgpu). A way that
would want the compiler to write another shader language is at the
end, under what is not done.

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
  made a binary.

## The ways, at a glance

- **A browser** (`web/`): works. Everything the stack has.
- **Node, with a window** (`node-sdl/`): works on Linux; not tried on
  a Mac. Everything a browser runs, in a window of the desktop's.
- **Node, with no screen** (`node/`): works. Tests, tools, programs.
- **A binary with no engine in it** (`c/`): works, for programs of
  the command line.
- **A program of Linux's own, with no JavaScript** (`c/`): works on
  Linux. Everything a browser runs. Not written for a Mac.
- **The same program with no compiler of WGSL in it**, on Vulkan
  itself (`c/`): works on Linux, but for what a session draws.
- **An iPhone's app, an Android's**: planned.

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
and a module's name opens that one, as `?app=tailwind`.

`demo/` is a copy of this host with the built modules beside it
(`./build demo`), to be served as it is; GitHub Pages serves it.

An app that runs threads needs a page that is isolated from other
sites. Where the server does not say so, the page has a worker add the
headers (`web/isolate.js`) and loads itself again. A page is heard
only once a key or a button has gone down: that is the browser's rule.

## Node, with no screen

*Works. `host/node/`.*

What it runs: a module for what it computes. Tests (`tools/test.mjs`),
the compiler (`tools/run.mjs out/schwac.wasm ...`), a session at the
terminal (`tools/repl.mjs`), a game played by nobody for what it says
(`tests/tailwind.mjs`). What would draw does nothing; what would be
heard is made as numbers, and nobody hears it.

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
run. `./build schwac-native` makes the compiler so: a third of a
megabyte, and three times as fast to build a module as under Node.

It needs wabt 1.0.37 or later (the first whose `wasm2c` has
`try_table`) and a C compiler.

- Debian and Ubuntu: `apt install gcc`. Debian 13's `wabt` is 1.0.36,
  which is too old: unpack a release from
  github.com/WebAssembly/wabt/releases and say where it is,
  `WABT=/path/to/wabt-1.0.42 ./build schwac-native`.
- A Mac: `brew install wabt`.

```bash
./build schwac-native
```

It has no window, no GPU and no sound: see a program of the machine's
own, below, for those.

## Node, with a window

*Works on Linux, where it was tried: Debian 13, X11 by way of Wayland's
XWayland, an NVIDIA card. Not tried on a Mac. `host/node-sdl/`, with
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
the screen, and `--mute` has nothing heard.

An app is as large in the window as in a browser's page: the window's
size is counted in the desktop's units, of which a screen of many
pixels has fewer than pixels, and the app is told how many pixels
there are to one. On X11 the desktop says that by a resource of the
screen's, `Xft.dpi`, which `xrdb` reads (`apt install
x11-xserver-utils`, where a desktop has not brought it); `--scale 2`
says it in the desktop's place.

In the window:

- Alt and the left arrow goes back to the app that was left for this
  one, as in a browser.
- F11, or Alt and Enter, has the window fill the screen, or not.
- Control or Command with C, X and V copies, cuts and pastes.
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
- A window that was shown was read back from the screen, and was the
  frame. The keys and the mouse were tried by events that a test
  makes as SDL would, and not yet by a hand; nor has anyone listened
  to it.

## A program of Linux's own, with no JavaScript

*Works on Linux, where it was tried: Debian 13, X11 by way of Wayland's
XWayland, an NVIDIA card. All the demos run. Not written for a Mac yet.
`host/c/`.*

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
- wasmtime's library for C and Dawn, which are not apt's: a file of
  each project's releases, 16 and 26 megabytes, unpacked into
  `host/c/unpacked/`, where they are 100 and 90. These are the two that
  were tried:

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

`./build host` makes `out/ggg`, of 18 megabytes, and says what it
lacks if it can't; `WASMTIME` and `DAWN` say where the two libraries
are, if not there. `out/ggg` opens the demos' window, and a module's
name or its path opens that one, as `out/ggg tailwind`. The options
and the keys are the window under Node's: `--size`, `--scale`,
`--fullscreen`, `--mute`; Alt and the left arrow to go back, F11 to
fill the screen, Control with C, X and V. An app is as large as in a
page, by the desktop's scale, which SDL3 knows; and it is heard from
the start.

`./build test` builds it and tries it, where the libraries are
unpacked and there is a screen: in a window that is never shown, with
nothing heard (`--hidden`, and `--do`, `--ms` and `--shot`, which are
as `host/node-sdl/shot.mjs` has them).

What is known of it, and what is not:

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
  of Wayland's own is written and was not tried; one of a Mac's is
  not written.
- The keys and the mouse were tried by events that a test makes as
  SDL would, and not yet by a hand; nor has anyone listened to it.

## The same program, with no compiler of WGSL in it

*Works on Linux, where it was tried: the same machine. All the demos
run; in the console, what a session draws does not. `host/c/`.*

Almost all of `out/ggg` is Dawn, and most of Dawn is its compiler of
WGSL with what checks that compiler's work: some 9 of the program's 18
megabytes, where the host's own code is a tenth of one. `out/ggg-vulkan`
is the same host on Vulkan itself, with none of Dawn in it: 159
kilobytes. Two of its files are other, `gpu-vulkan.c` and
`own-vulkan.c`, in place of the two that speak to a WebGPU library;
the window, the keys, the fonts, the sound, threads and the session
are the same files.

A Vulkan driver takes a shader in SPIR-V, and the compiler in schwa
writes WGSL and nothing else. So a module's shaders are turned into
SPIR-V as it is built, by tint, the compiler of WGSL that Dawn has,
used as a tool on the machine that builds: the compiler in schwa is no
larger for it, and a module for a browser is as it was.

It needs what the program above needs, but for Dawn itself, of which
only tint is used; and Vulkan's headers:

- Debian and Ubuntu: `sudo apt install libvulkan-dev`, besides what
  is said above.

```bash
./build spirv
```

```bash
./build host-vulkan
```

```bash
out/ggg-vulkan
```

`./build spirv` makes each app again in `out/spirv/`, with a section
"spirv" in place of "wgsl" (`tools/spirv.mjs` says what is in it; tint
is the one that Dawn was unpacked with, and `TINT` says where another
is). `./build host-vulkan` makes the program, and `out/ggg-vulkan`
runs the modules of `out/spirv/`, with the options and the keys that
`out/ggg` has.

What was measured, on 2026-12-04:

- Every shader of the tree, 101 of them in 157 stages, was turned so,
  and `spirv-val` took each as fit for Vulkan 1.1.
- SPIR-V is larger: 3.7 times the WGSL's bytes, over the tree. A
  game's module of 95 kilobytes, 19 of them WGSL, is 151 so.
- A scene with depths and four samples to a pixel is drawn to the
  byte as the host by Dawn draws it, and so is the demos' page; the
  suite holds the first to that.
- A step of the box of sand's cells takes the GPU 9 millionths of a
  second here, and the box is drawn 62 times a second.

What is known of it, and what is not:

- What a session draws is not drawn: its compiler, in the app, writes
  WGSL as it goes, and nothing here takes that. The console's own
  screen is there, and what is typed is built and run. A writer of
  SPIR-V in the compiler itself would be about as large as the one of
  WGSL, which is 28 of every 100 bytes of the compiler's code; it is
  not written.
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
  with wgpu-native on Metal: the Mac's host again. On Android, the
  C host through the NDK, with wasmtime or `wasm2c`, wgpu-native on
  Vulkan, and SDL3, which runs there.

## What is not done, and why

- **SDL's own GPU, Vulkan or Metal by hand.** Each takes another
  shader language (SPIR-V, MSL), which the compiler would have to
  write: more compiler in every app that ships it. Not while WGSL
  reaches every platform by a library.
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

## What a host does

For whoever writes one. A module imports functions by a group and a
name, and exports what its host calls; each library says what it asks.
A function that a host has none of does nothing and returns 0, so a
host may begin with a few.

A host in JavaScript, where there is WebGPU, need not be written
again: `js/ggg.js` does all of the below, and asks only for a place
to run at. What a place is asked is said where `boot` is, in that
file; `web/page.js` and `node-sdl/window.mjs` are the two there are.

- `ggg/host.schwa`: a log, the time, leaving for another app, the
  pointer shown or hidden, what a copy takes, arguments, files,
  threads.
- `ggg/gpu.schwa`: frames by records, buffers, textures, passes,
  shaders that compute, fonts. The shaders are in the module, in a
  section named "wgsl".
- `ggg/shell.schwa`: what the host calls: `resize`, `init`, `frame`,
  `pointer`, `key`, `key-up`, `wheel`, `room` and `paste`.
- `ggg/sound.schwa`: a second instance of the module, in the thread
  that the sound device calls: `sound-room` for records, `sound-fill`
  for frames.
- `ggg/thread.schwa`: an instance for each thread, on one memory.
