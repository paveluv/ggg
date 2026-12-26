# The schwa manual

This manual says how to write schwa, the language of this repository,
and how to make it fast. It was written for agents that write schwa,
and serves anyone else who does. It holds facts only: how a form is
used, what it costs, and what is refused.

## What to read

Start with the first two files. Read the others when a task needs them.

| File | What it covers |
|---|---|
| [language.md](language.md) | libraries, definitions, expressions, macros |
| [places.md](places.md) | typed addresses: `(@ T)`, `none`, records, sums |
| [memory.md](memory.md) | the frame, the heap, arenas, collections, threads |
| [tools.md](tools.md) | builds, read-only queries, debugging and tests |
| [language-card.md](language-card.md) | tested examples for common forms |
| [vectors.md](vectors.md) | vectors and SIMD instructions |
| [fast-cpu.md](fast-cpu.md) | speed and size in WebAssembly |
| [shaders.md](shaders.md) | functions that run on the GPU |
| [gpu.md](gpu.md) | buffers, textures, passes, images, matrices |
| [fast-gpu.md](fast-gpu.md) | speed in shaders |

[language.md](language.md) also has an app's hooks (`app-init`,
`app-draw`, `app-key` and the rest) and a program's `main`, strings,
exceptions, tables, second memories, and the functions that a host
gives.

These files are about the libraries of `ggg/`:

| File | What it covers |
|---|---|
| [text.md](text.md) | characters, fonts, groups, drawing onto a texture |
| [numbers.md](numbers.md) | numbers as text; functions of f64s |
| [files.md](files.md) | files, JSON, a program's arguments |
| [network.md](network.md) | downloads, streams, TLS |
| [sound.md](sound.md) | sounds and recordings |
| [widgets.md](widgets.md) | the widget kit in short |

## Where else to look

- [README.md](../README.md): the whole stack, and the reasons for it.
- [WEBASSEMBLY.md](../WEBASSEMBLY.md): every feature of WebAssembly, and
  how schwa writes it.
- [SHADERS.md](../SHADERS.md): every feature of a GPU, and what schwa
  doesn't have yet.
- [UI.md](../UI.md): the full guide to the widget kit.
- `apps/sand.schwa` is a whole app to read: a 3D grid computed on the
  GPU, cubes whose count is read from a buffer, shadows, and input from
  keys and mouse.
- `games/tailwind.schwa` is a whole game, with its parts as libraries in
  `games/tailwind/`: rows of things in buffers, keys held and let go,
  drawing, sound, and kinds of things as rows of a table
  (`kinds.schwa`).

## Keeping it true

- A change to the language, or to an interface that this manual names,
  changes the manual in the same commit.
- If you find something that makes schwa code faster, or find that a
  trick here no longer holds, measure it. Then update
  [fast-cpu.md](fast-cpu.md) or [fast-gpu.md](fast-gpu.md) with the
  trick, the number, and how you measured it (`tools/bench.mjs`, a
  test's timing, a frame's time in a real browser). A trick that is not
  measured is listed as not measured, and moves up once it is.
