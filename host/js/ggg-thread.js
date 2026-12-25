// host/js/ggg-thread.js - a thread of a module, in a browser: a worker that
// makes its own instance of the module, with the memory of the thread
// that started it, and calls what the instance exports as "thread"
// (ggg/thread.schwa). The thread is over when that returns. Under Node
// a worker is made to be as a browser's is (host/node-sdl/browser.mjs).
//
// This file is both what starts such a worker and what the worker runs.
// A thread has the log, the time and threads of its own to start; what
// draws is the first thread's, and does nothing here.
//
// A session's threads (threadsOf) are made of its pieces in place of a
// module, and are given each piece that comes later, wherever they are
// (below).

// Chromium keeps ten of the functions that an error was in unless it is
// told how many: more are said below, and one that called itself is
// many of them.
Error.stackTraceLimit = 50;

// Why a module stopped, from what was thrown out of it: a trap says
// what it is, as "memory access out of bounds" does, and which of the
// module's functions it was in, the innermost first, by their names; and
// what the module threw itself and nothing in it caught has no more to
// say. A module that checks itself stops in a function that is named for
// the mistake, so the first name says what it was.
export function why(e) {
  if (e instanceof WebAssembly.Exception) {
    return 'it threw something that nothing caught';
  }
  const names = functionsOf(e);
  return names.length ? `${e.message}, in ${names.join(' < ')}` : e.message;
}

// The module's functions that an error's stack has, twelve at most, one
// that called itself said once. A browser writes a line of it as
// Chromium does, "at name (...wasm-function[7]:0x1f)", or as Firefox,
// "name@...wasm-function[7]:0x1f", or as Safari,
// "<?>.wasm-function[name]@[wasm code]".
function functionsOf(e) {
  return (e.stack ?? '').split('\n')
    .map((line) => /^\s*at (\S+) \(.*wasm-function\[/.exec(line)
      ?? /wasm-function\[([^\]]+)\]@\[wasm code/.exec(line)
      ?? /^([^\s@]+)@.*wasm-function\[/.exec(line))
    .filter(Boolean)
    .map((found) => found[1].replace(/^.*\.wasm\./, ''))
    .filter((name, i, all) => name !== all[i - 1])
    .slice(0, 12);
}

// Starts a thread of `module` on `memory`, to call the function whose
// value is `body` with `arg`. It begins once the code that asked has
// returned to the browser. If the thread stops, by a trap or by what it
// throws, `stopped` is told why: what it was at is half done, and what
// waits for it may wait for good.
export function startThread(module, memory, body, arg, stopped) {
  const worker = new Worker(import.meta.url, { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.stopped) stopped?.(`a thread of it: ${data.stopped}`);
  };
  worker.onerror = (e) => stopped?.(`a thread of it: ${e.message}`);
  worker.postMessage({ module, memory, body, arg });
}

// Returns the string at an address of a memory: its length, then its
// UTF-8. The bytes are copied out, since a shared memory's can't be
// decoded where they are. An address past 2 GB comes from the module as
// a number below 0.
export function stringAt(memory, s) {
  const at = s >>> 0;
  const length = new Uint32Array(memory.buffer, at, 1)[0];
  return new TextDecoder().decode(
    new Uint8Array(memory.buffer, at + 4, length).slice());
}

// What every thread of a module is given: a group of the host's
// functions for each of "host" and "thread" (ggg/host.schwa). `stopped`
// is told if a thread that this one starts stops. `clock`, if it is
// given and returns a time, is the time: of a module whose frames are
// stepped, each at a time that it is told.
export function threadGroups(module, memory, stopped, clock) {
  return {
    host: {
      log: (s) => console.log(stringAt(memory(), s)),
      now: () => clock?.() ?? performance.timeOrigin + performance.now(),
      // the tag of what JavaScript throws
      error: WebAssembly.JSTag,
      // what a module that is interruptible asks when the word it looks
      // at was raised, with the bits that were (ggg/host.schwa): bit 1
      // is to stop, and the rest is nothing to this host
      attention: (raised) => raised & 1,
    },
    thread: {
      start: (body, arg) =>
        startThread(module, memory(), body, arg, stopped),
      cores: () => navigator.hardwareConcurrency || 1,
    },
  };
}

// Asks for a stop by a bit of the word that a module looks at: bit 1, or
// bit 16 where the module's app is to see to the key. If it was asked and
// the module hasn't looked since, it is to stop at once, though it be in
// the middle of a change: the top bit, and bit 1 (ggg/host.schwa). A key
// that is held down and repeats, `again`, doesn't ask for that. It is one
// step: a second request that comes as what runs ends is not left for
// what runs next.
export function raiseStop(word, bit, again) {
  for (;;) {
    const was = Atomics.load(word, 0);
    const now = was | bit | (was & bit && !again ? 1 << 31 | 1 : 0);
    if (Atomics.compareExchange(word, 0, was, now) === was) return;
  }
}

// Returns the imports of a module from groups of functions: a function
// that no group has does nothing, and the module's memory, if it asks to
// be given one, is `shared`.
export function importsOf(module, groups, shared) {
  const imports = {};
  for (const { module: m, name, kind } of WebAssembly.Module.imports(module)) {
    // the module's own memory, and whatever else a group has for it
    if (kind === 'memory' && m === 'host' && name === 'memory') {
      (imports[m] ??= {})[name] = shared;
    } else if (kind !== 'function') {
      (imports[m] ??= {})[name] = groups[m]?.[name];
    }
    if (kind !== 'function') continue;
    (imports[m] ??= {})[name] = groups[m]?.[name] ?? (() => 0);
  }
  return imports;
}

// ---- a session's

// Makes a piece of a session (ggg-session.js) for one of its threads,
// which has a table of functions and what the pieces before it export,
// by their libraries' names, all in `kept`: an instance with those and
// what `imports` gives it besides. Returns what the piece exports.
export function makePiece(library, module, kept, imports) {
  for (const { module: from, name, kind } of
       WebAssembly.Module.imports(module)) {
    if (from.startsWith('(') && kept[from]?.[name] === undefined) {
      throw new Error(`${name} of ${from} is in no piece (a ${kind})`);
    }
  }
  // the places that the piece fills and calls are in the table
  const { table } = kept.session;
  const [said] = WebAssembly.Module.customSections(module, 'table');
  const slots = said ? Number(new TextDecoder().decode(said)) : 1;
  if (table.length < slots) table.grow(slots - table.length);
  const { exports } = new WebAssembly.Instance(module, imports(module, kept));
  Object.assign(kept[library] ??= {}, exports);
  return exports;
}

// A session is added to as it goes, and its threads with it. A thread
// that is at work, or asleep in its code, hears no message: it has to
// look, and the word that a session's code looks at (bit 1 of it is to
// stop, ggg/host.schwa) is one for all of them, taken by whichever
// thread looks first. So bit 4 of the word is a bell, for the threads
// to look at a memory that they share with the first thread, the desk:
// what each is asked, how many have yet to look at that, and how many
// to do it. Whoever takes the bell while some have yet to look puts it
// back for them. What the word holds for the first thread, a thread
// puts back too. Code that has looked looks again before it goes on
// (schwa/expand.schwa), so a thread that puts a bit back is held up
// until it is taken by whom it is for: so the bell is up no longer than
// until all have looked, and not until all are done, as one may need a
// lock for that which the one that is held up has.
//
// A thread is asked one thing at a time: to make a piece, whose bytes
// are on the desk; to end; or only to look, as the threads of an app
// that was stopped wait there until they are to go on. The first thread
// waits until a piece is made in all of them before it runs anything
// that may want it there. A pool's threads that are asleep are woken for
// that (ggg/pool.schwa), and one that sleeps elsewhere looks within a
// fiftieth of a second (ggg/lock.schwa).
//
// A thread that stops, by a trap or by what it throws, says why on the
// desk, and has the first thread broken off, which may be waiting for
// it.
//
// Bit 8 of the word is raised by whoever ends the session, and stays
// up: each thread that sees it stops there, the first one too. A
// browser ends a worker at once only if none of its code runs, and lets
// code go on for a while otherwise (Chromium for two seconds).
const BELL = 4;                         // the word's bits
export const GONE = 8;
// the desk's numbers
const LEFT = 0;                 // how many have yet to do what is asked,
const UNSEEN = 9;               // how many to look at it,
const ASK = 10;                 // and how many things were asked before
const WHAT = 1;                 // it: a piece, to look, or to end those
const PIECE = 0, LOOK = -1;     // that were started with this function
const RESTS = 2;                // whether they are to wait
const ROUSED = 3;               // counts what those that wait are to see
const RUNS = 4;                 // whether the first thread runs code
const WRONG = 5;                // whether one stopped that the first
const TELLING = 1, TOLD = 2;    // wasn't told of, and says why now, or
const REASON = 6;               // has: how many bytes that is
const NAME = 7;                 // how many bytes the piece's library's
const BYTES = 8;                // name is, and the piece
const NUMBERS = 16;
// where the bytes are: the reason, and the name with the piece after it
const REASON_AT = 64, PIECE_AT = 1024;
const DESK_MOST = 1 << 26;              // it is made longer for a piece
// and a thread's state, a number of its own
const COMING = 0, HERE = 1, ASKED = 2, OVER = 3;

const rouse = (desk) => {
  Atomics.add(desk, ROUSED, 1);
  Atomics.notify(desk, ROUSED);
};

// One fewer has yet to look at what was asked, or to do it.
const fewer = (desk, which) => {
  if (Atomics.sub(desk, which, 1) === 1) Atomics.notify(desk, which);
};

// The threads of a session, for the first of them, which has the rest:
//   pieces()    its pieces so far, each [library, module]
//   memory()    its memory
//   word()      the word that its code looks at
//   rouse()     has those of a pool that are asleep look
//   log(text)   is told what a thread writes to the log
//   wrong()     that one has stopped, if nothing that runs was broken
//               off for it: why is what `why` says
export function threadsOf(host) {
  let desk = null;                      // made for the first thread
  const all = new Set();                // each { worker, body, state,
                                        //        here, come }

  function start(body, arg) {
    if (!desk) {
      const buffer = new SharedArrayBuffer(PIECE_AT,
                                           { maxByteLength: DESK_MOST });
      desk = new Int32Array(buffer, 0, NUMBERS);
      desk[RUNS] = 1;                   // it is what runs that asks
    }
    const worker = new Worker(import.meta.url, { type: 'module' });
    const one = { worker, body, state: new Int32Array(
      new SharedArrayBuffer(4)) };
    one.here = new Promise((come) => { one.come = come; });
    const gone = () => {
      all.delete(one);
      one.come();
    };
    worker.onmessage = ({ data }) => {
      if (data.here) one.come();
      else if (data.log !== undefined) host.log(data.log);
      else if (data.start) start(...data.start);
      else if (data.over) {
        gone();
        if (data.wrong) host.wrong();
      }
    };
    worker.onerror = (e) => {
      gone();
      Atomics.store(one.state, 0, OVER);
      tell(desk, e.message ?? 'its worker could not be begun');
      host.wrong();
    };
    const word = host.word();
    worker.postMessage({ session: {
      pieces: host.pieces(), memory: host.memory(), body, arg,
      word: word.byteOffset, desk: desk.buffer, state: one.state,
    } });
    all.add(one);
  }

  const ring = () => {
    Atomics.or(host.word(), 0, BELL);
    rouse(desk);
    host.rouse();
  };

  // Waits until no thread has yet to do what was asked last, for so
  // long at most. The bell is rung again and again: a thread that looks
  // just as another has taken it, and not yet put it back, sees none.
  const late = (one) => Atomics.load(one.state, 0) === ASKED;
  function wait(patience) {
    const from = performance.now();
    while ([...all].some(late)) {
      const spent = performance.now() - from;
      if (spent >= patience) return;
      ring();
      Atomics.wait(desk, LEFT, Atomics.load(desk, LEFT), spent < 20 ? 0.2 : 5);
    }
  }

  // Sees to it that nothing is asked still: a thread that has not
  // looked in that time has no more to do for it.
  function settle() {
    wait(100);
    for (const { state } of all) {
      Atomics.compareExchange(state, 0, ASKED, HERE);
    }
    Atomics.store(desk, UNSEEN, 0);
  }

  // Asks `what` of those threads that are `who`.
  function ask(what, who) {
    settle();
    const asked = [...all].filter(who);
    Atomics.store(desk, WHAT, what);
    Atomics.store(desk, LEFT, asked.length);
    Atomics.store(desk, UNSEEN, asked.length);
    Atomics.add(desk, ASK, 1);
    for (const { state } of asked) {
      if (Atomics.compareExchange(state, 0, HERE, ASKED) !== HERE) {
        fewer(desk, UNSEEN);
        fewer(desk, LEFT);
      }
    }
    ring();
  }

  // Ends those that have not done what they were asked, which are at
  // something that never looks: the browser ends them, wherever they
  // are.
  function endLate() {
    for (const one of [...all].filter(late)) {
      if (Atomics.compareExchange(one.state, 0, ASKED, OVER) !== ASKED) {
        continue;
      }
      all.delete(one);
      one.worker.terminate();
    }
    Atomics.store(desk, UNSEEN, 0);
  }

  return {
    // The session's group "thread" (ggg/host.schwa).
    group: {
      start,
      cores: () => navigator.hardwareConcurrency || 1,
      end(body) {
        const its = (one) => one.body === body;
        for (const one of [...all].filter(its)) {
          // one that hasn't begun does not
          if (Atomics.compareExchange(one.state, 0, COMING, OVER) === COMING) {
            all.delete(one);
            one.worker.terminate();
            one.come();
          }
        }
        if (![...all].some(its)) return;
        // this one looks at nothing meanwhile
        Atomics.store(desk, RUNS, 0);
        ask(body, its);
        wait(250);
        endLate();
        Atomics.store(desk, RUNS, 1);
        for (const one of [...all].filter(its)) all.delete(one);
      },
    },
    get count() { return all.size; },
    end() {
      for (const { worker } of all) worker.terminate();
      all.clear();
    },
    // Once every thread that was started has begun, and so hears what
    // it is asked.
    here: () => Promise.all([...all].map((one) => one.here)),
    // Has every thread make a piece, and returns once they have.
    piece(library, bytes) {
      if (!all.size) return;
      const name = new TextEncoder().encode(library);
      settle();                         // the desk is this piece's now
      const { buffer } = desk;
      const need = PIECE_AT + name.length + bytes.length;
      if (buffer.byteLength < need) buffer.grow(need);
      const room = new Uint8Array(buffer, PIECE_AT, name.length + bytes.length);
      room.set(name);
      room.set(bytes, name.length);
      desk[NAME] = name.length;
      desk[BYTES] = bytes.length;
      ask(PIECE, () => true);
      wait(1000);
      endLate();
    },
    // Whether the first thread runs code of the session's.
    runs(is) {
      if (desk) Atomics.store(desk, RUNS, is ? 1 : 0);
    },
    // Has the threads wait where they are, each from its next look, or
    // go on.
    rest(is) {
      if (!desk || Atomics.load(desk, RESTS) === (is ? 1 : 0)) return;
      Atomics.store(desk, RESTS, is ? 1 : 0);
      if (is) ask(LOOK, () => true);
      else rouse(desk);
    },
    // What the first thread took of the word that is the threads' goes
    // back, if one of them has yet to see it.
    putBack(raised) {
      if (desk && (raised & BELL) && Atomics.load(desk, UNSEEN) > 0) {
        Atomics.or(host.word(), 0, BELL);
      }
    },
    // Why one of them stopped, if one has since `forget`.
    why() {
      if (!desk || !Atomics.load(desk, WRONG)) return null;
      while (Atomics.load(desk, WRONG) === TELLING) {
        Atomics.wait(desk, WRONG, TELLING, 1);
      }
      return new TextDecoder().decode(
        new Uint8Array(desk.buffer, REASON_AT, desk[REASON]).slice());
    },
    forget() {
      if (desk) Atomics.store(desk, WRONG, 0);
    },
  };
}

// Says on the desk why a thread stopped, unless another has.
function tell(desk, reason) {
  if (Atomics.compareExchange(desk, WRONG, 0, TELLING) !== 0) return;
  const bytes = new TextEncoder().encode(reason)
    .subarray(0, PIECE_AT - REASON_AT);
  new Uint8Array(desk.buffer, REASON_AT, bytes.length).set(bytes);
  desk[REASON] = bytes.length;
  Atomics.store(desk, WRONG, TOLD);
  Atomics.notify(desk, WRONG);
}

// What the worker of a session's thread does.
function sessionThread({ pieces, memory, word: at, desk: buffer, state,
                         body, arg }) {
  const desk = new Int32Array(buffer, 0, NUMBERS);
  const word = new Int32Array(memory.buffer, at, 1);
  const post = (what) => self.postMessage(what);
  let looked = 0;                       // the last it was asked and saw
  let ended = false;                    // it was asked to end, and
  let leaving = false;                  // gives back what it had; or
  let gone = false;                     // the session is over

  // What the thread's code asks when the word was raised.
  function attention(raised) {
    if (raised & GONE) {
      Atomics.or(word, 0, GONE);
      gone = true;
      return 1;
    }
    const others = raised & ~BELL;
    if (others && Atomics.load(desk, RUNS)) {
      Atomics.or(word, 0, others);
      // the first thread is at its next look soon
      Atomics.wait(word, 0, Atomics.load(word, 0), 0.1);
    }
    for (;;) {
      const roused = Atomics.load(desk, ROUSED);
      const now = Atomics.load(state, 0);
      if (now === OVER) ended = true;
      if (now === ASKED && Atomics.load(desk, ASK) !== looked) {
        looked = Atomics.load(desk, ASK);
        const what = Atomics.load(desk, WHAT);
        fewer(desk, UNSEEN);
        if (what > 0) ended = true;
        else {
          if (what === PIECE) add(...piece());
          if (Atomics.compareExchange(state, 0, ASKED, HERE) === ASKED) {
            fewer(desk, LEFT);
          }
        }
      }
      // the bell is for those that have yet to look
      const unseen = Atomics.load(desk, UNSEEN);
      if (unseen > 0) Atomics.or(word, 0, BELL);
      if (ended && !leaving) return 1;
      if (unseen > 0) Atomics.wait(desk, UNSEEN, unseen, 1);
      if (leaving || !Atomics.load(desk, RESTS)) return 0;
      Atomics.wait(desk, ROUSED, roused);
    }
  }

  // The piece on the desk: its library's name, and a module.
  function piece() {
    const name = desk[NAME], bytes = desk[BYTES];
    const of = (from, n) => new Uint8Array(buffer, from, n).slice();
    return [new TextDecoder().decode(of(PIECE_AT, name)),
            new WebAssembly.Module(of(PIECE_AT + name, bytes))];
  }

  const { host } = threadGroups(null, () => memory);
  const groups = {
    host: { ...host, log: (s) => post({ log: stringAt(memory, s) }),
            attention },
    // the first thread has them all, and starts them
    thread: {
      start: (...what) => post({ start: what }),
      cores: () => navigator.hardwareConcurrency || 1,
    },
  };
  const kept = { session: { table: new WebAssembly.Table({
    element: 'anyfunc', initial: 1,
  }) } };
  const add = (library, module) => makePiece(
    library, module, kept,
    (piece) => importsOf(piece, { ...groups, ...kept }, memory));

  let wrong = null;
  try {
    for (const [library, module] of pieces) add(library, module);
    if (Atomics.compareExchange(state, 0, COMING, HERE) === COMING) {
      post({ here: true });
      if (!attention(0)) kept['(ggg thread)']['thread-run'](body, arg);
    }
  } catch (e) {
    if (gone) return;
    if (!ended) wrong = why(e);
    leaving = true;
    try {
      kept['(ggg thread)']?.['thread-broken-off']?.();
    } catch {
      // what stopped it was the heap's own
    }
  }
  if (wrong !== null) tell(desk, wrong);
  if (Atomics.exchange(state, 0, OVER) === ASKED) {
    if (Atomics.load(desk, ASK) !== looked) fewer(desk, UNSEEN);
    fewer(desk, LEFT);
  }
  if (wrong !== null && Atomics.load(desk, RUNS)) Atomics.or(word, 0, 1);
  post({ over: true, wrong: wrong !== null });
}

if (typeof WorkerGlobalScope !== 'undefined'
    && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data }) => {
    if (data.session) {
      sessionThread(data.session);
      self.close();
      return;
    }
    const { module, memory, body, arg } = data;
    // whoever started this thread is told if it stops, or if one that
    // it starts does
    const stopped = (reason) => self.postMessage({ stopped: reason });
    const groups = threadGroups(module, () => memory, stopped);
    try {
      const instance = await WebAssembly.instantiate(
        module, importsOf(module, groups, memory));
      instance.exports.thread(body, arg);
    } catch (e) {
      stopped(why(e));
    }
    self.close();
  };
}
