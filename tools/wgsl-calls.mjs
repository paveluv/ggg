// tools/wgsl-calls.mjs - how long a shader of a built module is
// once every call in it is written out, as a GPU's compiler has it: for
// each function its own length, how many times it is written out in
// all from the fragment function down, and what that comes to.
//   node tools/wgsl-calls.mjs starlings vista
import { readFileSync } from 'node:fs';

const [app, shader] = process.argv.slice(2);
const module = new WebAssembly.Module(readFileSync(`out/${app}.wasm`));
const wgsl = Buffer.from(
  WebAssembly.Module.customSections(module, 'wgsl')[0]).toString();
const code = wgsl.split(/^(?=\/\/! shader )/m)
  .find((p) => new RegExp(`^//! shader \\d+ ${shader} `, 'm').test(p));
if (!code) throw new Error(`no shader ${shader}`);
console.log(code.split('\n').slice(0, 6).join('\n'));

// the functions: a name, and a body from its brace to the next function
const fns = new Map();
const starts = [...code.matchAll(/^(?:@\w+(?:\([^)]*\))?\s*)*fn (\w+)\(/gm)];
starts.forEach((m, k) => {
  const end = k + 1 < starts.length ? starts[k + 1].index : code.length;
  fns.set(m[1], code.slice(m.index, end));
});
const calls = new Map();
for (const [name, body] of fns) {
  const inner = body.slice(body.indexOf('{'));
  const found = [];
  for (const m of inner.matchAll(/\b(\w+)\(/g)) {
    if (fns.has(m[1]) && m[1] !== name) found.push(m[1]);
  }
  calls.set(name, found);
}
const lines = (name) => fns.get(name).split('\n').length;
const whole = new Map();
const expanded = (name) => {
  if (!whole.has(name)) {
    whole.set(name, lines(name)
      + calls.get(name).reduce((n, c) => n + expanded(c), 0));
  }
  return whole.get(name);
};
const times = new Map();
const count = (name, by) => {
  times.set(name, (times.get(name) ?? 0) + by);
  for (const c of calls.get(name)) count(c, by);
};
const entry = [...fns.keys()].filter((n) => /^(fs|vs|cs)$/.test(n));
console.log(`functions: ${fns.size}; text: ${code.split('\n').length} lines, `
  + `${Math.round(code.length / 1024)} KB`);
for (const e of entry) {
  console.log(`${e}: ${expanded(e)} lines once every call is written out`);
  count(e, 1);
}
console.log('\nfunction   own lines  written out  comes to  (calls in it)');
[...fns.keys()]
  .map((n) => [n, lines(n), times.get(n) ?? 0])
  .sort((a, b) => b[1] * b[2] - a[1] * a[2])
  .slice(0, 16)
  .forEach(([n, own, t]) => console.log(
    `${n.padEnd(10)} ${String(own).padStart(8)}  ${String(t).padStart(10)}  `
    + `${String(own * t).padStart(8)}  (${calls.get(n).length})`));
