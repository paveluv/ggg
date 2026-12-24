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
// It is sent { begin } and then { statement: text }, one at a time, and
// answers each with { say: line } for every line to write, and then
// { done }.
import { parentPort, workerData } from 'node:worker_threads';
import { nodeImports, nodeMemory } from '../host/node/node.mjs';
import { chezSession, schwaSession } from './session.mjs';

const { libraries, chez } = workerData;
const say = (line) => parentPort.postMessage({ say: line });

// What the compiler lays out goes in the memory's first pages, as many
// as it is told there are (schwa/link.schwa); the heap's come after
// them. The first piece says what memory the session is to have, if it
// is one that threads share.
let memory;
const table = new WebAssembly.Table({ element: 'anyfunc', initial: 65536 });
// a library's name -> what its pieces export
const kept = { session: { table } };
// the word that is raised to stop what runs, once there is one
let word;

// Makes a piece: a module of the bytes, with what it imports found among
// the host's own and what the pieces before it export.
function make(library, hex) {
  const module = new WebAssembly.Module(Buffer.from(hex, 'hex'));
  for (const { module: from, name, kind } of
       WebAssembly.Module.imports(module)) {
    if (from.startsWith('(') && kept[from]?.[name] === undefined) {
      throw new Error(`${name} of ${from} is in no piece (a ${kind})`);
    }
  }
  const [mark] = WebAssembly.Module.customSections(module, 'interruptible');
  if (!memory) {
    memory = nodeMemory(module) ?? new WebAssembly.Memory({ initial: 256 });
    if (mark && memory.buffer instanceof SharedArrayBuffer) {
      const at = Number(new TextDecoder().decode(mark));
      word = new Int32Array(memory.buffer, at, 1);
      parentPort.postMessage({ word: { buffer: memory.buffer, at } });
    }
  }
  // a session that can be stopped takes no piece that can't be
  if (word && !mark) {
    throw new Error(`a piece of ${library} is not interruptible`);
  }
  const imports = nodeImports(module, () => memory, [], memory, kept);
  // a stop that was asked for while it was compiled is not for its start
  if (word) Atomics.store(word, 0, 0);
  const { exports } = new WebAssembly.Instance(module, imports);
  Object.assign(kept[library] ??= {}, exports);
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
  let result;
  if (word) Atomics.store(word, 0, 0);
  stops = 0;
  try {
    result = kept['(repl)']['%run']();
  } catch (e) {
    say(e instanceof WebAssembly.Exception
      ? 'it threw, and nothing caught it'
      : e.message === 'unreachable' && stopped() ? wasStopped()
      : `it stopped: ${e.message}`);
    return;
  }
  if (types.length === 0) return;
  const values = types.length === 1 ? [result] : result;
  say(values.map((v, i) => written(v, types[i])).join(' '));
}

// Whether the host has just told the code to stop: its "attention" was
// asked with bit 1. And whether that was asked for twice, the top bit:
// then it may have been in the middle of a change.
let stops = 0;
let atOnce = false;
const wasStopped = () => (atOnce
  ? 'it was stopped, perhaps in the middle of a change' : 'it was stopped');
function stopped() {
  const was = stops;
  stops = 0;
  return was > 0;
}
kept.host = {
  attention(raised) {
    if (raised & 1) stops++;
    atOnce = raised < 0;
    return raised & 1;
  },
};

const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
  c === 'n' ? '\n' : c === 't' ? '\t' : c);

// -- the compiler

const compiler = chez
  ? chezSession(libraries)
  : schwaSession(['(interruptible)', '(shared-memory 16384)', ...libraries]);

// Does what the compiler answered.
function act(answers) {
  for (const line of answers) {
    const [what, a, b] = line.split('\t');
    try {
      if (what === 'piece') make(a, b);
      else if (what === 'run') run(a ? a.split(' ') : []);
      else if (what === 'say') say(plain(a));
      else if (what === 'error') {
        say(plain(a).replace(/Exception in schwa: /g, '')
            .replace(/^%run: /, ''));
      }
    } catch (e) {
      say(stopped() ? wasStopped() : `the host: ${e.message}`);
    }
  }
}

parentPort.on('message', async (asked) => {
  if (asked.end) {
    compiler.end();
    parentPort.close();
    return;
  }
  act(asked.begin ? await compiler.begun
                  : await compiler.statement(asked.statement));
  parentPort.postMessage({ done: true });
});
