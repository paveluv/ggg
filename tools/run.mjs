// Runs a command-line program of the stack under Node:
//
//   node tools/run.mjs out/NAME.wasm [argument ...]
//
// The module exports "main" (ggg/program.schwa), which is called once;
// what it returns is the status this exits with, whatever threads the
// program has started and left asleep. A trap is a failure,
// and so is an exception that nothing in the module caught: either
// exits with 70, as does a stack that has no room left. A trap says
// which functions it was in, the innermost first, by the names that the
// module has for them, a function that called itself once. It exits once
// what was written has gone: to a pipe, Node may still hold some of it.
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const [path, ...args] = process.argv.slice(2);
if (!path) {
  console.error('usage: node tools/run.mjs module.wasm [argument ...]');
  process.exit(64);
}
// Exits with a status once what was written to stdout and stderr has
// gone: what a reader of a pipe hasn't taken yet waits in Node's queue,
// and process.exit would drop it, at 64 KB of a reader that is slow.
function exit(status) {
  let left = 2;
  const gone = () => { if (--left === 0) process.exit(status); };
  process.stdout.write('', gone);
  process.stderr.write('', gone);
}

const module = await WebAssembly.compile(readFileSync(path));
try {
  exit(nodeInstance(module, args).main());
} catch (e) {
  if (e instanceof WebAssembly.Exception) {
    console.error(`${path}: it threw, and nothing caught it`);
  } else if (e instanceof WebAssembly.RuntimeError || e instanceof RangeError) {
    console.error(`${path}: ${e.message}`);
    // the stack's frames that are the module's: "at name (wasm://...)"
    const frames = (e.stack || '').split('\n')
      .map(line => /^\s*at (\S+) \(wasm:/.exec(line))
      .filter(Boolean)
      .map(found => found[1].replace(/^.*\.wasm\./, ''))
      .filter((name, i, all) => name !== all[i - 1]);
    if (frames.length) {
      console.error(`  in ${frames.slice(0, 12).join(' < ')}`);
    }
  } else {
    throw e;
  }
  exit(70);
}
