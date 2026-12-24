// tests/heap-checks.mjs - runs tests/heap-checks.schwa, or
// tests/kept-strings.schwa, a module built with `checks`. A test that
// must trap says by its name which function it is to trap in, before the
// / of its name: the trap's trace has to say that one first. A test
// read/... has to trap at a read outside memory. Each that traps has an
// instance to itself; the others share one, as they come.
//
// A mistake is said once, and leaves the heap and the frame whole for
// what runs next: after each, heap-check must return, and the tests that
// begin with the-frame/ must pass, in the instance that it had. Only a
// head that was written over, of a block in use, is not mended.
//
// And another module, one that takes and frees memory and was built
// without the word, has none of the functions that are named for a
// mistake.
//
//   node tests/heap-checks.mjs out/checks/heap-checks.wasm out/threads.wasm
import { readFileSync } from 'node:fs';
import { failure, nodeInstance } from '../host/node/node.mjs';

const [checked, plain] = process.argv.slice(2);
const fail = (text) => { console.log('FAIL ' + text); process.exit(1); };
const names = new Set();
const module = new WebAssembly.Module(readFileSync(checked));
const exports = nodeInstance(module);
// a string of the module's: its length, and then its bytes
const string = (at) => Buffer.from(new Uint8Array(
  exports.memory.buffer, at + 4,
  new Uint32Array(exports.memory.buffer, at, 1)[0])).toString();
// Calls a test or a trap, and returns what it returned, and what was said
// if it stopped.
function called(f) {
  try {
    return { returned: f() };
  } catch (e) {
    const said = failure(e)?.join('\n');
    if (!said) throw e;
    return { said };
  }
}

let traps = 0, tests = 0;
for (const exposed of Object.keys(exports)) {
  const [, kind, name] = /^(trap|test):(.*)$/.exec(exposed) ?? [];
  if (!kind) continue;
  const its = kind === 'trap' ? nodeInstance(module) : exports;
  const { returned, said } = called(its[exposed]);
  if (kind === 'test') {
    tests++;
    if (said) fail(`${name}: ${said}`);
    if (returned) fail(`${name}: ${string(returned)}`);
    continue;
  }
  traps++;
  if (!said) fail(`${name}: it returned, and should have trapped`);
  const wants = name.split('/')[0];
  if (wants === 'read') {
    if (!/out of bounds/.test(said)) fail(`${name}: ${said}`);
  } else {
    names.add(wants);
    if (/\n {2}in (\S+)/.exec(said)?.[1] !== wants) fail(`${name}: ${said}`);
  }
  if (wants === 'written-before-a-block') continue;
  for (const next of Object.keys(its)) {
    if (!/^heap-check$|^test:the-frame\//.test(next)) continue;
    const { returned, said } = called(its[next]);
    if (said || returned) {
      fail(`after ${name}, ${next} fails: ${said ?? 'a check in it'}`);
    }
  }
}
names.delete('memory-used-up');
const bytes = readFileSync(plain).toString('latin1');
for (const name of names) {
  if (bytes.includes(name)) fail(`${plain}, with no checks, has ${name}`);
  if (!readFileSync(checked).toString('latin1').includes(name)) {
    fail(`${checked} has no function ${name}`);
  }
}
console.log(`${checked}: a heap that checks stops ${traps} mistakes with ` +
            `memory, each in the function that is named for it, and stops ` +
            `at nothing else in ${tests} test${tests === 1 ? '' : 's'}; and ` +
            `a module built without the word has none of that`);
process.exit(0);
