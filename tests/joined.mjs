// tests/joined.mjs - holds the data of a module to the pieces that are
// joined (tests/compile.sh runs this, of the modules that both
// compilers made of tests/compile/joined.schwa and shared.schwa):
//
//   node tests/joined.mjs out/compile-joined.wasm out/compile-shared.wasm
//
// Data that is placed less than eight bytes after other data is one
// piece with it, and the bytes between are zeros. Nine things are
// placed in the first module, seven of them data, in three pieces; and
// the second, whose memory is shared, keeps its two aside as one, which
// one instruction puts in memory.
import { readFileSync } from 'node:fs';

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

// The pieces of a module's data: where each goes, or -1 for one that is
// kept aside, and its bytes.
function pieces(path) {
  const bytes = readFileSync(path);
  let at = 8;
  const count = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[at++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
  };
  const found = [];
  while (at < bytes.length) {
    const id = bytes[at++];
    const end = count() + at;
    if (id === 11) {
      for (let left = count(); left > 0; left--) {
        const flag = count();
        let where = -1;
        if (flag === 0) {
          // i32.const, the address, end
          if (bytes[at++] !== 0x41) fail(`${path}: data at no number`);
          where = count();
          at++;
        } else if (flag !== 1) fail(`${path}: data of a memory by number`);
        const size = count();
        found.push({ where, bytes: bytes.subarray(at, at + size) });
        at += size;
      }
    }
    at = end;
  }
  return { module: new WebAssembly.Module(bytes), found };
}

const [joined, shared] = process.argv.slice(2);
const one = pieces(joined);
const wanted = [[16, 46], [4160, 21], [4192, 8]];
const said = one.found.map((p) => `${p.where}+${p.bytes.length}`).join(' ');
if (said !== wanted.map(([where, size]) => `${where}+${size}`).join(' '))
  fail(`${joined} has its data at ${said}`);
// between "third", which ends at 45, and "fourth" at 52: zeros
const first = one.found[0].bytes;
for (let i = 45 - 16; i < 52 - 16; i++)
  if (first[i] !== 0) fail(`${joined}: byte ${16 + i} is ${first[i]}`);
const made = new WebAssembly.Instance(one.module, {});
// the lengths 3, 6 and 5; a buffer of zeros; "fourth"'s f; the end of
// the room; the last prime; "x"'s length; and twice 1.5
if (made.exports.main() !== 17_000_000 + 102 * 10_000 + 1563 + 3)
  fail(`${joined} gives ${made.exports.main()}`);
if (made.exports.places() !== 16 + 24 + 36 + 48 + 52 + 64 + 4160 + 4176 + 4192)
  fail(`${joined} places its data otherwise: ${made.exports.places()}`);

const two = pieces(shared);
if (two.found.length !== 1 || two.found[0].where !== -1)
  fail(`${shared} keeps ${two.found.length} pieces of data aside`);

console.log(`data that is placed side by side is one piece of the ` +
            `module's: seven in three, and two that a shared memory ` +
            `keeps aside in one`);
