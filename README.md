# ggg

A stack for UI apps and games on WebAssembly, written in WebAssembly's
own text format. There is no C and no Rust underneath: every function of
a module is WAT, written in **schwa**, which is WAT with names, types,
macros and libraries, all resolved by Chez Scheme as a module is built.
Chez runs only then; what comes out is a plain `.wat` file and the
`.wasm` assembled from it.

Everything is drawn on the GPU, by one shader, from a list of records:
the idea of Schevana's drawing, carried over. The first game is
Schevana's Fireflies, ported.

## Running

It needs Chez Scheme 10 to build, and a browser with WebGPU to run.
Node is used by the tests only.

```bash
./build                      # the apps and the games, into out/
python3 -m http.server 8417  # any static server, at the tree's root
```

Then open `http://localhost:8417/host/` (`?app=name` picks a module;
Fireflies is the default). The mouse or the arrow keys move the jar.

```bash
./build test                 # the sources' rules, schwa's, and the stack
```

`tools/shot.mjs` runs a module in headless Chromium and saves a frame as
the GPU drew it. Its header lists what it can do first (wait, move the
mouse, press keys, run JavaScript):

```bash
node --experimental-websocket tools/shot.mjs fireflies out/fireflies.png
```

## The tree

- `meta/`: the meta layer, in Chez. `schwa.ss` is the language,
  `library.ss` its libraries, `prelude.ss` its own words, and `asm.ss`
  the assembler.
- `ggg/`: the stack's own libraries, from `base` up to `shell`, and its
  layers (`stack.ss`).
- `kits/`: libraries for apps to build on. There are none yet.
- `apps/`, `games/`: one file per app or game, with its parts, if it has
  any, in the folder of its name.
- `host/`: the browser's side, the only code that isn't WebAssembly.
- `tests/`, `tools/`.

## Libraries

A `.schwa` file is a library. It begins with a header, and the rest of
the file is its definitions:

```scheme
(library (ggg shell)
  (layer shell)
  (import (ggg base) (ggg host) (ggg gfx))
  (export screen-w screen-h now log app-init app-draw ...))
```

- The library `(ggg shell)` is the file `ggg/shell.schwa`. A library's
  parts are libraries in the folder of its name: `(games chess board)`
  is `games/chess/board.schwa`.
- A build starts from one library, an app's, and loads what it imports,
  each library once. `./build chess` would need no list of files.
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
- The Chez code in a library (macros, what computes a constant) has a
  Chez environment of its own, so its helpers are private too. An
  imported constant is there as a Chez variable.

A test may import `(internals library)`, which gives everything the
library defines, so that no library exports a name for a test's sake.

## The layers

A library is of a layer (`ggg/stack.ss`), and imports only libraries of
its own layer and of the layers below it. From the bottom:

- **base** (`ggg/base.schwa`): memory that lasts a frame, strings.
- **math** (`ggg/math.schwa`): sine, cosine, arctangent, random numbers.
  WebAssembly has none of them; the series' coefficients are worked out
  by Chez.
- **host** (`ggg/host.schwa`): the functions the module imports. The
  layer is sealed: only gfx and the shell may import it.
- **gfx** (`ggg/gfx.schwa`, `ggg/gfx.wgsl`): drawing, as records, and the
  shader that draws them.
- **shell** (`ggg/shell.schwa`): the functions the module exports, the
  frame, and the hooks an app fills.
- **kit**: libraries for apps, above the stack's own.
- **app**: apps and games. A library that names no layer is of this one.

Below them all is the host, `host/ggg.js`. It gives the module a log,
the time, the GPU and fonts, and calls its `resize`, `init`, `frame`,
`pointer` and `key`. A layer calls up only through hooks: the shell
declares `app-draw`, an app defines it, and the call between them is a
direct one.

A module holds only what its exports to the host reach. Fireflies is
17.7 KB, about 6 KB of which is the shader's source, and a frame costs
it about 60 microseconds on the CPU, the host's calls to the GPU
included.

## Schwa

A library's top-level forms define functions, globals, constants,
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

- A bare name is a local, a global or a constant, and a form whose head
  is a function is a call. Any WAT instruction can be written as it is:
  `(i32.load8_u offset=4 p)`.
- Every form has a type, found bottom-up. `+` on two f32 is `f32.add`,
  a literal takes the type its place wants, and a mistake is an error
  at build time, with its file and line and the form.
- `(macro (name arg ...) body)` is a Chez procedure from forms to a
  form; `(define-op ...)` is one from typed operands to an instruction.
  A body is quasiquoted, so `,(/ pi 4)` is worked out by Chez.
- `layout` gives a record's fields as operators that are places for
  `set!`; `buffer` and `data` reserve static memory at fixed addresses;
  a string in the code is placed in memory, and stands for its address.

`meta/asm.ss` then assembles the `.wat` text, read by WAT's own rules,
so the text is the module's source of truth. It knows the subset that
schwa prints, and nothing else is needed to build.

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

There is no garbage collector, and so far no need of one. Memory is
static (laid out as the module is built), or lasts a frame (handed out
from a buffer that the next frame takes back whole). Fireflies
allocates nothing as it plays. A heap, for libraries that must grow,
has its place above `heap-base` and nothing in it yet.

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
