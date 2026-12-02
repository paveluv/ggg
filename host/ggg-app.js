// host/ggg-app.js - a module of the stack in a thread of its own: what
// this worker runs when the page (ggg.js) has an app that is
// interruptible. The page's thread has the GPU and the keys. This one
// has the module: it is sent what happens, calls what the module
// exports for it, and sends back each frame to draw, the records as
// the module wrote them. The glyphs are drawn here, where the module
// asks their sizes, and the rows of them that are new go with a frame.
//
// A module that reads files, as a compiler does its libraries, reads
// them from the tree that the page came from, each fetched once. One
// that has a session in it (ggg-session.js) is given the group
// "session", and exports what the session tells it by: "said", with a
// kind of line, after the line was written where "room" said, and
// "ran".

import { importsOf, stringAt, threadGroups, why } from './ggg-thread.js';
import { fonts } from './ggg-font.js';
import { session, waits } from './ggg-session.js';

const RECORD_BYTES = 32;

let app;                        // what the module exports
let memory;                     // the module's
let stopped = null;             // why the module stopped, if it has
let framed = false;             // the frame being made was sent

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
  new Uint8Array(memory.buffer, at, bytes.length).set(bytes);
}

// The files of the tree at `base`, read as they are asked for, and once.
function files(base, string) {
  const read = new Map();
  function file(path) {
    if (!read.has(path)) {
      let bytes = null;
      try {
        const request = new XMLHttpRequest();
        request.open('GET', new URL(path, base), false);
        request.responseType = 'arraybuffer';
        request.send();
        if (request.status === 200) bytes = new Uint8Array(request.response);
      } catch {
        // there is none to read
      }
      read.set(path, bytes);
    }
    return read.get(path);
  }
  return {
    size: (path) => file(string(path))?.length ?? -1,
    read(path, at, bytes) {
      const data = file(string(path))?.subarray(0, bytes);
      if (!data) return -1;
      new Uint8Array(memory.buffer, at, data.length).set(data);
      return data.length;
    },
    write: () => -1,
  };
}

async function begin({ module, memory: given, files: base }) {
  memory = given;
  const string = (at) => stringAt(memory, at);
  const glyphs = fonts(string, () => memory);
  const own = threadGroups(module, () => memory, stop);
  const groups = {
    ...own,
    gpu: {
      shader: (source) => postMessage({ shader: string(source) }),
      // the frame's records and then its extras, in bytes of their own
      submit(recordsAt, count, extrasAt, words, clear) {
        const records = count * RECORD_BYTES;
        const bytes = new Uint8Array(records + words * 4);
        bytes.set(new Uint8Array(memory.buffer, recordsAt, records));
        bytes.set(new Uint8Array(memory.buffer, extrasAt, words * 4), records);
        const drawn = glyphs.drawn();
        postMessage({ frame: { bytes, count, words, clear, drawn } },
                    drawn ? [bytes.buffer, drawn.coverage.buffer]
                      : [bytes.buffer]);
        framed = true;
      },
    },
    font: { load: glyphs.load, reset: glyphs.reset },
    clip: { offer: (s) => postMessage({ offer: string(s) }) },
    file: files(base, string),
    session: session({
      string,
      said(kind, text) {
        give(text);
        call(app.said, kind);
      },
      ran: () => call(app.ran),
      // a piece has this thread's log and time, and the session's own
      // in place of some
      imports: (piece, shared, kept) => importsOf(
        piece, { ...own, ...kept, host: { ...own.host, ...kept.host } },
        shared),
      // the page raises the word with all that it sends, and to stop
      // what runs where this thread can't turn to its keys meanwhile
      word: (buffer, at) =>
        postMessage({ word: { buffer, at, stops: !waits } }),
    }),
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
    } else if (data.call === 'init') {
      try {
        app.init();
        postMessage({ begun: true });
      } catch (e) {
        postMessage({ failed: why(e) });
      }
    } else if (data.call === 'frame') {
      framed = false;
      call(app.frame, ...data.args);
      if (!framed) postMessage({ idle: true });
    } else {
      call(app[data.call], ...data.args);
    }
  });
};
