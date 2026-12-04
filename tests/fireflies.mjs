// tests/fireflies.mjs - Fireflies as it is heard (games/fireflies.schwa),
// under Node, with nobody to hear. The module is two instances, as a
// browser has it: the game, which is played on a clock of its own, a
// frame at a time, and its sound side, which is never begun, is handed
// each record that the game says, and makes the frames.
//
//   node tests/fireflies.mjs out/fireflies.wasm
//
// A key goes down, and the meadow is heard: three crickets and the air.
// A cricket's song is counted, alone: its pulses to a chirp, its note,
// its rests. Then the game: a jar that is not moved has no moths after
// it, and catches what flies into it, so a level comes, with the notes
// of its catches going up a scale, and then its tune. The jar is
// moved, the moths set out and find it: two cracks, and the third
// breaks it, which startles the crickets; they begin again. Then a new
// game. What goes to a device all the while is within 1.
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const path = process.argv[2] ?? 'out/fireflies.wasm';
const module = await WebAssembly.compile(readFileSync(path));

const fail = (why) => {
  console.log(`FAIL Fireflies, as it is heard: ${why}`);
  process.exit(1);
};

// A sound side: an instance that is given records, and asked for
// frames.
const RATE = 48000;
function side() {
  const its = nodeInstance(module);
  return {
    take(record) {
      const to = its['sound-room'](record.length);
      if (!to) fail('the sound side had no room for a record');
      new Uint8Array(its.memory.buffer, to, record.length).set(record);
    },
    // Returns the next frames, two floats each, which last until the
    // next are asked for.
    fill(frames) {
      const at = its['sound-fill'](frames, RATE);
      return new Float32Array(its.memory.buffer, at, 2 * frames);
    },
    // Returns so many seconds of its left side.
    left(seconds) {
      const all = new Float32Array(seconds * RATE);
      for (let done = 0; done < all.length; done += 1000) {
        const made = this.fill(1000);
        for (let i = 0; i < 1000; i++) all[done + i] = made[2 * i];
      }
      return all;
    },
  };
}

// What the game says, in order. A play is told by a number that its
// sound was made with: an arcade sound's pitch, or a cricket's.
const NAMES = {
  784: 'chime', 2352: 'glint', 523.25: 'note', 9000: 'knock',
  2637: 'tink', 11000: 'crash', 330: 'fall', 98: 'wings', 20000: 'air',
};
const CRICKETS = [4300, 4750, 5150];
const said = [];                        // the plays
const sets = [];                        // and the numbers changed
const sound = side();
const game = nodeInstance(module, [], undefined, {
  // the same game every time: its chances are drawn from the time
  host: { now: () => 20261203 },
  sound: {
    send(at, bytes) {
      const record = new Uint8Array(game.memory.buffer, at, bytes).slice();
      const view = new DataView(record.buffer);
      const float = (where) => view.getFloat32(where, true);
      if (view.getInt32(4, true) === 1) {
        said.push({
          sound: NAMES[float(36)]
            ?? (CRICKETS.includes(float(32)) ? 'cricket' : '?'),
          id: view.getInt32(8, true), loud: float(16), pan: float(20),
          pitch: float(24), wait: float(28), record,
        });
      } else if (view.getInt32(4, true) === 2) {
        sets.push({ id: view.getInt32(8, true),
                    which: view.getInt32(12, true), value: float(16) });
      }
      sound.take(record);
    },
  },
});

// A frame of the game, a sixtieth of a second on, and the frames of
// sound that last as long. Returns the loudest of those.
const FRAME = RATE / 60;
let time = 0, loudest = 0;
function frame() {
  time += 1000 / 60;
  game.frame(time);
  let most = 0;
  for (const x of sound.fill(FRAME)) {
    if (!(Math.abs(x) <= 1)) fail(`a sample of ${x} went to the device`);
    most = Math.max(most, Math.abs(x));
  }
  loudest = Math.max(loudest, most);
  return most;
}
const frames = (n) => { for (let i = 0; i < n; i++) frame(); };
// Plays until `done` says so, for so many minutes of the game at most.
function until(what, minutes, done) {
  for (let played = 0; played < minutes * 3600; played++) {
    frame();
    if (done()) return;
  }
  fail(`${what} did not come in ${minutes} minutes of the game`);
}
// How loud each part of the game was: the loudest sample since the
// part before it.
const parts = [];
function part(name) {
  parts.push(`${name} ${loudest.toFixed(2)}`);
  const was = loudest;
  loudest = 0;
  return was;
}
const near = (a, b) => Math.abs(a - b) < 1e-4 * Math.max(1, Math.abs(b));
const up = (tones) => 2 ** (tones / 12);
// Takes what was said so far, and checks that it is these sounds, in
// this order: each a name, and what else is to be so of it.
function heard(what, ...sounds) {
  const got = said.splice(0);
  if (got.length !== sounds.length
      || sounds.some(([name], i) => got[i].sound !== name)) {
    fail(`${what}: ${got.map((s) => s.sound).join(' ') || 'nothing'}`);
  }
  sounds.forEach(([name, so], i) => {
    for (const [key, value] of Object.entries(so ?? {})) {
      if (!near(got[i][key], value)) {
        fail(`${what}: the ${name}'s ${key} is ${got[i][key]}, not ${value}`);
      }
    }
  });
  return got;
}

game.resize(960, 640, 1);
game.init();
frames(60);
heard('a game that nobody has touched says nothing');

// ---- the meadow

// a key that moves nothing: from now on a page may be heard
game.key('x'.charCodeAt(0), 0);
const meadow = heard(
  'the meadow begins', ['cricket', { wait: 0, pan: -0.75, loud: 0.03 }],
  ['cricket', { wait: 0.7, pan: 0.15, loud: 0.022 }],
  ['cricket', { wait: 1.4, pan: 0.8, loud: 0.026 }], ['air', { pan: 0 }]);
game.key('x'.charCodeAt(0), 0);
heard('and once');

// A cricket's song, of its left side alone: its chirps, each the
// frames at which its pulses begin, and the note of its first pulse.
function song(cricket, seconds) {
  const alone = side();
  alone.take(cricket.record);
  const left = alone.left(seconds);
  const most = left.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  if (!(most > 0.005 && most < 0.05)) fail(`a cricket as loud as ${most}`);
  // a pulse is what is over a fifth of the loudest, with no more than
  // 200 frames between; a chirp, pulses with no more than 3000 between
  const chirps = [];
  let last = -1e9;
  for (let i = 0; i < left.length; i++) {
    if (Math.abs(left[i]) < 0.2 * most) continue;
    if (i - last > 3000) chirps.push([i]);
    else if (i - last > 200) chirps.at(-1).push(i);
    last = i;
  }
  // the note of the first pulse: how often it rises through 0, over
  // its first 600 frames
  let rises = 0, begun = 0, note = 0;
  for (let i = chirps[0][0] + 1; i < chirps[0][0] + 600; i++) {
    if (left[i - 1] < 0 && left[i] >= 0) {
      if (!rises++) begun = i;
      else note = (rises - 1) * RATE / (i - begun);
    }
  }
  return { chirps, note };
}
const first = song(meadow[0], 60);
// three pulses to a chirp, of a note of 4300; the last may be cut off
if (first.chirps.slice(0, -1).some((c) => c.length !== 3)) {
  fail(`a chirp of ${first.chirps.find((c) => c.length !== 3).length} pulses`);
}
if (Math.abs(first.note - 4300) > 100) fail(`a note of ${first.note}`);
// a pulse is 0.034 seconds after the last; a chirp 0.46, a little more
// or less; and now and then there is a rest of seconds
const gaps = first.chirps.slice(1).map((c, i) => c[0] - first.chirps[i][0]);
const pulse = first.chirps[0][1] - first.chirps[0][0];
if (Math.abs(pulse - 0.034 * RATE) > 60) fail(`pulses ${pulse} frames apart`);
const usual = gaps.filter((g) => g < RATE);
const rests = gaps.filter((g) => g > 1.5 * RATE);
if (usual.some((g) => Math.abs(g / RATE - 0.46) > 0.075)
    || new Set(usual).size < usual.length / 2) {
  fail(`chirps ${usual.slice(0, 8).join(' ')} frames apart`);
}
if (!rests.length || usual.length < 50 || usual.length + rests.length
    !== gaps.length) {
  fail(`${usual.length} chirps and ${rests.length} rests in a minute`);
}
// and each cricket has a song of its own, and chances of its own
const second = song(meadow[1], 60);
if (second.chirps[0].length !== 4 || Math.abs(second.note - 4750) > 100) {
  fail(`another cricket: ${second.chirps[0].length} pulses, ${second.note}`);
}
const same = song({ record: meadow[0].record.slice() }, 60);
if (same.chirps.length !== first.chirps.length) {
  fail('a cricket is another song when it is heard again');
}

// ---- the game

// a still jar: ten catches, each a chime and a glint where the firefly
// was, a step up the scale; and with the tenth, the level's tune
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
for (let n = 0; n < 10; n++) {
  until(`catch ${n + 1} of a still jar`, 60, () => said.length > 0);
  const tune = n < 9 ? [] : [0, 4, 7, 12].map((tones, k) =>
    ['note', { pitch: up(tones), wait: 0.16 + 0.09 * k, pan: 0 }]);
  const [chime, glint] = heard(
    `catch ${n + 1}`, ['chime', { pitch: up(SCALE[n]), wait: 0 }],
    ['glint', { pitch: up(SCALE[n]) }], ...tune);
  if (chime.pan !== glint.pan || Math.abs(chime.pan) > 0.8) {
    fail(`a catch is heard at ${chime.pan} and ${glint.pan}`);
  }
}
frames(60);
// a firefly that is caught while the tune rings is let by
said.length = 0;
const caught = part('the catches and the tune');
if (!(caught > 0.05)) fail(`ten catches were no louder than ${caught}`);

// the air is told how loud it is and how bright, ten times a second:
// both come and go, slowly
const air = sets.filter((s) => s.id === meadow[3].id);
const louds = air.filter((s) => s.which === -1).map((s) => s.value);
const brights = air.filter((s) => s.which === 14).map((s) => s.value);
if (louds.length < 100 || louds.length !== brights.length
    || louds.some((x) => !(x >= 0.04 && x <= 0.1))
    || brights.some((x) => !(x >= 300 && x <= 800))
    || Math.max(...louds) - Math.min(...louds) < 0.02) {
  fail(`the air was told ${louds.length} times, from ${Math.min(...louds)} `
       + `to ${Math.max(...louds)}`);
}

// the jar is moved: wings at the left, and then at the right
game.key(2, 0);
heard('the moths set out', ['wings', { pan: -0.9, wait: 0 }],
      ['wings', { pan: 0.9, wait: 0.12 }]);
frames(90);
part('the wings');

// they find it: a knock and a ring, twice, the second ring higher; and
// then the jar breaks, with its pieces after the crash
const moth = () => said.some((s) => s.sound === 'knock');
const catches = () => {
  // fireflies go on being caught meanwhile: those are let by
  for (let i = said.length - 1; i >= 0; i--) {
    if (!['knock', 'tink', 'crash', 'fall'].includes(said[i].sound)) {
      said.splice(i, 1);
    }
  }
};
for (let crack = 0; crack < 2; crack++) {
  until(`crack ${crack + 1}`, 30, moth);
  catches();
  heard(`crack ${crack + 1}`, ['knock', { pitch: 1 }],
        ['tink', { pitch: up(3 * crack), wait: 0 }]);
  frames(30);
}
part('a crack');
sets.length = 0;
until('the jar\'s end', 30, moth);
catches();
heard('the jar breaks', ['crash'], ['knock', { pitch: 0.7 }],
      ...[[0.04, 0], [0.10, 5], [0.17, -4], [0.26, 8], [0.37, 3],
          [0.52, -2]].map(([wait, tones]) =>
        ['tink', { wait, pitch: up(tones) }]),
      ['fall', { wait: 0.35, pan: 0 }]);

// the crash startles the crickets: each is told to be silent as it
// comes, and in the seconds after to be as loud as it was again
const told = (cricket) => sets.filter((s) =>
  s.id === cricket.id && s.which === -1).map((s) => s.value);
for (const cricket of meadow.slice(0, 3)) {
  if (told(cricket)[0] !== 0) fail('a cricket sang through the crash');
}
frames(120);
if (meadow.slice(0, 3).some((c) => told(c).some((x) => x !== 0))) {
  fail('a cricket began again within two seconds of the crash');
}
frames(360);
for (const cricket of meadow.slice(0, 3)) {
  if (!near(told(cricket).at(-1), cricket.loud)) {
    fail(`a cricket is at ${told(cricket).at(-1)} 8 seconds after it`);
  }
}
// a jar that is broken catches nothing
heard('a broken jar says nothing');
part('the jar\'s breaking');

// Space: a new game, and its two notes
game.key(32, 0);
heard('a new game', ['note', { pitch: up(-5), wait: 0 }],
      ['note', { pitch: up(2), wait: 0.13 }]);
frames(60);
part('a new game');

console.log(`Fireflies is heard: a meadow of three crickets and the air; \
ten catches up a scale and a level's tune; the moths' wings; two cracks; \
the jar's breaking, which the crickets stop for; and a new game. \
${(time / 60000).toFixed(1)} minutes of it. The loudest sample of each \
part: ${parts.join(', ')}`);
