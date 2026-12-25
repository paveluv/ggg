// tests/judged.mjs - what the two compilers say of the programs of
// tests/mistakes.schwa, held to each other: out/mistakes.txt is what
// the compiler in schwa says (tests/mistakes.mjs), and
// out/mistakes-chez.txt what the one that Chez runs does
// (tests/mistakes.ss). It must be the same, but of the programs that
// tests/judged.txt lists: what is wrong in them is found by following
// what each way through a function shows (schwa/judge.schwa), which the
// compiler that Chez runs doesn't do. It takes those, and no others.
//
// That is safe to build with: the compiler that Chez runs builds the
// compiler in schwa, which then builds itself, and so judges its own
// source as it does all else.
import { readFileSync } from 'node:fs';

// What was said of each program, in the order they are in the file.
function said(path) {
  const all = [];
  for (const line of readFileSync(path, 'utf8').trimEnd().split('\n')) {
    if (line.startsWith('> ')) all.push({ name: line.slice(2), text: [] });
    else all.at(-1).text.push(line);
  }
  return all;
}

const ours = said('out/mistakes.txt');
const chez = said('out/mistakes-chez.txt');
const known = readFileSync('tests/judged.txt', 'utf8').split('\n')
  .filter((line) => line && !line.startsWith(';'));
let failed = 0;
const alone = [];
ours.forEach(({ name, text }, i) => {
  const theirs = chez[i]?.text ?? [];
  if (chez[i]?.name === name && theirs.join('\n') === text.join('\n')) return;
  if (theirs[0] === 'taken' && known.includes(name)) {
    alone.push(name);
    return;
  }
  failed += 1;
  if (failed > 5) return;
  console.log(`FAIL the compilers say otherwise of "${name}":`);
  console.log(`  ${text[0]}\n  ${theirs[0]}`);
});
for (const name of known.filter((name) => !alone.includes(name))) {
  failed += 1;
  console.log(`FAIL of "${name}" both compilers say the same: ` +
              'tests/judged.txt is to have it no more');
}
if (failed || chez.length !== ours.length) process.exit(1);
console.log(`of ${ours.length} programs, with a mistake each or none, both ` +
            'compilers say the same: the mistake,\nand its line; but for ' +
            `${alone.length} that the compiler in schwa alone judges`);
