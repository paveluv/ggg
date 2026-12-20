# ggg

**[The demos](https://paveluv.github.io/ggg/demo/)**, in a browser with
WebGPU.

A stack for UI apps and games on WebAssembly, written in WebAssembly's
own text format. There is no C and no Rust underneath: every function of
a module is WAT, written in **schwa**, which is WAT with names, types,
constants, macros and libraries, all resolved as a module is built. What
comes out is a `.wasm`, and the same module as plain `.wat` for whoever
wants to read it.

Schwa builds itself: its compiler is written in schwa (`schwa/`), and
builds the apps, the games and its own module. There is an older
compiler of the same language that Chez Scheme runs (`meta/`), which
builds the new one the first time, and which the tests hold it to: the
two make the same module of every file, to the byte. Nothing in a
`.schwa` file is Chez's: its macros are patterns and templates written
in schwa, and its constants are worked out by the compiler itself.

Everything is drawn on the GPU, by one shader, from a list of records:
the idea of Schevana's drawing, carried over. The first game is
Schevana's Fireflies, ported.

## Running

Two things are needed to build, and one of three to run: a browser,
Node again, or a program in C with no JavaScript in it.

### To build

Chez Scheme 10 and Node 26. The compiler is written in schwa
(`schwa/`), and what is built of it is a module of WebAssembly,
`out/schwac.wasm`, as an app is. Chez builds that module: the first
time, and again when its sources change. Node runs it: a module needs
an engine to run in, and `./build` has the compiler build every app
and game under Node, where the tests and the programs of the command
line run too. So Node is needed though nothing that is built is
JavaScript. Node's engine must have the WebAssembly that the compiler
and the tests use: Node 26 does, and Node 20, which is what Debian 13
has by apt, doesn't (it has no `try_table`).

On Debian and Ubuntu, Chez is apt's own, where that is Chez 10, as
Debian 13's is; and Node 26 is NodeSource's package, which their script
has apt take in place of its own:

```bash
sudo apt install chezscheme curl
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt install nodejs
```

Or Node as nodejs.org has it built, with no package: a file of
`https://nodejs.org/dist/latest-v26.x/` unpacked anywhere, and its
`bin` on the path ahead of apt's. On a Mac, `brew install chezscheme
node`; Homebrew names Chez `chez`, and `./build` calls it `scheme`, so
it wants a link of that name. That much is known of a Mac, and no
more: what is said here was tried on Linux.

`node --version` is then to say 26 or later, and:

```bash
./build                      # the apps and the games, into out/
./build wat fireflies        # one of them as text too: out/fireflies.wat
```

The compiler's module is not kept in the tree: Chez makes it wherever
the tree is built. `./build schwac-native` makes the compiler a binary
of the machine's own too, `out/schwac-native`, which runs with no
engine: wabt's `wasm2c` writes the module as C, and a C compiler makes
that and the program's host (`host/c/program.c`) one file, of a third of
a megabyte. It needs wabt 1.0.37 or later and says how to have it where
it isn't found. It builds a module three times as fast as the compiler
under Node does, and nothing in the tree uses it: `./build` runs the
module.

### To run in a browser

One with WebGPU, and any server of static files at the tree's root:

```bash
python3 -m http.server 8417
```

Then open `http://localhost:8417/host/web/`. The page opens on the
directory of the demos, which is an app itself (`apps/demos.schwa`): a
click on a card, or Return, opens that demo, and the browser's Back
comes back. `?app=name` opens a module straight away.

### To run in a window, with no browser

Node again, which runs an app as it runs the compiler; three packages
of npm's, which give it a window, the GPU and the glyphs of a font;
and a driver of the GPU's for Vulkan, which is Mesa's where the card's
maker has none installed. With the apps built:

```bash
sudo apt install libvulkan1 mesa-vulkan-drivers
(cd host/node-sdl && npm install)
node host/node-sdl/run.mjs
```

The second line is to be run once: it fetches the packages, SDL and
Dawn among them as they come built, into `host/node-sdl/node_modules`,
some 90 megabytes. The third opens the directory of the demos in a
window, and a name after it opens that module straight away:

```bash
node host/node-sdl/run.mjs tailwind
```

Alt and the left arrow is the browser's Back there, and F11 has the
window fill the screen. An app is as large in the window as in a page,
by the desktop's own scale, and is heard from the start. On a Mac the
packages are the same and the driver is there; that was not tried.
[host/README.md](host/README.md) has the rest: the options, what is
known of this way and what is not, and the other ways of running a
module.

### To run with no JavaScript

A program of the machine's own, in C: wasmtime runs the module, SDL3
has the window and the sound device, and Dawn the GPU. It runs all the
demos, the console with its compiler among them. With SDL3, FreeType,
fontconfig and libpng by apt, and wasmtime's library and Dawn
unpacked where [host/README.md](host/README.md) says:

```bash
./build host
out/ggg tailwind
```

The same program is made on Vulkan itself too, with no compiler of a
shading language in it: 159 kilobytes where the other is 18 megabytes.
The compiler in schwa writes a module's shaders in SPIR-V for it, as
it writes them in WGSL for a browser. It runs all the demos, the
console and what its session draws among them:

```bash
./build spirv
./build host-vulkan
out/ggg-vulkan tailwind
```

And on a Mac, on Metal itself, with nothing between the program and
the GPU: the compiler writes the shaders in Metal's language, and
Metal compiles them as the module begins.

```bash
./build msl
./build host-metal
out/ggg-metal tailwind
```

### The demos

What follows says `?app=name`, as a page is asked for a module; a
window is asked by the name alone.

`?app=console` is a session at a screen: schwa typed a statement at a
time, built by the compiler, which is in the app, and run as it is
entered. The screen is in two. On the left are the session's lines and
the statement being typed: Return runs a statement whose brackets are
closed, and begins a new line of one whose brackets aren't; Up brings
back the one before. The statement is colored as it is read, and the
bracket at the cursor is lit with its other. On the right is what the
session draws, and under that what it has defined, a hook with the
library that it is of: a click on a definition shows what it was made
of, what was made of it, and the statement that made it. Escape or
Control-G stops what runs, and the keys and the screen go on while it
runs. It needs a browser that can set a call aside (Chrome 137,
Firefox 153, Safari 27) for that last; in another, the screen waits
for what runs, and Escape still stops it. See "A session" below.

The session is an app being written, and what it draws is shown as it
is changed:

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

The circle is there at the first of these, and goes from side to side
from the last; `app-draw` given another body, with another color or
another shape, is what is drawn from the next frame, and the circle
goes on from where it was. `app-draw` and `app-frame` are hooks of the
shell's, which calls them: `impl` gives a hook its body, where `func`
defines a function of the session's own.

`?app=fireflies` is a game, which begins as it opens: the mouse or the
arrow keys move the jar, and the moths set out when it is first moved.
It is heard, once a key or the button is pressed: a catch rings, a note
higher for each firefly in the jar; a level begins with four notes
going up; wings are heard as the moths set out; a moth knocks on the
glass, which rings; and the jar breaks with a crash and its pieces.
Under it all is the meadow: three crickets, each in its place with a
song of its own, and the air over the grass, which swells and dies as
a breeze does. The crash startles the crickets, and they begin again
one by one.

`?app=tailwind` is a game of an old arcade's kind. A silver plane flies
up the screen over a sea that goes by under it, through three zones:
a coral sea of palms, huts and lighthouses; fields of ice, with pines
and bergs; and a reef of embers, where pools of fire swell and vents
smoke. Each zone has its own flights and a great machine at its end: a
flying fortress, which is armored until the gun on each wing is shot
off, as the screen says and a ring about each gun shows; an airship,
which sends wasps and mines; and a flying wing that burns with beams,
and dives. After the third the zones come again, harder.

Fighters come in formations, a line, a wedge, a sweep from the side, a
weave. Aces dive at the plane; wasps follow it; some come from behind;
spinners fire all round; helicopters keep over it; bombers lumber
down; mines drift, and go off in a ring. On the ground, guns and boats
turn to the plane, silos send rockets after it, and a ship goes by
with three guns and a bridge.

The plane has one of three guns, each of four strengths: the vulcan, a
fan of shots; the laser, bolts that go through what they hit; and
missiles, which find their own way. What is shot down may leave
something to take, each with its letter, and words rise from the plane
to say what was taken: P is a stronger gun, from a bomber; a capsule
that goes round V, L and M, from a supply plane, is the gun it shows
as it is taken; S is a shield for one hit; B a bomb; W a wingman; and
a flight shot down to the last leaves a medal, worth more for each one
taken in a row. A hit takes a life, and with it the gun, which is
the first one again, and the wingmen; a P comes down after it, to
begin on a better gun. A wingman is shot away by what hits it, and
the plane is hit by what touches its body or its wings, as they are
drawn. Where the screen is wide, panels beside the field
say all of it: what each thing to take does, what the plane has, and
the keys.

The mouse flies the plane, or A, S, D and W; a button fires for as
long as it is held, the left or the right, or Space; E or the middle
button is a bomb, which clears the sky; P stops it. A click begins a
game, so that it is heard from its first frame: the gun, the engine,
what is shot down, each where it is on the screen.

The game is in parts (`games/tailwind/`): the field and its zones,
how a shape is drawn, what flies, the great machines, the ground, what
there is to take, and the sounds are a library each, and the game's
own file is its rules. A kind of thing that flies is a row of a table:
how it looks, which is a function's value, how big it is to a shot,
what it takes, what it is worth. The rules ask the table and draw
through it, so a new kind is a function and a row.

`?app=galaxy` is six thousand bodies that pull on one another, their
pulls worked out as vectors and shared out among threads: as many as
the machine runs at once, which the up and down arrows make twice or
half as many, and T one or all. On a machine of 24 cores, a step takes
14.6 ms on one thread in Chromium, 2.4 on eight and 1.0 on thirty-two;
its 48 threads, two to a core, are no faster than 32. An app that runs
threads needs a page
that is isolated from other sites, which a server says with two
headers; where it doesn't, as this one and GitHub Pages don't, the page
has a service worker add them, and loads itself again (`host/web/isolate.js`).

`?app=starlings` is a murmuration: starlings over a lake at dusk, sixteen
thousand of them and up to 1,048,576, every bird steered and drawn by the
GPU: the CPU never has the birds. Whoever watches sits on the shore,
among the reeds, and looks to the roost: where the eye looks from then
on is the watcher's to say, as the flock is the watcher's to follow.
The flock goes about over the reed bed that it roosts in, a bar out on
the lake, as one body: near and far, up, and down to the reeds, a part
of it plunging now and then and the birds about that part after it,
as flocks do before they go to roost. It is seen through where its
sheet is face on,
dark where it is edge on or folded, and black for a moment as its
birds bank across the way one looks. The lake is the one of the film
that the flock was measured from, as nearly as its pictures give it: a
pale blue dusk, woods in the haze on the far shores, a wooded point of
bare trees, and water that has all of it again upside down, the flock
too: glass in still air, ruffled in patches by light air, and under
waves in a breeze. The eye goes about the lake as a player's does in
a game seen through his eyes: the mouse turns it, with no button down;
W takes it ahead the way it looks, and S back; A and D to its left and
its right, level; E and Q up and down, as with a jet on one's back;
and the wheel closer to what it looks at, and away: to the reed bed
and among its reeds, into the flock, over it. It begins with a key
and stops with it. M or Escape gives the mouse back, and then a drag
turns the eye. The up arrow brings
a flock as
large from across the lake, which joins; the down arrow sends half
the birds to roost, down into the reeds. The left and right arrows
make the wind weaker or stronger: gusts, and with them air that moves
across the lake, faster the higher, which carries the flock off its
roost, sways the reeds and ruffles the lake. And a click sends a falcon,
in red, where the eye looks, which stays and hunts: it goes after a
bird, climbs, and stoops again, and as many as eight of them do, until
Space sends them off. A flock opens round a falcon, is drawn into
lobes with a neck between, and may part; the birds in a falcon's way
roll out of it, which the others take up. B shows one starling again
near, to be looked at as it flies. F turns the eye to the flock, once.
The app begins at the dusk of the film that the lake was measured
from; N has a low sun for it, in mist that lies on the lake and glows
toward the sun, with a film's picture, and the dusk again. The other
button of the mouse puts the
sun where the eye looks, anywhere from under the horizon to overhead,
and the sky, the mist, the lake, the shores, the reeds and the birds
are in its light; the comma and the full stop are less mist, and more.
The reed bed is reeds, which stand about the eye that goes to it, with
the wind going through them in waves; lily pads lie on the water
before the bank and about the bed; and two bare trees stand in the
water by the bank. A sheet of small clouds lies high over the lake,
lit by the sun from the side (the square brackets are fewer of them,
and more); and the lake gives all of it back, the sky and its clouds,
and each tree and reed as itself, upside down. All of it is drawn as
light on a picture of its own, and the screen's is developed of that as
a film is: what is very bright glows about itself, the sun and its path
in the lake most. What stands shades what is behind it from the sun:
the reed bed is dark under its lit tops, and the sun is not in the
lake where the bed is between them. X has the shadows off, and on
again. The lake lies in land that is solid from wherever the eye
flies: a shore with marsh before it, woods with sides and tops, a
wooded spit, a reed bed with an edge of its own, and a horizon that
is the sky's.

How a bird flies among the others is `apps/starlings/model.schwa`. It was
made as an experiment is: what flocks do was written down first, from
the field work and from three films measured frame by frame, and a
rule was kept only if a flock flown with it was nearer to those
numbers than one flown without. [The record](apps/starlings/model.md) has
the measurements, the trials that failed, what the model still does
not do, and the papers. `apps/starlings/bench.c` is the model again in C,
which flies 16,384 birds for three minutes in half a minute and says
of them what was measured of the film. The model's functions are of
numbers alone, so the same ones run in a shader for the birds on the
screen and on the CPU for a test, `tests/flock.mjs`:

| | the model | starlings |
| --- | --- | --- |
| of the flock that is one body | 1.00, at the least | one formation |
| nearest neighbour | 1.25 m | 0.68 to 1.51 m |
| headings alike | 0.997 | 0.96 +- 0.03 |
| speed | 9.9 m/s | 9 to 12 m/s |
| thick : wide : long | 1 : 1.7 : 3.1 | 1 : 2.8 : 5.6 |
| the thin way to gravity | 0.96 | 0.93 |
| a turn goes through the flock at | 21.4 m/s | 20 to 40 m/s |
| and is taken up, in full, by | every bird | every bird |
| the outline the same 1, 4, 12 s on | 0.88, 0.74, 0.64 | 0.86, 0.73, 0.64 |
| and what is dark inside it | 0.84, 0.59, 0.39 | 0.79, 0.51, 0.32 |

The last two lines are of 16,384 birds in the bench for ten minutes,
as the app begins, as a watcher on the shore sees them, beside the
second film; the others are the test's flock of 1,024 in still air,
beside the field work. So many birds part now and then, and join
again: all but 2 in a thousand of them are in the largest part over
those ten minutes, and 0.88 at the least, where the film has 0.90.

The rules, each with the paper it is from in the model's file:

- Flight is a bird's: lift by the square of its speed, along its own
  up. It turns by rolling, so a banked bird sinks.
- Apart from the one nearest bird; toward the seven nearest, the more
  the more they are to one side; and the way they go.
- The flock is a sheet: a bird moves along its own up to where the
  flock is thickest as far as it sees, by a count of the birds in
  cells of 12 m. A bird with few about it goes up that count's slope,
  which is what keeps a flock one body.
- A manoeuvre is a roll held for a time, and is passed on: a bird that
  sees one begun near it begins the same 0.08 s later. A turn back to
  the roost is one; turns are numbered, and a bird takes up none but
  one newer than its last, so that none goes round a flock twice and
  of two begun at once the later is every bird's. A quick roll out of
  a falcon's way is another, which fades from bird to bird.
- A bird far from the flock makes for where it will be, and hurries:
  a part that the wind or a falcon has taken off comes back.
- What is outside the flock drives it. The roost is a place, a reed
  bed, and the air about it as far as a flock of so many needs: a
  turn back at its edge is skewed by another amount each time, so no
  two crossings are alike. A descent to the reeds is begun by a few
  birds over them and passed on as a turn is, less full from bird to
  bird: a part of the flock plunges, and rises again. And the air
  moves, slower near the water and faster over it, and carries the
  birds: a flock is swept across the lake and beats back. Each bird
  keeps clear of the water from a height of its own, and none is set
  down on a floor: a low flock's underside is ragged, not a line.
- A starling is drawn as large as it is measured to be (21.5 cm long,
  38.6 across, wings of 82 square centimetres) and as much of it as is
  seen, a wing by how flat it lies to the eye: so a flock's darkness
  is its birds' sizes to the eye, added up. Its wings beat 10.7 times
  a second and fold as they come up, in bouts with glides between, as
  starlings' do. A bird that is near is drawn feather by feather: a
  round body with a winter starling's pale spots and its gloss, green
  and purple; wings and a tail of feathers edged buff; and its wings
  blurred over the time that a camera's shutter is open.
- Under a sun, light is counted. The sky is the air's: what it
  scatters of sunlight, once and again, added up along each way a
  step at a time into three tables that the shaders read; the same
  sums made on the CPU agree with them made in C to 0.7%. A camera's
  exposure is taken, so that noon and dusk are both seen. The lake
  gives that sky back, and the sun as a path of light; and a bird
  gives back 3.5 hundredths of the light on it and a gloss besides,
  from the sun, the sun in the lake, and the sky, less what the flock
  between it and the sun takes. So a flock is a shadow against the
  sun, and brown and a quarter less dark with the sun behind the eye.
- The lake is a face that leans: waves of fourteen lengths, a swell
  in still air and the wind's own on it, as steep as water is found to
  be in that much wind. Each pixel's look is thrown back off the face
  where it meets it: to the sky, to the shores as they stand from
  there, and to the birds, the trees and the reeds, which are drawn
  again upside down, in their colors, in textures that the lake's
  shader reads.
  Water gives back by Fresnel's law, less the more steeply it is
  looked into, and shows its own color for the rest; light air
  ruffles it in patches and leaves glass between, which is the dark
  band far out on the film's lake.
- The shores are rings of woods about the watcher's place on the
  bank, so many metres high and so many off, the paler the farther: a
  look from wherever the eye has gone meets them where they stand,
  and from the air sees over them. The trees of the near point, the
  reeds by the bank and the reeds of the reed bed are strokes, each
  where it is by its number alone, and the reeds go with the wind.

A tick of the flock takes the GPU 0.31 thousandths of a second for
16,384 birds, 0.47 for 65,536 and 1.06 for 131,072, where the app
before took 1.23 and 4.10: its first shader went through every bird in
one thread, each tick, for what a falcon needs once.

`?app=beeps` is sounds made of numbers: 1 to 8 are a coin, a laser, an
explosion and five more, 9 is eight loud ones at once, the mouse's
button is a whistle that goes from one ear to the other as the pointer
does, and E is an engine that the arrows raise and lower. R is a tune
that it records itself, and M an MP3 of the tree's, decoded as it is
read; in a window, since a browser's page reads no files. It draws
each sound as well, and it is a test to make by ear: a check at a time
says what to do, what is then to be heard, and what to be seen. See
[Sound](#sound).

`?app=widgets` is the widget kit (`ggg/ui/`, `UI.md`): every widget
it has, page by page, in any of its four themes, Dusk, Paper, Glass
and Line, which T or the dropdown at the top changes as it runs, with
an accent and a text size over any of them, and a switch that
disables the page. It is a test to make by hand, as Beeps is: a check
at a time, in the band at the foot, says what to do and what should
then be seen.

`?app=fetch` downloads a URL as `ggg/net/download.schwa` has it, and
shows all that is seen on the way: each step and its time, the status,
the fields, the body as it comes, and over https, TLS 1.3 or 1.2 as
schwa does it (`ggg/net/tls.schwa`), with the chain of certificates
up to a root of the system's store. In a browser the browser's own
fetch does it, which shows no chain. 1 to 8 download from the tree's
own servers, which need no internet: `node tools/serve-tls.mjs` runs
them, on this machine, with certificates of their own that Fetch
trusts besides the system's (a chain of three, one for another name,
one that ran out, a body in chunks, redirects, 10 MB, plain http, TLS
1.2). Any URL may be typed in the field. It is a test to make by hand,
as Widgets is. See NETWORK.md.

```bash
./build test                 # the sources' rules, schwa's, and the stack
```

Some tests make what they read with the machine's tools:
`tests/certs.mjs` its certificates by OpenSSL, and `tests/mp3.mjs` its
MP3s by ffmpeg, with LAME (`sudo apt install ffmpeg`, or `brew install
ffmpeg`).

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

A session builds a module a statement at a time, and runs what is
built:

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

A statement is a definition, an `(import (ggg text))`, or a form to run,
whose value is written. Control-G, Escape or Control-C stops a statement
that is running, and the session goes on with all it had. See "A
session" below for what it is made of.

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

With `--film` it makes a film of the app, which ffmpeg puts together.
The film is made a frame at a time, on a clock of its own: the host
has the app make the frame of a time that it is told (`&stepped`), and
the frame is read back however long it took. So a film has as many
frames a second as is asked, 60 unless another number is, at any size,
though the machine that makes it draws in software and couldn't show
it so. `tools/console-film.js` is what is done at the console for a
film of it, and its header the command; `tools/mandel-film.js` is
another, of shaders that are changed as they draw, and
`tools/mandel-film.md` the same statements to paste by hand.

`tools/bench.mjs` times an app's frames under Node, the same game each
run, so that a change to the sources can be held to what it costs. Its
header says how to time each of the engine's two compilers alone:

```bash
node tools/bench.mjs out/fireflies.wasm
```

## The tree

- `meta/`: the compiler that Chez runs. `schwa.ss` is the language,
  `library.ss` its libraries, `ops.ss` its operators, and `asm.ss` the
  assembler. `prelude.schwa` is schwa's own macros, written in schwa,
  which both compilers read.
- `ggg/`: the stack's own libraries, from `base` up to `shell`.
- `schwa/`: the compiler in schwa, which `./build` runs.
- `kits/`: libraries for apps to build on. There are none yet.
- `apps/`, `games/`: one file per app or game, with its parts, if it has
  any, in the folder of its name: Fireflies, a game, and Tailwind, a
  plane that shoots its way through three zones, whose looks, ground
  and sounds are libraries of its folder; Galaxy, which is
  there to work the processors; Starlings, a flock on the GPU, with its
  model beside it; Sand, a box to pour sand, water, leaves and fire
  into, all of it cells on the GPU, from 16 each way to 512, which is
  a test to make by hand as well: it shows what to do and what is then
  to be seen, a check at a time; Beeps, sounds made of numbers and
  worked out as they are heard, with checks to make by ear; Console, a
  session at a screen, with
  the compiler in it; and Demos, the directory of them, which is what
  the page shows first. A demo is added to it as a row of its table.
- `host/`: the hosts, the only code that isn't WebAssembly, a folder
  for each and folders for what several share. `js/`: what a host in
  JavaScript does, in a browser or under Node with a window (`ggg.js`,
  which is given a place to run at; `ggg-thread.js` for a thread of a
  module; `ggg-app.js` for a module that runs in a thread of its own,
  with `ggg-font.js`, its glyphs, and `ggg-session.js`, the host of a
  session). `web/`: a browser's page as that place (`page.js`), with
  `ggg-sound.js` for a module's sound, in the thread that a browser's
  sound device calls. `node-sdl/`: a window under Node as that place,
  with no browser: `node host/node-sdl/run.mjs tailwind`. `node/`:
  Node's, for what needs no screen. `c/`: a program that runs a
  module in a window with no JavaScript in it, by wasmtime, SDL3 and
  Dawn (`./build host`, then `out/ggg tailwind`; `window.c`, with
  `gpu-webgpu.c` and `own-webgpu.c` for the GPU, `font.c`,
  `sound.c`, and `session.c` for a session's pieces), or on Vulkan
  itself with no compiler of WGSL in it (`./build host-vulkan`;
  `gpu-vulkan.c` and `own-vulkan.c` in place of those two); and a
  command-line program's host, where it is made a binary
  (`program.c`). [host/README.md](host/README.md) is the guide to
  every way of running a module, with what each needs installed, and
  to the ways that are planned: an iPhone's app and an Android's.
- `demo/`: a built copy of the host's page and the modules, to serve,
  with the libraries' sources, which the console's compiler reads.
- `tests/`, `tools/`.
- `SCHWA.md`: a guide to writing schwa, short, for whoever writes it,
  an agent among them, with what makes its code fast. `WEBASSEMBLY.md`
  and `SHADERS.md`: the ledgers of what schwa has of WebAssembly, and
  of a GPU. `WISHLIST.md`: what writing schwa has been found to want
  and it does not have, with where it bit; none of it is built before
  it is worth its cost.

## Libraries

A `.schwa` file is a library, or the top file of a module. It begins
with a header, and the rest of the file is its definitions:

```scheme
(library (ggg shell)
  (layer 50)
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
  choose among a library's exports, and `(prefix import p:)` gives what
  an import gives with `p:` before each name, which is nothing without
  it: `(prefix (ggg shell) sh:)` has `sh:now`, and leaves `now` to the
  file. Two imports may not give one name two meanings.
- A name means one thing where it is written. Defining one that is
  imported, or that is defined already, is refused; so are two
  parameters of one name, two parts of a macro's pattern, two of the
  names that several values go to or that a catch gives a tag's
  values, and two things exposed to the host by one name. A function's
  variable may have any name, a function's or a form's too: it is that
  variable where a value is read, and the function or the form still
  where one is called. A `let`'s variables come one after another, so
  a second of one name is a new variable from there on, as in
  `[c (* 1.25 c)]`.
- A library may export what it imports. That is how a kit of several
  files is one library to its users: its main file imports its parts
  and hands their names on.
- A macro writes names as its own library means them, even ones the
  user can't see, and its operands keep their user's meaning. A
  function that is written out where it is called is the same: its
  body is its own library's code, wherever it is written out.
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
  arenas. `vec`, `map`, `atoms` and `text`: vectors, maps from numbers
  to numbers, names as numbers, and text that grows, in memory from
  either.
- **10**: `host` (`ggg/host.schwa`): what any module asks of its host,
  a log, the time, its arguments, files and threads. `file`
  (`ggg/file.schwa`): a file read as a string, a string written as a
  file, and a folder's names, with their sizes and times. `args`
  (`ggg/args.schwa`): the arguments that a program or an app is run
  with.
- **20**: the compiler (`schwa/`). It is just above the libraries that
  it imports, which are those of the two layers below and no others;
  everything else is above it, and it knows none of it.
- **30**: `math` (`ggg/math.schwa`): sine, cosine, arctangent, random
  numbers, a power of two, which WebAssembly lacks; and the sines of
  four angles at
  once, as a vector (`sin4`, `cos4`), some 2.4 times as fast a sine as
  one at a time. `thread` and `pool` (`ggg/thread.schwa`,
  `ggg/pool.schwa`): threads on a memory that they share, and work
  shared out among them. `gpu` (`ggg/gpu.schwa`): what a module that
  draws asks of its host's GPU and fonts. `shader`
  (`ggg/shader.schwa`): what a GPU has of its own for a shader's code,
  each by a name, and functions of vectors that are the GPU's there
  and instructions on the CPU. `matrix` (`ggg/matrix.schwa`): matrices
  of four by four, which turn, move and size the things of a scene and
  bring it to a screen as an eye sees it; made on the CPU, and read by
  a shader through the same layout. `sound` (`ggg/sound.schwa`): what
  a module is heard by, voices that its own functions work out, and
  the shapes that those are made of. `ggg/crypto/`: SHA-256, SHA-384
  and SHA-512, HMAC and HKDF, ChaCha20-Poly1305, AES-GCM, X25519, the
  big numbers of RSA, and the curves P-256 and P-384 for ECDSA and
  ECDH: what TLS needs, and kept to constant time where a secret is.
  `ggg/net/` `stream`, `tcp` and `url` (NETWORK.md): streams of bytes
  that layers go one over another as, a connection over the host's
  network, and URLs read. `decimal` (`ggg/decimal.schwa`): numbers
  written as text and read back. `json` (`ggg/json.schwa`): JSON read
  where it lies, with nothing built of it, and strings written as JSON
  writes them.
- **33**: `der` and `x509` (`ggg/net/`): DER read, certificates
  read, and a chain checked to the system's store for a host's name.
- **35**: `tls` (`ggg/net/tls.schwa`): a client of TLS 1.3, and of 1.2
  where a server has no 1.3, a stream over a stream.
- **40**: `gfx` (`ggg/gfx.schwa`): drawing, as records, and the shader
  that draws them, which is functions of the same file. `arcade`
  (`ggg/arcade.schwa`): an instrument that is told what to sound like
  by numbers. `clip` (`ggg/clip.schwa`): recordings, frames in memory
  that are heard as they are sent to the sound side; `wav` and `mp3`
  (`ggg/wav.schwa`, `ggg/mp3.schwa`): a WAV read and written, and an
  MP3 decoded, as a clip. `http` (`ggg/net/http.schwa`): HTTP/1.1's
  GET and HEAD over any stream, bodies with a length, in chunks or to
  the end.
- **45**: `download` (`ggg/net/download.schwa`): a URL downloaded,
  over http or https, its redirects followed; in a browser, by the
  browser's fetch behind the same functions.
- **50**: `shell` (`ggg/shell.schwa`): the functions the module exports,
  the frame, and the hooks that an app gives their bodies: to draw,
  and for the pointer, the wheel, a key with what was held as it went
  down, a key that came up, and a text that was pasted. An app may
  hide the host's pointer. Each hook does nothing until it
  has a body, so an app says the ones it has a use for. An app says
  what a copy would
  take, and the host hands that over when one is asked for. `program`
  (`ggg/program.schwa`): the same for a program with no screen, a
  `main` and its arguments.
- **60**: the widget kit, `ggg/ui/` (`UI.md`): its core
  (`(ggg ui kit)`), its themes, controls, text that is typed, lists
  and tables, dates and charts, each a library of its own.
- **100 and up**: kits, the libraries for apps to build on.
- **none**: the top files of modules: apps, games and tests.

Below them all is the host, `host/js/ggg.js`. It gives the module a log,
the time, threads, the GPU and fonts, a device to be heard by,
connections and names looked up, and a way to leave for another app;
and it calls the module's `resize`, `init`, `frame`, `pointer` and
`key`. The rule is about names, and a
layer still calls up, through a hook: the shell declares `app-draw`,
with `hook`, an app gives it its body, with `impl`, and the call
between them is a direct one.

```scheme
(hook (app-draw [w f32] [h f32]) (nop))   ; in the shell: what it calls

(impl (app-draw [w f32] [h f32])          ; in an app: what that does
  (fill-box 0.0 0.0 w h (rgb #x101020)))
```

A hook is the one function of a library's that code above may write.
It has one body in a module, and the words say which is which: an
`impl` of what is no hook is a mistake, so a hook's name spelled wrong
is found; a `func` of a hook's name is one too, so a helper that
happens to have the name doesn't become the hook; and a second `impl`
says where the first is.

A module holds only what its exports to the host reach. Fireflies is
46.2 KB, 19.3 KB of which is its shader as the compiler writes it in
WGSL and 9.5 KB what it is heard by, and a frame costs it about 60
microseconds on the CPU, the host's calls to the GPU included.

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
- **An address that says what is there.** `(@ shot)` is the type of a
  place of a shot, and `(@? shot)` of one that may be `none`: an
  `i32` to WebAssembly, which costs nothing. `(+ p 1)` is the next
  shot, `(- p q)` how many apart two are, `(shot.x p)` takes no place
  of anything else, and `(when-some (s (find i)) ...)` makes a place
  of one that may be none by a test that names it. A number is no
  place, nor a place a number, without a cast: `((@ shot) a)`, `(i32
  p)`. [PLACES.md](PLACES.md) is the design and what is built of it, and
  [SCHWA.md](SCHWA.md) has every form.
- **A layout that is one of several.** `(layout fn (sub def) ...)`
  begins as `def` does, and `(sum-layout (def d) (def.kind d) [def-fn
  fn] [def-global gvar])` says that a def is one of those, and by what
  number each is told: the expression is the writer's, and nothing is
  laid out for them. A place of a kind goes wherever the family's is
  wanted; down is by a test that names, `(if-is (f fn d) ...)`,
  `when-is`, `while-is`, and `case-is`, which is told of a kind that
  it forgot. Each is the test that is written by hand. The sound's
  records and the compiler's forms are families.
- **A list's walk.** `(while-some (at n (node.next at)) ...)` goes
  through a list that ends in none, as a `for` goes through numbers:
  `at` is `n`, a place in the body that nothing there sets to none,
  and the step is what `n` is set to on the way back to the test.
  `while-is` walks so while each is of a kind. Both are the loop
  written by hand, to the byte.
- **Strings.** A string in the code stands for its address in memory,
  where it is placed if something uses it: its length, four bytes,
  and then its bytes. It is a place, an `(@ str)` of the prelude's
  `(layout str [length i32])`, and an `(@? str)` where there may be
  none. One can be named, `(const face "sans-serif")`; joined to
  others as the module is built, `(str+ face " bold")`; and written
  over several lines, a `\` at a line's end carrying it on. Strings
  and data that are placed side by side are one piece of the module's
  data: a string costs its bytes and four for its length, and nothing
  to say where it goes.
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
  and what its end leaves are one type: the first jump's, or for a
  reference the type that the block's place wants, of which each may
  then leave a kind. A loop that only a `return` leaves needs no value
  after it. A jump back to a loop's start carries no value, and may set
  a variable on the way, `(br top i (+ i 1))`: one from before the
  loop, to a value of the type that it has there.
- **Case.** `(case kind [(kind-int kind-float) ...] [(kind-pair) ...]
  [else ...])` runs the clause that has the index among its keys, which
  are numbers known as the module is built, a character among them.
  Keys that are close together are found by one jump through a table,
  and keys that are far apart by a test each. With an `else`, a case
  has its clauses' value, as an `if` has.
- **Tail calls.** `(return_call f x)` calls `f` in this function's
  place and returns what it returns, so functions that end by calling
  one another go on for as long as they like. Through a function's
  value it is `(return_call visitor v node)`. A function that calls
  itself so is a loop where it is written out (Inline functions,
  below).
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
    each done whole, and `(place-of (rec.field r))` gives one the
    place of a field. A thread sleeps on a number in memory until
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
- **Stopping from outside.** Nothing outside a module can stop its
  code, or make it wait, short of ending the thread it runs in: the
  code has to look. A module whose top file says `(interruptible)`, or
  a library of it, looks at a word of its memory wherever it may go
  round: at the top of every loop, and as it comes into a function
  that calls may come back round to, which is one in a ring of
  functions that call each other, or one that calls a function as a
  value. Whoever wants its attention sets bits of the word, from any
  thread. The code then takes the word and gives the bits to the
  host's `"host" "attention"`, which answers 0 to go on, at once or
  after a wait, or anything else to stop the code there, as a trap:
  the module is as it was left, and can be called again. To the
  stack's hosts bit 1 is to stop.

  - It is the compiler that puts the looks in (`schwa/expand.schwa`,
    `schwa/link.schwa`), so the code is written as any other, and a
    library is built either way by the module that holds it. A module
    that doesn't say `(interruptible)` has none of it: a game pays
    nothing.
  - A look is a read and a jump. Of three loops measured under Node,
    two take no longer with it, and the tightest there is, a byte read
    and an add each turn, takes 8% longer; a function that does little
    but call itself takes 5 to 15% longer. The compiler itself, built
    interruptible, is 6% larger and builds itself in 10% more time.
  - The module says that it is interruptible in a section of its own,
    `interruptible`, which holds where the word is. A host reads it to
    know where to write, and may turn away a module that has none:
    the session's host takes no piece without it.
  - The word is seen by another thread only in a memory that threads
    share, so a module that is to be stopped from another thread says
    `(shared-memory pages)` too. `(interruptible?)` is known as the
    module is built, as `(shared-memory?)` is: a thread of such a
    module sleeps a fiftieth of a second at most before it looks.
  - Under an engine that can set a call aside (JavaScript Promise
    Integration), the host's answer may be a promise: the code waits
    for it while the host does its own work, and then goes on
    (`tests/stops.mjs` does this under Node).
  - What a look doesn't reach: a function of the host's that doesn't
    return, and one instruction that fills or copies a great deal.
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
  0. A place says which memory it is in, `(@ i32 scratch)`, and
  `((@ i32 scratch) a)` is the place that an address is there. What
  goes to a place goes to its memory: a load, a store and a layout's
  field, `(memory.fill p byte n)`, `(memory.init data p from n)`, and
  `(memory.copy to from n)`, whose two places may be in two memories.
  `memory.size` and `memory.grow` name the memory itself: `(memory.size
  scratch)`. `(memory far i64 1)` is one whose addresses are i64: a
  place there is an i64, which an i32 or an i64 moves, `(i64 p)` is
  its address, and no memory keeps one. The module's own memory, where
  the stack's libraries are, keeps its i32 addresses.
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

  - A number beside a vector is in every lane: `(* v 0.5)`, and
    `(* v dt)` of a number that varies, which is an instruction more.
    So is a number written where a vector is wanted.
  - `(f32x4 x)` gives a value lanes: a number, in every lane; a `v128`,
    its lanes now said, at no cost; an `i32x4`, its numbers as floats.
    `(f32x4 a b c d)` is a vector of the four. `(v128 x)` forgets the
    lanes, so `(i32x4 (v128 x))` is the same bits read as other lanes.
  - `f32x2` and `f32x3` are two floats and three: the first lanes of
    four, with the instructions of four, and what is in the lanes past
    them is not said. `i32x2` and `i32x3` are the same of whole
    numbers. `(f32x3 x y z)` is one, and a vector is made of parts
    too, numbers and vectors that are its lanes together: `(f32x4 rgb
    a)`, `(f32x4 xy zw)`, `(i32x3 x yz)`. `(lane v 1)` is a lane of
    any vector, a number, and `(lanes v 2 3)` a vector of the lanes of
    v that are numbered, in that order. `(i32x3 v)` of an `f32x3` is
    its floats as whole numbers, and `(f32x3 n)` the other way.
  - A `v128` takes the lanes of the vector beside it, or of its place.
    Two kinds of lanes don't mix: an `i32x4` where an `f32x4` is wanted
    is refused as the module is built.
  - A compare leaves a mask, a vector of whole numbers that are all
    ones where it held, as many as the lanes compared, and not a
    truth: it is for `v128.bitselect`, `v128.any_true`,
    `i32x4.all_true` and the like, and not for an `if`. What those ask
    of every lane at once is asked of a short vector's own lanes, and
    what is made of vectors' bits, as `(v128.bitselect a b mask)` is,
    has the lanes of the first of them.
  - Every vector instruction of WebAssembly is there by its own name
    too, the relaxed ones among them, and takes any vector: its name
    says what lanes it reads. A lane is written first, and is known as
    the module is built: `(f32x4.extract_lane 2 v)`.
  - `(f32x4.load p)`, and so for the other lanes, is a `v128.load`
    whose lanes are said, which memory doesn't say; it is a place, as
    any load is. `(rows body 6000 x y)`, of `ggg/base.schwa`, defines
    rows of floats with `(body-x i)` for one and `(body-x4 j)` for four.
  - What is written for numbers serves vectors as it is. `poly`, the
    series' macro of `ggg/math.schwa`, makes the sine of one angle and
    of four at once from the same lines, and Fireflies works its stars
    and its grass out four at a time.

### Constants

What is made of numbers alone is worked out as the module is built
(a constant may be a string too):
`(/ pi 2)` in a body is one constant, and so is how many a buffer
holds, as in `(buffer recs rec (* 4 most))`. Whole numbers stay whole,
and one over another is whole if it goes evenly and a float if not.

`(consts 0 kind-box kind-segment kind-polygon)` names whole numbers in
a row, for kinds that only have to differ.

`(str+ "const N: u32 = " count "u;")` joins strings and whole numbers
into one string as the module is built: the shader's source is made so.

`(data name i32 1 2 3)` places numbers in memory as the module
starts: `u8`, `i32`, `i64`, `f32` or `f64`. `(size-of name)` is its
bytes. `(data names (@ str) "one" "two")` is data of a place's type,
here a table of strings: `names` is an `(@ (@ str))` and `(^ (+ names
1))` the second of them. A value of such data is a string, a place
known as the module is built, `none` where the type is an `(@? T)`,
and nothing else. A string among an `i32`'s values is its address,
for rows that mix strings and numbers, read with a cast: `((@ str)
(i32.load p))`.
`(data-aside name i32 1 2 3)` keeps them aside instead, in no memory
until `(memory.init name to from n)` puts them there, at a place of
anything, as often as that is wanted: the first values of what a
program sets back to how it began. `(data.drop name)` lets them go.

An `if` whose test is known then is the branch it takes, and the other
is never looked at; so it is with a `case` whose index is known, and a
`br_if`. `(static-assert test "message")`, in a function or among a
library's definitions, refuses to build the module unless the test
holds.

- `(type-is? form i64)` is whether a form's value is of a type, known
  then too: a macro does one thing for an i32 and another for an i64
  with an `if` on it. `for` counts in i64s that way, if either of its
  ends is one.
- `(unroll (lane 0 4) form ...)` writes the forms out once for each
  number, and `lane` is that number in each, not a variable: it can be
  a vector's lane, or a part of a name.

### Inline functions

```scheme
(func inline (clamp [x f32] [lo f32] [hi f32]) -> f32
  (max lo (min hi x)))
```

A function's call can be written out where it is, in place of a call.
Its operands are worked out once each, in order, and its body follows,
seeing its parameters and nothing of the caller's; a `return` in it
leaves it, and not the caller. That is what a small helper wants: where
a macro would do, a function has types, and never works an operand out
twice. A macro is still the way to name a place, to take forms that
aren't values, and to write definitions.

Such a call costs what its body does where its operands are variables
or numbers written out. A parameter borrows the variable that its
operand reads, and makes none of its own; a number is written where
the body reads the parameter. The caller's variable is as it was after
the call all the same: the compiler sees, as it writes the body out,
whether that sets the parameter, and gives it a variable of its own if
so, as it does where a later operand sets the variable that an earlier
one read. Any other operand is worked out into a variable that the
call makes. A `let` does the same for a variable that is another's
name and no more, `[b a]`: `b` is `a` until either is set, and then
has its own, set where it was bound. Borrowing took a fifth off the
compiler's own module, and two thirds off the time it takes to build
itself.

Whether a call is written out is the call's to say, and the function
says only what its calls are when they don't:

```scheme
(clamp x 0.0 1.0)           ; as clamp says: written out, it being inline
(call clamp x 0.0 1.0)      ; a call, whatever clamp says
(inline blend a b t)        ; written out, whatever blend says
```

So any function with a body can be written out in the one loop that
wants it and called everywhere else, a hook among them; the host's
have no body, and are refused. A function is a function still where it
is called, where its value is taken, and where the host is given it.

A function is not written out inside itself: there a call of it is a
call, so one that calls itself is written out once, and calls itself
from there. But one that calls itself last, with `return_call`, goes
round where it is written out:

```scheme
(func inline (power [x f32] [n i32] [acc f32]) -> f32
  (if (= n 0) acc (return_call power x (- n 1) (* acc x))))
```

The operands are worked out, all of them, and then are its parameters,
and its body is come to again: a loop in the caller, with no call in
it, that takes no more room however long it goes on. It is said with
`return_call`, and not found out by the compiler: whether a function
goes round or calls itself is read off the page, and doesn't change
with what is written around the call.

It is for what is smaller than a call. A browser's optimizing compiler
writes small functions out itself, by its own count of their size, and
a function that grows past that count is called instead. With `extra!`
inline in `poly-point`, which every polygon calls, a frame of Fireflies
was 15% slower in V8; with it a function again, the same sources are as
fast there as before they had inline functions, and 15% faster in the
compilers that write nothing out themselves. So: write out the helper
that a caller uses, and leave a function that many call small.

### Macros

A macro is patterns and the templates they stand for, written in schwa:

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

- In a pattern a symbol is a variable; `'else` is the word itself; a
  number or a string is itself; `part ...` takes any number of parts.
  The first rule that fits is used.
- A variable or a block that a template makes is its own: `out` and
  `top` above can't be mistaken for the user's, nor for another
  `while`'s. Its other words mean what they do in the macro's library.
- A macro may use itself, and a known `if` is how it ends:
  `(macro (power x n) (if (> n 0) (* x (power x (- n 1))) 1))`.
- A template that begins `(user word ...)` says that those words are
  its user's: a variable of the user's that it reads or sets, or one
  that it makes for the user's forms to name, or a block for them to
  leave.

  ```scheme
  (macro (with-jar body ...)
    (user x y)
    (let ([x ff-x] [y ff-y]) body ...))
  ```

  A word that is neither the macro's own nor said to be its user's is
  refused, even where the user has something of that name: a macro
  takes no name by accident.
- A symbol of a template may hold variables in angle brackets, and is
  then the name made by writing what each took in its place:
  `body-<field>s`, of a `field` that took `vx`, is `body-vxs`. A string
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
  header does, for the macro that makes them: the table of
  instructions exports its 564 `op-` names so. No macro has the name
  of a word that defines, as `table` and `data` are: a use of it among
  the definitions would be the word, and never the macro.

The prelude's own (`meta/prelude.schwa`): `when`, `unless`, `cond`,
`while`; `(for (i from to) ...)` and `(for (i from to step) ...)`,
which goes down if the step is below 0; `(forever ...)`, which a
`return` or a jump to a block around it leaves; `inc!`, `dec!`; and
`(one-of x a b ...)`, which works `x` out once.

A macro can't yet run code of its own as the module is built. That is
for when the compiler in schwa and a module's code are in one place,
as they are in an app that has a compiler.

The compiler that Chez runs prints a module as `.wat`, and `meta/asm.ss`
then assembles that text, read by WAT's own rules: it knows the subset
that schwa prints. The compiler in schwa writes no text. It makes a
module as a tree and writes the bytes from that, which are the bytes
that the other's text assembles to.

`meta/instrs.ss` is WebAssembly's instructions as tables, which the
expander checks operands against and the assembler writes bytes from.
The tests hold the tables to the outside: the vector instructions'
numbers to the list the proposals give (`tests/simd-opcodes.txt`), and
every instruction's operands and result to the engine, which is given a
module that uses each one once (`tests/instrs.ss`). The atomic
instructions' numbers are held to the threads proposal's the same way
(`tests/atomic-opcodes.txt`).

### A session

A module can't be added to once it runs, so a session is built of
pieces: small modules, one for each library and one for each statement,
which share a memory and a table of functions. The compiler in schwa
makes a piece as it makes a module (`schwa/link.schwa`), and
`schwa/session.schwa` is the session. It is a module beside the
session's own (`schwa/repl.schwa`): the host writes it a statement and
calls it, and it answers with the pieces to make and what to run.
`tools/repl.mjs` is that host, under Node. Memory is laid out by the
one compiler, so an address means the same in every piece, and a piece
imports from the ones before it what its code names.

The terminal's session is in a thread of its own
(`tools/repl-worker.mjs`), and is interruptible, on a memory that the
two threads share: a session begins with `(interruptible)` and
`(shared-memory pages)` among its libraries, as a module's top file
says them, and every piece is then built so. The terminal's thread
has the keys while a statement runs, and at Control-G, Escape or
Control-C raises the word that the session's code looks at: the
statement stops, and says "it was stopped".

The console (`apps/console.schwa`) is a session in a browser, and what
a desktop's will be: an app with the compiler in it, which calls
`session-begin` and `session-statement` as its own functions, and
reads the compiler's records for what it shows of the session's
definitions. The app is interruptible, so the browser's host runs it
in a thread of its own (`host/js/ggg-app.js`): the page's thread has the
GPU and the keys, sends what happens, and draws each frame that comes
back, its records as the app wrote them. The app can't make a module
or call into one, so that is its host's (`host/js/ggg-session.js`, the
group "session"): handed what the compiler answered, it makes the
pieces, runs what is to run, and tells the app each line that comes
of it. The compiler reads the libraries from the tree that the page
came from.

The session has the shell among its libraries, so its hooks are the
session's to define: `app-draw`, `app-frame`, `app-pointer`. As it
draws each frame, the console says where on the screen the session's
drawing is shown, and the session's host calls the session's shell as
an app's is called: its size, once its `init`, and then a frame. The
session's code has the GPU and the fonts as an app has them, with a
glyph atlas of its own; its frame goes to the page as a second layer,
which is drawn over the console's in that part of the screen, the
shader told where the part begins. What the session draws that stops,
by a trap or at Escape, is said, and is asked for no more frames until
a statement is entered. The pointer over that part is the session's
app's.

The app and what it runs share that one thread. The page raises the
word that the session's code looks at with everything it sends, a key
or a frame to draw, and the session's host answers the look with a
promise: the statement waits a turn, in which the app sees to what
was sent, and then goes on. So the keys and the screen are live while
a statement runs, and Escape reaches the app, which asks its host to
stop it. Two long statements can't run at once: what is entered while
one runs is built at once and run after it.

The compiler that Chez runs has a session too (`meta/piece.ss`,
`meta/repl.ss`; `node tools/repl.mjs --chez`), and the two are held to
each other where they do the same: sent the same statements, they
answer the same, a piece to the byte and a mistake to the word
(`tools/sessions.mjs`, `tests/pieces.schwa`). They part where a
statement changes what another definition was made of: Chez's builds
every function of the session again, and knows no more than that
(`tests/depends.schwa` is what the one in schwa does). The session's
test takes the one in schwa a seventh of the time.

- A function of the session's own is called through its place in the
  table: defined again, it is the one that everything calls from then
  on, though its callers were built before it. A hook is called the
  same way, so a library's hook is given its body with `impl`, and
  given another, as the session goes. A library's own functions are
  called directly: a
  library is as its file is.
- A statement is built whole or not at all. After a mistake the
  session is as it was, and a name that isn't defined is a mistake:
  two functions that call each other are defined in one `(begin ...)`,
  or the second is said first, as a `hook`.
- The session knows what each of its definitions was made of: every
  name that was looked up as it was built. What is defined again, and
  is not as it was, has what was made of it built again in the same
  statement, and what was made of that in turn, each after what it is
  made of: a constant made of a constant, a buffer of a layout's size,
  a struct with a field of a struct, a function that is called another
  way, or has a macro or a function written out in it whose body is
  another. Nothing else is touched. If one of them no longer builds,
  the statement is refused: a global and what uses it change together
  in one `(begin ...)`, whose forms are each a definition of their own.
- A definition that is written as it was changes nothing. One that is
  made again because of another keeps what it holds, where it is the
  same: a global its value, a buffer its bytes, a table what is in it.
  A function with a new body takes its place and nobody is built
  again, but for what holds the function itself, a reference to it or
  elements kept aside. A field that a layout or a struct no longer has
  is taken out with it, and so is a name that a macro's use no longer
  makes.
- What a statement did is said in its answer. A name that had no
  definition is "defined", and one that had is "redefined"; one that
  was written just as it was is "unchanged", and nothing came of it. A
  hook that an `impl` gave its body is "implemented", and one that had
  a body of the session's, "reimplemented".
  After those, "recompiled" names what else was built again because
  of the statement, and "no longer defined" what it took out. A
  function that only has a new body is "redefined" and nothing is
  recompiled: its callers find it where the old one was.
- A session is a module's top file being written: its statements, in a
  file, build as any module does, with every call direct.

Not there yet: threads, since every thread would have to be given
every piece; a statement that runs while another does; keys for what
a session draws; and saving a session as a file. A library's function
that doesn't build without what the session lacks, shared memory for
one, is left out, and naming it says why. The compiler in schwa keeps
all that it makes of a session, what a refused statement made too: its
memory grows with every statement, and is given back when the session
ends.

The collector's types are written in groups, each the types that refer
to one another: to the engine a type is its group, so a struct is the
same type in every piece that has it only if each piece has just what
the struct needs with it.

### Schwa in schwa

The compiler is written again in schwa (`schwa/`), to run as a program
on the command line and, later, inside an app that wants one; a game
has none of it. It is the compiler that `./build` runs. Chez builds it
the first time, and it can build itself.

- `schwa/forms.schwa`: what source is once read. A form is the address
  of a record: a symbol (one for each name), a whole number, a float, a
  string, or a pair with the line it was read on; and an identifier,
  which is a name that a macro's template wrote and knows which use of
  the macro it came from.
- `schwa/reader.schwa`: text into forms.
- `schwa/float.schwa`: a number written in decimal, as the float
  nearest to it, whatever its digits: few digits and a small power of
  ten are one multiply of floats, and the rest is worked out in whole
  numbers of as many bits as it takes.
- `schwa/instrs.schwa`: WebAssembly's instructions as a table: each
  one's name, the bytes that say it, the shape of what follows them,
  and what it takes and leaves. `op-i32.add` is an instruction, a
  number.
- `schwa/wasm.schwa`: a module as a tree: rows of its types, imports,
  functions and the rest, and a function's code as a row of
  instructions, each of which may hold the instructions that work out
  its operands. It is what the compiler will make of a program, with no
  text in between.
- `schwa/encode.schwa` writes a tree as a module's bytes, and
  `schwa/decode.schwa` reads a module's bytes into a tree, both by the
  one table (`schwa/bytes.schwa` has the bytes' own reading and
  writing).
- `schwa/words.schwa`, `schwa/defs.schwa`, `schwa/macro.schwa`,
  `schwa/expand.schwa`, `schwa/build.schwa` and `schwa/link.schwa` are
  the compiler itself: the words it knows, as numbers; types,
  definitions and libraries; macros, a use of one written out as the
  form it stands for; the expander, which makes a function's forms into
  instructions and finds every form's type; what reads a file's
  definitions and those of the libraries it imports; and the linker,
  which makes a module of what the host is given, or a piece of a few
  definitions for a session. `schwa/schwac.schwa` is the compiler as a
  program:

  ```bash
  node tools/run.mjs out/schwac.wasm tests/compile/one.schwa out/one.wasm
  ```

  It is the compiler that Chez runs, written again a part at a time,
  and it builds itself: the module it makes of its own sources is the
  one that Chez's makes of them, to the byte, and built by itself it
  builds itself the same again. It takes a twentieth of a second to
  build its 11,000 lines under Node, start to finish, where Chez's
  takes more than six times that.

  What it has: functions, calls and inline functions; numbers and every
  operator of them, the conversions, and what is worked out of numbers
  that are written out; `let`, `if`, `set!`, `begin`; constants,
  buffers, data, strings and layouts, placed in memory as something
  first names them; instructions by their own names; macros, with all
  that the section on them above says; libraries, their headers,
  imports, exports and layers, and the prelude; blocks, loops and the
  jumps that leave them, `case`, `return`; globals, hooks, functions as
  values; several values at once; tags, `throw` and `try`; what the
  host gives, its functions and its tags; and vectors, their lanes, the
  operators and conversions on them, and the instructions that name a
  lane. A jump names its block by a record in the tree, and the encoder
  writes it as how many blocks out the block is, which is not known
  until the code around the jump is.

  It has shared memory too: a module whose memory is the host's, shared
  between threads, with its data kept aside and a start that fills the
  memory once; and the instructions that every thread does at once.

  So it builds all that the tree ships, Fireflies, Galaxy and the page
  of demos, each the module that Chez's makes, to the byte: the game in
  three hundredths of a second, start to finish, where Chez's takes two
  tenths.

  And it has a test's `test` and `check`, so it builds the tests of
  threads as Chez's does; tables, the module's own and the host's, what
  is in them as the module starts, elements kept aside, and calls
  through a table; and calls that take their function's place.

  And what the collector keeps: structs and arrays, a struct that is a
  kind of another, references to them and to functions of a signature,
  with none allowed or not, and the instructions that make, read, set,
  test and cast them. The module's types are written as Chez's writes
  them, those that refer to one another in a group, and a reference's
  type is a record until the module is linked, when its type has a
  number.

  And the last of the language, which only the unit tests use: a jump
  on what a reference turns out to be, and an array made of data or of
  elements kept aside; `try_table` as WAT has it, with the exception
  itself as a value; memories besides the module's own, one with
  addresses that are i64, and data kept aside; a global and a memory
  that the host gives; and a global's first value that is made as the
  module is, of constants, or is a vector.

  So it has all of the language, and every program of the tree comes
  out of it as the module that Chez's makes, to the byte: the apps, the
  game and the tests, the unit tests among them, which it builds in
  four hundredths of a second where Chez's takes a quarter of one.
  `./build` runs it, and builds the three modules that the tree ships
  in eight hundredths of a second where Chez's takes six tenths. Chez's
  is still there: it builds this one when its sources change, the tests
  hold the two to each other, the checks of what a compiler refuses
  (`tests/meta.ss`) are of Chez's, and it is the one that writes a
  module as text (`./build wat`). What the two say of a mistake is held
  to one text, `tests/mistakes.txt`: the same words, and the line that
  the mistake is on, of each program of `tests/mistakes.schwa`. The
  compiler in schwa alone checks the functions that a module did not
  take, once the module's bytes are made: a mistake in what nothing
  calls is said, where it used to wait for its first caller.
- `schwa/fail.schwa`: a mistake in what is being built is thrown, with
  what is wrong and its file and line. Whoever asked for the work
  catches it: a program says it and returns a status, and an app can
  show it and carry on.

Each piece is held to the Chez one it replaces (`tests/programs.sh`).
The reader reads every file of schwa in the tree, its own among them,
into what the Chez compiler's reader makes of the same file; it reads
four thousand floats, the ones that rounding goes wrong on among them,
to the bit of each. The Chez compiler's reader (`meta/reader.ss`) is
the same reader written in Scheme, not Chez's own reader: that one
reads Scheme, where a dot makes a pair and `#;` is a comment. So a
mistake in what is read is said by both in the same words. The
decoder reads every module that the tests build, the one with every
instruction among them, and the encoder writes each back as the bytes
it was: so the encoder writes what Chez's assembler writes.
A module made as a tree in a test, by hand, is written, and the engine
runs it. The table of instructions is held to Chez's (`tests/meta.ss`).
And the two compilers build every file of `tests/compile/`, which must
come out the same module, to the byte (`tests/compile.sh`): a file is
added there for each part of the language that the compiler in schwa
learns. The same test has it build every program of the tree, the
apps, the game and the tests, and itself, twice over. For that the
compiler that Chez runs works in the order written, where Chez's own
`map` goes through a list from its end, and what a table of its own
holds is taken in the order it was defined in, or by its letters.

A mistake says the form it is in and the form around that, as Chez's
does, a float written as the shortest decimal that is read back as it
(`schwa/float.schwa`): schwa's writer of floats is held to Chez's on
every float that the reader's test reads.

A program that traps under `tools/run.mjs` says which functions it was
in, by the names that the module has for them.

## Drawing

A drawing procedure writes a 32-byte record: a kind (box, segment,
polygon, glyph), a paint, four coordinates and two more numbers. A
frame is its records in order, and the host draws them in one
instanced call. The shader makes a rectangle for each record, covers
its pixels by the distance to the record's shape, and colors them by
its paint, a color or a gradient. What doesn't fit a record (a
gradient's stops, a polygon's points) goes to a second buffer, the
extras.

Text is UTF-8, and a glyph is a record too, covered from an atlas: the
host draws a glyph into it as the app first draws or measures that
character, so the atlas holds what is shown and no more. A font has
ASCII's printing characters, Latin-1 Supplement, Latin Extended-A,
General Punctuation up to the single guillemets (spaces, dashes,
quotes, the ellipsis) and the euro sign: German, French, Polish, Czech,
Hungarian and their kin. Any other character is drawn as one stand-in,
the font's U+FFFD, unless the module imports `ggg/unicode`: then each
is drawn as itself, Greek, Cyrillic, Chinese, Japanese and Korean,
arrows and signs, in the font or in another that has it, one glyph
after another from left to right. Its memory is 40 bytes for each
character of each font, as they are first drawn; a module that does
not import it has none of its code. Bytes that are no UTF-8 are the
stand-in always. A character's advance and the box of its ink are
`char-advance` and `char-box`; a line's are `font-ascent`,
`font-descent` and `font-height`; and `char-at` (`ggg/base`) reads a
character of UTF-8 and says how many bytes it is.

### Shaders

A shader is functions of schwa: the same language, the same constants,
layouts and helpers as the code beside it, and no second file in a
second language to keep in step. The one that draws a frame's records
is at the end of `gfx.schwa`:

```scheme
(shader-memory gpu-recs rec "records")          ; a buffer of the GPU's

(func (rec-corner [corner i32] [which i32])     ; a record's corner
  -> (f32x4 i32 i32 f32x4 f32x2)
  (let ([r (+ gpu-recs which)]
        [head (rec.head r)]                     ; by the CPU's own layout
        ...

(shader rec-shader rec-corner rec-pixel)
```

A function is no shader by how it is defined. A module names its
shaders, as many as it has: `(shader name function)` is one that
computes, its function run for each cell of a grid, and `(shader name
vertex fragment)` one that draws, the first placing a corner of what is
drawn and the second coloring a pixel of it. Those functions, and every
function that they call, the compiler writes for the GPU
(`schwa/shade.schwa`), from the code that it makes of any function: so
a macro, a constant and a function that is written out are in a shader
as they are anywhere, and a function of numbers runs on the GPU and on
the CPU alike. The name is a constant, the shader's number, which the
module's own code asks its host for the shader by.

What a GPU can't do is refused where it is met, by name: a shader sets
no global, calls nothing that calls it back, and has `i32`, `f32` and
vectors of two, three and four of each for numbers. A function that
calls itself last, with `return_call`, is a loop where it is written
out, and so is one there too.

What a GPU can do, a shader in schwa is to be able to say: every
instruction on those numbers, the GPU's own functions and textures,
memories of every kind it has, and how pixels are put on what they are
drawn on. [SHADERS.md](SHADERS.md) is the ledger of that, with what is
still owed; [SCHWA.md](SCHWA.md) is the guide to writing it, and the
rest of the language, briefly.

- **What a shader is handed is in memories.** A buffer of the GPU's is
  a shader's memory, `(shader-memory name type)`, of things of a type,
  and its name is the place of the first. A place says its memory, so
  the instructions that read and write any memory, and a layout's
  fields, go there as they go to the module's own: `(rec.head (+
  gpu-recs k))`. So the CPU writes a record and the shader reads it by
  one layout. `(shader-memory name type "its name")` is one that a
  host knows by another name. The compiler knows of no buffer by
  name: a shader says which memories it goes to, ahead of its text, and
  the host has them by their names. The memories of the shader that
  draws records, and their names, are between `gfx.schwa` and a host.
  A shader's memory is not the CPU's, and code that is no shader's is
  refused it.
- **A shader goes to its memory by places.** A buffer of the GPU's is
  words and records, and has no bytes. A place there, `(+ gpu-recs
  k)`, is kept as the number of its word, so that a field or a load
  that is given one finds the word with no arithmetic in the shader's
  text: nothing in such code says bytes. A number moves a place by
  things, two of one type are compared or taken apart, and a place of
  bytes, `(@ u8 name)`, is what a byte of a word is found by.
- **Where a function runs** is by what it is made of, and nothing says
  it where the function is defined. One of numbers alone runs on the
  GPU and on the CPU. One that goes to a shader's memory, calls a
  function of the GPU's own, or calls one that is so, is shader-only:
  the module has none of its code, and no code of the module's calls
  it, which is refused where it is tried. Its value is still a
  function's value, a place in the module's table with nothing in it:
  that is how the module hands a shader a function. One that reads or
  sets a global, goes to the module's memory, calls the host, calls
  itself, or has an instruction that no shader has, is cpu-only, and a
  shader that comes to call it is refused. A build finds these out as
  they come up. A session says them of each function as it is defined,
  with what makes it so, by name:

  ```
  > (func (fill [x i32] [y i32]) (i32.store (+ counts x) y))
  defined fill
  shader-only: fill (goes to counts, a shader's memory)
  > (impl (app-frame [now f64]) (set! t (f32 now)))
  implemented app-frame
  cpu-only: app-frame (sets t, a global; has f32.demote_f64, that no shader has)
  ```

  and of a function of numbers alone it says nothing. What makes a
  function so is on the line where that fits, and a line each where it
  doesn't. One that could run nowhere, which goes to a shader's memory
  and reads a global, is refused there, with both.
- **The stages.** A function that computes takes its cell, across and
  down, and if it likes four numbers that its run is given, an
  `f32x4`. A vertex function takes the corner's number, 0 to 5 of a
  rectangle's two triangles, and the number of what is drawn; it
  returns where the corner is, an `f32x4`, and then what each pixel is
  given. A fragment function takes where the pixel is and those
  values, and returns the pixel's color; or a color for each texture
  that it is drawn on, and after those the pixel's depth, an `f32`,
  and its samples, an `i32`, if it likes.
- **What a shader's form says besides.** After its functions, a form
  each. `(group across down)`: how many cells of a grid are run
  together, 8 by 8 unless said. `(flat name ...)`: the values that a
  pixel has as the first corner of its triangle returned them, by the
  names that the fragment function has them by; a float that is not
  named so is a blend of the three corners', as a GPU blends unless it
  is told, and whole numbers are never blended. `(linear name ...)`,
  `(centroid name ...)`, `(sample name ...)` and `(either name ...)`
  are a GPU's other ways. `(clips n)` makes the last floats that a
  vertex function returns distances inside planes, past which nothing
  is drawn, and `(dual)` a fragment function's first two colors both
  the first target's. Any other form is the host's to know, and is
  handed on as it is: `(corners 3)`, `(shape strip)`, `(blend add one
  one)`, `(depth less)`, `(stencil equal keep)`, `(cull back)`,
  `(vertices name stride parameter format place ...)`
  (`ggg/gpu.schwa` says them). A function that computes may take a
  cell of three numbers, of a grid of three ways, `(group 4 4 4)`; and
  a vertex function, after its two numbers, what buffers give each
  corner, which the GPU reads for it.

  ```scheme
  (shader rec-shader rec-corner rec-pixel (flat box ab))
  (shader steering steer (group 64 1))
  ```
- **A function is handed to a shader by its value**, as to anything:
  its place in the module's table, a number in a buffer. A call
  through a value is a choice in a shader, among the functions whose
  value something took, since a GPU has no table.
- **The language is the host's.** A browser's GPU takes WGSL,
  Vulkan takes SPIR-V, and Metal takes MSL: the compiler writes the
  shaders in the ones
  that it is told, `schwac file.schwa out.wasm wgsl`, as `./build`
  tells it, or `spirv`, or `msl`, or `wgsl+spirv` for two, and puts them beside
  the module's code, each language's in a section named for it. A host
  looks for the section it takes before it makes an instance, and
  turns away a module that draws and has none. Built for no host, a
  module has no shader in it, and is otherwise the same. A module with
  a compiler in it asks its host, `(gpu-shading)`, and its session's
  shaders are written in that and sent with the session's first
  pieces; it has the writers of the languages that it was itself built
  for, which `(built-for? spirv)` asks as it is built.
- **A language is a file.** `schwa/shade.schwa` goes through a
  shader's code once: it knows what a shader may have, refuses the
  rest by name, and writes nothing. For each thing that the code
  comes to it asks the language in hand, a record of functions:
  `schwa/wgsl.schwa` writes text, plain and long, every value a `let`
  of its own in the order it is worked out; `schwa/spirv.schwa` writes
  SPIR-V's words, a number for each value, with no name in it;
  `schwa/msl.schwa` writes MSL, a text again, whose functions are
  those of one struct, since that language has no variable outside a
  function. Another language is another such file. In all, a name
  that is given one
  value, as a `let`'s is, is that value, and one that is set again is
  a variable: the compiler counts the instructions that set each
  where it makes them. A block that nothing can jump to is its code
  alone, and one with a name is a loop that is left at its end.
- **Atomic instructions.** The cells of a run go at once, and two that
  write one word leave it as either pleases. A shader that computes has
  WebAssembly's atomic instructions for that, on a shader's memory as
  on the module's own: `(i32.atomic.rmw.add tally at 1)` adds to a
  word and returns what it was, which no other cell is given, and so
  for `sub`, `and`, `or`, `xor`, `xchg`, `cmpxchg`, `load` and `store`
  of an `i32`. A memory that a shader goes to with one of them is
  atomic to all of that shader, its plain loads and stores too; to
  another shader, which only reads it, it is a memory like any other.
  So the flock's birds are listed by the cells they are in, many at a
  time: a cell's count is added to, and the count before is the bird's
  place in the cell's list (`apps/starlings.schwa`).
- **Memories that are kept otherwise.** `(shader-memory name i32 64
  own)` is 64 words that each run of a shader's function has to
  itself, all 0 as it begins: room to work in, which no buffer is.
  `(shader-memory name i32 256 group)` is shared by the cells of one
  group, which wait for each other with `(shader-workgroup-barrier)`,
  a wait that every cell of the group is to come to, and that the
  compiler refuses, by name, where only some would;
  and `(shader-memory name i32 16 uniform)` a buffer of that size
  which shaders only read, and a GPU may read faster. All are read and
  written as any memory is. A fragment function writes memories, and
  atomically; a vertex function reads them, and a GPU has it write
  none.
- **The GPU's own.** `(shader-func (name [x f32]) -> f32 "sin")` names
  what a GPU has of its own for a shader's code, by the GPU's name:
  any of its functions, of numbers and of vectors (a parameter that is
  a `v128` takes any lanes); a value that a stage is given, as a
  function of nothing, `(shader-func (facing) -> i32 "front_facing")`;
  and what leaves no value, as `"discard"` is. One that goes to a
  word of a memory takes its place first, `[at (@ i32)]`, in whichever
  of a shader's memories, as an instruction does: `(shader-atomic-max
  (+ tally i) x)`; and one that is of a memory whole takes its name,
  `(shader-words tally)`. `ggg/shader.schwa` names them all,
  each as `shader-` and its name. Each is for the stages that have it,
  and refused of a function that another comes to.
- **One thing here, another there.** `(shading?)` is whether the code
  is being made for a GPU, known as the module is built, as
  `(interruptible?)` is. `sin`, `cos` and `atan2` of `ggg/math.schwa`
  ask it: in a shader they are the GPU's own, and on the CPU a series;
  and so do `dot3`, `cross3`, `length3`, `unit3` and their like of
  `ggg/shader.schwa`, which are one function of the GPU's there and a
  few instructions here.
- **Vectors.** A compare of vectors leaves a truth for each lane,
  which `v128.bitselect` chooses by with no jump, and `v128.any_true`
  and `i32x4.all_true` ask of; a `case` whose keys are close together
  is the GPU's own jump by a table. `tests/twin.schwa` runs 66
  functions, of every instruction that a shader has, on the GPU and on
  the CPU, which must agree.

### Buffers, and shaders that compute

A module has buffers of its own on the GPU, and runs its shaders that
compute over them (`ggg/gpu.schwa`): `(gpu-buffer words)` makes one,
`(gpu-write buffer at from words)` writes it from the module's memory,
`(gpu-bind name buffer)` says which buffer the shaders have as the
shader's memory of that name, and may say again, as two are swapped
that are read and written in turn; and `(gpu-compute shader across down a b c
d)` runs a shader for each cell of a grid, ahead of the frame that is
being drawn, with four numbers for a function that takes them. What a
shader writes stays on the GPU, for the shaders after it: a paint
reads it as it colors. `(gpu-read buffer at words)` asks for words of
a buffer back: a GPU answers when its work is done, and they come
later, to the shell's hook `app-read`, in the module's memory. A
buffer is as big as the GPU lets one be, `(gpu-most-words)` words at
the most, and `(gpu-free buffer)` gives one back.

All of it can be said at the console, a statement at a time. The
escape count of the Mandelbrot set is a function like any other, which
the prompt answers on the CPU; a shader that computes has it for each
cell, and a paint colors by what that wrote:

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

and then a paint that reads `counts`, a buffer bound to that name, and
an `app-draw` that runs the one and paints with the other. Defined
again, `escape` is another on both sides at once.

### Textures, and passes that draw on them

A texture is texels in rows, which a GPU samples between. A shader has
one as a name, `(shader-texture name word ...)`, whose words say what
it is, a plane of floats unless they say otherwise (`row`, `volume`,
`cube`, `layers`, `i32`, `u32`, `depth`, `samples`, `(storage
format)`), and how it is sampled (`nearest`, `linear`, `mips`,
`repeat`, `mirror`, `clamp`, `(compare less)`). The GPU's own functions
read and write it, by its name first:

```scheme
(shader-texture picture mips)
(shader-texture board (storage rgba8unorm))

(func (show-pixel [at f32x4] [uv f32x2]) -> f32x4
  (shader-sample picture uv))                 ; between its texels

(func (stamp-cell [x i32] [y i32])
  (shader-store board (i32x2 x y) (f32x4 1.0 0.5 0.0 1.0)))
```

The module makes textures and says which a name is, as it does of
buffers (`ggg/gpu.schwa`): `(gpu-texture "rgba8unorm" w h)`,
`(gpu-paint texture level layer from bytes w h)` from its memory,
`(gpu-mips texture)` for the smaller levels, `(gpu-bind picture
texture)`. And shaders that draw may draw on textures, in a pass, ahead
of the frame: `(gpu-pass color depth clear)`, `(gpu-pass-also color)`
for one more, `(gpu-pass-draw shader count)`, `(gpu-pass-end)`. The
frame's own shaders, or a paint, then sample what was drawn.
`tests/pictures.schwa` does all of it.

A draw may number its corners by a buffer's words, so that a corner
which triangles share is worked out once (`gpu-pass-draw-by`,
`draw-with-by`), and draw as many as a buffer says
(`gpu-pass-draw-from`), as `gpu-compute-by` runs as many groups of
cells as one says. A pass has a stencil, a part of what it draws on,
and the rest of what a GPU's pipeline has; a texture is read back
(`gpu-read-texture`) and made of an image file (`gpu-image`); and a
shader's run is timed by the GPU's own clock (`gpu-time`).
`tests/meshes.schwa` does those.

The frame on the screen has a depth for each pixel, and four samples
to one, where its app says: `(gpu-frame 4 1)`. A shader that says
`(depth less)` in its form is then held to the depths, and what is
drawn has smooth edges; what draws the frame's records minds no depth.
`(gpu-frame-keep texture x y)` keeps a part of the frame in a texture,
once all of it is drawn, for the frames after it to sample: a glass
that shows the screen's pixels many times as big, or a frame made of
the one before.
With a matrix of `ggg/matrix.schwa`, that is a scene of three ways:

```scheme
(buffer m matrix 3)
(matrix-perspective! m (/ pi 3.0) (/ w h) 0.1 100.0)
(matrix-look-at! (+ m 1) eye at (f32x3 0.0 1.0 0.0))
(matrix-times! (+ m 2) m (+ m 1))
(gpu-write-of seen matrix (+ m 2) 1)    ; for the vertex function, which
(draw-with slabs 2)                     ; says (matrix-apply view 0 at)
```

`tests/solid.schwa` draws two squares so, the far one last and behind.

### Paints of an app's own

An app colors pixels with functions of its own, as many as it likes:
any function of the signature `paint-of` is a paint.

```scheme
(func (rings [p f32x2] [with f32x4]) -> f32x4          ; on the GPU
  (let ([c (- p (* 0.5 (lanes with 1 2)))]
        [d (sqrt (+ (* (lane c 0) (lane c 0)) (* (lane c 1) (lane c 1))))]
        [v (* 0.5 (+ 1.0 (sin (- (* 0.08 d) (* 3.0 (lane with 0))))))])
    (f32x4 (* v 0.31) (* v 0.82) (* v 0.77) 1.0)))

(impl (app-draw [w f32] [h f32])                        ; on the CPU
  (fill-box 0.0 0.0 w h (shaded rings t w h 0.0)))
```

`(shaded f a b c d)` is a paint, which can go wherever a color can;
what is painted with it has `f` run for each of its pixels, with the
place as the app draws, in logical pixels, and the four numbers. The
shader that draws records calls it by its value. It reads nothing of
the app's memory, as no function of a shader's does: what it is to know
of the app is in the four numbers.

In a session a paint is defined again as any function is. The session
then rewrites the shaders that have it, and gives its host those and
no others: so what colors the pixels is changed as it runs, a statement
at a time. The host draws by a new one from the session's next frame
on, once its GPU has taken the text, and as it did until then: the
frame on the screen until then was made for the shader that was there,
and the new one may read a memory that the next frame binds. If the
GPU refuses a text, which is a mistake of the compiler's, the shader
that was there goes on drawing. A
statement that would leave a shader with what a GPU can't do is
refused, and changes nothing.

Nothing in how a function is defined says that it runs on the GPU: it
does when a shader's function comes to call it, however far down. So
the session says when that is so, of which shader, and how:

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

and the console says of each function among what the session has
which shaders it is in, `in rec-shader`, and shows a shader as one,
with what it does and by which functions.

## Sound

Nothing that is heard is recorded: a sound is worked out as it is
wanted, a sample at a time, by a function of the module's own, an
instrument. `ggg/sound.schwa` is that, and `ggg/arcade.schwa` is one
instrument, which is told what to sound like by numbers:

```scheme
(buffer coin arcade 1)
(arcade! coin [pitch 988.0] [hold 0.04] [release 0.3]
         [jump 5.0] [jump-at 0.07])     ; in app-init
(arcade-play coin)                      ; where the coin is taken
```

A sound's numbers are its wave (a square, a saw, a triangle, a sine or
noise), its pitch, how it comes and goes, and what its pitch does
meanwhile: slides, jumps, wavers, begins over; with a filter that
dulls it, one that thins it, and how wide a square is. What is left at
0 does nothing. `arcade-play-at` says how loud, where between the two
ears and at how many times its pitch; and a sound that is held goes on
until `sound-stop`, with `sound-set` changing any of it as it is heard.
`arcade-play-after` begins one a while from now, which the sound side
counts in frames: notes that are said together, each with its wait,
follow one another to the frame, however the game's frames fall. A
level of Fireflies begins with four such notes.

**Two sides.** A device takes samples when it wants them, some
hundreds of times a second, and can't be kept waiting; a frame comes
when it can. So the host that has a device makes a second instance of
the module for it, with a memory of its own, in the thread that the
device calls: the module's sound side. The game side says what is to
be heard, a record at a time, and the host carries each record across,
as a frame's records go to the GPU. The sound side keeps the voices,
32 of them at once, and when the host asks, "sound-fill", makes the
next frames of them all. An instrument is named by its function's
value, which is the same number in both instances, so nothing is
listed: `(sound-play (function instrument bell) numbers loud pan
pitch)`.

**An instrument** is a function that writes a voice's next samples and
says whether the voice goes on. It reads the voice's numbers, keeps
what it likes in the voice's state, and is made of the library's
shapes: `wave-sine`, `wave-triangle`, `wave-saw` and `wave-square`
(the last two with their steps rounded, so that a high note is clean),
`noise!`, and a filter that rings. `ggg/arcade.schwa` is the one to
read before writing another; and `ff-cricket` of
`games/fireflies.schwa` is a game's own, a small one: a voice that
goes on, keeps its own time in frames, and has chances of its own, so
that a cricket chirps on while the game's frames stall.

**What the sound side may not do** is wait: it has no heap, which has
a lock, and no frame memory; what it keeps is in buffers. It has no
clock but the frames it has been asked for, and makes the same samples
however they are asked for, one at a time or a thousand: a test holds
it to that, to the bit.

**A source.** A module's sound is one source among any number: stereo,
floats, full at 1 and -1, at the rate it is told, and nothing in it
supposes that it is alone. Whoever has the device adds the sources up
and keeps the sum within 1, by a guard that follows the loudest of the
frames and turns them all down where that is over 1; a module that is
alone does that itself. So a desktop will mix its windows, with a
volume each, and add sounds of its own; none of that is built.

**The host** has the device and knows nothing of what is heard
(`host/web/ggg-sound.js`): it makes the sound side of the module's
bytes, asks it for 128 frames at a time, and sends it the records. A
browser lets a page be heard only once a key or a button has been
pressed, so the device is asked for then; and a page that is hidden is
not heard. A window under Node is heard from the start
(`host/node-sdl/sound.mjs`): SDL's device plays a queue, which the
window's thread keeps some 45 milliseconds full.
Node with no screen has no device, and a module is both of its own
sides there: so
sound is tested as numbers, exactly (`tests/sound.schwa`: a pitch is
how often a wave rises through 0, and a sound that is over is zeros).
And a game is played there for what it says: `tests/fireflies.mjs`
steps Fireflies a frame at a time, with a jar that is still and then
moved, and reads each sound as it is said, in its order. The module
is two instances there, as in a browser, the game and its sound side;
and a cricket is heard alone, by a third, for its pulses to a chirp,
its note and its rests. `tests/tailwind.mjs` flies Tailwind so, by a
hand that sees nothing: it holds the gun's key and goes from side to
side, and drops a bomb now and then, through games that end and begin
again; and, in copies of the game that begin in each of its zones
with the zone's great machine first, under the machine until one is
shot down.

**Recordings** are clips (`ggg/clip.schwa`): frames in the game's
memory, sent to the sound side a piece at a time as they are heard,
and added there to the voices. A clip is made by the module, or read
from a WAV (`ggg/wav.schwa`), or from an MP3, which is decoded in
schwa as it is read (`ggg/mp3.schwa`): MPEG-1, 2 and 2.5 of layer III,
some 2,000 times as fast as it plays, every sample within 1 of
ffmpeg's (`tests/mp3.mjs`). The 98 seconds of narration of a picture
book, an MP3 of 1.6 MB, are decoded in 50 thousandths of a second,
where the same as a WAV would be 8.7 MB to read. SCHWA.md has the
functions.

Making the frames is cheap. A block of 128 lasts 2667 millionths of a
second, and 32 voices take 24 to 35 of those in Node (45 to 56 in the
engine that writes no better code as it runs), one voice about 1
(`tools/bench-sound.mjs`). So every voice is worked out as it is
heard, and none is kept as samples.

Not there yet: music, which wants a sequencer on the sound side that
counts frames; and a sound side in a host with a device other than a
browser's. In Safari it has not been tried.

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

## When a module stops

A module stops as it runs when it traps, at a read or a write outside
its memory, a divide by zero, an `unreachable`, a call of no function,
or when it throws what nothing in it catches. WebAssembly unwinds it
there, and what it was at is half done.

- In a browser, the host (`host/js/ggg.js`) doesn't call an app again
  once it has stopped, in a frame, at a key or the pointer, or in one
  of its threads, and the page says so over its last frame, with why:
  `fireflies stopped: memory access out of bounds`. An app that stops
  before its first frame is said to be one that can't run.
- In a session (`tools/repl.mjs`) the statement that stopped says why,
  and the session goes on. What the statement had changed before it
  stopped stays changed.

A trap is all that is caught. A write through a stray address that
lands inside the memory is no trap, and neither is a read at 0: the
memory is one run of bytes, and only its end is watched. And a loop
that never ends is never stopped, unless the module is interruptible
("Stopping from outside", above) and something asks: a session at the
terminal is, and ctrl-C asks.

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

- Text past the repertoire above (`ggg/unicode`) is a glyph for each
  character, left to right: scripts whose letters join or reorder
  (Arabic, Hebrew's order, the scripts of India), a letter written as
  its base and a combining mark, and emoji of several characters are
  not shaped, and emoji are drawn in one color. Without `ggg/unicode`,
  every other character is the stand-in. A font is of one size: text
  that grows is a font made again each time, as there are no glyphs
  that scale (by distances, say). Text is drawn in the frame only, and
  not into a pass's texture. The atlas is 2048 pixels square, and is
  emptied as a frame begins once it is seven eighths full, so that it
  holds what the frame shows; the glyphs shown are then drawn again,
  in that frame. A frame that shows more than fits (the whole
  repertoire in five fonts of 20 pixels fits up to a scale of 3;
  Chinese characters of 16 pixels, 13,251 at a scale of 1, 4,040 at 2
  and 1,917 at 3) draws those that do, and every frame like it draws
  them all again. A character
  that no font has is drawn as the host draws such a one: the font's
  U+FFFD in C, a box in a browser. The console places a line's
  colored pieces, its caret and what it lights by bytes: past a
  character beyond ASCII they stand a column further on for each of
  its bytes after the first.
- No clips, turns or images yet; one shader variant draws everything.
- A shader is written in WGSL, for a browser, in SPIR-V, for
  Vulkan, and in MSL, for a Mac. In SPIR-V each instruction
  alone is not yet tried on a GPU, as it is in WGSL: only what the
  apps and four of the tests use. A buffer and a texture
  are the module's to give back. A paint and a run have four numbers
  each to tell them by, and a buffer for more. What a GPU does that a
  shader in schwa can't say yet is in `SHADERS.md`, under Owed: floats
  of 16 bits are no type, a video's frame is no texture, and no number
  is left to be said as a pipeline is made.
- Vectors of two and of three, `lane` and `lanes`, and a vector made
  of parts are the compiler in schwa's: the compiler that Chez runs
  knows the types' names and builds nothing of them.
- A frame is drawn every time, whether or not anything changed.
- There is one app per module and no windows.
- Of more than 32 voices at once, the oldest of those begun in the
  last four seconds is cut short. One that has lasted longer is left,
  an engine or a cricket; if all have, the new one is not begun.
- Sound is effects, with no music yet; in a browser only, and not
  tried in Safari, or of an app that runs in a thread of its own. What
  it is like to the ear only its checks tell, made by hand.
- WebGPU only: a browser without it shows a note and nothing else.
- An import can't rename what it brings, or give it a prefix.
- The browser's host has no files, but for an app that runs in a
  thread of its own, which reads the tree that its page came from.
- The console's statement is typed with no undo, and what a copy takes
  is of the statement or one whole line of the session. Its copy and
  paste go by the browser's own events, which the tests don't reach.
- A session's memory, and its compiler's, are never given back while
  it lasts.
- A session says where a function runs as it is defined, and not
  again when a function that it calls is defined again as another kind:
  the shader that would have it still refuses it, by name.
- A host that is refused a shader's text by its GPU says so in the
  browser's own log, and the session is not told: the console says
  that the shader is rewritten.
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
- Schwa's numbers, strings and comments are written as Scheme's: its
  first reader was Chez's, and the reader in schwa reads what that one
  does.
