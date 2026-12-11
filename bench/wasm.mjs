// bench/wasm.mjs - times one benchmark of bench/ as schwa wrote it, in
// Node's engine, V8, and says what bench/c/main.c says, the same way:
//
//   node bench/wasm.mjs out/bench/fnv.wasm 1000 7
//   node --liftoff-only bench/wasm.mjs out/bench/fnv.wasm 1000 7
//
// V8 compiles a module's functions quickly first (Liftoff), and then
// again, with care, those that run a lot (TurboFan), which a call
// takes from then on: a call that is running keeps the code it began
// in. So run(n) is called twice to warm, and the engine given a little
// time to finish, before any is timed.
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';

const [path, count, timesSaid] = process.argv.slice(2);
if (!count) {
  console.error('usage: node bench/wasm.mjs module.wasm n [times]');
  process.exit(2);
}
const n = Number(count);
const times = Number(timesSaid ?? 7);
const module = new WebAssembly.Module(readFileSync(path));
const { setup, run } = new WebAssembly.Instance(module, {}).exports;
setup();
const result = run(n);
run(n);
await setTimeout(200);
const ms = [];
for (let k = 0; k < times; k++) {
  const began = performance.now();
  const again = run(n);
  ms.push(Number((performance.now() - began).toFixed(4)));
  if (again !== result) {
    console.error(`run ${k} gave ${again}, and the first ${result}`);
    process.exit(1);
  }
}
console.log(JSON.stringify({ result, ms }));
