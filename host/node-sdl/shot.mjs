// host/node-sdl/shot.mjs - runs an app in a window that is never shown,
// with nothing heard, and takes a picture of it:
//
//   node host/node-sdl/shot.mjs APP [PNG] [options] [-- ARGS...]
//     --ms N        how long to let it run first (1500)
//     --size WxH    the window, in the units an app is told (960x600)
//     --scale N     the screen's pixels to one of those (1): the picture
//                   is that many times the size
//     --do STEPS    what to do before the picture, separated by commas:
//                   move:X:Y, click:X:Y, right:X:Y, key:NAME, up:NAME,
//                   type:TEXT, wheel:DY, wait:MS, resize:W:H, and back,
//                   which is Alt and the left arrow
//     --show        the window is shown
//     --sound       what is heard is heard: a sound device is opened
//     -- ARGS...    the arguments that the app is run with
//
// The steps are told to the window as SDL tells them, so the host's own
// reading of keys and mouse is what is tried; where the mouse is, is
// said in the app's units. A key's NAME is SDL's:
// left right up down return escape space, or a character; a key that
// goes down by `key` stays down until `up` says it is up. The picture
// is the frame as the GPU drew it, read back by the host. What the app
// logs is printed, and then the frames and records the host counted,
// and what the app's sound made.

import { writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { opened } from './window.mjs';

const all = process.argv.slice(2);
const apart = all.indexOf('--');
const args = apart < 0 ? all : all.slice(0, apart);
const given = apart < 0 ? [] : all.slice(apart + 1);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const ms = Number(option('ms', 1500));
const [width, height] = option('size', '960x600').split('x').map(Number);
const scale = Number(option('scale', 1));
const steps = option('do', '').split(',').filter(Boolean);
const show = flag('show');
const sound = flag('sound');
const [app, png] = args;
if (!app) {
  console.error('usage: node host/node-sdl/shot.mjs APP [PNG] [options]');
  process.exit(2);
}

// by its name, out of out/, or by its path, as run.mjs has it
const tree = new URL('../../', import.meta.url);
const named = !/[/\\]|\.wasm$/.test(app);
const shown = await opened({
  modules: named ? new URL('out/', tree)
    : pathToFileURL(`${dirname(resolve(app))}/`),
  files: tree.href, title: app, width, height, scale, hidden: !show,
  mute: !sound, args: given,
});
const { window } = shown;
const wait = (time) => new Promise((done) => setTimeout(done, time));

// A key as SDL says one: where it is on the keyboard, and its name.
// The place is made up, one for each name.
const places = new Map();
const keyed = (name) => {
  if (!places.has(name)) places.set(name, 1000 + places.size);
  return { key: name, scancode: places.get(name), repeat: false };
};

async function did(step) {
  const [what, ...rest] = step.split(':');
  // SDL says where the mouse is in its own units
  const [x, y] = rest.map((n) => Number(n) * shown.zoom);
  const name = rest.join(':');
  if (what === 'wait') await wait(Number(rest[0]));
  else if (what === 'move') window.emit('mouseMove', { x, y });
  else if (what === 'click' || what === 'right') {
    const button = what === 'click' ? 1 : 3;
    window.emit('mouseMove', { x, y });
    window.emit('mouseButtonDown', { x, y, button });
    await wait(60);
    window.emit('mouseButtonUp', { x, y, button });
  } else if (what === 'wheel') {
    window.emit('mouseWheel', { dx: 0, dy: Number(rest[0]) });
  } else if (what === 'key') {
    window.emit('keyDown', keyed(name));
    // a key that types says its text next
    if (name === 'space') window.emit('textInput', { text: ' ' });
    else if ([...name].length === 1) window.emit('textInput', { text: name });
  } else if (what === 'up') window.emit('keyUp', keyed(name));
  else if (what === 'back') {
    window.emit('keyDown', { ...keyed('left'), alt: true });
    window.emit('keyUp', { ...keyed('left'), alt: true });
  } else if (what === 'resize') window.setSize(x, y);
  else if (what === 'type') {
    for (const c of name) {
      window.emit('keyDown', keyed(c.toLowerCase()));
      window.emit('textInput', { text: c });
      window.emit('keyUp', keyed(c.toLowerCase()));
      await wait(10);
    }
  } else throw new Error(`${step} is not a step`);
  await wait(40);
}

// Returns the status to end with: 0 if the app ran, and still does.
async function shot() {
  if (!await shown.run(named ? app : basename(app, '.wasm'))) return 1;
  await wait(ms);
  for (const step of steps) await did(step);
  const state = shown.state;
  if (png && state) {
    const { width: w, height: h, data } = await Promise.race([
      state.read(), wait(3000).then(() => ({})),
    ]);
    if (data) {
      const sheet = createCanvas(w, h);
      const pen = sheet.getContext('2d');
      const image = pen.createImageData(w, h);
      image.data.set(data);
      pen.putImageData(image, 0, 0);
      writeFileSync(png, sheet.toBuffer('image/png'));
    } else console.log('no frame was drawn to take a picture of');
  }
  const said = { frames: state?.frames, records: state?.records };
  if (state?.refused) said.refused = state.refused;
  if (shown.sound) said.sound = await shown.sound.told();
  console.log(JSON.stringify(said));
  if (state?.stopped) console.log(`stopped: ${state.stopped}`);
  return state && !state.stopped && !state.refused ? 0 : 1;
}

// Node ends once the window is closed, with that status
process.exitCode = await shot();
shown.close();
