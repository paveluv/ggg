// host/node-sdl/run.mjs - runs a module of the stack in a window, with no
// browser:
//   node host/node-sdl/run.mjs [app] [--size WxH] [--scale N]
//     [--fullscreen] [--mute] [-- ARGS...]
// `app` is the name of a built module, out of out/ (./build makes them),
// or the path of one; the directory of them if none is named. The apps
// that it leaves for are found beside it. The window is as big as
// --size says, in the desktop's units, or fills the screen; --scale is
// the screen's pixels to one of those, where the desktop's own is not
// what is wanted; with --mute nothing is heard. What follows -- is the
// app's own, the arguments that it is run with.

import { dirname, basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { opened } from './window.mjs';

const all = process.argv.slice(2);
const apart = all.indexOf('--');
const args = apart < 0 ? all : all.slice(0, apart);
const given = apart < 0 ? [] : all.slice(apart + 1);
const flag = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? null : args.splice(at, 2)[1] ?? '';
};
const has = (name) => {
  const at = args.indexOf(name);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
};
const [width, height] = (flag('--size') ?? '960x600').split('x').map(Number);
const scale = Number(flag('--scale')) || undefined;
const fullscreen = has('--fullscreen');
const mute = has('--mute');
const app = args[0] ?? 'demos';

// the tree that this file is in: its built modules, and the files that
// an app with a compiler in it reads
const tree = new URL('../../', import.meta.url);
const named = !/[/\\]|\.wasm$/.test(app);
const modules = named ? new URL('out/', tree)
  : pathToFileURL(`${dirname(resolve(app))}/`);

// Node ends once the window is closed
const shown = await opened({
  modules, files: tree.href, title: app, width, height, scale, fullscreen,
  mute, args: given,
});
await shown.run(named ? app : basename(app, '.wasm'));
