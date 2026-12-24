// tests/load.mjs - files loaded into a session as its own (schwa/session
// .schwa, session-load), under Node: written into out/load/, loaded,
// used, written again and loaded again. What the session answers is
// compared with tests/load.txt, as tests/programs.sh does the others.
//
//   node tests/load.mjs [out/load.txt]
//
// A step is a file to write, as [path, text], or what is typed at the
// terminal (tools/repl.mjs): a statement, or a line that begins with a
// colon. The session is the terminal's (tools/repl-worker.mjs).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';

// The app: a module's top file and two libraries of its own, each with a
// name of its own that the other has too, as Tailwind's have. A library
// declares a hook that the top file gives a body, which reads a variable
// of the top file's; and the top file has data of strings, whose bytes
// are their addresses.
const app = `(module (out load app)
  (import (ggg base) (out load app shades) (out load app sums)))

(func (show) -> i32 (+ (later 1) (shade-count) (sum3 1 2 3)))
(func (later [n i32]) -> i32 (* n 100))
(var shown i32 0)
(func (count!) -> i32 (inc! shown) shown)
(var deeper i32 1)
(impl (tint [n i32]) -> i32 (+ (shade n) deeper))
(data names (@ str) "ONE" "THREE")
(func (name-length) -> i32 (str-len (^ (+ names 1))))
`;
const shades = (helper) => `(library (out load app shades)
  (layer 60)
  (import (ggg base))
  (export shade-count shade tint tinted))

(const white 7)                         ; its own: sums has another
(func (shade-count) -> i32 (+ white (helper)))
(func (helper) -> i32 ${helper})
(func inline (shade [n i32]) -> i32 (* n white))
(hook (tint [n i32]) -> i32 0)
(func (tinted) -> i32 (tint 4))
`;
const sums = (more) => `(library (out load app sums)
  (layer 60)
  (import (ggg base) (out load app shades))
  (export sum3 sum-shade))

(const white 1000)                      ; its own: shades has another
(func (sum3 [a i32] [b i32] [c i32]) -> i32 (+ a b c white (shade-count)))
(func (sum-shade) -> i32 (shade 2))
${more}`;

// A program of another kind, with a name that the app has.
const clash = `(module (out load clash)
  (import (ggg base)))

(const later 5)
`;

// Another app, which two sessions load each as its own, and a library
// that is loaded by itself.
const other = `(module (out load other)
  (import (ggg base) (out load other tally)))

(func (tick) -> i32 (tally!))
`;
const tally = `(library (out load other tally)
  (layer 60)
  (import (ggg base))
  (export tally!))

(var count i32 0)
(func (tally!) -> i32 (inc! count) count)
`;
const lone = `(library (out load lone)
  (layer 60)
  (import (ggg base))
  (export lone))

(func (lone) -> i32 (twice 21))
(func (twice [n i32]) -> i32 (* 2 n))
`;


// An app whose library a statement is for (:in): it has a name to
// itself, a layout that it exports, and a hook that the app's top file
// gives a body.
const within = `(module (out load within)
  (import (ggg base) (out load within spots)))

(impl (noted [n i32]) -> i32 (+ n 1))
(func (note-twice [n i32]) -> i32 (noted (noted n)))
`;
const spots = `(library (out load within spots)
  (layer 60)
  (import (ggg base))
  (export spot spot-at noted spots-most))

(layout spot [x i32])
(buffer spots spot 4)
(func (spot-at [i i32]) -> (@ spot) (+ spots i))
(var hidden i32 3)
(const spots-most 4)
(hook (noted [n i32]) -> i32 0)
`;

// A program and its library, whose variable begins as the address of a
// buffer: with one too large for a session, a load of them is refused
// once the pieces before it are made.
const roomy = `(module (out load roomy)
  (import (ggg base) (out load roomy signs)))

(func (sign-length) -> i32 (+ (str-len (sign)) (str-len "of its own")))
`;
const signs = (size) => `(library (out load roomy signs)
  (layer 60)
  (import (ggg base))
  (export sign from))

(buffer room i32 ${size})
(data names (@ str) "a sign" "another sign")
(func (sign) -> (@ str) (^ (+ names 1)))
(var from i32 (i32 room))
`;

const steps = [
  ['out/load/app.schwa', app],
  ['out/load/app/shades.schwa', shades(10)],
  ['out/load/app/sums.schwa', sums('')],
  // its libraries first, each before what imports it; a function calls
  // one that the file defines after it
  ':load (out load app)',
  '(show)',
  '(sum-shade)',
  '(tinted)',
  '(name-length)',
  // what a library doesn't export is its own
  'white',
  '(helper)',
  // and what it exports is defined again where it is, as the file is
  '(func (shade-count) -> i32 0)',
  // a statement after it is the session's, as ever
  '(func (later [n i32]) -> i32 (* n 1000))',
  '(show)',
  '(count!)',
  '(count!)',
  // loaded again: what changed is defined again, and what is written as
  // it was is unchanged, and keeps what it holds; the hook keeps the
  // body that it was given
  ['out/load/app/shades.schwa', shades(20)],
  ':load (out load app)',
  '(show)',
  '(count!)',
  '(tinted)',
  // an inline function of a library, written out where it is called:
  // what wrote it out is built again
  ['out/load/app/shades.schwa',
   shades(20).replace('(* n white)', '(* n white 3)')],
  ':load (out load app)',
  '(sum-shade)',
  '(tinted)',
  // a load that doesn't build is refused, whole: the session is as it was
  ['out/load/app/sums.schwa', sums('(func (broken) -> i32 nowhere)\n')],
  ':load (out load app)',
  '(show)',
  '(sum-shade)',
  // a name that a file defines twice
  ['out/load/app/sums.schwa', sums('(const white 2000)\n')],
  ':load (out load app)',
  ['out/load/app/sums.schwa', sums('')],
  // a library that is no file
  ':load (out load nothing)',
  // and one that every session has sealed, which isn't loaded open
  ':load (ggg base)',
  // another program's top file is the session's too: one whose names
  // are the first's, as other things, is refused, and says where
  ['out/load/clash.schwa', clash],
  ':load (out load clash)',
  '(show)',
  // a session below has the names of the app, and the files that the
  // one above loaded are its
  ':child',
  '(show)',
  ':load (out load app)',
  ':end 1',
  '(show)',
  // two sessions below the first load an app each as its own, each with
  // its own library and state
  ['out/load/other.schwa', other],
  ['out/load/other/tally.schwa', tally],
  ':child',
  ':load (out load other)',
  '(tick)',
  '(tick)',
  ':use 0',
  ':child',
  ':load (out load other)',
  '(tick)',
  ':use 2',
  '(tick)',
  // a library loaded by itself is imported too
  ['out/load/lone.schwa', lone],
  ':load (out load lone)',
  '(lone)',
  '(twice 4)',
  // statements for a library that was loaded: it has the names that the
  // library has to itself, and defines there, which changes what uses it
  ['out/load/within.schwa', within],
  ['out/load/within/spots.schwa', spots],
  ':use 0',
  ':load (out load within)',
  ':in (out load within spots) hidden',
  'hidden',
  ':in (out load within spots) (var hidden i32 9)',
  ':in (out load within spots) hidden',
  ':in (out load within spots)\n(func (hid [n i32]) -> i32\n  (* n hidden))\n'
    + '(hid 2)',
  '(hid 2)',
  // what it exports is what it has now, for a statement and for what
  // imports it
  ':in (out load within spots) (const spots-most 5)',
  'spots-most',
  '(import (out load within spots))',
  // a layout's new field too
  ':in (out load within spots) (layout spot [x i32] [y i32])',
  '(set! (spot.y (spot-at 1)) 6) (spot.y (spot-at 1))',
  '(func (second) -> i32 (spot.y (spot-at 1)))',
  // refused whole, if what uses it no longer builds
  ':in (out load within spots) (layout spot [x i32])',
  '(spot.y (spot-at 1))',
  // a hook's body, written with the library's own names
  '(note-twice 1)',
  ':in (out load within spots) (impl (noted [n i32]) -> i32 (* n hidden))',
  '(note-twice 1)',
  ':in (out load within spots) (func (hid [n i32]) -> i32\n  (* n nowhere))',
  // nor by what is refused before anything is built
  ':in (out load within spots) (import (nowhere at all))',
  ':in (out load within spots) (consts 0 (a-one)) (nowhere) (const no 1)',
  ':in (out load within spots) (import (ggg text)) (text-size (text-of none))',
  '(text-size (text-of none))',
  // the file, loaded again, has it all as it says
  '(func (second) -> i32 2)',
  ':load (out load within)',
  '(note-twice 1)',
  'spots-most',
  // a library that the session didn't load, or no name at all
  ':in (ggg base) (const x 1)',
  ':in',
  ':in (out load within spots)',
  ':child',
  ':in (out load within spots) hidden',
  // a load that is refused for its memory leaves none of it taken, and
  // what it had placed is placed again, by a statement and by a load
  ['out/load/roomy.schwa', roomy],
  ['out/load/roomy/signs.schwa', signs(5000000)],
  ':load (out load roomy)',
  '(str-len "another sign")',
  '(sign-length)',
  ['out/load/roomy/signs.schwa', signs(3000000)],
  ':load (out load roomy)',
  '(sign-length)',
  '(= from 0)',
];

// -- the session, as the terminal has it

mkdirSync('out/load/app', { recursive: true });
mkdirSync('out/load/other', { recursive: true });
mkdirSync('out/load/within', { recursive: true });
mkdirSync('out/load/roomy', { recursive: true });
const session = new Worker(new URL('../tools/repl-worker.mjs',
                                   import.meta.url),
                           { workerData: { libraries: ['(ggg base)'],
                                           chez: false } });
const said = [];
let done;
session.on('message', (m) => {
  if (m.say !== undefined) said.push(m.say);
  else if (m.done) done();
});
session.on('error', (e) => {
  console.log(`FAIL loading: the session is lost: ${e.message}`);
  process.exit(1);
});
const ask = (what) => new Promise((resolve) => {
  done = resolve;
  session.postMessage(what);
});

// What a line that begins with a colon asks, as the terminal reads it.
function command(line) {
  const [, word, rest] = /^:(\w+)\s*(.*)$/s.exec(line) ?? [];
  if (word === 'child') return { child: rest };
  if (word === 'load') return { load: rest };
  if (word === 'in') return { in: rest };
  if (word === 'use') return { use: Number(rest) };
  if (word === 'end') return { endSession: Number(rest) };
  throw new Error(`no such command: ${line}`);
}

await ask({ begin: true });
said.length = 0;
let statements = 0;
for (const step of steps) {
  if (Array.isArray(step)) {
    writeFileSync(step[0], step[1]);
    continue;
  }
  said.push(`> ${step}`);
  await ask(step.startsWith(':') ? command(step) : { statement: step });
  statements++;
}
session.postMessage({ end: true });
rmSync('out/load', { recursive: true });

const out = process.argv[2] ?? 'out/load.txt';
writeFileSync(out, said.join('\n') + '\n');
const expected = readFileSync('tests/load.txt', 'utf8');
if (said.join('\n') + '\n' !== expected) {
  console.log(`FAIL loading: ${out} is not as tests/load.txt`);
  process.exit(1);
}
console.log(`a session loads files as its own, and again as they change, `
            + `in ${statements} steps`);
