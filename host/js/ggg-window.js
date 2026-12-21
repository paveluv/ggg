// host/js/ggg-window.js - a session of a tree in a window of a desktop:
// what the worker of each window runs (host/web/desktop.js). The session
// is a thread of its own, with its own memory and table of functions,
// its own GPU device, and its own canvas, which the page handed over: it
// draws its frames there itself, as the screen is ready for each, with
// no thread between it and the screen. So a window's frame is not a
// frame later than its app's.
//
// Its code comes from the desktop's core (ggg-core.js), the compiler of
// the tree, a statement at a time, by a port of its own: pieces, each a
// module that the core made once of its bytes for all the sessions it
// is for; what to run; and the session's shaders, which the core wrote
// for it, of what it can name. The session's host (ggg-session.js) makes
// and runs them, as it does a session's in the console, and ggg.js
// draws what it draws, in place of a module's (boot, options.session).
// Once the session has the shell (ggg/shell.schwa), and its app has
// given the shell's hooks their bodies, it is an app: it is asked for
// frames, and told the size of its window, the keys and the pointer, as
// a module is.
//
// The page sends it, in this order:
//   { begin: { canvas, size, headless, number } }  its canvas, as an
//                                OffscreenCanvas, and its size: across,
//                                down, and pixels to one of those
//   { port }                     the port to the core
// and from then on what happens: { size }, { pointer }, { key },
// { keyUp }, { wheel }, { paste }, { hidden }, each with what a place
// tells ggg.js of it; and { read: true } for its next frame's pixels.
// It sends the page what the session says: { said: { kind, text } } a
// line of the kinds that ggg-session.js has, { ran } when a statement
// is done, { word } the word that what runs looks at, which the page
// raises to stop it, { cursor }, { open } an app to open in a window of
// its own, { stopped }, { failed }, { counts } of frames now and then,
// and { pixels } as asked.

import { boot } from './ggg.js';
import { session } from './ggg-session.js';

let canvas = null;
let size = [1, 1, 1];
let to = null;                          // what the place tells, once it
                                        // listens
let had = null;                         // the session's host, once boot
                                        // has made it
const early = [];                       // what the core sent before it
let state = null;

// The window as the place of an app (ggg.js): what a page is, but that
// the canvas is in this thread, and what happens comes as messages.
const place = {
  gpu: navigator.gpu,
  surface(device, usage) {
    const format = navigator.gpu.getPreferredCanvasFormat();
    const context = canvas.getContext('webgpu');
    context.configure({ device, format, alphaMode: 'opaque', usage });
    return { format, texture: () => context.getCurrentTexture() };
  },
  size() {
    const [w, h, scale] = size;
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    return [w, h, canvas.width / w];
  },
  // a worker that has a canvas is given frames as a page is
  frame: (f) => (self.requestAnimationFrame
    ? requestAnimationFrame(f)
    : setTimeout(() => f(performance.now()), 16)),
  listen(given) {
    to = given;
  },
  cursor: (how) => postMessage({ cursor: how }),
  // what a page leaves for, a desktop opens in another window
  open: (name) => postMessage({ open: name }),
  async picture(url) {
    const got = await fetch(url);
    if (!got.ok) throw new Error(`${got.status}`);
    const picture = await createImageBitmap(
      await got.blob(), { premultiplyAlpha: 'premultiply' });
    const { width, height } = picture;
    return {
      width, height,
      onto: (device, texture) => device.queue.copyExternalImageToTexture(
        { source: picture }, { texture, premultipliedAlpha: true },
        [width, height]),
    };
  },
};

// The app, as ggg.js calls it: the session, whose shell is asked for a
// frame of the window's size as the screen is ready for one, once
// nothing else of the session's runs.
function app(host) {
  had = session({
    string: () => '',
    said: (kind, text) => postMessage({ said: { kind, text } }),
    ran: () => postMessage({ ran: true }),
    imports: host.imports,
    shader: host.shader,
    word: (buffer, at) => postMessage({ word: { buffer, at } }),
  });
  for (const lines of early.splice(0)) had.lines(lines);
  let [w, h, scale] = size;
  return {
    resize(...now) {
      [w, h, scale] = now;
    },
    init() {},
    frame: (t) => had.pane(w, h, scale, t),
    pointer: (what, x, y, button) => had.point(what, x, y, button),
    key: (key, held) => had.tell('key', key, held),
    keyUp: (key, held) => had.tell('key-up', key, held),
    wheel: (dx, dy) => had.tell('wheel', dx, dy),
    paste: (text) => had.paste(text),
    read: (id, at, bytes) => had.read(id, at, bytes),
    timed: (what) => had.timed(what),
  };
}

// What the core sends: lines of what the compiler answered that are for
// this session, each its words.
function fromCore({ data }) {
  if (had) had.lines(data.lines);
  else early.push(data.lines);
}

self.onmessage = async ({ data }) => {
  if (data.begin) {
    ({ canvas, size } = data.begin);
    try {
      state = await boot(place, null, {
        session: app, headless: data.begin.headless,
        stopped: (reason) => postMessage({ stopped: reason }),
      });
      // and the page is told how many frames it drew, now and then
      setInterval(() => postMessage({
        counts: { frames: state.frames, records: state.records },
      }), 500);
    } catch (e) {
      postMessage({ failed: e.message });
    }
  } else if (data.port) {
    data.port.onmessage = fromCore;
  } else if (data.size) {
    size = data.size;
    to?.resized();
  } else if (data.pointer) to?.pointer(...data.pointer);
  else if (data.key) to?.key(...data.key);
  else if (data.keyUp) to?.keyUp(...data.keyUp);
  else if (data.wheel) to?.wheel(...data.wheel);
  else if (data.paste !== undefined) to?.paste(data.paste);
  else if (data.hidden !== undefined) to?.hidden(data.hidden);
  else if (data.read) {
    const { width, height, data: pixels } = await state.read();
    postMessage({ pixels: { width, height, data: pixels } },
                [pixels.buffer]);
  }
};
