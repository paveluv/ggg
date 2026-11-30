// Runs a module's tests under Node: every export named "test:..." is a
// function that returns 0, or the number of its first check that failed.
// The host's functions are stand-ins that do nothing.
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? 'out/tests.wasm';
const module = await WebAssembly.compile(readFileSync(path));
const imports = {};
for (const { module: m, name, kind } of WebAssembly.Module.imports(module)) {
  if (kind === 'function') (imports[m] ??= {})[name] = () => 0;
}
const { exports } = await WebAssembly.instantiate(module, imports);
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
