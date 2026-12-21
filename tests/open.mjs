// tests/open.mjs - Tailwind loaded into a session as its own (schwa/session
// .schwa, session-load), under Node: its rules and its libraries are the
// session's, called through the table, and it draws the frames that the
// module built of the same files draws, to the byte. Both are played
// alike, by a hand that sees nothing: a click begins a game, the gun's
// key is held down, the mouse goes from side to side, and a bomb is
// dropped now and then.
//
// Then two games side by side, each loaded into a session of its own
// below the first, as apps below a desktop: Fireflies and Tailwind each
// give (ggg shell)'s hooks bodies of their own, in their own session's
// table, and each draws the frames of its own module, played a frame of
// one and then a frame of the other.
//
//   node tests/open.mjs out/tailwind.wasm out/fireflies.wasm [frames]
//
// What a frame draws is what gfx gives the GPU ("gpu" "submit"): its
// records and the extras that they point into.
import { readFileSync } from 'node:fs';
import { nodeImports, nodeInstance } from '../host/node/node.mjs';
import { schwaSession } from '../tools/session.mjs';

const fail = (why) => {
  console.log(`FAIL a game in a session: ${why}`);
  process.exit(1);
};

const [path = 'out/tailwind.wasm', fireflies = 'out/fireflies.wasm',
       count = '1800'] = process.argv.slice(2);
const W = 600, H = 640, FRAMES = Number(count);
const RECORD = 32;                      // bytes, as ggg/gfx.schwa says

// The host's groups that a game is given here: the same flights every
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

// Returns what plays the ith frame of a game, by the way to it: resize,
// init, frame, pointer, key and key-up, as a host calls them.
function player(game) {
  return (i) => {
    if (i === 0) {
      game.resize(W, H, 1);
      game.init();
    }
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
  };
}

// The frames of a module as it is built.
function built(module) {
  const frames = [];
  let exports;
  exports = nodeInstance(new WebAssembly.Module(readFileSync(module)), [],
                         undefined, groups(() => exports.memory, frames));
  const play = player({ ...exports, keyUp: exports['key-up'] });
  for (let i = 0; i < FRAMES; i++) play(i);
  return frames;
}

// The frames of a game played in a session, and those of its module, one
// by one; returns how many records they are.
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function compared(name, module, loaded) {
  if (loaded.length !== module.length) {
    fail(`${name}: ${loaded.length} frames, where the module drew `
         + `${module.length}`);
  }
  let records = 0;
  for (let i = 0; i < module.length; i++) {
    const [x, y] = [module[i], loaded[i]];
    if (x.n !== y.n || !same(x.records, y.records)
        || !same(x.extras, y.extras)) {
      fail(`${name}: frame ${i} draws ${y.n} records, where the module `
           + `drew ${x.n}, or draws them otherwise`);
    }
    records += x.n;
  }
  return records;
}

// ---- a host of sessions, as tools/repl-worker.mjs is: each its own
// memory, table and pieces' exports; one below another begins with every
// piece that one was given, and a piece is for the session that
// statements are for, or for those that the line before it says

const sessions = [];
let at = 0;
let pieces = 0;
function sessionNew(above) {
  const table = new WebAssembly.Table({ element: 'anyfunc', initial: 65536 });
  const memory = new WebAssembly.Memory({ initial: 256 });
  const frames = [];
  return { above, memory, frames, given: [],
           kept: { session: { table }, ...groups(() => memory, frames) } };
}
function make(s, label, module) {
  const { exports } = new WebAssembly.Instance(
    module, nodeImports(module, () => s.memory, [], s.memory, s.kept));
  Object.assign(s.kept[label] ??= {}, exports);
  s.given.push([label, module]);
}
function act(lines) {
  let to;
  for (const line of lines) {
    const [what, a, b, c] = line.split('\t');
    if (what === 'error') fail(a.replace(/\\n/g, '\n'));
    if (what === 'to') to = a.split(' ').map(Number);
    else if (what === 'piece') {
      const module = new WebAssembly.Module(
        Uint8Array.from(b.match(/../g), (pair) => parseInt(pair, 16)));
      for (const n of to ?? [at]) make(sessions[n], a, module);
      to = undefined;
      pieces++;
    } else if (what === 'session') {
      const s = sessionNew(Number(c));
      for (const [label, module] of sessions[s.above].given) {
        make(s, label, module);
      }
      sessions[a] = s;
      at = Number(a);
    }
  }
  return lines;
}
// the game that a session has, by its shell's exports
const game = (n) => {
  const shell = sessions[n].kept['(ggg shell)'];
  return player({
    resize: shell['shell-resize'], init: shell['shell-init'],
    frame: shell['shell-frame'], pointer: shell['shell-pointer'],
    key: shell['shell-key'], keyUp: shell['shell-key-up'],
  });
};

// ---- Tailwind loaded into the first session

const compiler = schwaSession(['(ggg base)']);
sessions[0] = sessionNew(-1);
act(await compiler.begun);
const answer = act(await compiler.load('(games tailwind)'));
const alone = game(0);
for (let i = 0; i < FRAMES; i++) alone(i);
const tailwind = built(path);
const records = compared('Tailwind', tailwind, sessions[0].frames);
const files = answer.filter((line) => line.startsWith('say\tloaded')).length;
console.log(`Tailwind loaded into a session, ${files} files in ${pieces} \
pieces, draws the ${tailwind.length} frames that its module draws, \
${records} records in all`);

// ---- and two games side by side, below another session

const other = schwaSession(['(ggg base)']);
sessions.length = 0;
sessions[0] = sessionNew(-1);
at = 0;
act(await other.begun);
act(await other.child(''));
act(await other.load('(games fireflies)'));
act(await other.use(0));
act(await other.child(''));
act(await other.load('(games tailwind)'));
const one = game(1), two = game(2);
for (let i = 0; i < FRAMES; i++) {
  one(i);
  two(i);
}
const flies = compared('Fireflies beside Tailwind', built(fireflies),
                       sessions[1].frames);
compared('Tailwind beside Fireflies', tailwind, sessions[2].frames);
console.log(`and beside Fireflies, each in a session of its own below \
another, with hooks' bodies of its own: both draw the frames of their \
modules, ${flies} records of Fireflies'`);
