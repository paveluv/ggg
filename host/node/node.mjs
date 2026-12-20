// host/node/node.mjs - Node's host for a module of the stack: what a module
// can be given where there is no screen. It provides the groups "host"
// (a log, the time, random bytes), "args", "file", "thread" and "net"
// (host/node/node-net.mjs) of ggg/host.schwa, and
// stands in for any other function a module imports with one that does
// nothing, so that a module that draws can still be run for what it
// computes.

import { readFileSync, statSync, unlinkSync, writeFileSync }
  from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { listInto } from '../js/ggg-file.js';
import { netBridge } from './node-net.mjs';

// Returns the memory that a module asks to be given, or undefined if the
// module makes its own. Such a module says the memory's pages in a
// section named "memory": at first and at most, if its threads share
// the memory, or only at first.
export function nodeMemory(module) {
  const [section] = WebAssembly.Module.customSections(module, 'memory');
  if (!section) return undefined;
  const [initial, maximum] =
    new TextDecoder().decode(section).split(' ').map(Number);
  return new WebAssembly.Memory(
    maximum === undefined ? { initial } : { initial, maximum, shared: true });
}

// Makes an instance of a compiled module on this host, and returns what
// it exports. `args` is the arguments a program is run with, as strings;
// `given` is the memory of the thread that started this one; `more` is
// groups of functions besides the host's own, which a test may bring,
// and functions to have in place of the host's, group by group.
export function nodeInstance(module, args = [], given, more = {}) {
  const shared = given ?? nodeMemory(module);
  let exports;
  const imports =
    nodeImports(module, () => shared ?? exports.memory, args, shared, more);
  ({ exports } = new WebAssembly.Instance(module, imports));
  return exports;
}

// Returns the imports for a compiled module. `memory` is a function that
// returns the module's memory, which exists only once it is instantiated
// if the module makes its own; `shared` is the memory to give a module
// that asks for one.
export function nodeImports(module, memory, args = [], shared, more = {}) {
  const encoded = args.map((a) => new TextEncoder().encode(a));

  // A string in the module's memory: its length, then its UTF-8. Its
  // bytes are copied out, since a shared memory's can't be decoded where
  // they are.
  const decoder = new TextDecoder();
  function string(at) {
    const length = new Uint32Array(memory().buffer, at, 1)[0];
    return decoder.decode(
      new Uint8Array(memory().buffer, at + 4, length).slice());
  }

  const net = netBridge(memory, string);
  const groups = {
    host: {
      log: (s) => console.log(string(s)),
      random: net.random,
      now: () => performance.timeOrigin + performance.now(),
      // the tag of what JavaScript throws
      error: WebAssembly.JSTag,
      // what a module that is interruptible asks when the word it looks
      // at was raised, with the bits that were (ggg/host.schwa): bit 1
      // is to stop, and the rest is nothing to this host
      attention: (raised) => raised & 1,
    },
    args: {
      count: () => encoded.length,
      size: (i) => encoded[i]?.length ?? 0,
      read(i, at) {
        if (encoded[i]) new Uint8Array(memory().buffer, at).set(encoded[i]);
      },
    },
    file: {
      size(path) {
        try {
          const stat = statSync(string(path));
          return stat.isFile() ? stat.size : -1;
        } catch {
          return -1;
        }
      },
      read(path, at, bytes) {
        try {
          const data = readFileSync(string(path)).subarray(0, bytes);
          new Uint8Array(memory().buffer, at, data.length).set(data);
          return data.length;
        } catch {
          return -1;
        }
      },
      write(path, at, bytes) {
        try {
          // a copy: the memory's own bytes may move while Node writes
          const data = new Uint8Array(memory().buffer, at, bytes).slice();
          writeFileSync(string(path), data);
          return 0;
        } catch {
          return -1;
        }
      },
      // a file that isn't there is no failure: what was asked is so
      remove(path) {
        try {
          unlinkSync(string(path));
          return 0;
        } catch (e) {
          return e.code === 'ENOENT' ? 0 : -1;
        }
      },
      // the names in a folder, as the host in JavaScript lists them
      list: (path, at, bytes) => listInto(memory(), string(path), at, bytes),
    },
    net: net.net,
    thread: {
      cores: () => availableParallelism(),
      // a thread is a worker with an instance of its own, made of the
      // same module and the same memory (host/node/node-thread.mjs)
      start(body, arg) {
        new Worker(new URL('./node-thread.mjs', import.meta.url), {
          workerData: { module, memory: shared, args, body, arg },
        });
      },
    },
  };
  // what the caller brings: a group of its own, or functions of a group
  // above in place of this host's
  for (const [group, functions] of Object.entries(more)) {
    groups[group] = { ...groups[group], ...functions };
  }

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
