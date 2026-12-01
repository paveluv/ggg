// tools/repl.mjs - a session at the terminal: schwa, a statement at a
// time, built and run as it is typed.
//
//   node tools/repl.mjs                      with (ggg base) (ggg math)
//   node tools/repl.mjs "(ggg base)" "(ggg text)"
//   node tools/repl.mjs < statements.schwa   what a file says, in turn
//
// A statement is a definition, (func (twice [x i32]) -> i32 (* 2 x)), an
// (import (ggg text)), or a form to run, (twice 21), whose value is
// written. A function that is defined again is the one that everything
// calls from then on.
//
// The compiler is the one that Chez runs (meta/repl.ss), in a process of
// its own: it is sent each statement, and answers with pieces, small
// modules that this host makes, each on the session's one memory and
// its one table of functions, and with what to run. What a piece
// exports is kept by its library's name, for the pieces after it to
// import.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { nodeImports } from '../host/node.mjs';

const named = process.argv.slice(2).filter((a) => a.startsWith('('));
const libraries = named.length ? named : ['(ggg base)', '(ggg math)'];

// What the compiler lays out goes in the memory's first pages, as many
// as it is told there are (meta/piece.ss); the heap's come after them.
const memory = new WebAssembly.Memory({ initial: 256 });
const table = new WebAssembly.Table({ element: 'anyfunc', initial: 65536 });
// a library's name -> what its pieces export
const kept = { session: { table } };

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
  const imports = nodeImports(module, () => memory, [], memory, kept);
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

// Calls what a statement asked to have run, and writes its values.
function run(types) {
  let result;
  try {
    result = kept['(repl)']['%run']();
  } catch (e) {
    console.log(e instanceof WebAssembly.Exception
      ? 'it threw, and nothing caught it'
      : `it stopped: ${e.message}`);
    return;
  }
  if (types.length === 0) return;
  const values = types.length === 1 ? [result] : result;
  console.log(values.map((v, i) => written(v, types[i])).join(' '));
}

const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
  c === 'n' ? '\n' : c === 't' ? '\t' : c);

// -- the compiler

const compiler = spawn('scheme', ['--script', 'meta/repl.ss', ...libraries],
                       { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: compiler.stdout });
let answered = [];                      // a statement's lines so far
let waiting = [];                       // who waits for each `done`
lines.on('line', (line) => {
  if (line !== 'done') {
    answered.push(line);
    return;
  }
  const whole = answered;
  answered = [];
  waiting.shift()?.(whole);
});
compiler.on('exit', () => process.exit(process.exitCode ?? 0));

const answer = () => new Promise((resolve) => waiting.push(resolve));

// Does what the compiler answered. Returns whether it refused.
function act(answers) {
  let refused = false;
  for (const line of answers) {
    const [what, a, b] = line.split('\t');
    try {
      if (what === 'piece') make(a, b);
      else if (what === 'run') run(a ? a.split(' ') : []);
      else if (what === 'say') console.log(plain(a));
      else if (what === 'error') {
        refused = true;
        console.log(plain(a).replace(/Exception in schwa: /g, '')
                    .replace(/^%run: /, ''));
      }
    } catch (e) {
      console.log(`the host: ${e.message}`);
    }
  }
  return refused;
}

async function statement(text) {
  const reply = answer();
  compiler.stdin.write(`${Buffer.byteLength(text)}\n${text}`);
  return act(await reply);
}

// -- the terminal

// How many brackets of a text are still open, strings, characters and
// comments aside, and whether it has anything but space and comments.
function read(text) {
  let depth = 0;
  let any = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ';') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c.trim()) any = true;
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\') i++;
      }
    } else if (c === '#' && text[i + 1] === '\\') {
      i += 2;
    } else if (c === '(' || c === '[') {
      depth++;
    } else if (c === ')' || c === ']') {
      depth--;
    }
  }
  return { depth, any };
}

act(await answer());                    // the libraries' pieces
const terminal = process.stdin.isTTY;
const typed = createInterface({ input: process.stdin,
                                output: terminal ? process.stdout : null,
                                prompt: '> ' });
if (terminal) {
  console.log(`a session with ${libraries.join(' ')}; ctrl-D ends it`);
  typed.prompt();
}
let text = '';
for await (const line of typed) {
  text += line + '\n';
  const { depth, any } = read(text);
  if (depth > 0) {
    if (terminal) process.stdout.write('  ');
    continue;
  }
  if (any) {
    // a session that isn't typed says what it was sent, comments aside
    if (!terminal) {
      console.log(`> ${text.replace(/^\s*;.*\n/gm, '').trim()}`);
    }
    await statement(text);
  }
  text = '';
  if (terminal) typed.prompt();
}
compiler.stdin.end();
