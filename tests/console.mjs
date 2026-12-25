// tests/console.mjs - the console app (apps/console.schwa) with no
// screen: it is sent keys, a paste, clicks and frames as a host sends
// them, and what it would show is read as a text (its "seen").
//
//   node tests/console.mjs out/console.wasm
//
// The host here is Node's, with the session's own (host/js/ggg-session.js),
// the same that a browser's worker has. The GPU and the fonts are
// stand-ins: a frame is counted, and every glyph is 8 pixels wide. What
// the session draws is counted too, and its first record's place read.
// A second thread stands in for the page, which raises the word that a
// running statement looks at whenever it sends something: so the
// statement waits, and this thread goes on with its keys.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { nodeImports, nodeMemory } from '../host/node/node.mjs';
import { LOGGED, session } from '../host/js/ggg-session.js';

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
let shaded = '';                // the session's shader, as it was given
let given = 0;                  // how often it was
const order = [];               // what came of the session, in order: a
                                // shader, and what its code logged
// what the session drew last: how many frames, records, and where the
// first record's left edge is
const drew = { frames: 0, records: 0, left: 0 };
const told = new Int32Array(new SharedArrayBuffer(4));
let page;                               // the thread that raises the word
function give(text) {
  const bytes = new TextEncoder().encode(text);
  new Uint8Array(memory.buffer, app.room(bytes.length), bytes.length)
    .set(bytes);
}
// Fonts of a memory: every glyph 8 wide, in a line 12 up and 4 down.
const font = (of) => ({
  reset() {},
  load(family, px, weight, out) {
    new Float32Array(of.buffer, out, 2).set([12, 4]);
  },
  glyph(family, px, weight, code, out) {
    new Float32Array(of.buffer, out, 7).set([0, 0, 8, 16, 0, 12, 8]);
    return 0;
  },
});
const groups = {
  // a host whose GPU takes WGSL, as the session's compiler is told
  gpu: { shading: () => 1, submit() { frames++; } },
  font: font(memory),
  clip: { offer: (s) => { offered = string(s); } },
  session: session({
    string,
    said(kind, text) {
      if (kind === LOGGED) order.push(text);
      give(text);
      app.said(kind);
    },
    ran: () => app.ran(),
    // a piece has the GPU and fonts of what the session draws
    imports: (piece, shared, kept) => nodeImports(
      piece, () => shared, [], shared, {
        ...kept,
        gpu: {
          shading: () => 1,
          submit(by, recordsAt, count) {
            drew.frames++;
            drew.records = count;
            drew.left = count
              ? new Float32Array(shared.buffer, recordsAt + 8, 1)[0] : 0;
          },
        },
        font: font(shared),
      }),
    // the shader of what the session draws, as its compiler wrote it
    shader(code) {
      shaded = code;
      given++;
      order.push('a shader');
    },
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
// the app says where the session's drawing is shown, and the session is
// asked for a frame of that size
const { pane } = groups.session;
groups.session.pane = (x, y, w, h, at) => pane(w, h, 1, at);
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

// Waits until the session's lines have one, and returns what is seen;
// or one that has a text in it.
async function untilOne(is, line) {
  for (let tries = 0; tries < 500; tries++) {
    const now = seen();
    if (now.lines.some(is)) return now;
    await turn(10);
  }
  return fail(`the console never said "${line}"; its lines:\n`
              + seen().lines.join('\n'));
}
const until = (line) => untilOne((one) => one === line, line);
const untilSaid = (part) => untilOne((one) => one.includes(part), part);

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
// and on through one of two lines, wherever the cursor is in it
key(UP);
want('the one before that', seen().typed,
     '(func (quad [x i32]) -> i32\n  (twice (twice x)))');
key(UP);
want('and the one before that', seen().typed, '(twice 21)');
key(4);                                 // Down
key(4);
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

// a click on a definition says what it was made of, and what of it:
// the definitions are under what the session draws, a line of 19 each
const defined = now.has.findIndex((line) => line.startsWith('func quad'));
app.pointer(1, 1100, 463 + 19 * defined + 4, 0);
app.pointer(2, 1100, 463 + 19 * defined + 4, 0);
now = seen();
if (!now.about.includes('made of:twice')
    || !now.about.some((line) => line.includes('(twice (twice x))'))) {
  fail(`what is told of quad:\n${now.about.join('\n')}`);
}

// what is recompiled because of another statement is still shown with
// the statement that made it
type('(const base 2)');
key(RETURN);
type('(const twice-base (* 2 base))');
key(RETURN);
type('(const base 3)');
key(RETURN);
now = await until('0 recompiled: twice-base');
const again = now.has.findIndex((line) => line.startsWith('const twice-base'));
app.pointer(1, 1100, 463 + 19 * again + 4, 0);
app.pointer(2, 1100, 463 + 19 * again + 4, 0);
now = seen();
if (!now.has.includes('const twice-base 6')
    || !now.about.includes('made of:base')
    || !now.about.includes(':(const twice-base (* 2 base))')) {
  fail(`what is told of twice-base:\n${now.about.join('\n')}`);
}
app.pointer(1, 1100, 463 + 19 * again + 4, 0);
app.pointer(2, 1100, 463 + 19 * again + 4, 0);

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

// ---- what the session draws
// The session has the shell: its frames are asked for as this app's are
// drawn, and until it defines app-draw they are empty.
const frameAndTurn = async (n = 3) => {
  for (let i = 0; i < n; i++) {
    frame();
    await turn(5);
  }
};
await frameAndTurn();
if (drew.frames === 0 || drew.records !== 0) {
  fail(`before app-draw: ${JSON.stringify(drew)}`);
}
type('(impl (app-draw [w f32] [h f32])');
key(RETURN);
type('(fill-box 20.0 10.0 50.0 50.0 (rgb #xff0000)))');
key(RETURN);
await until('0 implemented app-draw');
await frameAndTurn();
want('what the session draws', [drew.records, drew.left].join(), '1,20');

// made to move: a frame moves it, and it is drawn where it is
type('(var x f32 0.0)');
key(RETURN);
type('(impl (app-frame [t f64]) (set! x (+ x 5.0)))');
key(RETURN);
type('(impl (app-draw [w f32] [h f32])');
key(RETURN);
type('(fill-box x 10.0 50.0 50.0 (rgb #xff0000)))');
key(RETURN);
await until('0 reimplemented app-draw');
await frameAndTurn();
const was = drew.left;
await frameAndTurn();
if (!(drew.left > was && was > 0)) {
  fail(`it doesn't move: from ${was} to ${drew.left}`);
}

// changed as it moves: another box, and it goes on from where it was
type('(impl (app-draw [w f32] [h f32])');
key(RETURN);
type('(fill-box x 10.0 50.0 50.0 (rgb #x00ff00))');
key(RETURN);
type('(fill-circle x 100.0 20.0 (rgb #x0000ff)))');
key(RETURN);
await until('0 reimplemented app-draw');
await frameAndTurn();
if (drew.records !== 2 || !(drew.left > was)) {
  fail(`after it was changed: ${JSON.stringify(drew)}, and was ${was}`);
}

// what never ends is stopped, and is asked for no more frames until
// something is entered
type('(impl (app-draw [w f32] [h f32]) (loop again (br again)))');
key(RETURN);
await until('0 reimplemented app-draw');
await frameAndTurn(6);
const stuck = drew.frames;
await frameAndTurn();
if (drew.frames !== stuck) fail('frames came of a loop that never ends');
key(ESCAPE);
await until('4 what the session draws: it was stopped');
await frameAndTurn();
if (drew.frames !== stuck) fail('it was asked for frames after it stopped');
type('(impl (app-draw [w f32] [h f32]) (drop (i32.load ((@ i32) -4))))');
key(RETURN);
await until('4 what the session draws: it stopped: memory access out of '
            + 'bounds');
type('(impl (app-draw [w f32] [h f32]) (fill-box x 0.0 9.0 9.0 (rgb 255)))');
key(RETURN);
await until('0 reimplemented app-draw');
await frameAndTurn();
if (drew.frames === stuck || drew.records !== 1) {
  fail(`after it was mended: ${JSON.stringify(drew)}`);
}

// the pointer over what the session draws is the session's app's, at
// its place there: the right half begins at 600, and a pixel of edge
type('(impl (app-frame [t f64]) (nop))');
key(RETURN);
type('(impl (app-pointer [what i32] [px f32] [py f32] [button i32])');
key(RETURN);
type('(set! x px))');
key(RETURN);
await until('0 implemented app-pointer');
app.pointer(0, 800, 100, 0);
await frameAndTurn();
want('where the pointer is, to the session', drew.left, 199);

// the hooks that the session gave their bodies are among what it has
if (!seen().has.includes('hook app-draw [w f32] [h f32] of (ggg shell)')) {
  fail(`app-draw is not among what the session has:\n${seen().has.join('\n')}`);
}

// the session's compiler wrote the shader of what it draws, for a host
// that takes WGSL: its two stages, of the library's functions
if (!shaded.includes('@vertex') || !shaded.includes('@fragment')
    || !shaded.includes('// rec-pixel')) {
  fail(`the session's shader is not what it should be: ${
    shaded.slice(0, 200)}`);
}

// a function of the session's that colors pixels, a paint: it is in
// the shader that draws records once something paints with it, which
// takes its value, and the shaders are rewritten, with the
// session's function and the GPU's own sine
let shadedWas = shaded;
type('(func (glow [p f32x2] [with f32x4]) -> f32x4');
key(RETURN);
type('(f32x4 (* 0.5 (+ 1.0 (sin (lane p 0)))) 0.25 0.5 1.0))');
key(RETURN);
await until('0 defined glow');
want('a function that no shader has changes none',
     shaded === shadedWas, true);
type('(impl (app-draw [w f32] [h f32])');
key(RETURN);
type('(fill-box 0.0 0.0 w h (shaded glow 0.0 0.0 0.0 0.0)))');
key(RETURN);
// which is said, with what of the session's own the shaders have now:
// nothing in how those are defined says that they run on the GPU
await until('0 the shader rec-shader is rewritten, with glow');
if (shaded === shadedWas || !shaded.includes('// glow')
    || !shaded.includes('sin(') || !shaded.includes('switch ')) {
  fail('the shader was not rewritten with the session\'s function');
}
if (!seen().has.includes(
  'func glow [p f32x2] [with f32x4] -> f32x4, in rec-shader')) {
  fail(`glow is not marked as a shader's:\n${seen().has.join('\n')}`);
}
// defined again, the function is another in the shader too
shadedWas = shaded;
type('(func (glow [p f32x2] [with f32x4]) -> f32x4 (f32x4 0.75))');
key(RETURN);
await until('0 redefined glow');
if (shaded === shadedWas || shaded.includes('sin(')) {
  fail('the shader was not rewritten as its function was defined');
}
// and what a GPU can't do is refused there, the shaders left as they
// were
shadedWas = shaded;
type('(func (glow [p f32x2] [with f32x4]) -> f32x4');
key(RETURN);
type('(f32x4 (f32 (i32.load ((@ i32) 64)))))');
key(RETURN);
await until('1 then the shader rec-shader no longer builds:');
// with how the shader comes to have the function that it can't
if (!seen().lines.some((line) => line.includes(
  'it is in rec-shader by way of rec-pixel, paint-at, shaded-at, glow'))) {
  fail(`the refusal doesn't say the way:\n${seen().lines.join('\n')}`);
}
want('a shader that was refused is not sent', shaded === shadedWas, true);
type('(lane (glow (f32x2 1.0 2.0) (f32x4 0.0)) 0)');
key(RETURN);
await until('2 0.75');

// a library that is refused leaves the session none of its shaders,
// which a GPU could not do: what is defined next would be refused for it
shadedWas = shaded;
type('(import (tests fixtures mistaken))');
key(RETURN);
await until('1 tests/fixtures/mistaken.schwa:29: nothing-says-this is not '
            + 'defined');
type('(func (after-it [x i32]) -> i32 (+ x 1))');
key(RETURN);
await until('0 defined after-it');
want('nothing of a refused library is sent', shaded === shadedWas, true);
// a statement that only runs may be the first to paint with a function:
// the host has the shader with it before the statement's code runs, as
// what that draws may be drawn once
type('(func (dots [p f32x2] [with f32x4]) -> f32x4 (f32x4 0.5))');
key(RETURN);
await until('0 defined dots');
const wereGiven = given;
order.length = 0;
const paint = (by) => `(drop (shaded ${by} 0.0 0.0 0.0 0.0))`;
type(`(begin (log "it paints") ${paint('dots')} 101)`);
key(RETURN);
await until('2 101');
want('a paint that a statement only runs with is in the shader',
     given - wereGiven === 1 && shaded.includes('// dots'), true);
want('the shader is given before what paints by it runs',
     order.join(', '), 'a shader, it paints');
await until('0 the shader rec-shader is rewritten, with glow, dots');
// but not again for one that paints with it again, nor for one that
// takes the value of a function that is no paint
type(`(begin ${paint('dots')} 102)`);
key(RETURN);
await until('2 102');
type('(signature (step-of [x i32]) -> i32)');
key(RETURN);
await until('0 defined step-of');
type('(func (next-of [x i32]) -> i32 (+ x 1))');
key(RETURN);
await until('0 defined next-of');
type('(step-of (function step-of next-of) 102)');
key(RETURN);
await until('2 103');
want('a statement with no new paint gives no shader', given - wereGiven, 1);
// such a function that is defined again as a paint is another: the value
// that was taken is the old one's still, and nothing has the new one's
type('(func (next-of [p f32x2] [with f32x4]) -> f32x4 (f32x4 0.25))');
key(RETURN);
await until('0 redefined next-of');
want('a function whose value nothing has taken is in no shader',
     given - wereGiven, 1);
// until something paints with it
type(`(begin ${paint('next-of')} 103)`);
key(RETURN);
await until('0 the shader rec-shader is rewritten, with glow, dots, next-of');

// one that paints with what a GPU can't do is refused, and is not run;
// and the session is as it was: what comes after it is not refused for
// that paint, whose value nothing has taken
type('(func (peeks [p f32x2] [with f32x4]) -> f32x4');
key(RETURN);
type('(f32x4 (f32 (i32.load ((@ i32) 64)))))');
key(RETURN);
await until('0 defined peeks');
order.length = 0;
type(`(begin (log "it peeks") ${paint('peeks')} 104)`);
key(RETURN);
await untilSaid('by way of rec-pixel, paint-at, shaded-at, peeks');
type(`(func (peeking) ${paint('peeks')})`);
key(RETURN);
type('(+ 100 5)');
key(RETURN);
await until('2 105');
type('(func (paints-on) -> i32 106)');
key(RETURN);
await until('0 defined paints-on');
want('a statement that is refused is not run', order.join(', '), '');
want('and gives no shader', given - wereGiven, 2);

// one that is refused once its shader is written, for more memory than
// the session has, gives no shader either: and the session knows that
// the host hasn't got it, which it gives with the next that paints so
type('(buffer vast i32 5000000)');
key(RETURN);
await until('0 defined vast');
type('(func (hoops [p f32x2] [with f32x4]) -> f32x4 (f32x4 0.125))');
key(RETURN);
await until('0 defined hoops');
type(`(begin ${paint('hoops')} (i32 vast))`);
key(RETURN);
await untilSaid('pages of memory, and has 256 for that');
type('(+ 100 9)');
key(RETURN);
await until('2 109');
want('what is refused for its memory gives no shader', given - wereGiven, 2);
want('nor is it said to be in one', seen().has.includes(
  'func hoops [p f32x2] [with f32x4] -> f32x4'), true);
order.length = 0;
type(`(begin (log "hoops") ${paint('hoops')} 110)`);
key(RETURN);
await until('2 110');
want('and the next that paints so gives it', order.join(', '),
     'a shader, hoops');
// so it is of a statement that defines a function of the shader's again
const hoops = (gray, more) => '(begin (func (hoops [p f32x2] [with f32x4])'
  + ` -> f32x4 (f32x4 ${gray})) (func (at-most) -> i32 ${more}))`;
type(hoops(0.625, '(i32 vast)'));
key(RETURN);
type('(+ 100 11)');
key(RETURN);
await until('2 111');
want('a paint defined again in vain gives no shader', given - wereGiven, 3);
type(hoops(0.625, '112'));
key(RETURN);
await until('0 redefined hoops');
want('and does where it is not in vain',
     given - wereGiven === 4 && shaded.includes('0.625'), true);

// a library that is imported gives the shader bodies of its own, and
// the import itself has the shader rewritten
type('(import (ggg transform) (ggg record))');
key(RETURN);
await until('0 imported (ggg transform) (ggg record)');
want('an import that fills a hook of the shader\'s gives the shader',
     given - wereGiven === 5 && shaded.includes('// glyph-cover'), true);
// one with a paint that a GPU can't do is imported all the same, since
// its libraries are loaded by then: the paint is in no shader, which is
// said, and what comes after it is not refused for it
type('(import (tests fixtures peeking))');
key(RETURN);
await until('0 imported (tests fixtures peeking)');
await until('0 the shaders are left as they were, because then the shader '
            + 'rec-shader no longer builds:');
type('(seven-of 20)');
key(RETURN);
await until('2 140');
type('(func (paints-yet) -> i32 108)');
key(RETURN);
await until('0 defined paints-yet');
want('its paint gives no shader', given - wereGiven, 5);
// and so does a hook of it that the session fills, though a shader was
// refused since the last was written
type(`(func (peeking) ${paint('peeks')})`);
key(RETURN);
type('(func (still-on) -> i32 107)');
key(RETURN);
await until('0 defined still-on');
want('no shader comes of what is refused', given - wereGiven, 5);
// a body for that hook which calls no paint, refused for its memory,
// leaves the shader that the host has: a paint that is new goes in it
type('(func (rings [p f32x2] [with f32x4]) -> f32x4 (f32x4 0.375))');
key(RETURN);
await until('0 defined rings');
type('(begin (impl (rec-pixel [at f32x4] [head i32] [paint i32]');
key(RETURN);
type('[box f32x4] [ab f32x2]) -> f32x4 at) (func (at-most) -> i32');
key(RETURN);
type('(i32 vast)))');
key(RETURN);
type('(+ 100 15)');
key(RETURN);
await until('2 115');
type(`(begin ${paint('rings')} 116)`);
key(RETURN);
await until('2 116');
want('a paint after a hook\'s body that was refused',
     given - wereGiven === 6 && shaded.includes('// rings'), true);
type('(impl (rec-pixel [at f32x4] [head i32] [paint i32] [box f32x4]');
key(RETURN);
type('[ab f32x2]) -> f32x4 (if head (dots (f32x2 0.0) box) at))');
key(RETURN);
await until('0 the shader rec-shader is rewritten, with dots, rec-pixel');

// where a function can run is said as it is defined, with what makes
// it so, by name: one that sets a global is the CPU's alone, and one
// of numbers alone is said nothing of
type('(var level f32 0.0)');
key(RETURN);
await until('0 defined level');
type('(func (raise [by f32]) (set! level (+ level by)))');
key(RETURN);
await until('0 cpu-only: raise (reads level, a global; sets level, a global)');
type('(func (doubled [x f32]) -> f32 (* x 2.0))');
key(RETURN);
await until('0 defined doubled');
if (seen().lines.some((line) => line.includes('-only: doubled'))) {
  fail('a function of numbers was said to run on one side only');
}

// a shader that computes, of the session's own: a buffer of the GPU's
// is a memory, a function that goes to it is shader-only, which
// is said, and the session's own code has no use of it; the shader is
// named, and it alone is given to the host, which has the shader that
// draws records as it is
type('(shader-memory cells i32)');
key(RETURN);
await until('0 defined cells');
type('(func (fill [x i32] [y i32]) (i32.store (+ cells x) (+ x y)))');
key(RETURN);
await until('0 shader-only: fill (goes to cells, a shader\'s memory)');
type('(fill 1 2)');
key(RETURN);
await until('1 what is run here is run on the CPU, and this calls fill, '
            + 'shader-only itself');
// the module's memory that one of them names is the GPU's to no end,
// and is not kept: there is no room for it, and what comes next is not
// refused
type('(func (fills [x i32] [y i32]) (i32.store (+ cells x) (i32 vast)))');
key(RETURN);
await untilSaid('defined fills');
type('(+ 100 14)');
key(RETURN);
await until('2 114');
// a shader that names no function is refused, and is none from then on:
// what is defined next is not refused for it, and gives no shader
type('(shader filling nothing-of)');
key(RETURN);
await untilSaid('shader filling: what it names are to be functions of');
const thenGiven = given;
type('(func (goes-on) -> i32 113)');
key(RETURN);
await until('0 defined goes-on');
want('a shader that was refused is not given later', given, thenGiven);
shadedWas = shaded;
type('(shader filling fill)');
key(RETURN);
await until('0 the shader filling is written, with fill');
if (!seen().has.includes('shader filling computes, by fill')
    || !seen().has.includes('func fill [x i32] [y i32], in filling')) {
  fail(`the shader and its function are not shown:\n${
    seen().has.join('\n')}`);
}
if (!/^\/\/! shader 1 filling computes$/m.test(shaded)
    || !/^\/\/! memory 0 cells writes$/m.test(shaded)
    || !shaded.includes('@compute')) {
  fail(`the session's shader that computes is not written:\n${
    shaded.slice(shaded.indexOf('//! shader 1'), 400)}`);
}
if (/^\/\/! shader 0 /m.test(shaded)) {
  fail('a shader that is as it was is given to the host again');
}
type('filling');
key(RETURN);
await until('2 1');
// what a shader has is said in the order that it was defined in,
// whatever else was typed before
type('(begin (func (zeta [x i32]) -> i32 (+ x 1))');
key(RETURN);
type('(func (mid [x i32]) -> i32 (* 2 (zeta x)))');
key(RETURN);
type('(func (early [x i32]) -> i32 (- (mid x) 3))');
key(RETURN);
type('(func (fill [x i32] [y i32]) (i32.store (+ cells x) (early y))))');
key(RETURN);
await until('0 the shader filling is rewritten, with zeta, mid, early, fill');
// and a function that could run nowhere is refused, with both reasons
type('(func (mixed [x i32]) (i32.store cells (i32 level)))');
key(RETURN);
await until('1 mixed could run nowhere: it goes to cells, a shader\'s '
            + 'memory, which only a shader does; and it reads level, a '
            + 'global, which no shader does');

// a library that a mistake kept from loading leaves no shader behind:
// mended and imported again, its shader is the session's once
mkdirSync('out/mended', { recursive: true });
const shading = (rest) => writeFileSync('out/mended/shading.schwa',
  `(library (out mended shading) (layer 5) (import (ggg base)))
(shader-memory pool i32)
(func (pour [x i32] [y i32]) (i32.store (+ pool x) (+ x y)))
(shader pouring pour)
${rest}`);
shading('(func (wrong [x nope]))\n');
type('(import (out mended shading))');
key(RETURN);
await until('1 out/mended/shading.schwa:5: nope is not a type');
shading('');
type('(import (out mended shading))');
key(RETURN);
await until('0 imported (out mended shading)');
want('the shader of a library that was mended is given once',
     shaded.match(/^\/\/! shader \d+ pouring/mg)?.length, 1);
type('(shader again fill)');
key(RETURN);
await until('0 the shader again is written, with zeta, mid, early, fill');
want('and is not given again', /pouring/.test(shaded), false);

// a paste of several statements with a mistake among them: those before
// it are made, a variable, a function and a shader, and are there to be
// used; it and those after it are not
give('(var kept i32 70)\n'
     + '(func (more [x i32]) -> i32 (+ kept x))\n'
     + '(shader-memory spots i32)\n'
     + '(func (spot [x i32] [y i32]) (i32.store (+ spots x) y))\n'
     + '(shader spotting spot)\n'
     + '(no-such-thing 1)\n'
     + '(var late i32 1)');
app.paste();
key(RETURN);
now = await until('1 no-such-thing is not defined');
for (const line of ['0 defined kept', '0 defined more',
                    '0 the shader spotting is written, with spot']) {
  if (!now.lines.includes(line)) {
    fail(`before a mistake in a paste, "${line}" is not among:\n${
      now.lines.join('\n')}`);
  }
}
if (!/^\/\/! shader 4 spotting computes$/m.test(shaded)) {
  fail('a shader before a mistake in a paste is not given to the host');
}
if (now.has.some((line) => line.startsWith('var late'))) {
  fail('what comes after a mistake in a paste was defined');
}
type('(more 7)');
key(RETURN);
await until('2 77');
type('(+ spotting kept)');
key(RETURN);
await until('2 74');
type('late');
key(RETURN);
await until('1 late is not defined');

// An app that goes on saying things has the last of them kept, the last
// 5000 at least, and takes no more memory for them. The line that is
// picked stays so as the oldest go, and so does each line's place.
let count = 0;
const says = (n) => {
  for (let i = 0; i < n; i++) {
    give(`line ${++count} of an app that says one a frame`);
    app.said(0);
    if (i % 50 === 0) frame();
  }
  frame();
};
const click = (y) => {
  offered = '';
  app.pointer(1, 100, y, 0);
  app.pointer(2, 100, y, 0);
  frame();
  return Number(offered.match(/^line (\d+) of/)?.[1] ?? 0);
};
says(5980 - seen().lines.length);
while (seen().lines.length > 5900) {
  if (seen().lines.length > 6100) fail('a console keeps every line');
  click(450);                           // the line there, and no more
  says(1);
  want('the picked line, clicked again', click(450 - 19), 0);
}
const kept = seen().lines.length;
if (kept < 5000) fail(`a console keeps ${kept} lines, and not 5000`);
const there = click(450);
says(7);
want('the line in its place, once 7 more are said', click(450), there + 7);
click(450);
says(20000);
const held = memory.buffer.byteLength;
says(60000);
want('the last line', seen().lines.at(-1),
     `0 line ${count} of an app that says one a frame`);
want('the memory after 60000 lines more', memory.buffer.byteLength, held);

// SEEN=1 shows what the console had at the end
if (process.env.SEEN) console.log(string(app.seen()));
await page.terminate();
console.log('the console defines, runs, edits, pastes, tells of a '
            + 'definition, stops what runs, shows what a session draws '
            + 'as it is changed, has its shaders rewritten, and keeps '
            + 'the last lines of an app that never stops saying them');
