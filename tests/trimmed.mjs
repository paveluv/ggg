// tests/trimmed.mjs - holds what the compilers leave out of a
// function's code (schwa/trim.schwa) to its bytes and to what it does
// (tests/compile.sh runs this, of the module that both compilers made
// of tests/compile/trimmed.schwa):
//
//   node tests/trimmed.mjs out/compile-trimmed.wasm [compiler.wasm]
//
// First each function of the module is held to its bytes, where they
// say what was left out or had to stay, and tried at the edges of what
// it can be given: it must return what the same sum in JavaScript does.
//
// Then functions written at random are, each in schwa and in
// JavaScript: variables set and read in loops and out of them, first
// values of 0 and of -0.0, truths of truths, and operands that set,
// call, load, store and divide; and every two compares with numbers
// that may be a range's ends. Both must return the same, or stop at the
// same instruction, and leave the same in memory. The functions are the
// same each time: they are drawn from a count. Both compilers must make
// the same module of them.
//
// Last, a sum of 9,000 terms, each in the one before it, has to be
// trimmed on the stack that a compiler is given.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const compiler = process.argv[3] ?? 'out/schwac.wasm';
const bytes = readFileSync(process.argv[2]);

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

// A whole number without a sign, as a module writes one.
let at = 8;
function count() {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = bytes[at++];
    value += (byte & 127) * 2 ** shift;
    if (byte < 128) return value;
  }
}

const exposed = new Map();
const bodies = [];
while (at < bytes.length) {
  const section = bytes[at++];
  const end = count() + at;
  if (section === 7) {
    for (let left = count(); left > 0; left--) {
      const length = count();
      const name = bytes.toString('utf8', at, at + length);
      at += length;
      const kind = bytes[at++];
      const number = count();
      if (kind === 0) exposed.set(name, number);
    }
  } else if (section === 10) {
    for (let left = count(); left > 0; left--) {
      const size = count();
      bodies.push(bytes.subarray(at, at + size));
      at += size;
    }
  }
  at = end;
}

function body(name, wanted) {
  const found = bodies[exposed.get(name)].toString('hex');
  if (found !== wanted.replaceAll(' ', ''))
    fail(`${name} is ${found.replace(/../g, '$& ')}, and not ${wanted}`);
}

// a compare, a compare, and the i32.and or the i32.or of the two
body('inside',       '00 20 00 20 01 4e 20 00 20 02 48 71 0b');
body('outside',      '00 20 00 20 01 48 20 00 20 02 4e 72 0b');
body('digit',        '00 20 00 41 35 47 20 00 41 30 6b 41 0a 49 71 0b');
body('inside-wide',  '00 20 00 20 01 59 20 00 20 02 53 71 0b');
body('inside-real',  '00 20 00 20 01 66 20 00 20 02 63 71 0b');
body('near',         '00 20 00 43 00 00 00 00 5e 20 01 8b 43 00 00 80 3f ' +
                     '5d 71 0b');
body('not-inside',   '00 20 00 20 01 4e 20 00 20 02 48 71 45 0b');
// an if for the first of three
body('all-three',    '00 20 00 41 0a 48 04 7f 20 01 41 0a 48 20 02 41 0a ' +
                     '48 71 05 41 00 0b 0b');
body('one-of-three', '00 20 00 41 0a 48 04 7f 41 01 05 20 01 41 0a 48 20 ' +
                     '02 41 0a 48 72 0b 0b');
// one compare for a range whose ends are written out: c, 97, sub, 25,
// le_u, or gt_u for what is outside
for (const name of ['small', 'small-between', 'small-u'])
  body(name,         '00 20 00 41 e1 00 6b 41 19 4d 0b');
for (const name of ['not-small', 'outside-small'])
  body(name,         '00 20 00 41 e1 00 6b 41 19 4b 0b');
body('digit-value',  '00 20 00 41 09 4d 0b');
body('letter',       '00 20 00 41 e1 00 6b 41 19 4d 20 00 41 c1 00 6b 41 ' +
                     '19 4d 72 0b');
body('small-at',     '00 20 00 41 02 74 28 02 10 41 e1 00 6b 41 19 4d 04 ' +
                     '7f 41 03 05 41 04 0b 0b');
// and so where a test comes after it, which is joined or jumped over
body('small-and',    '00 20 00 41 e1 00 6b 41 19 4d 20 01 20 02 48 71 0b');
body('outside-or',   '00 20 00 41 e1 00 6b 41 19 4b 20 01 20 02 48 72 0b');
body('and-small',    '00 20 01 20 02 48 20 00 41 e1 00 6b 41 19 4d 71 0b');
body('small-found',  '00 20 00 41 e1 00 6b 41 19 4d 04 7f 20 01 41 02 74 ' +
                     '28 02 10 20 00 46 05 41 00 0b 0b');
body('outside-found', '00 20 00 41 09 4b 04 7f 41 01 05 20 01 41 02 74 28 ' +
                     '02 10 20 00 46 0b 0b');
body('two-digits',   '00 20 00 41 30 6b 41 09 4d 20 01 41 30 6b 41 09 4d ' +
                     '71 0b');
body('set-between',  '00 20 00 41 e1 00 4e 04 7f 20 00 20 01 6a 22 00 41 ' +
                     'fa 00 4c 20 01 20 02 48 71 05 41 00 0b 0b');
body('and-or',       '00 20 00 41 e1 00 4e 04 7f 20 00 41 fa 00 4c 20 01 ' +
                     '20 02 48 72 05 41 00 0b 0b');
body('no-range',     '00 20 00 41 09 4a 20 00 41 09 48 71 0b');
body('mixed-ends',   '00 20 00 41 01 4e 20 00 41 09 49 71 0b');
body('two-ends',     '00 20 00 41 01 4e 20 01 41 09 48 71 0b');
body('five-or-end',  '00 20 00 41 01 4e 04 7f 41 05 05 20 00 41 09 4c 0b 0b');
// and an if where one of the two is two joined already
body('either-pair',  '00 20 00 41 0a 48 20 01 41 0a 48 71 04 7f 41 01 05 ' +
                     '20 02 41 14 4a 0b 0b');
body('left-chain',   '00 20 00 20 01 4a 20 00 20 02 48 71 04 7f 20 01 41 ' +
                     '04 4a 05 41 00 0b 04 7f 20 02 41 0a 48 05 41 00 0b ' +
                     '0b');
// or is = or != of floats
body('either-real',  '00 20 00 44 00 00 00 00 00 00 f0 3f 61 04 7f 41 01 ' +
                     '05 20 01 44 00 00 00 00 00 00 f0 3f 61 0b 0b');
body('neither-single', '00 20 00 43 00 00 80 3f 5c 04 7f 20 01 43 00 00 80 ' +
                     '3f 5d 05 41 00 0b 0b');
body('below-or-real', '00 20 00 44 00 00 00 00 00 00 f0 3f 63 04 7f 41 01 ' +
                     '05 20 01 20 01 62 0b 0b');
// and none for an or that is only asked whether it is 0, of any two
// numbers, where the second is read or quick: get, get, or
const asked = '04 7f 41 03 05 41 04 0b 0b';
body('if-or',        `00 20 00 20 01 72 ${asked}`);
body('if-or-compare', `00 20 00 20 01 41 07 46 72 ${asked}`);
body('if-compare-or', `00 20 00 41 07 48 20 01 72 ${asked}`);
body('not-or',       '00 20 00 20 01 72 45 0b');
body('pick-or',      '00 41 03 41 04 20 00 20 01 72 1b 0b');
body('if-called-or', `00 20 00 10 00 20 01 72 ${asked}`);
body('if-held-or',   '01 01 7f 20 00 20 01 6c 22 02 20 01 72 04 7f 20 02 ' +
                     '05 41 04 0b 0b');
body('if-pair-or',   '00 20 00 41 07 48 20 01 41 07 48 71 20 02 41 14 4a ' +
                     `72 ${asked}`);
body('if-or-three',  '00 20 00 04 7f 41 01 05 20 01 20 02 72 0b ' + asked);
// an if where it is the value; where the second loads; where the first
// is = of floats; and for `and`
body('or-value',     '00 20 00 04 7f 41 01 05 20 01 0b 0b');
body('if-or-found',  '00 20 00 04 7f 41 01 05 20 01 41 02 74 28 02 10 0b ' +
                     asked);
body('if-real-or',   '00 20 00 44 00 00 00 00 00 00 f0 3f 61 04 7f 41 01 ' +
                     `05 20 01 0b ${asked}`);
body('if-and',       `00 20 00 04 7f 20 01 05 41 00 0b ${asked}`);
// and an if where the second is not to be worked out for nothing, or
// the first may be another number than 0 and 1
body('found',        '00 20 00 20 01 49 04 7f 20 00 41 02 74 28 02 10 20 ' +
                     '02 46 05 41 00 0b 0b');
body('divides',      '00 20 01 04 7f 20 00 20 01 6f 45 05 41 00 0b 0b');
body('few-each',     '00 20 01 04 7f 20 00 20 01 6d 41 03 48 05 41 00 0b 0b');
body('none-whole',   '00 20 00 44 00 00 00 00 00 00 59 40 63 04 7f 20 00 ' +
                     'aa 45 05 41 00 0b 0b');
body('calls-second', '00 20 00 20 01 48 04 7f 41 01 05 20 01 10 00 41 05 ' +
                     '48 0b 0b');
body('sets-second',  '01 01 7f 41 07 21 02 20 00 20 01 48 04 7f 41 01 05 ' +
                     '20 01 22 02 41 05 46 0b 1a 20 02 0b');
body('two-sums',     '00 20 00 20 01 48 04 7f 20 00 41 01 6a 20 01 41 01 ' +
                     '6b 48 05 41 00 0b 0b');
body('number-first', '00 20 00 04 7f 20 01 41 0a 48 05 41 00 0b 0b');
body('number-second', '00 20 00 41 0a 48 04 7f 20 01 05 41 00 0b 0b');
body('truth-of-truth', '00 20 00 20 01 48 0b');
body('truth-of-number', '00 20 00 41 00 47 0b');

// an eqz, and a test of x itself
for (const name of ['is-0', '0-is']) body(name, '00 20 00 45 0b');
body('is-0-wide',    '00 20 00 50 0b');
body('not-0',        '00 20 00 41 00 47 0b');
for (const name of ['if-not-0', 'if-0-is-not', 'if-not-not'])
  body(name,         '00 20 00 04 7f 41 03 05 41 04 0b 0b');
body('pick-not-0',   '00 41 03 41 04 20 00 1b 0b');
body('if-either',    '00 20 00 04 7f 20 01 41 02 74 28 02 10 05 41 00 0b ' +
                     '04 7f 41 03 05 41 04 0b 0b');
// the opposite compare, where there is one
for (const [name, op] of [
  ['eq', '47'], ['ne', '46'], ['lt', '4e'], ['ltu', '4f'], ['gt', '4c'],
  ['gtu', '4d'], ['le', '4a'], ['leu', '4b'], ['ge', '48'], ['geu', '49'],
  ['eq-wide', '52'], ['ne-wide', '51'], ['lt-wide', '59'],
  ['ltu-wide', '5a'], ['gt-wide', '57'], ['gtu-wide', '58'],
  ['le-wide', '55'], ['leu-wide', '56'], ['ge-wide', '53'],
  ['geu-wide', '54'], ['eq-single', '5c'], ['ne-single', '5b'],
  ['eq-real', '62'], ['ne-real', '61'], ['lt-real', '63 45'],
  ['ge-single', '60 45']])
  body(`not-${name}`, `00 20 00 20 01 ${op} 0b`);

// no variable; a local.tee; a local.set where the read is later
body('once',         '00 20 00 20 01 6a 41 03 6c 0b');
body('twice',        '01 01 7f 20 00 20 01 6a 22 02 20 02 41 01 6a 6c 0b');
body('later',        '01 01 7f 20 00 20 01 6a 21 02 20 00 41 03 6c 20 02 ' +
                     '6a 0b');
body('parameter',    '00 20 00 20 01 6c 22 00 20 00 6a 0b');

// one f32 and one i32, and the loop
body('single-0',     '02 01 7d 01 7f 03 40 20 02 20 00 48 04 40 20 01 43 ' +
                     '00 00 00 3f 92 21 01 20 02 41 01 6a 21 02 0c 01 0b ' +
                     '0b 20 01 0b');
// two i32s, and the loop: neither is set to 0 ahead of it
body('from-0',       '01 02 7f 03 40 20 02 20 00 48 04 40 20 01 20 02 6a ' +
                     '21 01 20 02 41 01 6a 21 02 0c 01 0b 0b 20 01 0b');
// one v128 and one i32, and the loop
body('lanes-0',      '02 01 7b 01 7f 03 40 20 02 20 00 48 04 40 20 01 fd ' +
                     '0c 00 00 80 3f 00 00 00 40 00 00 40 40 00 00 80 40 ' +
                     'fd e4 01 21 01 20 02 41 01 6a 21 02 0c 01 0b 0b 20 ' +
                     '01 fd 1f 00 20 01 fd 1f 03 92 0b');
// one externref, and the test of x
body('nothing-held', '01 01 6f 20 00 04 40 20 01 21 02 0b 20 02 d1 0b');
// j is, in the loop around its own; x is, the second time; a is, which
// is given; and -0.0 is no 0
for (const [name, set] of [
  ['rows', '41 00 21 04 03 40'], ['again-0', '41 00 21 01 0b 20 01 0b'],
  ['parameter-0', '41 00 21 00'],
  ['minus-0', '02 01 7c 01 7f 44 00 00 00 00 00 00 00 80 21 01 03 40'],
  ['minus-single-0', '02 01 7d 01 7f 43 00 00 00 80 21 01 03 40']]) {
  const found = bodies[exposed.get(name)].toString('hex');
  if (!found.includes(set.replaceAll(' ', '')))
    fail(`${name} sets no variable to 0, which it has to: ${found}`);
}

// no nop, and no else of nothing
body('nothing-else', '00 20 00 41 03 4a 04 40 41 03 21 00 0b 20 00 0b');

/* ----------------------------------------------- what each returns */

const { exports: made } = new WebAssembly.Instance(
  new WebAssembly.Module(bytes));
const words = new Int32Array(made.memory.buffer, 16, 16);
words.set([3, 0, 7, -1]);

const wholes = [-(2 ** 31), -1, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 20, 21, 47,
                48, 53, 57, 58, 2 ** 31 - 1];
const wides = [-(2n ** 63n), -(2n ** 32n), -1n, 0n, 1n, 2n ** 32n,
               2n ** 63n - 1n];
const reals = [NaN, -Infinity, -1, -0, 0, 0.5, 1, 2, Infinity];
const few = [0, 1, 2, 3];

const u = (x) => typeof x === 'bigint' ? BigInt.asUintN(64, x) : x >>> 0;
const is = {
  eq: (a, b) => a === b, ne: (a, b) => a !== b,
  lt: (a, b) => a < b, ltu: (a, b) => u(a) < u(b),
  gt: (a, b) => a > b, gtu: (a, b) => u(a) > u(b),
  le: (a, b) => a <= b, leu: (a, b) => u(a) <= u(b),
  ge: (a, b) => a >= b, geu: (a, b) => u(a) >= u(b),
};
let tries = 0;
// Tries a function with every row of what its parameters can be.
function tried(name, given, wanted) {
  const args = [];
  const next = (k) => {
    if (k === given.length) {
      const found = [made[name](...args)].flat();
      const right = [wanted(...args)].flat().map(
        (x) => typeof x === 'boolean' ? Number(x) : x);
      if (!found.every((x, i) => Object.is(x, right[i])))
        fail(`${name} of ${args} is ${found}, and not ${right}`);
      tries++;
      return;
    }
    for (const x of given[k]) {
      args[k] = x;
      next(k + 1);
    }
  };
  next(0);
}

const inside = (x, low, high) => x >= low && x < high;
const three = [wholes, wholes, wholes];
tried('inside', three, inside);
tried('outside', three, (x, low, high) => x < low || x >= high);
tried('digit', [wholes], (c) => c !== 53 && c >= 48 && c <= 57);
tried('all-three', three, (a, b, c) => a < 10 && b < 10 && c < 10);
tried('one-of-three', three, (a, b, c) => a < 10 || b < 10 || c < 10);
tried('either-pair', three, (a, b, c) => (a < 10 && b < 10) || c > 20);
tried('left-chain', three,
      (a, b, c) => a > b && a < c && b > 4 && c < 10);
const chars = [...wholes, 64, 65, 90, 91, 96, 97, 100, 122, 123];
for (const name of ['small', 'small-between', 'small-u'])
  tried(name, [chars], (c) => c >= 97 && c <= 122);
for (const name of ['not-small', 'outside-small'])
  tried(name, [chars], (c) => c < 97 || c > 122);
tried('digit-value', [chars], (c) => c >= 0 && c < 10);
tried('letter', [chars],
      (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90));
tried('small-at', [few], () => 4);
const small = (c) => c >= 97 && c <= 122;
tried('small-and', [chars, few, few], (c, a, b) => small(c) && a < b);
tried('and-small', [chars, few, few], (c, a, b) => small(c) && a < b);
tried('outside-or', [chars, few, few], (c, a, b) => !small(c) || a < b);
tried('small-found', [chars, few], () => false);
tried('outside-found', [chars, few],
      (c, i) => c < 0 || c > 9 || words[i] === c);
tried('two-digits', [chars, chars],
      (c, d) => c >= 48 && c <= 57 && d >= 48 && d <= 57);
tried('set-between', [chars, wholes, few],
      (c, a, b) => c >= 97 && ((c + a) | 0) <= 122 && a < b);
tried('and-or', [chars, few, few],
      (c, a, b) => c >= 97 && (c <= 122 || a < b));
tried('no-range', [wholes], () => false);
tried('mixed-ends', [wholes], (c) => c >= 1 && c < 9);
tried('two-ends', [wholes, wholes], (a, b) => a >= 1 && b < 9);
tried('five-or-end', [wholes], (c) => c >= 1 ? 5 : c <= 9);
tried('either-real', [reals, reals], (x, y) => x === 1 || y === 1);
tried('neither-single', [reals, reals], (x, y) => x !== 1 && y < 1);
tried('below-or-real', [reals, reals], (x, y) => x < 1 || y !== y);
for (const name of ['if-or', 'if-called-or'])
  tried(name, [wholes, wholes], (a, b) => a || b ? 3 : 4);
tried('if-or-compare', [wholes, wholes], (a, b) => a || b === 7 ? 3 : 4);
tried('if-compare-or', [wholes, wholes], (a, b) => a < 7 || b ? 3 : 4);
tried('not-or', [wholes, wholes], (a, b) => !(a || b));
tried('pick-or', [wholes, wholes], (a, b) => a || b ? 3 : 4);
tried('if-held-or', [few, wholes],
      (a, b) => Math.imul(a, b) || b ? Math.imul(a, b) : 4);
tried('if-pair-or', three,
      (a, b, c) => (a < 7 && b < 7) || c > 20 ? 3 : 4);
tried('if-or-three', three, (a, b, c) => a || b || c ? 3 : 4);
tried('or-value', [wholes, wholes], (a, b) => a ? 1 : b);
tried('if-or-found', [few, few], (a, i) => a || words[i] ? 3 : 4);
tried('if-real-or', [reals, few], (x, b) => x === 1 || b ? 3 : 4);
tried('if-and', [wholes, wholes], (a, b) => a && b ? 3 : 4);
tried('truth-of-pair', [wholes, wholes], (a, b) => a < b && b < 10);
tried('tested', three, (...x) => inside(...x) ? 11 : 22);
tried('not-inside', three, (...x) => !inside(...x));
tried('inside-wide', [wides, wides, wides], inside);
tried('inside-real', [reals, reals, reals], inside);
tried('near', [reals, reals], (a, b) => a > 0 && Math.abs(b) < 1);
tried('within-box', [wholes, wholes],
      (x, y) => inside(x, 1, 5) && inside(y, 2, 6));
// past what memory has, and by 0: the first compare is what stops it
tried('found', [[0, 1, 2, 3, 4, 2 ** 28], [0, 4], [-1, 0, 7]],
      (i, n, x) => i < n && words[i] === x);
tried('divides', [[-6, 0, 6, 7], [-3, 0, 2, 3]],
      (a, b) => b !== 0 && a % b === 0);
tried('few-each', [[-6, 0, 6, 7], [-3, 0, 2, 3]],
      (a, b) => b !== 0 && Math.trunc(a / b) < 3);
tried('none-whole', [[NaN, -1, -0.5, -0, 0, 0.5, 1, 99, 100, 1e300, Infinity]],
      (x) => x < 100 && Math.trunc(x) === 0);
tried('sets-second', [wholes, wholes], (a, b) => a < b ? 7 : b);
tried('calls-second', [wholes, wholes], (a, b) => a < b || b < 5);
tried('two-sums', [wholes, wholes],
      (a, b) => a < b && ((a + 1) | 0) < ((b - 1) | 0));
tried('number-first', [wholes, wholes], (a, b) => a !== 0 && b < 10);
tried('number-first-or', [wholes, wholes], (a, b) => a !== 0 || b < 10);
tried('number-second', [wholes, wholes], (a, b) => a < 10 ? b : 0);
tried('truth-of-truth', [wholes, wholes], (a, b) => a < b);
tried('truth-of-number', [wholes], (a) => a !== 0);
tried('count-inside', [few, few, few], (n, low, high) =>
  [...Array(n).keys()].filter((i) => inside(i, low, high)).length);
tried('is-0', [wholes], (x) => x === 0);
tried('0-is', [wholes], (x) => x === 0);
tried('is-0-wide', [wides], (x) => x === 0n);
tried('not-0', [wholes], (x) => x !== 0);
tried('not-not', [wholes], (x) => x !== 0);
for (const name of ['if-not-0', 'if-0-is-not', 'if-not-not', 'pick-not-0'])
  tried(name, [wholes], (x) => x !== 0 ? 3 : 4);
tried('if-not-0-wide', [wides], (x) => x !== 0n ? 3 : 4);
tried('if-either', [few, few], (p, i) => p && words[i] ? 3 : 4);
for (const [name, holds] of Object.entries(is)) {
  tried(`not-${name}`, [wholes, wholes], (a, b) => !holds(a, b));
  tried(`not-${name}-wide`, [wides, wides], (a, b) => !holds(a, b));
}
for (const kind of ['single', 'real']) {
  tried(`not-eq-${kind}`, [reals, reals], (a, b) => !(a === b));
  tried(`not-ne-${kind}`, [reals, reals], (a, b) => !(a !== b));
}
tried('not-lt-real', [reals, reals], (a, b) => !(a < b));
tried('not-ge-single', [reals, reals], (a, b) => !(a >= b));
tried('once', [wholes, wholes], (a, b) => Math.imul(a + b, 3));
tried('twice', [wholes, wholes], (a, b) => Math.imul(a + b, a + b + 1));
tried('later', [wholes, wholes], (a, b) => (a * 3 + a + b) | 0);
tried('parameter', [wholes, wholes], (a, b) => (2 * Math.imul(a, b)) | 0);
tried('of-two', [wholes, wholes], (a, b) => Math.imul(a + b, a - b));
tried('first-of-two', [wholes, wholes], (a, b) => (a + b) | 0);
tried('if-found', [wholes], (p) => p !== 0 ? 5 : 6);
tried('sum-of-squares', [few], (n) => [0, 0, 1, 5][n]);
// twice, since what a call leaves is no other call's
for (let again = 0; again < 2; again++) {
  tried('from-0', [few], (n) => [0, 0, 1, 3][n]);
  tried('rows', [few, few], (n, m) => n * [0, 0, 1, 3][m]);
}
tried('again-0', [wholes], (a) => a > 7 ? 0 : a > 5 ? a + 1 : 1);
tried('tee-then-0', [few.concat(5, 6, 7)],
      (a) => 100 * (a > 5 ? a + 1 : a));
tried('parameter-0', [wholes, few], (a, b) => b ? 0 : a);
tried('wide-0', [few], (n) => BigInt(2 * n));
tried('real-0', [few], (n) => n / 2);
tried('single-0', [few], (n) => n / 2);
tried('lane-0', [few], (n) => 3 * n);
tried('lanes-0', [few], (n) => 5 * n);
tried('nothing-held', [few, [null, words]], (x, thing) => !x || !thing);
tried('minus-0', [few], () => -0);
tried('minus-single-0', [few], () => -0);
tried('kinds', [few], (x) => x === 1 ? 4 : 9);
tried('nothing-else', [wholes], (x) => Math.min(x, 3));

/* ----------------------------------------------- written at random */

// Numbers that are the same every run.
let state = 1;
function drawn() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const below = (n) => Math.floor(drawn() * n);
const one = (list) => list[below(list.length)];

// What is written is a pair: the schwa, and the JavaScript.
let names = 0;
const compares = [
  ['=', (a, b) => `(${a} === ${b})`], ['!=', (a, b) => `(${a} !== ${b})`],
  ['<', (a, b) => `(${a} < ${b})`], ['>', (a, b) => `(${a} > ${b})`],
  ['<=', (a, b) => `(${a} <= ${b})`], ['>=', (a, b) => `(${a} >= ${b})`],
  ['<u', (a, b) => `(u(${a}) < u(${b}))`],
  ['>=u', (a, b) => `(u(${a}) >= u(${b}))`],
  ['>u', (a, b) => `(u(${a}) > u(${b}))`],
  ['<=u', (a, b) => `(u(${a}) <= u(${b}))`]];

// A number. `vars` are the variables that can be read, and `free` those
// of them that can be set.
function number(vars, free, deep) {
  const sub = () => number(vars, free, deep - 1);
  const what = deep <= 0 ? below(4) : below(21);
  if (what < 3) { const v = one(vars); return [v, v]; }
  if (what === 3) { const n = one([0, 0, 1, 2, 7]); return [`${n}`, `${n}`]; }
  if (what < 6) {
    const [a, b] = [sub(), sub()];
    return [`(+ (i32 ${a[0]}) ${b[0]})`, `((${a[1]} + ${b[1]}) | 0)`];
  }
  if (what < 8) {
    const [a, b] = [sub(), sub()];
    return [`(- (i32 ${a[0]}) ${b[0]})`, `((${a[1]} - ${b[1]}) | 0)`];
  }
  if (what === 8) {
    const [a, b] = [sub(), sub()];
    return [`(* (i32 ${a[0]}) ${b[0]})`, `Math.imul(${a[1]}, ${b[1]})`];
  }
  if (what === 9) { const a = sub(); return [`(tick ${a[0]})`,
                                             `tick(${a[1]})`]; }
  if (what === 10) {
    const a = sub();
    return [`(^ (+ words (bit-and (i32 ${a[0]}) 15)))`,
            `words[${a[1]} & 15]`];
  }
  if (what < 13) {
    const [t, a, b] = [truth(vars, free, deep - 1), sub(), sub()];
    return [`(if ${t[0]} (i32 ${a[0]}) (i32 ${b[0]}))`,
            `(${t[1]} ? ${a[1]} : ${b[1]})`];
  }
  if (what === 13) {
    const [a, b, t] = [sub(), sub(), truth(vars, free, deep - 1)];
    return [`(select (i32 ${a[0]}) (i32 ${b[0]}) ${t[0]})`,
            `select(${a[1]}, ${b[1]}, ${t[1]})`];
  }
  if (what < 16) {
    const name = `v${names++}`;
    const a = sub();
    const b = number([name, ...vars], [name, ...free], deep - 1);
    return [`(let ([${name} (i32 ${a[0]})]) (i32 ${b[0]}))`,
            `((${name}) => ${b[1]})(${a[1]})`];
  }
  if (what === 16) {
    const [v, a] = [one(free), sub()];
    return [`(local.tee ${v} (i32 ${a[0]}))`, `(${v} = ${a[1]})`];
  }
  if (what === 17) {
    const [v, a, b] = [one(free), sub(), sub()];
    return [`(begin (set! ${v} ${a[0]}) (i32 ${b[0]}))`,
            `(${v} = ${a[1]}, ${b[1]})`];
  }
  if (what === 18) {
    const [a, b] = [sub(), sub()];
    return [`(within (i32 ${a[0]}) (i32 ${b[0]}))`,
            `within(${a[1]}, ${b[1]})`];
  }
  if (what === 19) {
    // by what may be 0, now and then; which the compiler isn't to know,
    // or it refuses that
    const [a, b, odd] = [sub(), sub(), below(4) ? 1 : 0];
    return [`(/ (i32 ${a[0]}) (bit-or (unknown (i32 ${b[0]})) ${odd}))`,
            `divided(${a[1]}, ${b[1]} | ${odd})`];
  }
  // as a number: one that is 0 or 1, or where a bare number is in it,
  // whether it is 0
  if (below(2)) {
    const t = truth(vars, free, deep - 1);
    return [`(if ${t[0]} 1 0)`, `Number(${t[1]})`];
  }
  const was = bare;
  bare = false;
  const t = truth(vars, free, deep - 1);
  bare = was;
  return [t[0], `Number(${t[1]})`];
}

// A truth: a number that is only asked whether it is 0, or a compare,
// which leaves 0 or 1. A bare number, which may be another, is one only
// where `bare` says so.
let bare = true;
function truth(vars, free, deep) {
  const what = deep <= 0 ? below(10) - 2 : below(20) - 3;
  const quick = () => number(vars, free, below(2));
  if (what < 0) {
    if (!bare) return truth(vars, free, deep);
    const a = below(3) ? quick() : number(vars, free, deep - 1);
    return [`(i32 ${a[0]})`, `(${a[1]} !== 0)`];
  }
  if (what < 6) {
    const [op, js] = one(compares);
    const [a, b] = what < 4 ? [quick(), quick()]
      : [number(vars, free, deep - 1), number(vars, free, deep - 1)];
    const as = one(['i32', 'i32', 'i32', 'i64', 'f64']);
    const type = as === 'f64' && op.endsWith('u') ? 'i32' : as;
    return [`(${op} (${type} (i32 ${a[0]})) (${type} (i32 ${b[0]})))`,
            js(a[1], b[1])];
  }
  if (what === 6) {
    // a range, or what looks like one, its ends written out: at the
    // edges, in either order, with a sign and without; and maybe a
    // third test, before them, after them or between, or for the
    // second by the other of `and` and `or`, or one that sets the
    // variable before the second
    const v = one(vars);
    const parts = [1, 2].map(() => {
      const [op, js] = one(compares);
      const n = one([-(2 ** 31), 1 - 2 ** 31, -1, 0, 1, 2, 5, 7, 8,
                     2 ** 31 - 2, 2 ** 31 - 1]);
      const written = op.endsWith('u') ? n >>> 0 : n;
      return [`(${op} (i32 ${v}) (i32 ${written}))`, js(v, n)];
    });
    const both = below(2);
    const how = deep > 0 ? below(6) : 0;
    if (how > 2) parts.splice(how - 3, 0, truth(vars, free, deep - 1));
    if (how === 2) {
      const [[a, x], [b, y]] = [parts.pop(), truth(vars, free, deep - 1)];
      parts.push([`(${both ? 'or' : 'and'} ${a} ${b})`,
                  `(${x} ${both ? '||' : '&&'} ${y})`]);
    }
    if (how === 1 && free.includes(v)) {
      const [[a, x], n] = [parts.pop(), one([-1, 0, 1, 5, 8])];
      parts.push([`(begin (set! ${v} (+ ${v} ${n})) ${a})`,
                  `(${v} = (${v} + ${n}) | 0, ${x})`],
                 truth(vars, free, deep - 1));
    }
    return [`(${both ? 'and' : 'or'} ${parts.map((p) => p[0]).join(' ')})`,
            `(${parts.map((p) => p[1]).join(both ? ' && ' : ' || ')})`];
  }
  if (what < 8) {
    const a = quick();
    const op = one(['=', '!=']);
    return [one([`(${op} (i32 ${a[0]}) 0)`, `(${op} 0 (i32 ${a[0]}))`]),
            `(${a[1]} ${op}${op === '=' ? '==' : '='} 0)`];
  }
  if (what < 10) {
    const a = truth(vars, free, deep - 1);
    return [`(not ${a[0]})`, `(!${a[1]})`];
  }
  if (what === 16) {
    // a division that a test comes before, for what stops it
    const [a, b, n] = [one(vars), one(vars), below(4)];
    const [op, js] = one(compares);
    return [`(and (!= ${b} 0) (${op} (/ (i32 ${a}) ${b}) ${n}))`,
            `(${b} !== 0 && ${js(`divided(${a}, ${b})`, n)})`];
  }
  const parts = Array.from({ length: 2 + below(2) },
                           () => truth(vars, free, deep - 1));
  const both = what < 13;
  return [`(${both ? 'and' : 'or'} ${parts.map((p) => p[0]).join(' ')})`,
          `(${parts.map((p) => p[1]).join(both ? ' && ' : ' || ')})`];
}

// Statements, a few.
function statements(vars, free, deep) {
  const all = Array.from({ length: 1 + below(3) },
                         () => statement(vars, free, deep));
  return [all.map((s) => s[0]).join('\n    '),
          all.map((s) => s[1]).join('\n')];
}

function statement(vars, free, deep) {
  const what = deep <= 0 ? below(4) : below(12);
  if (what < 3) {
    const [v, a] = [one(free), number(vars, free, 2)];
    return [`(set! ${v} ${a[0]})`, `${v} = ${a[1]};`];
  }
  if (what === 3) {
    const [a, b] = [number(vars, free, 1), number(vars, free, 2)];
    return [`(set! (^ (+ words (bit-and (i32 ${a[0]}) 15))) ${b[0]})`,
            `words[${a[1]} & 15] = ${b[1]};`];
  }
  if (what === 4) {
    const [t, a] = [truth(vars, free, 2), statements(vars, free, deep - 1)];
    return [`(when ${t[0]} ${a[0]})`, `if (${t[1]}) { ${a[1]} }`];
  }
  if (what === 5) {
    const [t, a] = [truth(vars, free, 2), statements(vars, free, deep - 1)];
    const b = below(3) ? statements(vars, free, deep - 1) : ['(nop)', ''];
    return [`(if ${t[0]} (then ${a[0]}) (else ${b[0]}))`,
            `if (${t[1]}) { ${a[1]} } else { ${b[1]} }`];
  }
  const name = `v${names++}`;
  if (what < 8) {
    const a = below(2) ? ['0', '0'] : number(vars, free, 2);
    const b = statements([name, ...vars], [name, ...free], deep - 1);
    return [`(let ([${name} (i32 ${a[0]})]) ${b[0]})`,
            `{ let ${name} = ${a[1]}; ${b[1]} }`];
  }
  if (what === 8) {
    // a variable with no first value, set by a test and then to 0
    const [a, b] = [number(vars, free, 1), number(vars, free, 1)];
    const [op, js] = one(compares);
    const more = statements(vars, free, deep - 1);
    const rest = statements([name, ...vars], [name, ...free], deep - 1);
    return [`(let ([${name} i32])
      (when (${op} (local.tee ${name} (i32 ${a[0]})) (i32 ${b[0]}))
        ${more[0]})
      (set! ${name} 0)
      ${rest[0]})`,
            `{ let ${name}; if (${js(`(${name} = ${a[1]})`, b[1])}) {
        ${more[1]} } ${name} = 0; ${rest[1]} }`];
  }
  const n = 1 + below(3);
  if (what === 9) {
    // a float, which may be 0 at first, or -0.0, or 0 as an f32 alone,
    // or no number: added to in a loop or not, and then compared
    const real = `f${names++}`;
    const type = one(['f32', 'f64']);
    const as = type === 'f32' ? 'Math.fround' : '';
    const first = one(['0.0', '-0.0', '1e-60', '-1e-60', '0.5',
                       '(/ 0.0 0.0)']);
    const [end, a] = [one(vars), number([name, ...vars], free, 1)];
    const [op, js] = one(compares.slice(0, 6));
    const beside = one(['0.0', '1.0', '-3.0']);
    // what is made a whole number has a test before it, or it may stop
    const whole = below(3) === 0;
    const parts = whole
      ? [[`(< (abs ${real}) 100.0)`, `(Math.abs(${real}) < 100)`],
         [`(${op} (i32.trunc_${type}_s ${real}) 1)`,
          js(`Math.trunc(${real})`, 1)]]
      : [[`(${op} ${real} ${beside})`, js(real, beside)],
         truth(vars, free, 1)];
    if (!whole && below(2)) parts.reverse();
    const both = whole || below(2);
    const [v, b] = [one(free), number(vars, free, 1)];
    return [`(let ([${real} ${type} ${first}])
      (for (${name} 0 (bit-and (i32 ${end}) 1))
        (set! ${real} (+ ${real} (${type} (i32 ${a[0]})))))
      (when (and (= ${real} ${real}) (< (copysign 1.0 ${real}) 0.0))
        (inc! ${v}))
      (when (${both ? 'and' : 'or'} ${parts[0][0]} ${parts[1][0]})
        (set! ${v} ${b[0]})))`,
            `{ let ${real} = ${as}(${first.startsWith('(') ? NaN : first});
      for (let ${name} = 0, end = ${end} & 1; ${name} < end; ${name}++)
        ${real} = ${as}(${real} + ${as}(${a[1]}));
      if (${real} < 0 || Object.is(${real}, -0)) ${v} = (${v} + 1) | 0;
      if (${parts[0][1]} ${both ? '&&' : '||'} ${parts[1][1]})
        ${v} = ${b[1]}; }`];
  }
  const a = statements([name, ...vars], free, deep - 1);
  return [`(for (${name} 0 ${n}) ${a[0]})`,
          `for (let ${name} = 0; ${name} < ${n}; ${name}++) { ${a[1]} }`];
}

// Every two compares of a variable with numbers at the edges, joined by
// `and`, by `or`, and by an if that is neither: some of all there are.
const joins = [['and', (a, b) => `${a} && ${b}`],
               ['or', (a, b) => `${a} || ${b}`],
               ['if', (a, b) => `${a} ? ${b} : 5`, (a, b) => `${a} ${b} 5`],
               ['if', (a, b) => `${a} ? 5 : ${b}`, (a, b) => `${a} 5 ${b}`]];
const ranges = [];
for (const first of compares.slice(2)) {
  for (const second of compares.slice(2)) {
    for (const [join, js, parts = (a, b) => `${a} ${b}`] of joins) {
      for (let k = 0; k < 12; k++) {
        const ends = [first, second].map(([op, holds]) => {
          const n = one([-(2 ** 31), 1 - 2 ** 31, -2, -1, 0, 1, 2, 48, 57,
                         2 ** 31 - 2, 2 ** 31 - 1]);
          return [`(${op} x ${op.endsWith('u') ? n >>> 0 : n})`,
                  holds('x', n), n];
        });
        const value = new Function(
          'u', 'x', `return Number(${js(ends[0][1], ends[1][1])});`);
        ranges.push({
          text: `(${join} ${parts(ends[0][0], ends[1][0])})`,
          value: (x) => value((y) => y >>> 0, x),
          near: ends.flatMap((e) => [e[2] - 1, e[2], e[2] + 1]) });
      }
    }
  }
}

const functions = 600;
const schwa = [`(module (out trimmed-drawn))
(buffer words i32 16)
(var ticks i32 0)
(expose "ticks" ticks)
(func (tick [x i32]) -> i32
  (set! ticks (+ (* ticks 31) (+ x 1)))
  x)
(func (unknown [x i32]) -> i32 x)
(func inline (within [x i32] [y i32]) -> i32
  (and (>= x 0) (< x y)))`];
const script = [];
for (let k = 0; k < functions; k++) {
  const given = ['a', 'b', 'c'];
  const [body, js] = statements(given, given, 3);
  const [value, valued] = number(given, given, 2);
  schwa.push(`(func (drawn${k} [a i32] [b i32] [c i32]) -> i32
    ${body}
    ${value})
(expose "drawn${k}" drawn${k})`);
  script.push(`(a, b, c) => { ${js}\nreturn ${valued}; }`);
}
ranges.forEach(({ text }, k) => schwa.push(
  `(func (range${k} [x i32]) -> i32 ${text})
(expose "range${k}" range${k})`));
const top = 'out/trimmed-drawn.schwa';
writeFileSync(top, schwa.join('\n') + '\n');
function built(command, args) {
  const ran = spawnSync(command, args, { encoding: 'utf8' });
  if (ran.status !== 0)
    fail(`${top} is not built: ${ran.stdout}${ran.stderr}`);
}
built(process.execPath, ['tools/run.mjs', compiler, top,
                         'out/trimmed-drawn.wasm']);
built('scheme', ['--script', 'meta/build.ss', top, 'trimmed-chez']);
const drawnBytes = readFileSync('out/trimmed-drawn.wasm');
if (!drawnBytes.equals(readFileSync('out/trimmed-chez.wasm')))
  fail(`the compilers build ${top} differently`);
const { exports: run } = new WebAssembly.Instance(
  new WebAssembly.Module(drawnBytes));
const kept = new Int32Array(run.memory.buffer, 16, 16);
const right = new Int32Array(16);
let ticks = 0;
class Stopped extends Error {}
const same = new Function('words', 'tick', 'Stopped', `
  const u = (x) => x >>> 0;
  const divided = (x, y) => {
    if (y === 0 || (x === -(2 ** 31) && y === -1)) throw new Stopped();
    return (x / y) | 0;
  };
  const select = (a, b, test) => test ? a : b;
  const within = (x, y) => Number(x >= 0 && x < y);
  return [${script.join(',\n')}];`)(right, (x) => {
  ticks = (Math.imul(ticks, 31) + x + 1) | 0;
  return x;
}, Stopped);
// What a call returns, or that it stops.
const stops = { toString: () => 'nothing, and stops' };
function returned(called, args) {
  try {
    return called(...args);
  } catch (e) {
    if (e instanceof Stopped || e instanceof WebAssembly.RuntimeError)
      return stops;
    throw e;
  }
}
let calls = 0;
let stopped = 0;
for (let k = 0; k < functions; k++) {
  for (const args of [[0, 0, 0], [1, 2, 3], [-1, 0, 5], [7, 7, -8],
                      [2 ** 31 - 1, -(2 ** 31), 1]]) {
    const found = returned(run[`drawn${k}`], args);
    const wanted = returned(same[k], args);
    calls++;
    if (wanted === stops) stopped++;
    if (found !== wanted || run.ticks.value !== ticks ||
        !kept.every((x, i) => x === right[i]))
      fail(`drawn${k} of ${top}, of ${args}, returns ${found}, and not ` +
           `${wanted}, or leaves other words in memory`);
  }
}

for (const [k, { text, value, near }] of ranges.entries()) {
  for (const x of [...wholes, ...near.map((n) => n | 0)]) {
    calls++;
    const found = run[`range${k}`](x);
    if (found !== value(x))
      fail(`range${k} of ${top}, ${text}, of ${x} is ${found}`);
  }
}

// a term of a sum is in the instruction that adds the next: 9000 are more
// than Node's stack has room for on a Mac with an M processor
const terms = 8000;
writeFileSync('out/trimmed-deep.schwa', `(module (out trimmed-deep))
(func (sum [a i32]) -> i32
  (+ a
${'    (* a 3)\n'.repeat(terms)}))
(expose "sum" sum)
`);
const deep = spawnSync(process.execPath,
                       ['tools/run.mjs', compiler, 'out/trimmed-deep.schwa',
                        'out/trimmed-deep.wasm'], { encoding: 'utf8' });
if (deep.status !== 0)
  fail(`a sum of ${terms} terms is not built: ` +
       `${(deep.stdout + deep.stderr).slice(0, 200)}`);
const { sum } = new WebAssembly.Instance(new WebAssembly.Module(
  readFileSync('out/trimmed-deep.wasm'))).exports;
if (sum(2) !== 2 + 6 * terms) fail(`a sum of ${terms} terms is ${sum(2)}`);

console.log(`a range whose ends are written out is one compare, and and or ` +
            `of quick compares have no jump, nor an or of two numbers ` +
            `that is a test, a compare with 0 is an eqz, ` +
            `and a variable read where it is set, a first value of 0 and ` +
            `a nop are not written: ${tries} calls return what they ` +
            `should, and so do ${calls} calls of ` +
            `${functions + ranges.length} functions written at random, ` +
            `of which ${stopped} stop at a division`);
