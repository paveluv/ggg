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
  'switch ', 'case 1: {', 'case 2: {', '// warm', '// cool',
  // a memory is read a word at a time, and written
  'bitcast<f32>(m0[', '] = bitcast<u32>(',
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
if (x.shaders() !== 1) fail(`the shaders are numbered ${x.shaders()}`);
if (x.tints() !== 12) fail(`the functions' values are ${x.tints()}`);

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
const cases = [
  ['the module\'s own memory is not a shader\'s',
   'no memory but what its host gives',
   `(buffer room 16)
    (func (shade) -> f32 (f32 (i32.load room)))${stages}`],
  ['a global is not read', 'global.get is not for a shader',
   `(var level f32 0.5)
    (func (shade) -> f32 level)${stages}`],
  ['a number of 64 bits is none of a shader\'s', 'is not for a shader',
   `(func (wide [x f32]) -> i64 (i64 x))
    (func (shade) -> f32 (f32 (wide 1.5)))${stages}`],
  ['the host of the module is not the shader\'s', 'has no host but its own',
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
   'which only a shader\'s code goes to',
   `(host-memory far 1 "shader" "far")
    (func (near) -> i32 (i32.load far 0))
    (expose "near" near)`],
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
   `(host-memory far 1 "shader" "far")
    (layout spot [x f32] [y f32])
    (func (cell [x i32] [y i32])
      (set! (spot.y far (* x (size-of spot))) (spot.x far 0)))
    (shader counted cell)`, '//! memory 0 far writes'],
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
console.log(`a module's shaders are written of its functions, which run `
            + `on the CPU too; and ${cases.length} things that a GPU can't `
            + `do, or can, are told apart`);
