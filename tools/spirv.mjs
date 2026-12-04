// tools/spirv.mjs - makes of a built module one for a host whose GPU takes
// SPIR-V, and has no compiler of WGSL in it:
//
//   node tools/spirv.mjs out/tailwind.wasm out/spirv/tailwind.wasm
//
// The compiler writes a module's shaders in WGSL, in a section named
// "wgsl", and in nothing else. This turns each into SPIR-V with tint,
// the compiler of WGSL that Dawn has, as a tool: so it is done as a
// module is built, on the machine that builds, and the compiler in
// schwa is no larger for it. The module that comes out has a section
// named "spirv" in place of "wgsl", and is otherwise the same bytes.
//
// What the section has, for each shader in turn:
//   - a word, and so many bytes of text: the lines of the shader's WGSL
//     that say something to its host, each "//! ...", as they were;
//   - a word, how many stages it has; and for each stage a word that
//     says which (0 a vertex function, "vs"; 1 a fragment's, "fs"; 2
//     one that computes, "cs"), a word, and so many bytes of SPIR-V,
//     with the stage's function named as it was.
// Words are of four bytes, the low one first.
//
// TINT says where tint is; if it is not set, it is the one that the
// host in C has Dawn unpacked with (host/README.md). A module with no
// shaders is copied as it is.

import { execFileSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('usage: node tools/spirv.mjs MODULE.wasm OUT.wasm');
  process.exit(2);
}
const tint = process.env.TINT
  ?? new URL('../host/c/unpacked/dawn/bin/tint', import.meta.url).pathname;

const bytes = readFileSync(from);

// A number as a module has one: seven bits to a byte, the low first.
function number(at) {
  let value = 0, shift = 0, byte;
  do {
    byte = bytes[at++];
    value |= (byte & 127) << shift;
    shift += 7;
  } while (byte & 128);
  return [value >>> 0, at];
}
const numbered = (value) => {
  const out = [];
  do {
    const byte = value & 127;
    value >>>= 7;
    out.push(value ? byte | 128 : byte);
  } while (value);
  return out;
};
const word = (value) => {
  const four = Buffer.alloc(4);
  four.writeUInt32LE(value);
  return four;
};

// The module's sections, and its shaders' text, if it has any.
const kept = [bytes.subarray(0, 8)];
let wgsl = null;
for (let at = 8; at < bytes.length;) {
  const start = at;
  const id = bytes[at++];
  const [size, body] = number(at);
  at = body + size;
  if (id === 0) {
    const [length, name] = number(body);
    if (bytes.subarray(name, name + length).toString() === 'wgsl') {
      wgsl = bytes.subarray(name + length, at).toString();
      continue;
    }
  }
  kept.push(bytes.subarray(start, at));
}

const STAGES = { vs: 0, fs: 1, cs: 2 };
const parts = [];
let shaders = 0, stages = 0;
if (wgsl !== null) {
  const work = mkdtempSync(join(tmpdir(), 'ggg-spirv-'));
  try {
    for (const text of wgsl.split(/^(?=\/\/! shader )/m)) {
      const head = text.match(/^\/\/! shader (\d+) (\S+) (\S+)$/m);
      if (!head) continue;
      const said = text.split('\n').filter((line) => line.startsWith('//! '))
        .join('\n');
      const made = [];
      writeFileSync(join(work, 'shader.wgsl'), text);
      for (const stage of head[3] === 'draws' ? ['vs', 'fs'] : ['cs']) {
        // a shader that colors no pixel has no fragment function
        if (!new RegExp(`\\bfn ${stage}\\(`).test(text)) continue;
        try {
          execFileSync(tint, [
            '--format', 'spirv', '--ep', stage,
            join(work, 'shader.wgsl'), '-o', join(work, 'shader.spv'),
          ], { stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
          console.error(`spirv: tint took no ${stage} of ${head[2]}, a shader `
                        + `of ${from}:\n${e.stderr ?? e.message}`);
          process.exit(1);
        }
        made.push([STAGES[stage], readFileSync(join(work, 'shader.spv'))]);
      }
      const header = Buffer.from(said);
      parts.push(word(header.length), header, word(made.length));
      for (const [which, code] of made) {
        parts.push(word(which), word(code.length), code);
        stages++;
      }
      shaders++;
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const name = Buffer.from('spirv');
  const payload = Buffer.concat([Buffer.from(numbered(name.length)), name,
    ...parts]);
  kept.push(Buffer.from([0, ...numbered(payload.length)]), payload);
}
mkdirSync(dirname(to), { recursive: true });
const out = Buffer.concat(kept);
writeFileSync(to, out);
console.log(`${to}: ${out.length} bytes, of ${bytes.length}; ${shaders} `
            + `shaders in ${stages} stages`);
