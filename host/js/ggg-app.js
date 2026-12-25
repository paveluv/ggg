// host/js/ggg-app.js - a module of the stack in a thread of its own: what
// this worker runs when the page (ggg.js) has an app that is
// interruptible; the page, or the window that is in a page's place
// (host/node-sdl/). The page's thread has the GPU and the keys. This one
// has the module: it is sent what happens, calls what the module
// exports for it, and sends back each frame to draw, the records as
// the module wrote them. The glyphs are drawn here, where the module
// asks their sizes, and the rows of them that are new go with a frame.
//
// A module that reads files, as a compiler does its libraries, reads
// them from the tree that the page came from, each fetched once; under
// Node, from the tree on the disk, where it lists a folder too
// (ggg-file.js). One
// that has a session in it (ggg-session.js) is given the group
// "session", and exports what the session tells it by: "said", with a
// kind of line, after the line was written where "room" said, and
// "ran".
//
// What a session draws is a layer of its own, the pane: the session's
// code has the GPU and fonts as an app has them, its frames are kept
// here, and the last of them goes to the page with each frame of the
// app's, to be drawn over it in the part of the screen that the app
// says.

import { importsOf, stringAt, threadGroups, why } from './ggg-thread.js';
import { args, files } from './ggg-file.js';
import { Net, netGroups } from './ggg-net.js';
import { fonts } from './ggg-font.js';
import { session, waits } from './ggg-session.js';
import { boardWrite } from './ggg-watch.js';

const RECORD_BYTES = 32;

let app;                        // what the module exports
let memory;                     // the module's
let stopped = null;             // why the module stopped, if it has
let framed = false;             // the frame being made was sent
let scale = 1;                  // device pixels to one of the screen's
let clock = null;               // the time, where frames are stepped

// The pane: where it is on the screen, in device pixels, or null while
// it is not shown; the session's last frame, if the page has not had
// it; and the session's glyphs.
const pane = { view: null, fresh: null, glyphs: null };

// What a module does with buffers of its own on the GPU and with its
// shaders that compute (ggg/gpu.schwa), in a layer: the page's thread
// has the GPU, and is sent each in turn, ahead of the frame it is for.
let buffers = 0;                // made so far, by any layer
let mostWords = 0;              // the biggest buffer the GPU has, in words
let took = -1;                  // how long the last frame that was timed
                                // took to make, as the page says with
                                // each it asks for
let timed = false;              // the app asked that, and the next frame
                                // is to be timed (ggg.js)
// how long what happened took to be seen, as the page says with each
// frame it asks for (ggg.js): to the present, to the screen, each the
// sum and how many, since the app last asked
const lately = [[0, 0], [0, 0]];
let within = null;              // the session that the app has, if any
// What the page tells of the apps it runs, and of those it hears of,
// for an app that watches them (ggg/watch.schwa): the page is asked
// once, and sends it with a frame whenever it is new; and what the app
// was last given of it.
let watching = false;
let board = null;
let watched = null;
const gpuOf = (layer, memoryOf, text, glyphsOf) => ({
  shading: () => 1,             // the page's GPU takes WGSL
  buffer(words) {
    buffers++;
    postMessage({ gpu: { layer, op: 'buffer', args: [buffers, words] } });
    return buffers;
  },
  write(id, at, from, words) {
    // an address past 2 GB comes as a number below 0, here and below
    const copy =
      new Uint8Array(memoryOf().buffer, from >>> 0, words * 4).slice();
    postMessage({ gpu: { layer, op: 'write', args: [id, at, copy] } },
                [copy.buffer]);
  },
  // the words come later, as a message from the page
  read: (id, at, words) =>
    postMessage({ gpu: { layer, op: 'read', args: [id, at, words] } }),
  free: (id) => postMessage({ gpu: { layer, op: 'free', args: [id] } }),
  bind: (name, id) =>
    postMessage({ gpu: { layer, op: 'bind', args: [text(name), id] } }),
  compute: (by, across, down, a, b, c, d) => postMessage({
    gpu: { layer, op: 'compute', args: [by, across, down, 1, [a, b, c, d]] },
  }),
  'compute-deep': (by, across, down, deep, a, b, c, d) => postMessage({
    gpu: {
      layer, op: 'compute', args: [by, across, down, deep, [a, b, c, d]],
    },
  }),
  'compute-by': (by, counts, at, a, b, c, d) => postMessage({
    gpu: {
      layer, op: 'compute',
      args: [by, 0xffffffff, 0xffffffff, 0xffffffff, [a, b, c, d], counts, at],
    },
  }),
  'draw-by': (...args) => postMessage({ gpu: { layer, op: 'drawBy', args } }),
  'draw-from': (...args) =>
    postMessage({ gpu: { layer, op: 'drawFrom', args } }),
  'pass-draw-by': (...args) =>
    postMessage({ gpu: { layer, op: 'passDrawBy', args } }),
  'pass-draw-from': (...args) =>
    postMessage({ gpu: { layer, op: 'passDrawFrom', args } }),
  'pass-view': (...args) =>
    postMessage({ gpu: { layer, op: 'passView', args } }),
  'pass-clip': (...args) =>
    postMessage({ gpu: { layer, op: 'passClip', args } }),
  'pass-stencil': (...args) =>
    postMessage({ gpu: { layer, op: 'passStencil', args } }),
  'pass-constant': (...args) =>
    postMessage({ gpu: { layer, op: 'passConstant', args } }),
  'read-texture': (...args) =>
    postMessage({ gpu: { layer, op: 'readTexture', args } }),
  image(path) {
    buffers++;
    postMessage({ gpu: { layer, op: 'image', args: [buffers, text(path)] } });
    return buffers;
  },
  time: (by) => postMessage({ gpu: { layer, op: 'time', args: [by] } }),
  frame: (...args) => postMessage({ gpu: { layer, op: 'frame', args } }),
  'frame-keep': (...args) =>
    postMessage({ gpu: { layer, op: 'frameKeep', args } }),
  'most-words': () => mostWords,
  took() {
    timed = true;
    return took;
  },
  draw: (...args) => postMessage({ gpu: { layer, op: 'draw', args } }),
  // textures, and passes that draw on them
  texture(kind, ...what) {
    buffers++;
    postMessage({
      gpu: { layer, op: 'texture', args: [buffers, text(kind), ...what] },
    });
    return buffers;
  },
  paint(id, level, which, from, bytes, w, h) {
    const copy = new Uint8Array(memoryOf().buffer, from >>> 0, bytes).slice();
    const args = [id, level, which, copy, w, h];
    postMessage({ gpu: { layer, op: 'paint', args } }, [copy.buffer]);
  },
  mips: (id) => postMessage({ gpu: { layer, op: 'mips', args: [id] } }),
  pass: (...args) => postMessage({ gpu: { layer, op: 'pass', args } }),
  'pass-also': (...args) =>
    postMessage({ gpu: { layer, op: 'passAlso', args } }),
  'pass-resolve': (...args) =>
    postMessage({ gpu: { layer, op: 'passResolve', args } }),
  'pass-draw': (...args) =>
    postMessage({ gpu: { layer, op: 'passDraw', args } }),
  // the glyphs that were drawn since the frame before go first: the pass
  // may draw text
  'pass-end': () => {
    const fresh = glyphsOf().drawn();
    if (fresh) {
      postMessage({ gpu: { layer, op: 'glyphs', args: [fresh] } },
                  [fresh.coverage.buffer]);
    }
    postMessage({ gpu: { layer, op: 'passEnd', args: [] } });
  },
});

// Returns the frame's records and then its extras, in bytes of their
// own, as the page is sent a layer.
function copied(from, recordsAt, count, extrasAt, words) {
  const records = count * RECORD_BYTES;
  const bytes = new Uint8Array(records + words * 4);
  bytes.set(new Uint8Array(from.buffer, recordsAt >>> 0, records));
  bytes.set(new Uint8Array(from.buffer, extrasAt >>> 0, words * 4), records);
  return { bytes, recordsAt: 0, count, extrasAt: records, words };
}

// The module has stopped: nothing of it is called from here on.
function stop(reason) {
  if (stopped) return;
  stopped = reason;
  postMessage({ stopped: reason });
}

// Calls a function of the module's, unless the module has stopped; and
// if it stops here, says so.
function call(f, ...args) {
  if (stopped) return undefined;
  try {
    return f(...args);
  } catch (e) {
    stop(why(e));
    return undefined;
  }
}

// Gives the module a text: writes it where the module has room for it.
function give(text) {
  const bytes = new TextEncoder().encode(text);
  const at = call(app.room, bytes.length);
  if (at === undefined) return;
  new Uint8Array(memory.buffer, at >>> 0, bytes.length).set(bytes);
}

async function begin({
  module, memory: given, files: base, stepped, mostWords: most,
  args: told = [],
}) {
  if (stepped) clock = 0;
  mostWords = most;
  memory = given;
  const string = (at) => stringAt(memory, at);
  const glyphs = fonts(string, () => memory);
  const own = threadGroups(module, () => memory, stop, () => clock);
  // its connections, which end with this worker
  const network = netGroups(new Net(), () => memory, string);
  const groups = {
    ...own,
    // the pointer is the page's to show or hide
    host: {
      ...own.host,
      random: network.random,
      pointer: (shown) => postMessage({ pointer: shown }),
      latency(to) {
        const of = lately[to ? 1 : 0];
        const mean = of[1] ? of[0] / of[1] : 0;
        of[0] = of[1] = 0;
        return mean;
      },
    },
    watch: {
      read(at, room) {
        if (!watching) {
          watching = true;
          postMessage({ watching: true });
        }
        if (!board || board === watched) return 0;
        const size = boardWrite(board, memory.buffer, at, room);
        if (size <= room) watched = board;
        return size;
      },
    },
    gpu: {
      ...gpuOf('app', () => memory, string, () => glyphs),
      // the app's frame, and over it the pane: the session's last
      // frame, or only where it is if the page has that frame already
      submit(by, recordsAt, count, extrasAt, words, clear) {
        const layers = [{
          name: 'app', shader: by, drawn: glyphs.drawn(),
          ...copied(memory, recordsAt, count, extrasAt, words),
        }];
        if (pane.view) {
          layers.push({ name: 'pane', view: pane.view,
                        drawn: pane.glyphs?.drawn(), ...pane.fresh });
          pane.fresh = null;
        }
        postMessage({ frame: { layers, clear, timed } }, layers.flatMap(
          (l) => [l.bytes?.buffer, l.drawn?.coverage.buffer].filter(Boolean)));
        framed = true;
        timed = false;
      },
    },
    font: { load: glyphs.load, glyph: glyphs.glyph, reset: glyphs.reset },
    clip: { offer: (s) => postMessage({ offer: string(s) }) },
    // what is to be heard goes by way of the page (ggg-sound.js)
    sound: {
      send(at, n) {
        const copy = new Uint8Array(memory.buffer, at >>> 0, n).slice();
        postMessage({ sound: copy }, [copy.buffer]);
      },
    },
    file: files(base, string, () => memory),
    args: args(told, () => memory),
    net: network.net,
    session: session({
      string,
      said(kind, text) {
        give(text);
        call(app.said, kind);
      },
      ran: () => call(app.ran),
      // a piece has this thread's log and time, and the session's own
      // in place of some; and the GPU and fonts of the pane
      imports(piece, shared, kept) {
        const text = (at) => stringAt(shared, at);
        pane.glyphs ??= fonts(text, () => shared);
        return importsOf(piece, {
          ...own, ...kept, host: { ...own.host, ...kept.host },
          gpu: {
            ...gpuOf('pane', () => shared, text, () => pane.glyphs),
            submit(by, recordsAt, count, extrasAt, words) {
              pane.fresh = {
                shader: by,
                ...copied(shared, recordsAt, count, extrasAt, words),
              };
            },
          },
          font: {
            load: pane.glyphs.load, glyph: pane.glyphs.glyph,
            reset: pane.glyphs.reset,
          },
          file: files(base, text, () => shared),
        }, shared);
      },
      // the session's shaders, as its compiler writes them, those that
      // are new or another each time: the pane's. A frame that the
      // session made before them is not sent, and the next that is was
      // made by the code that they were written for: one that draws in
      // place of another draws from that frame on (ggg.js)
      shader: (code) => {
        pane.fresh = null;
        postMessage({ shader: code, layer: 'pane' });
      },
      // the page raises the word with all that it sends, and to stop
      // what runs where this thread can't turn to its keys meanwhile
      word: (buffer, at) =>
        postMessage({ word: { buffer, at, stops: !waits } }),
    }),
  };
  // the app says where the pane is as it draws a frame, in the screen's
  // pixels, and the session is asked for a frame of that size
  within = groups.session;
  const { pane: frame } = groups.session;
  groups.session.pane = (x, y, w, h, t) => {
    pane.view = w >= 1 && h >= 1
      ? [x * scale, y * scale, w * scale, h * scale] : null;
    frame(w, h, scale, t);
  };
  const instance = await WebAssembly.instantiate(
    module, importsOf(module, groups, memory));
  app = instance.exports;
  memory ??= app.memory;
}

// What the page sends is seen to in turn.
let turn = Promise.resolve();
self.onmessage = ({ data }) => {
  turn = turn.then(async () => {
    if (data.module) {
      try {
        await begin(data);
      } catch (e) {
        postMessage({ failed: e.message });
      }
    } else if (!app) {
      // the module wasn't made, and the page has been told
    } else if (data.paste !== undefined) {
      give(data.paste);
      call(app.paste);
    } else if (data.timed) {
      // how long a shader's run took on the GPU: the app's to know
      if (data.timed.layer === 'pane') within?.timed(data.timed);
      else call(app.timed, data.timed.by, data.timed.ms);
    } else if (data.read) {
      // words that were asked of a buffer: the app's, or the session's
      const { layer, id, at, bytes } = data.read;
      if (layer === 'pane') within?.read(id, at, bytes);
      else {
        const to = call(app.room, bytes.length);
        if (to === undefined) return;
        new Uint8Array(memory.buffer, to >>> 0, bytes.length).set(bytes);
        call(app.read, id, at, bytes.length / 4);
      }
    } else if (data.call === 'init') {
      try {
        app.init();
        postMessage({ begun: true });
      } catch (e) {
        postMessage({ failed: why(e) });
      }
    } else if (data.call === 'frame') {
      if (clock !== null) [clock] = data.args;
      if (data.took !== undefined) took = data.took;
      if (data.board) ({ board } = data);
      data.latency?.forEach(([sum, count], to) => {
        lately[to][0] += sum;
        lately[to][1] += count;
      });
      framed = false;
      call(app.frame, ...data.args);
      if (!framed) postMessage({ idle: true });
    } else {
      if (data.call === 'resize') scale = data.args[2];
      call(app[data.call], ...data.args);
    }
  });
};
