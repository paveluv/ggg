// tests/known.mjs - holds constants of a type, which are known as the
// module is built, to what the module would do with them (tests/compile.sh
// runs this, of the module that both compilers made of
// tests/compile/known.schwa):
//
//   node tests/known.mjs out/compile-known.wasm [compiler.wasm]
//
// An operator of two constants of a type is the constant that its
// instruction would leave, worked out by the compiler; and so where a
// number is given to a function that is written out, and its body
// never sets the parameter. So, first, every function that the module
// exposes as NAME-by-hand says without that what NAME says with it,
// and the two must be the same bytes. And the function never-called,
// which is named only after a number that settles an and or an or, is
// not in the module.
//
// Then what the compiler works out must be what the engine does. A
// module is written of every operator of two, for each type of number
// and some of the vectors, on numbers at the edges (0 and -0, the
// least and the greatest, the bits' count for a shift) and on numbers
// drawn at random, the same each time. Each is a function of two
// constants, which the compiler works out, and a call that gives the
// same two to a function, which the engine works out; both must return
// the same. The first must be one constant and no more, unless its
// instruction would trap or a NaN is in it, which the compiler leaves
// to the engine; and then it must not be. What is refused as it is
// written is not among them: a division by 0, and a shift by as many
// bits as there are, or by fewer than none. Both compilers build
// that module, to the same bytes. In it as well is every operator of a
// whole number and a float as they are written, with no type said: the
// whole number is the float that it is beside, so 0 is 0.0 and not -0.0.
// And so are two whole numbers of which one does not go into the other:
// each is a float first, also past 2^53, where that is another number.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const path = process.argv[2];
const compiler = process.argv[3] ?? 'out/schwac.wasm';

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

// A module's exposed functions, each by name, to its bytes: how many
// variables of each type, then its code.
function bodies(bytes) {
  let at = 8;
  const count = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[at++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
  };
  const sections = new Map();
  while (at < bytes.length) {
    const id = bytes[at++];
    const size = count();
    sections.set(id, at);
    at += size;
  }
  const exposed = new Map();
  at = sections.get(7);
  for (let left = count(); left > 0; left--) {
    const length = count();
    const name = bytes.subarray(at, at + length).toString();
    at += length;
    const kind = bytes[at++];
    const number = count();
    if (kind === 0) exposed.set(name, number);
  }
  const all = [];
  at = sections.get(10);
  for (let left = count(); left > 0; left--) {
    const size = count();
    all.push(bytes.subarray(at, at + size));
    at += size;
  }
  return new Map([...exposed].map(([name, k]) => [name, all[k]]));
}

const hex = (body) => [...body].map(b => b.toString(16).padStart(2, '0'))
  .join(' ');

// the pairs
const known = readFileSync(path);
const functions = bodies(known);
let pairs = 0;
for (const [name, body] of functions) {
  if (!name.endsWith('-by-hand')) continue;
  const of = name.slice(0, -'-by-hand'.length);
  if (!functions.has(of)) fail(`${name} is beside no function`);
  pairs++;
  if (!functions.get(of).equals(body)) {
    fail(`${of} is not the bytes of ${name}:\n` +
         `  ${hex(functions.get(of))}\n  ${hex(body)}`);
  }
}
if (pairs === 0) fail(`${path} has no pair of functions to hold`);
if (known.includes('never-called')) {
  fail(`${path} has never-called, which nothing calls`);
}
const pairsOf = new WebAssembly.Instance(new WebAssembly.Module(known), {})
  .exports;
for (const [name, wanted] of [['summed-to-four', 10],
                              ['rounds-of-two', 1024]]) {
  if (pairsOf[name]() !== wanted) {
    fail(`${name} is ${pairsOf[name]()}, and not ${wanted}`);
  }
}
try {
  pairsOf['too-far']();
  fail('too-far returns, and does not trap');
} catch (e) {
  if (!(e instanceof WebAssembly.RuntimeError)) throw e;
}

// Numbers that are the same every run.
let seed = 12345;
function drawn() {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed;
}
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
const f64 = new Float64Array(1);
const u64 = new BigUint64Array(f64.buffer);

// numbers of each type to try, as schwa writes them: the edges, and
// some drawn at random
const edges = {
  i32: [0, 1, -1, 2, 7, 31, 32, 33, -2147483648, 2147483647, -7],
  i64: [0n, 1n, -1n, 63n, 64n, 65n, -(2n ** 63n), 2n ** 63n - 1n, -7n],
  f32: [0, -0, 1, -1, 0.1, 3, -2.5, 1.401298464324817e-45,
        3.4028234663852886e+38, 1.1754943508222875e-38, 16777217],
  f64: [0, -0, 1, -1, 0.1, 3, -2.5, 5e-324, 1.7976931348623157e+308,
        2.2250738585072014e-308, 9007199254740993],
};
function random(type) {
  switch (type) {
    case 'i32': return drawn() | 0;
    case 'i64': return BigInt.asIntN(64, (BigInt(drawn()) << 32n) |
                                         BigInt(drawn()));
    case 'f32':
      // any bits but a NaN's or an infinity's
      do { u32[0] = drawn(); } while ((u32[0] & 0x7f800000) === 0x7f800000);
      return f32[0];
    default:
      do { u64[0] = (BigInt(drawn()) << 32n) | BigInt(drawn()); }
      while ((u64[0] & 0x7ff0000000000000n) === 0x7ff0000000000000n);
      return f64[0];
  }
}
function written(type, v) {
  if (type === 'i32' || type === 'i64') return String(v);
  if (Object.is(v, -0)) return '-0.0';
  const s = String(v);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

const wholes = ['+', '-', '*', '/', '/u', 'rem', 'rem-u', 'bit-and',
                'bit-or', 'bit-xor', 'shl', 'shr', 'shr-u', '=', '!=', '<',
                '<=', '>', '>=', '<u', '<=u', '>u', '>=u', 'min', 'max',
                'min-u', 'max-u'];
const floats = ['+', '-', '*', '/', 'min', 'max', 'copysign', '=', '!=',
                '<', '<=', '>', '>='];
const compares = new Set(['=', '!=', '<', '<=', '>', '>=', '<u', '<=u', '>u',
                          '>=u']);

const cases = [];
let text = '(module (out known folds))\n\n';
for (const type of ['i32', 'i64', 'f32', 'f64']) {
  const operators = type[0] === 'i' ? wholes : floats;
  const numbers = [...edges[type]];
  while (numbers.length < 18) numbers.push(random(type));
  for (const operator of operators) {
    // every edge with every other, and as many drawn
    const given = [];
    for (const a of edges[type]) {
      for (const b of edges[type]) {
        if ((drawn() & 3) === 0) given.push([a, b]);
      }
    }
    for (let k = 0; k < 16; k++) {
      given.push([numbers[drawn() % numbers.length], random(type)]);
    }
    for (const [a, drawnB] of given) {
      const k = cases.length;
      const bits = type === 'i32' ? 31 : 63n;
      const b = operator.startsWith('sh') ? drawnB & bits : drawnB;
      if (type[0] === 'i' && /^(\/|rem)/.test(operator) && Number(b) === 0) {
        continue;
      }
      const result = compares.has(operator) ? 'i32' : type;
      const [x, y] = [written(type, a), written(type, b)];
      text += `(func (known${k}) -> ${result}\n` +
              `  (${operator} (${type} ${x}) (${type} ${y})))\n` +
              `(func (given${k} [x ${type}] [y ${type}]) -> ${result}\n` +
              `  (${operator} x y))\n` +
              `(func (engine${k}) -> ${result}\n` +
              `  (given${k} (${type} ${x}) (${type} ${y})))\n` +
              `(expose "known${k}" known${k})\n` +
              `(expose "engine${k}" engine${k})\n`;
      cases.push({ type, operator, a, b, result, lanes: false });
    }
  }
}

// vectors, whose lanes are worked out as numbers are: each function
// leaves its vector's two halves
const lanes = {
  f32x4: ['f32', 4, ['+', '-', '*', '/', 'bit-xor']],
  f64x2: ['f64', 2, ['+', '-', '*', '/']],
  i32x4: ['i32', 4, ['+', '-', '*', 'bit-and', 'bit-or']],
  i64x2: ['i64', 2, ['+', '-', '*', 'bit-xor']],
  i16x8: ['i32', 8, ['+', '-', 'bit-and']],
  i8x16: ['i32', 16, ['+', 'bit-or']],
};
for (const [shape, [type, count, operators]] of Object.entries(lanes)) {
  const lane = (v) => {
    if (shape === 'i16x8') return ((v << 16) >> 16);
    if (shape === 'i8x16') return ((v << 24) >> 24);
    return v;
  };
  for (const operator of operators) {
    for (let k = 0; k < 8; k++) {
      const vector = () => Array.from({ length: count }, () =>
        written(type, lane(random(type)))).join(' ');
      const [x, y] = [vector(), vector()];
      const halves = (v) => `(values (i64x2.extract_lane 0 (i64x2 (v128 ${v})))
          (i64x2.extract_lane 1 (i64x2 (v128 ${v}))))`;
      const c = cases.length;
      text += `(func (known${c}) -> (i64 i64)\n` +
              `  (let ([v (${operator} (${shape} ${x}) (${shape} ${y}))])\n` +
              `    ${halves('v')}))\n` +
              `(func (engine${c}) -> (i64 i64)\n` +
              `  (let ([x (${shape} ${x})] [y (${shape} ${y})])\n` +
              `    (let ([v (${operator} x y)])\n` +
              `      ${halves('v')})))\n` +
              `(expose "known${c}" known${c})\n` +
              `(expose "engine${c}" engine${c})\n`;
      cases.push({ type: shape, operator, a: x, b: y, lanes: true });
    }
  }
}

// Two numbers as they are written, which are floats where they are
// worked out as the module runs.
function beside(operator, x, y) {
  const k = cases.length;
  const result = compares.has(operator) ? 'i32' : 'f64';
  text += `(func (known${k}) -> ${result}\n` +
          `  (${operator} ${x} ${y}))\n` +
          `(func (engine${k}) -> ${result}\n` +
          `  (let ([x f64 ${x}] [y f64 ${y}])\n` +
          `    (${operator} x y)))\n` +
          `(expose "known${k}" known${k})\n` +
          `(expose "engine${k}" engine${k})\n`;
  cases.push({ type: 'f64', operator, a: x, b: y, untyped: true });
}

// a whole number and a float. Not 0 to be added, or 1 to multiply by:
// each is left out, of whatever is beside it
for (const operator of floats) {
  for (const whole of [0, 1, -1, 3, 9007199254740993n]) {
    for (const float of [0, -0, 1, -1, 0.5, -2.5, 1e300]) {
      if (operator === '+' && whole === 0) continue;
      for (const [a, b] of [[whole, float], [float, whole]]) {
        if (a === whole) beside(operator, String(a), written('f64', b));
        else beside(operator, written('f64', a), String(b));
      }
    }
  }
}

// two whole numbers, divided
for (const [a, b] of [
  ['1', '3'], ['-7', '2'], ['4294967296', '9007199254740993'],
  ['9007199254740993', '10'], ['9223372036854775807', '9007199254740993'],
  ['-9007199254740995', '9007199254740997']]) beside('/', a, b);

mkdirSync('out/known', { recursive: true });
writeFileSync('out/known/folds.schwa', text);
const ran = spawnSync('node', ['tools/run.mjs', compiler,
                               'out/known/folds.schwa',
                               'out/known/folds.wasm'],
                      { encoding: 'utf8' });
if (ran.status !== 0) {
  fail(`out/known/folds.schwa is not built:\n${ran.stdout}${ran.stderr}`);
}
const folds = readFileSync('out/known/folds.wasm');
const foldBodies = bodies(folds);
const of = new WebAssembly.Instance(new WebAssembly.Module(folds), {})
  .exports;

// Whether a function's bytes are one constant: no variables, the
// constant, and the end.
function constant(body) {
  if (body[0] !== 0) return false;
  switch (body[1]) {
    case 0x41: case 0x42: {
      let at = 2;
      while (body[at] & 128) at++;
      return at + 2 === body.length;
    }
    case 0x43: return body.length === 7;
    case 0x44: return body.length === 11;
    default: return false;
  }
}

const same = (a, b) => Array.isArray(a)
  ? a.every((x, i) => x === b[i])
  : Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b));
let worked = 0;
let left = 0;
for (let k = 0; k < cases.length; k++) {
  const { type, operator, a, b, lanes, untyped } = cases[k];
  const call = untyped ? `(${operator} ${a} ${b})`
    : `(${operator} (${type} ${lanes ? a : written(type, a)}) ` +
      `(${type} ${lanes ? b : written(type, b)}))`;
  const outcome = (f) => {
    try { return { value: f() }; } catch (e) {
      if (e instanceof WebAssembly.RuntimeError) return { trap: true };
      throw e;
    }
  };
  const [folded, engine] = [of[`known${k}`], of[`engine${k}`]].map(outcome);
  if (folded.trap !== engine.trap ||
      (!engine.trap && !same(folded.value, engine.value))) {
    fail(`out/known/folds.schwa: ${call} is ` +
         `${folded.trap ? 'a trap' : folded.value} worked out as the ` +
         `module is built, and ${engine.trap ? 'a trap' : engine.value} ` +
         `by the engine (known${k} and engine${k})`);
  }
  if (lanes || untyped) continue;
  const nan = type[0] === 'f' &&
    [a, b, engine.value].some(v => Number.isNaN(v));
  const one = constant(foldBodies.get(`known${k}`));
  if (one !== !(engine.trap || nan)) {
    fail(`out/known/folds.schwa: ${call} is ` +
         `${one ? '' : 'not '}worked out as the module is built ` +
         `(known${k}: ${hex(foldBodies.get(`known${k}`))})`);
  }
  if (one) worked++; else left++;
}

// and the same bytes by both compilers
if (compiler === 'out/schwac.wasm') {
  const chez = spawnSync('scheme', ['--script', 'meta/build.ss',
                                    'out/known/folds.schwa', 'known-chez'],
                         { encoding: 'utf8' });
  if (chez.status !== 0) {
    fail(`Chez's doesn't build out/known/folds.schwa:\n` +
         (chez.stdout + chez.stderr).trim());
  }
  if (!readFileSync('out/known-chez.wasm').equals(folds)) {
    fail('the compilers build out/known/folds.schwa differently');
  }
}

console.log(`constants of a type are known as the module is built, and ` +
            `so are numbers given to a function that is written out where ` +
            `its body never sets them: ${pairs} functions are the bytes of ` +
            `the same by hand; and ${cases.length} operators of two ` +
            `constants leave what the engine's instructions do, ${worked} ` +
            `of numbers worked out as one constant, and ${left} left to ` +
            `the engine, where they trap or a NaN is in them`);
