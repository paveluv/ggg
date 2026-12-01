// host/ggg-thread.js - a thread of a module, in a browser: a worker that
// makes its own instance of the module, with the memory of the thread
// that started it, and calls what the instance exports as "thread"
// (ggg/thread.schwa). The thread is over when that returns.
//
// This file is both what starts such a worker and what the worker runs.
// A thread has the log, the time and threads of its own to start; what
// draws is the first thread's, and does nothing here.

// Starts a thread of `module` on `memory`, to call the function whose
// value is `body` with `arg`. It begins once the code that asked has
// returned to the browser.
export function startThread(module, memory, body, arg) {
  const worker = new Worker(import.meta.url, { type: 'module' });
  worker.onerror = (e) => {
    console.error(`ggg: a thread stopped: ${e.message}`);
  };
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
// functions for each of "host" and "thread" (ggg/host.schwa).
export function threadGroups(module, memory) {
  return {
    host: {
      log: (s) => console.log(stringAt(memory(), s)),
      now: () => performance.timeOrigin + performance.now(),
      // the tag of what JavaScript throws
      error: WebAssembly.JSTag,
    },
    thread: {
      start: (body, arg) => startThread(module, memory(), body, arg),
      cores: () => navigator.hardwareConcurrency || 1,
    },
  };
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
    const groups = threadGroups(module, () => memory);
    const instance = await WebAssembly.instantiate(
      module, importsOf(module, groups, memory));
    instance.exports.thread(body, arg);
    self.close();
  };
}
