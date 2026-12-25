// tests/dry.mjs - runs a program under Node, as tools/run.mjs does, on a
// host that gives random bytes so many times, and then none: what a
// system may do whose source of them fails.
//
//   node tests/dry.mjs times out/NAME.wasm [argument ...]
import { randomFillSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { nodeInstance, nodeMemory } from '../host/node/node.mjs';

const [times, path, ...args] = process.argv.slice(2);
const module = await WebAssembly.compile(readFileSync(path));
let left = Number(times);
// a module whose memory is shared is given it: this one keeps its own
const shared = nodeMemory(module);
const exports = nodeInstance(module, args, shared, {
  host: {
    random(at, n) {
      if (left-- <= 0) return 0;
      const memory = shared ?? exports.memory;
      const bytes = new Uint8Array(n);
      randomFillSync(bytes);
      new Uint8Array(memory.buffer, at >>> 0, n).set(bytes);
      return n;
    },
  },
});
process.exit(exports.main());
