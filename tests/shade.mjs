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
// a name that is given one value is that value, and a parameter that
// nothing sets is the parameter: neither is a variable in the text.
// One that is set again is: a sum, and the number that a for counts.
const written = (name) => {
  const from = text.indexOf(`\n// ${name}\n`);
  const to = text.indexOf('\n// ', from + 1);
  return text.slice(from, to < 0 ? text.length : to);
};
const color = written('color'), sum = written('sum-to');
if (/^var l\d/m.test(color) || !color.includes('let t1 = p0.xy;\n')
    || !color.includes(' * 0.5;\n')) {
  fail(`color's names of one value are not its values:\n${color}`);
}
if (/^var l0/m.test(sum) || !sum.includes('var l1: f32;\nvar l2: i32;\n')
    || !sum.includes('let t1 = l2 < p0;\n') || !sum.includes('l1 = t3;\n')) {
  fail(`sum-to's variables are not the two that are set again:\n${sum}`);
}
// and several forms that are one value are their code alone: a block
// is written only where something jumps to it
if (/^\{$/m.test(text)) fail(`a block that nothing jumps to:\n${text}`);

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
const WAITS = `(shader-memory far i32)
    (shader-memory shared i32 64 group)
    (shader-memory rules i32 16 uniform)
    (shader-memory limits i32)
    (shader-func (wait) "workgroupBarrier")
    (shader-func (word [at (@ i32)]) -> i32 "workgroupUniformLoad")`;
// and of an index
const INDEXED = `(shader-memory far)
    (shader-memory rules (uniform 16))
    (layout bird [x f32] [y f32] [kind i32])
    (layout fish [x f32])`;
// what the cases of a place in a shader's memory have besides their own
const PLACED = `(layout bird [x f32] [y f32] [kind i32])
    (layout fish [x f32])
    (layout hawk [aim f32] [timer i32])
    (layout scene [count i32] [hawks hawk 4] [marks u8 4])
    (shader-memory far i32)
    (shader-memory flock bird)
    (shader-memory next bird)
    (shader-memory rules i32 16 uniform)
    (shader-memory eight i32 8 own)
    (shader-memory dots u8)
    (shader-memory seen scene 1)`;
const placed = (body) => `${PLACED}
    (func (cell [x i32] [y i32]) ${body})
    (shader counted cell)`;
const cases = [
  // a fragment function writes memories, atomically too; a vertex
  // function reads them, and a GPU has it write none
  ['a fragment function writes a memory, atomically', null,
   `(shader-memory marks i32)
    (func (shade) -> f32 (f32 (i32.atomic.rmw.add marks 1)))${stages}`,
   'atomicAdd(&m0['],
  ['a vertex function writes none', 'a memory that its shader writes',
   `(shader-memory marks i32)
    (func (shade) -> f32 (f32 (i32.atomic.rmw.add marks 1)))
    (func (corner [c i32] [which i32]) -> f32x4 (f32x4 (shade)))
    (func (pixel [at f32x4]) -> f32x4 (* at (shade)))
    (shader drawn corner pixel)`],
  ['the module\'s own memory is not a shader\'s',
   'no memory but a shader\'s',
   `(buffer room i32 4)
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
   `(shader-memory far i32)
    (func (near) -> i32 (i32.load far))
    (expose "near" near)`],
  ['nor is what calls a function that goes to one',
   'nearer is exposed to the host, and is shader-only',
   `(shader-memory far i32)
    (func (near) -> i32 (i32.load far))
    (func (nearer) -> i32 (+ 1 (near)))
    (expose "nearer" nearer)`],
  // the value of a function that is shader-only is taken by the
  // module's code, which hands it to a shader: it is in the choice
  ['a function that is shader-only has a value', null,
   `(shader-memory far i32)
    (signature (tint-of [x f32]) -> f32)
    (func (deep [x f32]) -> f32 (+ x (f32.load ((@ f32 far) far))))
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
    (func (shade) -> f32 (f32.load ((@ f32 far) 0)))${stages}`],
  ['a GPU has the functions that it has', 'a GPU has no function',
   `(shader-func (wobble [x f32]) -> f32)
    (func (shade) -> f32 (wobble 0.5))${stages}`],
  ['and a module\'s own code has none of them', 'is exposed to the host',
   `(shader-func (gpu-sin [x f32]) -> f32 "sin")
    (func (near) -> f32 (gpu-sin 0.5))
    (expose "near" near)`],
  // one that computes may take four numbers that its run is given
  ['a run is given four numbers', null,
   `(shader-memory far i32)
    (func (cell [x i32] [y i32] [with f32x4])
      (f32.store ((@ f32 far) (+ far x)) (lane with 3)))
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
  // a loop that asks first, written by hand as a block around a loop
  // that leaves it, is the one loop: no for or while is that now
  ['a block that is all one loop is the loop', null,
   `(func (shade) -> f32
      (let ([n 0] [sum 0.0])
        (block out
          (loop top
            (br_if out (>= n 3))
            (set! sum (+ sum 0.25))
            (inc! n)
            (br top)))
        sum))${stages}`,
   'l1 = 0.0;\nloop {\nlet t1 = l0 >= i32(3);\nif t1 {\nbreak;\n}\n'],
  // a memory of the shader's host is written through a layout's field,
  // of a place there
  ['a layout\'s field is of a record in a memory', null,
   `(layout spot [x f32] [y f32])
    (shader-memory far spot)
    (func (cell [x i32] [y i32])
      (set! (spot.y (+ far x)) (spot.x far)))
    (shader counted cell)`, '//! memory 0 far writes'],
  // ---- what a GPU has of its own, by name, and where
  ['a GPU\'s function of vectors is called as it is', null,
   `(shader-func (gpu-dot [a v128] [b v128]) -> f32 "dot")
    (shader-func (gpu-unit [v v128]) -> v128 "normalize")
    (func (shade) -> f32
      (let ([v (f32x3 1.0 2.0 3.0)])
        (gpu-dot v (f32x3 (gpu-unit v)))))${stages}`, 'normalize(t1)'],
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
  ['a GPU\'s function of a word takes its place, and of a memory its name',
   null,
   `(shader-memory marks i32)
    (shader-func (most [at (@ i32)] [x i32]) -> i32 "atomicMax")
    (shader-func (words) -> i32 "arrayLength")
    (func (cell [x i32] [y i32])
      (drop (most (+ marks y) (+ x (words marks)))))
    (shader counted cell)`, 'atomicMax(&m0[u32(p1)], '],
  ['and the place is of what the function says', 'wants (@ i32), has (@ f32)',
   `(shader-memory floats f32)
    (shader-func (most [at (@ i32)] [x i32]) -> i32 "atomicMax")
    (func (cell [x i32] [y i32]) (drop (most (+ floats y) x)))
    (shader counted cell)`],
  ['and in a shader\'s memory', 'wants (@ i32), has (@ i32 near)',
   `(memory near 1)
    (shader-func (most [at (@ i32)] [x i32]) -> i32 "atomicMax")
    (func (cell [x i32] [y i32]) (drop (most ((@ i32 near) 8) x)))
    (shader counted cell)`],
  ['a memory\'s name and an address are not taken for it',
   'takes 2, and is given more',
   `(shader-memory marks i32)
    (shader-func (most [at (@ i32)] [x i32]) -> i32 "atomicMax")
    (func (cell [x i32] [y i32]) (drop (most marks 0 x)))
    (shader counted cell)`],
  ['and one that says no place is refused where it is written',
   'goes to a memory, which its first operand says',
   `(shader-func (most [at i32] [x i32]) -> i32 "atomicMax")
    (func (cell [x i32] [y i32]) (drop (most 0 x)))
    (shader counted cell)`],
  // ---- memories that are kept otherwise than as a buffer
  ['a run has words of its own', null,
   `(shader-memory far i32)
    (shader-memory room i32 8 own)
    (func (cell [x i32] [y i32])
      (i32.store (+ room 1) x)
      (i32.store far (i32.load (+ room 1))))
    (shader counted cell)`, 'var<private> m0: array<u32, 8>;'],
  ['a group shares some, and its cells wait', null,
   `(shader-memory far i32)
    (shader-memory shared i32 64 group)
    (shader-func (wait) "workgroupBarrier")
    (func (cell [x i32] [y i32])
      (i32.store shared x)
      (wait)
      (i32.store far (i32.load shared)))
    (shader counted cell (group 16 4))`, '@workgroup_size(16, 4)'],
  ['a group is of a shader that computes', 'a memory that a group shares',
   `(shader-memory shared i32 64 group)
    (func (shade) -> f32 (f32.load ((@ f32 shared) shared)))${stages}`],
  ['a memory that is uniform is only read', 'only reads a memory',
   `(shader-memory rules i32 16 uniform)
    (func (cell [x i32] [y i32]) (i32.store rules x))
    (shader counted cell)`],
  ['and is words by fours', null,
   `(shader-memory far i32)
    (shader-memory rules i32 16 uniform)
    (func (cell [x i32] [y i32]) (i32.store far (i32.load (+ rules 2))))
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
   `(shader-memory far i32)
    (shader-texture sky cube layers)
    (shader-texture ids u32)
    (shader-func (level [at v128] [layer i32] [l f32]) -> f32x4
      "textureSampleLevel")
    (shader-func (texel [at i32x2] [l i32]) -> i32x4 "textureLoad")
    (func (cell [x i32] [y i32])
      (i32.store far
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
   `(shader-memory far i32)
    (func (cell [x i32] [y i32] [z i32]) (i32.store far (+ x y z)))
    (shader counted cell (group 4 4 4))`, '|| at.z >= grid[2]'],
  ['a group is deep only where the grid is', 'takes a cell of two ways',
   `(shader-memory far i32)
    (func (cell [x i32] [y i32]) (i32.store far x))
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
   `(shader-memory far i32)
    (shader-func (sum [x i32]) -> i32 "subgroupAdd")
    (shader-func (first?) -> i32 "subgroupElect")
    (func (cell [x i32] [y i32])
      (when (first?) (i32.store far (sum x))))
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
      (when (> (i32.load far) 3) (wait))
      (i32.store (+ far 1) x))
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
        (i32.store shared 1)
        (for (i 0 2) (wait))
        (when (> (i32.load rules) 3) (wait))
        (when (> (i32.load limits) 3) (wait))
        (set! n 3)
        (for (i 0 n) (wait))
        (for (i 0 (word shared)) (wait))
        (i32.store far (+ n (i32.load shared)))))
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
  // ---- an index: the number of a word, or of a record, and no address
  ['a word is written by its index, with no address made', null,
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (i32.store far ((nth i32) x) (i32.load far (+ ((nth i32) y) 1))))
    (shader counted cell)`, 'm0[u32(p0)] = bitcast<u32>('],
  ['a field of a record by the record\'s index', null,
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (f32.store far 0 (bird.y far ((nth bird) x))))
    (shader counted cell)`, 'bitcast<f32>(m0[u32(p0) * 3u + 1u])'],
  ['an index that is written out is a place that is', null,
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (i32.store far ((nth i32) 3) x))
    (shader counted cell)`, 'm0[3u] = bitcast<u32>('],
  ['and of a memory that is uniform, which four and which of them', null,
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (i32.store far 0 (i32.load rules ((nth i32) 6))))
    (shader counted cell)`, 'bitcast<i32>(m0[1][2])'],
  ['an index goes through a function, and comes back one', null,
   `${INDEXED}
    (func (after [p (nth bird)]) -> (nth bird) (+ p 1))
    (func (cell [x i32] [y i32])
      (let ([p (after ((nth bird) x))])
        (set! (bird.kind far p) (- p (after p)))))
    (shader counted cell)`, 'fn f_1(p0: i32) -> i32 {'],
  ['an index by a name that its type was given', null,
   `${INDEXED}
    (alias word (nth i32))
    (func (cell [x i32] [y i32]) (i32.store far (word y) 1))
    (shader counted cell)`, 'm0[u32(p1)] = bitcast<u32>('],
  ['a byte is read by an index of bytes, which is its address', null,
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (i32.store far 0 (i32.load8_u far ((nth u8) x))))
    (shader counted cell)`, ' & 3u) * 8u)) & 255u)'],
  // ---- a place: where a thing is in a memory that says what it holds.
  // Its name is the place of the first, and no memory is named where a
  // place is read
  ['a word is written at its place, with no address made', null,
   placed('(i32.store (+ far x) (i32.load (+ far y 1)))'),
   'm0[u32(p0)] = bitcast<u32>('],
  ['a field of a record at the record\'s place', null,
   placed('(i32.store far (i32 (bird.y (+ flock x))))'),
   'bitcast<f32>(m0[u32(t1) + 1u])'],
  ['a place that is written out is a word that is', null,
   placed('(i32.store (+ far 3) x)'), 'm0[3u] = bitcast<u32>('],
  ['and of a memory that is uniform, which four and which of them', null,
   placed('(i32.store far (i32.load (+ rules 6)))'),
   'bitcast<i32>(m0[1][2])'],
  ['a place goes through a function, and comes back one', null,
   `${PLACED}
    (func (after [p (@ bird flock)]) -> (@ bird flock) (+ p 1))
    (func (cell [x i32] [y i32])
      (let ([p (after (+ flock x))])
        (set! (bird.kind p) (- p (after p)))))
    (shader counted cell)`, 'fn f_1(p0: i32) -> i32 {'],
  ['a place by a name that its type was given', null,
   `${PLACED}
    (alias a-word (@ i32 far))
    (func (word-of [k i32]) -> a-word (+ far k))
    (func (cell [x i32] [y i32]) (i32.store (word-of y) 1))
    (shader counted cell)`, 'm0[u32(t1)] = bitcast<u32>('],
  ['a byte is read at a place of bytes', null,
   placed('(i32.store far (^ (+ dots x)))'), ' & 3u) * 8u)) & 255u)'],
  ['a part of a record is a place in the record\'s memory', null,
   placed('(i32.store far (hawk.timer (+ (scene.hawks seen) x)))'),
   'bitcast<i32>(m0[u32(t2) + 1u])'],
  ['what a place holds is read and written by its type', null,
   placed('(set! (^ (+ far x)) (^ (+ far y)))'),
   'm0[u32(p0)] = bitcast<u32>(t1)'],
  ['a place there is said to be of another thing there', null,
   placed('(f32.store ((@ f32 far) (+ far x)) 0.5)'),
   'm0[u32(p0)] = bitcast<u32>(0.5)'],
  ['a thing of one memory is written to another, by one number', null,
   placed('(set! (bird.x (+ next x)) (bird.x (+ flock x)))'),
   'm1[u32(t1)] = bitcast<u32>(t3)'],
  ['a memory of a run\'s own, which says how many it holds', null,
   placed('(i32.store (+ eight 7) (i32.load eight))'),
   'm0[7u] = bitcast<u32>(t1)'],
  ['a place there is made of no number',
   'a place in a shader\'s memory is made of the memory\'s name',
   placed('(i32.store ((@ i32 far) x) 1)')],
  ['a place is not multiplied', '*: (@ i32 far) is a place',
   placed('(i32.store (* (+ far x) 2) 1)')],
  ['it has no address', 'which has no addresses',
   placed('(i32.store far (i32 (+ far x)))')],
  ['it is no test', '(@ i32 far) is always a place, and is no test',
   placed('(when (+ far x) (i32.store far 1))')],
  ['nor a number to store', 'i32.store wants i32, has (@ i32 far)',
   placed('(i32.store far (+ far x))')],
  ['a place in one memory is none in another',
   'get wants (@ bird flock), has (@ bird next)',
   `${PLACED}
    (func (get [p (@ bird flock)]) -> f32 (bird.x p))
    (func (cell [x i32] [y i32])
      (f32.store ((@ f32 far) far) (get (+ next x))))
    (shader counted cell)`],
  ['a field is of its own layout\'s record there',
   'bird.x is of a record of bird, and is given (@ fish flock)',
   placed('(i32.store far (i32 (bird.x ((@ fish flock) (+ flock x)))))')],
  ['a load is of what the place is of',
   'f32.load takes (@ f32), and is given (@ i32 far)',
   placed('(i32.store far (i32 (f32.load (+ far x))))')],
  ['a place that is written out is within what the memory holds',
   'this is past the end of eight, which holds 8',
   placed('(i32.store (+ eight 9) 1)')],
  ['and nothing is at the place after its last',
   'the place after the last of eight, which holds 8',
   placed('(i32.store (+ eight 8) 1)')],
  ['a number written out is no index', 'a number written out is no index',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (let ([p (nth i32) 3]) (i32.store far p 1)))
    (shader counted cell)`],
  ['an index is not multiplied', '*: (nth i32) is an index',
   `${INDEXED}
    (func (cell [x i32] [y i32]) (i32.store far (* ((nth i32) x) 2) 1))
    (shader counted cell)`],
  ['nor two of them added', '+: (nth i32) is an index',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (i32.store far (+ ((nth i32) x) ((nth i32) y)) 1))
    (shader counted cell)`],
  ['nor compared with a number', 'compared with another of its type',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (when (< ((nth i32) x) 3) (i32.store far 0 1)))
    (shader counted cell)`],
  ['nor with an index of another type', '<: (nth i32) is an index',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (when (< ((nth i32) x) ((nth f32) y)) (i32.store far 0 1)))
    (shader counted cell)`],
  ['it is no test', 'test wants i32, has (nth i32)',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (when ((nth i32) x) (i32.store far 0 1)))
    (shader counted cell)`],
  ['nor a number to store', 'i32.store wants i32, has (nth i32)',
   `${INDEXED}
    (func (cell [x i32] [y i32]) (i32.store far 0 ((nth i32) x)))
    (shader counted cell)`],
  ['a field is of its own layout\'s records',
   'bird.x is of a record of bird, and is given (nth fish)',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (f32.store far 0 (bird.x far ((nth fish) x))))
    (shader counted cell)`],
  ['a function that takes an index is given one',
   'get wants (nth bird), has i32',
   `${INDEXED}
    (func (get [p (nth bird)]) -> f32 (bird.x far p))
    (func (cell [x i32] [y i32]) (f32.store far 0 (get x)))
    (shader counted cell)`],
  ['an index is of what has a size', '(nth f32x3): an index is of',
   `${INDEXED}
    (func (cell [x i32] [y i32]) (i32.store far ((nth f32x3) x) 1))
    (shader counted cell)`],
  ['the module\'s own memory is gone to by addresses',
   'which a shader\'s memory is gone to by',
   `(func (peek [p (nth i32)]) -> i32 (i32.load p))
    (func (asked) -> i32 (peek ((nth i32) 2)))
    (expose "asked" asked)`],
  ['and an index is no address', 'is an index, and no address in bytes',
   `(func (peek [p (nth i32)]) -> i32 (place-of (i32.load p)))
    (func (asked) -> i32 (peek ((nth i32) 2)))
    (expose "asked" asked)`],
  ['a variable of the module\'s is no index', 'of the module\'s is no index',
   `(var cursor (nth i32) ((nth i32) 0))`],
  ['a place that is written out is within a memory of a known size',
   'rules is 16 words, and the word 16 is none of them',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (i32.store far 0 (i32.load rules ((nth i32) 16))))
    (shader counted cell)`],
  ['and so is the last word of a vector, and an address',
   'rules is 16 words, and the word 17 is none of them',
   `${INDEXED}
    (func (cell [x i32] [y i32])
      (f32.store far 0 (lane (f32x4.load rules 56) 0)))
    (shader counted cell)`],
  ['nth is a name like any other where a library defines it', null,
   `${INDEXED}
    (func (nth [x i32]) -> i32 (+ x 4))
    (func (cell [x i32] [y i32])
      (let ([a (nth x)]) (i32.store far a 1)))
    (shader counted cell)`, '>> 2u] = bitcast<u32>('],
];
for (const [what, words, source, has] of cases) {
  writeFileSync('out/shade-case.schwa',
                `(module (out shade-case) (strict) (import (ggg base)))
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
// a memory that is gone to by indexes alone has no address made for
// it, and no shift
writeFileSync('out/shade-case.schwa',
              `(module (out shade-case) (strict) (import (ggg base)))
               ${INDEXED}
               (func (cell [x i32] [y i32])
                 (let ([p ((nth bird) (+ x (* y 8)))])
                   (set! (bird.x far p)
                         (+ (bird.y far (+ p 1))
                            (f32.load rules ((nth f32) (bit-and x 15)))))
                   (set! (bird.kind far p) (- (+ p 2) p))))
               (shader counted cell)
               (func (one) -> i32 counted)
               (expose "one" one)\n`);
made = build('out/shade-case.schwa', 'out/shade-case.wasm', 'wgsl');
if (made.status !== 0) fail(`a shader of indexes: ${made.said}`);
{
  const { text } = shaderOf('out/shade-case.wasm');
  for (const part of ['m0[u32(t2) * 3u] = bitcast<u32>(',
                      'm0[u32(t3) * 3u + 1u]', '* 3u + 2u] = ']) {
    if (!text.includes(part)) {
      fail(`a shader of indexes has no ${part}:\n${text}`);
    }
  }
  if (/m0\[t\d+ >> 2u\]/.test(text) || /let t\d+ = u32\(/.test(text)) {
    fail(`a shader of indexes makes an address:\n${text}`);
  }
}

// A shader of many functions: none of them is given a name that is
// WGSL's own word. The thirty-third was f32 once, and a browser took
// it for a function that returns itself.
writeFileSync('out/shade-many.schwa',
              `(module (out shade-many) (strict) (import (ggg base)))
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
