// tests/checked.mjs - holds the compiler in schwa to a build of itself
// that looks before it reads. The getters of its forms read a field of
// whatever they are given, and ask nothing: (form-car x) of an x that
// is no pair is whatever a pair has there (schwa/forms.schwa). In a
// compiler built with forms-checked 1 each looks at the kind first,
// and traps on another. This builds that compiler and gives it what
// the suite gave the other (./build test runs this after
// tests/programs.sh and tests/compile.sh):
//
// - every file of tests/compile/, every program of the tree, and the
//   compiler's own two programs: it must say what the other says, and
//   write the same module, to the byte;
// - the programs of tests/mistakes.schwa, a mistake in each or none
//   (out/mistakes/, which tests/mistakes.mjs left): the same words;
// - and files of tests/compile/ with one form mangled in each, a part
//   dropped or doubled, two that changed places, a name where a list
//   was: of each it must say a mistake or write a module, and stop at
//   none. They are the same ones each time, made of the files as they
//   are.
//
// So no getter is given a form of another kind by anything here; and
// one that is, when the compiler is changed, traps here and says
// where.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync,
         copyFileSync, symlinkSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';

const fail = (text) => { console.log('FAIL ' + text); process.exit(1); };

// -- the compiler that looks: its source with one word changed, beside
// the libraries and schwa's own macros as they are
const dir = 'out/checked';
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir + '/schwa', { recursive: true });
for (const f of readdirSync('schwa')) {
  copyFileSync('schwa/' + f, `${dir}/schwa/${f}`);
}
const forms = readFileSync('schwa/forms.schwa', 'utf8');
const word = '(const forms-checked 0)';
if (forms.split(word).length !== 2) {
  fail(`schwa/forms.schwa doesn't say ${word} once`);
}
writeFileSync(`${dir}/schwa/forms.schwa`,
              forms.replace(word, '(const forms-checked 1)'));
symlinkSync(resolve('ggg'), dir + '/ggg');
symlinkSync(resolve('meta'), dir + '/meta');
const plain = resolve('out/schwac.wasm');
const looks = resolve(dir + '/schwac.wasm');
const made = spawnSync(process.execPath,
                       [resolve('tools/run.mjs'), plain,
                        'schwa/schwac.schwa', 'schwac.wasm'],
                       { cwd: dir, encoding: 'utf8' });
if (made.status !== 0) {
  fail('the compiler that looks at its forms\' kinds is not built:\n' +
       (made.stdout + made.stderr).trim());
}

// -- running a compiler on a file: what it said, with its own name and
// the name of what it wrote left out, and how it ended
const run = (wasm, file, out, ...more) => new Promise((done) => {
  const child = spawn(process.execPath,
                      ['tools/run.mjs', wasm, file, out, ...more]);
  let said = '';
  child.stdout.on('data', (d) => { said += d; });
  child.stderr.on('data', (d) => { said += d; });
  child.on('close', (status) => done({
    status,
    said: said.trim().split(wasm).join('the compiler')
      .split(out).join('the module'),
  }));
});
// so many at once
async function each(jobs, work) {
  let next = 0;
  const lane = async () => {
    while (next < jobs.length) await work(jobs[next++]);
  };
  await Promise.all(Array.from(
    { length: Math.min(12, availableParallelism()) }, lane));
}
const same = (a, b) => existsSync(a) === existsSync(b) &&
  (!existsSync(a) || readFileSync(a).equals(readFileSync(b)));

// -- what the suite builds
const modules = (where) => readdirSync(where)
  .filter((f) => f.endsWith('.schwa')).map((f) => `${where}/${f}`)
  .filter((f) => /^\(module /m.test(readFileSync(f, 'utf8')));
const programs = [...modules('tests/compile'), ...modules('apps'),
                  ...modules('games'), ...modules('tests'),
                  'schwa/schwac.schwa', 'schwa/repl.schwa'];
await each(programs.map((file, k) => ({ file, k })), async ({ file, k }) => {
  const a = `${dir}/plain-${k}.wasm`, b = `${dir}/looks-${k}.wasm`;
  const [p, l] = await Promise.all([
    run(plain, file, a, 'wgsl+spirv'), run(looks, file, b, 'wgsl+spirv')]);
  if (l.status === 70 && p.status !== 70) {
    fail(`building ${file}, a getter of the compiler's forms is given ` +
         `another kind than it reads:\n${l.said}`);
  }
  if (p.status !== l.status || p.said !== l.said || !same(a, b)) {
    fail(`${file} is built otherwise by the compiler that looks at its ` +
         `forms' kinds:\n${p.said}\n${l.said}`);
  }
});

// -- the mistakes
const count = Number(readFileSync('out/mistakes/count', 'utf8'));
const parts = Array.from({ length: count }, (_, i) => i);
await each(parts, async (i) => {
  const file = `out/mistakes/m${i}.schwa`;
  const [p, l] = await Promise.all([
    run(plain, file, `${dir}/m-plain-${i}.wasm`),
    run(looks, file, `${dir}/m-looks-${i}.wasm`)]);
  if (p.status !== l.status || p.said !== l.said) {
    fail(`of ${file} the compiler that looks at its forms' kinds says ` +
         `otherwise:\n${p.said}\n${l.said}`);
  }
});

// -- forms that are wrong in shape. A file is read as lists of its
// words, one of them is mangled, and it is written again.
function read(text) {
  let i = 0;
  const list = () => {
    const kids = [];
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (i >= text.length) return kids;
      const c = text[i];
      if (c === ';') {
        while (i < text.length && text[i] !== '\n') i++;
      } else if (c === ')' || c === ']') {
        i++;
        return kids;
      } else if (c === '(' || c === '[') {
        i++;
        kids.push({ open: c, kids: list() });
      } else if (c === '"') {
        let j = i + 1;
        while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
        kids.push(text.slice(i, j + 1));
        i = j + 1;
      } else {
        let j = c === '#' && text[i + 1] === '\\' ? i + 3 : i;
        while (j < text.length && !/[\s()[\]]/.test(text[j])) j++;
        kids.push(text.slice(i, j));
        i = j;
      }
    }
  };
  return list();
}
const write = (n) => typeof n === 'string' ? n
  : n.open + n.kids.map(write).join(' ') + (n.open === '(' ? ')' : ']');
const lists = (n, out) => {
  if (typeof n === 'string') return;
  out.push(n);
  n.kids.forEach((k) => lists(k, out));
};
// the same numbers each time
let seed = 1;
const below = (n) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
};
function mangle(tops) {
  const all = [];
  tops.slice(1).forEach((f) => lists(f, all));
  for (;;) {
    const l = all[below(all.length)];
    if (l.kids.length === 0) continue;
    const k = below(l.kids.length), how = below(7), kid = l.kids[k];
    if (how === 0) {
      l.kids.splice(k, 1);
    } else if (how === 1) {
      l.kids[k] = { open: '(', kids: [] };
    } else if (how === 2 && typeof kid !== 'string') {
      l.kids[k] = 'x';
    } else if (how === 3 && typeof kid === 'string') {
      l.kids[k] = { open: '(', kids: [kid] };
    } else if (how === 4) {
      l.kids.splice(k, 0, kid);
    } else if (how === 5) {
      l.kids[k] = '7';
    } else if (how === 6 && l.kids.length > 1) {
      const j = (k + 1) % l.kids.length;
      [l.kids[k], l.kids[j]] = [l.kids[j], l.kids[k]];
    } else {
      continue;
    }
    return;
  }
}
// a file that imports its neighbours would have to be beside them
const bases = modules('tests/compile')
  .filter((f) => readFileSync(f, 'utf8')
    .split('(tests compile ').length === 2);
const mangled = [];
for (let k = 0; k < 240; k++) {
  const tops = read(readFileSync(bases[below(bases.length)], 'utf8'));
  mangle(tops);
  tops[0].kids[1] = { open: '(', kids: ['out', 'checked', `g${k}`] };
  const file = `${dir}/g${k}.schwa`;
  writeFileSync(file, tops.map(write).join('\n') + '\n');
  mangled.push(file);
}
let refused = 0;
await each(mangled, async (file) => {
  const l = await run(looks, file, file.replace('.schwa', '.wasm'));
  // a mistake is said with the file it is in, and the status is 1
  if (l.status === 0) return;
  if (l.status === 1 && l.said.startsWith(file + ':')) {
    refused++;
    return;
  }
  fail(`of ${file}, a form of which is wrong in shape, the compiler ` +
       `says no mistake, and stops:\n${l.said}`);
});

console.log(`a compiler whose forms' getters look at the kind before ` +
            `they read says what the compiler says, which doesn't look: ` +
            `of ${programs.length} programs, the same modules; of ` +
            `${count} with a mistake or none, the same words; and of ` +
            `${mangled.length} with a form mangled it stops at none, ` +
            `${refused} of them refused`);
