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

// A program with a name that a library it imports whole has too, and two
// libraries that both give one name, which is then neither's.
const own = `(module (out load own)
  (import (ggg base) (out load own left) (out load own right)))

(func (str-len [n i32]) -> i32 (+ n (left)))
(func (length) -> i32 (str-len 3))
`;
const left = (more = '') => `(library (out load own left)
  (layer 60)
  (export left twofold${more}))

(func (left) -> i32 10)
(func (twofold) -> i32 1)
(func (length) -> i32 9)
`;
const right = `(library (out load own right)
  (layer 60)
  (import (ggg base))
  (export right twofold))

(func (right) -> i32 (str-len "right"))
(func (twofold) -> i32 2)
`;

// Two libraries that a session imports, so that every session has them,
// as it has a stack's: the wall is made of the paint, and calls its
// functions. The paint has what such a library may: a variable, a
// constant, a macro, an inline function, a function's value, a layout
// and memory of it, one that has places of itself, and a hook, which
// the wall gives its body, and another, which nothing does at first.
const paint = (changes = []) => {
  let text = `(library (out load paint)
  (layer 60)
  (import (ggg base))
  (export coat! thick thicker shade-of dry drip pot pot-at
          link link-of texture gloss worn))

(var coats i32 0)
(func (coat!) -> i32 (inc! coats) coats)
(const thick 10)
(macro (thicker x) (+ x thick))
(func inline (shade-of [n i32]) -> i32 (* n 2))
(signature (drying [n i32]) -> i32)
(func (dry [n i32]) -> i32 (+ n 1))
(var dries i32 (function drying dry))
(func (drip [n i32]) -> i32 (drying dries n))
(layout pot [full i32])
(buffer pots pot 2)
(func (pot-at [i i32]) -> (@ pot) (+ pots i))
(layout link [next (@? link)] [of i32])
(buffer links link 2)
(func (link-of) -> i32
  (set! (link.next links) (+ links 1))
  (link.of (sure (link.next links))))
(hook (texture [n i32]) -> i32 (* n 100))
(hook (gloss [n i32]) -> i32 (* n 1000))
(func (worn) -> i32 (gloss (texture 1)))
`;
  for (const [from, to] of changes) {
    if (!text.includes(from)) throw new Error(`the paint has no ${from}`);
    text = text.replace(from, to);
  }
  return text;
};
const wall = `(library (out load wall)
  (layer 61)
  (import (ggg base) (out load paint))
  (export wall-of filled brick texture))

(func (wall-of [n i32]) -> i32 (+ (dry n) (thicker (shade-of n))))
(func (filled [i i32]) -> i32 (pot.full (pot-at i)))
(layout brick (sub pot) [baked i32])
(impl (texture [n i32]) -> i32 (* n 3))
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
  // libraries that every session has, by an import: two sessions, each
  // with what it made of them, and its own state in them
  ['out/load/paint.schwa', paint()],
  ['out/load/wall.schwa', wall],
  ':use 0',
  '(import (out load paint) (out load wall))',
  '(func (mine [n i32]) -> i32 (+ (wall-of n) (shade-of 1)))',
  '(mine 1)',
  ':child',
  '(func (theirs) -> i32 (+ (thicker 5) (filled 1)))',
  '(coat!) (coat!)',
  '(set! (pot.full (pot-at 1)) 7) (theirs)',
  '(impl (gloss [n i32]) -> i32 (+ n 1))',
  '(worn)',
  // loaded again as it is, nothing is made of it
  ':load (out load paint)',
  ':load (out load wall)',
  // a function is another: the wall, which calls it directly, does what
  // it does now, and so does the value that was taken of it; and what
  // each session's variables hold is as it was
  ['out/load/paint.schwa', paint([['(+ n 1)', '(+ n 1000)']])],
  ':load (out load paint)',
  '(wall-of 1)',
  '(drip 1)',
  '(coat!)',
  '(theirs)',
  ':use 0',
  '(mine 1)',
  '(coat!)',
  // a constant, which a macro says, and an inline function
  ['out/load/paint.schwa', paint([['thick 10', 'thick 20'],
                                  ['(* n 2)', '(* n 4)']])],
  ':load (out load paint)',
  '(mine 1)',
  // a hook's default, and that of one with a body; the session below
  // has its own body for the first, and keeps it
  ['out/load/paint.schwa', paint([['(* n 1000)', '(* n 2000)'],
                                  ['(* n 100)', '(* n 200)']])],
  ':load (out load paint)',
  '(worn)',
  ':child',
  '(worn)',
  ':use 5',
  '(worn)',
  // a layout has a field more: its memory begins again, and so what
  // begins as it does is made again
  ['out/load/paint.schwa', paint([['[full i32]', '[full i32] [hue i32]']])],
  ':load (out load paint)',
  '(theirs)',
  '(size-of brick)',
  '(set! (pot.hue (pot-at 1)) 5) (pot.hue (pot-at 1))',
  '(link-of)',
  // refused, whole: a name that a session below uses is no more, which
  // says whose; one that is called another way; a hook of another
  // signature; and a mistake
  ['out/load/paint.schwa', paint([['shade-of ', '']])],
  ':load (out load paint)',
  ['out/load/paint.schwa', paint([['(coat!) ->', '(coat! [n i32]) ->']])],
  '(func (again) -> i32 (coat!))',
  ':load (out load paint)',
  ['out/load/paint.schwa', paint([['(gloss [n i32]) ->',
                                   '(gloss [n i32] [m i32]) ->'],
                                  ['(gloss (texture 1))',
                                   '(gloss (texture 1) 2)']])],
  ':load (out load paint)',
  ['out/load/paint.schwa', paint([['(inc! coats)', '(inc! coat)']])],
  ':load (out load paint)',
  '(coat!)',
  '(worn)',
  // it loads one more library, which none has, and says a new name,
  // which those that import it have
  ['out/load/lamp.schwa', lone.replaceAll('lone', 'lamp')],
  ['out/load/paint.schwa',
   paint([['(import (ggg base))', '(import (ggg base) (out load lamp))'],
          ['(export coat!', '(export lit coat!'],
          ['(const thick', '(func (lit) -> i32 (+ 1 (lamp)))\n(const thick']])],
  ':load (out load paint)',
  '(lit)',
  'lamp',
  // and what it imports can't import it
  ['out/load/lamp.schwa',
   lone.replaceAll('lone', 'lamp')
     .replace('(ggg base)', '(ggg base) (out load paint)')],
  ':load (out load lamp)',
  // as it was, but for a name that nothing used
  ['out/load/paint.schwa', paint([[' worn))', '))']])],
  ':load (out load paint)',
  'lit',
  // a variable begins with something else: it begins again, in every
  // session, and what the others hold stays
  ['out/load/paint.schwa', paint([['coats i32 0', 'coats i32 50']])],
  ':load (out load paint)',
  '(coat!)',
  '(theirs)',
  // a session that begins after it all has the last of it
  ':use 0',
  ':child',
  '(wall-of 1)',
  '(coat!)',
  // schwa's own macros are no such library
  ':load (meta prelude)',
  // what a file defines goes before what a library gives it, one that a
  // library exports later too; and what two give is neither's
  ['out/load/own.schwa', own],
  ['out/load/own/left.schwa', left()],
  ['out/load/own/right.schwa', right],
  ':use 0',
  ':child',
  ':load (out load own)',
  '(length)',
  '(+ (str-len 1) (right))',
  '(twofold)',
  ['out/load/own/left.schwa', left(' length')],
  ':load (out load own)',
  '(length)',
  '(func (length) -> i32 (str-len 4))',
  '(length)',
];

// -- the session, as the terminal has it

mkdirSync('out/load/app', { recursive: true });
mkdirSync('out/load/other', { recursive: true });
mkdirSync('out/load/own', { recursive: true });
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

// Lines of 80 columns at the most, broken after a space, as the lines of
// every file in the tree are.
function folded(line) {
  const lines = [];
  while (line.length > 80) {
    const end = line.lastIndexOf(' ', 79) + 1 || 80;
    lines.push(line.slice(0, end).trimEnd());
    line = line.slice(end);
  }
  return [...lines, line];
}

const out = process.argv[2] ?? 'out/load.txt';
const all = said.flatMap((s) => s.split('\n')).flatMap(folded).join('\n');
writeFileSync(out, `${all}\n`);
const expected = readFileSync('tests/load.txt', 'utf8');
if (`${all}\n` !== expected) {
  console.log(`FAIL loading: ${out} is not as tests/load.txt`);
  process.exit(1);
}
console.log(`a session loads files as its own, and again as they change, `
            + `in ${statements} steps`);
