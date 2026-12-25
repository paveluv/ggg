// Measures the functions of f64s of ggg/math.schwa over many numbers:
// how many units in the last place (ulps) each is off a value exact,
// at worst, how often it is rounded right, and the same of JavaScript's
// Math, and how often the two agree. The values are those that
// tests/elementary.ss works out, a line each: a function's name, its x
// (and y), the f64 nearest the value and how far that is from it, in
// ulps. The module is tests/elementary.schwa's, which shows the host
// the functions.
//
//   scheme --script tests/elementary.ss many 20000 > out/many.txt
//   node tools/ulps.mjs out/elementary.wasm out/many.txt
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const m = nodeInstance(new WebAssembly.Module(readFileSync(process.argv[2])));
const lines = readFileSync(process.argv[3], 'utf8').trim().split('\n');
// the size of a unit in the last place of a finite h
const ulp = (h) => h === 0 ? 5e-324
  : Math.max(2 ** (Math.floor(Math.log2(Math.abs(h))) - 52), 5e-324);
const ofMath = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan,
  atan2: Math.atan2, asin: Math.asin, acos: Math.acos, exp: Math.exp,
  ln: Math.log, log2: Math.log2, log10: Math.log10, pow: Math.pow,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
};
const ours = {}, theirs = {};
for (const line of lines) {
  const [name, ...rest] = line.split(' ');
  const v = rest.map(Number);
  const hi = v[v.length - 2], off = v[v.length - 1], args = v.slice(0, -2);
  if (!isFinite(hi)) continue;
  const y = m[name](...args), e = Math.abs((y - hi) / ulp(hi) - off);
  const s = ours[name] ??= { n: 0, worst: 0, at: null, over: 0, right: 0 };
  s.n++;
  if (!(e <= s.worst)) { s.worst = e; s.at = args; }
  if (!(e < 1)) s.over++;
  if (y === hi) s.right++;
  const ym = ofMath[name](...args), em = Math.abs((ym - hi) / ulp(hi) - off);
  const t = theirs[name] ??= { worst: 0, right: 0, same: 0 };
  if (em > t.worst) t.worst = em;
  if (ym === hi) t.right++;
  if (Object.is(ym, y)) t.same++;
}
const percent = (k, n) => (100 * k / n).toFixed(2) + '%';
console.log('function     n  worst  right   past 1 |  Math: worst  right' +
            '    same  | worst at');
for (const [name, s] of Object.entries(ours)) {
  const t = theirs[name];
  console.log(name.padEnd(6), String(s.n).padStart(7), s.worst.toFixed(3),
              percent(s.right, s.n).padStart(7), String(s.over).padStart(6),
              '|', t.worst.toFixed(3).padStart(11),
              percent(t.right, s.n).padStart(7),
              percent(t.same, s.n).padStart(7), ' |', s.at.join(' '));
}
