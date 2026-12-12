// Says where the time went, by function, in profiles that Node's own
// profiler wrote:
//
//   node --cpu-prof --cpu-prof-dir=out/prof tools/run.mjs out/NAME.wasm
//   node tools/profile.mjs out/prof/*.cpuprofile [--all]
//
// A line for each function that the samples were in, the most first,
// the first twenty unless --all: its share of the time, the time, its
// name and where it is. A module's functions are named as the module
// names them, and are at wasm://; a function written out where it is
// called, by schwa or by V8, is its caller's time.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const all = args.includes('--all');
const files = args.filter((a) => a !== '--all');
if (files.length === 0) {
  console.error('usage: node tools/profile.mjs FILE.cpuprofile ... [--all]');
  process.exit(2);
}

// microseconds in each function, of every profile
const spent = new Map();
let total = 0;
for (const path of files) {
  const p = JSON.parse(readFileSync(path, 'utf8'));
  const frames = new Map(p.nodes.map((n) => [n.id, n.callFrame]));
  // a sample's time is until the next one
  p.samples.forEach((id, i) => {
    const us = p.timeDeltas[i + 1] ?? 0;
    const f = frames.get(id);
    const key = `${f.functionName || '(anonymous)'}\t${f.url}`;
    spent.set(key, (spent.get(key) ?? 0) + us);
    total += us;
  });
}

const rows = [...spent].sort((a, b) => b[1] - a[1]);
for (const [key, us] of all ? rows : rows.slice(0, 20)) {
  const [name, url] = key.split('\t');
  const share = `${(100 * us / total).toFixed(1)}%`.padStart(6);
  const ms = (us / 1000).toFixed(1).padStart(9);
  console.log(`${share} ${ms} ms  ${name}${url ? `  ${url}` : ''}`);
}
console.log(`${(total / 1000).toFixed(1)} ms in all`);
