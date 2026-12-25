// tests/naming.mjs - naming a value is to change no answer: a program
// that is refused is refused as well where a value of it is given a
// name where it stands, (let ([zz VALUE]) zz). If it is taken then, the
// refusal hangs on how the value was written, and not on what it is.
//
// Every value of every program of tests/mistakes.schwa that is refused
// is named so, one at a time, and built with the compiler in schwa. The
// programs that are taken once a value is named must be those that
// tests/naming.txt lists, by their names in tests/mistakes.schwa: no
// other, and none that is refused by now. That list is to get shorter
// (SAFETY.md, the law).
//
// A number has no type of its own where it is written, and a let gives
// it one: so it is named with each of the types of numbers as well.
//
// The other way, a program that is taken and then refused, is no fault
// by itself: a let is no constant, no name and no type, and stands in
// places here where only one of those can.
import { readFileSync, existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData }
  from 'node:worker_threads';
import { nodeInstance } from '../host/node/node.mjs';

// -- the programs
function parts() {
  const all = [];
  let begun = false;
  for (const line of readFileSync('tests/mistakes.schwa', 'utf8')
         .split('\n')) {
    if (!begun) begun = line === '';
    else if (line.startsWith(';;; ')) {
      all.push({ name: line.slice(4), forms: [], imports: '(ggg base)' });
    } else if (all.length) all.at(-1).forms.push(line);
  }
  for (const part of all) {
    const own = /^\(import (.*)\)$/.exec(part.forms[0] ?? '');
    if (own) { part.imports = own[1]; part.forms[0] = ''; }
    part.text = part.forms.join('\n');
  }
  return all;
}

// The forms of a text, each with where it begins and ends; a list has
// its parts. Nothing where its brackets don't match, which a part of
// the mistakes may be about.
const TOKEN = new RegExp(String.raw`\s+|;[^\n]*|"(?:[^"\\]|\\.)*"` +
                         String.raw`|#\\(?:[a-z]+|.)|[()\[\]]` +
                         String.raw`|[^\s()\[\]";]+`, 'g');
function read(text) {
  const open = [{ parts: [] }];
  for (const { 0: token, index } of text.matchAll(TOKEN)) {
    if (/^[\s;]/.test(token)) continue;
    if (token === '(' || token === '[') open.push({ from: index, parts: [] });
    else if (token === ')' || token === ']') {
      const list = open.pop();
      if (!open.length) return [];
      open.at(-1).parts.push({ ...list, to: index + 1 });
    } else {
      open.at(-1).parts.push({ from: index, to: index + token.length,
                               atom: token });
    }
  }
  return open.length === 1 ? open[0].parts : [];
}

// Where a value may stand in a function: each form of its body, and
// each part of a form but the first.
function* values(form) {
  for (const [i, part] of (form.parts ?? []).entries()) {
    if (i > 0) yield part;
    yield* values(part);
  }
}
function body({ parts: all = [] }) {
  if (!['func', 'impl', 'test'].includes(all[0]?.atom)) return [];
  let i = 1;
  while (all[i]?.atom && all[i].atom !== '->') i += 1;
  i += 1;
  if (all[i]?.atom === '->') i += 2;
  return all.slice(i);
}

// -- a build, with no file written: whether the program was taken
const path = 'out/naming/m.schwa';
function taken(module, { imports }, text) {
  const file = new TextEncoder().encode(
    `(module (out naming m)\n  (import ${imports}))\n${text}\n` +
    '(func (given) -> i32 0)\n(expose "m" given)\n');
  let made;
  const bytes = (at, n) => new Uint8Array(made.memory.buffer, at, n);
  const name = (at) => new TextDecoder().decode(bytes(
    at + 4, new Uint32Array(made.memory.buffer, at, 1)[0]).slice());
  const more = {
    host: { log() {} },
    file: {
      size: (at) => (name(at) === path ? file : library(name(at)))?.length
        ?? -1,
      read: (at, to, n) => {
        const from = name(at) === path ? file : library(name(at));
        bytes(to, n).set(from.subarray(0, n));
        return Math.min(n, from.length);
      },
      write: () => 0,
      put: (h, at, n) => n,
    },
  };
  made = nodeInstance(module, [path, 'out/naming/m.wasm', 'wasm'],
                      undefined, more);
  return made.main() === 0;
}
// the libraries, each read once
const kept = new Map();
function library(name) {
  if (!kept.has(name)) {
    kept.set(name, existsSync(name) ? readFileSync(name) : null);
  }
  return kept.get(name);
}

// -- one part: how many of its values were named, and one that made it
// be taken
function tried(module, part) {
  if (taken(module, part, part.text)) return { tried: 0 };
  let count = 0;
  const seen = new Set();
  for (const form of read(part.text)) {
    for (const own of body(form)) {
      for (const { from, to } of [own, ...values(own)]) {
        if (seen.has(from)) continue;
        seen.add(from);
        const value = part.text.slice(from, to);
        const types = /^-?[0-9]/.test(value) ? ['', 'i64 ', 'f32 ', 'f64 ']
          : [''];
        for (const type of types) {
          count += 1;
          const named = `(let ([zz ${type}${value}]) zz)`;
          if (taken(module, part, part.text.slice(0, from) + named +
                                  part.text.slice(to))) {
            return { tried: count, by: named };
          }
        }
      }
    }
  }
  return { tried: count };
}

if (!isMainThread) {
  const { module, all } = workerData;
  parentPort.on('message', (i) => {
    parentPort.postMessage({ i, ...tried(module, all[i]) });
  });
} else {
  const module = await WebAssembly.compile(readFileSync('out/schwac.wasm'));
  const all = parts();
  const said = [];
  let next = 0;
  const lanes = Math.min(all.length, availableParallelism());
  await Promise.all(Array.from({ length: lanes }, () => new Promise((done) => {
    const worker = new Worker(new URL(import.meta.url),
                              { workerData: { module, all } });
    const more = () => {
      if (next < all.length) worker.postMessage(next++);
      else worker.terminate().then(done);
    };
    worker.on('message', (one) => { said[one.i] = one; more(); });
    worker.on('error', (e) => { console.log(`FAIL ${e}`); process.exit(1); });
    more();
  })));
  const known = readFileSync('tests/naming.txt', 'utf8').split('\n')
    .filter((line) => line && !line.startsWith(';'));
  const breaks = said.filter(({ by }) => by);
  const names = breaks.map(({ i }) => all[i].name);
  const fresh = breaks.filter(({ i }) => !known.includes(all[i].name));
  const gone = known.filter((name) => !names.includes(name));
  for (const { i, by } of fresh.slice(0, 5)) {
    console.log(`FAIL "${all[i].name}" is refused, and taken with ${by}`);
  }
  for (const name of gone.slice(0, 5)) {
    console.log(`FAIL "${name}" no longer hangs on a name: tests/naming.txt ` +
                'is to have it no more');
  }
  if (process.argv[2] === 'list') console.log(names.join('\n'));
  if (fresh.length || gone.length) process.exit(1);
  const count = said.reduce((sum, one) => sum + one.tried, 0);
  console.log(`${count} values were named where they stand: it changes what ` +
              `is said of ${names.length} programs, all of them known`);
}
