// host/js/ggg-file.js - the group "file" of ggg/host.schwa, for a host
// in JavaScript: the files of a tree, and the list of a folder of it.
// Under Node they are read from the disk; in a browser, a file is asked
// of the page's server, and no folder is listed, which a server of
// files has no one way to say. Node's own host lists a folder with
// what is here too (host/node/node.mjs).

const disk = globalThis.process?.getBuiltinModule?.('node:fs');
const url = globalThis.process?.getBuiltinModule?.('node:url');

// What a path's stat is, or null if there is none to have.
function stat(path) {
  try {
    return disk.statSync(path);
  } catch {
    return null;
  }
}

// Returns the answer to "file" "list" of the folder at a path, as bytes
// laid out as ggg/host.schwa says, or null if there is no folder there:
// the names as the disk has them, each with its size and the time it
// was last changed, and a slash after a folder's.
export function listing(folder) {
  let names;
  try {
    names = disk.readdirSync(folder);
  } catch {
    return null;
  }
  const encoder = new TextEncoder();
  const told = names.map((name) => {
    const is = stat(`${folder}/${name}`);
    return {
      name: encoder.encode(is?.isDirectory() ? `${name}/` : name),
      size: is?.isFile() ? is.size : -1,
      time: is ? is.mtimeMs : -1,
    };
  });
  // the records, and then the strings, each at a multiple of 4
  let end = 8 + 24 * told.length;
  for (const one of told) {
    one.at = end;
    end += (4 + one.name.length + 3) & ~3;
  }
  const bytes = new Uint8Array(end);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, told.length, true);
  told.forEach((one, k) => {
    view.setBigInt64(8 + 24 * k, BigInt(one.size), true);
    view.setFloat64(16 + 24 * k, one.time, true);
    view.setUint32(24 + 24 * k, one.at, true);
    view.setUint32(one.at, one.name.length, true);
    bytes.set(one.name, one.at + 4);
  });
  return bytes;
}

// "file" "list": writes the list of the folder at a path in `memory` at
// `at`, if it fits in `bytes`, and returns how many bytes it is; or -1
// if there is no folder there, or no disk. An address comes from a
// module as an i32, which past 2 GB is a number below 0: `at >>> 0` is
// the place in memory, here and wherever a module gives one.
export function listInto(memory, folder, at, bytes) {
  const answer = disk && listing(folder);
  if (!answer) return -1;
  if (answer.length <= bytes) {
    new Uint8Array(memory.buffer, at >>> 0, answer.length).set(answer);
  }
  return answer.length;
}

// The group "file" of a module that reads the files of the tree at
// `base`, a URL, each read as it is first asked for, and once; `string`
// reads a string of the module's, and `memory` returns its memory. A
// browser's worker may wait for a file that it asks its server for, and
// a page's own thread may not, so there it reads none. Node reads the
// disk. A folder is listed as it is each time.
// The "args" group: the arguments that a module is run with, strings,
// each written where the module says; `memory` returns its memory.
export function args(given, memory) {
  const encoded = given.map((a) => new TextEncoder().encode(String(a)));
  return {
    count: () => encoded.length,
    size: (i) => encoded[i]?.length ?? 0,
    read(i, at) {
      if (encoded[i]) new Uint8Array(memory().buffer, at >>> 0).set(encoded[i]);
    },
  };
}

export function files(base, string, memory) {
  const read = new Map();
  const waits = typeof WorkerGlobalScope !== 'undefined';
  function file(path) {
    if (!read.has(path)) {
      let bytes = null;
      try {
        if (disk) {
          bytes = new Uint8Array(disk.readFileSync(new URL(path, base)));
        } else if (waits) {
          const request = new XMLHttpRequest();
          request.open('GET', new URL(path, base), false);
          request.responseType = 'arraybuffer';
          // a browser may else take what it kept of a file that has long
          // been as it was, though it has just been changed
          request.setRequestHeader('Cache-Control', 'max-age=0');
          request.send();
          if (request.status === 200) bytes = new Uint8Array(request.response);
        }
      } catch {
        // there is none to read
      }
      read.set(path, bytes);
    }
    return read.get(path);
  }
  return {
    // 2 GB and more is no i32's size, and a file that is not read
    size(path) {
      const n = file(string(path))?.length ?? -1;
      return n <= 0x7fffffff ? n : -1;
    },
    read(path, at, bytes) {
      const data = file(string(path))?.subarray(0, bytes);
      if (!data) return -1;
      new Uint8Array(memory().buffer, at >>> 0, data.length).set(data);
      return data.length;
    },
    write: () => -1,
    remove: () => -1,
    list: (path, at, bytes) => (disk ? listInto(
      memory(), url.fileURLToPath(new URL(string(path), base)), at, bytes)
      : -1),
  };
}
