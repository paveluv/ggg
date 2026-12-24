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
// The session is in a thread of its own (tools/repl-worker.mjs): the
// compiler, what it builds, and what runs. This thread is the terminal.
// It sends a statement and writes what comes back, and while the
// statement runs it still has the keys: ctrl-G, Escape or ctrl-C stops
// what runs, and the session goes on with all it had. That is the word
// that a module which is interruptible looks at (schwa/expand.schwa),
// in the session's memory, which the two threads share: this one raises
// bit 1 of it.
import { createInterface } from 'node:readline';
import { Worker } from 'node:worker_threads';
import { raiseStop } from '../host/js/ggg-thread.js';
import { read } from './session.mjs';

const named = process.argv.slice(2).filter((a) => a.startsWith('('));
const libraries = named.length ? named : ['(ggg base)', '(ggg math)'];
const chez = process.argv.includes('--chez');

// -- the session

const session = new Worker(new URL('./repl-worker.mjs', import.meta.url),
                           { workerData: { libraries, chez } });
let word;                               // what is raised to stop it
let answered;                           // set while it is at work
session.on('message', (m) => {
  if (m.say !== undefined) console.log(m.say);
  else if (m.word) word = new Int32Array(m.word.buffer, m.word.at, 1);
  else if (m.done) {
    const done = answered;
    answered = undefined;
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
let text = '';
let noted;                              // the statement that a note was of

// ctrl-C: what runs is stopped; with nothing running, what was being
// typed is let go, and a session that isn't typed ends. What runs is
// stopped where nothing is half changed (ggg/host.schwa): where that is
// long in coming, a second ctrl-C stops it at once.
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
    } else console.log('what runs can\'t be stopped: it was built by the '
                     + 'compiler that Chez runs, and looks at no word');
  } else if (terminal) {
    text = '';
    process.stdout.write('\n');
    typed.prompt();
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
  console.log(`a session with ${libraries.join(' ')}; ctrl-G or Escape `
              + 'stops what runs, ctrl-D ends it');
  typed.prompt();
}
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
    await ask({ statement: text });
  }
  text = '';
  if (terminal && !typed.closed) typed.prompt();
}
session.postMessage({ end: true });
