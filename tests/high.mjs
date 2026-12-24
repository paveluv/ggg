// tests/high.mjs - holds the compiler in schwa to the same module
// wherever in its memory it works (tests/compile.sh runs this):
//
//   node tests/high.mjs [compiler.wasm]
//
// A big program may take the compiler's heap past 2 GB, where an
// address that is looked at with a sign is less than 0. No program here
// is that big. So the test makes the memory bigger before the compiler
// starts, and the heap begins where that ends; memory that nothing
// touches costs the machine none. Once the heap goes past 2 GB while
// the compiler works, and once all of it is past. The compiler builds
// itself and tests/compile/borrowed.schwa, whose calls are written out,
// and each must be the module that it makes with its heap at the
// bottom.
import { readFileSync, rmSync } from 'node:fs';
import { failure, nodeInstance } from '../host/node/node.mjs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
const module = new WebAssembly.Module(readFileSync(compiler));
const made = 'out/high.wasm';

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

// Builds a file with the memory `pages` bigger at first, of 64 KB each.
function built(file, pages) {
  rmSync(made, { force: true });
  let said = 0;
  const run = nodeInstance(module, [file, made], undefined, {
    host: { log: (at) => { said = at >>> 0; } },
  });
  run.memory.grow(pages);
  try {
    if (run.main() === 0) return readFileSync(made);
  } catch (e) {
    const lines = failure(e);
    if (!lines) throw e;
    fail(`${file} is not built with ${pages} pages below the heap: ` +
         lines.join('\n'));
  }
  const length = new DataView(run.memory.buffer).getUint32(said, true);
  fail(`${file} is not built with ${pages} pages below the heap: ` +
       new TextDecoder().decode(
         new Uint8Array(run.memory.buffer, said + 4, length)));
}

const half = 2 ** 31 / 65536;
for (const file of ['schwa/schwac.schwa', 'tests/compile/borrowed.schwa']) {
  const right = built(file, 0);
  for (const pages of [half - 100, half]) {
    if (!built(file, pages).equals(right)) {
      fail(`${file} is another module with ${pages} pages below the heap`);
    }
  }
}
console.log('and with its heap past 2 GB of memory the compiler in schwa ' +
            'makes the modules that it makes below');
