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
// module has for them, a function that called itself once. So does one
// in any thread, and the program ends at once, waiting or not. Else it
// exits once what was written has gone: to a pipe, Node may still hold
// some of it. A file that is not there, or that is no module, is said in
// a line, and the status is 66.
import { closeSync } from 'node:fs';
import { failure, moduleOf, nodeInstance, writeAll }
  from '../host/node/node.mjs';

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

// Says what failed, after the module's name.
function say(said) {
  const [first, ...rest] = said;
  writeAll(2, new TextEncoder().encode(
    [`${path}: ${first}`, ...rest].map((line) => `${line}\n`).join('')));
}

// What a thread that failed tells this one, by the inspector, while it
// runs or waits in the module (host/node/node-thread.mjs). Node, as it
// ends, says that it waits for the debugger to disconnect, which is
// that session, still open: the standard error is closed first. This
// one waits in the module, and a write's callback would never come: it
// ends at once.
globalThis[Symbol.for('ggg thread failed')] = (said) => {
  say(said);
  closeSync(2);
  process.exit(70);
};

const module = await moduleOf(path).catch((e) => {
  console.error(e.message);
  process.exit(66);
});
try {
  exit(nodeInstance(module, args).main());
} catch (e) {
  const said = failure(e);
  if (!said) throw e;
  say(said);
  exit(70);
}
