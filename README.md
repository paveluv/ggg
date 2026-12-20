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
`node tools/run.mjs out/schwac.wasm FILE out/NAME.wasm wgsl`. SCHWA.md
is the guide to writing schwa.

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
It has no window, GPU or sound. A trap prints what it was and the
functions it was in, and the program exits with status 70. You need
wabt 1.0.37 or later and a C compiler. A program with threads also
needs the patched `wasm2c` that `./build wasm2c` makes.
host/README.md has the details.

### The demos

Each demo below is named as a page opens it, `?app=name`. In a window,
give the name alone: `node host/node-sdl/run.mjs name`.

`?app=console` is a session at a screen. You type schwa one statement
at a time. The compiler is part of the app: it builds each statement,
and the statement runs as you enter it. The screen has two halves.

- On the left are the session's lines and the statement you are
  typing. Return runs the statement if its brackets are all closed,
  and starts a new line of it if they aren't. Shift-Return always
  starts a new line, and Control-Return always runs it. Up and Down,
  on the statement's first and last lines, step back and forth through
  earlier statements. The statement is colored as you type, and the
  bracket at the cursor is highlighted with its matching bracket.
- On the right is what the session draws. Under it are the session's
  definitions, each hook with the library it belongs to. Click a
  definition to see what it was made of, what was made of it, and the
  statement that made it.

Escape or Control-G stops what is running. In a browser with
JavaScript Promise Integration (JSPI: Chrome 137, Firefox 153, Safari
27), the keys and the screen keep working while a statement runs. In
other browsers the screen waits for the statement, and Escape still
stops it. See [A session](#a-session) below.

The session is an app that you write while it runs. What it draws is
shown, and changes as you change the code:

```scheme
> (impl (app-draw [w f32] [h f32])
    (fill-circle (/ w 2.0) (/ h 2.0) 60.0 (rgb #xffc857)))
implemented app-draw
> (var x f32 0.5)
defined x
> (impl (app-frame [t f64])
    (set! x (+ 0.5 (* 0.35 (sin (f32 (/ t 500.0)))))))
implemented app-frame
> (impl (app-draw [w f32] [h f32])
    (fill-circle (* w x) (/ h 2.0) 60.0 (rgb #xffc857)))
reimplemented app-draw
```

The circle appears with the first statement, and moves from side to
side after the last. If you give `app-draw` another body, with another
color or another shape, the next frame draws that, and the circle goes
on from where it was. `app-draw` and `app-frame` are hooks of the
shell, which calls them. `impl` gives a hook its body; `func` defines a
function of the session's own. After each `impl` here, the session also
says that the hook is `cpu-only`, and why ("Where a function runs",
under [Shaders](#shaders)).

`?app=fireflies` is a game, which starts as soon as it opens. You move
a jar with the mouse or the arrow keys, and catch the fireflies that
are lit. The moths set out when you first move the jar. A moth cracks
the jar, and the third crack breaks it; a click, Space or Return then
starts a new game. Every ten fireflies make a level, which brings one
more moth and makes all the moths faster.

The game has sound once you press a key or the mouse button. A catch
rings, a note higher for each firefly in the jar. A level begins with
four rising notes. Wings are heard as the moths set out. A moth knocks
on the glass, and the glass rings. The jar breaks with a crash, and its
pieces ring to both sides. Under it all is the meadow: three crickets,
each in its own place with its own song, and the air over the grass,
which swells and dies away like a breeze. The crash startles the
crickets, and they start again one by one.

`?app=tailwind` is a game in the style of an old arcade shooter. A
silver plane flies up the screen over a sea that scrolls by under it.
It goes through three zones, each with its own flights of enemies and
a great machine at its end:

- a coral sea, with palms, huts and lighthouses, and a flying fortress
  that is armored until the gun on each wing is shot off (the screen
  says so, and a ring marks each gun);
- ice fields, with pines and icebergs, and an airship that sends wasps
  and mines;
- an ember reef, where pools of fire swell and vents smoke, and a
  flying wing that burns with beams, and dives.

After the third zone, the zones come again, harder.

Fighters come in formations: a line, a wedge, a sweep from the side, a
weave. Aces dive at the plane. Wasps follow it. Some come from behind.
Spinners fire in all directions. Helicopters stay over the plane.
Bombers lumber down. Mines drift, and burst in a ring of shots. On the
ground, guns and boats turn to aim at the plane, silos fire rockets
after it, and a ship goes by with three guns and a bridge. Fuel tanks,
radars and hangars are there to be shot too.

The plane has one of three guns, each with four levels of power. The
vulcan fires a fan of shots, the laser fires bolts that go through what
they hit, and missiles find their own way. What is shot down may leave
a pickup, marked with a letter, and words rise from the plane to say
what it took:

- P: a stronger gun. Bombers leave them.
- V, L or M, on a capsule that cycles through the three: the gun it
  shows when taken. Supply planes leave them.
- S: a shield for one hit. B: a bomb. W: a wingman.
- +: a life, left by a great machine when the plane has fewer than
  three.
- A medal: left when a whole flight is shot down, and worth more for
  each one taken in a row.

A score of 30,000 also gives a life, and so does every 70,000 after
that. A hit costs a life, the wingmen, and the gun, which goes back to
the first one. A P then comes down, so that you can start again on a
better gun. A wingman is lost when something hits it. The plane is hit
by whatever touches its body or its wings, as they are drawn.

Where the screen is wide, panels beside the field show everything:
the score, the zone, what each pickup does, what the plane has, the
keys, the frames a second (FPS), and how long a key or the mouse takes
to reach the screen (ITS). Where it is narrow, a bar over the field
shows the score and what the plane has.

Fly the plane with the mouse, with A, S, D and W, or with the arrow
keys. A mouse button, left or right, or Space fires for as long as it
is held. E, B or the middle button drops a bomb, which clears the sky.
P pauses the game and resumes it. A click, Space or Return starts a
game, so that it has sound from its first frame: the gun, the engine
and what is shot down, each heard from where it is on the screen.

The game is in parts (`games/tailwind/`). The field and its zones, how
a shape is drawn, what flies, the great machines, the kinds of what
flies, the ground, the pickups and the sounds are a library each. The
game's own file is its rules. Each kind of thing that flies is a row of
a table: how it looks (a function value), how big a target it is, how
much it takes to shoot down, what it scores, and how big its explosion
is. The rules look up the table and draw through it, so a new kind is
one function and one row.

`?app=galaxy` is six thousand bodies that pull on one another. The
pulls are computed as vectors, four at a time, and the bodies are
shared out among threads: at first, as many as the machine runs at
once. The up and down arrows double or halve the threads, T switches
between all of them and one, and Space starts the disc again. The
screen shows how long a step takes. On a machine with 24 cores, a step
takes 14.6 ms on one thread in Chromium, 2.4 ms on eight and 1.0 ms on
thirty-two. Its 48 threads, two to a core, are no faster than 32.

An app that runs threads needs a page that is cross-origin isolated.
A server makes it so with two headers (COOP and COEP). Where the
server doesn't send them, as `python3 -m http.server` and GitHub Pages
don't, the page has a service worker add them, and reloads itself
(`host/web/isolate.js`).

`?app=starlings` is a murmuration: starlings over a lake at dusk. There
are 16,384 birds at first, and up to 1,048,576. The GPU steers and draws
every bird; the CPU never holds the birds.

You sit on the shore among the reeds, looking toward the roost. From
then on, where you look is up to you, and so is following the flock.
The flock flies as one body around the reed bed where it roosts, a bar
out on the lake. It goes near and far, up, and down to the reeds. Now
and then a part of it plunges, and the birds around that part follow,
as flocks do before they go to roost. You can see through the flock
where its sheet faces you. It is dark where the sheet is edge on or
folded, and black for a moment as its birds bank across your line of
sight.

The lake is the one in the film that the flock was measured from, as
closely as the film's pictures show it: a pale blue dusk, woods in the
haze on the far shores, a wooded point of bare trees, and water that
reflects all of it upside down, the flock too. The water is like glass
in still air, ruffled in patches in light air, and covered in waves in
a breeze.

You move about the lake as in a first-person game. A key moves you
only while it is held, and you stop as soon as you let go.

- The mouse turns the eye, with no button down.
- W and S move you ahead the way you look, and back. A and D move you
  left and right, level. E and Q, or Page Up and Page Down, move you up
  and down, as a jet pack would.
- The wheel moves you closer to what you look at, or away: to the reed
  bed and among its reeds, into the flock, over it.
- `=` and `-` give a longer lens and a wider one.
- F turns the eye to the flock, once. H puts you back on the bank, as
  at first.
- M or Escape gives the mouse back; then a drag turns the eye, and M
  takes the mouse again. The window under Node can't hold the pointer,
  so there only a drag turns the eye.

You can also act on the flock:

- The up arrow brings a flock of the same size from across the lake,
  which joins this one.
- The down arrow sends half the birds to roost, down into the reeds.
- The left and right arrows make the wind weaker or stronger. With the
  gusts comes air that moves across the lake, faster the higher it is.
  It carries the flock off its roost, sways the reeds and ruffles the
  lake.
- A click sends a falcon, drawn in red, to where you look. It stays and
  hunts: it chases a bird, climbs, and dives again. There can be up to
  eight falcons, until Space sends them away. A flock opens around a
  falcon, is pulled into lobes with a neck between them, and may split.
  The birds in a falcon's way roll out of it, and the others take up
  the roll.
- B shows one starling up close as it flies. Pressed again, it shows
  the bird larger; a third time, not at all.

The app begins at the dusk of the film. N switches to a low sun, with
mist on the lake that glows toward the sun, and back to the dusk. The
other mouse button puts the sun where you look, anywhere from below the
horizon to overhead, and Shift with the arrows moves it. The sky, the
mist, the lake, the shores, the reeds and the birds are all lit by it.
Under a sun:

- The comma and the full stop make less mist and more.
- A sheet of small clouds lies high over the lake, lit by the sun from
  the side. The square brackets make fewer clouds and more.
- What stands shades what is behind it from the sun. The reed bed is
  dark under its lit tops, and the sun's reflection is hidden where the
  bed is in the way. X turns the shadows off and on again.

The reed bed is made of reeds, which stand around you as you fly into
it, and the wind goes through them in waves. Lily pads lie on the water
in front of the bank and around the bed, and two bare trees stand in
the water by the bank. The lake reflects all of it: the sky and its
clouds, and each tree and reed, upside down. Everything is drawn as
light into a picture of its own, and the screen's picture is developed
from that as a film is: what is very bright glows around itself, the
sun and its path on the lake most of all. The lake lies in land that
is solid wherever you fly: a shore with marsh in front of it, woods
with sides and tops, a wooded spit, a reed bed with an edge of its own,
and a horizon that is the sky's.

How a bird flies among the others is in `apps/starlings/model.schwa`.
It was built like an experiment. First, what flocks do was written
down, from field studies and from three films measured frame by frame.
Then each rule was kept only if a flock flown with it came nearer to
those numbers than a flock flown without it.
[The record](apps/starlings/model.md) has the measurements, the trials
that failed, what the model still does not do, and the papers.
`apps/starlings/bench.c` is the model again in C. It flies 16,384 birds
for three minutes in half a minute, and reports what was measured of
the film for them. The model's functions use numbers alone, so the same
functions run in a shader for the birds on the screen, and on the CPU
for a test, `tests/flock.mjs`:

| | the model | starlings |
| --- | --- | --- |
| share of the flock in one body | 1.00, at the least | one formation |
| nearest neighbour | 1.25 m | 0.68 to 1.51 m |
| headings alike (polarization) | 0.997 | 0.96 +- 0.03 |
| speed | 9.9 m/s | 9 to 12 m/s |
| thick : wide : long | 1 : 1.7 : 3.1 | 1 : 2.8 : 5.6 |
| thinnest axis along gravity (cosine) | 0.96 | 0.93 |
| a turn goes through the flock at | 21.4 m/s | 20 to 40 m/s |
| birds that take up the turn in full | every bird | every bird |
| outline unchanged after 1, 4, 12 s | 0.88, 0.74, 0.64 | 0.86, 0.73, 0.64 |
| dark inside unchanged after 1, 4, 12 s | 0.84, 0.59, 0.39 | 0.79, 0.51, 0.32 |

The last two rows are of 16,384 birds in the bench for ten minutes, as
the app begins, as a watcher on the shore sees them, beside the second
film. The other rows are of the test's flock of 1,024 in still air,
beside the field studies. A flock this large splits now and then, and
joins again. Over those ten minutes, all but 2 in a thousand of the
birds are in the largest part on average, and never fewer than 0.88,
where the film has 0.90.

The rules, each with the paper it comes from in the model's file:

- A bird flies as birds do: lift grows with the square of its speed,
  along its own up. It turns by rolling, so a banked bird sinks.
- A bird keeps away from its one nearest neighbour. It moves toward its
  seven nearest, the more so the more they are to one side, and goes
  the way they go.
- The flock is a sheet. A bird moves along its own up toward where the
  flock is thickest, as far as it can see, by a count of the birds in
  cells of 12 m. A bird with few others around it climbs that count's
  slope, which is what keeps a flock one body.
- A manoeuvre is a roll held for a time, and it is passed on: a bird
  that sees one begin near it starts the same roll 0.08 s later. A turn
  back to the roost is one. Turns are numbered, and a bird takes up only
  a turn newer than its last. So no turn goes round a flock twice, and
  of two turns begun at once, the later one reaches every bird. A quick
  roll out of a falcon's way is another manoeuvre, which fades from
  bird to bird.
- A bird far from the flock heads for where the flock will be, and
  hurries. So a part that the wind or a falcon has carried off comes
  back.
- What is outside the flock drives it. The roost is a place, a reed
  bed, with the air around it as far as a flock of that size needs. A
  turn back at its edge is skewed by a different amount each time, so
  no two crossings are alike. A descent to the reeds is begun by a few
  birds over them, and passed on as a turn is, less fully from bird to
  bird: a part of the flock plunges, and rises again. And the air
  moves, slower near the water and faster above it, and carries the
  birds: a flock is swept across the lake and beats back. Each bird
  keeps clear of the water from a height of its own, and none is set
  down on a floor, so a low flock's underside is ragged, not a line.
- A starling is drawn at its measured size (21.5 cm long, 38.6 cm
  across, wings of 82 square centimetres), and as much of it as is
  seen: a wing by how flat it lies to the eye. So a flock's darkness is
  the sum of its birds' sizes as the eye sees them. Its wings beat 10.7
  times a second and fold on the upstroke, in bouts with glides
  between, as starlings' wings do. A bird that is near is drawn feather
  by feather: a round body with a winter starling's pale spots and its
  green and purple gloss, wings and a tail of feathers edged in buff,
  and its wings blurred over the time that a camera's shutter is open.
- Under a sun, the light is computed. The sky is what the air scatters
  of sunlight, once and again, summed a step at a time along each
  direction into three tables that the shaders read. The same sums made
  on the CPU agree with the same made in C to within 0.7%. A camera's
  exposure is computed, so that both noon and dusk can be seen. The
  lake reflects that sky, and the sun as a path of light. A bird
  reflects 3.5% of the light on it, plus a gloss: from the sun, the sun
  in the lake and the sky, less what the flock between it and the sun
  blocks. So a flock is dark against the sun. With the sun behind you,
  it is brown, and a quarter lighter.
- The lake's surface is waves of fourteen wavelengths: a swell in still
  air, and the wind's own waves on it, as steep as water is measured to
  be in that much wind. Each pixel's view is reflected off
  the surface where it meets it: to the sky, to the shores as they
  stand from there, and to the birds, the trees and the reeds. These
  are drawn again upside down, in their colors, into textures that the
  lake's shader reads. Water reflects by Fresnel's law, less the more
  steeply you look into it, and shows its own color for the rest. Light
  air ruffles it in patches and leaves glass between them; that is the
  dark band far out on the film's lake.
- The shores are rings of woods around the watcher's place on the bank,
  each so many metres high and so far off, paler the farther they are.
  A view from wherever the eye has gone meets them where they stand,
  and from the air sees over them. The trees of the near point, the
  reeds by the bank and the reeds of the reed bed are strokes, each
  placed by its number alone, and the reeds move with the wind.

One step of the flock takes the GPU 0.31 ms for 16,384 birds, 0.47 ms
for 65,536 and 1.06 ms for 131,072. An earlier version took 1.23 ms for
16,384 and 4.10 ms for 65,536: its first shader went through every bird
in one GPU thread on every step, for something only a falcon needs.

`?app=sand` is a box to pour sand, water, stone, leaves and fire into,
all of it cells on the GPU. Sand falls and piles up. Water falls and
finds its level. A leaf grows where it is watered, and burns. A flame
boils water to steam, which rises and rains from the top.

- Hold the mouse button to pour where the pointer points. 1 to 5 choose
  sand, water, stone, leaves or fire, and 0 takes away.
- The arrows, or A, D, W and S, turn the box. The wheel moves the eye
  closer and away, and Space starts again.
- `+` and `-` double or halve the cells along each side: 64 at first,
  and from 16 to 512, as far as the GPU's memory goes. So you can see
  how big a box your GPU keeps up with.

It is also a manual test. Return and Backspace go through its
checks, each saying what to do and what you should then see. M turns
the four samples of each pixel off and on, H the shadows, and P the
cells' movement. L shows the pixels around the pointer, magnified.

`?app=beeps` is sounds made of numbers:

- 1 to 8 play a coin, a laser, an explosion and five more. 9 plays
  eight loud ones at once.
- The mouse button is a whistle for as long as it is held. It moves
  from ear to ear with the pointer, and is higher the higher the
  pointer is.
- E starts and stops an engine, which the left and right arrows lower
  and raise.
- R plays a tune that the app records itself, from its start. T stops
  it or plays on. The comma and the full stop go a second back and on,
  and the up and down arrows make it louder and softer.
- M plays an MP3 of the tree's, `apps/beeps/recording.mp3`, decoded the
  first time it is asked for. That works only in a window, since a
  browser's page reads no files.
- Space silences everything.

It draws each sound as well. And it is a manual test, by ear: one check
at a time says what to do, what you should then hear, and what you
should see. Return and Backspace go to the next check and the one
before. See [Sound](#sound).

`?app=widgets` is the widget kit (`ggg/ui/`, `UI.md`). It shows every
widget of the kit, page by page, in any of its four themes: Dusk,
Paper, Glass and Line. T or the dropdown at the top changes the theme
as the app runs. Over any theme you can choose an accent color and a
text size, and a switch, or D, disables the page's widgets. Like Beeps,
it is a manual test: a band at the bottom shows one check at a time,
what to do and what you should then see. Return and Backspace go to
the next check and the one before.

`?app=fetch` downloads a URL with `ggg/net/download.schwa`, and shows
everything on the way: each step and its time, the status, the header
fields, and the body as it arrives. Over https, schwa does TLS 1.3 or
1.2 itself (`ggg/net/tls.schwa`), and the app shows the chain of
certificates up to a root in the system's store. In a browser, the
browser's own fetch does the work, and no chain is shown.

The keys 1 to 9 download from the tree's own servers, which need no
internet. `node tools/serve-tls.mjs` runs them on this machine, with
certificates of their own that Fetch trusts as well as the system's.
They serve a chain of three, a certificate for another name, one that
has expired, a body in chunks, redirects, 10 MB, plain http, and TLS
1.2. Key 9 sends a POST with a body and header fields of its own, which
the server sends back. You can also type any URL in the field, and T
changes the theme. It is a manual test, as Widgets is. See NETWORK.md.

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
run, whose value is printed. Control-G, Escape or Control-C stops a
statement that is running, and the session keeps everything it had. The
session starts with `(ggg base)` and `(ggg math)`. To start with other
libraries, name them as arguments:
`node tools/repl.mjs "(ggg base)" "(ggg text)"`. It also reads
statements from standard input. See [A session](#a-session) below for
what it is made of.

`demo/` holds the page, the built modules and the libraries' sources,
which the console's compiler reads, side by side. It is kept in the
repository so that it can be served as it is, with no build. GitHub
Pages serves it at `demo/` under the repository's address, where it
opens on the directory. `./build demo` makes it again from the sources.

`tools/shot.mjs` runs a module in headless Chromium and saves a frame
as the GPU drew it. Its header lists what it can do first (wait, move
the mouse, press keys, run JavaScript):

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
  - Demos, the directory of the demos, which the page shows first. To
    add a demo, add a row to its table.
- `host/`: the hosts, in JavaScript and C: the only part of ggg that
  isn't written in schwa. There is a folder for each host, and folders
  for what several share.
  [host/README.md](host/README.md) is the guide to every way of running
  a module, with what each needs installed, and to the ways that are
  planned: an iPhone app and an Android app.
  - `js/`: what any host in JavaScript does, in a browser or under Node
    with a window. `ggg.js` is the host, and is given a place to run
    in. `ggg-thread.js` runs a thread of a module, and `ggg-app.js` a
    module that runs in a thread of its own. `ggg-font.js` draws the
    glyphs, `ggg-session.js` hosts a session, `ggg-file.js` gives
    files, and `ggg-net.js` the network.
  - `web/`: a browser's page as that place (`page.js`). `ggg-sound.js`
    is a module's sound, in the thread that the browser's sound device
    calls. `isolate.js` makes the page cross-origin isolated, which a
    page must be to share memory between threads.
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
    `program.c` is the host of a command-line program that is made a
    binary. `native/` stands in for an engine, where a module is made
    into C and runs with no engine at all.
- `demo/`: a built copy of the host's page and of the modules, ready to
  serve, with the libraries' sources, which the console's compiler
  reads. `./build demo` makes it.
- `bench/`: small programs written twice, in C and in schwa.
  `./build bench` builds them, times them every way they can run, and
  checks that they give the same results
  ([bench/README.md](bench/README.md)).
- `tests/`: the tests, which `./build test` runs.
- `tools/`: scripts for Node, such as `tools/run.mjs`, which runs a
  command-line program, and `tools/repl.mjs`, a session at the
  terminal.
- `build`: the build script. Its header lists every command.
- `out/`: what `./build` writes. Git ignores it.
- `SCHWA.md`: the guide to writing schwa, for agents and anyone else
  who writes it, with what makes its code fast. It changes with the
  language.
- `WEBASSEMBLY.md` and `SHADERS.md`: the ledgers of what schwa has of
  WebAssembly, and of a GPU.
- `WISHLIST.md`: what writing schwa has shown that it needs and doesn't
  have, with where it bit. Nothing in it is built before it is worth
  its cost.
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
  folder that `--lib` names (SCHWA.md).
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
  parts and exports their names again. `(ggg program)`, for example,
  exports `arg` and `arg-count` from `(ggg args)`.
- A macro's names mean what its own library means by them, even names
  that the user's file can't see. Its operands keep the meaning they
  have where the user wrote them. An inline function works the same
  way: its body is its own library's code, wherever it is written out.
- Only a library's own code sets its globals. A file that imports one
  can only read it.

A test may import `(internals library)`. That gives it everything the
library defines, exported or not, and lets it set the library's
globals. So no library has to export a name for a test's sake. Only a
test may do this.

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
    at a time, and learn why an operation failed.
  - `args` (`ggg/args.schwa`): the arguments that a program or an app
    is run with.
- **20**: schwac's libraries (`schwa/`). They import only libraries of
  layers 0 and 10. Everything else is above them, and they know none
  of it. The top file of schwac adds `(ggg program)`, so that it runs
  as a program.
- **30**:
  - `math` (`ggg/math.schwa`): the math that WebAssembly lacks: sines,
    cosines, arctangents, logarithms, powers and random numbers. Its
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
- **40**:
  - `gfx` (`ggg/gfx.schwa`): drawing, as records, and the shader that
    draws them, written as functions in the same file.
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
  - `unicode` (`ggg/unicode.schwa`): any Unicode character drawn as
    itself. Without it, gfx draws Latin, General Punctuation and the
    euro sign, and any other character as U+FFFD.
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
  - `program` (`ggg/program.schwa`): the same for a program with no
    screen: a `main` and its arguments.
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
can reach. Fireflies is 34.6 KB. Of that, 12.7 KB is its shader, as
the compiler writes it in WGSL, and about 6 KB is the code of its
sound. A frame costs it about 60 microseconds on the CPU, including the
host's calls to the GPU.

## Schwa

A library is made of definitions: functions, globals, constants,
layouts of memory, macros and a few more (SCHWA.md, section 3, lists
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
  is `f32.add`. A literal takes the type that its place wants: in an
  `if`'s second branch, the first branch's type, and in a `cond`, the
  first clause's. There are no implicit conversions between variables.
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
  `(when-some (s (find i)) ...)` tests a place that may be none, and
  names it as one that can't be. A number is not a place, and a place
  is not a number, without a cast: `((@ shot) a)`, `(i32 p)`.
  [PLACES.md](PLACES.md) is the design and says what is built of it,
  and [SCHWA.md](SCHWA.md) has every form.
- **Sum layouts.** `(layout fn (sub def) ...)` is a layout whose first
  fields are those of `def`.
  `(sum-layout (def d) (def.kind d) [def-fn fn] [def-global gvar])`
  says that a def is one of those kinds, and which number marks each.
  The expression that reads the number is yours, and nothing is laid
  out for you. A place of a kind can go wherever a place of the family
  is wanted. To go down from the family to a kind, use a form that
  tests and names: `(if-is (f fn d) ...)`, `when-is`, `while-is`, or
  `case-is`. A `case-is` with no `else` needs a clause for every kind,
  and the error names the kinds it lacks. Each costs what the same
  test written by hand does. The sound's records, and the compiler's
  forms and definitions, are families.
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
  first values over what has changed since.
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
  The module is left as it was, and can be called again. To ggg's
  hosts, bit 1 means stop.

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
  - What a check doesn't reach: a host function that doesn't return,
    and one instruction that fills or copies a great deal of memory.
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
  `ggg/math`. SCHWA.md, section 7, has the details.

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
SCHWA.md, section 5, says which operators, and the exceptions.

`(consts 0 kind-box kind-segment kind-polygon)` names integers in a
row, for kinds that only have to differ.

`(str+ "const N: u32 = " count "u;")` joins strings and integers into
one string at build time.

`(data name i32 1 2 3)` puts numbers in memory when the module starts:
`u8`, `i8`, `u16`, `i16`, `i32`, `i64`, `f32` or `f64`. `(size-of
name)` is its size in bytes. `(data names (@ str) "one" "two")` is
data of a place's type, here a table of strings: `names` is an `(@ (@
str))`, and `(^ (+ names 1))` is the second string. Data of places
holds strings, places known at build time, or `none` under an
`(@? T)`. In `i32` data a string is its address, read back with a
cast: `((@ str) (i32.load p))`. `(data-aside name i32 1 2 3)` keeps
numbers aside instead, in no memory, until `(memory.init name to from
n)` copies them to a place, as often as you like: for example, the
first values of what a program resets to how it began. `(data.drop
name)` releases them.

An `if` whose test is known at build time compiles to the branch it
takes, and the other branch is not even checked. So does a `case`
whose index is known, and a `br_if`. `(static-assert test "message")`,
in a function or among a library's definitions, stops the build unless
the test holds.

- `(type-is? form i64)` tells whether a form's value is of a type, and
  is known at build time too. So a macro can do one thing for an i32
  and another for an i64, with an `if` on it. That is how `for` counts
  in i64s if either of its ends is one.
- `(unroll (k 0 4) form ...)` writes the forms out once for each
  number, with `k` replaced by that number in each; it is not a
  variable. So it can be a lane's number, `(lane v k)`, or, given to a
  macro, a part of a name.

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
SCHWA.md, section 11, has the exact rules.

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
schwa. These two are the prelude's own:

```scheme
(macro (while test body ...)
  (loop top
    (if test
        (then body ...
              (br top)))))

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
- A macro may use itself, and a rule that fits or a known `if` is how
  it ends: `(macro (power x n) (if (> n 0) (* x (power x (- n 1)))
  1))`. One that never ends is stopped with an error, 1000 uses deep
  (200 among definitions).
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

The prelude's own macros (`meta/prelude.schwa`) are `when`, `unless`,
`cond` and `while`; `(for (i from to) ...)` and `(for (i from to step)
...)`, which counts down if the step is below 0; `(forever ...)`,
which a `return` or a branch to a block around it leaves; `inc!` and
`dec!`; `(one-of x a b ...)`, which evaluates `x` once; `when-some`,
`while-some` and `some-or`, for places that may be none, and
`when-is` and `while-is`, for sum layouts; `(each (s shots 128) ...)`;
and `check-near`, for tests. No other definition may take one of their
names.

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

At the terminal, the session runs in a thread of its own
(`tools/repl-worker.mjs`), and the terminal's thread keeps the keys.
The session is interruptible, on a memory that the two threads share:
it begins with `(interruptible)` and `(shared-memory pages)` among its
libraries, as a module's top file says them, and every piece is built
that way. While a statement runs, Control-G, Escape or Control-C
raises the word that the session's code looks at. The statement stops
and says "it was stopped", and the session keeps all it had.

The console (`apps/console.schwa`) is a session at a screen. It is an
app with the compiler in it, which calls `session-begin` and
`session-statement` as its own functions, and reads the compiler's
records to show the session's definitions. The app is interruptible,
so the browser's host runs it in a thread of its own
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
to stop the statement. This needs JavaScript Promise Integration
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
Chez compiler then builds every function of the session again, and
knows no more than that; `tests/depends.schwa` tests what schwac does
instead. Under schwac, the session's test (`tests/session.schwa`, 83
statements) runs about six times as fast as under the Chez compiler.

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
  buffer its bytes, a table its elements. A function with a new body
  takes the old one's place, and nothing is built again but what holds
  the function itself: a reference to it, or elements kept aside. A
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
  - "no longer defined": what the statement took out;
  - "imported": the libraries that an `(import ...)` brought in.

  A function that only has a new body is "redefined", and nothing is
  recompiled: its callers find it where the old one was. After the
  names, the session says where each function that it defined can run,
  if not on both the CPU and the GPU ("cpu-only", "shader-only"), and
  which shaders the statement wrote or rewrote (see "Shaders" below).
- A session is a module's top file being written. Its statements, put
  in a file, build as any module does, with every call direct.

Not there yet: threads, since every thread would have to be given
every piece; a statement that runs while another does; keys, the wheel
and pasting for what a session draws; and saving a session as a file.
A library's function that doesn't build in the session is left out,
and naming it says why: `thread-start` in a session begun without
`(shared-memory pages)`, for one.

Garbage-collected types are written in groups, each group the types
that refer to one another. To the engine a type is its group. So a
struct is the same type in every piece that has it only if each of
those pieces has just what the struct needs with it.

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
builds itself the same again. Its sources are nearly 30,000 lines
(about 31,500 with the libraries they import), and its module,
`out/schwac.wasm`, is 341 KB. Under Node it builds itself in about a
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
quotes, the ellipsis), and the euro sign. That covers German, French,
Polish, Czech, Hungarian and similar languages.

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
draws a frame's records is at the end of `gfx.schwa`:

```scheme
(shader-memory gpu-recs rec "records")          ; a buffer of the GPU's

(func (rec-corner [corner i32] [which i32])     ; a record's corner
  -> (f32x4 i32 i32 f32x4 f32x2)
  (let ([r (+ gpu-recs which)]
        [head (rec.head r)]                     ; by the CPU's own layout
        ...

(shader rec-shader rec-corner rec-pixel)
```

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
that, with what is still owed. [SCHWA.md](SCHWA.md), the guide to
writing schwa, has a section on shaders.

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
  it is in rec-shader by way of rec-pixel, shaded-at, rings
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
The 98 seconds of narration of a picture book, an MP3 of 1.6 MB,
decode in 50 milliseconds; the same sound as a WAV would be 8.7 MB to
read. SCHWA.md lists the functions.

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
- `ggg/gfx.schwa` can't rotate what it draws. It can move it
  (`with-translation`) and clip it (`with-clip`).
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
  waits for that work may wait for ever.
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
