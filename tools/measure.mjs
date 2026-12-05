// tools/measure.mjs - what a change to the language is weighed by, the
// same way each time (./build measure builds everything first):
//
//   node tools/measure.mjs                 says the numbers
//   node tools/measure.mjs --keep ring1    and keeps them, by a name
//   node tools/measure.mjs --against ring1 and says what is other than
//                                          in those that were kept
//
// The numbers:
//   - the compiler's bytes (out/schwac.wasm), and how long it takes to
//     build itself: seven runs, the least and the middle of them. The
//     machine is to be doing nothing else; how busy it was is said;
//   - each app's and game's module: its bytes, its shaders' in WGSL,
//     and their bytes in SPIR-V (out/spirv/, by ./build spirv);
//   - of every module a few letters that its bytes always give (of
//     their SHA-256), so that one that is the same module as before is
//     seen to be.
//
// What the apps draw is not looked at here: the suite does that.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync,
} from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? null : args[at + 1];
};
const keep = option('--keep');
const against = option('--against');

// A module's bytes: how many, what they give, and a section's bytes.
function weighed(path, section) {
  if (!existsSync(path)) return null;
  const bytes = readFileSync(path);
  const found = { bytes: bytes.length,
                  gives: createHash('sha256').update(bytes).digest('hex')
                    .slice(0, 12) };
  if (section) {
    const [part] = WebAssembly.Module.customSections(
      new WebAssembly.Module(bytes), section);
    found[section] = part ? part.byteLength : 0;
  }
  return found;
}

// How long the compiler takes to build itself, in thousandths of a
// second: each of seven runs, least first.
function built() {
  mkdirSync('out/measures', { recursive: true });
  const took = [];
  for (let run = 0; run < 7; run++) {
    const from = process.hrtime.bigint();
    const ran = spawnSync(process.execPath, [
      'tools/run.mjs', 'out/schwac.wasm', 'schwa/schwac.schwa',
      'out/measures/self.wasm']);
    if (ran.status !== 0) {
      console.error(`the compiler didn't build itself:\n${ran.stderr}`);
      process.exit(1);
    }
    took.push(Number(process.hrtime.bigint() - from) / 1e6);
  }
  return took.sort((a, b) => a - b).map((ms) => Math.round(ms));
}

const tops = ['apps', 'games'].flatMap((dir) =>
  readdirSync(dir).filter((file) => file.endsWith('.schwa'))
    .map((file) => basename(file, '.schwa'))).sort();

const now = {
  busy: loadavg()[0],
  compiler: weighed('out/schwac.wasm'),
  builds: built(),
  modules: {},
};
if (!now.compiler) {
  console.error('there is no out/schwac.wasm: ./build measure builds it');
  process.exit(1);
}
for (const top of tops) {
  const module = weighed(`out/${top}.wasm`, 'wgsl');
  if (!module) continue;
  const other = weighed(`out/spirv/${top}.wasm`, 'spirv');
  now.modules[top] = { ...module, spirv: other ? other.spirv : null };
}

const sum = (found, what) => Object.values(found.modules)
  .reduce((all, module) => all + (module[what] ?? 0), 0);
const sums = (found) => ({
  bytes: sum(found, 'bytes'), wgsl: sum(found, 'wgsl'),
  spirv: sum(found, 'spirv'),
});

const then = against &&
  JSON.parse(readFileSync(`out/measures/${against}.json`, 'utf8'));
// A number, and how it is other than it was, if it is.
const said = (n, was) =>
  was == null || was === n ? `${n}` :
    `${n} (${n > was ? '+' : ''}${n - was})`;

// a build is one thread's work: a quarter of the machine's threads at
// work beside it is where its time begins to tell of them
const tooBusy = now.busy > availableParallelism() / 4;
console.log(`the machine: ${now.busy.toFixed(2)} of its ` +
            `${availableParallelism()} threads busy` +
            (tooBusy ? ', which is too busy to time a build by' : ''));
console.log(`the compiler: ${said(now.compiler.bytes,
                                  then?.compiler.bytes)} bytes`);
console.log(`it builds itself in ${said(now.builds[0], then?.builds[0])}` +
            ` thousandths of a second at the least of seven runs, ` +
            `${said(now.builds[3], then?.builds[3])} at the middle`);
for (const [name, module] of Object.entries(now.modules)) {
  const was = then?.modules[name];
  const same = was && was.gives === module.gives ? ', the same module' : '';
  console.log(`${name}: ${said(module.bytes, was?.bytes)} bytes, its ` +
              `shaders ${said(module.wgsl, was?.wgsl)} in WGSL` +
              (module.spirv == null ? '' :
                ` and ${said(module.spirv, was?.spirv)} in SPIR-V`) + same);
}
const all = sums(now);
const were = then && sums(then);
console.log(`all ${Object.keys(now.modules).length}: ` +
            `${said(all.bytes, were?.bytes)} bytes, their shaders ` +
            `${said(all.wgsl, were?.wgsl)} in WGSL and ` +
            `${said(all.spirv, were?.spirv)} in SPIR-V`);

if (keep) {
  writeFileSync(`out/measures/${keep}.json`, JSON.stringify(now, null, 1));
  console.log(`kept as out/measures/${keep}.json`);
}
