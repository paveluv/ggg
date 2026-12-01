// Runs a module's tests under Node: every export named "test:..." is a
// function that returns 0, or the number of its first check that failed,
// and every one named "trap:..." is a function that must trap. The host
// is Node's (host/node.mjs): files and a log are real, and what would
// draw does nothing.
import { readFileSync } from 'node:fs';
import { nodeImports } from '../host/node.mjs';

const path = process.argv[2] ?? 'out/tests.wasm';
const module = await WebAssembly.compile(readFileSync(path));
let exports;
({ exports } = await WebAssembly.instantiate(
  module, nodeImports(module, () => exports.memory)));
let failed = 0, ran = 0;
for (const [name, f] of Object.entries(exports)) {
  const trap = name.startsWith('trap:');
  if (!trap && !name.startsWith('test:')) continue;
  ran++;
  let result;
  // what a test that must trap says as it stops is no news
  const log = console.log;
  if (trap) console.log = () => {};
  try {
    result = f();
    if (trap) result = 'it returned, and should have trapped';
  } catch (e) {
    // a trap is a RuntimeError; what the module threw and nothing in it
    // caught is an Exception, which is never what a test is for
    result = trap && e instanceof WebAssembly.RuntimeError ? 0
      : e instanceof WebAssembly.Exception ? 'it threw, and nothing caught it'
      : String(e);
  }
  console.log = log;
  if (result !== 0) {
    failed++;
    console.log(`FAIL ${name.slice(5)}: ` +
                (typeof result === 'number' ? `check ${result}` : result));
  }
}
console.log(`${ran - failed} of ${ran} tests pass (${path})`);
process.exit(failed ? 1 : 0);
