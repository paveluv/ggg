// tests/mp3.mjs - ggg/mp3.schwa (by tests/mp3.schwa) held to ffmpeg:
// sounds made here, of tones, a sweep, clicks, noise and silence, are
// made MP3s by ffmpeg's LAME, in out/mp3/, of every MPEG and many rates,
// one side and two, at a rate of bits and at a quality, with tags and
// without LAME's frame; and each is decoded by ffmpeg, as floats, and by
// ggg/mp3, as 16-bit whole numbers. Each has as many frames as ffmpeg's,
// and every sample is within 1 of ffmpeg's, rounded.
//
// What LAME never writes is made of what it does: intensity stereo set
// in frames of middle and side, of MPEG-1, and blocks made mixed where
// their bits are read the same either way. And a file cut short,
// damaged, or of no MP3 at all is read without a trap.
//
//   node tests/mp3.mjs out/mp3.wasm
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const m = nodeInstance(
  new WebAssembly.Module(fs.readFileSync(process.argv[2])));
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };

const dir = 'out/mp3';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const ffmpeg = (...args) => execFileSync('ffmpeg',
  ['-hide_banner', '-loglevel', 'error', '-y', ...args],
  { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
try {
  if (!ffmpeg('-encoders').toString().includes('libmp3lame')) throw 0;
} catch {
  fail('tests/mp3.mjs makes its MP3s by ffmpeg, with LAME: ' +
       'sudo apt install ffmpeg, or brew install ffmpeg');
}

// Numbers by chance, the same each time, from -1 to 1.
let seed = 12345;
const random = () => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return ((seed >>> 0) / 4294967296) * 2 - 1;
};

// A WAV of three seconds at a rate, of two sides: tones, a sweep, a
// click every 0.37 seconds (which LAME makes short blocks of), noise
// for a while and silence for a while; or only clicks, ten a second.
function wav(rate, clicks) {
  const n = 3 * rate;
  const b = Buffer.alloc(44 + 4 * n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 4 * n, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(4 * rate, 28); b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(4 * n, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let l = 0;
    let r = 0;
    if (clicks) {
      const c = t % 0.1;
      if (c < 0.002) {
        l = 0.3 * (1 - c / 0.002) * random();
        r = 0.5 * l;
      }
    } else {
      l = 0.3 * Math.sin(2 * Math.PI * 440 * t) +
        0.1 * Math.sin(2 * Math.PI * 1250 * t);
      r = 0.25 * Math.sin(2 * Math.PI * 330 * t + 1) +
        0.15 * Math.sin(2 * Math.PI * (200 + 1000 * t) * t);
      const c = t % 0.37;
      if (c < 0.004) {
        const k = 0.8 * (1 - c / 0.004) * random();
        l += k; r -= k;
      }
      if (t > 1.2 && t < 1.6) { l += 0.2 * random(); r += 0.2 * random(); }
      if (t > 2.2 && t < 2.5) { l = 0; r = 0; }
    }
    const at = 44 + 4 * i;
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l)) * 32767), at);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r)) * 32767),
                   at + 2);
  }
  return b;
}

// name, rate, sides, and what LAME is told; of clicks, where the name
// begins with c
const kinds = [
  ['s44-cbr128', 44100, 2, ['-b:a', '128k']],
  ['s44-vbr2', 44100, 2, ['-q:a', '2']],
  ['s48-cbr320', 48000, 2, ['-b:a', '320k']],
  ['m48-cbr64', 48000, 1, ['-b:a', '64k']],
  ['s32-stereo96', 32000, 2, ['-b:a', '96k', '-joint_stereo', '0']],
  ['m22-cbr32', 22050, 1, ['-b:a', '32k']],
  ['s24-vbr4', 24000, 2, ['-q:a', '4']],
  ['m16-cbr24', 16000, 1, ['-b:a', '24k']],
  ['s11-cbr32', 11025, 2, ['-b:a', '32k']],
  ['s12-vbr6', 12000, 2, ['-q:a', '6']],
  ['m8-cbr16', 8000, 1, ['-b:a', '16k']],
  ['s44-noxing', 44100, 2, ['-b:a', '128k', '-write_xing', '0']],
  ['s44-tags', 44100, 2, ['-b:a', '96k', '-id3v2_version', '3',
    '-write_id3v1', '1', '-metadata', 'title=A title',
    '-metadata', 'artist=Someone']],
  ['c44-cbr128', 44100, 2, ['-b:a', '128k']],
  ['c32-cbr96', 32000, 2, ['-b:a', '96k']],
  ['c22-mono32', 22050, 1, ['-b:a', '32k']],
  ['c24-cbr48', 24000, 2, ['-b:a', '48k']],
  ['c8-mono16', 8000, 1, ['-b:a', '16k']],
];

const wavs = {};
for (const [name, rate, sides, told] of kinds) {
  const file = `${name[0] === 'c' ? 'clicks' : 'sound'}${rate}.wav`;
  if (!wavs[file]) {
    wavs[file] = true;
    fs.writeFileSync(`${dir}/${file}`, wav(rate, name[0] === 'c'));
  }
  ffmpeg('-i', file, '-ac', String(sides), '-c:a', 'libmp3lame', ...told,
         `${name}.mp3`);
}

// The frames of an MP3, after its tags: where each is, how many bytes,
// whether it is of MPEG-2 or 2.5, its sides, whether they are joint,
// and where its side information is.
function framesOf(b) {
  let p = 0;
  while (p + 10 <= b.length && b.toString('latin1', p, p + 3) === 'ID3') {
    p += 10 + ((b[p + 6] << 21) | (b[p + 7] << 14) | (b[p + 8] << 7) |
               b[p + 9]) + (b[p + 5] & 0x10 ? 10 : 0);
  }
  const frames = [];
  while (p + 4 <= b.length) {
    const h = b.readUInt32BE(p);
    if ((h >>> 21) !== 0x7ff) break;
    const version = (h >>> 19) & 3;
    const lsf = version !== 3;
    const kbps = (lsf
      ? [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
      : [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256,
         320])[(h >>> 12) & 15];
    const rate = [44100, 48000, 32000][(h >>> 10) & 3] >>
      (version === 3 ? 0 : version === 2 ? 1 : 2);
    const bytes = Math.floor((lsf ? 72000 : 144000) * kbps / rate) +
      ((h >>> 9) & 1);
    const mode = (h >>> 6) & 3;
    frames.push({ at: p, lsf, sides: mode === 3 ? 1 : 2,
                  joint: mode === 1, side: p + ((h >>> 16) & 1 ? 4 : 6) });
    p += bytes;
  }
  return frames;
}

const bitsAt = (b, at, bit, n) => {
  let v = 0;
  for (let k = bit; k < bit + n; k++) {
    v = 2 * v + ((b[at + (k >> 3)] >> (7 - (k & 7))) & 1);
  }
  return v;
};

// Turns on intensity stereo in every frame of middle and side, of
// MPEG-1: its scale factors are read as they were, and are positions.
function intensity(b) {
  let n = 0;
  for (const f of framesOf(b)) {
    if (!f.lsf && f.joint) { b[f.at + 3] |= 0x10; n++; }
  }
  return n;
}

// Makes short blocks mixed where that reads no bit otherwise: where the
// scale factors of the bands that become long take no bits. Not where
// the side's next block is short and not mixed, which ffmpeg does
// otherwise.
function mixed(b) {
  const granules = [];
  for (const f of framesOf(b)) {
    const head = f.lsf ? 8 + f.sides : 9 + (f.sides === 1 ? 5 : 3) +
      4 * f.sides;
    const each = f.lsf ? 63 : 59;
    for (let k = 0; k < (f.lsf ? 1 : 2) * f.sides; k++) {
      const at = head + k * each;
      const sfc = bitsAt(b, f.side, at + 29, f.lsf ? 9 : 4);
      const split = at + 29 + (f.lsf ? 9 : 4);
      const short = bitsAt(b, f.side, split, 1) &&
        bitsAt(b, f.side, split + 1, 2) === 2;
      granules.push({ side: k % f.sides, short, bit: f.side * 8 + split + 3,
                      clean: f.lsf ? sfc < 80 : sfc < 4 });
    }
  }
  let n = 0;
  granules.forEach((g, i) => {
    const next = granules.slice(i + 1).find((h) => h.side === g.side);
    if (g.short && g.clean && !(next && next.short)) {
      b[g.bit >> 3] |= 0x80 >> (g.bit & 7);
      n++;
    }
  });
  return n;
}

const made = [
  ['x-is-s44-cbr128', 's44-cbr128', intensity],
  ['x-is-s44-vbr2', 's44-vbr2', intensity],
  ['x-mixed-c44-cbr128', 'c44-cbr128', mixed],
  ['x-mixed-c32-cbr96', 'c32-cbr96', mixed],
  ['x-mixed-c22-mono32', 'c22-mono32', mixed],
  ['x-mixed-c24-cbr48', 'c24-cbr48', mixed],
  ['x-mixed-c8-mono16', 'c8-mono16', mixed],
];
for (const [name, from, change] of made) {
  const b = fs.readFileSync(`${dir}/${from}.mp3`);
  if (change(b) === 0) fail(`${name}: nothing to change`);
  fs.writeFileSync(`${dir}/${name}.mp3`, b);
}

// What ggg/mp3 makes of an MP3's bytes: its rate, sides and samples; or
// none.
function decode(bytes) {
  new Uint8Array(m.memory.buffer).set(bytes, m.input());
  const c = m.decode(bytes.length);
  if (!c) return null;
  const words = new Int32Array(m.memory.buffer, c, 5);
  const [frames, rate, sides, , at] = words;
  const samples = new Int16Array(m.memory.buffer, at, frames * sides)
    .slice();
  m.free(c);
  return { rate, sides, samples };
}

let files = 0;
let seconds = 0;
let took = 0;
for (const name of [...kinds.map((k) => k[0]), ...made.map((k) => k[0])]) {
  const bytes = fs.readFileSync(`${dir}/${name}.mp3`);
  const ref = new Float32Array(new Uint8Array(ffmpeg(
    '-c:a', 'mp3float', '-i', `${name}.mp3`, '-f', 'f32le', '-c:a',
    'pcm_f32le', '-')).buffer);
  const t0 = performance.now();
  const got = decode(bytes);
  took += performance.now() - t0;
  if (!got) fail(`${name}: no clip`);
  if (got.samples.length !== ref.length) {
    fail(`${name}: ${got.samples.length / got.sides} frames, where ` +
         `ffmpeg has ${ref.length / got.sides}`);
  }
  for (let i = 0; i < ref.length; i++) {
    const want = Math.max(-32768, Math.min(32767,
                                           Math.round(ref[i] * 32768)));
    if (Math.abs(got.samples[i] - want) > 1) {
      fail(`${name}: sample ${i} is ${got.samples[i]}, ffmpeg's ${want}`);
    }
  }
  files++;
  seconds += ref.length / got.sides / got.rate;
}

// Bytes that are no MP3, or are one cut or damaged: each is read, as
// none or as what can be heard of it, and never traps.
const whole = fs.readFileSync(`${dir}/s44-cbr128.mp3`);
const broken = [
  Buffer.alloc(0), Buffer.from('ID3'), whole.subarray(0, 4),
  whole.subarray(0, 1000), whole.subarray(0, whole.length >> 1),
  whole.subarray(whole.length >> 1), whole.subarray(0, whole.length - 1),
  fs.readFileSync(`${dir}/sound44100.wav`),
];
for (let k = 0; k < 8; k++) {
  const b = Buffer.alloc(20000 + 7919 * k);
  for (let i = 0; i < b.length; i++) b[i] = random() * 128 + 128;
  broken.push(b);
}
for (const from of ['s44-cbr128', 'm22-cbr32', 'm8-cbr16', 's44-vbr2']) {
  for (const every of [7, 61, 499]) {
    const b = Buffer.from(fs.readFileSync(`${dir}/${from}.mp3`));
    for (let i = 3; i < b.length; i += every) b[i] = random() * 128 + 128;
    broken.push(b);
  }
}
for (const b of broken) {
  try {
    decode(b);
  } catch (e) {
    fail(`bytes that are no good MP3 trapped: ${e.message}`);
  }
}

// built with checks, the module looks at all its memory once more
m['heap-check']();

console.log(`mp3: ${files} files decoded as ffmpeg does, each sample ` +
            `within 1; ${seconds.toFixed(0)} seconds in ` +
            `${took.toFixed(0)} ms; ${broken.length} broken ones read`);
