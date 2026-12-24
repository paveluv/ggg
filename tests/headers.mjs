// Builds each part of tests/fixtures/headers.schwa, files whose headers
// are mistaken, or are read for a name that is not defined, with both
// compilers: the one in schwa, and the one that Chez runs. Both must say
// the same of each, and what they said is written to out/headers.txt,
// which tests/programs.sh holds to tests/fixtures/headers.txt. The
// builds are run side by side.
//
//   node tests/headers.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

const parts = [];
let begun = false;
for (const line of readFileSync('tests/fixtures/headers.schwa', 'utf8')
       .split('\n')) {
  // the file's own head is ;;; too, and ends at the first empty line
  if (!begun) { begun = line === ''; continue; }
  if (line.startsWith(';;; ')) {
    parts.push({ name: line.slice(4), files: [['top.schwa', []]] });
  } else if (/^;; [a-z]+\.schwa:$/.test(line)) {
    parts.at(-1).files.push([line.slice(3, -1), []]);
  } else if (parts.length) parts.at(-1).files.at(-1)[1].push(line);
}
// the file ends with a line's end, which is no line of the last part
if (parts.at(-1)) {
  const last = parts.at(-1).files.at(-1)[1];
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

// Writes 40 pairs of libraries of one layer, each of which imports both
// of the pair below: there are 2^40 ways from the top one, which exports
// sized, to the bottom.
function rungs(dir, here) {
  for (let i = 0; i < 40; i++) {
    for (const side of ['a', 'b']) {
      const below = i ? `(${here} a${i - 1}) (${here} b${i - 1})` : '';
      const top = i === 39 && side === 'a';
      writeFileSync(`${dir}/${side}${i}.schwa`,
        `(library (${here} ${side}${i}) (layer 2) (import ${below})` +
        (top ? ' (export sized))\n(func (sized) -> i32 1)\n' : ')\n'));
    }
  }
}

rmSync('out/headers', { recursive: true, force: true });
const results = await Promise.all(parts.map(async (part, i) => {
  const dir = `out/headers/h${i}`;
  const name = `(out headers h${i} top)`;
  const lib = `(out headers h${i} lib)`;
  const text = lines => lines.map(l => l.replaceAll('NAME', name)
                                  .replaceAll('LIB', lib)
                                  .replaceAll('HERE', `out headers h${i}`)
                                  .replaceAll('DEEP', '('.repeat(4000)))
                             .join('\n') + (lines.length ? '\n' : '');
  mkdirSync(dir, { recursive: true });
  for (const [file, lines] of part.files) {
    if (lines[0] === 'PIPE') spawnSync('mkfifo', [`${dir}/${file}`]);
    else if (lines[0] === 'RUNGS') rungs(dir, `out headers h${i}`);
    else writeFileSync(`${dir}/${file}`, text(lines));
  }
  // what is said is written with the names that the part wrote
  const said = ({ status, said }) => status === 0 ? 'taken'
    : said.trim().replace(/^Exception in schwa: /, '')
        .replaceAll(`${dir}/`, '').replaceAll(name, 'NAME')
        .replaceAll(lib, 'LIB').replaceAll(`out headers h${i}`, 'HERE');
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
