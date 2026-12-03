# A GPU in schwa: the ledger

What of a GPU a shader written in schwa can use, and what is left, with
the reason. It is kept as `WEBASSEMBLY.md` is, for the same use: when a
shading language or a host gains something, this file says what that
changes here, and what is owed.

It is held to WGSL and WebGPU, the one language that the compiler writes
so far and the one kind of host there is, as their specifications were
on 2026-11-28. Another language (SPIR-V, MSL) is another column when
there is one.

## The rule

- **What a GPU does, a shader in schwa can say.** If a shader written
  by hand in the host's language could do something, or do it faster,
  that a shader's functions in schwa can't, that is a gap, and is owed:
  it goes in the compiler, with a test, and is not designed around.
- **What the language says, the CPU says too, where it can.** A
  function of numbers alone runs on both, the same instructions. What
  only a GPU has is named by a form of its own (`shader-func`,
  `shader-memory`, `shader-texture`), and a function that uses it is
  shader-only.
- **What a host alone can do stays the host's**, and is said as plainly
  as the rest: a buffer, a texture, a pass, how pixels are blended.
- **What a feature of the GPU's must be asked for** (WebGPU's optional
  features) is owed until a host asks, and a module can say that it
  needs one.

## Where each part is tested

- `tests/twin.schwa`: 66 functions of every instruction that a shader
  has, run on the GPU and on the CPU, which must agree.
- `tests/gpu.schwa`: what only a GPU does, seven shaders, each held to
  what it is to write.
- `tests/pictures.schwa`: textures, through the host as an app has it.
- `tests/back.schwa`: a buffer read back.
- `tests/shade.mjs`: what the compiler writes and what it refuses, by
  name.

`tests/shade.html` runs the first two in a browser, and
`tests/programs.sh` all of them.

## In schwa

Each line is what a GPU has, and then how schwa says it.

### Numbers

- `i32`, `f32`: `i32`, `f32`
- `u32`: an `i32`, by the instructions without a sign: `/u`, `<u`,
  `shr-u`, `min-u`
- `bool`: a truth, an `i32`: zero or not
- `vec2f` `vec3f` `vec4f`: `f32x2` `f32x3` `f32x4`
- `vec2i` `vec3i` `vec4i`: `i32x2` `i32x3` `i32x4`; of `u32`, the same
  by the instructions without a sign
- `vecN<bool>`: a mask, what a compare of vectors leaves
- a struct, as a function returns: several values, `(values a b)`
- a struct or an array in a buffer: a `layout`'s fields, and loads, over
  a memory

Every instruction of WebAssembly on these is a shader's: arithmetic,
compares, shifts and turns, counts of bits, conversions, the bits of a
float as a whole number and back, `select`, and of vectors the same lane
by lane, with `v128.bitselect`, `v128.any_true`, `i32x4.all_true`,
`i32x4.bitmask`, `v128.and` and its like, and a shuffle that picks whole
lanes. `(i32x4 (v128 x))` reads a vector's bits as other lanes.

### What the code does

- `if`, `loop`, `for`, `while`, `break`, `continue`, `return`: `if`,
  `when`, `cond`, `block`, `loop`, `for`, `while`, `br`, `br_if`,
  `return`
- `switch`: a `case` whose keys are close together, and any `br_table`
- a call: a call; one written out, `inline`; one through a function's
  value, which is a `switch` among those of the signature
- recursion: none: a GPU has none. A function that calls itself last,
  written out, is a loop
- `discard`: `(shader-discard)`
- `const`: `const`, and anything known as the module is built

### The GPU's own functions

All of them, by `shader-func`, which names any by the GPU's name, with
the types that a module wants of it; `ggg/shader.schwa` names them all
once, each as `shader-` and its name.

- Of floats, and of vectors lane by lane: `sin` to `atanh`, `exp`,
  `exp2`, `log`, `log2`, `pow`, `inverseSqrt`, `fract`, `sign`, `step`,
  `smoothstep`, `mix`, `clamp`, `saturate`, `fma`, `degrees`, `radians`,
  `ldexp`, `frexp`, `modf`, `quantizeToF16`. (`abs`, `min`, `max`,
  `sqrt`, `floor`, `ceil`, `trunc`, `round` are instructions.)
- Of vectors: `dot`, `cross`, `length`, `distance`, `normalize`,
  `faceForward`, `reflect`, `refract`.
- Of bits: `firstLeadingBit`, `firstTrailingBit`, `reverseBits`,
  `extractBits`, `insertBits`; `countLeadingZeros`, `countTrailingZeros`
  and `countOneBits` are instructions. Packing and unpacking, every one.
- How a value changes from a pixel to the next: `dpdx`, `dpdy`,
  `fwidth`, coarse and fine.
- `all`, `any`, `select`: instructions, above.

### What a stage is given, and gives

- `vertex_index`, `instance_index`: a vertex function's two parameters;
  `(shader-vertex-index)`, `(shader-instance-index)`
- `position`, of a vertex: its first result
- `position`, of a fragment: its first parameter; `(shader-position)`
- `front_facing`, `sample_index`, `sample_mask`: `(shader-front-facing)`
  and so on, in any function of the stage
- `global_invocation_id`: a computing function's two parameters;
  `(shader-global-id)`
- `local_invocation_id`, `local_invocation_index`, `workgroup_id`,
  `num_workgroups`: `(shader-local-id)` and so on
- a value from the corners to a pixel: a result of the vertex function,
  a parameter of the fragment's
- `@interpolate`: perspective, linear, flat; center, centroid, sample;
  first, either: the shader's form: `(linear name)`, `(flat name)`,
  `(centroid name)`, `(sample name)`, `(either name)`
- a color for each thing drawn on: a result each, `f32x4` or `i32x4`
- `frag_depth`, `sample_mask` out: an `f32` and an `i32` after the
  colors
- `@workgroup_size`: `(group across down)` in the shader's form

### Memories

- a storage buffer, read or written: `(shader-memory name)`
- a uniform buffer: `(shader-memory name (uniform words))`
- `var<private>`, an array in a function: `(shader-memory name (own
  words))`
- `var<workgroup>`: `(shader-memory name (group words))`
- `atomic<u32>`, and every atomic function: WebAssembly's atomic
  instructions on a memory; `(shader-atomic-max m at x)`,
  `(shader-atomic-min m at x)`
- `arrayLength`: `(shader-words name)`
- `workgroupBarrier`, `storageBarrier`, `workgroupUniformLoad`:
  `(shader-workgroup-barrier)`, `(shader-storage-barrier)`,
  `(shader-group-load m at)`
- a storage buffer that a fragment function writes: the same memory:
  only a vertex function writes none

### Textures

- `texture_1d`, `_2d`, `_3d`, `_cube`, and arrays of them:
  `(shader-texture name)`, with `row`, `volume`, `cube`, `layers`
- of `f32`, `i32`, `u32`: floats, `i32`, `u32`
- `texture_depth_*`, `texture_multisampled_2d`: `depth`, `samples`
- `texture_storage_*`, read, written or both: `(storage format)`
- `sampler`, `sampler_comparison`: the texture's own words: `nearest`,
  `linear`, `mips`, `repeat`, `mirror`, `clamp`, `(compare how)`,
  `(anisotropy n)`
- every texture function: `shader-func`, the texture's name first;
  `ggg/shader.schwa` names them, `shader-sample` to
  `shader-texture-samples`

Two names bound to one texture sample it two ways.

### What a host does (`ggg/gpu.schwa`)

- a buffer: made, written, read back, freed: `gpu-buffer`, `gpu-write`,
  `gpu-read` and the hook `app-read`, `gpu-free`
- a texture: made, written, its levels made: `gpu-texture`,
  `gpu-texture-of`, `gpu-paint`, `gpu-mips`
- which buffer or texture a shader has: `(gpu-bind name it)`
- a compute pass: `gpu-compute`
- a render pass onto textures: several colors, a depth, samples made
  one: `gpu-pass`, `gpu-pass-also`, `gpu-pass-resolve`, `gpu-pass-draw`,
  `gpu-pass-end`
- topology, how many corners: `(shape s)`, `(corners n)` in the shader's
  form
- blending: `(blend none)`, `(blend op src dst)`
- a depth test, and whether a depth is written: `(depth how)`, `(depth
  how keep)`
- culling, and which way is front: `(cull side)`, `(front way)`

## Owed

What a GPU does that schwa doesn't say yet. None of it is designed
around in the tree; each is to be written when it is come to, or
sooner.

- **Corners that triangles share.** A vertex function reads what it
  likes from memories by the corner's number, so any mesh is drawn; but
  a corner that six triangles share is worked out six times. A GPU does
  it once with an index buffer, which no form names yet. Vertex buffers
  are the same data by another door, and are owed with it.
- **A grid of three.** A shader computes over a grid across and down. A
  GPU has a third way, which matters to no speed (a cell's number is
  taken apart as easily) and is owed for what is written so.
- **Draws and runs that a buffer says** (indirect): how many, known
  only on the GPU.
- **The rest of a pipeline's state**: stencil; a bias on depths; which
  of a color's four numbers are written; alpha as coverage; a part of
  what is drawn on (viewport, scissor) in a pass; the blend's constant.
- **A texture read back** by the module, as a buffer is.
- **What a GPU must be asked for.** No host asks its GPU for an
  optional feature yet, so there is none of: `f16`; clip distances; two
  colors blended as one (`dual_source_blending`); `primitive_index`;
  subgroups, with their thirty functions; compressed textures and the
  formats of tiers 1 and 2; timestamps. Each wants a host to ask, a
  module to say that it needs it, and for the language's own
  (`f16`, subgroups) the types and names here.
- **A picture that is no texture of the module's**: a video's frame, a
  canvas, an image file (`texture_external`, and a host that reads
  images).
- **Whether every cell comes to a wait.** A GPU's compiler refuses a
  barrier, or a derivative, that only some cells or pixels would come
  to. The compiler in schwa turns the refusal off for derivatives,
  which is the code's to mind, and leaves barriers to the GPU: so a
  wait behind an `if` of a cell's own is refused by the host, in the
  browser's log, and not here, by name. It should be here.
- **Numbers known when a pipeline is made** (`override`): a constant is
  known as the module is built, and a number that changes is in a
  buffer; what is between is owed for the speed it can give.
- **A few words in every pass** (`var<immediate>`), and the newest of
  the language: views of a buffer's bytes as types, 64-bit atomic
  minimum and maximum, a cell's number in the whole grid.
- **The other languages.** SPIR-V and MSL, and with them what WGSL
  lacks and they have: whole numbers of 64 bits and of 8 and 16, the
  carry of a sum and the high half of a product, geometry beyond
  triangles' corners (mesh shaders), and rays.

## Left out on purpose

- **Matrices as a type.** A matrix is its columns, vectors, and a
  product of one with a vector is `dot`s, or `fma`s: the same
  instructions on the GPU as its own `mat4x4f` gives. They belong in a
  library, which there is none of yet.
- **A sampler as a thing apart.** A texture's name says how it is
  sampled; a texture sampled two ways has two names. A GPU has few
  samplers to give, and this spends no more of them.
- **Pointers.** A place is a memory and an address.
- **Stopping at a mistake.** A shader has no trap: `unreachable`
  returns nothing of worth, as a GPU's own code would go on.
