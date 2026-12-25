// Says the mistakes of files, and of all that is in folders, writing no
// module:
//
//   node tools/check.mjs [--lib FOLDER] [FILE | FOLDER | word ...]
//
// A library is checked as a module is, though none imports it, and so is
// each function that nothing calls. In a folder it is the files that begin
// (module ...) or (library ...), in the folders in it too, but for out,
// node_modules and those whose name begins with a dot; with none said it is
// the folder that this is run in. Libraries are looked for there, then in
// each --lib FOLDER, then in ggg's own. A word is what a module is built
// for: wgsl, spirv or msl, for one with shaders, or checks.
//
// A mistake is said once, whatever number of files import the one it is in.
// The status is 1 if there is any. The compiler is out/schwac.wasm, of the
// ggg that this file is in.
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative, resolve } from 'node:path';

const ggg = resolve(import.meta.dirname, '..');
const [libs, words, files] = [[], [], []];

// Whether a file is one that schwac builds or loads: comments may come
// before its header.
const isSource = (path) =>
  /^(\s|;.*\n)*\((module|library)\s/.test(readFileSync(path, 'utf8'));

function add(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const { name } = entry, path = join(folder, name);
    if (entry.isDirectory()) {
      if (!/^\.|^(out|node_modules)$/.test(name)) add(path);
    } else if (/^[^.].*\.schwa$/.test(name) && entry.isFile() &&
               isSource(path)) {
      files.push(path);
    }
  }
}

const args = process.argv.slice(2);
const places = [];
const word = /^(wasm|wgsl|spirv|msl|checks)(\+(wasm|wgsl|spirv|msl|checks))*$/;
while (args.length) {
  const arg = args.shift();
  if (arg === '--lib' && args.length) libs.push('--lib', args.shift());
  else if (word.test(arg)) words.push(arg);
  else places.push(arg);
}
for (const place of places.length ? places : ['.']) {
  const stat = statSync(place, { throwIfNoEntry: false });
  if (!stat) {
    console.error(`no such file or folder: ${place}`);
    process.exit(66);
  }
  if (stat.isDirectory()) add(place);
  else files.push(relative('.', place));
}
if (!['.', ...libs].some((lib) => relative(lib, ggg) === '')) {
  libs.push('--lib', ggg);
}
files.sort();

// What is said of a file: each mistake with the lines under it, which are
// the forms it is in.
function check(file) {
  return new Promise((done) => {
    execFile(process.execPath,
      [join(ggg, 'tools/run.mjs'), join(ggg, 'out/schwac.wasm'),
       ...libs, '--check', file, ...words],
      { maxBuffer: 1 << 26 },
      (error, out, err) => done(error ? `${out}${err}` : ''));
  });
}

const said = new Set();
let next = 0, wrong = 0;
const answers = [];
async function some() {
  while (next < files.length) {
    const k = next++;
    answers[k] = await check(files[k]);
  }
}
await Promise.all(Array.from(
  { length: Math.max(1, Math.min(8, availableParallelism() >> 1)) }, some));
for (const [k, answer] of answers.entries()) {
  if (!answer) continue;
  wrong++;
  for (const one of answer.trimEnd().split(/\n(?! )/)) {
    // what is said of the whole module names no file
    const mistake = /^[^\n]*?:\d+: /.test(one) ? one : `${files[k]}: ${one}`;
    if (!said.has(mistake)) console.log(mistake);
    said.add(mistake);
  }
}
const all = `${files.length} file${files.length === 1 ? '' : 's'}`;
console.log(wrong ? `${wrong} of ${all} have a mistake, or import what has one`
  : `${all}, and no mistake`);
process.exitCode = wrong ? 1 : 0;
