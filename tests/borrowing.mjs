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
    if (k < 0.62) return aLet(d, scope, sets);
    if (k < 0.90) {
      const [f, n] = r.one(helpers);
      if (f === 'spin') {
        return `(spin (bit-and ${operand(d, scope, sets)} 7) ` +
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
    if (k < 0.35) return `(set! ${r.one(sets)} ${expr(d - 1, scope, sets)})`;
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
    '(func inline (spin [n i32] [acc i32]) -> i32\n' +
    '  (if (> n 0)\n' +
    '      (return_call spin (- n 1) (+ acc n))\n' +
    '      acc))\n'];
  for (let j = 0, most = 2 + r.below(4); j < most; j++) {
    const n = 1 + r.below(3);
    const params = [];
    for (let k = 0; k < n; k++) params.push(`p${k}`);
    const sets = r.next() < 0.7 ? [...params] : [];
    const body = [];
    for (let left = r.below(3); left > 0; left--) {
      body.push(stmt(2, [...params], sets));
    }
    const last = r.next() < 0.25 ? r.one(params) : expr(2, [...params], sets);
    out.push(`(func inline (h${j} ${params.map(p => `[${p} i32]`).join(' ')})` +
             ` -> i32\n  ${body.join('\n  ')}\n  ${last})\n`);
    helpers.push([`h${j}`, n]);
  }
  for (let k = 0; k < 6; k++) {
    out.push(`(func (m${k} [a i32] [b i32]) -> i32\n  ` +
             `${expr(4, ['a', 'b'], ['a', 'b'])})\n` +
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
  const head = (way) => `(module (out borrowing ${way}${seed}) (strict))\n\n`;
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
console.log(`${programs} programs written at random return what they do ` +
            `with nothing borrowed, in ${calls} calls; and ${byChez} of ` +
            `them are the same bytes by both compilers`);
