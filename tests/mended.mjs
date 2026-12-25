// Imports libraries that have a mistake into a session, mends their
// files, and imports them again, as a programmer does at the prompt:
// what the first try set must be taken back. Both sessions are asked,
// the one of the compiler in schwa (out/repl.wasm) and Chez's, and must
// answer the same.
//
//   node tests/mended.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const dir = 'out/mended';
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const wrong = '(func (wrong [x nope]) -> i32 1)\n';
const library = (name, imports, exports, code) =>
  [name, `(library (out mended ${name}) (layer 5)\n` +
         `  (import (ggg base)${imports}) (export ${exports}))\n${code}`];
const start = library('start', '', 'started', `
(var count i32 0)
(func (started) -> i32 count)
(func (begin!) (set! count 9))
(start begin!)
`);
const given = library('given', '', 'half', `
(func (half [x i32]) -> i32 (/ x 2))
(expose "half" half)
`);
const hooks = library('hooks', '', 'size sized', `
(hook (size) -> i32 1)
(func (sized) -> i32 (size))
`);
const filler = library('filler', ' (out mended hooks)', 'filled', `
(impl (size) -> i32 5)
(func (filled) -> i32 7)
`);
// one that has a mistake, beside a library that was imported by it, and
// is right: what that one set stays
const over = library('over', ' (out mended under)', 'over', `
(impl (depth) -> i32 (nope))
(alias a nope)
(func (over) -> i32 3)
`);
const under = library('under', '', 'depth deep', `
(hook (depth) -> i32 2)
(func (deep) -> i32 (depth))
(expose "deep" deep)
`);

// what is written before a statement, the statement, and its answer
const steps = [
  [[start, wrong], '(import (out mended start))', /start.schwa:8: nope is not/],
  [[start], '(import (out mended start))', /^imported/],
  [[], '(started)', /^9$/],
  // it is given to the host once, and by the one that is right
  [[given, wrong], '(import (out mended given))', /given.schwa:6: nope is not/],
  [[given], '(import (out mended given))', /^imported/],
  [[], '(half 8)', /^4$/],
  [[hooks], '(import (out mended hooks))', /^imported/],
  [[], '(sized)', /^1$/],
  [[filler, wrong], '(import (out mended filler))', /:6: nope is not/],
  // the hook has the body that it had
  [[], '(sized)', /^1$/],
  [[], '(filled)', /^filled is not defined: \(out mended filler\) exports it/],
  [[filler], '(import (out mended filler))', /^imported/],
  [[], '(sized)', /^5$/],
  [[], '(filled)', /^7$/],
  [[under], '(+ 1 1)', /^2$/],
  [[over], '(import (out mended over))', /over.schwa:5: nope is not a type/],
  [[], '(import (out mended under))', /^imported/],
  [[], '(deep)', /^2$/],
];

// Runs the steps in a session, and returns what it answers to each.
async function answers(args) {
  const child = spawn(process.execPath, ['tools/repl.mjs', ...args]);
  let said = '';
  let heard = () => {};
  const hear = d => { said += d; heard(); };
  child.stdout.on('data', hear);
  child.stderr.on('data', hear);
  child.on('close', () => { said += '\n(the session ended)\n'; heard(); });
  const all = [];
  for (const [i, [files, form]] of steps.entries()) {
    if (files.length) {
      const [[name, text], more = ''] = files;
      writeFileSync(`${dir}/${name}.schwa`, text + more);
    }
    // a number after it, which says that the statement is answered
    const mark = String(70000 + i);
    child.stdin.write(`${form}\n${mark}\n`);
    await new Promise(done => {
      heard = () => {
        if (said.includes(`\n${mark}\n`) || said.includes('(the session'))
          done();
      };
      heard();
    });
    const from = said.indexOf(`> ${form}\n`) + form.length + 3;
    all.push(said.slice(from, said.indexOf(`> ${mark}\n`)).trim());
    said = said.slice(said.indexOf(`\n${mark}\n`) + mark.length + 1);
  }
  child.stdin.end();
  return all;
}

let failed = 0;
for (const args of [[], ['--chez']]) {
  const got = await answers(args);
  for (const [i, [, form, want]] of steps.entries()) {
    if (!want.test(got[i])) {
      console.log(`FAIL a session${args.length ? ' of Chez\'s' : ''}, step ` +
                  `${i + 1}, ${form}: ${got[i]}`);
      failed++;
    }
  }
}
if (failed) process.exit(1);
console.log(`and a library that is mended can be imported again: \
${steps.length} statements in both sessions`);
