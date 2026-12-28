// Checks the scripts that build, run and test a project in a folder of its
// own (tools/run.mjs, tools/test.mjs, tools/check.mjs), with small programs
// that it writes into out/tools:
//
//   node tests/tools.mjs
//
// - a test that fails says its line, its form and its numbers, and of a
//   check-near how far they are apart, and to which side; --times says how
//   long each test took;
// - a file that is not there, or is no module, is said in a line;
// - with `keep`, a build that fails leaves the module there as it was, and
//   without it takes it away;
// - a test sees into a program's own file, by (internals ...), and nothing
//   else does;
// - an argument by its name is found and is a number, or is said to be
//   none;
// - and every file of a folder is checked, a library that nothing imports
//   too, a mistake that two files import said once.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync }
  from 'node:fs';
import { join, resolve } from 'node:path';

const ggg = resolve(import.meta.dirname, '..');
const folder = join(ggg, 'out/tools');
rmSync(folder, { recursive: true, force: true });
for (const name of ['programs', 'tests', 'film', 'o']) {
  mkdirSync(join(folder, name), { recursive: true });
}
let failed = 0;

function write(path, text) { writeFileSync(join(folder, path), text); }

function node(script, ...args) {
  const run = spawnSync(process.execPath, [join(ggg, 'tools', script), ...args],
    { cwd: folder, encoding: 'utf8' });
  return { status: run.status, said: run.stdout + run.stderr };
}

const build = (file, to, ...words) =>
  node('run.mjs', join(ggg, 'out/schwac.wasm'), '--lib', ggg, file, to,
       ...words);

// what a run must say, to the letter or as a pattern, and end with
function must(what, { status, said }, wanted, to) {
  const right = to instanceof RegExp ? to.test(said) : said === to;
  if (status === wanted && right) return;
  failed++;
  console.log(`FAIL ${what}: status ${status}, and it said:\n${said}`);
}

write('programs/song.schwa', `(module (programs song)
  (import (ggg base) (ggg say) (ggg args) (ggg program)))
(var plays i32 0)
(func (twice [x f64]) -> f64
  (inc! plays)
  (* x 2.0))
(impl (main) -> i32
  (let ([mark (frame-mark)])
    (say (int (i32 (twice (arg-f64 "speed" 1.5)))) " "
         (int (arg-i32 "bars" 7)))
    (!= mark (frame-mark))))
`);
write('tests/song.schwa', `(module (tests song)
  (import (ggg base) (internals (programs song))))
(test twice (check (= (twice 4.0) 8.0)) (check (= plays 1)))
(test low (check-near (twice 11.55) 25.5 1.5))
(test high (check-near (f32 (twice 0.15)) 0.0 0.1))
(test whole (let ([n 5]) (check-near n 9 2)))
(test same (let ([n 5]) (check (= n 9))))
(test truth (let ([n 5]) (check (- n 5))))
`);
must('a test of a program', build('tests/song.schwa', 'o/test.wasm'), 0,
  /^o\/test.wasm: \d+ bytes/);
const tested = `\
FAIL low: line 4: (check-near (twice 11.55) 25.5 1.5): 23.1 is -2.4 from 25.5
FAIL high: line 5: (check-near (f32 (twice 0.15)) 0.0 0.1): 0.3 is +0.3 from 0
FAIL whole: line 6: (check-near n 9 2): 5 is -4 from 9
FAIL same: line 7: (= n 9) does not hold of 5 and 9
FAIL truth: line 8: (- n 5)
`;
const summary = '1 of 6 tests pass (o/test.wasm)\n';
must('tests that fail', node('test.mjs', 'o/test.wasm'), 1, tested + summary);
const timed = node('test.mjs', 'o/test.wasm', '--times');
must('the times of tests',
  { ...timed, said: timed.said.replace(/^ +\d+\.\d{3} s  \w+\n/gm, 'time\n') },
  1, tested + 'time\n'.repeat(6) + summary);

write('film/cut.schwa', `(module (film cut) (import (programs song)))
`);
must('a program that imports another', build('film/cut.schwa', 'o/cut.wasm'),
  1, 'film/cut.schwa:1: (programs song) is a module\'s top file, which ' +
  'nothing imports but a test, as (internals (programs song))\n');
write('film/cut.schwa', `(module (film cut) (import (internals (programs \
song))))
`);
must('a program that looks into another',
  build('film/cut.schwa', 'o/cut.wasm'), 1,
  'film/cut.schwa:1: only a test is given a library\'s internals\n');

// arguments by their names
must('a program to run', build('programs/song.schwa', 'o/song.wasm'), 0, /./);
const song = (...args) => node('run.mjs', 'o/song.wasm', ...args);
must('no arguments', song(), 0, '3 7\n');
must('arguments by their names', song('speed=2.5', 'bars=12'), 0,
  '5 12\n');
must('an argument that is no number', song('speed=fast'), 70, /speed.*fast/);

// files that are not there, and that are no modules
must('a file that is not there', node('run.mjs', 'o/none.wasm'), 66,
  'no such file: o/none.wasm\n');
must('tests that are not there', node('test.mjs', 'o/none.wasm'), 66,
  'no such file: o/none.wasm\n');
must('a file that is no module', node('run.mjs', 'film/cut.schwa'), 66,
  /^film\/cut.schwa is no module: .*\n$/);

// what a build that fails leaves
const was = readFileSync(join(folder, 'o/song.wasm'));
must('a build that fails and keeps',
  build('film/cut.schwa', 'o/song.wasm', 'wasm+keep'), 1, /./);
if (!was.equals(readFileSync(join(folder, 'o/song.wasm')))) {
  failed++;
  console.log('FAIL keep: a build that failed has changed the module there');
}
must('a build that keeps',
  build('tests/song.schwa', 'o/song.wasm', 'keep'), 0, /./);
if (!readFileSync(join(folder, 'o/song.wasm'))
      .equals(readFileSync(join(folder, 'o/test.wasm'))) ||
    existsSync(join(folder, 'o/song.wasm.new'))) {
  failed++;
  console.log('FAIL keep: the module made is not in the place of the old');
}
build('film/cut.schwa', 'o/song.wasm');
if (existsSync(join(folder, 'o/song.wasm'))) {
  failed++;
  console.log('FAIL a build that failed has left the module there');
}

// every file of a folder, each of its mistakes once
write('film/cut.schwa', `(library (film cut) (layer 10) (export cut))
(func (cut [x i32]) -> i32 (+ x 0.5))
(func (unused) -> i32 (cutt 1))
`);
for (const name of ['one', 'two']) {
  write(`film/${name}.schwa`,
        `(module (film ${name}) (import (film cut)))\n` +
        '(expose "cut" cut)\n');
}
write('film/notes.schwa', '; no source, but forms for a session\n(+ 1 2)\n');
must('a folder with mistakes', node('check.mjs'), 1,
  `film/cut.schwa:2: cut: 0.5 is not a whole number, for an i32
  in (+ x 0.5)
film/cut.schwa:3: unused: cutt is not defined: the nearest name is cut
  in (cutt 1)
3 of 5 files have a mistake, or import what has one
`);
write('film/cut.schwa', `(library (film cut) (layer 10) (export cut))
(func (cut [x i32]) -> i32 (+ x 5))
`);
write('film/three.schwa', '(module (film three) (import (film cut)))\n');
must('a module that is empty', node('check.mjs', 'film'), 1,
  'film/three.schwa: nothing is exposed to the host: the module is empty\n' +
  '1 of 4 files have a mistake, or import what has one\n');
rmSync(join(folder, 'film/three.schwa'));
must('a folder with none', node('check.mjs', 'film'), 0,
  '3 files, and no mistake\n');
must('a file by its name', node('check.mjs', 'film/cut.schwa', 'wgsl'), 0,
  '1 file, and no mistake\n');
must('a folder that is not there', node('check.mjs', 'films'), 66,
  'no such file or folder: films\n');

if (failed) process.exit(1);
console.log('the scripts that build, run and test say what went wrong, and ' +
            'a folder is checked');
