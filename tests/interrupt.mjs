// tests/interrupt.mjs - a session's statement that would never end is
// stopped as ctrl-C stops it, and the session goes on with what it had:
//
//   node tests/interrupt.mjs
//
// It runs tools/repl.mjs, sends it statements, and interrupts it while
// one of them is going round: a loop, calls that come back round, and a
// loop that is mostly in a library's function.
import { spawn } from 'node:child_process';

const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };
const repl = spawn(process.execPath, ['tools/repl.mjs', '(ggg base)'],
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
// what a function is fit for is said after it is defined: the last of
// that, of the last of these
await until('cpu-only: churn (calls bytes-hash, cpu-only itself)');

// each is going round when it is interrupted: the session has written
// the statement, and nothing after it
for (const spinning of ['(spin)', '(tree 90)', '(churn)']) {
  const before = written;
  send(spinning);
  await until(`> ${spinning}`);
  await new Promise((later) => setTimeout(later, 50));
  if (written.slice(before.length).split('\n').length > 2) {
    fail(`${spinning} ended by itself:\n${written.slice(before.length)}`);
  }
  repl.kill('SIGINT');
  await until('it was stopped');
  written = written.replace('it was stopped\n', '');
}

// and the session is as it was: the loop went round, and what was
// defined is there to call
send('(> turns 1000)');
send('(tree 20)');
await until('6765');
repl.stdin.end();
await new Promise((ended) => repl.on('exit', ended));
if (!written.includes('> (> turns 1000)\n1\n')) {
  fail(`the loop did not go round:\n${written}`);
}
console.log('a statement that goes round is stopped as ctrl-C stops it, '
            + 'and the session goes on');
