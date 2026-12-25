// tests/named.mjs - a name that a test gives has the value that was
// tested, whatever sets the variable since. It is the variable itself
// where that can't be told, and a variable of its own where it can.
//
// Runs every function of tests/compile/named.schwa, built by the
// compiler in schwa, and of the same file with every such name a copy:
// the value that is tested goes through a call, (same p), so that no
// variable has it. Both must return the same, of places and of none.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

mkdirSync('out/named', { recursive: true });
const source = readFileSync('tests/compile/named.schwa', 'utf8');
const begins = source.indexOf(';; read, then set');
// a walk with its step in its head sets the variable, which a copy
// doesn't: it is written as the loop that it stands for
const walk = '(while-some (n p (node.next n)) (inc! s (node.value n)))';
if (begins < 0 || !source.includes(walk)) {
  console.log('FAIL tests/compile/named.schwa is not as this test has it');
  process.exit(1);
}
const copies = source.slice(0, begins) +
  '(func (same [p (@? node)]) -> (@? node)\n' +
  '  (when (= p (+ nodes 8)) (nop))\n  p)\n' +
  source.slice(begins)
    .replace(walk, '(while p (when-some (n (same p)) ' +
                   '(inc! s (node.value n)) (set! p (node.next n))))')
    .replace(/\((if-some|when-some) \((\w+) (\w+)\)/g, '($1 ($2 (same $3))');

function built(name, text) {
  const path = `out/named/${name}.schwa`;
  writeFileSync(path, text.replace('(module (tests compile named)',
                                   `(module (out named ${name})`));
  const ran = spawnSync(process.execPath,
                        ['tools/run.mjs', 'out/schwac.wasm', path,
                         `out/named/${name}.wasm`], { encoding: 'utf8' });
  if (ran.status) {
    console.log(`FAIL ${ran.stdout}${ran.stderr}`);
    process.exit(1);
  }
  const bytes = readFileSync(`out/named/${name}.wasm`);
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
}
const shared = built('shared', source);
const copied = built('copied', copies);
shared.fill();
copied.fill();
const first = shared.first();
if (copied.first() !== first) {
  console.log('FAIL the two modules have their nodes in two places');
  process.exit(1);
}

// what is returned, or how it stopped
const said = (f, args) => {
  try { return f(...args); } catch (e) { return String(e.message); }
};
const names = Object.keys(shared)
  .filter((name) => !['fill', 'first', 'memory'].includes(name));
// a second parameter that is always a place isn't given none
const always = new Set(
  [...source.matchAll(/\(func \((\w+) \[p [^\]]*\] \[q \(@ node\)\]/g)]
    .map(([, name]) => name));
let runs = 0;
let failed = 0;
for (const name of names) {
  const n = shared[name].length;
  for (const p of [0, first, first + 8, first + 64]) {
    for (const q of n > 1 ? [0, first, first + 24, first + 64] : [0]) {
      if (q === 0 && always.has(name)) continue;
      for (const k of n > 2 ? [0, 1, 2, 3, 7] : [0]) {
        const args = [p, q, k].slice(0, n);
        const [is, was] = [shared, copied].map((m) => said(m[name], args));
        runs += 1;
        if (is === was) continue;
        failed += 1;
        if (failed > 5) continue;
        console.log(`FAIL ${name} of ${args}: ${is}, and ${was} of a copy`);
      }
    }
  }
}
if (failed || names.length < 31) process.exit(1);
console.log(`a name that a test gives has the value that was tested: ` +
            `${names.length} functions,\n${runs} runs, as with a copy of it`);
