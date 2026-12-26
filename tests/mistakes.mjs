// Builds each part of tests/mistakes.schwa as a module with the
// compiler in schwa, and writes what it said of each, out/mistakes.txt:
// the mistake, with its line, or "taken" where it found none. The
// parts are left as files, out/mistakes/mN.schwa, which
// tests/mistakes.ss then builds with the compiler that Chez runs.
// tests/programs.sh holds both to tests/mistakes.txt.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

mkdirSync('out/mistakes', { recursive: true });
const parts = [];
for (const line of readFileSync('tests/mistakes.schwa', 'utf8')
       .split('\n')) {
  // the file's own head is ;;; too, and ends at the first empty line
  if (line.startsWith(';;; ') && parts.length === 0 && !parts.begun) {
    continue;
  }
  if (line === '' && !parts.begun) { parts.begun = true; continue; }
  if (line.startsWith(';;; ')) parts.push({ name: line.slice(4), forms: [] });
  else if (parts.length) parts.at(-1).forms.push(line);
}
let said = '';
parts.forEach((part, i) => {
  const path = `out/mistakes/m${i}.schwa`;
  // Move an initial import or checked clause to the module header
  // and leave a blank line so line numbers stay the same.
  const forms = [...part.forms];
  let imports = '(import (ggg base))';
  if (forms[0]?.startsWith('(import ') || forms[0] === '(checked)') {
    imports = forms[0];
    forms[0] = '';
  }
  writeFileSync(path, `(module (out mistakes m${i})\n` +
                `  ${imports})\n` +
                `${forms.join('\n')}\n` +
                // a module gives its host something
                `(func (given) -> i32 0)\n(expose "m${i}" given)\n`);
  const ran = spawnSync(process.execPath,
                        ['tools/run.mjs', 'out/schwac.wasm', path,
                         `out/mistakes/m${i}.wasm`],
                        { encoding: 'utf8' });
  const text = ran.status === 0 ? 'taken'
    : (ran.stdout + ran.stderr).trim().split(path + ':').join('line ');
  said += `> ${part.name}\n${text}\n`;
});
writeFileSync('out/mistakes.txt', said);
writeFileSync('out/mistakes/count', String(parts.length));
