// tests/borrowing.mjs - holds what is borrowed to what is copied, of
// programs written at random (tests/compile.sh runs this):
//
//   node tests/borrowing.mjs [compiler.wasm] [how many]
//
// A call that is written out borrows its operands, and a let's variable
// another variable, where the program is the same for it
// (schwa/expand.schwa, ex-inline). Whether it is the same is what goes
// wrong, and in ways that one case each doesn't find: a parameter set
// in a loop, a variable set by the operand after the one that read it,
// a name of a name given to a call that sets its own. So each program
// here is written twice. Once as it is: functions that are written
// out, calling one another with variables, numbers and what sets
// variables; lets of other variables' names; loops to a variable's
// end. And once with nothing to borrow: the same functions called, and
// every other name bound to (+ v 0). Both are built, and every function
// of the two must return the same, whatever it is given.
//
// The bodies have what else a call can change as it is written out: a
// case of a parameter, which reads it for each clause; a parameter set
// by a macro that stands for it; and a let's variable with no first
// value, which is 0 each time that the let is come to, in a loop and
// in a function that goes round.
//
// And then programs of records in records, the same two ways: calls
// that are written out given a record in a record of a variable's,
// whose bodies read and write its fields, walk on from it in loops and
// set it, and whose operands set the variable. There what the
// functions leave in memory must be the same as well.
//
// The programs are the same each time: they are drawn from a count,
// not from the clock. A few are built by the compiler that Chez runs
// as well, and must be the same bytes.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
const programs = Number(process.argv[3] ?? 300);

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

// Numbers that are the same every run: each program has its own row.
function drawn(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    below: (n) => Math.floor(next() * n),
    one: (list) => list[Math.floor(next() * list.length)],
  };
}

// Writes a program. Where a name alone is what a let binds, or where a
// loop ends, it is written between marks, for the two ways of saying it.
function written(seed) {
  const r = drawn(seed);
  const round = ['spin', 'turns'];
  const helpers = [['spin', 2]];
  let fresh = 0;
  const name = () =>
    r.next() < 0.5 ? r.one(['x', 'y', 'z', 'w']) : `v${++fresh}`;
  const number = () =>
    String(r.one([0, 1, 2, 3, 5, 7, 9, 63, 64, 1000, 100000, -1, -70]));

  function operand(d, scope, sets) {
    const k = r.next();
    if (k < 0.40 && scope.length) return r.one(scope);
    if (k < 0.65) return number();
    if (k < 0.80 && sets.length) {
      return `(local.tee ${r.one(sets)} ${operand(d - 1, scope, sets)})`;
    }
    return expr(d - 1, scope, sets);
  }

  function expr(d, scope, sets) {
    if (d <= 0 || r.next() < 0.18) {
      return scope.length && r.next() < 0.7 ? r.one(scope) : number();
    }
    const k = r.next();
    if (k < 0.20) {
      // a product is of a variable, so that none is numbers alone: those
      // are worked out as the module is built, and may fit no i32
      const op = r.one(['+', '-', '*', 'bit-xor']);
      const second = op === '*' && scope.length
        ? r.one(scope)
        : expr(d - 1, scope, sets);
      return `(${op} ${expr(d - 1, scope, sets)} ${second})`;
    }
    if (k < 0.30) {
      const op = r.one(['min', 'max']);
      // what a call or a let leaves, and then what sets its variable
      if (sets.length && r.next() < 0.4) {
        const v = r.one(sets);
        const ones = helpers.filter(h => h[1] === 1);
        const first = ones.length && r.next() < 0.6
          ? `(${r.one(ones)[0]} ${v})`
          : `(let ([q @${v}@]) q)`;
        return `(${op} ${first} ` +
               `(local.tee ${v} ${operand(d - 1, scope, sets)}))`;
      }
      return `(${op} ${expr(d - 1, scope, sets)} ${operand(d, scope, sets)})`;
    }
    if (k < 0.40 && sets.length) {
      return `(local.tee ${r.one(sets)} ${expr(d - 1, scope, sets)})`;
    }
    if (k < 0.46) {
      // few keys are a test each, and more a table
      const keys = r.next() < 0.7 ? [1, 2] : [0, 1, 2, 3, 5];
      const clauses = keys.map(key =>
        `[(${key}) ${expr(d - 2, scope, sets)}]`);
      const of = sets.length && r.next() < 0.6
        ? r.one(sets)
        : operand(d, scope, sets);
      return `(case ${of} ${clauses.join(' ')} ` +
             `[else ${expr(d - 1, scope, sets)}])`;
    }
    if (k < 0.62) return aLet(d, scope, sets);
    if (k < 0.90) {
      const [f, n] = r.one(helpers);
      if (f === 'spin') {
        return `(${r.one(round)} (bit-and ${operand(d, scope, sets)} 7) ` +
               `${operand(d, scope, sets)})`;
      }
      const given = [];
      for (let i = 0; i < n; i++) given.push(operand(d, scope, sets));
      // one operand reads a variable, by its name or by what a let
      // leaves, and the next sets it
      if (n >= 2 && sets.length && r.next() < 0.35) {
        const v = r.one(sets);
        const at = r.below(n - 1);
        given[at] = r.next() < 0.3 ? `(let ([q @${v}@]) q)` : v;
        given[at + 1] = `(local.tee ${v} ${operand(d - 1, scope, sets)})`;
      }
      return `(${f} ${given.join(' ')})`;
    }
    if (k < 0.95) {
      // a case, whose index is read once for each key: few keys, or a
      // row of them, which is a table
      const keys = r.one([[[1], [2, 7]], [[0, 3], [5]], [[0], [1, 2], [3, 5]],
                          [[-1, 9], [64]]]);
      const clauses = keys.map(
        of => `[(${of.join(' ')}) ${expr(d - 1, scope, sets)}]`);
      return `(case ${operand(d, scope, sets)} ${clauses.join(' ')} ` +
             `[else ${expr(d - 1, scope, sets)}])`;
    }
    return `(if (bit-and ${expr(d - 1, scope, sets)} 1) ` +
           `${expr(d - 1, scope, sets)} ${expr(d - 1, scope, sets)})`;
  }

  function aLet(d, outer, outerSets) {
    const scope = [...outer];
    const sets = [...outerSets];
    const binds = [];
    let both = null;
    for (let left = 1 + r.below(3); left > 0; left--) {
      const n = name();
      if (r.next() < 0.12) {
        binds.push(`[${n} i32]`);
        if (!scope.includes(n)) scope.push(n);
        if (!sets.includes(n)) sets.push(n);
        continue;
      }
      const of = scope.length && r.next() < 0.6 ? r.one(scope) : null;
      const init = of ? `@${of}@` : expr(d - 1, scope, sets);
      if (of && of !== n) both = [of, n];
      binds.push(r.next() < 0.3 ? `[${n} i32 ${init}]` : `[${n} ${init}]`);
      if (!scope.includes(n)) scope.push(n);
      if (!sets.includes(n)) sets.push(n);
    }
    const body = [];
    for (let left = r.below(4); left > 0; left--) {
      body.push(stmt(d - 1, scope, sets));
    }
    // a variable and its other name, both given to one call
    const twos = helpers.filter(h => h[0] !== 'spin' && h[1] >= 2);
    if (both && twos.length && r.next() < 0.35) {
      const [f, n] = r.one(twos);
      const given = r.next() < 0.5 ? [...both] : [both[1], both[0]];
      while (given.length < n) given.push(operand(d - 1, scope, sets));
      return `(let (${binds.join(' ')}) ${body.join(' ')} ` +
             `(+ (${f} ${given.join(' ')}) ${both[0]} ${both[1]}))`;
    }
    // one of the two is set, and then both are read
    if (both && r.next() < 0.3) {
      const set = sets.includes(both[0]) && r.next() < 0.5 ? both[0] : both[1];
      return `(let (${binds.join(' ')}) ${body.join(' ')} ` +
             `(set! ${set} ${operand(d - 1, scope, sets)}) ` +
             `(- ${both[1]} ${both[0]}))`;
    }
    const last = r.next() < 0.3 ? r.one(scope) : expr(d - 1, scope, sets);
    return `(let (${binds.join(' ')}) ${body.join(' ')} ${last})`;
  }

  function stmt(d, scope, sets) {
    const k = r.next();
    if (!sets.length || (d <= 0 && k < 0.5)) {
      return `(drop ${expr(d, scope, sets)})`;
    }
    if (k < 0.35) {
      const v = r.one(sets);
      return `(set! ${r.next() < 0.2 ? `(itself ${v})` : v} ` +
             `${expr(d - 1, scope, sets)})`;
    }
    if (k < 0.50) return `(inc! ${r.one(sets)} ${operand(d, scope, sets)})`;
    if (k < 0.70) {
      // the count is read and never set, so the loop ends
      const i = `i${++fresh}`;
      const end = r.next() < 0.6 ? r.one(scope) : expr(d - 1, scope, sets);
      const start = r.next() < 0.3 ? `(bit-and ${r.one(scope)} 1)` : '0';
      const body = [];
      for (let left = 1 + r.below(2); left > 0; left--) {
        body.push(stmt(d - 1, [...scope, i], sets));
      }
      if (r.next() < 0.5) {
        // to a variable's end
        const e = `e${++fresh}`;
        return `(let ([${e} (bit-and ${end} 3)]) ` +
               `(for (${i} ${start} @${e}@) ${body.join(' ')}))`;
      }
      return `(for (${i} ${start} (bit-and ${end} 3)) ${body.join(' ')})`;
    }
    if (k < 0.85) {
      return `(when (bit-and ${expr(d - 1, scope, sets)} 1) ` +
             `${stmt(d - 1, scope, sets)})`;
    }
    return `(drop ${expr(d - 1, scope, sets)})`;
  }

  const out = [
    '(macro (itself v) v)\n' +
    '(func inline (spin [n i32] [acc i32]) -> i32\n' +
    '  (if (> n 0)\n' +
    '      (return_call spin (- n 1) (+ acc n))\n' +
    '      acc))\n',
    '(func inline (turns [n i32] [acc i32]) -> i32\n' +
    '  (let ([here i32])\n' +
    '    (inc! here n)\n' +
    '    (if (> n 0)\n' +
    '        (return_call turns (- n 1) (+ acc here))\n' +
    '        acc)))\n'];
  for (let j = 0, most = 2 + r.below(4); j < most; j++) {
    const n = 1 + r.below(3);
    const params = [];
    for (let k = 0; k < n; k++) params.push(`p${k}`);
    const sets = r.next() < 0.7 ? [...params] : [];
    // a sum that begins as nothing, in a variable that says no value
    const summed = r.next() < 0.3;
    const scope = summed ? [...params, 's'] : [...params];
    if (summed) sets.push('s');
    const body = [];
    for (let left = r.below(3); left > 0; left--) {
      body.push(stmt(2, scope, sets));
    }
    // one parameter counted, and then asked which number it is
    const counted = sets.length && r.next() < 0.2 ? r.one(params) : null;
    if (counted) body.push(`(inc! ${counted})`);
    const last = counted
      ? `(case ${counted} ${[0, 1, 2, 3, 4, 6, 8, 10]
          .slice(...r.one([[1, 3], [2, 4], [4, 7], [5, 8]]))
          .map(key => `[(${key}) ${expr(0, scope, sets)}]`).join(' ')} ` +
        `[else ${r.one(params)}])`
      : r.next() < 0.25 ? r.one(params) : expr(2, scope, sets);
    const code = `${body.join('\n  ')}\n  ${last}`;
    out.push(`(func inline (h${j} ${params.map(p => `[${p} i32]`).join(' ')})` +
             ` -> i32\n  ` +
             (summed
               ? `(let ([s i32])\n  (inc! s ${r.one(params)})\n  ${code})`
               : code) +
             ')\n');
    helpers.push([`h${j}`, n]);
  }
  for (let k = 0; k < 6; k++) {
    // the last two call a function again and again, given a number or two
    const [f, n] = r.one(helpers.slice(1));
    const given = () => (r.next() < 0.6 ? number() : r.one(['a', 'b', 'i']));
    const operands = Array.from({ length: n }, given).join(' ');
    const value = k < 4
      ? expr(4, ['a', 'b'], ['a', 'b'])
      : `(let ([sum 0])\n    (for (i 0 (bit-and b 3))\n      ` +
        `(set! sum (+ (* sum 31) (${f} ${operands}))))\n    sum)`;
    out.push(`(func (m${k} [a i32] [b i32]) -> i32\n  ${value})\n` +
             `(expose "m${k}" m${k})\n`);
  }
  return out.join('\n');
}

// Writes a program of records in records: functions that are written
// out, given two leaves, l and m, or two branches, b and c, and a
// number, n; and functions that give them the leaves and the branches
// of trees p and q. A tree is 32 bytes, a branch 28 and a leaf 8.
function writtenParts(seed) {
  const r = drawn(seed);
  const helpers = [];
  const number = () => String(r.one([0, 1, 2, 3, 7, 64, -1, -70]));
  const names = { leaf: ['l', 'm'], branch: ['b', 'c'] };
  const field = () => r.one(['first', 'value']);

  // a leaf of the parameters: one of them, or one in one
  function leafOf(kind) {
    const x = r.one(names[kind]);
    return kind === 'leaf' ? x : `(branch.${r.one(['part', 'more'])} ${x})`;
  }

  // what a helper of `kind` gives one that is given what `to` names
  function given(kind, to) {
    const x = to === 'leaf' ? leafOf(kind) : r.one(names.branch);
    return r.next() < 0.8 ? x : `(+ ${x} 1)`;
  }

  function value(kind, d) {
    const k = r.next();
    if (d <= 0 || k < 0.20) return r.next() < 0.5 ? 'n' : number();
    if (k < 0.40) {
      return kind === 'branch' && r.next() < 0.3
        ? `(branch.flags ${r.one(names.branch)})`
        : `(leaf.${field()} ${leafOf(kind)})`;
    }
    if (k < 0.55) {
      return `(${r.one(['+', '-', 'bit-xor'])} ${value(kind, d - 1)} ` +
             `${value(kind, d - 1)})`;
    }
    const callable = helpers.filter(h => kind === 'branch' || h[1] === 'leaf');
    if (k < 0.75 && callable.length) {
      const [f, to] = r.one(callable);
      return `(${f} ${given(kind, to)} ${given(kind, to)} ` +
             `${value(kind, d - 1)})`;
    }
    if (k < 0.88) {
      // a leaf kept while what it is in is set, or walks on
      return `(let ([e ${leafOf(kind)}]) ${stmt(kind, d - 1)} ` +
             `(+ (leaf.value e) ${value(kind, d - 1)}))`;
    }
    return `(if (bit-and ${value(kind, d - 1)} 1) ${value(kind, d - 1)} ` +
           `${value(kind, d - 1)})`;
  }

  function stmt(kind, d) {
    const one = () => r.one(names[kind]);
    const k = r.next();
    if (k < 0.25) {
      return kind === 'branch' && r.next() < 0.3
        ? `(set! (branch.flags ${one()}) ${value(kind, d - 1)})`
        : `(set! (leaf.${field()} ${leafOf(kind)}) ${value(kind, d - 1)})`;
    }
    if (k < 0.40) return `(set! ${one()} ${one()})`;
    if (k < 0.55) return `(set! ${one()} (+ ${one()} 1))`;
    if (k < 0.65) return `(set! n ${value(kind, d - 1)})`;
    if (k < 0.85 && d > 0) {
      // a walk on, as many as n says
      return `(for (i${d} 0 (bit-and n 3)) ${stmt(kind, d - 1)} ` +
             `(set! ${one()} (+ ${one()} 1)))`;
    }
    return `(when (bit-and ${value(kind, d - 1)} 1) ${stmt(kind, d - 1)})`;
  }

  // a branch or a leaf of tree p or q: one after it, or that after
  // setting p, or by another name
  function of(to, d) {
    const t = r.one(['p', 'q']);
    const branch = `(tree.part ${t})`;
    const x = to === 'leaf'
      ? `(branch.${r.one(['part', 'more'])} ${branch})`
      : branch;
    const k = r.next();
    if (k < 0.65) return x;
    if (k < 0.75) return `(+ ${x} 1)`;
    if (k < 0.85) return `(begin (set! ${t} ${t === 'p' ? 'q' : 'p'}) ${x})`;
    if (k < 0.92) {
      const named = x.replace(`(tree.part ${t})`, '(tree.part s)');
      return `(let ([s ${t}]) ${named})`;
    }
    return d > 0 ? of(to, d - 1) : x;
  }

  // a number, which may read a leaf of p, or set p
  function amount(d) {
    const k = r.next();
    if (k < 0.40) return r.one(['a', number()]);
    if (k < 0.60) return '(leaf.value (branch.part (tree.part p)))';
    if (k < 0.75) return '(begin (set! p q) a)';
    return call(d - 1);
  }

  function call(d) {
    if (d <= 0 || !helpers.length) return 'a';
    const [f, to] = r.one(helpers);
    return `(${f} ${of(to, d)} ${of(to, d)} ${amount(d)})`;
  }

  function step(d) {
    const k = r.next();
    if (k < 0.55) return `(set! acc (bit-xor (* acc 31) ${call(2)}))`;
    if (k < 0.70) return r.next() < 0.5 ? '(set! p q)' : '(set! q p)';
    if (k < 0.85) {
      const t = r.one(['p', 'q']);
      return `(set! (leaf.value (branch.part (tree.part ${t}))) ` +
             `${amount(1)})`;
    }
    if (d > 0) return `(for (j 0 (bit-and a 3)) ${step(d - 1)})`;
    return `(set! acc (+ acc ${call(1)}))`;
  }

  const out = ['(layout leaf [first i32] [value i32])\n' +
               '(layout branch [flags i32] [part leaf] [more leaf 2])\n' +
               '(layout tree [header i32] [part branch])\n' +
               '(buffer trees tree 64)\n' +
               '(func (where) -> i32 (i32 trees))\n' +
               '(expose "where" where)\n'];
  for (let j = 0, most = 2 + r.below(4); j < most; j++) {
    const kind = j && r.next() < 0.5 ? 'branch' : 'leaf';
    const [x, y] = names[kind];
    const body = [];
    for (let left = r.below(4); left > 0; left--) body.push(stmt(kind, 2));
    out.push(`(func inline (g${j} [${x} (@ ${kind})] [${y} (@ ${kind})] ` +
             `[n i32]) -> i32\n  ${body.join('\n  ')}\n  ` +
             `${value(kind, 2)})\n`);
    helpers.push([`g${j}`, kind]);
  }
  for (let k = 0; k < 4; k++) {
    const body = [];
    for (let left = 1 + r.below(3); left > 0; left--) body.push(step(1));
    out.push(`(func (m${k} [p (@ tree)] [q (@ tree)] [a i32]) -> i32\n` +
             `  (let ([acc 0])\n    ${body.join('\n    ')}\n    acc))\n` +
             `(expose "m${k}" m${k})\n`);
  }
  return out.join('\n');
}

// Builds a file with the compiler, and returns the module's bytes.
function built(path, text) {
  writeFileSync(path, text);
  const made = path.replace(/\.schwa$/, '.wasm');
  const ran = spawnSync(process.execPath,
                        ['tools/run.mjs', compiler, path, made],
                        { encoding: 'utf8' });
  if (ran.status !== 0) {
    fail(`${path} is not built:\n${(ran.stdout + ran.stderr).trim()}`);
  }
  return readFileSync(made);
}

const given = [0, 1, 2, 3, 5, 7, 8, 9, -1, -8, 100, 123456, 2147483647];
mkdirSync('out/borrowing', { recursive: true });
let calls = 0;
let byChez = 0;
for (let seed = 1; seed <= programs; seed++) {
  const text = written(seed);
  const head = (way) => `(module (out borrowing ${way}${seed}))\n\n`;
  // as it is; and with nothing to borrow: calls, and names that are sums
  const borrowed = built(
    `out/borrowing/b${seed}.schwa`,
    head('b') + text.replace(/@(\w+)@/g, '$1'));
  const copied = built(
    `out/borrowing/c${seed}.schwa`,
    head('c') + text.replace(/@(\w+)@/g, '(+ $1 0)')
      .replace(/\(func inline /g, '(func '));
  const [b, c] = [borrowed, copied].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports);
  for (let k = 0; k < 6; k++) {
    for (const x of given) {
      for (const y of given) {
        calls++;
        const [had, wanted] = [b, c].map(of => of[`m${k}`](x, y));
        if (had !== wanted) {
          fail(`out/borrowing/b${seed}.schwa: (m${k} ${x} ${y}) is ${had}, ` +
               `and ${wanted} with nothing borrowed ` +
               `(out/borrowing/c${seed}.schwa)`);
        }
      }
    }
  }
  if (seed % 30 === 0 && compiler === 'out/schwac.wasm') {
    const ran = spawnSync('scheme', ['--script', 'meta/build.ss',
                                     `out/borrowing/b${seed}.schwa`,
                                     'borrowing-chez'],
                          { encoding: 'utf8' });
    if (ran.status !== 0) {
      fail(`Chez's doesn't build out/borrowing/b${seed}.schwa:\n` +
           (ran.stdout + ran.stderr).trim());
    }
    if (!readFileSync('out/borrowing-chez.wasm').equals(borrowed)) {
      fail(`the compilers build out/borrowing/b${seed}.schwa differently`);
    }
    byChez++;
  }
}

// The programs of records in records, each called on trees 0 to 3 of
// its buffer, which is filled the same before every call.
const parts = Math.ceil(programs / 3);
let partCalls = 0;
for (let seed = 1; seed <= parts; seed++) {
  const text = writtenParts(seed);
  const head = (way) => `(module (out borrowing ${way}${seed}))\n\n`;
  const borrowed = built(`out/borrowing/pb${seed}.schwa`, head('pb') + text);
  const copied = built(`out/borrowing/pc${seed}.schwa`,
                       head('pc') + text.replace(/\(func inline /g, '(func '));
  const [b, c] = [borrowed, copied].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports);
  const room = (of) => new Int32Array(of.memory.buffer, of.where(), 512);
  const fill = (of) => room(of).forEach((_, i, all) => {
    all[i] = Math.imul(i + seed, 0x9e3779b1) >> 7;
  });
  for (let k = 0; k < 4; k++) {
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) {
        for (const a of [0, 1, 2, 3, 5, -1]) {
          partCalls++;
          const [had, wanted] = [b, c].map(of => {
            fill(of);
            return of[`m${k}`](of.where() + 32 * x, of.where() + 32 * y, a);
          });
          const call = `(m${k} tree${x} tree${y} ${a})`;
          if (had !== wanted) {
            fail(`out/borrowing/pb${seed}.schwa: ${call} is ${had}, and ` +
                 `${wanted} with nothing borrowed ` +
                 `(out/borrowing/pc${seed}.schwa)`);
          }
          const [left, right] = [b, c].map(room);
          const at = left.findIndex((word, i) => word !== right[i]);
          if (at >= 0) {
            fail(`out/borrowing/pb${seed}.schwa: ${call} leaves ` +
                 `${left[at]} at byte ${4 * at} of the trees, and ` +
                 `${right[at]} with nothing borrowed ` +
                 `(out/borrowing/pc${seed}.schwa)`);
          }
        }
      }
    }
  }
  if (seed % 25 === 0 && compiler === 'out/schwac.wasm') {
    const ran = spawnSync('scheme', ['--script', 'meta/build.ss',
                                     `out/borrowing/pb${seed}.schwa`,
                                     'borrowing-chez'],
                          { encoding: 'utf8' });
    if (ran.status !== 0) {
      fail(`Chez's doesn't build out/borrowing/pb${seed}.schwa:\n` +
           (ran.stdout + ran.stderr).trim());
    }
    if (!readFileSync('out/borrowing-chez.wasm').equals(borrowed)) {
      fail(`the compilers build out/borrowing/pb${seed}.schwa differently`);
    }
    byChez++;
  }
}
console.log(`${programs} programs written at random, and ${parts} of ` +
            `records in records, return what they do with nothing ` +
            `borrowed, in ${calls} and ${partCalls} calls; and ${byChez} ` +
            `of them are the same bytes by both compilers`);
