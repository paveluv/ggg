// Runs a module's tests under Node: every export named "test:..." is a
// function that returns 0, or the number of its first check that failed.
// The host is Node's (host/node.mjs): files and a log are real, and what
// would draw does nothing.
import { readFileSync } from 'node:fs';
import { nodeImports } from '../host/node.mjs';

const path = process.argv[2] ?? 'out/tests.wasm';
const module = await WebAssembly.compile(readFileSync(path));
let exports;
({ exports } = await WebAssembly.instantiate(
  module, nodeImports(module, () => exports.memory)));
let failed = 0, ran = 0;
for (const [name, f] of Object.entries(exports)) {
  if (!name.startsWith('test:')) continue;
  ran++;
  let result;
  try { result = f(); } catch (e) { result = String(e); }
  if (result !== 0) {
    failed++;
    console.log(`FAIL ${name.slice(5)}: ` +
                (typeof result === 'number' ? `check ${result}` : result));
  }
}
console.log(`${ran - failed} of ${ran} tests pass (${path})`);
process.exit(failed ? 1 : 0);
