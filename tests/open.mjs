// tests/open.mjs - Tailwind loaded into a session as its own (schwa/session
// .schwa, session-load), under Node: its rules and its libraries are the
// session's, called through the table, and it draws the frames that the
// module built of the same files draws, to the byte. Both are played
// alike, by a hand that sees nothing: a click begins a game, the gun's
// key is held down, the mouse goes from side to side, and a bomb is
// dropped now and then.
//
//   node tests/open.mjs out/tailwind.wasm [frames]
//
// What a frame draws is what gfx gives the GPU ("gpu" "submit"): its
// records and the extras that they point into.
import { readFileSync } from 'node:fs';
import { nodeImports, nodeInstance } from '../host/node/node.mjs';
import { schwaSession } from '../tools/session.mjs';

const fail = (why) => {
  console.log(`FAIL Tailwind in a session: ${why}`);
  process.exit(1);
};

const [path = 'out/tailwind.wasm', count = '1800'] = process.argv.slice(2);
const W = 600, H = 640, FRAMES = Number(count);
const RECORD = 32;                      // bytes, as ggg/gfx.schwa says

// The host's groups that the game is given here: the same flights every
// time, whose chances are drawn from the time it is said to be; nothing
// heard; and each frame kept. `memory` is the game's.
function groups(memory, frames) {
  return {
    host: { now: () => 20261204, pointer() {} },
    sound: { send() {} },
    gpu: {
      submit(shader, records, n, extras, words) {
        const at = (where, bytes) =>
          new Uint8Array(memory().buffer, where, bytes).slice();
        frames.push({ n, records: at(records, n * RECORD),
                      extras: at(extras, 4 * words) });
      },
    },
  };
}

// Plays a game by the way to it: resize, init, frame, pointer, key and
// key-up, as a host calls them.
function play(game) {
  game.resize(W, H, 1);
  game.init();
  for (let i = 0; i < FRAMES; i++) {
    const t = i / 60;
    if (i === 30) {
      game.pointer(1, W / 2, 400, 0);
      game.pointer(2, W / 2, 400, 0);
      game.key(32, 0);
    }
    if (i > 30 && i % 1200 === 0) {
      game.key('e'.charCodeAt(0), 0);
      game.keyUp('e'.charCodeAt(0), 0);
    }
    game.pointer(0, W / 2 + 230 * Math.sin(1.3 * t),
                 H - 120 + 50 * Math.sin(0.7 * t), 0);
    game.frame(1000 * t);
  }
}

// ---- the module as it is built

const built = [];
let exports;
exports = nodeInstance(new WebAssembly.Module(readFileSync(path)), [],
                       undefined, groups(() => exports.memory, built));
play({ ...exports, keyUp: exports['key-up'] });

// ---- the same files, loaded into a session

const compiler = schwaSession(['(ggg base)']);
const table = new WebAssembly.Table({ element: 'anyfunc', initial: 65536 });
const memory = new WebAssembly.Memory({ initial: 256 });
const loaded = [];
const kept = { session: { table }, ...groups(() => memory, loaded) };
let pieces = 0;
function act(lines) {
  for (const line of lines) {
    const [what, a, b] = line.split('\t');
    if (what === 'error') fail(a.replace(/\\n/g, '\n'));
    if (what !== 'piece') continue;
    const module = new WebAssembly.Module(
      Uint8Array.from(b.match(/../g), (pair) => parseInt(pair, 16)));
    const { exports: made } = new WebAssembly.Instance(
      module, nodeImports(module, () => memory, [], memory, kept));
    Object.assign(kept[a] ??= {}, made);
    pieces++;
  }
}
act(await compiler.begun);
const answer = await compiler.load('(games tailwind)');
act(answer);
const shell = kept['(ggg shell)'];
play({
  resize: shell['shell-resize'], init: shell['shell-init'],
  frame: shell['shell-frame'], pointer: shell['shell-pointer'],
  key: shell['shell-key'], keyUp: shell['shell-key-up'],
});

// ---- the frames, one by one

if (loaded.length !== built.length) {
  fail(`${loaded.length} frames, where the module drew ${built.length}`);
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
let records = 0;
for (let i = 0; i < built.length; i++) {
  const [x, y] = [built[i], loaded[i]];
  if (x.n !== y.n || !same(x.records, y.records)
      || !same(x.extras, y.extras)) {
    fail(`frame ${i} draws ${y.n} records, where the module drew ${x.n}, `
         + 'or draws them otherwise');
  }
  records += x.n;
}
const files = answer.filter((line) => line.startsWith('say\tloaded')).length;
console.log(`Tailwind loaded into a session, ${files} files in ${pieces} \
pieces, draws the ${built.length} frames that its module draws, \
${records} records in all`);
