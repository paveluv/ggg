// host/js/ggg-session.js - a session's host: what makes and runs the code
// that a compiler in a module builds a statement at a time
// (schwa/session.schwa). The module, an app with the compiler in it,
// can't make a module of bytes, nor call into one: that is the host's.
// This is the same in a browser's worker and under Node, and knows of
// neither; whoever has it (ggg-app.js, a test) gives it its way to the
// app.
//
// The app hands over what the compiler answered, lines that say which
// pieces to make and what to run. Each piece is made on the session's
// one memory and its one table of functions, and what it exports is
// kept by its library's name, for the pieces after it to import. The
// app is told every line that is to be written, with what kind of line
// it is, and then that the answer is done.
//
// What runs is interruptible, on a memory that threads share. With an
// engine that can set a call aside (JavaScript Promise Integration), a
// run that is looked in on waits a turn of this thread, in which the
// app sees to its keys and draws: so the app and what it runs share the
// one thread. Asked to stop, the run ends at its next look.
//
// A session that has the shell among its libraries (ggg/shell.schwa) is
// an app being written: its hooks are the session's to define, and to
// define again. The app that has the session shows it, in a pane: it
// asks for a frame of a size, and the session's shell is called as a
// host calls an app's, once nothing else of the session's runs. What
// that draws goes where the pieces' group "gpu" sends it, which is
// whoever has this host's to say. If it stops, by a trap or by being
// asked to, the app is told, and no more frames are asked of it until
// the next statement is entered.

// The kinds of line that the app is told (apps/console.schwa).
export const SAID = 0;          // by the compiler: "defined twice"
export const MISTAKE = 1;       // a statement that was refused, and why
export const VALUE = 2;         // what a statement that ran gave
export const LOGGED = 3;        // what the code that ran wrote to the log
export const STOPPED = 4;       // why what ran ended early

// Whether this engine can set a call aside.
export const waits = typeof WebAssembly.promising === 'function';

// Returns the app's group "session". `host` is the way to the app:
//   string(at)                 a string of the app's memory
//   said(kind, text)           tells the app a line
//   ran()                      tells it the answer is done
//   imports(module, memory, groups)   the imports of a piece: `groups`
//                              are in place of the host's own of those
//                              names
//   word(buffer, at)           is told the word that is raised to have
//                              the attention of what runs
//   shader(code)               is given the session's shaders that
//                              are new or another now, in the language
//                              that the app said its host takes
//   made(library, module)      if it is there, is told of each piece
//                              made, in order, as a host is that makes
//                              them again elsewhere: a sound side of
//                              the session's
export function session(host) {
  let memory;                           // the session's
  // as long as the pieces say, which is made longer as they come
  const table = new WebAssembly.Table({ element: 'anyfunc', initial: 1 });
  // a library's name -> what its pieces export
  const kept = { session: { table } };
  let word;                             // what the session's code looks at
  let running = false;                  // a statement runs, or waits
  let stopping = false;                 // it was asked to stop
  let stopped = false;                  // and has been told to
  let turn = Promise.resolve();         // the answers, one after another

  const text = (at) => {
    const length = new Uint32Array(memory.buffer, at, 1)[0];
    return new TextDecoder().decode(
      new Uint8Array(memory.buffer, at + 4, length).slice());
  };

  // What the session's code asks when its word was raised: to stop, or
  // only to let the rest of this thread have a turn.
  function attention(raised) {
    const stop = () => {
      const now = stopping || (raised & 1) !== 0;
      if (now) {
        stopping = false;
        stopped = true;
      }
      return now ? 1 : 0;
    };
    if (stop()) return 1;
    if (!running || !waits) return 0;
    return new Promise((go) => setTimeout(() => go(stop()), 0));
  }
  kept.host = {
    log: (s) => host.said(LOGGED, text(s)),
    attention: waits ? new WebAssembly.Suspending(attention) : attention,
  };

  // Makes a piece: a module of the bytes, with what it imports found
  // among the host's own and what the pieces before it export. A piece
  // that another thread made a module of comes as that module.
  function make(library, hex) {
    const module = hex instanceof WebAssembly.Module ? hex
      : new WebAssembly.Module(Uint8Array.from(
        hex.match(/../g) ?? [], (pair) => parseInt(pair, 16)));
    for (const { module: from, name, kind } of
         WebAssembly.Module.imports(module)) {
      if (from.startsWith('(') && kept[from]?.[name] === undefined) {
        throw new Error(`${name} of ${from} is in no piece (a ${kind})`);
      }
    }
    const section = (name) => {
      const [bytes] = WebAssembly.Module.customSections(module, name);
      return bytes && new TextDecoder().decode(bytes);
    };
    const mark = section('interruptible');
    if (!memory) {
      // the first piece says what memory the session is to have, if it
      // is one that threads share
      const [initial, maximum] =
        (section('memory') ?? '256').split(' ').map(Number);
      memory = new WebAssembly.Memory(
        maximum === undefined ? { initial }
          : { initial, maximum, shared: true });
      if (mark && maximum !== undefined) {
        word = new Int32Array(memory.buffer, Number(mark), 1);
        host.word(memory.buffer, Number(mark));
      }
    }
    // a session that can be stopped takes no piece that can't be
    if (word && !mark) {
      throw new Error(`a piece of ${library} is not interruptible`);
    }
    // the places that the piece fills and calls are in the table
    const slots = Number(section('table') ?? 1);
    if (table.length < slots) table.grow(slots - table.length);
    const { exports } = new WebAssembly.Instance(
      module, host.imports(module, memory, kept));
    Object.assign(kept[library] ??= {}, exports);
    // what a statement runs is its piece's, of whichever session
    if (exports['%run']) toRun = exports['%run'];
    host.made?.(library, module);
  }
  let toRun = null;

  // A float as the shortest number that is that float.
  function shortest(x, float32) {
    if (!float32 || !Number.isFinite(x)) return String(x);
    for (let digits = 1; digits < 10; digits++) {
      const short = Number(x.toPrecision(digits));
      if (Math.fround(short) === x) return String(short);
    }
    return String(x);
  }

  function written(value, type) {
    switch (type) {
      case 'f32': return shortest(value, true);
      case 'reference': return value === null ? 'none' : 'a reference';
      default: return String(value);
    }
  }

  // Why a call of the session's ended early, as the app is told.
  const why = (e) => (e instanceof WebAssembly.Exception
    ? 'it threw, and nothing caught it'
    : e.message === 'unreachable' && stopped ? 'it was stopped'
    : `it stopped: ${e.message}`);

  // Calls a function of the session's so that it can be made to wait,
  // and stopped, and returns what it gives. What was asked for before
  // it began is not for it.
  async function called(f, ...args) {
    if (word) Atomics.store(word, 0, 0);
    stopping = stopped = false;
    running = true;
    try {
      return waits ? await WebAssembly.promising(f)(...args) : f(...args);
    } finally {
      running = false;
    }
  }

  // Calls what a statement asked to have run, and says its values.
  async function run(types) {
    let result;
    try {
      result = await called(toRun);
    } catch (e) {
      host.said(STOPPED, why(e));
      return;
    }
    if (types.length === 0) return;
    const values = types.length === 1 ? [result] : result;
    host.said(VALUE, values.map((v, i) => written(v, types[i])).join(' '));
  }

  const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
    c === 'n' ? '\n' : c === 't' ? '\t' : c);

  // The pane: the size that the session's shell was last told, whether
  // the shell has begun, whether a frame is asked for and not yet made,
  // and whether what the session draws has stopped.
  const shown = { size: '', begun: false, asked: false, halted: false };

  // Does a thing of the pane's, and tells the app if it stops there.
  async function showing(thing) {
    if (shown.halted) return;
    try {
      await thing(kept['(ggg shell)']);
    } catch (e) {
      shown.halted = true;
      host.said(STOPPED, `what the session draws: ${why(e)}`);
    }
  }

  // Does what the compiler answered, a line at a time, each its words.
  // With a new statement, what the session draws has another go.
  async function act(lines) {
    shown.halted = false;
    for (const [what, a, b] of lines) {
      try {
        if (what === 'piece') make(a, b);
        else if (what === 'run') await run(a ? a.split(' ') : []);
        else if (what === 'say') host.said(SAID, plain(a));
        else if (what === 'shader') {
          // what runs next is drawn and computed by it, if the host
          // can tell when the GPU has taken it
          await host.shader?.(typeof b === 'string'
            ? new TextDecoder().decode(Uint8Array.from(
              b.match(/../g) ?? [], (pair) => parseInt(pair, 16)))
            : b.text);
        }
        else if (what === 'error') {
          host.said(MISTAKE, plain(a).replace(/Exception in schwa: /g, '')
                    .replace(/^%run: /, ''));
        }
      } catch (e) {
        host.said(MISTAKE, `the host: ${e.message}`);
      }
    }
    host.ran();
  }

  // Tells the session's app of what happens, by a function of a library
  // that it has.
  function tellTo(library, name, ...args) {
    if (!shown.begun || shown.halted) return;
    turn = turn.then(() => showing(async () => {
      const f = kept[library]?.[name];
      if (f) await called(f, ...args);
    }));
  }

  // The same with a text, written where its shell has room, as a string
  // that the function finds there (given-text of ggg/shell.schwa).
  function tellText(library, name, text, ...args) {
    if (!shown.begun || shown.halted) return;
    const bytes = new TextEncoder().encode(text);
    turn = turn.then(() => showing(async (shell) => {
      const f = kept[library]?.[name];
      if (!f || !shell?.['shell-room']) return;
      const to = await called(shell['shell-room'], bytes.length);
      new Uint8Array(memory.buffer, to, bytes.length).set(bytes);
      await called(f, ...args);
    }));
  }

  // And its shell, as shell-<what>.
  const tell = (what, ...args) =>
    tellTo('(ggg shell)', `shell-${what}`, ...args);

  return {
    // Takes what the compiler answered, a string of the app's, and sees
    // to it once the answers before it are done.
    do(answer) {
      const lines = host.string(answer).split('\n').filter(Boolean);
      turn = turn.then(() => act(lines.map((line) => line.split('\t'))));
    },
    // The same, of lines that another thread had answered, each its
    // words: a piece's may be a module made of its bytes, and a
    // shader's { text }.
    lines(lines) {
      turn = turn.then(() => act(lines));
    },
    // Stops what runs, at its next look.
    stop() {
      if (!running) return;
      stopping = true;
      if (word) Atomics.or(word, 0, 1);
    },
    // Asks the session for a frame of w by h, at so many device pixels
    // to one, for time t: its shell is told the size if that is new,
    // begun if it hasn't been, and has a frame made. One frame is asked
    // for at a time.
    pane(w, h, scale, t) {
      if (shown.asked || shown.halted || w < 1 || h < 1) return;
      if (!kept['(ggg shell)']?.['shell-frame']) return;
      shown.asked = true;
      turn = turn.then(() => showing(async (shell) => {
        const size = `${w} ${h} ${scale}`;
        // each by a call that can be set aside: a function that may be
        // answered with a promise is not to be come to by any other,
        // in an engine that holds to it (Chromium 156 does, where Node
        // 26 lets an answer that is no promise by)
        if (size !== shown.size) {
          shown.size = size;
          await called(shell['shell-resize'], w, h, scale);
        }
        if (!shown.begun) {
          shown.begun = true;
          await called(shell['shell-init']);
        }
        await called(shell['shell-frame'], t);
      })).finally(() => { shown.asked = false; });
    },
    // Gives the session's app words that it asked of a buffer of the
    // GPU's: written where its shell has room, as a text is.
    read(id, at, bytes) {
      if (!shown.begun || shown.halted) return;
      turn = turn.then(() => showing(async (shell) => {
        const to = await called(shell['shell-room'], bytes.length);
        new Uint8Array(memory.buffer, to, bytes.length).set(bytes);
        await called(shell['shell-read'], id, at, bytes.length / 4);
      }));
    },
    // And how long a shader's run took on the GPU.
    timed({ by, ms }) {
      if (!shown.begun || shown.halted) return;
      turn = turn.then(() => showing(
        (shell) => called(shell['shell-timed'], by, ms)));
    },
    // Tells the session's app of the pointer, at a place in the pane.
    // (The app imports this, and calls it as a function of its own.)
    point: (what, x, y, button) => tell('pointer', what, x, y, button),
    // And of a key, or the wheel: what the shell exports as shell-key,
    // shell-key-up and shell-wheel, if it does.
    tell,
    tellTo,
    tellText,
    // And a text that is pasted.
    paste: (text) => tellText('(ggg shell)', 'shell-paste', text),
    // What the session draws has another go, if it had stopped.
    again() {
      shown.halted = false;
    },
    // Whether the session's shell has begun, and still draws.
    get drawing() {
      return shown.begun && !shown.halted;
    },
  };
}
