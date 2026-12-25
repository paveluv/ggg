// host/node/node.mjs - Node's host for a module of the stack: what a module
// can be given where there is no screen. It provides the groups "host"
// (a log, the time, random bytes), "args", "file", "thread" and "net"
// (host/node/node-net.mjs) of ggg/host.schwa, and
// stands in for any other function a module imports with one that does
// nothing, so that a module that draws can still be run for what it
// computes.

import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync,
  renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { availableParallelism, constants } from 'node:os';
import { setFlagsFromString } from 'node:v8';
import { isMainThread, Worker } from 'node:worker_threads';
import { listInto } from '../js/ggg-file.js';
import { netBridge } from './node-net.mjs';

// V8 has a thread that compiles JavaScript while the program runs. In Node
// 26 that thread may wait for the main one as Node ends, and Node for it:
// a program that has done its work and written it then never ends, of some
// programs every other run, most of them with threads. So V8 does without
// that thread here: what it would compile, a host's few functions, is
// compiled where it is called.
if (isMainThread) setFlagsFromString('--no-concurrent-sparkplug');

// Compiles the module in a file. A file that can't be read, or that has no
// module in it, is an error that says so in a line.
export async function moduleOf(path) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (e) {
    throw new Error(e.code === 'ENOENT' ? `no such file: ${path}`
      : `${path} can't be read: ${e.message}`);
  }
  try {
    return await WebAssembly.compile(bytes);
  } catch (e) {
    throw new Error(`${path} is no module: ${e.message}`);
  }
}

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

// Why a call of the files' failed, by the code that Node gives its
// error: the kinds of ggg/host.schwa's file-error, of which 1 is any
// other.
const KINDS = {
  ENOENT: 2, EACCES: 3, EPERM: 3, EROFS: 3, EISDIR: 4, ENOTDIR: 5,
  ENOSPC: 6, EDQUOT: 6, EMFILE: 7, ENFILE: 7, EPIPE: 8,
  EBADF: 9, ENAMETOOLONG: 10, EBUSY: 11, ETXTBSY: 11, EIO: 12,
  EFBIG: 13, EEXIST: 14, ENOTEMPTY: 14,
};

// How much of a file is read at once, on its way to the module's memory.
const PIECE = 1 << 20;

// Sleeps for a thousandth of a second: a file that is left not to
// block, as Node may leave a pipe, says that it can take or give
// nothing now, and is asked again.
const nap = new Int32Array(new SharedArrayBuffer(4));
const later = (e) => e.code === 'EAGAIN' && Atomics.wait(nap, 0, 0, 1);

// Writes all of the bytes to a descriptor, at once: so what is written
// is there before the next thing, in the order it was written, and
// none of it waits in Node to be lost when the program exits.
export function writeAll(fd, bytes) {
  for (let at = 0; at < bytes.length;) {
    try {
      at += writeSync(fd, bytes, at, bytes.length - at);
    } catch (e) {
      if (!later(e)) throw e;
    }
  }
}

// Node keeps ten of the functions that an error was in unless it is told
// how many: more are said below, and one that called itself is many.
Error.stackTraceLimit = 50;

// What a failure of the module's says, in lines: a trap, a stack that
// has no room left, or an exception that nothing in the module caught.
// A trap says which functions it was in, the innermost first, by the
// names that the module has for them, a function that called itself
// once. Any other error is none of the module's, and says nothing here.
export function failure(e) {
  if (e instanceof WebAssembly.Exception) {
    return ['it threw, and nothing caught it'];
  }
  if (!(e instanceof WebAssembly.RuntimeError || e instanceof RangeError)) {
    return undefined;
  }
  // the stack's frames that are the module's: "at name (wasm://...)"
  const frames = (e.stack || '').split('\n')
    .map(line => /^\s*at (\S+) \(wasm:/.exec(line))
    .filter(Boolean)
    .map(found => found[1].replace(/^.*\.wasm\./, ''))
    .filter((name, i, all) => name !== all[i - 1]);
  return frames.length
    ? [e.message, `  in ${frames.slice(0, 12).join(' < ')}`]
    : [e.message];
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

  // Bytes of the module's memory, where they are. An address comes from
  // the module with a sign, which past 2 GB it has not.
  const bytes = (at, n) => new Uint8Array(memory().buffer, at >>> 0, n);

  // A string in the module's memory: its length, then its UTF-8. Its
  // bytes are copied out, since a shared memory's can't be decoded where
  // they are.
  const decoder = new TextDecoder();
  const stringLength = (at) =>
    new Uint32Array(memory().buffer, at >>> 0, 1)[0];
  const string = (at) =>
    decoder.decode(bytes(at + 4, stringLength(at)).slice());

  // why the last call of the files' that failed failed, in this
  // thread: its kind and the system's number. What is read or written of
  // the module's memory is so outside of what is tried: an address or a
  // length that is no place there is no failure of a file's, and stops
  // the module, as it does in a program with no engine.
  let failure = 0, code = 0;
  function failed(e) {
    failure = KINDS[e.code] ?? 1;
    code = Math.abs(e.errno ?? 0);
    return -1;
  }
  const EBADF = { code: 'EBADF', errno: constants.errno.EBADF };
  const EINVAL = { code: 'EINVAL', errno: constants.errno.EINVAL };
  const EFBIG = { code: 'EFBIG', errno: constants.errno.EFBIG };

  // A module that writes to open files has its log written the same
  // way, at once, so that the two keep their order.
  const puts = WebAssembly.Module.imports(module)
    .some(({ module: m, name }) => m === 'file' && name === 'put');
  function log(at) {
    if (!puts) return console.log(string(at));
    const length = stringLength(at);
    const line = new Uint8Array(length + 1);
    line.set(bytes(at + 4, length));
    line[length] = 10;
    writeAll(1, line);
  }

  // How many bytes there are of a file, by what the system says of it,
  // or -1: of what is there and is no file to read, of which the system
  // has nothing to say.
  function sized(stat) {
    if (stat.isFile()) return stat.size;
    failure = stat.isDirectory() ? 4 : 1;
    code = 0;
    return -1;
  }

  const net = netBridge(memory, string);
  const groups = {
    host: {
      log,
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
        if (encoded[i]) bytes(at, encoded[i].length).set(encoded[i]);
      },
    },
    file: {
      size(path) {
        const name = string(path);
        try {
          const size = sized(statSync(name));
          return size <= 0x7fffffff ? size : failed(EFBIG);
        } catch (e) {
          return failed(e);
        }
      },
      // no more of the file is read than is asked for: Node reads none
      // whole that is of 2 GB
      read(path, at, n) {
        const name = string(path);
        const piece = new Uint8Array(Math.max(0, Math.min(n, PIECE)));
        let fd, got = 0;
        try {
          fd = openSync(name, 'r');
        } catch (e) {
          return failed(e);
        }
        try {
          while (got < n) {
            let more;
            try {
              more = readSync(fd, piece, 0, Math.min(n - got, PIECE), null);
            } catch (e) {
              return failed(e);
            }
            if (more === 0) break;
            bytes(at + got, more).set(piece.subarray(0, more));
            got += more;
          }
        } finally {
          closeSync(fd);
        }
        return got;
      },
      write(path, at, n) {
        const name = string(path);
        // a copy: the memory's own bytes may move while Node writes
        const data = bytes(at, n).slice();
        try {
          writeFileSync(name, data);
          return 0;
        } catch (e) {
          return failed(e);
        }
      },
      // a file that isn't there is no failure: what was asked is so
      remove(path) {
        const name = string(path);
        try {
          unlinkSync(name);
          return 0;
        } catch (e) {
          return e.code === 'ENOENT' ? 0 : failed(e);
        }
      },
      rename(from, to) {
        const [was, is] = [string(from), string(to)];
        try {
          renameSync(was, is);
          return 0;
        } catch (e) {
          return failed(e);
        }
      },
      'make-folder'(path) {
        const name = string(path);
        try {
          mkdirSync(name);
          return 0;
        } catch (e) {
          return failed(e);
        }
      },
      // the names in a folder, as the host in JavaScript lists them
      list: (path, at, bytes) => listInto(memory(), string(path), at, bytes),
      error: () => failure,
      'error-code': () => code,
      // An open file's handle is its descriptor and 1, which every
      // worker shares: 1, 2 and 3 are the standard input, output and
      // error.
      open(path, how) {
        const flags = ['r', 'w', 'a', 'wx'][how];
        if (!flags) return failed(EINVAL);
        const name = string(path);
        try {
          return openSync(name, flags) + 1;
        } catch (e) {
          return failed(e);
        }
      },
      take(h, at, n) {
        if (h < 1) return failed(EBADF);
        const to = bytes(at, n);
        for (;;) {
          try {
            return readSync(h - 1, to, 0, n, null);
          } catch (e) {
            // a pipe's end, as Windows says it
            if (e.code === 'EOF') return 0;
            if (!later(e)) return failed(e);
          }
        }
      },
      // Of a place in the file, a BigInt. One below 0 would be to Node
      // where the last read ended.
      'take-from'(h, from, at, n) {
        if (h < 1) return failed(EBADF);
        if (from < 0n) return failed(EINVAL);
        const to = bytes(at, n);
        let got = 0;
        while (got < n) {
          try {
            const more = readSync(h - 1, to, got, n - got, from + BigInt(got));
            if (more === 0) break;
            got += more;
          } catch (e) {
            if (e.code === 'EOF') break;
            if (!later(e)) return failed(e);
          }
        }
        return got;
      },
      'how-long'(h) {
        if (h < 1) return failed(EBADF);
        try {
          return sized(fstatSync(h - 1));
        } catch (e) {
          return failed(e);
        }
      },
      put(h, at, n) {
        if (h < 1) return failed(EBADF);
        const from = bytes(at, n);
        try {
          writeAll(h - 1, from);
          return n;
        } catch (e) {
          return failed(e);
        }
      },
      close(h) {
        if (h >= 1 && h <= 3) return 0;
        if (h < 1) return failed(EBADF);
        try {
          closeSync(h - 1);
          return 0;
        } catch (e) {
          return failed(e);
        }
      },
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
