// host/node.mjs - Node's host for a module of the stack: what a module
// can be given where there is no screen. It provides the groups "host"
// (a log, the time), "args" and "file" of ggg/host.schwa, and stands in
// for any other function a module imports with one that does nothing,
// so that a module that draws can still be run for what it computes.

import { readFileSync, statSync, writeFileSync } from 'node:fs';

// Returns the imports for a compiled module. `memory` is a function that
// returns the module's memory, which exists only once it is instantiated;
// `args` is the arguments a program is run with, as strings.
export function nodeImports(module, memory, args = []) {
  const encoded = args.map((a) => new TextEncoder().encode(a));

  // A string in the module's memory: its length, then its UTF-8.
  const decoder = new TextDecoder();
  function string(at) {
    const length = new Uint32Array(memory().buffer, at, 1)[0];
    return decoder.decode(new Uint8Array(memory().buffer, at + 4, length));
  }

  const groups = {
    host: {
      log: (s) => console.log(string(s)),
      now: () => Date.now(),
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
    },
  };

  const imports = {};
  for (const { module: m, name, kind } of WebAssembly.Module.imports(module)) {
    if (kind !== 'function') continue;
    (imports[m] ??= {})[name] = groups[m]?.[name] ?? (() => 0);
  }
  return imports;
}
