// tools/bench.mjs - times an app's frames under Node, where nothing is
// drawn: what is timed is the module's own work.
//
//   node tools/bench.mjs out/fireflies.wasm [frames]
//   node --liftoff-only tools/bench.mjs out/fireflies.wasm
//   node --no-liftoff tools/bench.mjs out/fireflies.wasm
//
// The app is given a screen of 1920 by 1080 and one move of the pointer,
// and then its frames, 16 ms apart. It is told the same time of day each
// run, so that an app that draws its random numbers from the time plays
// the same game: two builds are then timed at the same work. Seven runs
// are made, and the least, the middle and the most of them said.
//
// V8 runs a module in two compilers, a quick one first and then, for
// what is run a lot, one that optimizes and writes small functions out
// where they are called. The flags above time each alone: the first is
// like an engine's first tier, and the second like an engine that
// writes nothing out by itself. A change is worth having if it helps
// one and hurts none.
import { readFileSync } from 'node:fs';
import { nodeImports } from '../host/node/node.mjs';

const path = process.argv[2];
const frames = Number(process.argv[3] ?? 6000);
if (!path) {
  console.error('usage: node tools/bench.mjs module.wasm [frames]');
  process.exit(2);
}
const module = await WebAssembly.compile(readFileSync(path));

function run() {
  let app;
  const imports = nodeImports(module, () => app.memory, []);
  imports.host.now = () => 1764547200000;
  app = new WebAssembly.Instance(module, imports).exports;
  app.resize(1920, 1080, 1);
  app.init();
  app.pointer(0, 400, 400, 0);
  let t = 1000;
  // not timed: the compilers are still at it
  for (let i = 0; i < 3000; i++) app.frame(t += 16);
  const began = performance.now();
  for (let i = 0; i < frames; i++) app.frame(t += 16);
  return (performance.now() - began) * 1000 / frames;
}

const times = [];
for (let i = 0; i < 7; i++) times.push(run());
times.sort((a, b) => a - b);
console.log(`${path}: least ${times[0].toFixed(2)}, middle ` +
            `${times[3].toFixed(2)}, most ${times[6].toFixed(2)} us a frame`);
