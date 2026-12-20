// Drive the app entry points and record the GPU dispatches. Rendering
// at different refresh rates should issue the same flight steps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
// The app begins at the film's dusk, which is what most of this looks
// at; N has a low sun for it, in mist: `sun` asks for that.
function clock(sun = false) {
  const ticks = [];
  let rule, rules;
  let pointer = 1;
  const drawn = [], passes = [], clips = [];
  const app = nodeInstance(module, [], undefined, {
    // what the app has the host do with its pointer: show it (1), hide
    // it (0), or hold it for the app (2)
    host: { pointer(how) { pointer = how; } },
    gpu: {
    // the rules are the longest thing that the app writes
    write(buffer, offset, from, words) {
      rule = from;
      if (words >= 40) rules = from;
    },
    compute(shader, w, h) {
      // Watching runs once per tick on a 1 x 1 grid.
      if (w !== 1 || h !== 1) return;
      const words = new Int32Array(app.memory.buffer, rule, 4);
      const times = new Float32Array(app.memory.buffer, rule + 16, 2);
      ticks.push([...words.slice(0, 3), ...times]);
    },
    // What is drawn on the screen: the picture, developed, and what is
    // written over it. And in passes of their own, each with its
    // draws: the sky's tables, what the lake is to give back, and the
    // picture itself, as light.
    draw(shader, first, count) { drawn.push(count); },
    pass() { passes.push([]); },
    'pass-draw'(shader, first, count) { passes.at(-1).push(count); },
    // and the part of a pass's picture that its next draws are kept to
    'pass-clip'(x, y, w, h) { clips.push([x, y, w, h]); },
  } });
  const pointed = () => pointer;
  app.init();
  app.resize(960, 640, 1);
  if (sun) {
    app.key(110, 0);
    app['key-up'](110, 0);
  }
  // what was drawn since it was last asked, on the screen and in
  // passes; and how far the eye is from the watcher's place on the
  // bank, as the shaders were last told: east, up and south
  const told = () => new Float32Array(app.memory.buffer, rules, 40);
  const gone = () => [0, 1, 2].map((k) => told()[16 + k] - told()[36 + k]);
  // and of the eye as they were last told: where it is, the way it
  // looks, its lens, and how many falcons were sent
  const eye = () => [...told().slice(16, 19)];
  const look = () => [...told().slice(28, 31)];
  const ray = () => [...told().slice(32, 35)];
  const lens = () => told()[6];
  const sent = () => new Int32Array(app.memory.buffer, rules, 4)[3];
  // the app is told where the flock's middle is, as the GPU tells it
  const flock = (place) => {
    const at = app.room(16);
    new Float32Array(app.memory.buffer, at, 4).set([...place, 0]);
    app.read(0, 0, 4);
  };
  return { app, ticks, drawn: () => drawn.splice(0),
           passes: () => passes.splice(0), clips: () => clips.splice(0),
           gone, eye, look, lens, sent, flock, ray, pointed };
}

// A frame's passes, after those of the sky's tables. What the lake is
// to give back: the birds and the eight falcons, one draw, and the
// strokes of the trees, 255 of each of the point's twelve and the two
// by the bank; then, in a pass of their own, the strokes of the reeds,
// eighteen of each: 2,048 by the bank, and 18,432 of the reed bed's
// more where the eye is by the bed. Then what is behind the flock,
// in a pass of its own, on a texture a texel to a unit of the desktop:
// the lake, the shores and the sky, a rectangle. And the picture, as
// light: that texture laid under the rest, a rectangle; the point's
// trees; the
// birds, with the reeds after them for an eye that is low and before
// them for one that is over them; the bank's trees; and one bird near
// if B asked for it, after the two rectangles that leave of the scene,
// in the bird's square, what is behind it.
function scene(flock, { reeds = 2048, near = false, over = false } = {}) {
  const birds = flock + 8, stalks = reeds * 18;
  return [[birds, (12 + 56 + 2) * 255], [stalks], [1],
          [1, (12 + 56) * 255,
           ...(over ? [stalks, birds] : [birds, stalks]), 2 * 255,
           ...(near ? [2, 1] : [])]];
}
// a table of the sky's is a rectangle in a pass of its own
const table = [1];
// and under a sun that is up the sun has a picture of its own, of how
// far what stands is from it: the trees and the reeds, a pass before
// any that asks of it
const shade = [(12 + 56 + 2) * 255, 2048 * 18];

// As it begins: the sky's four tables are filled before the lake's
// passes, the two that are for any sun once and the two for the sun
// where it is in every frame; then the sun's picture of what stands;
// the picture is developed onto the screen, a rectangle, before
// anything is written there; and the pointer is held.
{
  const { app, passes, drawn, pointed } = clock(true);
  app.frame(0);
  assert.deepEqual(passes(),
                   [table, table, table, table, shade, ...scene(16384)]);
  drawn();
  app.frame(17);
  assert.deepEqual(passes(), [table, table, shade, ...scene(16384)]);
  assert.equal(drawn()[0], 1);
  assert.equal(pointed(), 2);
}

// The square where one bird is shown near is kept to the picture: in
// a window 400 high it hangs past the picture's foot, and a pass whose
// clip is not within what it draws on is refused whole by a GPU, with
// all of the scene. Its bird is drawn all the same.
{
  const { app, passes, clips } = clock(true);
  app.resize(640, 400, 1);
  app.key(98, 0);
  app.frame(0);
  const [[x, y, w, h]] = clips();
  assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0);
  assert.ok(x + w <= 640 && y + h <= 400, `a clip to ${y + h} of 400`);
  assert.deepEqual(passes().at(-1).slice(-2), [2, 1]);
}

let reference;
for (const hz of [30, 60, 120]) {
  const { app, ticks } = clock();
  for (let frame = 0; frame <= hz; frame++) app.frame(frame * 1000 / hz);
  assert.equal(ticks.length, 60);
  assert.equal(ticks[0][3], Math.fround(1 / 60));
  assert.equal(ticks[0][4], 0);
  assert.ok(Math.abs(ticks[59][4] - 59 / 60) < 1e-6);
  if (reference) assert.deepEqual(ticks, reference);
  reference = ticks;
}

// At the film's dusk no table is filled: a frame is the lake's two
// passes and the picture's.
const { app, ticks, passes, gone, eye, look, lens, sent, flock, ray,
        pointed } = clock();
app.frame(0);
app.key(3, 0);                         // double the flock
passes();
app.frame(8);                           // the birds have yet to move
assert.deepEqual(passes(), scene(16384));
app.frame(17);
assert.deepEqual(ticks[0].slice(0, 2), [32768, 16384]);
assert.deepEqual(passes(), scene(32768));
app.frame(1017);                        // long pause, two catch-up ticks
assert.equal(ticks.length, 3);
assert.deepEqual(ticks[1].slice(0, 2), [32768, 32768]);
assert.equal(ticks[2][4], Math.fround(2 / 60));

// One bird is shown again near when B asks for it, a draw of its own
// in the picture; then larger; then not at all.
passes();
app.key(98, 0);
app.frame(1034);
assert.deepEqual(passes(), scene(32768, { near: true }));
app.key(98, 0);
app.frame(1040);
assert.deepEqual(passes(), scene(32768, { near: true }));
app.key(98, 0);
app.frame(1046);
assert.deepEqual(passes(), scene(32768));

// N: a sun. The sky's four tables are filled, a rectangle each, before
// the lake's passes: the two that are for any sun once, and the two for
// the sun where it is in every frame; and after them the sun's picture
// of what stands, unless X has the shadows off.
app.key(110, 0);
app.frame(1051);
assert.deepEqual(passes(),
                 [table, table, table, table, shade, ...scene(32768)]);
app.key(120, 0);                        // X: no shadows
app.frame(1068);
assert.deepEqual(passes(), [table, table, ...scene(32768)]);
app.key(120, 0);                        // and shadows again
app.key(110, 0);                        // N: and no sun
app.frame(1085);
assert.deepEqual(passes(), scene(32768));

// The eye is a first person's, as in a game seen through its player's
// eyes: the mouse turns it by itself, the host holding the pointer for
// that; W and S take it the way it looks, A and D to its sides, level;
// and it does nothing that it is not told to: it begins with a key and
// stops with it, in that frame, and is not turned to the flock, which
// goes where it will meanwhile.
const far = ([x, , z]) => Math.hypot(x, z);
const off = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const round = () => Math.atan2(look()[2], look()[0]);
const up = () => Math.asin(look()[1]);
const about = (is, want, by, what) =>
  assert.ok(Math.abs(is - want) <= by, `${what}: ${is}, for ${want}`);
let now = 1085;
let roams = true;
const fly = (frames) => {
  for (let f = 0; f < frames; f++) {
    if (roams) {
      flock([200 * Math.sin(now / 900), 60 + 40 * Math.sin(now / 700),
             300 * Math.cos(now / 1100)]);
    }
    app.frame(now += 1000 / 60);
  }
};
const hold = (code, frames) => {
  app.key(code, 0);
  fly(frames);
  app['key-up'](code, 0);
};
// what stays, to the last bit, for half a second after a key is up:
// where the eye is from the bank, the way it looks, and its lens
const stays = (what) => {
  const was = [gone(), look(), lens()];
  fly(30);
  assert.deepEqual([gone(), look(), lens()], was, `${what}: it went on`);
};
const home = () => {
  app.key(104, 0);
  fly(1);
};

// at first: on the bank, to the roost and a little up, with the pointer
// held for the app; and so it stays with no key and a mouse that is
// still, whatever the flock does
assert.equal(pointed(), 2);
assert.deepEqual(gone(), [0, 0, 0]);
about(round(), 0, 1e-6, 'the look at first, round');
about(up(), 0.06, 1e-6, 'the look at first, up');
const first = [look(), lens()];
fly(60);
assert.deepEqual([look(), lens()], first);
assert.deepEqual(gone(), [0, 0, 0]);

// the mouse turns the eye, no button down: to the right as it goes
// right and up as it goes away, a thousandth of a radian to a pixel
// through a lens of 2; and on past any edge, since where a held pointer
// is told to be has none. Where it was is not known the first time
app.pointer(0, 640, 400, -1);
fly(1);
assert.deepEqual([look(), lens()], first);
app.pointer(0, 840, 400, -1);
fly(1);
about(round(), 0.2, 1e-5, 'the mouse, 200 pixels to the right');
app.pointer(0, 840, 300, -1);
fly(1);
about(up(), 0.16, 1e-5, 'the mouse, 100 pixels away');
app.pointer(0, 5840, 300, -1);
fly(1);
about(round(), 5.2 - 2 * Math.PI, 1e-4, 'the mouse, 5,000 pixels on');
stays('the mouse');
home();

// W: ahead the way the eye looks, 20 m in a second, and so a little up
// as it looks a little up; S: back the same way
hold(119, 60);
about(off(gone(), [0, 0, 0]), 20, 0.5, 'W for a second');
about(gone()[1], 20 * Math.sin(0.06), 0.1, 'W, as high as it looks');
stays('W');
hold(115, 60);
about(off(gone(), [0, 0, 0]), 0, 0.5, 'S, back');
// with a look half a radian higher, W takes the eye up that way; and A
// and D take it to its sides, level whatever way it looks
app.pointer(0, 5840, -200, -1);
fly(1);
about(up(), 0.56, 1e-4, 'a look up');
const low = gone();
hold(119, 30);
const went = gone().map((v, k) => v - low[k]);
about(dot(went, look()) / Math.hypot(...went), 1, 1e-4, 'W, the way it looks');
about(went[1], 10 * Math.sin(0.56), 0.3, 'W for half a second, up');
hold(115, 30);
const side = gone();
hold(100, 30);
about(gone()[1], side[1], 1e-6, 'D, level');
about(gone()[2] - side[2], 10, 0.3, 'D for half a second, to the right');
stays('D');
hold(97, 30);
about(off(gone(), [0, 0, 0]), 0, 0.6, 'A, back');
home();

// E: straight up, 10 m in half a second, as Page Up is; and the higher
// the eye is the faster it goes: four fifths of its height in a second
hold(101, 30);
about(gone()[1], 10, 0.3, 'E for half a second');
stays('E');
hold(11, 240);
const high = gone()[1] + 2;                 // the eye's height on the bank
assert.ok(high > 100, `rose to ${high} m`);
const from = gone();
hold(100, 30);
about(off(gone(), from), 0.4 * high, 0.02 * high, 'D for half a second, high');
// Q: down, as Page Down is, and no lower than half a metre over the
// water
hold(113, 300);
hold(12, 300);
about(gone()[1], -1.5, 1e-3, 'Q and Page Down, to the water');

// a notch of the wheel takes the eye an eighth of the way to what it
// looks at, 0.12 of it: here a flock that stays 300 m before it
roams = false;
home();
const there = [eye()[0] + 300, eye()[1] + 18, eye()[2]];
flock(there);
const before = eye();
app.wheel(0, -100);
fly(1);
about(off(eye(), before), 0.12 * off(before, there), 0.5, 'a notch closer');
stays('the wheel');
app.wheel(0, 100);
fly(1);

// = and -: the lens, longer and wider by itself in a second, while
// they are held
const lensed = lens();
hold(61, 30);
about(lens() / lensed, (1 + 1 / 60) ** 30, 1e-3, '= for a longer lens');
stays('=');
hold(45, 30);
about(lens() / lensed, ((1 + 1 / 60) * (1 - 1 / 60)) ** 30, 1e-3,
      '- for a wider one');
home();

// a click sends a falcon where the eye looks, wherever the pointer is
// said to be
let falcons = sent();
app.pointer(1, 5840, -200, 0);
app.pointer(2, 5840, -200, 0);
fly(1);
assert.equal(sent(), falcons + 1);
about(off(ray(), look()), 0, 1e-6, 'a falcon, where the eye looks');

// Escape: the mouse is whoever watches's again, and the pointer is
// shown. Then it turns nothing by itself; a drag turns the eye, what is
// under the pointer going with it, with the left button or the middle
// one; and a click of the left one that drags nowhere sends a falcon at
// what was clicked
app.key(27, 0);
fly(1);
assert.equal(pointed(), 1);
app.pointer(0, 400, 300, -1);
app.pointer(0, 700, 100, -1);
fly(1);
assert.deepEqual([look(), lens()], first);
falcons = sent();
app.pointer(1, 400, 300, 1);
app.pointer(0, 528, 300, -1);
app.pointer(2, 528, 300, 1);
fly(1);
about(round(), -128 / lens(), 1e-5, 'a drag, middle button');
assert.equal(sent(), falcons);
app.pointer(1, 400, 300, 0);
app.pointer(0, 528, 300, -1);
app.pointer(2, 528, 300, 0);
fly(1);
about(round(), -256 / lens(), 1e-5, 'a drag, left button');
assert.equal(sent(), falcons);
app.pointer(1, 100, 100, 0);
app.pointer(2, 100, 100, 0);
fly(1);
assert.equal(sent(), falcons + 1);
assert.ok(off(ray(), look()) > 0.1, 'a falcon, at what was clicked');

// M: the mouse is the eye's again, held; and M again, whoever
// watches's. And a host that holds the pointer no longer says so: then
// too the mouse turns nothing
const turned = round();
app.key(109, 0);
fly(1);
assert.equal(pointed(), 2);
app.pointer(0, 900, 300, -1);
app.pointer(0, 1000, 300, -1);
fly(1);
about(round() - turned, 0.1, 1e-5, 'M, and the mouse 100 pixels');
app.pointer(3, 0, 0, -1);
fly(1);
assert.equal(pointed(), 1);
app.pointer(0, 1200, 300, -1);
fly(1);
about(round() - turned, 0.1, 1e-5, 'a pointer let go');
app.key(109, 0);
app.key(109, 0);
fly(1);
assert.equal(pointed(), 1);

// The bank is where it is however many birds there are, and whoever
// stands still is not moved when a flock arrives: the eye is where it
// was, in the world, to the last bit.
{
  home();
  const was = eye();
  app.key(3, 0);                        // twice the birds
  fly(120);
  assert.deepEqual(eye(), was, 'a flock arrived, and the eye was moved');
}

// F: the eye turns to the flock's middle, where the GPU last said it
// was, in under half a second; from where it is, which stays; and once:
// the flock goes on, and the eye does not go after it.
{
  home();
  roams = false;
  flock([-140, 35, 180]);               // well to the right, and up
  fly(1);
  const from = eye();
  app.key(102, 0);
  app['key-up'](102, 0);
  fly(40);
  const to = [-140 - from[0], 35 - from[1], 180 - from[2]];
  const far = Math.hypot(...to);
  const turned = look();
  for (let k = 0; k < 3; k++) {
    about(turned[k], to[k] / far, 1e-4, 'F, the look to the flock');
  }
  assert.deepEqual(eye(), from, 'F, and the eye was moved');
  flock([150, 80, -220]);               // the flock is elsewhere now
  fly(60);
  assert.deepEqual(look(), turned, 'F, and the eye went after the flock');
  // a drag has the eye at once, in the midst of a turn: the turn is
  // over, and the eye is where the drag leaves it
  flock([-140, 35, 180]);
  home();
  app.key(102, 0);
  app['key-up'](102, 0);
  fly(5);
  app.pointer(1, 500, 300, 0);
  app.pointer(0, 520, 300, -1);
  fly(1);
  const stopped = look();
  fly(30);
  assert.deepEqual(look(), stopped, 'a drag, and F went on turning');
  app.pointer(2, 520, 300, 0);
  roams = true;
}

// by the reed bed its reeds are drawn too, about the eye: the bed's
// edge is 225 m from the bank, the eye goes 20 m/s the way it looks,
// a little up, and is 7 m before the bed and 13 m over its reeds
home();
hold(119, 655);
assert.deepEqual(passes().slice(-4),
                 scene(65536, { reeds: 2048 + 18432, over: true }));

// H: on the bank again, as at first
home();
fly(1);
assert.deepEqual(passes().slice(-4), scene(65536));
assert.deepEqual(gone(), [0, 0, 0]);
assert.deepEqual([look(), lens()], first);
console.log('Starlings issues the same flight ticks at 30, 60 and 120 Hz; '
            + 'and the eye is a first person\'s: the mouse turns it, its '
            + 'keys take it the way it looks, and it stops with them');
