// host/js/ggg-thread.js - a thread of a module, in a browser: a worker that
// makes its own instance of the module, with the memory of the thread
// that started it, and calls what the instance exports as "thread"
// (ggg/thread.schwa). The thread is over when that returns. Under Node
// a worker is made to be as a browser's is (host/node-sdl/browser.mjs).
//
// This file is both what starts such a worker and what the worker runs.
// A thread has the log, the time and threads of its own to start; what
// draws is the first thread's, and does nothing here.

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
// decoded where they are.
export function stringAt(memory, at) {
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
// bit 4 where the module's app is to see to the key. If it was asked and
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

if (typeof WorkerGlobalScope !== 'undefined'
    && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { module, memory, body, arg } }) => {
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
