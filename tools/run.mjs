// Runs a command-line program of the stack under Node:
//
//   node tools/run.mjs out/NAME.wasm [argument ...]
//
// The module exports "main" (ggg/program.schwa), which is called once;
// what it returns is the status this exits with. A trap is a failure,
// and so is an exception that nothing in the module caught: either
// exits with 70.
import { readFileSync } from 'node:fs';
import { nodeImports } from '../host/node.mjs';

const [path, ...args] = process.argv.slice(2);
if (!path) {
  console.error('usage: node tools/run.mjs module.wasm [argument ...]');
  process.exit(64);
}
const module = await WebAssembly.compile(readFileSync(path));
let exports;
({ exports } = await WebAssembly.instantiate(
  module, nodeImports(module, () => exports.memory, args)));
try {
  process.exitCode = exports.main();
} catch (e) {
  if (e instanceof WebAssembly.Exception) {
    console.error(`${path}: it threw, and nothing caught it`);
  } else if (e instanceof WebAssembly.RuntimeError) {
    console.error(`${path}: ${e.message}`);
  } else {
    throw e;
  }
  process.exitCode = 70;
}
