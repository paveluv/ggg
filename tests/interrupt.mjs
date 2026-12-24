// tests/interrupt.mjs - a session's statement that would never end is
// stopped as ctrl-C stops it, and the session goes on with what it had:
//
//   node tests/interrupt.mjs
//
// It runs tools/repl.mjs, sends it statements, and interrupts it while
// one of them is going round: a loop, calls that come back round, a
// loop that is mostly in a library's function, one that is mostly in the
// heap, whose lock must not stay taken, and one that waits for a lock
// which it has itself. And it runs the stack out in the heap, which must
// answer the next statement too; what else a stop leaves whole is
// tests/whole.mjs's. Last it frees one arena again and again, until the
// heap goes round for ever in its own lists: it finishes what it began
// before a stop, so that takes a second ctrl-C.
import { spawn } from 'node:child_process';

const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };
const repl = spawn(process.execPath,
                   ['tools/repl.mjs', '(ggg base)', '(ggg heap)',
                    '(ggg lock)'],
                   { stdio: ['pipe', 'pipe', 'inherit'] });
// However this test ends, its session ends with it: one that was sent
// a loop and never interrupted would go round for good, with nobody to
// end it. So where the test fails, and where it is told to stop.
process.on('exit', () => repl.kill('SIGKILL'));
for (const told of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(told, () => process.exit(1));
}
let written = '';
let waiting;                            // for a line to be written
repl.stdout.on('data', (bytes) => {
  written += bytes;
  waiting?.();
});
repl.on('exit', () => waiting?.());

// Returns when the session has written `line`, a whole line.
async function until(line) {
  const limit = setTimeout(
    () => fail(`the session never wrote "${line}"; it wrote:\n${written}`),
    10000);
  while (!written.split('\n').includes(line)) {
    await new Promise((more) => { waiting = more; });
  }
  clearTimeout(limit);
}

const send = (text) => repl.stdin.write(`${text}\n`);

send('(var turns i32 0)');
send('(func (spin) (loop again (inc! turns) (br again)))');
send('(func (tree [n i32]) -> i32'
     + ' (if (< n 2) n (+ (tree (- n 1)) (tree (- n 2)))))');
send('(func (churn)'
     + ' (while 1 (drop (bytes-hash ((@ u8) 16) 100000))))');
send('(func (blocks [n i32])'
     + ' (while 1 (heap-free (heap-alloc n) n)))');
send('(buffer own i32 1)');
send('(func (locked) (lock! own) (lock! own))');
send('(func (deep [n i32]) -> i32'
     + ' (heap-free (heap-alloc n) n) (+ 1 (deep n)))');
// what a function is fit for is said after it is defined: the last of
// that, of the last of these
await until('  calls itself, or what calls it');

// each is going round when it is interrupted: the session has written
// the statement, and nothing after it
// a stop comes where it comes: in the heap, several are tried
for (const spinning of ['(spin)', '(tree 90)', '(churn)', '(locked)',
                        ...Array(5).fill('(blocks 40)'),
                        ...Array(5).fill('(blocks 100000)')]) {
  const before = written;
  send(spinning);
  await until(`> ${spinning}`);
  await new Promise((later) => setTimeout(later, 50));
  if (written.slice(before.length).split('\n').length > 2) {
    fail(`${spinning} ended by itself:\n${written.slice(before.length)}`);
  }
  repl.kill('SIGINT');
  await until('it was stopped');
  written = '';
}

// and the session is as it was: the loop went round, and what was
// defined is there to call
send('(> turns 1000)');
send('(tree 20)');
await until('6765');
if (!written.includes('> (> turns 1000)\n1\n')) {
  fail(`the loop did not go round:\n${written}`);
}
send('(if (heap-alloc 40) 4040 0)');      // and the heap answers
await until('4040');

// the stack runs out in one or another of the heap's functions, with
// blocks of a page and more, and of less
for (let i = 0; i < 10; i++) {
  written = '';
  send(`(deep ${i % 2 ? 40 : 100000})`);
  await until('it stopped: Maximum call stack size exceeded');
  send(`(if (heap-alloc 40) ${5050 + i} 0)`);
  await until(`${5050 + i}`);
}

// the heap in a loop with no end, of an arena that was freed before
written = '';
send('(func (freed-again) (let ([a (arena-new)])'
     + ' (drop (arena-alloc a 100)) (for (i 0 9) (arena-free! a))))');
send('(freed-again)');
await until('> (freed-again)');
await new Promise((later) => setTimeout(later, 50));
repl.kill('SIGINT');
await until('it has not stopped yet: ctrl-C again stops it at once, unless '
            + 'it waits for the host');
repl.kill('SIGINT');
await until('it was stopped, perhaps in the middle of a change');
send('(+ 7000 77)');
await until('7077');
repl.stdin.end();
await new Promise((ended) => repl.on('exit', ended));
console.log('a statement that goes round is stopped as ctrl-C stops it, '
            + 'and the session goes on');
