// tools/session.mjs - a session's compiler, for the tools that use one
// (repl.mjs, sessions.mjs): the one in schwa, a module that is called
// here, and the one that Chez runs, a process that is written to. Each
// is sent a statement's text and answers in lines (schwa/session.schwa
// says them).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { nodeInstance } from '../host/node/node.mjs';

// How many brackets of a text are still open, strings, characters and
// comments aside, and whether it has anything but space and comments.
export function read(text) {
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

// Returns the statements that a file's text is: each is the lines up to
// where no bracket is open, with the comments before it.
export function statementsOf(text) {
  const statements = [];
  let one = '';
  for (const line of text.split('\n')) {
    one += line + '\n';
    const { depth, any } = read(one);
    if (depth > 0) continue;
    if (any) statements.push(one);
    one = '';
  }
  return statements;
}

// The compiler in schwa (schwa/repl.schwa), which ./build repl makes.
// `begun` is what it answers as it begins: the libraries' pieces. The
// desktop's core (desktop/core.schwa, ./build core) is one too, which
// writes each session's shaders in the language that `shading` says,
// as ggg/gpu.schwa numbers them, if it is given. repl.wasm can poll a
// synchronous predicate during expansion. It must return without throwing
// so the compiler can roll back the statement on cancellation.
export function schwaSession(libraries, path = 'out/repl.wasm', shading,
                             cancelled = () => false) {
  if (!existsSync(path)) {
    throw new Error(`there is no ${path}: ./build repl makes it`);
  }
  const repl = nodeInstance(new WebAssembly.Module(readFileSync(path)), [],
                            undefined, { compiler: { cancelled } });
  if (shading) repl.shading(shading);
  // Writes a text where the compiler has room for it, has it do `what`
  // with the text, and returns the lines of its answer.
  let refused;
  function ask(what, text) {
    if (refused) return [refused];
    const bytes = new TextEncoder().encode(text);
    const room = repl.room(bytes.length);     // which may grow its memory
    new Uint8Array(repl.memory.buffer, room, bytes.length).set(bytes);
    return lines(repl[what]());
  }
  // The lines of an answer, a string at an address.
  function lines(at) {
    const length = new Uint32Array(repl.memory.buffer, at, 1)[0];
    return new TextDecoder()
      .decode(new Uint8Array(repl.memory.buffer, at + 4, length))
      .split('\n').filter((line) => line !== '');
  }
  const begun = ask('begin', libraries.join(' '));
  // A rejected header leaves no session to receive a later request.
  refused = begun.find(line => line.startsWith('error\t'));
  return {
    begun: Promise.resolve(begun),
    statement: async (text) => ask('statement', text),
    // a session below the one that statements are for, with the
    // libraries of a text; statements are for it then
    child: async (text) => ask('child', text),
    // statements are for session n
    use: async (n) => refused ? [refused] : lines(repl.use(n)),
    // session n ends, and those below it
    endSession: async (n) => refused ? [refused] : lines(repl.end(n)),
    // the file that a text names, loaded by the session that statements
    // are for as its own
    load: async (text) => ask('load', text),
    // statements for a library that it loaded so, which the text names
    // first
    in: async (text) => ask('in', text),
    end() {},
    // how much memory the compiler has
    bytes: () => repl.memory.buffer.byteLength,
  };
}

// The compiler that Chez runs (meta/repl.ss), in a process of its own.
export function chezSession(libraries) {
  const compiler = spawn('scheme', ['--script', 'meta/repl.ss', ...libraries],
                         { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: compiler.stdout });
  let answered = [];                    // a statement's lines so far
  const waiting = [];                   // who waits for each `done`
  lines.on('line', (line) => {
    if (line !== 'done') {
      answered.push(line);
      return;
    }
    const whole = answered;
    answered = [];
    waiting.shift()?.(whole);
  });
  const answer = () => new Promise((resolve) => waiting.push(resolve));
  const alone = async () =>
    ['error\tthe compiler that Chez runs has one session'];
  return {
    begun: answer(),
    child: alone,
    use: alone,
    endSession: alone,
    load: async () => ['error\tthe compiler that Chez runs loads no file'],
    in: async () => ['error\tthe compiler that Chez runs loads no file'],
    statement(text) {
      const reply = answer();
      compiler.stdin.write(`${Buffer.byteLength(text)}\n${text}`);
      return reply;
    },
    end() { compiler.stdin.end(); },
  };
}
