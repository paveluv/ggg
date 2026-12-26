// tools/repl.mjs - a session at the terminal: schwa, a statement at a
// time, built and run as it is typed.
//
//   node tools/repl.mjs                      with (ggg base) (ggg math)
//   node tools/repl.mjs "(ggg base)" "(ggg text)"
//   node tools/repl.mjs < statements.schwa   what a file says, in turn
//   node tools/repl.mjs --chez               by the compiler Chez runs
//
// A statement is a definition, (func (twice [x i32]) -> i32 (* 2 x)), an
// (import (ggg text)), or a form to run, (twice 21), whose value is
// written. A function that is defined again is the one that everything
// calls from then on.
//
// A session may have sessions below it, each with its own memory, which
// have its names and names of their own (schwa/session.schwa). A line
// that begins with a colon is about them:
//
//   :child (ggg text)    a session below this one, which imports those
//                        besides; what is typed is for it then
//   :use 1               what is typed is for session 1
//   :end 1               session 1 ends, and those below it
//   :load (games tailwind)   the file of that name is loaded as the
//                        session's own: a module's top file and the
//                        libraries it imports whose names begin with its
//                        name, which can be defined again; loaded again,
//                        what changed in the files is defined again
//   :load (ggg ui controls)   a library that every session has, loaded
//                        again: what changed in it is another in them all
//   :in (games tailwind field) (const field-most 40)
//                        what comes after the name is for that library,
//                        one that was loaded so: it has the names that
//                        the library has to itself, and defines there
//
// It goes on, as a statement does, until its brackets are closed.
//
// The prompt says which session what is typed is for, if not the first.
//
// The session is in a thread of its own (tools/repl-worker.mjs): the
// compiler, what it builds, and what runs. This thread is the terminal.
// It sends a statement and writes what comes back, and while the
// statement expands or runs it still has the keys. In a Schwa session,
// ctrl-G, Escape or ctrl-C raises bit 1 of a word in shared memory.
// The compiler polls it while expanding and the module checks it while
// running (schwa/expand.schwa). The session survives either stop.
import { createInterface } from 'node:readline';
import { Worker } from 'node:worker_threads';
import { raiseStop } from '../host/js/ggg-thread.js';
import { read } from './session.mjs';

const named = process.argv.slice(2).filter((a) => a.startsWith('('));
const libraries = named.length ? named : ['(ggg base)', '(ggg math)'];
const chez = process.argv.includes('--chez');
const checked = libraries.some(s => /^\(\s*checked(?:\s|\))/.test(s));
if (checked && (!/^\(\s*checked\s*\)$/.test(libraries[0]) ||
    libraries.slice(1).some(s => !/^\(\s*profile(?:\s|\))/.test(s)))) {
  console.error('S4000: checked needs a single module without imports');
  process.exit(1);
}

// -- the session

const session = new Worker(new URL('./repl-worker.mjs', import.meta.url),
                           { workerData: { libraries, chez, checked } });
let word;                               // what is raised to stop it
let answered;                           // set while it is at work
let at = 0;                             // the session typed for
session.on('message', (m) => {
  if (m.say !== undefined) console.log(m.say);
  else if (m.word) word = new Int32Array(m.word.buffer, m.word.at, 1);
  else if (m.done) {
    const done = answered;
    answered = undefined;
    at = m.at;
    done();
  }
});
session.on('error', (e) => {
  console.error(`the session is lost: ${e.message}`);
  process.exit(70);
});

// Has the session do a thing, and returns when it is done.
function ask(what) {
  return new Promise((done) => {
    // A late key for the previous answer must not cancel this expansion.
    if (word) Atomics.and(word, 0, ~(1 | 1 << 31));
    answered = done;
    session.postMessage(what);
  });
}

// -- the terminal

await ask({ begin: true });             // the libraries' pieces
const terminal = process.stdin.isTTY;
const typed = createInterface({ input: process.stdin,
                                output: terminal ? process.stdout : null,
                                // an Escape is one, and not the first of
                                // a longer key, unless more comes at once
                                escapeCodeTimeout: 50,
                                prompt: '> ' });
const prompt = () => {
  typed.setPrompt(at ? `${at}> ` : '> ');
  typed.prompt();
};
let text = '';
let noted;                              // the statement that a note was of

// What a line that begins with a colon asks, or undefined.
function command(line) {
  const [, word, rest] = /^:(\w+)\s*(.*)$/s.exec(line.trim()) ?? [];
  if (word === 'child') return { child: rest.trim() };
  if (word === 'load') return { load: rest.trim() };
  if (word === 'in') return { in: rest.trim() };
  if (/^\d+$/.test(rest.trim())) {
    if (word === 'use') return { use: Number(rest) };
    if (word === 'end') return { endSession: Number(rest) };
  }
  return undefined;
}

// Ctrl-C cancels expansion or stops execution. While idle it discards
// the current line or ends a piped session. A second ctrl-C asks for an
// immediate stop during execution (ggg/host.schwa).
function interrupt() {
  if (answered) {
    if (word) {
      raiseStop(word, 1);
      const during = answered;
      setTimeout(() => {
        if (answered !== during || noted === during
            || !(Atomics.load(word, 0) & 1)) return;
        noted = during;
        console.log('it has not stopped yet: ctrl-C again stops it at '
                    + 'once, unless it waits for the host');
      }, 1000).unref();
    } else console.log('This session has no interrupt word.');
  } else if (terminal) {
    text = '';
    process.stdout.write('\n');
    prompt();
  } else {
    process.exit(130);
  }
}
typed.on('SIGINT', interrupt);
process.on('SIGINT', interrupt);
// ctrl-G and Escape stop what runs too, as they do in the console
process.stdin.on('keypress', (_, key) => {
  if (answered && ((key?.ctrl && key.name === 'g')
                   || key?.name === 'escape')) {
    interrupt();
  }
});

if (terminal) {
  const keys = chez || checked ? '' :
    'ctrl-G or Escape stops expansion or execution, ';
  console.log(`a session with ${libraries.join(' ')}; ${keys}ctrl-D ends it`);
  prompt();
}
for await (const line of typed) {
  text += line + '\n';
  const { depth, any } = read(text);
  if (depth > 0) {
    if (terminal) process.stdout.write('  ');
    continue;
  }
  if (text.trim().startsWith(':')) {
    if (!terminal) console.log(`> ${text.trim()}`);
    const asked = command(text);
    if (asked) await ask(asked);
    else {
      console.log('a colon begins :child (library ...), :use n, :end n, '
                  + ':load (file) or\n:in (library) statement ...');
    }
  } else if (any) {
    // a session that isn't typed says what it was sent, comments aside
    if (!terminal) {
      console.log(`> ${text.replace(/^\s*;.*\n/gm, '').trim()}`);
    }
    await ask({ statement: text });
  }
  text = '';
  if (terminal && !typed.closed) prompt();
}
session.postMessage({ end: true });
