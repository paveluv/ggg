// apps/beeps/recording.mjs - makes apps/beeps/recording.mp3, the
// recording that Beeps plays (M): three notes of a bell that rise, the
// first in the left ear, the second in both and the third in the right,
// and then a low chord in both, three seconds and a fifth. The sound is
// made here, of numbers, and made an MP3 by ffmpeg's LAME: MPEG-1 layer
// III, 44,100 samples a second, two sides, 64,000 bits a second.
//
//   node apps/beeps/recording.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const rate = 44100;
const frames = Math.round(3.2 * rate);
const left = new Float64Array(frames);
const right = new Float64Array(frames);

// A bell's note from a time on: four partials, the higher ones dying
// sooner, heard so much in each ear.
function bell(pitch, from, l, r) {
  const partials = [[1, 1, 1.6], [2.01, 0.45, 3], [3.03, 0.2, 5],
                    [4.2, 0.1, 8]];
  for (let i = Math.round(from * rate); i < frames; i++) {
    const t = i / rate - from;
    const rise = Math.min(1, t / 0.004);
    let x = 0;
    for (const [times, loud, dies] of partials) {
      x += loud * Math.exp(-dies * t) *
        Math.sin(2 * Math.PI * pitch * times * t);
    }
    left[i] += l * rise * x;
    right[i] += r * rise * x;
  }
}

// A low chord from a time on, that swells and dies away by the end.
function chord(pitches, from) {
  for (let i = Math.round(from * rate); i < frames; i++) {
    const t = i / rate - from;
    const long = frames / rate - from;
    const loud = Math.min(1, t / 0.15) * Math.min(1, (long - t) / 0.6);
    let x = 0;
    for (const p of pitches) {
      x += Math.sin(2 * Math.PI * p * t) +
        0.3 * Math.sin(2 * Math.PI * 2 * p * t) +
        0.1 * Math.sin(2 * Math.PI * 3 * p * t);
    }
    left[i] += 0.5 * loud * x / pitches.length;
    right[i] += 0.5 * loud * x / pitches.length;
  }
}

bell(523.25, 0.0, 1, 0.15);
bell(659.26, 0.45, 0.75, 0.75);
bell(783.99, 0.9, 0.15, 1);
chord([130.81, 196.0, 261.63, 329.63], 1.5);

let most = 0;
for (let i = 0; i < frames; i++) {
  most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]));
}
const wav = Buffer.alloc(44 + 4 * frames);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + 4 * frames, 4);
wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(4 * rate, 28);
wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(4 * frames, 40);
for (let i = 0; i < frames; i++) {
  wav.writeInt16LE(Math.round(left[i] / most * 0.8 * 32767), 44 + 4 * i);
  wav.writeInt16LE(Math.round(right[i] / most * 0.8 * 32767), 46 + 4 * i);
}

const here = new URL('.', import.meta.url).pathname;
fs.writeFileSync(`${here}recording.wav`, wav);
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i',
  `${here}recording.wav`, '-c:a', 'libmp3lame', '-b:a', '64k',
  '-map_metadata', '-1', '-fflags', '+bitexact', `${here}recording.mp3`]);
fs.rmSync(`${here}recording.wav`);
console.log(`${here}recording.mp3: ` +
            `${fs.statSync(`${here}recording.mp3`).size} bytes`);
