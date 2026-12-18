// tests/numbers.mjs - the logarithms, powers and sines of ggg/math.schwa
// held to JavaScript's Math, and the numbers ggg/decimal.schwa writes
// and reads held to JavaScript's own: toFixed and toPrecision, which
// round exactly as it does, and Number, which reads exactly. Over many
// numbers, of every size, and those at the edges; it says the worst
// error it found of each. ./build test runs this, from the root, once
// it has built out/numbers.wasm of tests/numbers.schwa.
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const m = nodeInstance(
  new WebAssembly.Module(readFileSync('out/numbers.wasm')));
let failed = 0;
const fail = (what) => {
  if (failed++ < 20) console.log(`FAIL ${what}`);
};

// A string in the module's memory, and a string put there.
const string = (at) => {
  const length = new DataView(m.memory.buffer).getUint32(at, true);
  return Buffer.from(m.memory.buffer, at + 4, length).toString();
};
const given = (text) => {
  const at = m.given();
  const bytes = Buffer.from(text);
  new DataView(m.memory.buffer).setUint32(at, bytes.length, true);
  new Uint8Array(m.memory.buffer).set(bytes, at + 4);
  return at;
};

// Numbers by chance, the same each time.
let seed = 0x2545f491;
const random = () => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return (seed >>> 0) / 2 ** 32;
};
const between = (low, high) => low + (high - low) * random();
// Any double from 2^low to 2^high, of either sign or one.
const anyOf = (low, high, signs = 1) =>
  (signs && random() < 0.5 ? -1 : 1) * (1 + random()) *
  2 ** Math.floor(between(low, high));

const same = (a, b) => Object.is(a, b) || (a !== a && b !== b);

// ---------------------------------------------------------------- math

// Holds f to Math's g at each x: the error relative to g's, or with
// `near` the difference from it. Below 2^-1022, where an f64 has fewer
// bits, the error is relative to 2^-1022. Keeps the worst, and where.
const worst = {};
function hold(name, f, g, xs, most, near = false) {
  let error = 0, at;
  for (const x of xs) {
    const a = f(...x), b = g(...x);
    if (!Number.isFinite(b) || b === 0) {
      if (!same(a, b)) fail(`${name}(${x}) is ${a}, not ${b}`);
      continue;
    }
    const e = Math.abs(a - b) /
      (near ? 1 : Math.max(Math.abs(b), 2.2250738585072014e-308));
    if (!(e <= error)) { error = e; at = x; }
  }
  if (!(error <= most))
    fail(`${name} is off by ${error} at ${at}, more than ${most}`);
  const was = worst[name];
  if (!was || error > was.error) worst[name] = { error, at };
}

const many = (n, f) => Array.from({ length: n }, f);
const specials = [0, -0, 1, -1, 2, 0.5, Infinity, -Infinity, NaN,
                  5e-324, 2.2250738585072014e-308, 1.7976931348623157e308];
const ones = (xs) => xs.map((x) => [x]);

const logs = [
  ...ones(specials),
  ...many(20000, () => [anyOf(-1074, 1024, 0)]),
  ...many(5000, () => [1 + between(-1e-3, 1e-3)]),
  ...many(2000, () => [1 + anyOf(-52, -10)]),
  ...many(2098, (_, i) => [2 ** (i - 1074)]),
  ...many(45, (_, i) => [Number(`1e${i - 22}`)]),
];
hold('ln', m.ln, Math.log, logs, 1e-15);
hold('log2', m.log2, Math.log2, logs, 1e-15);
hold('log10', m.log10, Math.log10, logs, 1e-15);
// the powers of 2 and 10 are exact
for (let i = -1074; i < 1024; i++)
  if (m.log2(2 ** i) !== i) fail(`log2(2^${i}) is ${m.log2(2 ** i)}`);
for (let i = -22; i <= 22; i++)
  if (m.log10(Number(`1e${i}`)) !== i) fail(`log10(1e${i}) is not ${i}`);

hold('exp', m.exp, Math.exp, [
  ...ones(specials),
  ...ones([709.78, 709.7827128933841, 709.79, -745.13, -745.14, -708.4,
           -708.39, 1e-300, -1e-300]),
  ...many(20000, () => [between(-745, 709.78)]),
  ...many(5000, () => [between(-1, 1)]),
  ...many(2000, () => [anyOf(-1074, -1)]),
], 1e-15);

// a power is off by as much more as y ln x is large
hold('pow', m.pow, Math.pow, [
  ...specials.flatMap((x) => specials.map((y) => [x, y])),
  ...[0, -0, -1, -2, -0.5, 3, 1e10].flatMap((x) =>
    [0.5, -0.5, 1, -1, 2, -2, 3, -3, 1e300, -1e300, 64, 65, -64, -65,
     2 ** 53, 2 ** 53 + 2].map((y) => [x, y])),
  ...many(20000, () => {
    const x = anyOf(-1074, 1024, 0);
    return [x, between(-1, 1) * 700 / Math.abs(Math.log(x) || 1)];
  }),
  ...many(10000, () => [between(0, 10), between(-20, 20)]),
  ...many(5000, () => [anyOf(-30, 30), Math.round(between(-200, 200))]),
  ...many(2000, () => [between(0.999, 1.001), between(-1e5, 1e5)]),
], 2e-13);
// a whole number to a whole power is exact where the power is an f64's
for (let x = -30; x <= 30; x++)
  for (let y = 0; y <= 64; y++) {
    const b = x ** y;
    if (Math.abs(b) < 2 ** 53 && m.pow(x, y) !== b)
      fail(`pow(${x}, ${y}) is ${m.pow(x, y)}`);
  }

// a sine near 0 is held to its difference from Math's: the angle that
// it is of is off by as much, an ulp of the x it is of
const turns = [
  ...ones(specials),
  ...ones([Math.PI, -Math.PI, Math.PI / 2, 3 * Math.PI / 2, 1e5 * Math.PI,
           2 ** 27 * Math.PI / 2, -(2 ** 27) * Math.PI / 2]),
  ...many(20000, () => [between(-10, 10)]),
  ...many(20000, () => [between(-2.1e8, 2.1e8)]),
  ...many(2000, () => [anyOf(-1074, 0)]),
];
hold('sin', m.sin, Math.sin, turns, 2.3e-16, true);
hold('cos', m.cos, Math.cos, turns, 2.3e-16, true);
// further out, within an ulp of x, which is how near x is to the
// angle it was worked out to be; and from 2^53 on it is no number
let ulps = 0;
for (const x of [...many(5000, () => anyOf(27, 52)), 2 ** 53 - 1]) {
  const ulp = 2 ** (Math.floor(Math.log2(Math.abs(x))) - 52);
  ulps = Math.max(ulps, Math.abs(m.sin(x) - Math.sin(x)) / ulp,
                  Math.abs(m.cos(x) - Math.cos(x)) / ulp);
}
if (ulps > 1) fail(`sin and cos far out are ${ulps} ulps of x off`);
for (const x of [2 ** 53, -(2 ** 53), 1e300])
  if (m.sin(x) === m.sin(x) || m.cos(x) === m.cos(x))
    fail(`sin and cos of ${x} are numbers`);

for (const name in worst)
  console.log(`${name}: worst ${worst[name].error.toPrecision(3)}` +
              ` at ${worst[name].at}`);
console.log(`sin and cos from 2^27 to 2^53: worst ${ulps.toPrecision(3)}` +
            ' of an ulp of x');

// ---------------------------------------------------------------- writing

// What JavaScript writes with its rules taken to ours: what rounds to 0
// has no sign, and an exponent no plus.
const unsigned = (s) => (/[1-9]/.test(s) ? s : s.replace('-', ''));
const trimmed = (s) => {
  const [digits, power] = s.split('e');
  const kept = digits.includes('.')
    ? digits.replace(/0+$/, '').replace(/\.$/, '') : digits;
  return power ? `${kept}e${power.replace('+', '')}` : kept;
};
const figuresOf = (x, n) => {
  if (x !== x) return 'nan';
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf';
  if (x === 0) return '0';
  const s = x.toPrecision(n);
  // all of the whole part, where it has more digits than n
  if (s.includes('e+') && Math.abs(x) < 1e19) return unsigned(x.toFixed(0));
  return unsigned(trimmed(s));
};
const fixedOf = (x, d) =>
  (Math.abs(x) < 1e19 ? unsigned(x.toFixed(d)) : figuresOf(x, 15));

const sizes = () => {
  const x = anyOf(-80, 66);
  return random() < 0.1 ? Math.round(x * 1000) / 1000 : x;
};
const halves = () => (Math.round(between(-1e6, 1e6)) + 0.5) /
  2 ** Math.floor(between(0, 12));
const numbers = [...specials, ...many(20000, sizes), ...many(5000, halves),
                 9.95, 9.96, 0.125, -0.125, 1.005, 99.995, -0.0049, 0.5,
                 999999.5, 1e19, 9999999999999998976, 1e-6, 9.9999e-7];
let written = 0;
for (const x of numbers) {
  const d = Math.floor(between(0, 18));
  const n = Math.floor(between(1, 18));
  const fixed = string(m.fixed(x, d));
  if (fixed !== fixedOf(x, d))
    fail(`${x} to ${d} decimals is ${fixed}, not ${fixedOf(x, d)}`);
  const figures = string(m.figures(x, n));
  if (figures !== figuresOf(x, n))
    fail(`${x} in ${n} figures is ${figures}, not ${figuresOf(x, n)}`);
  written += 2;
}

// a clock: the seconds rounded first, then shared out
const clockOf = (s, d) => {
  if (!(Math.abs(s) < 1e19)) return fixedOf(s, d);
  const [whole, part] = Math.abs(s).toFixed(d).split('.');
  const w = BigInt(whole);
  const two = (n) => String(n % 60n).padStart(2, '0');
  const text = (w >= 3600n ? `${w / 3600n}:${two(w / 60n)}` : `${w / 60n}`) +
    `:${two(w)}` + (part ? `.${part}` : '');
  return unsigned((s < 0 ? '-' : '') + text);
};
for (const s of [...specials, ...many(5000, () => between(-1e5, 1e5)),
                 ...many(1000, () => anyOf(-20, 70)), 59.95, 3599.5]) {
  const d = Math.floor(between(0, 4));
  const clock = string(m.clock(s, d));
  if (clock !== clockOf(s, d))
    fail(`${s} s with ${d} decimals is ${clock}, not ${clockOf(s, d)}`);
  written++;
}
console.log(`${written} numbers written as JavaScript writes them`);

// ---------------------------------------------------------------- reading

// A number is read as the f64 nearest it, and one halfway between two
// as the even one: as Number reads it.
const read = (text) => m.number(given(text));
const digits = (n) =>
  Array.from({ length: n }, () => Math.floor(random() * 10)).join('');
// halfway between an f64 and the next, exactly, in decimal, and with
// `zeros` more 0s and then `last`
const halfway = (x, zeros = 0, last = '') => {
  const bits = new BigInt64Array(new Float64Array([x]).buffer)[0];
  const laid = Number(bits >> 52n);
  const n = (bits & 0xfffffffffffffn) | (laid ? 1n << 52n : 0n);
  const e = Math.max(laid, 1) - 1076;
  const digits = e >= 0 ? (2n * n + 1n) * 2n ** BigInt(e)
                        : (2n * n + 1n) * 5n ** BigInt(-e);
  return `${digits}${'0'.repeat(zeros)}${last}e${
    Math.min(e, 0) - zeros - last.length}`;
};
const texts = [
  ...many(10000, () => String(anyOf(-1074, 1024))),
  ...many(5000, () => `${digits(Math.floor(between(1, 20)))}e${
    Math.floor(between(-345, 310))}`),
  ...many(5000, () => `0.${digits(Math.floor(between(1, 19)))}`),
  ...many(3000, () => String(Math.round(between(-1e15, 1e15)) /
                             10 ** Math.floor(between(0, 23)))),
  ...many(2000, () => halfway(anyOf(-1074, 1024, 0))),
  ...many(1000, () => digits(19)),
  '0', '-0', '.5', '5.', '0.1', '1e22', '1e-22', '4.9406564584124654e-324',
  '2.4703282292062327e-324', '2.4703282292062328e-324',
  '1.7976931348623157e308', '1.7976931348623158e308', '1.8e308',
  '9007199254740993', '9223372036854775807', '18446744073709551615',
  '0.30000000000000004', '1e-400', '1e400', '0e999',
];
let exact = 0;
for (const text of texts) {
  if (!same(read(text), Number(text)))
    fail(`${text} is read as ${read(text)}, not ${Number(text)}`);
  exact++;
}
// and of many digits, as many as 800
for (let i = 0; i < 3000; i++) {
  const text = `${digits(Math.floor(between(20, 800)))}e${
    Math.floor(between(-1100, 290))}`;
  if (!same(read(text), Number(text)))
    fail(`${text} is read as ${read(text)}, not ${Number(text)}`);
  exact++;
}
// halfway, with 0s or a digit not 0 past 768 digits
for (let i = 0; i < 500; i++) {
  const x = anyOf(-1074, -1000, 0);
  for (const text of [halfway(x, 40), halfway(x, 40, '1')]) {
    if (!same(read(text), Number(text)))
      fail(`${text} is read as ${read(text)}, not ${Number(text)}`);
    exact++;
  }
}
console.log(`${exact} numbers read as Number reads them`);

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('the numbers are as JavaScript has them');
