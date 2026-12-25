// tests/spirv.mjs - a module's shaders in SPIR-V, as the compiler in
// schwa writes them (schwa/spirv.schwa), and the languages that a
// module is built for, as its command line says them:
//
//   node tests/spirv.mjs
//
// It holds every shader of the tree that is of some size to four
// things. Its section "spirv" is as its host reads it: the same lines
// for the host as its WGSL has, and a module of SPIR-V whose words
// come out even, with the stages it is to have. Each module is SPIR-V
// that Vulkan takes, which spirv-val says, where that is on the
// machine. Each is smaller than tint's of the same shader's WGSL,
// where tint is. And all of them together are no longer than twice
// their WGSL, a text.
//
// Whether a GPU does with them what it is to is tests/programs.sh's to
// say, where there is a screen and the host on Vulkan is built.
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
const has = (command) =>
  run('sh', ['-c', `command -v ${command}`]).status === 0;

mkdirSync('out/spirv-test', { recursive: true });

// ---- the languages that a module is built for

const both = 'out/spirv-test/shade.wasm';
let made = build('tests/shade.schwa', both, 'wgsl+spirv');
if (made.status !== 0) fail(`tests/shade.schwa for wgsl+spirv: ${made.said}`);
if (!section(both, 'wgsl') || !section(both, 'spirv')) {
  fail('a module built for wgsl+spirv has a section of each');
}
// two words say what a + between them does, in any order
made = build('tests/shade.schwa', 'out/spirv-test/words.wasm', 'spirv',
  'wgsl');
if (made.status !== 0
    || !readFileSync('out/spirv-test/words.wasm').equals(readFileSync(both))) {
  fail(`"spirv wgsl" builds what "wgsl+spirv" does: ${made.said}`);
}
// wasm is the code itself, and is always there
made = build('tests/shade.schwa', 'out/spirv-test/one.wasm', 'wasm+spirv');
if (made.status !== 0 || section('out/spirv-test/one.wasm', 'wgsl')
    || !section('out/spirv-test/one.wasm', 'spirv')) {
  fail(`a module built for wasm+spirv has its shaders in SPIR-V alone: ${
    made.said}`);
}
made = build('tests/shade.schwa', 'out/spirv-test/none.wasm', 'wasm');
if (made.status !== 0 || section('out/spirv-test/none.wasm', 'wgsl')
    || section('out/spirv-test/none.wasm', 'spirv')) {
  fail(`a module built for wasm alone has no shaders: ${made.said}`);
}
// and a language that the compiler writes none of is refused, with
// those that it writes
made = build('tests/shade.schwa', 'out/spirv-test/no.wasm', 'wgsl+glsl');
if (made.status === 0
    || !made.said.includes('schwac knows no glsl: a module is built for '
                           + 'wasm, wgsl, spirv, msl, and with places, '
                           + 'sures, names, checks or keep')) {
  fail(`a language that is not written is refused by name: ${made.said}`);
}

// (built-for? name) is the same known as a module is built: of one
// source, a function says which languages its module has, and whether it
// is to check itself, which is a word among them
writeFileSync('out/built.schwa', `
(module (out built)
  (import (ggg base)))
(func (built) -> i32
  (+ (if (built-for? checks) 1000 0)
     (if (built-for? wasm) 100 0)
     (+ (if (built-for? wgsl) 10 0)
        (if (built-for? spirv) 1 0))))
(expose "built" built)
`);
for (const [words, wants] of [[[], 100], [['wgsl'], 110], [['spirv'], 101],
  [['wgsl+spirv'], 111], [['checks'], 1100], [['wasm+checks'], 1100],
  [['spirv', 'checks'], 1101]]) {
  made = build('out/built.schwa', 'out/spirv-test/built.wasm', ...words);
  if (made.status !== 0) fail(`(built-for? ...): ${made.said}`);
  const module = new WebAssembly.Module(
    readFileSync('out/spirv-test/built.wasm'));
  const imports = {};
  for (const { module: from, name, kind } of
    WebAssembly.Module.imports(module)) {
    if (kind === 'function') (imports[from] ??= {})[name] = () => 0;
  }
  const { exports } = new WebAssembly.Instance(module, imports);
  if (exports.built() !== wants) {
    fail(`(built-for? ...) of a module built for "${words.join(' ')}" says ${
      exports.built()}, and was to say ${wants}`);
  }
}
writeFileSync('out/built.schwa', `
(module (out built)
  (import (ggg base)))
(func (built) -> i32 (if (built-for? glsl) 1 0))
(expose "built" built)
`);
made = build('out/built.schwa', 'out/spirv-test/built.wasm');
if (made.status === 0
    || !made.said.includes('built-for?: glsl is no target that schwa knows')) {
  fail(`(built-for? glsl) is refused: ${made.said}`);
}

// ---- every shader, as SPIR-V

const MODELS = { vs: 0, fs: 4, cs: 5 };
const tint = process.env.TINT
  ?? new URL('../host/c/unpacked/dawn/bin/tint', import.meta.url).pathname;
const validates = has('spirv-val');
// tint as Dawn is built for a Mac writes Metal's language, and no SPIR-V
const measures = existsSync(tint)
  && !/invalid value/.test(run(tint, ['--format', 'spirv']).stderr);
const work = mkdtempSync(join(tmpdir(), 'ggg-spirv-test-'));
let shaders = 0, bytesSpirv = 0, bytesWgsl = 0, bytesTint = 0;
try {
  for (const file of ['tests/shade.schwa', 'tests/gpu.schwa',
    'tests/twin.schwa', 'tests/pictures.schwa', 'tests/meshes.schwa',
    'tests/solid.schwa', 'tests/back.schwa', 'tests/images.schwa',
    'apps/starlings.schwa', 'apps/sand.schwa', 'apps/demos.schwa']) {
    const name = file.replace(/.*\/|\.schwa$/g, '');
    const out = `out/spirv-test/${name}.wasm`;
    made = build(file, out, 'wgsl+spirv');
    if (made.status !== 0) fail(`${file} for wgsl+spirv: ${made.said}`);
    const wgsl = section(out, 'wgsl').toString()
      .split(/^(?=\/\/! shader )/m);
    const spirv = section(out, 'spirv');
    let at = 0;
    const word = () => {
      if (at + 4 > spirv.length) fail(`${name}: its section ends in a word`);
      const value = spirv.readUInt32LE(at);
      at += 4;
      return value;
    };
    for (let k = 0; at < spirv.length; k++) {
      const where = `${name}, shader ${k}`;
      const text = wgsl[k];
      if (text === undefined) fail(`${where}: no such shader in WGSL`);
      // the lines for its host are the WGSL's own
      const much = word();
      const head = spirv.subarray(at, at + much).toString();
      at += much;
      const lines = text.split('\n').filter((l) => l.startsWith('//! '))
        .join('\n') + '\n';
      if (head !== lines) {
        fail(`${where}: the lines for its host are not its WGSL's:\n${
          head}\n${lines}`);
      }
      const draws = / draws$/m.test(head.split('\n')[0]);
      // its stages: two in one module of one that draws, the second
      // of no bytes; and one of one that computes
      const stages = word();
      if (stages !== (draws ? 2 : 1)) fail(`${where}: ${stages} stages`);
      let module = null;
      const entries = [];
      for (let s = 0; s < stages; s++) {
        const which = word(), size = word();
        if (which !== (draws ? s : 2)) fail(`${where}: a stage ${which}`);
        if (s === 1) {
          if (size !== 0) fail(`${where}: its second stage has a module`);
          continue;
        }
        if (size === 0 || size % 4) fail(`${where}: a module of ${size}`);
        module = spirv.subarray(at, at + size);
        at += size;
      }
      // the module: its five first words, and then instructions whose
      // lengths come out to its end
      if (module.readUInt32LE(0) !== 0x07230203
          || module.readUInt32LE(4) !== 0x00010300) {
        fail(`${where}: its module does not begin as SPIR-V 1.3 does`);
      }
      const bound = module.readUInt32LE(12);
      let most = 0;
      for (let i = 20; i < module.length;) {
        const first = module.readUInt32LE(i);
        const op = first & 0xffff, count = first >>> 16;
        if (count === 0 || i + count * 4 > module.length) {
          fail(`${where}: an instruction ${op} of ${count} words, at ${i}`);
        }
        if (op === 15) {                // an entry point
          const said = module.subarray(i + 12, i + count * 4).toString();
          entries.push([module.readUInt32LE(i + 4),
            said.slice(0, said.indexOf('\0'))]);
        }
        if (op === 248) most = Math.max(most, module.readUInt32LE(i + 4));
        i += count * 4;
      }
      if (most >= bound) fail(`${where}: an id ${most} of ${bound}`);
      const wanted = draws ? ['vs', 'fs'] : ['cs'];
      if (entries.length !== wanted.length
          || entries.some(([model, said], e) =>
            said !== wanted[e] || model !== MODELS[said])) {
        fail(`${where}: its entry points are ${JSON.stringify(entries)}`);
      }
      const path = join(work, 'shader.spv');
      writeFileSync(path, module);
      if (validates) {
        const says = run('spirv-val', ['--target-env', 'vulkan1.1', path]);
        if (says.status !== 0) {
          fail(`${where}: no SPIR-V that Vulkan takes:\n${
            (says.stdout + says.stderr).split('\n').slice(0, 5).join('\n')}`);
        }
      }
      // and against tint's of the same shader
      if (measures) {
        writeFileSync(join(work, 'shader.wgsl'), text);
        let theirs = 0;
        for (const stage of wanted) {
          const says = run(tint, ['--format', 'spirv', '--ep', stage,
            join(work, 'shader.wgsl'), '-o', join(work, 'tint.spv')]);
          if (says.status !== 0) {
            fail(`${where}: tint takes no ${stage} of its WGSL:\n${
              says.stderr}`);
          }
          theirs += readFileSync(join(work, 'tint.spv')).length;
        }
        if (module.length >= theirs) {
          fail(`${where}: ${module.length} bytes of SPIR-V, and tint's of `
               + `its WGSL is ${theirs}`);
        }
        bytesTint += theirs;
      }
      shaders++;
      bytesSpirv += module.length;
      bytesWgsl += text.length;
    }
    if (shaders === 0) fail(`${name} has no shaders`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
if (bytesSpirv > 2 * bytesWgsl) {
  fail(`the shaders are ${bytesSpirv} bytes of SPIR-V, more than twice `
       + `their WGSL, ${bytesWgsl}`);
}
console.log(`a module is built for the languages that its command line `
  + `says, and (built-for? ...) knows them; ${shaders} shaders are `
  + `written in SPIR-V, ${bytesSpirv} bytes where their WGSL is ${bytesWgsl}`
  + (validates ? ', each taken by spirv-val'
    : ' (spirv-val is not here: not asked)')
  + (measures ? `, each smaller than tint's of its WGSL (${bytesTint} in all)`
    : ' (tint is not here: not measured against)'));
