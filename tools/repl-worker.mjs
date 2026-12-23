// tools/repl-worker.mjs - a session, in a thread of its own: the half
// of tools/repl.mjs that holds the compiler and what it builds, so that
// the terminal goes on answering the keys while a statement runs.
//
// The compiler is the one in schwa (schwa/repl.schwa, which ./build
// repl makes), a module beside the session's own: it is sent each
// statement, and answers with pieces, small modules that this host
// makes, each on the session's one memory and its one table of
// functions, and with what to run. What a piece exports is kept by its
// library's name, for the pieces after it to import.
//
// The session is interruptible, on a memory that threads share: its
// code looks at a word of the memory wherever it goes round, and the
// terminal's thread, which is told where the word is, raises bit 1 of
// it to have what runs stopped (ggg/host.schwa says the bits).
//
// A session may have sessions below it (schwa/session.schwa), each
// with a memory and a table of its own, and its own pieces' exports:
// one begins with every piece that the session above it was given, in
// order, and then is given what the compiler says is for it. Only the
// one that statements are for runs, and only then.
//
// It is sent { begin } and then { statement: text }, { child: text },
// { use: n }, { endSession: n }, { load: text } or { in: text }, one at
// a time, and answers each with { say: line } for every line to write, and then
// { done, at }, where `at` is the number of the session that statements
// are for.
import { parentPort, workerData } from 'node:worker_threads';
import { nodeImports, nodeMemory } from '../host/node/node.mjs';
import { chezSession, schwaSession } from './session.mjs';

const { libraries, chez } = workerData;
const say = (line) => parentPort.postMessage({ say: line });

// What the host gives every piece of its own, besides what node.mjs
// gives: whether the host has just told the code to stop, which it
// asks with the bits of the word that were raised.
let stops = 0;
const host = {
  attention(raised) {
    if (raised & 1) stops++;
    return raised & 1;
  },
};

// A session as this host has it. What the compiler lays out goes in
// the memory's first pages, as many as it is told there are
// (schwa/link.schwa); the heap's come after them. The first piece says
// what memory the session is to have, if it is one that threads share.
// `kept` is what its pieces export, by their library's name; `word` the
// word that is raised to stop what runs, once there is one; `given`
// the pieces it was given, a library's name and a module each.
function sessionNew(label, above) {
  // as long as the pieces say, which is made longer as they come
  const table = new WebAssembly.Table({ element: 'anyfunc', initial: 1 });
  return { label, above, memory: undefined, table, word: undefined,
           kept: { session: { table }, host }, given: [] };
}

// The sessions by their numbers, and the one that statements are for.
const sessions = [sessionNew('(repl)', -1)];
let at = 0;

// Makes a piece of a session: an instance of the module, with what it
// imports found among the host's own and what the pieces before it in
// that session export.
function make(s, library, module) {
  for (const { module: from, name, kind } of
       WebAssembly.Module.imports(module)) {
    if (from.startsWith('(') && s.kept[from]?.[name] === undefined) {
      throw new Error(`${name} of ${from} is in no piece (a ${kind})`);
    }
  }
  const [mark] = WebAssembly.Module.customSections(module, 'interruptible');
  if (!s.memory) {
    s.memory = nodeMemory(module) ?? new WebAssembly.Memory({ initial: 256 });
    if (mark && s.memory.buffer instanceof SharedArrayBuffer) {
      s.word = new Int32Array(s.memory.buffer,
                              Number(new TextDecoder().decode(mark)), 1);
    }
  }
  // a session that can be stopped takes no piece that can't be
  if (s.word && !mark) {
    throw new Error(`a piece of ${library} is not interruptible`);
  }
  // the places that the piece fills and calls are in the table
  const [said] = WebAssembly.Module.customSections(module, 'table');
  const slots = said ? Number(new TextDecoder().decode(said)) : 1;
  if (s.table.length < slots) s.table.grow(slots - s.table.length);
  const memory = s.memory;
  const imports = nodeImports(module, () => memory, [], memory, s.kept);
  const { exports } = new WebAssembly.Instance(module, imports);
  Object.assign(s.kept[library] ??= {}, exports);
  s.given.push([library, module]);
}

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

// A float as the shortest number that is that float.
function shortest(x, float32) {
  if (!float32 || !Number.isFinite(x)) return String(x);
  for (let digits = 1; digits < 10; digits++) {
    const short = Number(x.toPrecision(digits));
    if (Math.fround(short) === x) return String(short);
  }
  return String(x);
}

function written(value, type) {
  switch (type) {
    case 'f32': return shortest(value, true);
    case 'reference': return value === null ? 'none' : 'a reference';
    default: return String(value);
  }
}

// Calls what a statement asked to have run, and writes its values. What
// was asked for before it began is not for it.
function run(types) {
  const { word, kept, label } = sessions[at];
  let result;
  if (word) Atomics.store(word, 0, 0);
  try {
    result = kept[label]['%run']();
  } catch (e) {
    say(e instanceof WebAssembly.Exception
      ? 'it threw, and nothing caught it'
      : e.message === 'unreachable' && stopped() ? 'it was stopped'
      : `it stopped: ${e.message}`);
    return;
  }
  if (types.length === 0) return;
  const values = types.length === 1 ? [result] : result;
  say(values.map((v, i) => written(v, types[i])).join(' '));
}

// Whether the host has just told the code to stop: its "attention" was
// asked with bit 1.
function stopped() {
  const was = stops;
  stops = 0;
  return was > 0;
}

const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
  c === 'n' ? '\n' : c === 't' ? '\t' : c);

// -- the compiler

const compiler = chez
  ? chezSession(libraries)
  : schwaSession(['(interruptible)', '(shared-memory 16384)', ...libraries]);

// Does what the compiler answered. A piece is for the session that
// statements are for, or for those that the line before it says.
function act(answers) {
  let to;
  for (const line of answers) {
    const [what, a, b, c] = line.split('\t');
    try {
      if (what === 'piece') {
        const module = new WebAssembly.Module(Buffer.from(b, 'hex'));
        for (const n of to ?? [at]) make(sessions[n], a, module);
        to = undefined;
      } else if (what === 'to') {
        to = a.split(' ').map(Number);
      } else if (what === 'session') {
        // a session below another, which has what that one was given
        const s = sessionNew(b, Number(c));
        for (const [library, module] of sessions[s.above].given) {
          make(s, library, module);
        }
        sessions[a] = s;
        at = Number(a);
      } else if (what === 'end') {
        // a session and those below it, which come after it: statements
        // are for the one above it, if they were for one of them
        const ended = a.split(' ').map(Number);
        if (ended.includes(at)) at = sessions[ended[0]].above;
        for (const n of ended) delete sessions[n];
      } else if (what === 'run') run(a ? a.split(' ') : []);
      else if (what === 'say') say(plain(a));
      else if (what === 'error') {
        say(plain(a).replace(/Exception in schwa: /g, '')
            .replace(/^%run: /, ''));
      }
    } catch (e) {
      say(`the host: ${e.message}`);
    }
  }
}

parentPort.on('message', async (asked) => {
  if (asked.end) {
    compiler.end();
    parentPort.close();
    return;
  }
  if (asked.begin) act(await compiler.begun);
  else if (asked.child !== undefined) act(await compiler.child(asked.child));
  else if (asked.use !== undefined) {
    const answer = await compiler.use(asked.use);
    if (answer.length === 0) at = asked.use;
    act(answer);
  } else if (asked.endSession !== undefined) {
    act(await compiler.endSession(asked.endSession));
  } else if (asked.load !== undefined) act(await compiler.load(asked.load));
  else if (asked.in !== undefined) act(await compiler.in(asked.in));
  else act(await compiler.statement(asked.statement));
  tell();
  parentPort.postMessage({ done: true, at });
});
