// tests/forever.mjs - a session that goes on and on (schwa/session
// .schwa), under Node: thousands of statements by chance, in sessions
// that begin and end, define what they had again, and lay out many
// times the memory that there is. After each, something that there is
// now has to be what it should: a function's value, a string's bytes,
// data, and a buffer, which begins as zeros and then holds what was
// written to it, and nothing else's.
//
// Then the compiler alone, with nothing run: an app is opened and closed
// again and again, a library loaded as it changes, and statements are
// built, each kind for longer than it takes to use up what a session
// had when nothing of it was given back. From a third of the way on,
// what the compiler's memory is, and how many pieces are kept for the
// sessions that begin later, may grow little more.
//
//   node tests/forever.mjs [how many] [seed] [values]
//
// With `values`, the first half alone: a compiler that sweeps at every
// answer (tests/swept.sh) spoils what is free, and hands none of it out.
//
// The session is the terminal's (tools/repl-worker.mjs).
import { mkdirSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { schwaSession } from '../tools/session.mjs';

const [many = '2500', seed = '1', half] = process.argv.slice(2);
const fail = (why) => {
  console.log(`FAIL a session that goes on: ${why}`);
  process.exit(1);
};

// Numbers by chance, the same ones for the same seed.
let state = Number(seed) * 2654435761 >>> 0;
const chance = (n) => {
  state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
  return ((state ^ (state >>> 13)) >>> 0) % n;
};
const oneOf = (list) => list[chance(list.length)];

const worker = new Worker(
  new URL('../tools/repl-worker.mjs', import.meta.url),
  { workerData: { libraries: ['(ggg base)', '(ggg math)'] } });
worker.on('error', (e) => fail(`the session is lost: ${e.message}`));
let said = [], at = 0, answered;
worker.on('message', (m) => {
  if (m.say !== undefined) said.push(m.say);
  if (m.done) {
    ({ at } = m);
    answered(said);
  }
});
const ask = (what) => new Promise((done) => {
  said = [];
  answered = done;
  worker.postMessage(what);
});

// What each session has: its own names, each { kind, ... }, and the
// session above it.
const sessions = new Map([[0, { above: -1, names: new Map() }]]);
let next = 1;                           // the number of the next one
let words = 0;                          // for strings, each another

// The names that a session gives, a few that it defines again and again:
// no other has them, as a name means one thing in all below it.
const namesOf = (n) => [...'abcdef'].map((c) => `s${n}-${c}`);

// All that a session has, its own and that of those above it.
const all = (n) => {
  const has = new Map();
  for (let s = n; s >= 0; s = sessions.get(s).above) {
    for (const [name, d] of sessions.get(s).names) has.set(name, d);
  }
  return has;
};

const use = async (n) => {
  if (at === n) return;
  const [why] = await ask({ use: n });
  if (at !== n) fail(`session ${n} can't be used: ${why}`);
};

// How it was refused, or null.
const refused = (lines) => lines.find(
  (l) => !/^(defined|redefined|recompiled|unchanged|cpu-only|there is no new)/
    .test(l) && !l.startsWith('  ')) ?? null;

const text = () => `text ${words++} ${'abc'.repeat(chance(9))}`;

// A definition by chance: its statement, and what it is then. A buffer
// is of up to 1.2 MB, so that a few hundred of them are many times the 16
// that there are to lay out; and one may be refused once half is in use.
const plenty = 8 << 20;
const kinds = {
  number: (name) => {
    const v = chance(100000);
    return [`(func (${name}) -> i32 ${v})`, { kind: 'number', v }];
  },
  text: (name) => {
    const v = chance(4) ? text() : `text ${chance(5)}`;
    return [`(func (${name}) -> (@ str) "${v}")`, { kind: 'text', v }];
  },
  data: (name) => {
    const v = Array.from({ length: 3 + chance(200) }, () => chance(1e6));
    return [`(data ${name} i32 ${v.join(' ')})`, { kind: 'data', v }];
  },
  texts: (name) => {
    const v = Array.from({ length: 1 + chance(5) }, text);
    return [`(data ${name} (@ str) ${v.map((t) => `"${t}"`).join(' ')})`,
            { kind: 'texts', v }];
  },
  buffer: (name) => {
    const v = 4 * (1 + chance(chance(3) ? 1000 : 300000));
    return [`(buffer ${name} u8 ${v})`, { kind: 'buffer', v }];
  },
  // of a library's function by its value, which whoever takes it first
  // puts in the table for all
  curve: (name) => {
    const v = oneOf(['sin', 'cos', 'asin', 'acos', 'exp']);
    return [`(func (${name}) -> (@ str)
      (if (= (i32 (* 1000.0 (curve (function curve ${v}) 0.5)))
             ${Math.trunc(1000 * Math[v](0.5))}) "yes" "no"))`,
            { kind: 'curve', v }];
  },
  // each session has a value of its own by it
  variable: (name) => {
    const v = chance(100000);
    return [`(var ${name} i32 ${v})`, { kind: 'variable', v, now: new Map() }];
  },
  // of functions and variables that it, or a session above, has; but for
  // those that are defined with it
  uses: (name, n, others) => {
    const some = [...all(n)].filter(([other, { kind }]) =>
      !others.includes(other) && (kind === 'number' || kind === 'variable'));
    const v = Array.from({ length: some.length && 1 + chance(3) },
                         () => oneOf(some)[0]);
    const forms = v.map(
      (f) => all(n).get(f).kind === 'number' ? `(${f})` : f);
    return [`(func (${name}) -> i32 (+ 1 0 ${forms.join(' ')}))`,
            { kind: 'uses', v }];
  },
};

// Whether a function of any session is made of it, but for those that are
// defined with it.
const used = (name, others) => [...sessions.values()].some((s) =>
  [...s.names].some(([user, d]) => d.kind === 'uses' && d.v.includes(name) &&
                                   !others.includes(user)));

// Forms that give a definition's value as a number, and what that is.
const sum = (t) => [...t].reduce((s, c) => (s * 31 + c.charCodeAt(0)) | 0, 7);
const valued = (name, n) => {
  const { kind, v, now } = all(n).get(name);
  return kind === 'uses' ? v.reduce((sum, a) => sum + valued(a, n), 1)
    : now?.get(n) ?? v;
};
const mark = (n, d, k) => (d.v * 7 + n * 1009 + k * 13) | 0;
const checks = {
  number: (name, d, n) => [`(${name})`, valued(name, n)],
  variable: (name, d, n) => [name, valued(name, n)],
  curve: (name) => [`(sum-of (${name}))`, sum('yes')],
  uses: (name, d, n) => [`(${name})`, valued(name, n)],
  text: (name, d) => [`(sum-of (${name}))`, sum(d.v)],
  data: (name, d) => {
    const k = chance(d.v.length);
    return [`(i32.load (+ ${name} ${k}))`, d.v[k]];
  },
  texts: (name, d) => {
    const k = chance(d.v.length);
    return [`(sum-of (^ (+ ${name} ${k})))`, sum(d.v[k])];
  },
  // all of a buffer, as whether every word of it is what was written
  buffer: (name, d, n) => {
    const has = d.marked?.has(n) ? mark(n, d, d.marked.get(n)) : 0;
    return [`(all-are ((@ i32) (i32 ${name})) ${d.v / 4} ${has})`, 1];
  },
};

async function check(n, name) {
  const d = all(n).get(name);
  await use(n);
  const [form, is] = checks[d.kind](name, d, n);
  const lines = await ask({ statement: form });
  // a buffer has its place from when it is first used: there may be none
  if (d.kind === 'buffer' && !d.marked &&
      lines.at(-1)?.includes('pages of memory')) {
    const live = [...sessions.values()].flatMap((s) => [...s.names.values()])
      .reduce((sum, { kind, v, marked }) =>
        sum + (kind === 'buffer' && (marked || v === d.v) ? v : 0), 0);
    if (live < plenty) {
      fail(`after ${step} steps (seed ${seed}), there is no room for ${d.v} ` +
           `bytes, and only ${live} are of use`);
    }
    full++;
    const owner = [...sessions].find(([, s]) => s.names.get(name) === d);
    await use(owner[0]);
    owner[1].names.set(name, { kind: 'number', v: 0 });
    await ask({ statement: `(func (${name}) -> i32 0)` });
    return;
  }
  if (lines[0] !== String(is)) {
    fail(`after ${step} steps (seed ${seed}), ${form} in session ${n} is ` +
         `${lines.join(' / ')}, not ${is}`);
  }
  // then it is written to: each session has its own of it
  if (d.kind === 'variable' && chance(2)) {
    const v = chance(100000);
    d.now.set(n, v);
    await ask({ statement: `(set! ${name} ${v})` });
  }
  if (d.kind === 'buffer') {
    const k = chance(1000);
    (d.marked ??= new Map()).set(n, k);
    await ask({ statement:
      `(mark! ((@ i32) (i32 ${name})) ${d.v / 4} ${mark(n, d, k)})` });
  }
}

await ask({ begin: true });
for (const helper of [
  '(signature (curve [x f32]) -> f32)',
  `(func (sum-of [t (@ str)]) -> i32
     (let ([s 7]) (for (i 0 (str-len t)) (set! s (+ (* s 31)
       (str-byte t i)))) s))`,
  `(func (all-are [at (@ i32)] [n i32] [is i32]) -> i32
     (for (i 0 n) (unless (= (i32.load (+ at i)) is) (return 0))) 1)`,
  `(func (mark! [at (@ i32)] [n i32] [with i32])
     (for (i 0 n) (i32.store (+ at i) with)))`]) {
  const why = refused(await ask({ statement: helper }));
  if (why) fail(`the test's own function is refused: ${why}`);
}

let step = 0, defined = 0, nots = 0, begun = 0, laid = 0, full = 0;
for (; step < Number(many); step++) {
  const n = oneOf([...sessions.keys()]);
  const what = chance(20);
  if (what === 0 && sessions.size < 6) {
    await use(n);
    await ask({ child: '' });
    if (at !== next) fail(`session ${next} didn't begin`);
    sessions.set(next++, { above: n, names: new Map() });
    begun++;
    // it has all that the ones above it have, in a memory of its own
    for (const name of all(next - 1).keys()) await check(next - 1, name);
  } else if (what === 1 && n) {
    await ask({ endSession: n });
    const gone = new Set([n]);
    for (const [s, { above }] of sessions) if (gone.has(above)) gone.add(s);
    for (const s of gone) sessions.delete(s);
  } else if (what < 12) {
    // one definition, or a few at once
    const own = sessions.get(n).names;
    const some = [...new Set(Array.from({ length: 1 + chance(3) },
                                        () => oneOf(namesOf(n))))];
    const forms = [], are = [];
    let not = false;
    for (const name of some) {
      const [form, is] = kinds[oneOf(Object.keys(kinds))](name, n, some);
      forms.push(form);
      are.push(is);
      // what others are made of can't be of another kind; but for a
      // function of the same type
      const type = ({ kind }) => kind === 'uses' ? 'number' : kind;
      if (used(name, some) && type(own.get(name)) !== type(is)) not = true;
    }
    const form = forms.length > 1 ? `(begin ${forms.join('\n')})` : forms[0];
    await use(n);
    const lines = await ask({ statement: form });
    const why = refused(lines);
    if (not) {
      if (!why) fail(`${form.slice(0, 200)} is taken, which breaks others`);
      nots++;
    } else if (why) fail(`${form.slice(0, 200)} is refused: ${why}`);
    // what is as it was keeps what was written to it
    const same = lines.find((l) => l.startsWith('unchanged'));
    for (const [k, name] of some.entries()) {
      const was = own.get(name);
      // a variable alone, defined again, is only set, in its session
      if (some.length === 1 && was?.kind === 'variable' &&
          are[k].kind === 'variable') was.now.set(n, are[k].v);
      else if (!not && !same?.split(/[ ,]+/).includes(name)) {
        own.set(name, are[k]);
        defined++;
        if (are[k].kind === 'buffer') laid += are[k].v;
      }
      if (own.has(name)) await check(n, name);
    }
  }
  const from = oneOf([...sessions.keys()]), has = [...all(from).keys()];
  if (has.length) await check(from, oneOf(has));
}
// all that there is, in every session
for (const n of sessions.keys()) {
  for (const name of all(n).keys()) await check(n, name);
}
console.log(`a session goes on: ${step} steps, ${defined} definitions, ` +
            `${begun} sessions begun, and ${Math.round(laid / 1e6)} MB of ` +
            `buffers laid out in 16; ${nots + full} refused, as they should`);
if (half === 'values') process.exit(0);

// -- what it takes

const compiler = schwaSession(['(ggg base)']);
const kept = new Set();                 // the pieces not forgotten
let pieces = 0;
const heard = (lines) => {
  for (const line of lines) {
    const [kind, a] = line.split('\t');
    if (kind === 'error') fail(`it is refused: ${a.slice(0, 300)}`);
    if (kind === 'piece') kept.add(++pieces);
    if (kind === 'forget') {
      for (const n of a.split(' ')) {
        if (!kept.delete(Number(n))) fail(`piece ${n} is forgotten twice`);
      }
    }
  }
  return lines;
};
heard(await compiler.begun);
mkdirSync('out/forever', { recursive: true });
const library = (i) => `(library (out forever changing)
  (layer 60)
  (import (ggg base))
  (export of-${i % 2} shape shape-size))
(layout shape [at i32] ${i % 3 ? '[more f32]' : ''} [last i32 ${i % 5 + 1}])
(func (of-${i % 2}) -> i32 ${i})
(buffer shapes shape 64)
(func (shape-size) -> i32 (+ (size-of shape) (i32 shapes)))
`;
const change = async (i) => {
  writeFileSync('out/forever/changing.schwa', library(i));
  return i ? compiler.load('(out forever changing)')
    : compiler.statement('(import (out forever changing))');
};
const long = {
  'an app opened and closed': [300, async () => {
    const begun = heard(await compiler.child(''));
    heard(await compiler.load('(games fireflies)'));
    return compiler.endSession(Number(
      begun.find((l) => l.startsWith('session\t')).split('\t')[1]));
  }],
  'a library changed and loaded': [3000, change],
  'a function defined again': [15000, (i) => compiler.statement(
    `(func (again [x i32]) -> i32 (for (i 0 x) (inc! x ${i})) x)`)],
  'a text that is run': [9000, (i) => compiler.statement(
    `(str-len "a text that no statement had before: ${i}")`)],
};
for (const [what, [times, does]] of Object.entries(long)) {
  let bytes, held;
  for (let i = 0; i < times; i++) {
    heard(await does(i));
    if (i === Math.floor(times / 3)) {
      [bytes, held] = [compiler.bytes(), kept.size];
    }
  }
  const more = compiler.bytes() - bytes;
  if (more > 3 << 20 || kept.size > held + 80) {
    fail(`${what} ${times} times: from a third on the compiler takes ${
      more >> 10} KB more, and ${kept.size - held} more pieces are kept`);
  }
}
console.log(`and the compiler's memory, ${compiler.bytes() >> 20} MB, and ` +
            `the ${kept.size} pieces kept of ${pieces} grow no more`);
process.exit(0);
