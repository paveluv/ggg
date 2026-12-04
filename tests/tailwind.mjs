// tests/tailwind.mjs - Tailwind played by nobody (games/tailwind.schwa),
// under Node: the module is two instances, as in a browser, the game and
// its sound side, and the game is flown on a clock of its own, a frame
// at a time, by a hand that sees nothing: it holds the gun's key down,
// goes from side to side, and drops a bomb now and then.
//
//   node tests/tailwind.mjs out/tailwind.wasm [ZONE-0 ZONE-1 ZONE-2]
//
// What happens is told by what the game says is to be heard: a click
// begins a game, with its tune and its engine; the gun is heard, and
// what it shoots down; they fire, and the plane is hit; something is
// taken; a bomb goes off; and the third hit ends the game, after which
// a click begins another. Nothing traps, and what goes to a device is
// within 1.
//
// The other modules, if they are given, are the game begun in each of
// its zones, with its missiles at their strongest and the zone's great
// machine first (tests/programs.sh makes them): there the hand flies
// under the machine, each of the three comes with its own ways, and is
// shot down in some game of the many.
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const fail = (why) => {
  console.log(`FAIL Tailwind: ${why}`);
  process.exit(1);
};

// The game's sounds, by the pitch that each was made with.
const NAMES = {
  880: 'shot', 1800: 'laser', 2500: 'launch', 330: 'zap', 7000: 'tick',
  180: 'clank', 3200: 'pop', 1600: 'boom', 95: 'thud', 523.25: 'note',
  1568: 'ping', 660: 'shine', 300: 'hurt', 420: 'alarm', 82: 'engine',
  900: 'bomb', 310: 'charge', 110: 'beam', 4000: 'rocket',
};
const RATE = 48000, FRAME = RATE / 60, W = 600, H = 640;

// Flies a module for so many minutes of its own time. `where` is where
// the hand is at a time, in seconds of a game. Returns how often each
// sound was said, and each tune, by the half tones of its notes.
async function fly(path, minutes, where, bombs = true) {
  const module = await WebAssembly.compile(readFileSync(path));
  const sound = nodeInstance(module);
  const said = {};
  const tunes = {};
  let notes = [], time = 0, pointer = 0;
  const game = nodeInstance(module, [], undefined, {
    // the same flights every time: their chances are drawn from this
    host: { now: () => 20261204, pointer: (shown) => { pointer = shown; } },
    sound: {
      send(at, bytes) {
        const record = new Uint8Array(game.memory.buffer, at, bytes).slice();
        const view = new DataView(record.buffer);
        if (view.getInt32(4, true) === 1) {
          const name = NAMES[view.getFloat32(36, true)] ?? '?';
          said[name] = (said[name] ?? 0) + 1;
          // a tune is notes said in one frame: how high each is
          if (name === 'note') {
            notes.push(Math.round(12 * Math.log2(view.getFloat32(24, true))));
          }
        }
        const to = sound['sound-room'](bytes);
        if (!to) fail('the sound side had no room for a record');
        new Uint8Array(sound.memory.buffer, to, bytes).set(record);
      },
    },
  });
  let loudest = 0, games = 0, began = 0, frames = 0, full = 0, bombed = 0;
  const frame = () => {
    time += 1000 / 60;
    game.frame(time);
    if (notes.length) {
      const tune = notes.join(' ');
      tunes[tune] = (tunes[tune] ?? 0) + 1;
      // a game that is over: its tune goes down
      if (tune === '7 4 1 -2 -5') began = 0;
      notes = [];
    }
    const at = sound['sound-fill'](FRAME, RATE);
    let most = 0;
    for (const x of new Float32Array(sound.memory.buffer, at, 2 * FRAME)) {
      if (!(Math.abs(x) <= 1)) fail(`a sample of ${x} went to the device`);
      most = Math.max(most, Math.abs(x));
    }
    loudest = Math.max(loudest, most);
    // a frame in which the sum had to be held within 1
    frames++;
    if (most > 0.999) full++;
  };
  game.resize(W, H, 1);
  game.init();
  for (let i = 0; i < 30; i++) frame();
  if (Object.keys(said).length) fail('a title that is heard');
  for (let flown = 0; flown < minutes * 3600; flown++) {
    if (!began) {
      // a click, once a game that is over has been so for two seconds
      for (let i = 0; i < 130; i++) frame();
      game.pointer(1, W / 2, 400, 0);
      game.pointer(2, W / 2, 400, 0);
      if (pointer !== 0) fail('the pointer is shown over a game');
      game.key(32, 0);
      began = time;
      bombed = 0;
      games++;
    }
    const t = (time - began) / 1000;
    // a bomb, every twenty seconds
    if (bombs && t > 20 * (bombed + 1)) {
      game.key('e'.charCodeAt(0), 0);
      game['key-up']('e'.charCodeAt(0), 0);
      bombed++;
    }
    const [x, y] = where(t);
    game.pointer(0, x, y, 0);
    frame();
  }
  return { said, tunes, loudest, games, full: full / frames };
}

// ---- a game as it is

const plain = await fly(process.argv[2] ?? 'out/tailwind.wasm', 12,
  (t) => [W / 2 + 230 * Math.sin(1.3 * t), H - 120 + 50 * Math.sin(0.7 * t)]);
const { said, tunes } = plain;
for (const name of ['shot', 'zap', 'tick', 'pop', 'boom', 'thud', 'hurt',
                    'engine', 'bomb']) {
  if (!said[name]) fail(`no ${name} was heard in twelve minutes`);
}
if (said['?']) fail(`${said['?']} sounds that the game has none of`);
if (said.engine !== plain.games) fail('an engine for each game was not so');
// each game begins with four notes up and ends with five down, and a
// plane is hit three times in it
const ended = tunes['7 4 1 -2 -5'] ?? 0;
if (tunes['0 4 8 12'] !== plain.games || ended < plain.games - 1
    || ended > plain.games) {
  fail(`${plain.games} games, and their tunes: ${JSON.stringify(tunes)}`);
}
if (said.hurt < 3 * (plain.games - 1)) {
  fail(`${said.hurt} hits in ${plain.games} games`);
}
// something was taken: a medal rings; a stronger gun is five notes up,
// another gun three, a wingman three, a bomb two; a shield shines
const taken = (said.ping ?? 0) + (tunes['0 3 6 9 12'] ?? 0)
  + (tunes['0 5 10'] ?? 0) + (tunes['4 7 10'] ?? 0)
  + (tunes['-5 -5'] ?? 0) + (said.shine ?? 0);
if (!taken) fail('nothing was taken in twelve minutes');
// the game's sounds leave room for one another: the sum is seldom so
// loud that it has to be held within 1
if (plain.full > 0.01) {
  fail(`${(100 * plain.full).toFixed(1)}% of the frames were too loud`);
}

// ---- the great machines

const machines = [];
for (const [zone, name, its] of [[0, 'fortress', ['clank']],
                                 [1, 'leviathan', []],
                                 [2, 'warden', ['charge', 'beam']]]) {
  const path = process.argv[3 + zone];
  if (!path) continue;
  // the hand goes from side to side under where the machine is, and
  // drops no bomb: the machine is to be shot down by the gun, as a
  // fortress's wing guns are before the fortress can be
  const under = await fly(path, 30, (t) =>
    [W / 2 + 170 * Math.sin(0.8 * t), H - 150 + 40 * Math.sin(1.1 * t)],
    false);
  if (!under.said.alarm) fail(`no ${name} came`);
  for (const sound of its) {
    if (!under.said[sound]) fail(`the ${name} was not heard to ${sound}`);
  }
  if (under.said['?']) fail(`a sound of the ${name}'s that the game has not`);
  // a machine that is shot down: six notes up, and the zone is over
  const down = under.tunes['0 4 8 12 16 20'] ?? 0;
  if (!down) {
    fail(`no ${name} was shot down in ${under.games} games: `
         + JSON.stringify(under.said));
  }
  machines.push(`${down} from the ${name} on`);
}

console.log(`Tailwind is flown: ${plain.games} games in twelve minutes, \
${said.shot} shots, ${said.pop + said.boom} shot down, ${said.hurt} hits \
taken, ${taken} things taken, ${said.bomb} bombs; the loudest sample \
${plain.loudest.toFixed(2)}, and ${(100 * plain.full).toFixed(2)}% of the \
frames held within 1${machines.length
  ? '; great machines shot down: ' + machines.join(', ') : ''}`);
