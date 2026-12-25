// tests/session-threads.mjs - the threads of a session: code that is
// built a statement at a time, at work in several threads on the
// session's memory.
//
//   node tests/session-threads.mjs
//
// The session is the compiler's in schwa (out/repl.wasm), and its host
// the one that a browser has (host/js/ggg-session.js, ggg-thread.js),
// with Node's workers made as a browser's are. What is defined again is
// what every thread runs from then on; a thread that begins late writes
// none of the session's first values over what has changed; and when a
// job is stopped, or a thread of it traps, the pool has all its threads
// again.
//
// A job of the test's, `meet`, ends only if as many threads as it is
// for are at it at once: so its answer says that they all were.
import { Worker as Thread } from 'node:worker_threads';
import '../host/node-sdl/browser.mjs';
import { nodeImports } from '../host/node/node.mjs';
import { session } from '../host/js/ggg-session.js';
import { schwaSession } from '../tools/session.mjs';

const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };
const compiler = schwaSession(['(interruptible)', '(shared-memory 1024)',
                               '(ggg base)', '(ggg pool)', '(ggg thread)']);

let said = [];
let ran;
let word;
const host = session({
  string: () => '',
  said: (kind, text) => said.push(text),
  ran: () => ran(),
  imports: (piece, memory, kept) =>
    nodeImports(piece, () => memory, [], memory, kept),
  word: (buffer, at) => { word = new Int32Array(buffer, at, 1); },
});

// Has the session do what the compiler answered; returns what was said.
async function act(answers) {
  said = [];
  const done = new Promise((go) => { ran = go; });
  host.lines(answers.map((line) => line.split('\t')));
  await done;
  return said.join('\n');
}
// A statement that isn't done in ten seconds never will be. If it is
// this thread that is held up in it, the timer never comes, and another
// thread sees to it.
const at = new Int32Array(new SharedArrayBuffer(4));
new Thread(`
  const { at } = require('node:worker_threads').workerData;
  for (let was = -1; was !== Atomics.load(at, 0);) {
    was = Atomics.load(at, 0);
    Atomics.wait(at, 0, was, 20000);
  }
  require('node:fs').writeSync(1, 'FAIL the session is held up, at ' +
    Atomics.load(at, 0) + ' of its statements\\n');
  process.kill(process.pid, 'SIGKILL');
`, { eval: true, workerData: { at } }).unref();
async function enter(text) {
  Atomics.add(at, 0, 1);
  const late = setTimeout(() => fail(`${text}\n  is not done, and said ${
    JSON.stringify(said)}`), 10000);
  const got = await act(await compiler.statement(text));
  clearTimeout(late);
  return got;
}
let checks = 0;
async function want(text, wanted) {
  checks++;
  const got = await enter(text);
  if (wanted instanceof RegExp ? !wanted.test(got) : got !== wanted) {
    fail(`${text}\n  said ${JSON.stringify(got)}, not ${wanted}`);
  }
}
const sleep = (ms) => new Promise((go) => setTimeout(go, ms));
// Raises the word from another thread, as a page does, every so often
// until the statement has ended.
async function stopped(text, wanted) {
  const over = new Int32Array(new SharedArrayBuffer(4));
  const stopper = new Thread(`
    const { word, over } = require('node:worker_threads').workerData;
    do Atomics.wait(over, 0, 0, 150);
    while (!Atomics.load(over, 0) && (Atomics.or(word, 0, 1), true));
  `, { eval: true, workerData: { word, over } });
  await want(text, wanted);
  Atomics.store(over, 0, 1);
  Atomics.notify(over, 0);
  await new Promise((go) => stopper.on('exit', go));
}

if (await act(await compiler.begun)) fail(`it began, and said ${said}`);

// ---- a job, and what is defined again

await want('(buffer cells i32 64)', 'defined cells');
await want(`(func (cell [i i32]) -> (@ i32) (+ cells i))`, /^defined cell/);
await want('(func (worth [i i32]) -> i32 (+ i 1))', /^defined worth/);
// cell 0 counts who has come, and cell 1 adds what each found
await want(`(func (meet [from i32] [to i32] [all i32])
  (drop (i32.atomic.rmw.add (cell 0) 1))
  (while (< (i32.atomic.load (cell 0)) all)
    (nop))
  (drop (i32.atomic.rmw.add (cell 1) (worth from))))`, /^defined meet/);
await want(`(func (together) -> i32
  (i32.atomic.store (cell 0) 0)
  (i32.atomic.store (cell 1) 0)
  (let ([all (+ (pool-threads) 1)])
    (parallel-each (function range-body meet) 0 all all))
  (^ (cell 1)))`, /^defined together/);
await want('(together)', '1');          // with no pool
await want('(pool-start! 3)', '');
await want('(pool-threads)', '3');
await want('(together)', '10');         // 1 + 2 + 3 + 4
await want('(func (worth [i i32]) -> i32 (* i 100))', /^redefined worth/);
await want('(together)', '600');
// a constant that code was made of, and a function that had no place
await want('(const scale 7)', 'defined scale');
await want('(func (more [i i32]) -> i32 (* scale i))', /^defined more/);
await want('(func (worth [i i32]) -> i32 (more i))', /^redefined worth/);
await want('(together)', '42');
await want('(const scale 10)', /^redefined scale/);
await want('(together)', '60');
// a job that is new, called by its value
await want(`(func (meet-again [from i32] [to i32] [all i32])
  (meet from to all))`, /^defined meet-again/);
await want(`(begin
  (i32.atomic.store (cell 0) 0)
  (i32.atomic.store (cell 1) 0)
  (parallel-each (function range-body meet-again) 0 4 4)
  (^ (cell 1)))`, '60');
// a library that comes while they are at work, with data of its own
await want('(import (ggg text))', 'imported (ggg text)');
await want('(together)', '60');

// ---- data is put in memory once

await want('(data primes i32 2 3 5 7)', 'defined primes');
await want('(set! (^ primes) 11)', '');
await want('(pool-stop!)', '');
await want('(pool-start! 5)', '');
await want('(const scale 1)', /^redefined scale/);
await want('(together)', '15');         // six of them, each a new one
await want('(^ primes)', '11');

// ---- a job that is broken off

await want(`(func (worth [i i32]) -> i32
  (if (= i 3) (i32.load ((@ i32) -4)) i))`, /^redefined worth/);
await want('(together)', // of a thread it says the functions that it was in
           /^it stopped: .*memory access out of bounds(, in worth < .*)?$/);
await want('(func (worth [i i32]) -> i32 i)', /^redefined worth/);
await want('(together)', '15');
// one that never ends, in every thread; and then in all but the first,
// which waits for them
await want(`(func (spin [from i32] [to i32] [all i32])
  (meet from to all)
  (while 1 (nop)))`, /^defined spin/);
await want(`(func (spin-all) (i32.atomic.store (cell 0) 0)
  (parallel-each (function range-body spin) 0 6 6))`, /^defined spin-all/);
await stopped('(spin-all)', 'it was stopped');
await want('(pool-threads)', '5');
await want('(together)', '15');
await want('(var first i32 0)', 'defined first');
await want(`(func (spin [from i32] [to i32] [all i32])
  (meet from to all)
  (unless first (while 1 (nop))))`, /^redefined spin/);
await stopped('(begin (set! first 1) (spin-all))', 'it was stopped');
await want('(together)', '15');
// the threads that were ended gave back the memory that they had
const pages = await enter('(memory.size)');
for (let k = 0; k < 3; k++) {
  await want('(set! first 0)', '');
  await stopped('(spin-all)', 'it was stopped');
}
await want('(memory.size)', pages);
// what is broken off with the heap's lock held gives it up
await want('(import (ggg heap))', 'imported (ggg heap)');
await want(`(func (greedy) (while 1 (heap-free (heap-alloc 40000) 40000)))`,
           /^defined greedy/);
for (let k = 0; k < 3; k++) await stopped('(greedy)', 'it was stopped');
await want('(!= (heap-alloc 40000) 0)', '1');

// ---- threads of the session's own

await want(`(func (step! [at i32])
  (drop (i32.atomic.rmw.add ((@ i32) at) 1)))`, /^defined step!/);
await want(`(func (goes-on [at i32]) (while 1 (step! at)))`,
           /^defined goes-on/);
await want('(thread-start (function thread-body goes-on) (i32 (cell 10)))',
           '');
const count = async (i) => Number(await enter(`(^ (cell ${i}))`));
await want('(nop)', '');                // it has begun by the next
await sleep(30);
const ten = await count(10);
await sleep(30);
if (!(await count(10) > ten)) fail('a thread of its own did not go on');
// what it calls is defined again as it runs
await want(`(func (step! [at i32])
  (drop (i32.atomic.rmw.add (+ ((@ i32) at) 1) 1)))`, /^redefined step!/);
const still = await count(10);
await sleep(30);
if (await count(10) !== still) fail('it calls what was there before');
if (!(await count(11) > 0)) fail('it does not call what is new');
// its app is stopped, as a desktop's window is: it waits where it is,
// but goes on while a statement runs
host.rest(true);
await sleep(60);
const read = (i) => new Int32Array(word.buffer, cells + 4 * i, 1)[0];
const cells = Number(await enter('(i32 cells)'));
await sleep(60);
const rests = read(11);
await sleep(60);
if (read(11) !== rests) fail('it goes on, and its app is stopped');
await want('(together)', '15');
await sleep(60);
const later = read(11);
await sleep(60);
if (read(11) !== later) fail('it goes on after a statement');
await want('(const scale 2)', /^redefined scale/);
host.rest(false);
await sleep(60);
if (read(11) === later) fail('it does not go on with its app');
// it is ended by what it runs, and no other is
await want('(threads-end! (function thread-body goes-on))', '');
const ended = read(11);
await sleep(30);
if (read(11) !== ended) fail('it was ended, and goes on');
await want('(together)', '15');
// what a thread says is heard; one starts another; and one that stops
// is told of, though nothing waits for it
await want('(import (ggg host))', 'imported (ggg host)');
await want(`(func (says [n i32])
  (host-log (string-of "number " (int n)))
  (if (< n 2)
      (thread-start (function thread-body says) (+ n 1))
      (unreachable)))`, /^defined says/);
await want('(thread-start (function thread-body says) 1)', '');
for (let k = 0; k < 100 && said.length < 3; k++) await sleep(10);
if (said.join('\n') !== 'number 1\nnumber 2\nit stopped: a thread of it: '
    + 'unreachable, in says < thread-run') {
  fail(`the threads said ${JSON.stringify(said)}`);
}
await want('(together)', '15');
// one that never looks is ended for the rest to go on
await want(`(func (sleeps [at i32])
  (drop (memory.atomic.wait32 ((@ i32) at) 0 -1)))`, /^defined sleeps/);
await want('(thread-start (function thread-body sleeps) (i32 (cell 20)))',
           '');
await want('(const scale 3)', /^redefined scale/);
await want('(together)', '15');

compiler.end();
host.end();
console.log(`a session's threads run what is defined again, and are mended \
after a stop or a trap, in ${checks} statements`);
process.exit(0);
