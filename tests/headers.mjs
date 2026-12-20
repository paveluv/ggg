// Builds each part of tests/fixtures/headers.schwa, files whose headers
// are mistaken, with both compilers: the one in schwa, and the one that
// Chez runs. Both must say the same of each, and what they said is
// written to out/headers.txt, which tests/programs.sh holds to
// tests/fixtures/headers.txt. The builds are run side by side.
//
//   node tests/headers.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';

const parts = [];
let begun = false;
for (const line of readFileSync('tests/fixtures/headers.schwa', 'utf8')
       .split('\n')) {
  // the file's own head is ;;; too, and ends at the first empty line
  if (!begun) { begun = line === ''; continue; }
  if (line.startsWith(';;; ')) {
    parts.push({ name: line.slice(4), top: [], lib: null });
  } else if (line === ';; lib.schwa:') parts.at(-1).lib = [];
  else if (parts.length) (parts.at(-1).lib ?? parts.at(-1).top).push(line);
}
// the file ends with a line's end, which is no line of the last part
if (parts.at(-1)) {
  const last = parts.at(-1).lib ?? parts.at(-1).top;
  if (last.at(-1) === '') last.pop();
}

// Runs a program, and gives what it said and whether it failed.
function run(program, args) {
  return new Promise(done => {
    const child = spawn(program, args);
    let said = '';
    child.stdout.on('data', d => { said += d; });
    child.stderr.on('data', d => { said += d; });
    child.on('close', status => done({ status, said }));
  });
}

rmSync('out/headers', { recursive: true, force: true });
const results = await Promise.all(parts.map(async (part, i) => {
  const dir = `out/headers/h${i}`;
  const name = `(out headers h${i} top)`;
  const lib = `(out headers h${i} lib)`;
  const text = lines => lines.map(l => l.replaceAll('NAME', name)
                                  .replaceAll('LIB', lib))
                             .join('\n') + (lines.length ? '\n' : '');
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/top.schwa`, text(part.top));
  if (part.lib) writeFileSync(`${dir}/lib.schwa`, text(part.lib));
  // what is said is written with the names that the part wrote
  const said = ({ status, said }) => status === 0 ? 'taken'
    : said.trim().replace(/^Exception in schwa: /, '')
        .replaceAll(`${dir}/`, '').replaceAll(name, 'NAME')
        .replaceAll(lib, 'LIB');
  const [bySchwa, byChez] = await Promise.all([
    run(process.execPath, ['tools/run.mjs', 'out/schwac.wasm',
                           `${dir}/top.schwa`, `${dir}/top.wasm`]),
    run('scheme', ['--script', 'meta/build.ss', `${dir}/top.schwa`,
                   `headers-h${i}`])]);
  return { name: part.name, schwa: said(bySchwa), chez: said(byChez) };
}));

let failed = 0;
for (const { name, schwa, chez } of results) {
  if (schwa !== chez) {
    console.log(`FAIL the compilers say otherwise of ${name}:\n` +
                `  ${schwa}\n  ${chez}`);
    failed++;
  }
}
writeFileSync('out/headers.txt',
              results.map(r => `> ${r.name}\n${r.schwa}\n`).join(''));
writeFileSync('out/headers/count', String(results.length));
if (failed) process.exit(1);
