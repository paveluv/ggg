# The GPU, from the program's side

How a program uses the GPU: buffers, textures, passes, images and
matrices. The shaders themselves are in [shaders.md](shaders.md).

## Buffers, textures and passes

By `ggg/gpu.schwa` and `ggg/gfx.schwa`:

```scheme
(let ([b (gpu-buffer words)] [t (gpu-texture "rgba8unorm" 256 256)])
  (gpu-write b 0 (i32 from) words)      ; from the module's memory: an
                                        ; address; gpu-write-of: a place
  (gpu-paint t 0 0 (i32 from) bytes 256 256)  ; level, layer
  (gpu-mips t)
  (gpu-bind cells b) (gpu-bind picture t)   ; by the shader's names
  (gpu-compute filling 256 256 a b c d)     ; a grid, and four numbers
  (gpu-compute-deep filling3 16 16 16 a b c d)
  (gpu-compute-by filling counts at a b c d)  ; groups: 3 words of a
  (gpu-read b 0 16)                         ; buffer. Comes later, to
  (gpu-read-texture t 0 0)                  ; (app-read id at from words)
  (gpu-time filling))                       ; to (app-timed shader ms)
(gpu-image "art/sky.png")               ; a texture; its size to app-read
(gpu-pass color depth #xff000000)       ; draw on textures; -1: no clear
(gpu-pass-also color2) (gpu-pass-stencil 1) (gpu-pass-clip x y w h)
                                        ; a clip within what is drawn
                                        ; on, or the pass is refused
(gpu-pass-draw drawing count)
(gpu-pass-draw-range drawing first count)  ; things first to first+count
(gpu-pass-draw-by drawing indices from corners count)  ; corners by a
(gpu-pass-draw-from drawing indices counts at)         ; buffer's words;
(gpu-pass-end)                                         ; counts by one
(gpu-pass t 0 #xff000000) (gpu-pass-resolve-on mipped 0 1)  ; samples
                                        ; made one on level 1, layer 0
(gpu-pass-on layered k 0 0 clear)       ; draws on layer k, level 0
(gpu-pass 0 depth 0)                    ; depths alone: what a light sees
(draw-with drawing count)               ; in the frame, on the screen
(draw-with-range drawing first count)   ; (instances ...) from `first`
(draw-with-by drawing indices from corners count)
(draw-with-from drawing indices counts at)  ; as many as a buffer says
(gpu-frame 4 1)                         ; the screen's frame: 4 samples
                                        ; to a pixel, and a depth each
(gpu-frame-keep (gpu-texture "screen" 64 64) x y)  ; a part of the frame
                                        ; in a texture, once it is drawn
(gpu-most-words)                        ; the biggest buffer there may be
(gpu-took)                              ; ms the last frame took to make
(gpu-free b)                            ; a buffer or a texture, gone
(fill-box 0.0 0.0 w h (shaded rings t w h 0.0))   ; a paint: any
                                        ; function of paint-of's kind
```

A program (`ggg/program.schwa`) computes with no window and no frames,
run by a host in C: `out/ggg-metal NAME -- args`, of `out/msl/NAME.wasm`
or a module's path, or `out/ggg NAME -- args`. It reads what it computed
by waiting for the GPU, and has files, threads and arguments as under
Node, where there is no GPU: `(gpu-shading)` is 0 there. `./build
native-metal FILE` makes it a binary (`tests/compute.schwa`):

```scheme
(impl (main) -> i32
  (let ([b (gpu-buffer-of f32 1024)])
    (gpu-bind cells b)
    (for (step 0 1000)                  ; a write doesn't wait for the
      (gpu-write numbers 0 (i32 from) 64)     ; GPU: it goes in order
      (gpu-compute training 1024 1 0.0 0.0 0.0 0.0))
    (drop (gpu-take-of b f32 room 1024))      ; waits, and reads; 0: no
    0))                                       ; such words
```

A compute run, a pass and a write happen in the order they are said,
ahead of the frame being drawn. A draw's `first` is its first thing:
the `(instances ...)` of a vertex buffer are read from there, and
`shader-instance-index` counts from it, so one buffer holds the things of
several draws. A pass's samples are made one on a level of a layer of
a texture of one sample (`gpu-pass-resolve-on`, of the pass's format
and of its size at that level), which may have levels of its own. A
texture of layers (`gpu-texture-of format w h layers levels samples
0`) is drawn on a layer at a time, by a pass each, and read by
`shader-texel-layer` and `shader-sample-layer`; `(coverage)` asks
nothing where a pass has one sample. Swap two buffers by binding them the
other way round. A paint (`shaded`) is a shader's function like any
other: it reads the module's shader memories and samples its textures,
one that a pass has drawn on in the same frame among them. A pass
takes several draws, each of its own shader (`apps/starlings.schwa`:
the birds, the trees and the reeds are drawn upside down on two
textures, which the lake's shader reads for what it gives back).

## Images

`ggg/image.schwa`: pixels of the module's own, stretched over a box by
the frame's own shader, so drawn in order among the frame's shapes and
cut by `with-clip`. An image is a paint, and goes on any shape. Pixels
are written in the module's memory, and what was said to have changed is
sent once, as the frame goes to the screen.

```scheme
(let ([img (image-new 64 32)])          ; its number; 0: no room
  (set! (^ (image-pixels img)) #xffff0000)  ; w * h colors, row by row
  (image-changed! img)                  ; or (image-rows-changed! img
  (draw-image img x y w h image-smooth) ;  row rows); or image-sharp
  (fill-circle cx cy r (image-paint img x y w h image-sharp))
  (image-free! img))
(let ([heat (heat-new 256 64)])         ; numbers, not colors
  (set! (^ (heat-numbers heat)) 0.5)    ; (@ f32)
  (heat-ramp! heat 0.0 1.0 well accent ink)  ; low, high, 3 paints
  (draw-image heat x y w h image-smooth))
```

A heat picture's ramp is the GPU's: it is smooth in the numbers, and
new colors are 9 words sent. All images are one buffer of the GPU's,
made again bigger when one doesn't fit; 256 at most. A module that
never draws one has none of it in its shader, and pays a call a frame.

## A picture that is developed

For what a lens does to light (a glow about what is very bright), no
shader takes the screen's curve for itself: the scene is drawn as light
in a pass on an `"rgba16float"` texture that is said with `mips`,
`(gpu-mips t)` gives it its levels after the pass, and one shader draws
the screen of it with `shader-sample-level`: level 0 for the picture,
some of the higher levels for the glow, and then the curve, once for all
of it (`apps/starlings.schwa`: `vista` and the strokes, then
`developing`). It cost no frames at 3840 by 2160.

## Shadows of thin things

The sun's picture is a depth texture that a pass draws on with no color
(`(gpu-pass 0 depths 0)`, shaders that say `(blend none) (depth less)`),
and a place asks it by `shader-sample-compare-level`, which may be said
in a vertex function too: a stroke is lit or shaded once, at its
corners, and not at every pixel. Draw a thing as wide as it is, though a
texel be wider: it is then in some texels and not in others, and four
askings about the place, each between four texels (`linear` in the
texture's form), give what the thing covers; made a texel wide it would
shade three times what it does. Where what is drawn is a few of what is
there (reeds), shade the rest in closed form, as a mist of stems
(`apps/starlings.schwa`: `sunned`, `stroke-shade`, `bed-sunned`).

## A library's own textures

A library may have textures and shader memories of its own, and
export their names for the app to bind (`apps/starlings/sky.schwa`:
the sky's tables). A function of it that reads a table in a shader
works the same out the long way on the CPU, `(static-if (shading?)
(shader-sample-level table at 0.0) (the-long-way ...))`: so a test
holds on the CPU what the GPU reads from tables (`tests/sky.mjs`). A
table is filled by a pass that draws one rectangle over all of its
texture, the fragment function taking the texel from its place (`at`,
in pixels).

## Matrices

`ggg/matrix.schwa`, for three dimensions. A matrix is four `f32x4`
columns, 64 bytes by the layout `matrix`. The CPU makes it in the
module's memory and writes it to a buffer; a shader reads it by the same
layout and takes its corners through it. A place is `(x y z 1)`, a way
`(x y z 0)`; the eye looks down -z, y up; depths are 0 (near) to 1.

```scheme
(buffer m matrix 3)                                    ; three of them
(matrix-perspective! m (/ pi 3.0) (/ w h) 0.1 100.0)   ; angle, w/h
(matrix-look-at! (+ m 1) eye at (f32x3 0.0 1.0 0.0))   ; f32x3 each
(matrix-times! (+ m 2) m (+ m 1))                      ; through the
(gpu-write-of seen matrix (+ m 2) 1)                   ; second first
;; in the vertex function, of (shader-memory view matrix):
(matrix-apply view (f32x4 x y z 1.0))                  ; its place
(matrix-apply at v)                                    ; on the CPU
```

Also `matrix-identity!`, `matrix-move!`, `matrix-scale!`, `matrix-turn!
to axis angle`, `matrix-transpose!`, `matrix-inverse!` (returns whether
there is one), `matrix-flat!` (far as big as near), `matrix-copy!`. A
shader that says `(depth less)` is held to the frame's depths once the
app has said `(gpu-frame samples 1)`.

## The frame in a texture, and buffers that grow

`gpu-frame-keep` copies the part of the frame that is as big as the
texture, with its corner at (x, y) in the screen's own pixels
(`gfx-scale` of them to a logical one), after all of the frame is
drawn: a shader samples it from the next frame on. The texture's
format is `"screen"`, the screen's own, whichever that is. A buffer's
size is a number as the app runs, so a world may be made again bigger:
`gpu-free` the old, `gpu-buffer` the new, `gpu-bind` it; shaders read
the size from a buffer of rules, and take it as a power of two to
shift by in place of multiplying and dividing.
