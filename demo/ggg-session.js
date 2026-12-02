// host/ggg-session.js - a session's host: what makes and runs the code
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
export function session(host) {
  let memory;                           // the session's
  const table = new WebAssembly.Table({ element: 'anyfunc', initial: 65536 });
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
  // among the host's own and what the pieces before it export.
  function make(library, hex) {
    const bytes = Uint8Array.from(hex.match(/../g) ?? [],
                                  (pair) => parseInt(pair, 16));
    const module = new WebAssembly.Module(bytes);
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
    const { exports } = new WebAssembly.Instance(
      module, host.imports(module, memory, kept));
    Object.assign(kept[library] ??= {}, exports);
  }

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

  // Calls what a statement asked to have run, and says its values. What
  // was asked for before it began is not for it.
  async function run(types) {
    const f = kept['(repl)']['%run'];
    let result;
    if (word) Atomics.store(word, 0, 0);
    stopping = stopped = false;
    running = true;
    try {
      result = waits ? await WebAssembly.promising(f)() : f();
    } catch (e) {
      host.said(STOPPED, e instanceof WebAssembly.Exception
        ? 'it threw, and nothing caught it'
        : e.message === 'unreachable' && stopped ? 'it was stopped'
        : `it stopped: ${e.message}`);
      return;
    } finally {
      running = false;
    }
    if (types.length === 0) return;
    const values = types.length === 1 ? [result] : result;
    host.said(VALUE, values.map((v, i) => written(v, types[i])).join(' '));
  }

  const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
    c === 'n' ? '\n' : c === 't' ? '\t' : c);

  // Does what the compiler answered, a line at a time.
  async function act(lines) {
    for (const line of lines) {
      const [what, a, b] = line.split('\t');
      try {
        if (what === 'piece') make(a, b);
        else if (what === 'run') await run(a ? a.split(' ') : []);
        else if (what === 'say') host.said(SAID, plain(a));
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

  return {
    // Takes what the compiler answered, a string of the app's, and sees
    // to it once the answers before it are done.
    do(answer) {
      const lines = host.string(answer).split('\n').filter(Boolean);
      turn = turn.then(() => act(lines));
    },
    // Stops what runs, at its next look.
    stop() {
      if (!running) return;
      stopping = true;
      if (word) Atomics.or(word, 0, 1);
    },
  };
}
