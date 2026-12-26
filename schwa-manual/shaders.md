# Shaders

How a shader is written: its functions, its memories, the GPU's own
functions, and textures. How a program gives a shader its data and
draws with it is in [gpu.md](gpu.md); how to make it fast, in
[fast-gpu.md](fast-gpu.md).

A shader is functions of schwa, named by a form. Nothing in a
function's definition says GPU: it runs there when a shader's function
calls it, and a function of numbers alone runs on both.

The compiler writes a shader in WGSL, for WebGPU; in SPIR-V, for Vulkan;
and in MSL, for Metal: whichever the module is built for
([tools.md](tools.md)). It reads a shader's code once, in
`schwa/shade.schwa`, which knows what a shader may have and writes
nothing; a language is a file beside it that writes what it is asked
(`schwa/wgsl.schwa`, `schwa/spirv.schwa`, `schwa/msl.schwa`). A compiler
has the languages that its top file imports and says (`(wgsl-target!)`):
`schwa/schwac.schwa` has all three, and an app with a session in it has
those that it is itself built for (`apps/console.schwa`). What differs
between the languages is in `SHADERS.md`, "In SPIR-V" and "In MSL".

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
  the form says `(vertices ...)`; returns the corner's place, then what
  pixels get. The place is an `(f32x4 x y z w)`: x and y from -1 to 1
  across the screen, y up, and z from 0 (near) to 1, each divided by w,
  which is 1 for a flat thing.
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

## Memories

A shader has no memory but a shader's. Each says what it holds, how
many, and how it is kept, and its name is the place of the first thing
in it ([places.md](places.md)): what reads there names no memory.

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

## The GPU's own functions

By `shader-func`; `ggg/shader.schwa` declares all of them as `shader-`
names, and a module may declare its own:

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
`ln`, `log2`, `log10`, `exp`, `pow` of `ggg/math`. Write your own twin
with `(static-if (shading?) (shader-x ...) (cpu ...))`.

A session reads a function that uses a shader's memory, and what that
function calls, as a shader would, with `(shading?)` true. So such a
function is shader-only in a session, as it is in a module, even if it
has a form for the CPU.

## Textures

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
