// tests/shade.mjs - a module's shaders, made of functions of schwa
// (schwa/shade.schwa): that the compiler in schwa writes them for a
// host that takes WGSL, beside the module's code, and none where no
// host is named; that a function of a shader's is the module's own too,
// and runs on the CPU; and that what a GPU can't do is refused, by
// name.
//
//   node tests/shade.mjs
//
// Whether the text is WGSL is the browser's to say, whose compiler of it
// tests/shade.html asks (tests/programs.sh, where there is a browser).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const fail = (why) => {
  console.log(`FAIL ${why}`);
  process.exit(1);
};
// Builds a file, for a host of a language or for none, and returns the
// compiler's status and what it said.
const build = (file, out, language) => {
  const made = spawnSync(process.execPath, [
    'tools/run.mjs', 'out/schwac.wasm', file, out,
    ...(language ? [language] : []),
  ], { encoding: 'utf8' });
  return { status: made.status, said: made.stdout + made.stderr };
};
const shaderOf = (file) => {
  const module = new WebAssembly.Module(readFileSync(file));
  const [section] = WebAssembly.Module.customSections(module, 'wgsl');
  return { module, text: section && new TextDecoder().decode(section) };
};

// ---- the shader of tests/shade.schwa

let made = build('tests/shade.schwa', 'out/shade.wasm', 'wgsl');
if (made.status !== 0) fail(`tests/shade.schwa: ${made.said}`);
const { module, text } = shaderOf('out/shade.wasm');
if (!text) fail('the module has no shader beside its code');
for (const part of [
  // two shaders, each with its number, its name and what it does; and
  // the memories that each goes to, by their names and where it has
  // them bound
  '//! shader 0 drawing draws', '//! shader 1 counting computes',
  '//! shader 2 summing computes', '//! memory 1 with reads',
  // what a run is told besides: its grid's size, for groups of cells
  '//! memory 1 grid reads', '//! memory 2 grid reads',
  '@workgroup_size(8, 8)',
  '//! memory 0 cells reads', '//! memory 1 counts reads',
  '//! memory 0 counts writes',
  '@vertex', '@fragment', '@interpolate(flat)', '@compute',
  '@builtin(instance_index)',
  // each function, by its name
  '// place', '// color', '// dot2', '// sum-to', '// first-over',
  '// count-cell',
  // several values are a record, a for is a loop that is left and gone
  // round, a number that is exact is written as it is read
  'struct R0 {', 'loop {', 'continue;', '* 0.5;',
  // a call through a value is a choice among the functions whose value
  // is taken, by their places in the module's table
  'switch ', 'case 1: {', 'case 2: {', 'case 3: {', '// warm', '// cool',
  '// counted',
  // a memory is read a word at a time, and written
  'bitcast<f32>(m0[', '] = bitcast<u32>(',
  // one that a shader goes to atomically has its words so, to all of
  // that shader: the load that was plain in the code, and met before
  // any atomic instruction, is atomic too
  '//! shader 3 tallying computes', 'm0: array<atomic<u32>>',
  'bitcast<i32>(atomicLoad(&m0[', 'atomicStore(&m0[', 'atomicAdd(&m0[',
  'atomicCompareExchangeWeak(&m0[',
]) {
  if (!text.includes(part)) fail(`the shaders have no ${part}:\n${text}`);
}
// a function that is written out where it is called is no function there
if (text.includes('// half')) fail('half was to be written out');

// the same functions, on the CPU; the shaders' numbers, which are
// constants; and the functions' values, their places in the table
const { exports: x } = new WebAssembly.Instance(module, {});
if (x.sum_to(5) !== 10) fail(`sum_to(5) is ${x.sum_to(5)}`);
if (x.dot2(1, 2, 3, 4) !== 11) fail(`dot2 is ${x.dot2(1, 2, 3, 4)}`);
if (x.shaders() !== 123) fail(`the shaders are numbered ${x.shaders()}`);
// one of them is shader-only: it has its value, and the module's
// table nothing at its place
if (x.tints() !== 123) fail(`the functions' values are ${x.tints()}`);

// built for no host, the module has no shader, and is the same besides
made = build('tests/shade.schwa', 'out/shade-none.wasm', null);
if (made.status !== 0) fail(`for no host: ${made.said}`);
if (shaderOf('out/shade-none.wasm').text) fail('a shader, for no host');
made = build('tests/shade.schwa', 'out/shade-none.wasm', 'glsl');
if (made.status === 0 || !made.said.includes('not in glsl')) {
  fail(`a language that is not written was taken: ${made.said}`);
}

// ---- what is refused, and what is not

const stages = `
(func (corner [c i32] [which i32]) -> f32x4 (f32x4 (f32 (+ c which))))
(func (pixel [at f32x4]) -> f32x4 (* at (shade)))
(shader drawn corner pixel)`;
// what the cases of a wait have besides their own code
const WAITS = `(shader-memory far)
    (shader-memory shared (group 64))
    (shader-memory rules (uniform 16))
    (shader-memory limits)
    (shader-func (wait) "workgroupBarrier")
    (shader-func (word [at i32]) -> i32 "workgroupUniformLoad")`;
const cases = [
  // a fragment function writes memories, atomically too; a vertex
  // function reads them, and a GPU has it write none
  ['a fragment function writes a memory, atomically', null,
   `(shader-memory marks)
    (func (shade) -> f32 (f32 (i32.atomic.rmw.add marks 0 1)))${stages}`,
   'atomicAdd(&m0['],
  ['a vertex function writes none', 'a memory that its shader writes',
   `(shader-memory marks)
    (func (shade) -> f32 (f32 (i32.atomic.rmw.add marks 0 1)))
    (func (corner [c i32] [which i32]) -> f32x4 (f32x4 (shade)))
    (func (pixel [at f32x4]) -> f32x4 (* at (shade)))
    (shader drawn corner pixel)`],
  ['the module\'s own memory is not a shader\'s',
   'no memory but a shader\'s',
   `(buffer room 16)
    (func (shade) -> f32 (f32 (i32.load room)))${stages}`],
  ['a global is not read', 'global.get is not for a shader',
   `(var level f32 0.5)
    (func (shade) -> f32 level)${stages}`],
  ['a number of 64 bits is none of a shader\'s', 'is not for a shader',
   `(func (wide [x f32]) -> i64 (i64 x))
    (func (shade) -> f32 (f32 (wide 1.5)))${stages}`],
  ['the host of the module is not the shader\'s',
   'which the module\'s own code calls',
   `(host-func (ask) -> f32 "host" "ask")
    (func (shade) -> f32 (ask))${stages}`],
  ['a function is not called by what it calls', 'is called by what it calls',
   `(func (down [n i32]) -> f32 (if n (down (- n 1)) 0.5))
    (func (shade) -> f32 (down 3))${stages}`],
  ['a refusal says how the shader has the function',
   'by way of pixel, shade, deep',
   `(var level f32 0.5)
    (func (deep) -> f32 level)
    (func (shade) -> f32 (deep))${stages}`],
  ['a shader\'s memory is not the CPU\'s',
   'near is exposed to the host, and is shader-only',
   `(shader-memory far)
    (func (near) -> i32 (i32.load far 0))
    (expose "near" near)`],
  ['nor is what calls a function that goes to one',
   'nearer is exposed to the host, and is shader-only',
   `(shader-memory far)
    (func (near) -> i32 (i32.load far 0))
    (func (nearer) -> i32 (+ 1 (near)))
    (expose "nearer" nearer)`],
  // the value of a function that is shader-only is taken by the
  // module's code, which hands it to a shader: it is in the choice
  ['a function that is shader-only has a value', null,
   `(shader-memory far)
    (signature (tint-of [x f32]) -> f32)
    (func (deep [x f32]) -> f32 (+ x (f32.load far 0)))
    (func (plain [x f32]) -> f32 (* x 2.0))
    (func (values-of) -> i32
      (+ (* 10 (function tint-of deep)) (function tint-of plain)))
    (expose "values" values-of)
    (func (shade) -> f32 (tint-of 1 0.5))${stages}`, 'case 1: {'],
  // a memory is a shader's by its own form, and by no name of a host's:
  // one of a host that is called "shader" is a host's like any other
  ['a memory of a host called shader is no shader\'s',
   'no memory but a shader\'s',
   `(host-memory far 1 "shader" "far")
    (func (shade) -> f32 (f32.load far 0))${stages}`],
  ['a GPU has the functions that it has', 'a GPU has no function',
   `(shader-func (wobble [x f32]) -> f32)
    (func (shade) -> f32 (wobble 0.5))${stages}`],
  ['and a module\'s own code has none of them', 'is exposed to the host',
   `(shader-func (gpu-sin [x f32]) -> f32 "sin")
    (func (near) -> f32 (gpu-sin 0.5))
    (expose "near" near)`],
  // one that computes may take four numbers that its run is given
  ['a run is given four numbers', null,
   `(shader-memory far)
    (func (cell [x i32] [y i32] [with f32x4])
      (f32.store far (shl x 2) (lane with 3)))
    (shader counted cell)`, '//! memory 1 with reads'],
  ['a corner is given two numbers', 'takes the corner\'s number and',
   `(func (corner [c f32]) -> f32x4 (f32x4 c))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel)`],
  ['a pixel takes what a corner gives', 'takes what the vertex function',
   `(func (corner [c i32] [w i32]) -> (f32x4 i32) (values (f32x4 0.0) c))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel)`],
  ['one that computes takes its cell', 'computes: it takes its cell',
   `(func (cell [x f32]) (nop))
    (shader counted cell)`],
  ['a shader has a name', '(shader name function)',
   `(func (cell [x i32] [y i32]) (nop))
    (shader cell)`],
  // one that calls itself last goes round where it is written out
  ['a function that calls itself last is a loop', null,
   `(func inline (down [n i32] [sum f32]) -> f32
      (if n (return_call down (- n 1) (+ sum 0.25)) sum))
    (func (shade) -> f32 (down 3 0.0))${stages}`, 'continue;'],
  // a memory of the shader's host is written through a layout's field
  ['a layout\'s field is of a memory that is named', null,
   `(shader-memory far)
    (layout spot [x f32] [y f32])
    (func (cell [x i32] [y i32])
      (set! (spot.y far (* x (size-of spot))) (spot.x far 0)))
    (shader counted cell)`, '//! memory 0 far writes'],
  // ---- what a GPU has of its own, by name, and where
  ['a GPU\'s function of vectors is called as it is', null,
   `(shader-func (gpu-dot [a v128] [b v128]) -> f32 "dot")
    (shader-func (gpu-unit [v v128]) -> v128 "normalize")
    (func (shade) -> f32
      (let ([v (f32x3 1.0 2.0 3.0)])
        (gpu-dot v (f32x3 (gpu-unit v)))))${stages}`, 'normalize(l0)'],
  ['a fragment function is given what one is', null,
   `(shader-func (facing) -> i32 "front_facing")
    (func (shade) -> f32 (if (facing) 1.0 0.5))${stages}`,
   '@builtin(front_facing) v_front_facing: bool'],
  ['and a vertex function is not', 'a fragment function\'s, and no other\'s',
   `(shader-func (facing) -> i32 "front_facing")
    (func (shade) -> f32 (if (facing) 1.0 0.5))
    (func (corner [c i32] [which i32]) -> f32x4 (f32x4 (shade)))
    (func (pixel [at f32x4]) -> f32x4 (* at (shade)))
    (shader drawn corner pixel)`],
  ['a value that a stage is given has its type', 'is a value that a stage',
   `(shader-func (facing) -> f32 "front_facing")
    (func (shade) -> f32 (facing))${stages}`],
  ['a pixel is given up, by a fragment function', null,
   `(shader-func (give-up) "discard")
    (func (shade) -> f32 (give-up) 0.5)${stages}`, 'discard;'],
  ['how a value changes is asked wherever the code does', null,
   `(shader-func (across [x f32]) -> f32 "dpdx")
    (func (shade) -> f32 (across 0.5))${stages}`,
   'diagnostic(off, derivative_uniformity);'],
  ['a wait is of a shader that computes', 'of a shader that computes',
   `(shader-func (wait) "workgroupBarrier")
    (func (shade) -> f32 (wait) 0.5)${stages}`],
  ['a GPU\'s function of a memory takes its name first', null,
   `(shader-memory marks)
    (shader-func (most [at i32] [x i32]) -> i32 "atomicMax")
    (shader-func (words) -> i32 "arrayLength")
    (func (cell [x i32] [y i32])
      (drop (most marks 0 (+ x (words marks)))))
    (shader counted cell)`, 'atomicMax(&m0[u32('],
  ['and is refused without one', 'goes to a memory, whose name',
   `(shader-func (most [at i32] [x i32]) -> i32 "atomicMax")
    (func (cell [x i32] [y i32]) (drop (most 0 x)))
    (shader counted cell)`],
  // ---- memories that are kept otherwise than as a buffer
  ['a run has words of its own', null,
   `(shader-memory far)
    (shader-memory room (own 8))
    (func (cell [x i32] [y i32])
      (i32.store room 4 x)
      (i32.store far 0 (i32.load room 4)))
    (shader counted cell)`, 'var<private> m0: array<u32, 8>;'],
  ['a group shares some, and its cells wait', null,
   `(shader-memory far)
    (shader-memory shared (group 64))
    (shader-func (wait) "workgroupBarrier")
    (func (cell [x i32] [y i32])
      (i32.store shared 0 x)
      (wait)
      (i32.store far 0 (i32.load shared 0)))
    (shader counted cell (group 16 4))`, '@workgroup_size(16, 4)'],
  ['a group is of a shader that computes', 'a memory that a group shares',
   `(shader-memory shared (group 64))
    (func (shade) -> f32 (f32.load shared 0))${stages}`],
  ['a memory that is uniform is only read', 'only reads a memory',
   `(shader-memory rules (uniform 16))
    (func (cell [x i32] [y i32]) (i32.store rules 0 x))
    (shader counted cell)`],
  ['and is words by fours', null,
   `(shader-memory far)
    (shader-memory rules (uniform 16))
    (func (cell [x i32] [y i32]) (i32.store far 0 (i32.load rules 8)))
    (shader counted cell)`, 'var<uniform> m0: array<vec4u, 4>;'],
  ['a group is 256 cells at most', 'a group is 1 to 256 cells',
   `(func (cell [x i32] [y i32]) (nop))
    (shader counted cell (group 32 16))`],
  // ---- how a pixel is given what the corners returned
  ['a value is blended as the shader\'s form says', null,
   `(func (corner [c i32] [w i32]) -> (f32x4 f32 f32 f32 f32)
      (values (f32x4 0.0) 1.0 2.0 3.0 4.0))
    (func (pixel [at f32x4] [a f32] [b f32] [c f32] [d f32]) -> f32x4
      (f32x4 a b c d))
    (shader drawn corner pixel (flat a) (linear b c) (centroid c)
      (sample d))`, '@interpolate(linear, centroid) v3'],
  ['by a name that the fragment function has', 'takes no missing',
   `(func (corner [c i32] [w i32]) -> (f32x4 f32) (values (f32x4 0.0) 1.0))
    (func (pixel [at f32x4] [a f32]) -> f32x4 (f32x4 a))
    (shader drawn corner pixel (flat missing))`],
  ['whole numbers are never blended', 'being whole numbers',
   `(func (corner [c i32] [w i32]) -> (f32x4 i32) (values (f32x4 0.0) c))
    (func (pixel [at f32x4] [a i32]) -> f32x4 (f32x4 (f32 a)))
    (shader drawn corner pixel (linear a))`],
  ['a fragment function gives several colors, and a depth', null,
   `(func (corner [c i32] [w i32]) -> f32x4 (f32x4 0.0))
    (func (pixel [at f32x4]) -> (f32x4 i32x4 f32 i32)
      (values at (i32x4 1) 0.5 3))
    (shader drawn corner pixel (corners 3) (blend none) (depth less))`,
   '@builtin(frag_depth) v2: f32'],
  ['and what else its form says is the host\'s to know', null,
   `(func (corner [c i32] [w i32]) -> f32x4 (f32x4 0.0))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel (blend add one one) (cull back))`,
   '//! draw blend add one one'],
  // ---- textures
  ['a texture is sampled by its name first', null,
   `(shader-texture picture nearest repeat)
    (shader-func (sample [at v128]) -> f32x4 "textureSample")
    (func (shade) -> f32 (lane (sample picture (f32x2 0.5 0.5)) 0))${stages}`,
   '//! sampler 500 picture nearest repeat'],
  ['of the shape and the texels that its form says', null,
   `(shader-memory far)
    (shader-texture sky cube layers)
    (shader-texture ids u32)
    (shader-func (level [at v128] [layer i32] [l f32]) -> f32x4
      "textureSampleLevel")
    (shader-func (texel [at i32x2] [l i32]) -> i32x4 "textureLoad")
    (func (cell [x i32] [y i32])
      (i32.store far 0
                 (+ (lane (texel ids (i32x2 x y) 0) 0)
                    (i32 (lane (level sky (f32x3 1.0 0.0 0.0) 2 0.0) 1)))))
    (shader counted cell)`, 'texture_cube_array<f32>'],
  ['no instruction goes to a texture', 'is a texture, which the GPU',
   `(shader-texture picture)
    (func (shade) -> f32 (f32.load picture 0))${stages}`],
  ['a texture that shaders write says its format', 'no texture that shaders',
   `(shader-texture picture)
    (shader-func (store [at i32x2] [c f32x4]) "textureStore")
    (func (cell [x i32] [y i32]) (store picture (i32x2 x y) (f32x4 1.0)))
    (shader counted cell)`],
  ['a depth is compared where the texture says how', 'is not sampled so',
   `(shader-texture far depth)
    (shader-func (nearer [at v128] [d f32]) -> f32
      "textureSampleCompareLevel")
    (func (cell [x i32] [y i32])
      (drop (nearer far (f32x2 0.5 0.5) 0.5)))
    (shader counted cell)`],
  // ---- a grid of three, corners from buffers, and what a GPU is asked
  ['a grid has three ways', null,
   `(shader-memory far)
    (func (cell [x i32] [y i32] [z i32]) (i32.store far 0 (+ x y z)))
    (shader counted cell (group 4 4 4))`, '|| at.z >= grid[2]'],
  ['a group is deep only where the grid is', 'takes a cell of two ways',
   `(shader-memory far)
    (func (cell [x i32] [y i32]) (i32.store far 0 x))
    (shader counted cell (group 4 4 4))`],
  ['a vertex function takes what buffers give its corners', null,
   `(func (corner [c i32] [w i32] [place f32x3] [tint i32x4]) -> f32x4
      (f32x4 place (f32 (lane tint 0))))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel
      (vertices points 16 place float32x3 0 tint uint8x4 12))`,
   '@location(1) a3: vec4i'],
  ['and its form says where each is, for the host', null,
   `(func (corner [c i32] [w i32] [place f32x3]) -> f32x4 (f32x4 place 1.0))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel (vertices points 12 place float32x3 0)
      (bias 2 1.5 0.25))`, '//! draw bias 2 1.5 0.25'],
  ['a corner says how far inside planes it is', null,
   `(func (corner [c i32] [w i32]) -> (f32x4 f32 f32 f32)
      (values (f32x4 0.0) 0.5 1.0 -1.0))
    (func (pixel [at f32x4] [shade f32]) -> f32x4 (f32x4 shade))
    (shader drawn corner pixel (clips 2))`,
   '@builtin(clip_distances) inside: array<f32, 2>'],
  ['which the GPU is asked for', null,
   `(func (corner [c i32] [w i32]) -> (f32x4 f32) (values (f32x4 0.0) 0.5))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel (clips 1))`, '//! needs clip-distances'],
  ['a pixel gives two colors for one thing drawn on', null,
   `(func (corner [c i32] [w i32]) -> f32x4 (f32x4 0.0))
    (func (pixel [at f32x4]) -> (f32x4 f32x4) (values at (- 1.0 at)))
    (shader drawn corner pixel (dual) (blend add one src1))`,
   '@location(0) @blend_src(1) v1: vec4f'],
  ['what a subgroup has together is asked of the GPU', null,
   `(shader-memory far)
    (shader-func (sum [x i32]) -> i32 "subgroupAdd")
    (shader-func (first?) -> i32 "subgroupElect")
    (func (cell [x i32] [y i32])
      (when (first?) (i32.store far 0 (sum x))))
    (shader counted cell)`, 'enable subgroups;'],
  ['and is no vertex function\'s', 'no vertex function\'s',
   `(shader-func (sum [x i32]) -> i32 "subgroupAdd")
    (func (corner [c i32] [w i32]) -> f32x4 (f32x4 (f32 (sum c))))
    (func (pixel [at f32x4]) -> f32x4 at)
    (shader drawn corner pixel)`],
  // ---- a wait is come to by every cell of a group
  ['a wait that only some cells come to is refused, by name',
   'only some come here',
   `${WAITS}
    (func (cell [x i32] [y i32]) (when (> x 3) (wait)))
    (shader counted cell)`],
  ['and one after a return that only some took', 'only some come here',
   `${WAITS}
    (func (cell [x i32] [y i32])
      (when (= x 0) (return))
      (wait))
    (shader counted cell)`],
  ['and one in a loop that cells go round differently',
   'only some come here',
   `${WAITS}
    (func (cell [x i32] [y i32]) (for (i 0 x) (wait)))
    (shader counted cell)`],
  ['and one by what a memory has that the shader writes, even later',
   'only some come here',
   `${WAITS}
    (func (cell [x i32] [y i32])
      (when (> (i32.load far 0) 3) (wait))
      (i32.store far 4 x))
    (shader counted cell)`],
  ['and a call of a function that waits', 'is called where only some',
   `${WAITS}
    (func (together) (wait))
    (func (cell [x i32] [y i32]) (when (> y 3) (together)))
    (shader counted cell)`],
  ['a wait that every cell comes to is taken', null,
   `${WAITS}
    (func (cell [x i32] [y i32])
      (let ([n x])
        (i32.store shared 0 1)
        (for (i 0 2) (wait))
        (when (> (i32.load rules 0) 3) (wait))
        (when (> (i32.load limits 0) 3) (wait))
        (set! n 3)
        (for (i 0 n) (wait))
        (for (i 0 (word shared 0)) (wait))
        (i32.store far 0 (+ n (i32.load shared 0)))))
    (shader counted cell)`, 'workgroupBarrier();'],
  // ---- vectors of whole numbers, and a case by a table
  ['a compare of vectors is a truth for each lane', null,
   `(func (shade) -> f32
      (let ([a (f32x3 1.0 2.0 3.0)]
            [b (i32x3 3 2 1)])
        (if (v128.any_true (< a (f32x3 b)))
            (lane (v128.bitselect a (f32x3 0.0) (>= a (f32x3 b))) 1)
            (f32 (lane (lanes b 2 0) 1)))))${stages}`, 'select('],
  ['a case of few keys leaves a vector, by a test each', null,
   `(func (shade) -> f32 (lane (pick 2) 1))
    (func (pick [k i32]) -> f32x3
      (case k
        [(1) (f32x3 1.0 0.0 0.0)]
        [(2) (f32x3 0.0 1.0 0.0)]
        [else (f32x3 0.0)]))${stages}`, ': vec3f;'],
  ['a case of keys that are close is the GPU\'s own switch', null,
   `(func (shade) -> f32 (pick 3))
    (func (pick [k i32]) -> f32
      (case k
        [(0) 0.5] [(1) 0.25] [(2 3) 0.75] [(4) 1.0] [else 0.0]))${stages}`,
   'case 2, 3: {'],
];
for (const [what, words, source, has] of cases) {
  writeFileSync('out/shade-case.schwa',
                `(module (out shade-case) (import (ggg base)))
                 (func (one) -> i32 1)
                 (expose "one" one)
                 ${source}\n`);
  made = build('out/shade-case.schwa', 'out/shade-case.wasm', 'wgsl');
  if (words === null) {
    if (made.status !== 0) fail(`${what}: ${made.said}`);
    if (!shaderOf('out/shade-case.wasm').text.includes(has)) {
      fail(`${what}: the shader has no ${has}`);
    }
  } else if (made.status === 0 || !made.said.includes(words)) {
    fail(`${what}: ${made.status === 0 ? 'it was taken' : made.said}`);
  }
}
// A shader of many functions: none of them is given a name that is
// WGSL's own word. The thirty-third was f32 once, and a browser took
// it for a function that returns itself.
writeFileSync('out/shade-many.schwa',
              `(module (out shade-many) (import (ggg base)))
               (func (one) -> i32 1)
               (expose "one" one)
               (func (step0 [x f32]) -> f32 (+ x 1.0))
               ${Array.from({ length: 36 }, (_, k) =>
                 `(func (step${k + 1} [x f32]) -> f32 (+ (step${k} x) 1.0))`)
                 .join('\n')}
               (func (shade) -> f32 (step36 0.5))${stages}\n`);
made = build('out/shade-many.schwa', 'out/shade-many.wasm', 'wgsl');
if (made.status !== 0) fail(`a shader of many functions: ${made.said}`);
{
  const many = shaderOf('out/shade-many.wasm').text;
  const names = [...many.matchAll(/^fn (\w+)\(/gm)].map((m) => m[1]);
  if (names.length < 38) fail(`a shader of many functions has ${names.length}`);
  const own = names.filter((n) => /^(f16|f32|i32|u32|bool|vs|fs|cs)$/.test(n)
                                  && !/^(vs|fs|cs)$/.test(n));
  if (own.length) fail(`a function is named ${own[0]}, which is WGSL's word`);
}

console.log(`a module's shaders are written of its functions, which run `
            + `on the CPU too; and ${cases.length} things that a GPU can't `
            + `do, or can, are told apart`);
