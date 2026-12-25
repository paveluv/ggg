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
// A session that says something is to be heard (ggg/sound.schwa) is
// heard as a module is, by a sound side of its own: an instance of its
// pieces, made again in the thread that the browser has for a sound
// device, with a memory of its own (host/web/ggg-sound.js). A session
// that says nothing has none. The first thing it says asks the page for
// one, and is held here until the page answers. Once someone has
// pressed a key or a button, as a browser lets a page be heard then, the
// page makes it and gives this thread a port to it: the session's
// pieces go there, those so far and those to come, and then what the
// session says, straight from here. Before then the page answers that
// there is none yet, and what was said is not heard; it makes the sound
// side at the next press.
//
// A window that isn't seen, as the core's own session's isn't, or any
// while the page is hidden, is given no frames, as a page that isn't
// seen is not: the GPU draws nothing for it. Nor is one that the page
// stopped, until it is to go on: the frame that was being made is done
// first, and the session's statements run as ever.
//
// The page sends it, in this order:
//   { begin: { canvas, size, headless, number, origin, hidden, args } }
//                                its canvas, as an OffscreenCanvas, and
//                                its size: across, down, and pixels to
//                                one of those; when the page's clock
//                                began; whether it is hidden; and the
//                                arguments that its app is run with
//   { port }                     the port to the core
// and from then on what happens: { size }, { pointer }, { key },
// { keyUp }, { wheel }, { paste }, { hidden }, each with what a place
// tells ggg.js of it, and when it happened by the page's clock;
// { read: true } for its next frame's pixels;
// { sound } a port to the sound side, once there is one, or
// { unheard } if there is none yet; { board }, what the page tells
// of its windows and of the apps of other pages, twice a second once
// the session asked for it (ggg/watch.schwa); { stop } true to be given
// no more frames, or false only to be answered; { goOn } to be given
// frames again; to the desktop's own session, { windows: [what,
// ...], text }, what it is to be told of the windows (ggg/windows.schwa),
// with a text if it is told one, { face: { number, canvas, size } } a
// canvas for one of its faces (ggg/faces.schwa), or without one the size
// that there is to be of it, in pixels, [0, 0] while it isn't shown, and
// { readFace } a face's number, for its pixels; and to a console's,
// { sessions: { what, text, of } }, what it is told of another window's
// session (ggg/sessions.schwa), `of` being numbers.
// It sends the page what the session says: { said: { kind, text } } a
// line of the kinds that ggg-session.js has, { ran } when it has done
// what one message of the core's had it do, a statement's say, { word }
// the word that what runs looks at, which the page raises to stop it,
// { answered } a { stop }, with when by the page's clock, as soon as
// nothing that runs keeps it from it, { cursor }, { open } an app to
// open in a window of its own, { stopped }, { failed }, { counts } twice
// a second: of frames, and what the session did since the last, as
// ggg.js tells it (state.span), when each frame was begun by the page's
// clock, and whether it still draws (`drawing`), or has stopped by a
// trap; { pixels } as asked, { facePixels } too, { heard } once the
// session says something is to be heard, { watching } once it first
// asks what the page tells of the apps, { offered } what a copy would
// take now, { windows } what it has done with the windows, which the
// page hears of the desktop's own session alone, and { sessions } what
// a console asks of another window's session.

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
let watching = false;                   // the session asked what the page
let board = null;                       // tells of the apps, and its last
// How much later this thread's clock began than the page's: a worker
// counts time from when it was made. What happens, the page tells with
// when by its own clock, and that is told to the app by this one's.
let apart = 0;
let unseen = false;                     // the window isn't seen, or it
let stopped = false;                    // was stopped; and the frame that
let held = null;                        // waits until neither is so
const here = (told, at) => {
  if (told[at] !== undefined) told[at] -= apart;
  return told;
};

// Asks for the frame that waited, if there may be frames again.
function resume() {
  if (unseen || stopped || !held) return;
  const f = held;
  held = null;
  place.frame(f);
}

// The session's sound side, once the page has made it: the port to it,
// by which it is sent the session's pieces, those so far and those to
// come; whether the page was asked for one, and what is said meanwhile,
// until it answers.
const heard = { port: null, asked: false, held: null };

// A piece that the session made: its sound side is to have it too.
function made(library, module) {
  heard.port?.postMessage({ piece: [library, module] });
}

// Records that the session says are to be heard: to its sound side.
function say(records) {
  if (heard.port) heard.port.postMessage({ records }, [records.buffer]);
  else if (heard.held) heard.held.push(records);
  else if (!heard.asked) {
    heard.asked = true;
    heard.held = [records];
    postMessage({ heard: true });
  }
}

// The canvases that a desktop's session draws its faces on, by their
// numbers (ggg.js, face): each with its size, which the page says, and
// how often it was made anew.
const faces = new Map();

function faceSized({ number, canvas: its, size: [across, down] }) {
  if (its) {
    faces.set(number, { canvas: its, context: null, era: 0, width: 0,
                        height: 0, texture: null });
  }
  const f = faces.get(number);
  if (!f || (f.width === across && f.height === down)) return;
  Object.assign(f, { width: across, height: down, era: f.era + 1 });
  // one that isn't shown is a pixel, and its room given back
  f.canvas.width = Math.max(1, across);
  f.canvas.height = Math.max(1, down);
}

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
  // the window's size, and its canvas's, which the page may make bigger
  // than the window: a canvas is made anew whenever it is given another
  // size, and so only now and then, and the frame is drawn in its top
  // left corner (ggg.js)
  size() {
    const [w, h, scale, across = w, down = h] = size;
    const width = Math.max(1, Math.round(across * scale));
    const height = Math.max(1, Math.round(down * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    return [w, h, scale];
  },
  // a worker that has a canvas is given frames as a page is (ggg.js
  // keeps when each was begun, for the page to count those it missed),
  // but none while it isn't seen or is stopped
  frame(f) {
    const timed = (t) => {
      if (unseen || stopped) {
        held = f;
        return;
      }
      f(t);
    };
    return self.requestAnimationFrame
      ? requestAnimationFrame(timed)
      : setTimeout(() => timed(performance.now()), 16);
  },
  listen(given) {
    to = given;
  },
  cursor: (how) => postMessage({ cursor: how }),
  offered: (text) => postMessage({ offered: text }),
  windows: (what) => postMessage({ windows: what }),
  face(number, device, format, usage) {
    const f = faces.get(number);
    if (!f || !f.width) return null;
    if (!f.context) {
      f.context = f.canvas.getContext('webgpu');
      f.context.configure({
        device, format, alphaMode: 'premultiplied', usage,
      });
      f.texture = () => f.context.getCurrentTexture();
    }
    return f;
  },
  sessions: (what) => postMessage({ sessions: what }),
  // what the page tells of the apps, which it is asked for once
  watch() {
    if (!watching) {
      watching = true;
      postMessage({ watching: true });
    }
    return board;
  },
  // what the session says is to be heard goes to its sound side: the
  // page sees to the device, and to its waking
  sound: () => ({ say, wake() {}, hide() {} }),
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
    made,
  });
  for (const data of early.splice(0)) fromCore({ data });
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
// this session, each its words; or the numbers of pieces to forget.
function fromCore({ data }) {
  if (!had) early.push(data);
  else if (data.forget) had.forget(data.forget);
  else had.lines(data.lines);
}

self.onmessage = async ({ data }) => {
  if (data.begin) {
    ({ canvas, size } = data.begin);
    unseen = !!data.begin.hidden;
    apart = performance.timeOrigin - data.begin.origin;
    try {
      state = await boot(place, null, {
        session: app, headless: data.begin.headless, args: data.begin.args,
        stopped: (reason) => postMessage({ stopped: reason }),
      });
      // and the page is told of its frames, twice a second
      setInterval(() => {
        const span = state.span();
        span.times = span.times.map((t) => t + apart);
        postMessage({
          counts: { frames: state.frames, records: state.records,
                    drawing: !!had?.drawing, ...span },
        });
      }, 500);
    } catch (e) {
      postMessage({ failed: e.message });
    }
  } else if (data.port) {
    data.port.onmessage = fromCore;
  } else if (data.size) {
    size = data.size;
    to?.resized();
  } else if (data.pointer) to?.pointer(...here(data.pointer, 4));
  else if (data.key) to?.key(...here(data.key, 2));
  else if (data.keyUp) to?.keyUp(...here(data.keyUp, 2));
  else if (data.wheel) to?.wheel(...here(data.wheel, 2));
  else if (data.paste !== undefined) to?.paste(data.paste);
  else if (data.board) ({ board } = data);
  else if (data.windows) {
    const [what, ...args] = data.windows;
    const name = `windows-${what}`;
    if (data.text === undefined) had?.tellTo('(ggg windows)', name, ...args);
    else had?.tellText('(ggg windows)', name, data.text, ...args);
  } else if (data.face) faceSized(data.face);
  else if (data.readFace !== undefined) {
    postMessage({ facePixels: await state.readFace(data.readFace) });
  } else if (data.sessions) {
    const { what, text, of } = data.sessions;
    const name = `sessions-${what}`;
    if (text === undefined) had?.tellTo('(ggg sessions)', name, ...of);
    else had?.tellText('(ggg sessions)', name, text, ...of);
  }
  else if (data.hidden !== undefined) {
    unseen = data.hidden;
    to?.hidden(unseen);
    resume();
  } else if (data.stop !== undefined) {
    if (data.stop) {
      stopped = true;
      had?.rest(true);
    }
    postMessage({ answered: performance.now() + apart });
  } else if (data.goOn) {
    stopped = false;
    had?.rest(false);
    // what it draws may have been broken off
    had?.again();
    resume();
  }
  else if (data.sound) {
    heard.port = data.sound;
    for (const piece of had.pieces) {
      heard.port.postMessage({ piece });
    }
    for (const records of heard.held ?? []) say(records);
    heard.held = null;
  } else if (data.unheard) heard.held = null;
  else if (data.read) {
    const { width, height, data: pixels } = await state.read();
    postMessage({ pixels: { width, height, data: pixels } },
                [pixels.buffer]);
  }
};
