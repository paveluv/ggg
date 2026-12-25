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
// piece that the session above it was, in order, before anything else;
// but for those that a line "forget" named since, by their numbers, as
// nothing needs them any more. What is said, and which sessions ended,
// go to the page.
//
// The page sends { begin: text }, the libraries of the first session,
// and then { ask, n, text }: ask being statement, child, load, in, use
// or end, as desktop/core.schwa exposes them, of session n, or of the one
// that was last named if there is no n. Each is answered with
// { answered: lines, given }, the lines that are the page's, each its
// words, and the sessions that were given something to do, each a port's
// message, which its worker answers with { ran } once it is done; and
// before that, for a session that began, { session: { number, label,
// above, port, given } }, `given` being whether it was. What a console
// asks, list, about or words, is answered with a text in place of the
// lines (schwa/shown.schwa).

import { files } from './ggg-file.js';

let core = null;                        // what the compiler exports
const ports = new Map();                // a session's number -> its port
const given = new Map();                // and the pieces it was sent,
                                        // but for those forgotten
let count = 0;                          // how many pieces there were
let turn = Promise.resolve();           // what is asked, in turn

// What the compiler answers to a text: written where it has room, then
// `what` called.
function told(what, text, ...args) {
  if (text !== undefined) {
    const bytes = new TextEncoder().encode(text);
    const room = core.room(bytes.length);
    new Uint8Array(core.memory.buffer, room, bytes.length).set(bytes);
  }
  const at = core[what](...args);
  const length = new Uint32Array(core.memory.buffer, at, 1)[0];
  return new TextDecoder()
    .decode(new Uint8Array(core.memory.buffer, at + 4, length));
}

// The same as lines, each its words.
const ask = (...what) => told(...what)
  .split('\n').filter(Boolean).map((line) => line.split('\t'));

const bytesOf = (hex) => Uint8Array.from(hex.match(/../g) ?? [],
                                         (pair) => parseInt(pair, 16));

// Sends each line where it goes, and returns those that are the page's,
// and the sessions that were sent any.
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
      // the bytes too, for a session that has threads: those can be
      // handed no module while they are at work (ggg-thread.js)
      const bytes = bytesOf(b);
      const module = new WebAssembly.Module(bytes);
      count++;
      for (const n of to) {
        given.get(n)?.push(['piece', a, module, undefined, count]);
        send(n, ['piece', a, module, bytes, count]);
      }
    } else if (what === 'forget') {
      const numbers = a.split(' ').map(Number), gone = new Set(numbers);
      for (const [n, had] of given) {
        given.set(n, had.filter(([, , , , number]) => !gone.has(number)));
        ports.get(n)?.postMessage({ forget: numbers });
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
      const some = given.get(number).length > 0;
      if (some) port1.postMessage({ lines: given.get(number) });
      postMessage({
        session: { number, label: b, above, port: port2, given: some },
      }, [port2]);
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
  return { answered: page, given: [...out.keys()] };
}

// The files of the tree, as they are now: what is read is kept while
// one thing is answered, and read again for the next, so that a file
// that was changed is loaded as it is.
let tree = null;
const fresh = {
  size: (...args) => tree.size(...args),
  read: (...args) => tree.read(...args),
  list: (...args) => tree.list(...args),
};

let renew = null;

async function begin(text) {
  const base = new URL('../../', import.meta.url);
  const module = await WebAssembly.compileStreaming(
    fetch(new URL('out/core.wasm', base)));
  const string = (at) => {
    const length = new Uint32Array(core.memory.buffer, at, 1)[0];
    return new TextDecoder().decode(
      new Uint8Array(core.memory.buffer, at + 4, length).slice());
  };
  renew = () => { tree = files(base.href, string, () => core.memory); };
  renew();
  ({ exports: core } = await WebAssembly.instantiate(module,
                                                     { file: fresh }));
  core.shading(1);                      // WGSL, as ggg.js's GPU takes
  // the first session is a window's too
  const { port1, port2 } = new MessageChannel();
  ports.set(0, port1);
  given.set(0, []);
  postMessage({ session: { number: 0, label: '(repl)', above: -1,
                           port: port2, given: false } }, [port2]);
  return routed(ask('begin', text));
}

self.onmessage = ({ data }) => {
  turn = turn.then(async () => {
    const { ask: what, n, text } = data;
    let answer;
    try {
      if (data.begin !== undefined) answer = await begin(data.begin);
      else if (what === 'use' || what === 'end') {
        answer = routed(ask(what, undefined, n));
      } else {
        renew();
        // the session that it is for, which may have ended meanwhile
        const [gone] = n === undefined ? [] : ask('use', undefined, n);
        if (gone) answer = routed([gone]);
        else if (['list', 'about', 'words'].includes(what)) {
          answer = { answered: told(what, text) };
        } else answer = routed(ask(what, text));
      }
    } catch (e) {
      answer = { answered: [['error', `the core: ${e.message}`]] };
    }
    postMessage(answer);
  });
};
