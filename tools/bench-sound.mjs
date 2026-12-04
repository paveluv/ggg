// tools/bench-sound.mjs - how long a module's sound side takes to make
// a block of frames, as a device asks for them, 128 at a time:
//
//   node tools/bench-sound.mjs [out/beeps.wasm]
//
// It runs Beeps under Node, one instance as both of its sides, presses
// keys for so many voices, and times the blocks of the next 0.4
// seconds: the middle of seven runs, in millionths of a second, beside
// how long a block lasts at 48000 frames a second, which is all the
// time that there is to make it in.
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const path = process.argv[2] ?? 'out/beeps.wasm';
const module = await WebAssembly.compile(readFileSync(path));
const exports = nodeInstance(module, [], undefined, {
  sound: {
    send(at, bytes) {
      const to = exports['sound-room'](bytes);
      if (to) {
        new Uint8Array(exports.memory.buffer).copyWithin(to, at, at + bytes);
      }
    },
  },
});
exports.resize(960, 640, 1);
exports.init();

const RATE = 48000, BLOCK = 128, BLOCKS = 150;
const fill = () => exports['sound-fill'](BLOCK, RATE);

// Times the blocks after `key` was pressed so many times.
function run(what, key, presses) {
  const times = [];
  for (let round = 0; round < 7; round++) {
    // Space: whatever sounds dies away
    exports.key(32, 0);
    for (let i = 0; i < 400; i++) fill();
    for (let i = 0; i < presses; i++) exports.key(key, 0);
    const begun = performance.now();
    for (let i = 0; i < BLOCKS; i++) fill();
    times.push((performance.now() - begun) / BLOCKS * 1000);
  }
  times.sort((a, b) => a - b);
  console.log(`${what}: ${times[3].toFixed(1)}`);
}

console.log(`a block of ${BLOCK} frames, in millionths of a second, of ` +
            `the ${(BLOCK / RATE * 1e6).toFixed(0)} that it lasts`);
run('silence', 0, 0);
run('1 square', '1'.charCodeAt(0), 1);
run('32 saws', '9'.charCodeAt(0), 4);
run('32 of noise through a filter that moves', '3'.charCodeAt(0), 32);
run('32 triangles that begin over', '8'.charCodeAt(0), 32);
