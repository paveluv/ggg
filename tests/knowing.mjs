// tests/knowing.mjs - what the compiler in schwa refuses as it knows
// better must be so (tests/compile.sh runs this):
//
//   node tests/knowing.mjs [compiler.wasm] [how many] [the first]
//
// The judge (schwa/judge.schwa) follows which number a variable has, and
// where in its buffer a place is, through all the ways that lead to a
// line. It refuses a division by what is 0 there, and a read past a
// buffer's end. A program that is right must not be refused so, and one
// that is refused can't be run to see.
//
// So programs are written here at random, of a few numbers and places
// that are set, tested, and carried through loops, jumps, tries, cases
// and calls. At many of their lines they ask: they divide by a - 2, say,
// which is refused only if a is known to be 2 there. Each line that is
// refused is then written anew, to note if a is another number. The
// program must be taken with those, and must note nothing when it runs.
//
// tests/narrowing.mjs asks the other way: what is taken must be so.
//
// The programs are the same each time: they are drawn from a count.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
const programs = Number(process.argv[3] ?? 60);
const begin = Number(process.argv[4] ?? 1);

let failed = 0;
function fail(message) {
  console.log(`FAIL ${message}`);
  failed++;
  if (failed >= 10) process.exit(1);
}

// Numbers that are the same every run: each program has its own row.
function drawn(seed) {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    below: (n) => Math.floor(next() * n),
    one: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

const prologue = `
(layout cell [x i32] [y i32])
(buffer cells cell 4)
(var g i32 0)
(var top (@? cell) none)
(var state i32 0)
(var fuel i32 0)
(var bad i32 0)
(var notes i32 0)
(tag (gone))
(tag (with [n i32]))
(func (draw [n i32]) -> i32
  (set! state (+ (* state 1103515245) 12345))
  (rem-u (shr-u state 16) n))
(func (coin) -> i32 (draw 2))
(func (burn!) (dec! fuel) (when (< fuel 0) (unreachable)))
(func (begin! [seed i32])
  (set! state seed) (set! fuel 60) (set! bad 0)
  (set! g (draw 4)) (set! top (if (coin) (+ cells (draw 4)) none)))
(expose "begin!" begin!)
(func (first-bad) -> i32 bad)
(expose "first-bad" first-bad)
(func (how-many) -> i32 notes)
(expose "how-many" how-many)
(func (change!)
  (when (coin) (set! g (draw 4)))
  (when (coin) (set! top (if (coin) (+ cells (draw 4)) none)))
  (when (= (draw 4) 0) (throw gone))
  (when (= (draw 4) 0) (throw with (draw 4))))
(func (some-cell) -> (@? cell) (if (coin) (+ cells (draw 4)) none))
(func (a-cell) -> (@ cell) (+ cells (draw 4)))
(func inline (or-1 [n i32]) -> i32 (when (not n) (set! n 1)) n)
(func inline (down [n i32]) -> i32
  (if (> n 0) (then (return_call down (- n 1))) (else n)))
(func inline (or-first [p (@? cell)]) -> (@ cell)
  (if-some (c p) (then c) (else cells)))
;; Notes a line that was refused, if what it was refused for isn't so.
(func (holds [so i32] [line i32])
  (inc! notes)
  (when (and (= bad 0) (not so)) (set! bad line)))
(func (count-of [p (@? cell)]) -> i32
  (if p (- p cells) 9))
`;

function written(seed) {
  const r = drawn(seed);
  let fresh = 0;
  const of = (scope, ...types) => scope.filter((v) => types.includes(v.type));
  const small = () => r.below(4);

  function number(scope, d) {
    const n = r.one(of(scope, 'n')).name;
    if (d <= 0 || r.chance(0.35)) return r.chance(0.5) ? n : `${small()}`;
    return r.one([
      () => `(+ ${number(scope, d - 1)} ${small()})`,
      () => `(- ${number(scope, d - 1)} ${number(scope, d - 1)})`,
      () => `(* ${number(scope, d - 1)} ${small()})`,
      () => `(bit-and ${number(scope, d - 1)} 3)`,
      () => `(if ${test(scope, d - 1)} ${number(scope, d - 1)} ` +
            `${number(scope, d - 1)})`,
      () => `(select ${number(scope, d - 1)} ${number(scope, d - 1)} ` +
            `${test(scope, d - 1)})`,
      () => `(local.tee ${n} ${number(scope, d - 1)})`,
      () => `(or-1 ${number(scope, d - 1)})`,
      () => `(down ${number(scope, 0)})`,
      () => '(draw 4)',
      () => 'g',
      () => `(shr ${number(scope, d - 1)} 1)`,
      () => test(scope, d - 1),
    ])();
  }
  function place(scope, d, sure) {
    const ps = of(scope, ...(sure ? ['q'] : ['p', 'q']));
    if (ps.length && r.chance(0.4)) return r.one(ps).name;
    return r.one([
      () => `(+ cells ${small()})`,
      () => sure ? '(a-cell)' : '(some-cell)',
      () => sure ? `(or-first ${place(scope, d - 1, false)})` : 'top',
      () => d <= 0 ? 'cells'
        : `(if ${test(scope, d - 1)} (+ cells ${small()}) ` +
          `${place(scope, d - 1, sure)})`,
      () => sure ? 'cells' : `(let ([no (@? cell) none]) no)`,
    ])();
  }
  function test(scope, d) {
    const n = r.one(of(scope, 'n')).name;
    const p = r.one(of(scope, 'p')).name;
    if (d > 0 && r.chance(0.35)) {
      const [a, b] = [test(scope, d - 1), test(scope, d - 1)];
      return r.one([`(and ${a} ${b})`, `(or ${a} ${b})`, `(not ${a})`]);
    }
    return r.one([`(= ${n} ${small()})`, `(= ${n} ${small()})`,
                  `(!= ${n} ${small()})`, `(!= ${n} 0)`, `(not ${n})`,
                  `(< ${n} ${small()})`, `(!= ${p} none)`, `(= ${p} none)`,
                  `(not ${p})`, '(coin)', `(= g ${small()})`,
                  '(!= top none)']);
  }

  // A line that is refused if something is known there: what it is, and
  // what must then be so. None of them says anything of its own that
  // the judge would go by further down, as a sure does.
  function ask(scope) {
    const k = r.below(6);
    if (k < 3) {
      const n = r.chance(0.1) ? 'g' : r.one(of(scope, 'n')).name;
      const v = small();
      return `\n;; ${k} (= ${n} ${v})\n(drop (/ 7 (- ${n} ${v})))\n`;
    }
    if (k === 3) {
      const p = r.chance(0.1) ? 'top' : r.one(of(scope, 'p')).name;
      return `\n;; ${k} (= ${p} none)\n(drop (/ 7 (!= ${p} none)))\n`;
    }
    const q = r.one([...of(scope, 'q'), ...of(scope, 'q')]).name;
    const v = 1 + r.below(4);
    return `\n;; ${k} (>= (+ (count-of ${q}) ${v}) 4)\n` +
           `(drop (cell.y (+ ${q} ${v})))\n`;
  }

  let around = [];
  function inside(label, make) {
    around.push(label);
    const text = make();
    around.pop();
    return text;
  }
  function stmts(scope, d) {
    const row = [];
    for (let left = 1 + r.below(3); left > 0; left--) {
      row.push(stmt(scope, d));
      if (r.chance(0.6)) row.push(ask(scope));
    }
    return row.join(' ');
  }
  function set(scope, d) {
    const v = r.one(scope);
    const value = v.type === 'n' ? (r.chance(0.5) ? small() : number(scope, d))
      : place(scope, d, v.type === 'q');
    return [v, value];
  }
  function jump(label, scope, d) {
    let more = '';
    if (label.loop && r.chance(0.6)) {
      const [v, value] = set(label.scope, d - 1);
      // what it is set to is worked out here, where another may have
      // its name
      if (!/[a-z][0-9]/.test(value)) more = ` ${v.name} ${value}`;
    }
    return `(br ${label.name}${more})`;
  }
  function stmt(scope, d) {
    if (d <= 0) return ask(scope);
    return r.one([
      () => { const [v, e] = set(scope, 2); return `(set! ${v.name} ${e})`; },
      () => { const [v, e] = set(scope, 1); return `(set! ${v.name} ${e})`; },
      () => {
        const ns = of(scope, 'n');
        return `(set! (values ${r.one(ns).name} ${r.one(ns).name}) ` +
               `(values ${number(scope, 1)} ${number(scope, 1)}))`;
      },
      () => `(set! g ${number(scope, 1)})`,
      () => `(set! top ${place(scope, 1, false)})`,
      () => `(change!)`,
      () => `(if ${test(scope, 2)} (then ${stmts(scope, d - 1)}) ` +
            `(else ${stmts(scope, d - 1)}))`,
      () => `(if ${test(scope, 1)} (then ${stmts(scope, d - 1)}) ` +
            `(else ${stmts(scope, d - 1)}))`,
      () => `(when ${test(scope, 1)} ${stmts(scope, d - 1)} (return))`,
      () => `(when ${test(scope, 1)} (return))`,
      () => {
        const n = r.one(of(scope, 'n')).name;
        const keys = r.one([['(0)', '(1 2)'], ['(3)', '(0 1)', '(2)']]);
        return `(case ${n} ${keys.map((k) =>
          `[${k} ${stmts(scope, d - 1)}]`).join(' ')} ` +
          `[else ${stmts(scope, d - 1)}])`;
      },
      () => {
        const label = { name: `l${++fresh}`, loop: true, scope };
        return `(loop ${label.name} (burn!) ${inside(label, () =>
          stmts(scope, d - 1))} (when ${test(scope, 1)} ` +
          `${jump(label, scope, d)}))`;
      },
      () => `(while ${test(scope, 1)} (burn!) ${stmts(scope, d - 1)})`,
      () => {
        const label = { name: `l${++fresh}` };
        return `(block ${label.name} ${inside(label, () =>
          stmts(scope, d - 1))})`;
      },
      () => around.length
        ? `(when ${test(scope, 1)} ${jump(r.one(around), scope, d)})`
        : ask(scope),
      () => {
        const name = `e${++fresh}`;
        return `(try ${stmts(scope, d - 1)} (when (coin) (throw with ` +
          `${number(scope, 0)})) ${stmts(scope, d - 1)} ` +
          `(catch (with ${name}) ${stmts([...scope,
            { name, type: 'n' }], d - 1)}) ` +
          `(catch_all ${stmts(scope, d - 1)}))`;
      },
      () => {
        const type = r.one(['n', 'n', 'p', 'q']);
        const name = `${type}${++fresh}`;
        const text = type === 'n' ? `[${name} i32 ${number(scope, 1)}]`
          : `[${name} (${type === 'q' ? '@' : '@?'} cell) ` +
            `${place(scope, 1, type === 'q')}]`;
        return `(let (${text}) ${stmts([...scope, { name, type }], d - 1)})`;
      },
      () => {
        const p = r.one(of(scope, 'p')).name, name = `q${++fresh}`;
        return `(if-some (${name} ${p}) (then ${stmts([...scope,
          { name, type: 'q' }], d - 1)}) (else ${stmts(scope, d - 1)}))`;
      },
    ])();
  }

  const names = [];
  let text = `(module (out knowing k${seed})\n  (import (ggg base)))\n` +
    prologue;
  for (let k = 0; k < 10; k++) {
    around = [];
    const scope = [{ name: 'a0', type: 'n' }, { name: 'b0', type: 'n' },
                   { name: 'p0', type: 'p' }, { name: 'q0', type: 'q' }];
    text += `(func (f${k} [a0 i32] [b0 i32])\n(let ([p0 (some-cell)] ` +
            `[q0 (a-cell)])\n${stmts(scope, 4)}))\n(expose "f${k}" f${k})\n`;
    names.push(`f${k}`);
  }
  return { text, names };
}

// Builds a file here, and returns what the compiler said, or null.
const module = await WebAssembly.compile(readFileSync(compiler));
const libraries = new Map();
function build(path) {
  let made;
  const bytes = (at, n) => new Uint8Array(made.memory.buffer, at, n);
  const string = (at) => new TextDecoder().decode(bytes(at + 4,
    new Uint32Array(made.memory.buffer, at, 1)[0]).slice());
  const read = (name) => {
    if (name === path) return readFileSync(name);
    if (!libraries.has(name)) libraries.set(name, readFileSync(name));
    return libraries.get(name);
  };
  const lines = [];
  made = nodeInstance(module, [path, path.replace(/\.schwa$/, '.wasm')],
                      undefined, {
    host: { log: (at) => { lines.push(string(at)); } },
    file: {
      size: (at) => read(string(at)).length,
      read(at, to, n) {
        const from = read(string(at)).subarray(0, n);
        bytes(to, from.length).set(from);
        return from.length;
      },
      put: (h, at, n) => n,
    },
  });
  return made.main() === 0 ? null : lines.join('\n').trim();
}

const count = { asked: 0, refused: [0, 0, 0], notes: 0 };
mkdirSync('out/knowing', { recursive: true });
for (let seed = begin; seed < begin + programs; seed++) {
  const { text, names } = written(seed);
  const path = `out/knowing/k${seed}.schwa`;
  const lines = text.split('\n');
  const about = (i) => /^;; (\d) (\(.*\))$/.exec(lines[i - 1] ?? '');
  const asks = lines.keys().filter(about).toArray();
  count.asked += asks.length;
  let broken = false;
  for (;;) {
    writeFileSync(path, lines.join('\n'));
    const said = build(path);
    if (!said) break;
    const at = [...said.matchAll(/^\S+\.schwa:(\d+): /gm)]
      .map(([, line]) => line - 1);
    if (!at.length || !at.every((i) => about(i) &&
                                       !lines[i].startsWith('(holds '))) {
      fail(`${path} is refused, and not where it asks:\n` +
           said.split('\n').slice(0, 4).join('\n'));
      broken = true;
      break;
    }
    for (const i of new Set(at)) {
      const [, kind, so] = about(i);
      lines[i] = `(holds ${so} ${i + 1})`;
      count.refused[kind < 3 ? 0 : kind < 4 ? 1 : 2]++;
    }
  }
  if (broken) continue;
  // what was taken isn't asked as it runs: it may well divide by 0
  for (const i of asks) if (!lines[i].startsWith('(holds ')) lines[i] = '';
  writeFileSync(path, lines.join('\n'));
  const said = build(path);
  if (said) { fail(`${path}: ${said.split('\n')[0]}`); continue; }
  const bytes = readFileSync(path.replace(/\.schwa$/, '.wasm'));
  const e = new WebAssembly.Instance(new WebAssembly.Module(bytes), {})
    .exports;
  for (const name of names) {
    for (let turn = 0; turn < 32; turn++) {
      e['begin!'](turn * 7919 + seed);
      try {
        e[name](turn & 3, turn >> 2 & 3);
      } catch (x) {
        // it threw, or its loops ran out of the turns that they have
        if (!(x instanceof WebAssembly.Exception) &&
            x.message !== 'unreachable') {
          fail(`${path}: ${name}: ${x.message}`);
        }
      }
      const line = e['first-bad']();
      if (line) {
        fail(`${path}:${line}: ${name}, turn ${turn}: this isn't so, and ` +
             `the compiler refused a line for it: ${about(line - 1)[2]}`);
        break;
      }
    }
  }
  count.notes += e['how-many']();
}
if (failed) process.exit(1);
const [zero, none, past] = count.refused;
if (!zero || !none || !past || !count.notes) {
  console.log('FAIL nothing of a kind is refused: the programs ask nothing');
  process.exit(1);
}
console.log(`of ${count.asked} lines that are refused only for what is ` +
            `known there, ${zero} are for a number, ${none} for a place ` +
            `that is none\nand ${past} for one past a buffer's end; and ` +
            `each time that a program came to one, ${count.notes} in all, ` +
            'it was so');
