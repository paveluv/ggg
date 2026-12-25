// tools/sessions.mjs - holds the two compilers of a session to each
// other: the one in schwa and the one that Chez runs are sent a file's
// statements, one at a time, and must answer the same, a piece's bytes
// and a mistake's words alike.
//
//   node tools/sessions.mjs statements.schwa "(ggg base)" "(ggg math)"
//
// It says how many statements were answered the same, or the first that
// wasn't, with status 1. Nothing is run: a piece is compared, not made.
import { readFileSync } from 'node:fs';
import { chezSession, schwaSession, statementsOf } from './session.mjs';

const [file, ...libraries] = process.argv.slice(2);
if (!file) {
  console.error('usage: node tools/sessions.mjs statements.schwa ' +
                '"(library)" ...');
  process.exit(64);
}
const chez = chezSession(libraries);
const schwa = schwaSession(libraries);

// Chez's says "Exception in schwa: " where a mistake is, which is its
// own way of saying one.
const plain = (line) =>
  line.startsWith('error\t') ? line.replace(/Exception in schwa: /g, '')
                             : line;

// Where a function can run, and by what, is the compiler in schwa's
// alone to say (schwa/fits.schwa), and so is which pieces nothing needs
// any more, as Chez's keeps a session's for ever: those lines are no
// part of what the two are held to.
const common = (lines) => lines.filter(
  (line) => !/^(say\t(cpu|shader)-only: |forget\t)/.test(line));

// Says where two answers differ, and returns whether they do.
function differ(a, b, what) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [plain(a[i] ?? '(nothing)'), plain(b[i] ?? '(nothing)')];
    if (x === y) continue;
    console.log(`FAIL the session's compilers answer ${what} differently:`);
    for (const [who, line] of [['Chez\'s', x], ['schwa\'s', y]]) {
      const [kind, of, bytes] = line.split('\t');
      console.log(kind === 'piece'
        ? `  ${who}: a piece of ${of}, ${bytes.length / 2} bytes`
        : `  ${who}: ${line.slice(0, 300)}`);
    }
    return true;
  }
  return false;
}

let pieces = 0;
let failed = differ(await chez.begun, await schwa.begun, 'the libraries');
const statements = statementsOf(readFileSync(file, 'utf8'));
for (const text of statements) {
  if (failed) break;
  const [a, b] = [await chez.statement(text), await schwa.statement(text)];
  pieces += b.filter((line) => line.startsWith('piece\t')).length;
  failed = differ(a, common(b), text.replace(/^\s*;.*\n/gm, '').trim());
}
chez.end();
if (failed) process.exit(1);
console.log(`the session's two compilers answer ${statements.length} ` +
            `statements of ${file} the same, ${pieces} pieces among them`);
