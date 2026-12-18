// tests/msl.mjs - a module's shaders in MSL, Metal's language, as the
// compiler in schwa writes them (schwa/msl.schwa):
//
//   node tests/msl.mjs
//
// It holds every shader of the tree that is of some size to its
// section "msl" being as its host reads it: the same lines for the
// host as its WGSL has, and then a text that has the functions of its
// stages. On a Mac, Metal itself is asked (tests/metal.m): it takes
// each of them, and it runs those of the tests that compute, whose
// cells say what the page's say in a browser (tests/shade.html), the
// same functions on the CPU and on the GPU among them.
//
// Whether a GPU draws with them what it is to is tests/programs.sh's
// to say, where there is a screen and the host on Metal is built.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const fail = (why) => {
  console.log(`FAIL ${why}`);
  process.exit(1);
};
const run = (command, args, options = {}) =>
  spawnSync(command, args, { encoding: 'utf8', ...options });
const build = (file, out, ...words) => {
  const made = run(process.execPath,
    ['tools/run.mjs', 'out/schwac.wasm', file, out, ...words]);
  return { status: made.status, said: made.stdout + made.stderr };
};
const section = (file, name) => {
  const module = new WebAssembly.Module(readFileSync(file));
  const [found] = WebAssembly.Module.customSections(module, name);
  return found && Buffer.from(found);
};

mkdirSync('out/msl-test', { recursive: true });

// ---- the language, as a module is built for it

let made = build('tests/shade.schwa', 'out/msl-test/one.wasm', 'wasm+msl');
if (made.status !== 0 || section('out/msl-test/one.wasm', 'wgsl')
    || !section('out/msl-test/one.wasm', 'msl')) {
  fail(`a module built for wasm+msl has its shaders in MSL alone: ${
    made.said}`);
}
writeFileSync('out/built-msl.schwa', `
(module (out built-msl)
  (import (ggg base)))
(func (built) -> i32
  (+ (if (built-for? msl) 10 0) (if (built-for? wgsl) 1 0)))
(expose "built" built)
`);
for (const [words, wants] of [[[], 0], [['msl'], 10], [['wgsl+msl'], 11]]) {
  made = build('out/built-msl.schwa', 'out/msl-test/built.wasm', ...words);
  if (made.status !== 0) fail(`(built-for? msl): ${made.said}`);
  const module = new WebAssembly.Module(
    readFileSync('out/msl-test/built.wasm'));
  const imports = {};
  for (const { module: from, name, kind } of
    WebAssembly.Module.imports(module)) {
    if (kind === 'function') (imports[from] ??= {})[name] = () => 0;
  }
  const { exports } = new WebAssembly.Instance(module, imports);
  if (exports.built() !== wants) {
    fail(`(built-for? msl) of a module built for "${words.join(' ')}" says ${
      exports.built()}, and was to say ${wants}`);
  }
}

// ---- every shader, as MSL

// Metal's own word on them, where there is Metal: by a tool of a file
// of Objective-C, built here.
const mac = process.platform === 'darwin';
const tool = 'out/msl-test/metal';
if (mac) {
  const built = run('cc', ['-fobjc-arc', '-O1', 'tests/metal.m',
    '-framework', 'Metal', '-framework', 'Foundation', '-framework',
    'CoreGraphics', '-o', tool]);
  if (built.status !== 0) fail(`tests/metal.m is not built: ${built.stderr}`);
}

const shaders = {};                     // a shader's file, by its name
let count = 0, bytesMsl = 0, bytesWgsl = 0;
const files = [];
for (const file of ['tests/shade.schwa', 'tests/gpu.schwa',
  'tests/twin.schwa', 'tests/pictures.schwa', 'tests/meshes.schwa',
  'tests/solid.schwa', 'tests/back.schwa', 'tests/images.schwa',
  'apps/starlings.schwa', 'apps/sand.schwa', 'apps/demos.schwa']) {
  const name = file.replace(/.*\/|\.schwa$/g, '');
  const out = `out/msl-test/${name}.wasm`;
  made = build(file, out, 'wgsl+msl');
  if (made.status !== 0) fail(`${file} for wgsl+msl: ${made.said}`);
  const wgsl = section(out, 'wgsl').toString().split(/^(?=\/\/! shader )/m);
  const msl = section(out, 'msl').toString().split(/^(?=\/\/! shader )/m);
  if (msl.length !== wgsl.length) {
    fail(`${name}: ${msl.length} shaders in MSL, ${wgsl.length} in WGSL`);
  }
  msl.forEach((text, k) => {
    const where = `${name}, shader ${k}`;
    // the lines for its host are the WGSL's own
    const lines = (of) => of.split('\n').filter((l) => l.startsWith('//! '))
      .join('\n');
    if (lines(text) !== lines(wgsl[k])) {
      fail(`${where}: the lines for its host are not its WGSL's:\n${
        lines(text)}\n${lines(wgsl[k])}`);
    }
    // its stages: two of one that draws, and one of one that computes
    const draws = / draws$/.test(text.split('\n')[0]);
    const stages = draws ? ['vertex ', 'fragment '] : ['kernel void cs('];
    for (const stage of stages) {
      if (!text.includes(`\n${stage}`)) fail(`${where}: no "${stage}" in it`);
    }
    if (!text.includes('#include <metal_stdlib>')) {
      fail(`${where}: it does not begin as MSL does`);
    }
    const path = `out/msl-test/${name}-${k}.metal`;
    writeFileSync(path, text);
    files.push(path);
    shaders[`${name}/${text.split('\n')[0].split(' ')[3]}`] = path;
    count++;
    bytesMsl += text.length;
    bytesWgsl += wgsl[k].length;
  });
}
// a text of the same code: no more than half as long again
if (bytesMsl > bytesWgsl * 1.5) {
  fail(`the shaders are ${bytesMsl} bytes in MSL, and ${bytesWgsl} in WGSL`);
}

if (!mac) {
  console.log(`${count} shaders are written in MSL, ${bytesMsl} bytes for `
    + `${bytesWgsl} of WGSL, each with the lines for its host that its WGSL `
    + 'has; Metal was not asked, which only a Mac has');
  process.exit(0);
}

const taken = run(tool, files);
if (taken.status !== 0) {
  fail(`Metal takes not every shader:\n${
    taken.stdout.split('\n').filter((l) => !l.startsWith('ok ')).slice(0, 12)
      .join('\n')}${taken.stderr}`);
}

// ---- those that compute, run

// Runs a shader of a test's for each cell of a grid, with buffers by
// the names of its memories, and returns the words read back: a list
// for each buffer asked.
const compute = (shader, across, down, deep, memories, reads, numbers) => {
  const args = ['--run', shaders[shader], across, down, deep];
  if (numbers) args.push('--with', numbers.join(','));
  for (const [name, words] of Object.entries(memories)) {
    args.push(`${name}=${typeof words === 'number' ? `#${words}` : words}`);
  }
  args.push('--read');
  for (const [name, words] of Object.entries(reads)) args.push(name, words);
  const ran = run(tool, args.map(String), { maxBuffer: 1 << 28 });
  if (ran.status !== 0) {
    fail(`${shader} is not run: ${ran.stdout}${ran.stderr}`);
  }
  return ran.stdout.trim().split('\n')
    .map((line) => Int32Array.from(line.split(' '), Number));
};
const near = (a, b) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));
const table = [5, 7, 11, 13, 17, 19, 23, 29];

// a grid of 16 by 4 cells, each a word of "counts"
for (const [shader, wants] of [['shade/counting', (x, y) => x + 2 * y],
  ['shade/summing', (x) => x * (x - 1) / 2 + 7]]) {
  const [words] = compute(shader, 16, 4, 1, { counts: 64 }, { counts: 64 },
    [0, 0, 7, 0]);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      if (words[x + 16 * y] !== wants(x, y)) {
        fail(`${shader}: the cell ${x}, ${y} is ${words[x + 16 * y]}, not ${
          wants(x, y)}`);
      }
    }
  }
}
// one whose cells all add to the same words, atomically
{
  const [words] = compute('shade/tallying', 16, 4, 1, { tallies: 64 },
    { tallies: 5 });
  if (words.join(' ') !== '16 16 16 16 15') {
    fail(`shade/tallying: the tallies are ${words.join(' ')}`);
  }
}
// every check of tests/twin.schwa for every sample: what the GPU
// wrote, and what the module's own code returns for the same
{
  const { exports: x } = new WebAssembly.Instance(
    new WebAssembly.Module(readFileSync('out/msl-test/twin.wasm')), {});
  const sizes = x.sizes();
  const wholes = Math.floor(sizes / 10000);
  const floats = Math.floor(sizes / 100) % 100;
  const samples = sizes % 100;
  const across = wholes + floats;
  const [got] = compute('twin/twinning', across, samples, 1,
    { results: across * samples }, { results: across * samples });
  const asFloats = new Float32Array(got.buffer);
  for (let k = 0; k < across; k++) {
    for (let y = 0; y < samples; y++) {
      const at = k + y * across;
      if (k < wholes) {
        if (got[at] !== x.whole(k, y)) {
          fail(`twin: whole ${k} of sample ${y} is ${got[at]} on the GPU, ${
            x.whole(k, y)} on the CPU`);
        }
      } else {
        const gpu = asFloats[at], cpu = x.float(k - wholes, y);
        if (!near(gpu, cpu) && !(Number.isNaN(gpu) && Number.isNaN(cpu))) {
          fail(`twin: float ${k - wholes} of sample ${y} is ${gpu} on the `
            + `GPU, ${cpu} on the CPU`);
        }
      }
    }
  }
}
// a byte and two of a word, written and read, with a sign and without
{
  const [words] = compute('gpu/bytes', 16, 1, 1, { out: 256 }, { out: 64 });
  for (let x = 0; x < 16; x++) {
    const byte = x - 8, two = x * 1000 - 7000;
    const want = [((byte & 255) << 8) | ((two & 65535) << 16), byte, two,
      (byte & 255) + ((two & 65535) << 8)].map((w) => w | 0);
    const k = want.findIndex((w, at) => words[x * 4 + at] !== w);
    if (k >= 0) {
      fail(`gpu/bytes: the word ${k} of the cell ${x} is ${
        words[x * 4 + k]}, not ${want[k]}`);
    }
  }
}
// eight numbers sorted in words that a run has to itself
{
  const [words] = compute('gpu/roomy', 16, 1, 1, { out: 256 }, { out: 32 });
  for (let x = 0; x < 16; x++) {
    const sorted = Array.from(
      { length: 8 }, (_, i) => ((x + 3) * (i * 7 + 5)) & 63,
    ).sort((a, b) => a - b);
    const want = [sorted[3] + 100 * sorted[7], x + 100 + 7000 + 1600000];
    const k = want.findIndex((w, at) => words[x * 2 + at] !== w);
    if (k >= 0) {
      fail(`gpu/roomy: the word ${k} of the cell ${x} is ${
        words[x * 2 + k]}, not ${want[k]}`);
    }
  }
}
// a buffer of a size that is only read, and how many words each is,
// which this language has its host say
{
  const [words] = compute('gpu/tabled', 16, 1, 1, { out: 256, table },
    { out: 16 });
  for (let x = 0; x < 16; x++) {
    const want = 3 * table[x & 7] + 8000 + 25600000;
    if (words[x] !== want) {
      fail(`gpu/tabled: the cell ${x} is ${words[x]}, not ${want}`);
    }
  }
}
// memories gone to by places, of their words and of records
{
  const [words, sums] = compute('gpu/reached', 16, 1, 1,
    { out: 256, table, tally: 16 }, { out: 128, tally: 4 });
  const floats = new Float32Array(words.buffer);
  for (let x = 0; x < 16; x++) {
    const a = 100 * table[x & 7] + 3;
    const want = [a, 0, a + 1, (x + 200) & 255, x, x + 1,
      Math.trunc(0.5 * x), (x + 200) & 255];
    const k = want.findIndex((w, at) => at !== 1 && words[x * 8 + at] !== w);
    if (k >= 0) {
      fail(`gpu/reached: the word ${k} of the record ${x} is ${
        words[x * 8 + k]}, not ${want[k]}`);
    }
    if (floats[x * 8 + 1] !== 0.5 * x) {
      fail(`gpu/reached: the float of the record ${x} is ${
        floats[x * 8 + 1]}`);
    }
  }
  for (let k = 0; k < 4; k++) {
    if (sums[k] !== 28 + 4 * k) {
      fail(`gpu/reached: the tally ${k} is ${sums[k]}, not ${28 + 4 * k}`);
    }
  }
}
// cells in groups of four by four, which share a memory and wait
{
  const [words] = compute('gpu/grouped', 8, 8, 1, { out: 256 }, { out: 64 });
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const gx = x & ~3, gy = y & ~3;
      let sum = 0;
      for (let j = 0; j < 4; j++) {
        for (let i = 0; i < 4; i++) sum += gx + i + 10 * (gy + j);
      }
      const want = sum + 160000 + 1000000 * (gx + 10 * gy);
      if (words[x + 8 * y] !== want) {
        fail(`gpu/grouped: the cell ${x}, ${y} is ${words[x + 8 * y]}, not ${
          want}`);
      }
    }
  }
}
// waits that every cell of a group comes to: each cell then has what
// all sixteen of its group wrote
{
  const [words] = compute('gpu/patient', 8, 8, 1,
    { out: 256, limits: [5, 0, 0, 0], table }, { out: 64 });
  const k = words.findIndex((w) => w !== 16);
  if (k >= 0) fail(`gpu/patient: the cell ${k} is ${words[k]}, not 16`);
}
// a grid of three ways, in groups of two each way
{
  const [words] = compute('gpu/deeply', 4, 4, 4, { out: 256 }, { out: 64 });
  for (let k = 0; k < 64; k++) {
    const want = (k & 3) + 10 * ((k >> 2) & 3) + 100 * (k >> 4);
    if (words[k] !== want) {
      fail(`gpu/deeply: the cell ${k} is ${words[k]}, not ${want}`);
    }
  }
}
// what the cells that the GPU runs side by side have together
{
  const [words] = compute('gpu/together', 8, 8, 1, { out: 256 }, { out: 64 });
  for (let k = 0; k < 64; k++) {
    const count = words[k] % 1000, size = Math.floor(words[k] / 1000);
    if (!(count >= 1 && count <= size && size >= 4 && size <= 128
          && (size & (size - 1)) === 0)) {
      fail(`gpu/together: the cell ${k} says ${count} of a subgroup of ${
        size}`);
    }
  }
}
// what a cell is told of its place, the groups that are run among it,
// which this language has its host say
{
  const [words] = compute('gpu/placed', 16, 8, 1, { out: 16 * 8 * 4 },
    { out: 16 * 8 * 4 });
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 16; x++) {
      const want = [x + 100 * y,
        (x & 7) + 100 * (y & 7) + 10000 * ((x & 7) + 8 * (y & 7)),
        (x >> 3) + 100 * (y >> 3), 2 + 100 + 10000];
      const at = (x + 16 * y) * 4;
      const k = want.findIndex((w, i) => words[at + i] !== w);
      if (k >= 0) {
        fail(`gpu/placed: the word ${k} of the cell ${x}, ${y} is ${
          words[at + k]}, not ${want[k]}`);
      }
    }
  }
}
// the GPU's own functions, against the same of JavaScript's
{
  const [words] = compute('gpu/owned', 32, 4, 1, { out: 128 }, { out: 128 });
  const got = new Float32Array(words.buffer);
  const fract = (v) => v - Math.floor(v);
  const smooth = (a, b, v) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const reversed = (n) => {
    let r = 0;
    for (let k = 0; k < 32; k++) r |= ((n >>> k) & 1) << (31 - k);
    return r >>> 0;
  };
  const bytes = (n, k) => ((n >>> (8 * k)) & 255) / 255;
  const want = [
    (v) => Math.exp(v), (v) => Math.log(v), (v) => v ** 1.7,
    (v) => fract(v * 3.3), (v) => smooth(0.5, 1.5, v),
    (v) => 1 / Math.sqrt(v), (v) => Math.tan(v),
    (v) => 2 + 3 * fract(v), (v) => (v >= 1 ? 1 : 0),
    (v) => Math.sign(v - 1), (v) => Math.asin(fract(v)),
    (v) => Math.atan(v), (v) => Math.sinh(v), (v) => 2 ** v,
    (v) => Math.log2(v), (v) => Math.max(0.5, Math.min(1, v)),
    (v) => v * 2 + 1, (v) => v * 180 / Math.PI,
    (v) => Math.exp(v) + Math.exp(2),
    (v) => {
      const power = Math.floor(Math.log2(v)) + 1;
      return v / 2 ** power + power;
    },
    (v) => fract(v * 3.3) + 10 * Math.floor(v * 3.3),
    (v) => v * 8, (v) => Math.max(0, Math.min(1, v - 0.5)),
    (v, n) => 31 - Math.clz32(n), (v, n) => reversed(n) >>> 16,
    (v, n) => (n >> 4) << 24 >> 24,
    (v, n) => (n & ~(15 << 8)) | (5 << 8),
    () => 51 + (102 << 8) + (153 << 16),
    (v, n) => bytes(n, 0) + 2 * bytes(n, 1), () => -2,
    (v, n) => 2 * n + 2 * n + 3, () => 1,
  ];
  for (let y = 0; y < 4; y++) {
    const v = Math.fround(0.25 + 0.37 * y);
    const n = y * 977 + 3;
    for (let x = 0; x < 32; x++) {
      if (!near(got[x + 32 * y], want[x](v, n))) {
        fail(`gpu/owned: the function ${x} of the sample ${y} is ${
          got[x + 32 * y]}, not ${want[x](v, n)}`);
      }
    }
  }
}

console.log(`${count} shaders are written in MSL, ${bytesMsl} bytes for `
  + `${bytesWgsl} of WGSL, each with the lines for its host that its WGSL `
  + 'has; Metal takes every one, and runs those of the tests that compute: '
  + 'their cells say what they are to, the same functions on the CPU and on '
  + 'the GPU, its own functions, memories of every kind, and groups that wait');
