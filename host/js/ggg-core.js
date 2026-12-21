// host/js/ggg-core.js - the desktop's core in a worker of its own: the
// compiler of a tree of sessions (desktop/core.schwa, built as
// out/core.wasm), which reads the tree's files as it is asked to, from
// the server the page came from. The page asks it what a person or the
// desktop asks: a statement, a session below another, a file loaded.
//
// What the compiler answers is lines (schwa/session.schwa). A line "to"
// says which sessions the lines after it are for. Each session is a
// window's, run by a worker of its own (ggg-window.js), and has a port
// to it from here: a piece is made a module here, once, and the module
// sent to each session it is for; a session's shaders and what it is
// to run go to it alone. A session that begins has a port made for it
// here, which the page is given to hand its window, and is sent every
// piece that the session above it was, in order, before anything else.
// What is said, and which sessions ended, go to the page.
//
// The page sends { begin: text }, the libraries of the first session,
// and then { ask, text } or { ask, n }: ask being statement, child,
// load, use or end, as desktop/core.schwa exposes them. Each is
// answered with { answered: lines }, the lines that are the page's,
// each its words; and before that, for a session that began,
// { session: { number, label, above, port } }.

import { files } from './ggg-file.js';

let core = null;                        // what the compiler exports
const ports = new Map();                // a session's number -> its port
const given = new Map();                // and the pieces it was sent
let turn = Promise.resolve();           // what is asked, in turn

// What the compiler answers to a text: written where it has room, then
// `what` called; its lines, each its words.
function ask(what, text, ...args) {
  if (text !== undefined) {
    const bytes = new TextEncoder().encode(text);
    const room = core.room(bytes.length);
    new Uint8Array(core.memory.buffer, room, bytes.length).set(bytes);
  }
  const at = core[what](...args);
  const length = new Uint32Array(core.memory.buffer, at, 1)[0];
  return new TextDecoder()
    .decode(new Uint8Array(core.memory.buffer, at + 4, length))
    .split('\n').filter(Boolean).map((line) => line.split('\t'));
}

const bytesOf = (hex) => Uint8Array.from(hex.match(/../g) ?? [],
                                         (pair) => parseInt(pair, 16));

// Sends each line where it goes, and returns those that are the page's.
function routed(lines) {
  let to = [0];                         // a lone session's lines are its
  const out = new Map();
  const send = (n, line) => {
    if (!out.has(n)) out.set(n, []);
    out.get(n).push(line);
  };
  const page = [];
  for (const line of lines) {
    const [what, a, b, c] = line;
    if (what === 'to') to = a.split(' ').map(Number);
    else if (what === 'piece') {
      const piece = ['piece', a, new WebAssembly.Module(bytesOf(b))];
      for (const n of to) {
        given.get(n)?.push(piece);
        send(n, piece);
      }
    } else if (what === 'shader') {
      const text = new TextDecoder().decode(bytesOf(b));
      for (const n of to) send(n, ['shader', a, { text }]);
    } else if (what === 'run') {
      for (const n of to) send(n, line);
    } else if (what === 'session') {
      // a session below another: what that one has, it has
      const number = Number(a), above = Number(c);
      const { port1, port2 } = new MessageChannel();
      ports.set(number, port1);
      given.set(number, [...(given.get(above) ?? [])]);
      if (given.get(number).length) {
        port1.postMessage({ lines: given.get(number) });
      }
      postMessage({ session: { number, label: b, above, port: port2 } },
                  [port2]);
    } else {
      if (what === 'end') {
        for (const n of a.split(' ').map(Number)) {
          ports.get(n)?.close();
          ports.delete(n);
          given.delete(n);
        }
      }
      page.push(line);
    }
  }
  for (const [n, sent] of out) ports.get(n)?.postMessage({ lines: sent });
  return page;
}

async function begin(text) {
  const base = new URL('../../', import.meta.url);
  const module = await WebAssembly.compileStreaming(
    fetch(new URL('out/core.wasm', base)));
  const string = (at) => {
    const length = new Uint32Array(core.memory.buffer, at, 1)[0];
    return new TextDecoder().decode(
      new Uint8Array(core.memory.buffer, at + 4, length).slice());
  };
  ({ exports: core } = await WebAssembly.instantiate(module, {
    file: files(base.href, string, () => core.memory),
  }));
  core.shading(1);                      // WGSL, as ggg.js's GPU takes
  // the first session is a window's too
  const { port1, port2 } = new MessageChannel();
  ports.set(0, port1);
  given.set(0, []);
  postMessage({ session: { number: 0, label: '(repl)', above: -1,
                           port: port2 } }, [port2]);
  return routed(ask('begin', text));
}

self.onmessage = ({ data }) => {
  turn = turn.then(async () => {
    let answered;
    try {
      if (data.begin !== undefined) answered = await begin(data.begin);
      else if (data.ask === 'use' || data.ask === 'end') {
        answered = routed(ask(data.ask, undefined, data.n));
      } else answered = routed(ask(data.ask, data.text));
    } catch (e) {
      answered = [['error', `the core: ${e.message}`]];
    }
    postMessage({ answered });
  });
};
