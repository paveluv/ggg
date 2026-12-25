// tests/window.mjs - the host with a window and no browser
// (host/node-sdl/), tried where its packages are installed and there
// is a screen: in a window that is never shown, with nothing heard.
//
// What is tried is the host, by apps that are known to be right: that
// a frame is drawn and read back, at the window's size and at another;
// that an app is told its size and where the mouse is in the desktop's
// units, here two of the screen's pixels to one, as a page is;
// that keys are told as a browser tells them, a character by what it
// types and up by what it went down as; that an app leaves for
// another, and Alt and the left arrow goes back; that a game is heard,
// by a sound side that makes its frames; that an app's threads run,
// and are ended with it; that an app lists a folder of the tree's
// (tests/folders.schwa); and that an app in a thread of its own, the
// console, builds and runs what is typed to it, and draws on once a
// library's paint reads a memory that its next frame binds, as
// (ggg image)'s does. SDL's events are made
// here and handed to the window, as SDL hands them. The modules are
// out/'s, built with their shaders (tests/programs.sh).

import { opened } from '../host/node-sdl/window.mjs';

const tree = new URL('../', import.meta.url);
const shown = await opened({
  modules: new URL('out/', tree), files: tree.href,
  width: 960, height: 600, scale: 2, hidden: true, mute: true,
});
const { window } = shown;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const fail = (why) => {
  console.log(`FAIL a window with no browser: ${why}`);
  process.exit(1);
};
// Waits until `is` holds, or fails saying `what` did not happen.
async function until(is, what, ms = 8000) {
  const began = Date.now();
  while (!is()) {
    if (Date.now() - began > ms) fail(what);
    await wait(20);
  }
}
// The app that the window has, once it draws; `name` for what is said.
async function running(name) {
  await until(() => shown.state?.frames > 3 || shown.state?.stopped,
              `${name} draws no frame`);
  if (shown.state.stopped) fail(`${name} stopped: ${shown.state.stopped}`);
  if (shown.state.refused) fail(`${name}: a shader was refused`);
  return shown.state;
}
// How many colors a frame has, of a pixel in every 97.
const colors = ({ data }) => {
  const seen = new Set();
  for (let k = 0; k < data.length; k += 4 * 97) {
    seen.add(data[k] << 16 | data[k + 1] << 8 | data[k + 2]);
  }
  return seen.size;
};
let place = 2000;               // a key's place on the keyboard, made up
const key = (name, more = {}) => (
  { key: name, scancode: place++, repeat: false, ...more });
// A click at a place of the app's, which SDL says in its own units.
const click = async (ax, ay) => {
  const [x, y] = [ax * shown.zoom, ay * shown.zoom];
  window.emit('mouseMove', { x, y });
  window.emit('mouseButtonDown', { x, y, button: 1 });
  await wait(60);
  window.emit('mouseButtonUp', { x, y, button: 1 });
};

// the directory of apps: a frame of the window's size, two pixels to
// one of the app's units, and of another size, which the app is told
if (!await shown.run('demos')) fail('the demos can\'t run');
let state = await running('demos');
let frame = await state.read();
if (frame.width !== 1920 || frame.height !== 1200) {
  fail(`a frame of ${frame.width} by ${frame.height}`);
}
if (colors(frame) < 8) fail('the demos\' frame is all but one color');
const sizes = [];
const { resize } = state.app;
state.app.resize = (...size) => {
  sizes.push(size.join(' '));
  resize(...size);
};
// SDL's units are pixels on X11, and the desktop's own on a Mac
const units = shown.zoom;
window.setSize(800 * units, 520 * units);
await until(() => window.width === 800 * units, 'the window is no other size');
await wait(200);
frame = await state.read();
if (frame.width !== window.pixelWidth || frame.height !== window.pixelHeight) {
  fail(`a frame of ${frame.width} by ${frame.height}, of a window resized`);
}
if (sizes.at(-1) !== '800 520 2') {
  fail(`an app was told its size as ${sizes.at(-1)}`);
}
if (state.stopped) fail(`a window resized: ${state.stopped}`);
window.setSize(960 * units, 600 * units);
await until(() => window.width === 960 * units, 'the window is not as it was');
await wait(200);
state.app.resize = resize;

// keys, as the app is told them
const told = [];
const { key: down, keyUp: up } = state.app;
state.app.key = (...what) => { told.push(['down', ...what]); down(...what); };
state.app.keyUp = (...what) => { told.push(['up', ...what]); up(...what); };
const typed = key('a', { shift: true });
window.emit('keyDown', typed);
window.emit('textInput', { text: 'A' });
window.emit('keyUp', { ...typed, shift: false });
// one whose text never comes is told by its name, a moment later
const mute = key('q');
window.emit('keyDown', mute);
await wait(80);
window.emit('keyUp', mute);
// one with a code of its own, and one that the window is left with
const arrow = key('down');
window.emit('keyDown', arrow);
window.emit('keyUp', arrow);
const held = key('up');
window.emit('keyDown', held);
window.emit('keyDown', { ...held, repeat: true });
window.emit('blur', {});
// a key that is held down says that it is pressed again, not twice
const wanted = 'down 65 1 false,up 65 0,down 113 0 false,up 113 0,'
  + 'down 4 0 false,up 4 0,down 3 0 false,down 3 0 true,up 3 0';
const got = told.map((t) => t.join(' ')).join(',');
if (got !== wanted) fail(`keys were told as ${got}`);
state.app.key = down;
state.app.keyUp = up;

// to a game, by a click on its card: the second of them, once the
// arrows above have left the first one chosen again
window.emit('keyDown', key('home'));
await wait(100);
await click(480, 198);
await until(() => shown.state && shown.state !== state, 'no app was left for');
state = await running('the game');
if (!shown.sound) fail('the game has no sound side');
await click(480, 300);
const fire = key('space');
window.emit('keyDown', fire);
window.emit('textInput', { text: ' ' });
await wait(1200);
window.emit('keyUp', fire);
const heard = await shown.sound.told();
if (heard.frames < 20000 || !(heard.loudest > 0.01) || heard.loudest > 1) {
  fail(`the game's sound: ${JSON.stringify(heard)}`);
}
if (state.stopped) fail(`the game stopped: ${state.stopped}`);

// back, and to an app that runs threads
const game = state;
window.emit('keyDown', key('left', { alt: true }));
await until(() => shown.state && shown.state !== game,
            'nothing was gone back to');
state = await running('the demos, again');
if (shown.sound) fail('the game\'s sound is still there');
await shown.run('galaxy');
state = await running('galaxy');
await until(() => state.records > 1000, 'galaxy draws no bodies');

// an app that lists a folder of the tree's, and says by its log what
// it found, which is kept here as it is printed
const logged = [];
const { log } = console;
console.log = (...line) => {
  logged.push(line.join(' '));
  log(...line);
};
await shown.run('folders');
state = await running('folders');
console.log = log;
const listed = 'listed: B.txt 4 a.txt 2 inner/ -1; inner: c.txt 4; '
  + 'a file: none; nothing: none; times 1';
if (!logged.includes(listed)) {
  fail(`a folder's list was said as: ${logged.join(' | ')}`);
}

// and the console, in a thread of its own: what is typed is built and
// run, and what it draws is in the pane, where the session draws
await shown.run('console-shaded');
state = await running('the console');
await until(() => state.made >= 2, 'the session gave its host no shader');
await wait(300);
// a statement typed, and entered
const enter = (text) => {
  for (const c of text) {
    const one = key(c);
    window.emit('keyDown', one);
    window.emit('textInput', { text: c });
    window.emit('keyUp', one);
  }
  window.emit('keyDown', key('return'));
};
enter('(impl (app-draw [w f32] [h f32]) '
      + '(fill-box 0.0 0.0 w h (rgb #xff0000)))');
// the color of the pane, or why no frame comes
const painted = async () => {
  const read = await Promise.race([state.read(), wait(2000)]);
  if (!read) return state.stopped ? `stopped: ${state.stopped}` : 'no frame';
  const { width, data } = read;
  const at = 4 * (Math.round(0.75 * width)
                  + width * Math.round(0.3 * window.pixelHeight));
  return data.slice(at, at + 3).join(' ');
};
let pane = '';
for (let tries = 0; tries < 100 && pane !== '255 0 0'; tries++) {
  await wait(100);
  pane = await painted();
}
if (pane !== '255 0 0') fail(`the console's pane is ${pane}, not painted`);
if (state.stopped) fail(`the console stopped: ${state.stopped}`);
// a library whose paint reads a memory that the session binds as its
// next frame is presented: the pane is drawn on, blue
enter('(import (ggg image))');
await wait(900);
enter('(impl (app-draw [w f32] [h f32]) '
      + '(fill-box 0.0 0.0 w h (rgb #x0000ff)))');
for (let tries = 0; tries < 100 && pane !== '0 0 255'; tries++) {
  await wait(100);
  pane = await painted();
}
if (pane !== '0 0 255') {
  fail(`the console's pane is ${pane} once (ggg image) is imported`);
}

console.log('a window with no browser runs the apps: frames at its size, \
in the desktop\'s units, keys as a browser tells them, an app left for \
another and gone back to, \
a game heard, threads, a folder listed, and the console with its compiler, \
which draws on by a library\'s memory');
// Node ends once the window is closed
shown.close();
