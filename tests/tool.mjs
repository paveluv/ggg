// Compare the read-only tool with real file builds in a disposable project.
// Every request starts a fresh process. Only the control gets an output path.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The query executable itself must lack file mutation capabilities.
const wasm = new WebAssembly.Module(readFileSync('out/schwa-tool.wasm'));
for (const { module, name } of WebAssembly.Module.imports(wasm)) {
  if (module === 'file') {
    assert.ok(['size', 'read', 'list'].includes(name),
              'unexpected file.' + name);
  }
}

const root = process.cwd();
const cwd = mkdtempSync(join(tmpdir(), 'schwa-tool-check-'));
const save = (file, text) => writeFileSync(join(cwd, file), text);
const tool = resolve('tools/schwa-tool.mjs');
const build = [resolve('tools/run.mjs'), resolve('out/schwac.wasm')];

function run(args) {
  const r = spawnSync(process.execPath, args,
                      { cwd, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  assert.equal(r.signal, null, r.stderr);
  return r;
}

// Detect removal, creation, overwriting and even restoring the same bytes.
function snapshot() {
  const names = ['.', ...readdirSync(cwd, { recursive: true })];
  return names.sort().map(name => {
    const path = join(cwd, name);
    const { ino, ctimeNs, mode } = statSync(path, { bigint: true });
    return [name, ino, ctimeNs, mode];
  });
}

function query(...args) {
  const before = snapshot();
  const r = run([tool, 'check', ...args, '--jsonl']);
  assert.deepEqual(snapshot(), before, 'the query changed the project');
  return r;
}

let requests = 0;
function compare(file, status, targets = [], libs = []) {
  const args = [...targets, ...libs.flatMap(lib => ['--lib', lib]),
                '--lib', root];
  const control = run([...build, file, 'control.wasm', ...args]);
  const human = (control.stdout + control.stderr).trim();
  assert.equal(control.status, status, file + '\n' + human);
  const r = query(file, ...args);
  const why = [file, ...args, human, r.stdout, r.stderr].join('\n');
  assert.equal(r.status, status, why);
  const rows = r.stdout.trimEnd().split('\n').map(s => JSON.parse(s));
  for (const row of rows) assert.equal(row.v, 1, why);
  const summary = rows.pop();
  assert.equal(summary.kind, 'summary', why);
  assert.equal(summary.success, status === 0, why);
  assert.equal(summary.errors, rows.length, why);
  assert.equal(rows.length > 0, status === 1, why);
  assert.equal(summary.truncated, human.includes('stops at 20 mistakes'), why);
  assert.deepEqual(summary.targets,
    [...new Set(['wasm', ...targets.flatMap(t => t.split('+'))])],
    why);
  const path = resolve(cwd, file);
  const revision = createHash('sha256').update(readFileSync(path))
    .digest('hex');
  assert.equal(summary.sources.find(s => resolve(cwd, s.file) === path)
    ?.revision, revision, why);
  for (const d of rows) {
    assert.equal(d.kind, 'diagnostic', why);
    assert.equal(d.severity, 'error', why);
    assert.ok(d.code && d.message, why);
    assert.ok(Array.isArray(d.related) && Array.isArray(d.edits), why);
    const [start, end] = d.range;
    assert.ok(Number.isInteger(start) && Number.isInteger(end), why);
    assert.ok(0 <= start && start <= end, why);
    if (d.file) {
      assert.ok(end <= statSync(resolve(cwd, d.file)).size, why);
    }
  }
  if (status === 1) {
    // Compare the actual diagnostic titles and their ordering, independent
    // of the expansion context printed on following indented lines.
    const lines = human.split('\n').filter(s =>
      !s.startsWith(' ') && !s.startsWith('the build stops at '));
    assert.equal(rows.length, lines.length, why);
    rows.forEach((d, i) => {
      const line = lines[i];
      const match = /^(.+\.schwa):(\d+): (.*)$/.exec(line);
      if (match) {
        assert.equal(resolve(cwd, d.file), resolve(cwd, match[1]), why);
        assert.equal(d.line, Number(match[2]), why);
      }
      assert.equal(d.message.split('\n')[0], match ? match[3] : line, why);
    });
  }
  requests++;
  return rows;
}

const main = '(func (main) -> i32 1)\n(expose "main" main)';
function sample(body, status, targets, libs, header = '') {
  save('sample.schwa', `(module (sample) ${header})\r\n${body}\r\n`);
  return compare('sample.schwa', status, targets, libs);
}

try {
  for (const name of ['--jsonl', '--lib', 'wgsl+spirv', 'sample.wasm']) {
    save(name, 'never remove this');
  }
  // An output path is a usage error, even if the file already exists.
  save('sample.schwa', '(module (sample))\n' + main);
  assert.equal(query('sample.schwa', 'sample.wasm').status, 2);

  for (const file of readdirSync('tests/compile').sort()) {
    if (file.endsWith('.schwa')) compare(resolve('tests/compile', file), 0);
  }
  compare(resolve('tests/shade.schwa'), 0, ['wgsl+spirv+msl']);
  sample(main, 0);
  sample('(func (incomplete)', 1);
  sample(main, 0, ['names+places', 'wasm+checks', 'names']);
  sample(main + '\n(func (guard) (static-when (built-for? checks) (oops)))',
         1, ['checks']);
  sample('(func (nothing))', 1);
  sample(main + '\n(func (unused) -> i32 missing)', 1);
  const excluded = main + `
(func (only-on-gpu)
  (static-assert (built-for? wgsl) "only on GPU")
  (missing))`;
  sample(excluded, 0);
  sample(excluded, 1, ['wgsl']);

  // The same reachable shader is valid on the CPU but reads a global,
  // which the shader writer refuses.
  const shader = main + `
(var level i32 0)
(func (cell [x i32] [y i32]) (drop (+ level x)))
(shader counted cell)`;
  sample(shader, 0);
  sample(shader, 1, ['wgsl']);
  const either = main + `
(func (unused)
  (static-when (and (built-for? wgsl) (built-for? spirv)) (missing)))`;
  sample(either, 0, ['wgsl']);
  sample(either, 0, ['spirv']);
  sample(either, 1, ['wgsl+spirv']);
  sample(either, 1, ['wgsl', 'spirv']);

  // The first matching root wins.
  for (const [folder, body] of [['one', '1'], ['two', 'missing']]) {
    mkdirSync(join(cwd, folder));
    save(folder + '/vendor.schwa', `(library (vendor)
  (layer 1) (export value))
(func (value) -> i32 ${body})`);
  }
  const imported = main.replace('i32 1', 'i32 (value)');
  sample(imported, 0, [], ['one', 'two'], '(import (vendor))');
  sample(imported, 1, [], ['two', 'one'], '(import (vendor))');

  save('helper.schwa', `(library (helper) (layer 1) (uninterruptible)
  (export step))
(func inline (step [n i32]) -> i32
  (forever (inc! n) (when (> n 100) (return n))))`);
  const [loop] = sample(main.replace('i32 1', 'i32 (step 1)'), 1,
                        [], [], '(import (helper))');
  const top = readFileSync(join(cwd, 'sample.schwa'));
  assert.equal(top.subarray(...loop.range).toString(), '(step 1)');
  assert.equal(loop.expansion[0].definition.file, 'helper.schwa');

  // UTF-8 offsets through CRLF and repeated occurrences of the same name.
  const calls = ';; déjà 🐦\r\n(func (main) -> i32\r\n' +
    '  (if 1 (let ([x 1]) x) x))\r\n(expose "main" main)';
  const [unbound] = sample(calls, 1);
  const bytes = readFileSync(join(cwd, 'sample.schwa'));
  const at = bytes.lastIndexOf('x))');
  assert.deepEqual(unbound.range, [at, at + 1]);

  const macro = '(macro (wrong) (missing))\n' +
    main.replace('i32 1', 'i32 (wrong)');
  const [expanded] = sample(macro, 1);
  const source = readFileSync(join(cwd, 'sample.schwa'));
  const call = source.lastIndexOf('(wrong)');
  assert.deepEqual(expanded.range, [call, call + 7]);
  const start = source.indexOf('(macro');
  const definition = [start, source.indexOf('\n', start)];
  assert.deepEqual(expanded.expansion.at(-1).call.range, expanded.range);
  assert.deepEqual(expanded.expansion.at(-1).definition.range, definition);
  assert.deepEqual(expanded.related.at(-1).range, definition);

  for (const f of ['several', 'cascade']) {
    compare(resolve('tests/fixtures/' + f + '.schwa'), 1);
  }
  const many = Array.from({ length: 25 }, (_, i) =>
    `(func (f${i} [x i32]) -> i32 (+ x 0.5))`).join('\n');
  assert.equal(sample(main + '\n' + many, 1).length, 20);
  console.log(`${requests} read-only queries match file builds`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
