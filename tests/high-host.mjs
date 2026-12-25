// tests/high-host.mjs - what the hosts in JavaScript do of an address past
// 2 GB, which comes from a module as an i32 below 0: the functions that
// a browser's host and a window's give a module, each called here as a
// module calls it, on a memory of 2.5 GB that is all but untouched.
// Node's own host is tried by tests/high-host.schwa (tests/programs.sh).
import { args, files, listInto } from '../host/js/ggg-file.js';
import { fonts } from '../host/js/ggg-font.js';
import { Net, netGroups } from '../host/js/ggg-net.js';
import { stringAt } from '../host/js/ggg-thread.js';

const memory = new WebAssembly.Memory({ initial: 40000 });
const base = 2 ** 31 + 4096;
const of = () => memory;
const seen = (at, n) => new Uint8Array(memory.buffer, at, n);
const string = (at) => stringAt(memory, at);
const wrong = [];
const want = (what, holds) => { if (!holds) wrong.push(what); };

// Writes a string at a place past 2 GB, and returns its address as a
// module gives it.
let top = base;
function put(text) {
  const bytes = new TextEncoder().encode(text);
  const at = top;
  new DataView(memory.buffer).setUint32(at, bytes.length, true);
  seen(at + 4, bytes.length).set(bytes);
  top = (at + 4 + bytes.length + 15) & ~15;
  top >>>= 0;
  return at | 0;
}
const room = (n) => {
  const at = top;
  top += (n + 15) & ~15;
  return at | 0;
};
const text = (at, n) => new TextDecoder().decode(seen(at >>> 0, n));

want('a string', string(put('a häuser')) === 'a häuser');

const tree = files(new URL('..', import.meta.url), string, of);
const path = put('tests/fixtures/folder/a.txt');
const n = tree.size(path);
let to = room(n);
want('a file read', n > 0 && tree.read(path, to, n) === n &&
     seen(to >>> 0, n).some((b) => b !== 0));
to = room(4096);
const list = tree.list(put('tests/fixtures/folder'), to, 4096);
want('a folder listed', list > 0 &&
     new DataView(memory.buffer).getUint32(to >>> 0, true) > 0);
to = room(4096);
want('a folder listed, by Node', listInto(memory, 'tests', to, 1 << 20) > 0 &&
     new DataView(memory.buffer).getUint32(to >>> 0, true) > 0);
top += 1 << 20;

to = room(16);
args(['one', 'zwölf'], of).read(1, to);
want('an argument', text(to, 6) === 'zwölf');

to = room(32);
netGroups(new Net(), of, string).random(to, 32);
want('random bytes', seen(to >>> 0, 32).some((b) => b !== 0));

// a canvas that says every glyph is 5 wide, for what the fonts write
globalThis.OffscreenCanvas = class {
  getContext() {
    return {
      clearRect() {}, fillText() {},
      measureText: () => ({
        width: 5, fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 3,
        actualBoundingBoxLeft: 0, actualBoundingBoxRight: 5,
        actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 0,
      }),
    };
  }
};
const its = fonts(string, of);
const family = put('serif');
to = room(28);
its.load(family, 12, 400, to);
want("a font's lines", new Float32Array(memory.buffer, to >>> 0, 1)[0] === 9);
its.glyph(family, 12, 400, 65, to);
want('a glyph', new Float32Array(memory.buffer, to >>> 0, 7)[6] === 5);

// and what is below 2 GB is where it was
want('the first 64 KB', seen(0, 65536).every((b) => b === 0));

if (wrong.length) {
  console.log('FAIL past 2 GB, of the hosts in JavaScript: ' +
              wrong.join(', '));
  process.exit(1);
}
console.log('and so have the functions of the hosts in JavaScript, called with \
addresses past 2 GB: strings, files, folders, arguments, random bytes, fonts');
