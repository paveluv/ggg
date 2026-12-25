# A GPU in schwa: the ledger

What of a GPU a shader written in schwa can use, and what is left, with
the reason. It is kept as `WEBASSEMBLY.md` is, for the same use: when a
shading language or a host gains something, this file says what that
changes here, and what is owed.

It is held to three languages, each with its kind of host: WGSL and
WebGPU, as their specifications were on 2026-11-28; SPIR-V and
Vulkan, since 2026-12-04; and MSL and Metal, a Mac's, since
2026-12-09. The compiler writes all of one reading of a shader's code
(`schwa/shade.schwa`), each by a file of its own (`schwa/wgsl.schwa`,
`schwa/spirv.schwa`, `schwa/msl.schwa`): what "In schwa" says below is
so in all, but where "In SPIR-V" and "In MSL" say otherwise. What
SPIR-V has and WGSL has not is a list of its own, after that.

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
- `tests/gpu.schwa`: what only a GPU does, thirteen shaders, each held
  to what it is to write. One that needs what the GPU has none of is
  passed over, and the test says how many were.
- `tests/pictures.schwa`: textures, through the host as an app has it:
  samples made one on a texture's second level, and three layers
  drawn on one by one and read by their number.
- `tests/meshes.schwa`: corners from buffers, draws and runs that a
  buffer says, a stencil, a texture and an image read back, the same
  way.
- `tests/back.schwa`: a buffer read back.
- `tests/images.schwa`: images and heat pictures drawn among a frame's
  shapes by the frame's own shader, which reads them from a buffer of
  the module's, sharp and smooth, cut and moved; the frame read back.
- `tests/solid.schwa`: a scene of three ways on the screen's frame,
  with depths and samples, draws of a range of things, and alpha as
  coverage, read back by `tests/solid.js`; and
  `tests/matrix.schwa`, the matrices on the CPU.
- `tests/sand.js`: `apps/sand.schwa` as it begins, read back; a part
  of a frame that was kept, against that frame, pixel for pixel; and
  its buffers freed and made again of another size.
- `tests/shade.mjs`: what the compiler writes and what it refuses, by
  name.

- `tests/spirv.mjs`: the shaders of the tests above and of three apps,
  72, written in SPIR-V: each a module that `spirv-val` takes for
  Vulkan, with the lines for its host that its WGSL has, and smaller
  than tint's of its WGSL.

- `tests/msl.mjs`: the same, 72 with the apps', written in MSL: each
  one that Metal takes, with the lines for its host that its WGSL has;
  and the first two files' shaders that compute are run by Metal
  there, with no window (`tests/metal.m`), for what a browser's page
  holds them to.

`tests/shade.html` runs the first two in a browser, and
`tests/programs.sh` all of them.

In SPIR-V the same are run on a GPU by the host on Vulkan, where that
host is built (`tests/programs.sh`): the apps, `tests/meshes.schwa`,
`tests/pictures.schwa`, `tests/back.schwa`, `tests/images.schwa`,
`tests/solid.schwa`, whose frame is to the byte the host by Dawn's and
the one drawn of tint's SPIR-V, and the console, whose session writes
SPIR-V as it runs. The first two of the list are not: a browser's
page runs them, and in SPIR-V their shaders are held to being valid,
and no more (owed, below).

And by hand, on a GPU of one's own: `apps/sand.schwa` (`?app=sand`) is
a box of sand that uses most of what is below, and shows checks to
make, one at a time, each with what to do and what is then to be seen.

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
  `when`, `cond`, `block`, `loop`, `for`, `while`, `break`,
  `continue`, `br`, `br_if`, `return`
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
- What a subgroup has together: `subgroupAdd` and the rest, the scans,
  `subgroupAll`, `subgroupAny`, `subgroupElect`, `subgroupBallot`,
  `subgroupBroadcast`, `subgroupShuffle`, and the `quad` ones.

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
- `@workgroup_size`: `(group across down)` in the shader's form, and
  `(group across down deep)` of a function that takes a cell of three
  numbers
- a corner's own data, from a vertex buffer (`@location` in): what the
  vertex function takes after its two numbers
- `clip_distances`: `(clips n)`: the last n floats that the vertex
  function returns
- two colors for one target (`@blend_src`): `(dual)`
- `primitive_index`: `(shader-primitive-index)`
- `subgroup_size`, `subgroup_invocation_id`: `(shader-subgroup-size)`,
  `(shader-subgroup-place)`
- `global_invocation_index`, `workgroup_index`:
  `(shader-global-index)`, `(shader-workgroup-index)`

A shader that uses what a GPU must be asked for says so to its host
(`//! needs`), which refuses it by name where the GPU has none.

### Memories

- a storage buffer, read or written: `(shader-memory name type)`, of
  things of a type, with how many if it says
- an element of one by its number, as `m[i]` and `m[i].field` are: a
  place, `(+ cells i)` and `(bird.going (+ flock i))`. A place there
  is kept as its word's number, and the word is found with no address
  made (schwa-manual/shaders.md). A place of bytes, `(@ u8 name)`, is
  what a byte of a word is found by. Records after something else in
  their memory are a layout's field of several, `[hawks hawk 8]`.
- a uniform buffer: `(shader-memory name type n uniform)`
- `var<private>`, an array in a function: `(shader-memory name type n
  own)`
- `var<workgroup>`: `(shader-memory name type n group)`
- `atomic<u32>`, and every atomic function: WebAssembly's atomic
  instructions on a memory; `(shader-atomic-max p x)`,
  `(shader-atomic-min p x)`, of a word's place
- `arrayLength`: `(shader-words name)`
- `workgroupBarrier`, `storageBarrier`, `workgroupUniformLoad`:
  `(shader-workgroup-barrier)`, `(shader-storage-barrier)`,
  `(shader-group-load p)`
- a storage buffer that a fragment function writes: the same memory:
  only a vertex function writes none
- a barrier that every cell of a group comes to (uniformity): the
  compiler keeps what the language's own reckoning keeps, of what may
  differ from cell to cell and where only some cells come, and refuses
  a wait there by name. It errs on the side of taking a shader: a call
  is taken to return what it is given, and a function's own parameters
  to be the same for all; what that lets by, a GPU still refuses. For
  derivatives, and for what a subgroup has together, the language's
  refusal is turned off: those are the code's to mind.

### Numbers written out

WGSL works out what is written of numbers alone, and refuses the whole
shader where the answer is no number, has no end, or doesn't fit: `(/ 1.0
0.0)`, `(i32.shl 1 31)`, `(i32 3000000000.0)`. schwa says what each of
these gives, so schwac writes one operand by a `let`, and the GPU works it
out as it runs. An infinity or a NaN is written as its bits.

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
- a texture: made, written, its levels made, read back: `gpu-texture`,
  `gpu-texture-of`, `gpu-paint`, `gpu-mips`, `gpu-read-texture`
- a texture of an image file: `gpu-image`
- which buffer or texture a shader has: `(gpu-bind name it)`
- a compute pass, over a grid of two ways and of three: `gpu-compute`,
  `gpu-compute-deep`
- a render pass onto textures: several colors, a depth, or a depth
  alone (`(gpu-pass 0 depth clear)`, for shadows), samples made one,
  each at a level of a layer: `gpu-pass`, `gpu-pass-on`,
  `gpu-pass-also`, `gpu-pass-also-on`, `gpu-pass-resolve`,
  `gpu-pass-resolve-on` (onto a level of a layer of a texture of one
  sample, of the pass's format and of its size at that level, which
  may have other levels), `gpu-pass-draw`, `gpu-pass-end`
- a draw from a first thing (`firstInstance`, Metal's `baseInstance`):
  `gpu-pass-draw-range`, `gpu-pass-draw-by-range`, `gpu-draw-range`,
  `gpu-draw-by-range`, and `draw-with-range`, `draw-with-by-range` of
  `gfx`; the `(instances ...)` are read from there and
  `shader-instance-index` counts from it
- an index buffer: `gpu-draw-by`, `gpu-pass-draw-by`, which draw
  corners by the numbers in a buffer's words
- vertex buffers: `(vertices name stride parameter format place ...)`
  and `(instances ...)` in the shader's form
- draws and runs of as many as a buffer says (indirect):
  `gpu-pass-draw-from`, `gpu-draw-from` (`draw-with-from`, on the
  screen's frame), `gpu-compute-by`
- topology, how many corners: `(shape s)`, `(corners n)` in the shader's
  form
- blending, and its constant: `(blend none)`, `(blend op src dst)`,
  `gpu-pass-constant`
- a depth test, whether a depth is written, a bias on it: `(depth
  how)`, `(depth how keep)`, `(bias n slope most)`
- a stencil: `(stencil how pass fail behind)`, `(stencil-back ...)`,
  `(stencil-masks read write)`, `gpu-pass-stencil`
- which of a color's numbers are written; alpha as coverage: `(write
  rgb)`, `(coverage)`, which a pass of one sample leaves out (no GPU
  takes it there): it cuts only where there are samples to cut
- culling, and which way is front: `(cull side)`, `(front way)`
- a part of what is drawn on: `gpu-pass-view`, `gpu-pass-clip`
- depths that are not cut away, where the GPU has it: `(unclipped)`
- how long a pass took, by the GPU's clock: `gpu-time` and the hook
  `app-timed`
- how long a frame took to make, by the host's: `gpu-took`
- a depth for each pixel of the frame on the screen, and several
  samples to one: `(gpu-frame samples depth)`
- a part of the frame on the screen as a texture, once it is drawn,
  for the frames after it: `gpu-frame-keep`, into a texture of the
  format `"screen"`
- buffers as big as the GPU lets one be: the host asks for the most,
  and `gpu-most-words` says how many words that is
- a GPU's optional features: the host asks for all that its GPU has

## In SPIR-V

All of the above is written in SPIR-V too, the same shaders. Where its
way is another than WGSL's:

- **A whole number has no sign of its own.** An `i32` is an int, and
  what is without a sign is so by the instruction (`OpUDiv`,
  `OpULessThan`, `OpShiftRightLogical`), as it is in WebAssembly:
  nothing is cast, where the WGSL casts to `u32` and back at each.
- **What WGSL says of a mistake, and SPIR-V does not, is as SPIR-V has
  it.** A whole number divided by zero is any number (in WGSL, the
  number divided). A float made a whole number is kept within a whole
  number's range by the instruction that says so
  (`i32.trunc_sat_f32_s`, which `(i32 x)` is), and by `i32.trunc_f32_s`
  it is any number where it is out of range (in WGSL both are kept
  within). A shift's count is its low five bits in both.
- **A memory is an array of int**, and a word of it is read with no
  cast. A place that is written out, of an address or of an index, is
  worked out as the shader is written, in both languages; of a memory
  that is `uniform`, which four of its words and which of the four. A
  word past a buffer's end is the device's to keep harmless
  (`robustBufferAccess`, which the host on Vulkan has on): what is read
  there is zero or some word of the buffer, where WebGPU reads its last
  word. A word of a memory that is `own` or `group` is kept within the
  memory by the code, an instruction more, since nothing else would.
- **A variable that is set again is a place** that is loaded and
  stored, and so is a value that comes one of several ways, an `if`'s
  or that of a block that something jumps out of: 761 in the tree. (A
  name for one value is the value, in both languages.) SPIR-V could
  have those as values too (`OpPhi`), which WGSL can't; an optimizer
  that does so takes 8% off the tree's bytes. It is not done.
- **A compare and swap is one instruction**, which doesn't fail
  (`OpAtomicCompareExchange`); WGSL's may fail for no reason, and is
  written in a loop.
- **A value that a stage is given is a variable of the module's**,
  read where a function uses it; in WGSL the stage's function is
  handed them, and keeps each in a variable for the others.
- **`discard` ends the pixel's code** (`OpKill`); in WGSL the code goes
  on to its end, and what it writes is dropped.
- **A depth that a fragment function gives is written as it is**;
  WebGPU keeps it within the depths of the viewport.
- **A point is one pixel** (`PointSize` 1), as in WGSL.
- **A shader that draws is one module**, with both its stages in it.
- **Nothing is added to keep a shader safe that the device gives
  already.** Tint, of the same WGSL, keeps every index within its
  array, three instructions each, and counts the turns of every loop,
  to stop one that would not end; here a loop that never ends is the
  device's to stop, and the app's to mend.
- **Not written in SPIR-V yet**, and refused by name where met: a
  texture of `bgra8unorm` that shaders write; and how many texels
  aside a sample is taken, unless those are numbers written out.

## In MSL

All of the above is written in MSL too, Metal's language, the same
shaders (`schwa/msl.schwa`). It is a text, as WGSL is, a value a line;
where its way is another:

- **A shader is one struct.** MSL is C++ and has no variable outside
  a function: a shader's memories, its textures and what a stage is
  given are the fields of a struct, S, its functions are that
  struct's, and the function of a stage makes an S of what it is
  handed. A memory that a run has to itself is an array in it; one
  that a group shares is the stage's own, which each cell clears its
  share of before all of them wait.
- **What C++ leaves unsaid is said.** A whole number wraps by being
  read as one without a sign and back; one divided by 0 is itself,
  and what is left of that is 0; a float too large for a whole number
  is the largest that there is. WGSL says the same of each.
- **A float is the CPU's.** The host asks Metal for no quicker
  arithmetic that is near (`MTLMathModeSafe`): every check of
  `tests/twin.schwa` agrees there.
- **How long a memory is, and how many groups are run**, Metal tells
  no shader: the host does, in a buffer of its own words (number 30),
  which a shader that asks either is handed.
- **A texture's functions are the texture's own**, and each of WGSL's
  is written as the one that does the same. A texel past a texture's
  edge is whatever Metal reads there, where WGSL says which it is.
  Which of a texel's four numbers are gathered is one that is written
  out. A texture of a row of texels is sampled at its one level.
- **Subgroups** are Metal's (`simd_sum` and the rest), and a quad's
  swaps are its shuffles.
- **A shader that draws points** says that each is one pixel, which
  Metal has every corner say.
- **Not seen to give the right numbers**, though written and taken by
  Metal: what the apps and the tests' shaders that compute don't
  use, as of SPIR-V below: most of the texture functions but sampling
  and reading a texel, packing but for one, and clip planes and two
  colors for one target, which are drawn by no test on a host in C.

## What SPIR-V has, and WGSL has not

None of these is in schwa yet: each is a gap of its own, with how
schwa would say it, and how the same would be written in WGSL, for a
host that takes only that. Where WGSL has no way, a shader that uses
the thing would be refused for such a host, by name, as one is that
needs what its GPU lacks.

- **Whole numbers of 64 bits** (`Int64`). In schwa: `i64`, which the
  CPU's code has. In WGSL: two `u32` each; a sum with its carry found
  by a compare, a product of four parts, a shift by cases. The same
  numbers, several times slower.
- **Bytes and halves of words in a buffer** (`Int8`, `Int16`, and a
  buffer of them). In schwa: `i32.load8_u`, `i32.store16` and the
  rest, as they are. In WGSL: as now, the word shifted and masked,
  five instructions for a read; and a write is a read and a write of
  the whole word, which two cells that write neighbouring bytes at
  once will tear.
- **The carry of a sum, and the high half of a product**
  (`OpIAddCarry`, `OpISubBorrow`, `OpUMulExtended`, `OpSMulExtended`).
  In schwa: a `shader-func` of two results each. In WGSL: the carry is
  `sum < a`; the high half is the four products of the halves, about
  twelve instructions.
- **Floats of 64 bits** (`Float64`). In schwa: `f64`. In WGSL: none.
- **A value at another place in its pixel than the middle**
  (`InterpolateAtCentroid`, `InterpolateAtSample`,
  `InterpolateAtOffset`). In WGSL: of a value that is blended
  straight across, the value and its `dpdx` and `dpdy` times how far;
  of any other, none.
- **Which level of a texture a sample would read**
  (`OpImageQueryLod`). In WGSL: of `dpdx`, `dpdy` and the texture's
  size, the `log2` of the longer.
- **More that a stage is given, and gives.** How big a point is, and
  where in it a pixel is (`PointSize`, `PointCoord`): in WGSL, a point
  drawn as two triangles, one of many (instances). Which layer or
  viewport a corner is drawn to (`Layer`, `ViewportIndex`): a pass for
  each. Where a pixel's samples are (`SamplePosition`): a table, by
  how many samples. A draw's first corner and first instance
  (`BaseVertex`, `BaseInstance`): numbers in a buffer. Whether a pixel
  is run only for its neighbours' sake (`HelperInvocation`), and
  distances that drop a whole triangle (`CullDistance`): none.
- **The depth test before the fragment function**
  (`EarlyFragmentTests`), so that a pixel behind another runs nothing
  and writes no buffer; and a depth said to only grow, or only shrink
  (`DepthGreater`, `DepthLess`). In WGSL: none.
- **Stages between the corners and the pixels**: geometry,
  tessellation, mesh shaders. In WGSL: a shader that computes writes
  the corners to a buffer, which is then drawn (`gpu-draw-from`).
- **Rays**, asked of the GPU's own tree of what is in a scene. In
  WGSL: a tree in a buffer, walked by the shader's code.
- **Many textures, one picked by a number.** In WGSL: the layers of
  one texture, or one texture of many pictures. Layers are drawn on
  by a pass each, `(gpu-pass-on t layer 0 clear)` in a `for`, and read
  by `shader-texel-layer` and `shader-sample-layer`, the layer a
  number worked out as the shader runs (`tests/pictures.schwa`).
- **A texel of a texture gone to atomically** (`OpImageTexelPointer`),
  and textures of more formats that shaders write, or of any format
  read. In WGSL: a buffer of words in the texture's place.
- **More of a subgroup**: whether all are equal, a ballot's bits
  counted and found, sums by clusters, truths joined. In WGSL: what it
  has of whole numbers; the rest none.
- **A barrier of memory with no wait** (`OpMemoryBarrier`). In WGSL:
  `storageBarrier`, which waits too.
- **Arithmetic said to be exact, an instruction at a time**
  (`NoContraction`): a GPU may otherwise make a product and a sum one
  (`fma`), and the last bit another. In WGSL: none, and the same
  shader may differ so from GPU to GPU.
- **Whether a float is a number** (`OpIsNan`, `OpIsInf`), and the
  remainder that takes the divisor's sign (`OpFMod`, `OpSMod`). In
  WGSL: `x != x` and the float's bits; `x - y * floor(x / y)`.

What SPIR-V has and is used already, with WGSL's way in its place: the
compare and swap that doesn't fail, and whole numbers with no sign of
their own (both above). And what it does not have: any jump that WGSL
lacks. Its blocks are WGSL's, and a jump past more than one is `go` in
both.

## Owed

What a GPU does that schwa doesn't say yet. None of it is designed
around in the tree; each is to be written when it is come to, or
sooner.

- **Floats of 16 bits as a type** (`f16`): they are packed and unpacked
  (`shader-pack2x16float`), and not worked with.
- **A picture that is no texture of the module's**: a video's frame,
  a canvas (`texture_external`).
- **Numbers known when a pipeline is made** (`override`): a constant is
  known as the module is built, and a number that changes is in a
  buffer; what is between is owed for the speed it can give.
- **A few words in every pass** (`var<immediate>`), and the newest of
  the language: views of a buffer's bytes as types, 64-bit atomic
  minimum and maximum.
- **Not run here**, though written: two colors for one target
  (`(dual)`), which this machine's GPU has none of; `primitive_index`;
  a cell's number in the whole grid; textures kept in blocks
  (compressed), which `gpu-paint` takes.
- **Counting pixels drawn** (occlusion queries).
- **What SPIR-V has and WGSL has not**: the list above, each a gap.
- **In SPIR-V, run on a GPU**: every instruction and every one of the
  GPU's own, one at a time (`tests/twin.schwa`, `tests/gpu.schwa`).
  Their runner is a browser's page; the host in C has none. Until it
  has, what the apps and the other tests don't use is written in
  SPIR-V, valid, and not seen to give the right numbers: most of the
  texture functions but sampling at a level and reading a texel, the
  subgroups' but a sum, packing, the bits' functions.
- **In SPIR-V**: what "In SPIR-V" says is not written yet; and
  Vulkan's own check of a module as it is used (its validation
  layers), which this machine has none of.
- **In MSL, run on a GPU**: what "In MSL" says is not seen to give
  the right numbers. A runner of the tests' shaders that draw, which
  `tests/metal.m` is for those that compute, would see to most of it.

## Left out on purpose

- **Matrices as a type.** A matrix is its columns, vectors, and a
  vector taken through one is four multiplies and three sums: the same
  instructions on the GPU as its own `mat4x4f` gives. They are a
  library, `ggg/matrix.schwa`, which the CPU and a shader both use.
- **A sampler as a thing apart.** A texture's name says how it is
  sampled; a texture sampled two ways has two names. A GPU has few
  samplers to give, and this spends no more of them.
- **Pointers.** A place is a memory and an address.
- **Stopping at a mistake.** A shader has no trap: `unreachable`
  returns nothing of worth, as a GPU's own code would go on.
