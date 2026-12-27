// tools/repl-worker.mjs - a session, in a thread of its own: the half
// of tools/repl.mjs that holds the compiler and what it builds, so that
// the terminal goes on answering the keys while a statement runs.
//
// The compiler is the one in schwa (schwa/repl.schwa, which ./build
// repl makes), a module beside the session's own: it is sent each
// statement, and answers with pieces, small modules, and with what to
// run. Making the pieces and running them is the session's host, the
// same that a browser has (host/js/ggg-session.js), with Node's
// functions for the pieces to call (host/node/node.mjs). So a session
// here may start threads (ggg/thread.schwa), each a worker, which
// host/node-sdl/browser.mjs makes as a browser does.
//
// A checked session uses unshared memory and has no interrupt word.
// The ordinary session is interruptible on shared memory. Its
// code looks at a word of the memory wherever it goes round, and the
// terminal's thread, which is told where the word is, raises bit 1 of
// it to have what runs stopped, and the top bit too to have it stopped
// at once (ggg/host.schwa says the bits).
//
// A session may have sessions below it (schwa/session.schwa), each
// with a memory and a table of its own, and its own pieces' exports:
// one begins with every piece that the session above it was given, in
// order, and then is given what the compiler says is for it. Only the
// one that statements are for runs, and only then.
//
// It is sent { begin } and then { statement: text }, { child: text },
// { use: n }, { endSession: n }, { load: text } or { in: text }, one at
// a time, and answers each with { say: line } for every line to write,
// and then { done, at }, where `at` is the number of the session that
// statements are for.
import { parentPort, workerData } from 'node:worker_threads';
import '../host/node-sdl/browser.mjs';
import { nodeImports } from '../host/node/node.mjs';
import { session } from '../host/js/ggg-session.js';
import { chezSession, schwaSession } from './session.mjs';

const { libraries, chez, checked } = workerData;
const say = (line) => parentPort.postMessage({ say: line });

// A session as this host has it: its own host; the word that is raised
// to stop what runs, once there is one; and the lines it was sent that
// it has not done yet, which `done` is told of.
function sessionNew(label, above) {
  const one = { label, above, word: undefined, done: null };
  one.host = session({
    string: () => '',
    said: (kind, text) => say(text),
    ran: () => one.done(),
    imports: (piece, memory, kept) =>
      nodeImports(piece, () => memory, [], memory, kept),
    word: (buffer, byte) => { one.word = new Int32Array(buffer, byte, 1); },
  });
  return one;
}

// The sessions by their numbers, and the one that statements are for.
const sessions = [sessionNew('(repl)', -1)];
let at = 0;

// Has a session do some lines, each its words, and returns once it has.
const does = (one, lines) => new Promise((done) => {
  one.done = done;
  one.host.lines(lines);
});

// Tells the terminal which word stops the session that runs, if it is
// another than it was told last.
let told;
function tell() {
  const { word } = sessions[at];
  if (word && word !== told) {
    told = word;
    parentPort.postMessage({ word: { buffer: word.buffer,
                                     at: word.byteOffset } });
  }
}

// -- the compiler

// The terminal can raise the same word while Wasm is expanding a form.
// Consume both stop bits, preserving the threads' bell and end bits.
function cancelled() {
  const { word } = sessions[at];
  if (!word || !(Atomics.load(word, 0) & 1)) return false;
  Atomics.and(word, 0, ~(1 | 1 << 31));
  return true;
}

const options = checked
  ? libraries : ['(interruptible)', '(shared-memory 16384)', ...libraries];
const compiler = chez
  ? chezSession(libraries)
  : schwaSession(options, undefined, undefined, cancelled);

let count = 0;                          // how many pieces there were

// Does what the compiler answered. A piece is for the session that
// statements are for, or for those that the line before it says.
async function act(answers) {
  let to;
  for (const answer of answers) {
    const line = answer.split('\t');
    const [what, a, b, c] = line;
    if (what === 'piece') {
      const bytes = Buffer.from(b, 'hex');
      const piece =
        ['piece', a, new WebAssembly.Module(bytes), bytes, ++count];
      for (const n of to ?? [at]) await does(sessions[n], [piece]);
      to = undefined;
    } else if (what === 'forget') {
      // pieces that nothing needs any more, by their numbers
      const numbers = a.split(' ').map(Number);
      for (const n in sessions) sessions[n].host.forget(numbers);
    } else if (what === 'to') {
      to = a.split(' ').map(Number);
    } else if (what === 'session') {
      // a session below another, which has what that one was given
      const s = sessionNew(b, Number(c));
      await does(s, sessions[s.above].host.pieces.map(
        ([library, module, number]) =>
          ['piece', library, module, undefined, number]));
      sessions[a] = s;
      at = Number(a);
    } else if (what === 'end') {
      // a session and those below it, which come after it: statements
      // are for the one above it, if they were for one of them
      const ended = a.split(' ').map(Number);
      if (ended.includes(at)) at = sessions[ended[0]].above;
      for (const n of ended) {
        sessions[n].host.end();
        delete sessions[n];
      }
    } else await does(sessions[at], [line]);
  }
}

// What the terminal asks, as the compiler is asked it: a statement, or
// what a line that begins with a colon says.
function answered(asked) {
  if (asked.begin) return compiler.begun;
  if (asked.child !== undefined) return compiler.child(asked.child);
  if (asked.use !== undefined) return compiler.use(asked.use);
  if (asked.endSession !== undefined) {
    return compiler.endSession(asked.endSession);
  }
  if (asked.load !== undefined) return compiler.load(asked.load);
  if (asked.in !== undefined) return compiler.in(asked.in);
  return compiler.statement(asked.statement);
}

parentPort.on('message', async (asked) => {
  if (asked.end) {
    compiler.end();
    for (const one of sessions) one?.host.end();
    parentPort.close();
    return;
  }
  const answers = await answered(asked);
  if (asked.use !== undefined && answers.length === 0) at = asked.use;
  await act(answers);
  // The compiler owns header validation, including checked imports.
  if (asked.begin && answers.some(a => a.startsWith('error\t'))) {
    parentPort.postMessage({ refused: true });
    return;
  }
  tell();
  parentPort.postMessage({ done: true, at });
});
