// tools/spirv.mjs - makes of a module's WGSL the SPIR-V that tint writes
// of it, tint being the compiler of WGSL that Dawn has:
//
//   node tools/spirv.mjs out/tailwind.wasm out/tint/tailwind.wasm
//
// The compiler writes SPIR-V itself (schwa/spirv.schwa; `./build spirv`,
// or a module built for `spirv`), and nothing is built by this any
// more. It is kept to hold the compiler's SPIR-V to: the same shaders
// by another hand, to run on the same GPU and to measure against
// (tests/spirv.mjs). The module that comes out has a section named
// "spirv" in place of "wgsl", and is otherwise the same bytes.
//
// One thing of tint's is not for a host of ours: a fragment function
// that writes its pixel's depth has it kept between two numbers that
// tint expects of its host as push constants, which Dawn gives and the
// host on Vulkan does not. So a depth that such a module writes is 0
// there, where the compiler's own writes the depth as it is.
//
// What the section has, for each shader in turn (schwa/spirv.schwa
// says the same):
//   - a word, and so many bytes of text: the lines of the shader's WGSL
//     that say something to its host, each "//! ...", as they were;
//   - a word, how many stages it has; and for each stage a word that
//     says which (0 a vertex function, "vs"; 1 a fragment's, "fs"; 2
//     one that computes, "cs"), a word, and so many bytes of SPIR-V,
//     with the stage's function named as it was. Tint writes a module
//     for each stage; the compiler writes one for both, and gives the
//     second stage no bytes.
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
