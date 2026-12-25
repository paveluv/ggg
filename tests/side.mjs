// tests/side.mjs - apps side by side, each in a session of its own below
// the first, as a desktop's core has them (desktop/core.schwa), under
// Node: each session is given the shaders of its app's module, and
// none of the other's, whichever was loaded first. They differ from
// the module's only in numbers: of each shader, and of a paint's place
// in the table. And a hook that a paint calls has in each session's
// shader the body that the session's code calls: its own, or the
// nearest one above it.
//
//   node tests/side.mjs out/core.wasm
//
// It compares with out/sand.wasm, out/starlings.wasm, out/widgets.wasm
// and out/tailwind.wasm, each built with its shaders in WGSL.
import { readFileSync } from 'node:fs';
import { schwaSession } from '../tools/session.mjs';

const [core = 'out/core.wasm'] = process.argv.slice(2);
const WGSL = 1;                         // as ggg/gpu.schwa numbers it

const fail = (why) => {
  console.log(`FAIL apps side by side: ${why}`);
  process.exit(1);
};

// A text of shaders, by each one's name.
function split(text) {
  const out = {};
  for (const part of text.split(/(?=^\/\/! shader )/m)) {
    const m = /^\/\/! shader \d+ (\S+)/.exec(part);
    if (m) out[m[1]] = part;
  }
  return out;
}

const plain = (text) => text.replace(/^\/\/! shader \d+/gm, '//! shader N')
  .replace(/^case \d+:/gm, 'case K:');

// A core, and what each session has been given of shaders, as a host
// keeps them: by the session, by the shader's name.
function aCore() {
  const c = schwaSession(['(ggg base)'], core, WGSL);
  const had = {};
  let to = ['0'];
  const take = (lines) => {
    for (const line of lines) {
      const [kind, a, b] = line.split('\t');
      if (kind === 'to') to = a.split(' ');
      else if (kind === 'error') fail(line);
      else if (kind === 'shader') {
        const text = Buffer.from(b, 'hex').toString();
        for (const s of to) Object.assign(had[s] ??= {}, split(text));
      }
    }
    return lines;
  };
  return { c, had, take };
}

// Two apps, each loaded by a session of its own below the first.
async function side(one, two) {
  const { c, had, take } = aCore();
  take(await c.begun);
  for (const [n, app] of [[1, one], [2, two]]) {
    if (n > 1) take(await c.use(0));
    take(await c.child(''));
    take(await c.load(`(${app})`));
  }
  if (Object.keys(had['0'] ?? {}).length) {
    fail(`the first session, which loaded neither, is given shaders`);
  }
  let shaders = 0;
  for (const [n, app] of [['1', one], ['2', two]]) {
    const name = app.split(' ')[1];
    const module = new WebAssembly.Module(readFileSync(`out/${name}.wasm`));
    const its = split(new TextDecoder().decode(
      WebAssembly.Module.customSections(module, 'wgsl')[0]));
    const mine = had[n] ?? {};
    for (const s of new Set([...Object.keys(its), ...Object.keys(mine)])) {
      if (!(s in mine)) fail(`${name} beside another is not given ${s}`);
      if (!(s in its)) fail(`${name} is given ${s}, which isn't its own`);
      if (plain(mine[s]) !== plain(its[s])) {
        fail(`${name}'s ${s} is not its module's`);
      }
      shaders++;
    }
  }
  return shaders;
}

let shaders = 0;
shaders += await side('apps sand', 'apps starlings');
shaders += await side('apps widgets', 'games tailwind');
shaders += await side('games tailwind', 'apps widgets');

// a paint that calls a hook, whose body the first session gives, and
// then the second its own
{
  const { c, had, take } = aCore();
  const body = (s) => /\/\/ tint\nfn [^\n]*\nlet t1 = p0 \* ([0-9.]+);/
    .exec(Object.values(had[s] ?? {}).join(''))?.[1];
  const expect = (wanted, when) => {
    const got = ['0', '1', '2'].map(body).join(' ');
    if (got !== wanted) {
      fail(`the paint's hook ${when} is ${got} in the sessions, not ${wanted}`);
    }
  };
  take(await c.begun);
  take(await c.statement('(import (ggg gfx))'));
  take(await c.statement('(hook (tint [x f32]) -> f32)'));
  take(await c.statement('(impl (tint [x f32]) -> f32 (* x 0.5))'));
  take(await c.statement('(func (red [at f32x2] [with f32x4]) -> f32x4 '
                         + '(f32x4 (tint 1.0) 0.0 0.0 1.0))'));
  take(await c.statement('(func (red-paint) -> i32 (function paint-of red))'));
  take(await c.child(''));
  take(await c.statement('(impl (tint [x f32]) -> f32 (* x 0.25))'));
  take(await c.use(0));
  take(await c.child(''));
  expect('0.5 0.25 0.5', 'at first');
  take(await c.use(0));
  take(await c.statement('(impl (tint [x f32]) -> f32 (* x 0.75))'));
  expect('0.75 0.25 0.75', 'given another body in the first');
}

// a statement that is refused for its memory, once the shaders of the
// session and of one below it are written again: neither is given any,
// and both are, with the next statement that changes them so
{
  const { c, had, take } = aCore();
  const gray = (s) => /\/\/ dim\nfn [^\n]*\nlet t1 = p0 \* ([0-9.]+);/
    .exec(Object.values(had[s] ?? {}).join(''))?.[1];
  const expect = (wanted, when) => {
    const got = ['0', '1'].map(gray).join(' ');
    if (got !== wanted) {
      fail(`what a paint calls ${when} is ${got} in the sessions, `
           + `not ${wanted}`);
    }
  };
  const refused = async (text) => {
    // the pieces to forget, if there are any, are said whatever comes
    const lines = (await c.statement(text))
      .filter((line) => !line.startsWith('forget'));
    if (lines.length !== 1 || !/^error\t.*has 256 for that/.test(lines[0])) {
      fail(`${text} is not refused for its memory alone: ${lines[0]}`);
    }
  };
  const dim = (by) => `(func (dim [x f32]) -> f32 (* x ${by}))`;
  const paint = (name) => `(func (${name} [at f32x2] [with f32x4]) -> f32x4 `
    + '(f32x4 (dim 1.0) 0.0 0.0 1.0))';
  take(await c.begun);
  take(await c.statement('(import (ggg gfx))'));
  take(await c.statement('(buffer vast i32 5000000)'));
  take(await c.statement(dim(0.5)));
  take(await c.statement(paint('red')));
  take(await c.statement('(func (red-paint) -> i32 (function paint-of red))'));
  take(await c.child(''));
  take(await c.statement(paint('rose')));
  await refused('(begin (drop (function paint-of rose)) (i32 vast))');
  expect('0.5 0.5', 'at first');
  if (/\/\/ rose\n/.test(Object.values(had['1']).join(''))) {
    fail('a paint is in a shader before a statement took its value');
  }
  take(await c.statement('(begin (drop (function paint-of rose)) 1)'));
  if (!/\/\/ rose\n/.test(Object.values(had['1']).join(''))) {
    fail('a paint that a refused statement drew with is not in the shader');
  }
  take(await c.use(0));
  await refused(`(begin ${dim(0.25)} (var from i32 (i32 vast)))`);
  take(await c.statement('(+ 1 2)'));
  expect('0.5 0.5', 'after it was defined again in vain');
  take(await c.statement(dim(0.25)));
  expect('0.25 0.25', 'defined again');
}

console.log(`apps side by side are each given the shaders of their modules, `
            + `${shaders} in three pairs, and a paint's hook the body that `
            + `each session calls`);
