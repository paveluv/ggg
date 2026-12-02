// tests/console.mjs - the console app (apps/console.schwa) with no
// screen: it is sent keys, a paste, clicks and frames as a host sends
// them, and what it would show is read as a text (its "seen").
//
//   node tests/console.mjs out/console.wasm
//
// The host here is Node's, with the session's own (host/ggg-session.js),
// the same that a browser's worker has. The GPU and the fonts are
// stand-ins: a frame is counted, and every glyph is 8 pixels wide. A
// second thread stands in for the page, which raises the word that a
// running statement looks at whenever it sends something: so the
// statement waits, and this thread goes on with its keys.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { nodeImports, nodeMemory } from '../host/node.mjs';
import { session } from '../host/ggg-session.js';

const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };
const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const memory = nodeMemory(module);
const string = (at) => {
  const length = new Uint32Array(memory.buffer, at, 1)[0];
  return new TextDecoder().decode(
    new Uint8Array(memory.buffer, at + 4, length).slice());
};

let app;
let frames = 0;
let offered = '';
const told = new Int32Array(new SharedArrayBuffer(4));
let page;                               // the thread that raises the word
function give(text) {
  const bytes = new TextEncoder().encode(text);
  new Uint8Array(memory.buffer, app.room(bytes.length), bytes.length)
    .set(bytes);
}
const groups = {
  gpu: { shader() {}, submit() { frames++; } },
  font: {
    reset() {},
    // every glyph 8 wide, in a line 12 up and 4 down
    load(family, px, weight, out) {
      const table = new Float32Array(memory.buffer, out, 2 + 7 * 95);
      table[0] = 12;
      table[1] = 4;
      for (let i = 0; i < 95; i++) {
        table.set([0, 0, 8, 16, 0, 12, 8], 2 + 7 * i);
      }
    },
  },
  clip: { offer: (s) => { offered = string(s); } },
  session: session({
    string,
    said(kind, text) {
      give(text);
      app.said(kind);
    },
    ran: () => app.ran(),
    imports: (piece, shared, kept) =>
      nodeImports(piece, () => shared, [], shared, kept),
    word(buffer, at) {
      page = new Worker(`
        const { workerData: { buffer, at, told } } =
          require('node:worker_threads');
        const word = new Int32Array(buffer, at, 1);
        for (;;) {
          Atomics.wait(told, 0, 0, 2);
          Atomics.or(word, 0, 2);
        }
      `, { eval: true, workerData: { buffer, at, told } });
    },
  }),
};
app = new WebAssembly.Instance(
  module, nodeImports(module, () => memory, [], memory, groups)).exports;

// ---- what a host does

let t = 0;
const frame = () => app.frame(t += 16);
const turn = (ms = 0) => new Promise((go) => setTimeout(go, ms));
const key = (code, mods = 0) => app.key(code, mods);
const type = (text) => { for (const c of text) key(c.codePointAt(0)); };
const SHIFT = 1, CTRL = 2;
const LEFT = 1, UP = 3, HOME = 5, BACKSPACE = 8, RETURN = 13, ESCAPE = 27;

// What the app shows: the session's lines, the statement being typed,
// what the session has, and what is told of a definition.
function seen() {
  frame();
  const [lines, typed, has, about] = string(app.seen()).split('\n--\n');
  return { lines: lines.split('\n'), typed, has: has.split('\n'),
           about: (about ?? '').split('\n') };
}

// Waits until the session's lines have one, and returns what is seen.
async function until(line) {
  for (let tries = 0; tries < 500; tries++) {
    const now = seen();
    if (now.lines.includes(line)) return now;
    await turn(10);
  }
  return fail(`the console never said "${line}"; its lines:\n`
              + seen().lines.join('\n'));
}

const want = (what, got, wanted) => {
  if (got !== wanted) fail(`${what}: ${JSON.stringify(got)}, not `
                           + JSON.stringify(wanted));
};

app.resize(1200, 700, 1);
app.init();
frame();
frame();                                // the session begins

// a definition, and a form that is run
type('(func (twice [x i32]) -> i32 (* 2 x))');
key(RETURN);
let now = await until('0 defined twice');
want('what the session has', now.has[0], 'func twice [x i32] -> i32');
type('(twice 21)');
key(RETURN);
await until('2 42');

// a statement whose brackets are open goes on to a new line, as deep in
// as they are
type('(func (quad [x i32]) -> i32');
key(RETURN);
want('a statement not yet whole', seen().typed,
     '(func (quad [x i32]) -> i32\n  ');
type('(twice (twice x)))');
key(RETURN);
now = await until('0 defined quad');
if (!now.lines.includes('5 (func (quad [x i32]) -> i32')) {
  fail(`the statement's first line is not among:\n${now.lines.join('\n')}`);
}

// a mistake is said, and changes nothing
type('(nope 1)');
key(RETURN);
await until('1 nope is not defined');

// Up brings back the statement before; what was being typed comes back
type('(qu');
key(UP);
want('the statement before', seen().typed, '(nope 1)');
key(UP);
key(4);                                 // Down
key(4);
want('what was being typed', seen().typed, '(qu');

// what is chosen is what a copy takes; typing takes its place
key(LEFT, SHIFT);
key(LEFT, SHIFT);
seen();
want('what a copy takes', offered, 'qu');
type('twice 4)');
want('typed over what was chosen', seen().typed, '(twice 4)');
key(HOME);
key(HOME, CTRL);
for (let i = 0; i < 7; i++) key(127);   // Delete
key(BACKSPACE);                         // at the start: nothing to take
want('after deleting', seen().typed, '4)');
key(1, CTRL | SHIFT);
key(97, CTRL);                          // Control-A
key(BACKSPACE);
want('all taken out', seen().typed, '');

// a paste, of lines
give('(const rate 4)\r\n\t(const cost (* rate 5))\n');
app.paste();
want('what was pasted', seen().typed,
     '(const rate 4)\n  (const cost (* rate 5))\n');
key(RETURN);
now = await until('0 defined cost');
type('cost');
key(RETURN);
await until('2 20');

// a click on a definition says what it was made of, and what of it
const defined = now.has.findIndex((line) => line.startsWith('func quad'));
app.pointer(1, 1100, 14 + 21 + 6 + 21 * defined + 4, 0);
app.pointer(2, 1100, 14 + 21 + 6 + 21 * defined + 4, 0);
now = seen();
if (!now.about.includes('made of:twice')
    || !now.about.some((line) => line.includes('(twice (twice x))'))) {
  fail(`what is told of quad:\n${now.about.join('\n')}`);
}

// a statement that never ends is stopped, and the session goes on; this
// thread has its keys and frames meanwhile
type('(var turns i32 0)');
key(RETURN);
type('(func (spin) (loop again (inc! turns) (br again)))');
key(RETURN);
await until('0 defined spin');
type('(spin)');
key(RETURN);
await turn(60);
const before = frames;
for (let i = 0; i < 5; i++) {
  frame();
  await turn(5);
}
if (frames !== before + 5) fail('no frame was drawn while a statement ran');
if (seen().lines.includes('4 it was stopped')) fail('it stopped by itself');
type('(> turns 1000)');                 // typed while the other runs
key(ESCAPE);
await until('4 it was stopped');
key(RETURN);
await until('2 1');

// SEEN=1 shows what the console had at the end
if (process.env.SEEN) console.log(string(app.seen()));
await page.terminate();
console.log('the console defines, runs, edits, pastes, tells of a '
            + 'definition, and stops what runs');
