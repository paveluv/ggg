// host/node/node-net.mjs - the group "net" of ggg/host.schwa for Node's
// host of a program of the command line and of the tests, whose module
// is called through and never lets Node's own loop turn: a connection's
// bytes come by that loop, so its connections are in a worker, which
// runs the host in JavaScript's own (host/js/ggg-net.js). Each call is a
// message to the worker and a sleep on a word of memory that the two
// share, until it answers; what is sent and what has come go by more of
// that memory. So net-wait truly sleeps here, until there is news.
//
// This file is both: what the module's thread calls, and, run as the
// worker, what answers. The worker is made at the module's first call
// of the group, so a module that names none has none.

import { isMainThread, parentPort, Worker, workerData }
  from 'node:worker_threads';
import { Net, randomBytes } from '../js/ggg-net.js';

// The most that one call moves: what is sent and what has come.
const ROOM = 1 << 20;

// The group "net", and "random" of "host", for a module whose memory
// `memory` returns, as `string` reads its strings.
export function netBridge(memory, string) {
  let worker = null;
  let told = null;              // the word slept on, and the answer
  let moved = null;             // the bytes that go either way
  function call(op, ...args) {
    if (!worker) {
      told = new Int32Array(new SharedArrayBuffer(8));
      moved = new Uint8Array(new SharedArrayBuffer(ROOM));
      worker = new Worker(new URL(import.meta.url), {
        workerData: { net: true, told, moved },
      });
      // the process ends when the program does, connections or none
      worker.unref();
    }
    Atomics.store(told, 0, 0);
    worker.postMessage({ op, args });
    Atomics.wait(told, 0, 0);
    return told[1];
  }
  const bytes = (at, n) => new Uint8Array(memory().buffer, at >>> 0, n);
  return {
    random(at, n) {
      bytes(at, n).set(randomBytes(n));
      return n;
    },
    net: {
      lookup: (name) => call('lookup', string(name)),
      open: (kind, at, port) => call('open', kind, [...bytes(at, 16)], port),
      send(h, at, n) {
        if (!worker) return -7;
        const part = Math.min(n, ROOM);
        moved.set(bytes(at, part));
        return call('send', h, part);
      },
      receive(h, at, room) {
        if (!worker) return -7;
        const got = call('receive', h, Math.min(room, ROOM));
        if (got > 0) bytes(at, got).set(moved.subarray(0, got));
        return got;
      },
      close: (h) => worker && call('close', h),
      wait: (ms) => (worker ? call('wait', ms) : 0),
      // Node has connections, and so none of a browser's
      fetch: () => 0,
    },
  };
}

// The worker: each message is a call, answered in the word.
if (!isMainThread && workerData?.net) {
  const { told, moved } = workerData;
  const net = new Net();
  const answer = (n) => {
    told[1] = n;
    Atomics.store(told, 0, 1);
    Atomics.notify(told, 0);
  };
  const does = {
    lookup: (name) => net.lookup(name),
    open: (kind, address, port) =>
      net.open(kind, Uint8Array.from(address), port),
    send: (h, n) => net.send(h, moved.subarray(0, n)),
    receive: (h, room) => net.receive(h, moved.subarray(0, room)),
    close: (h) => net.close(h),
    wait: (ms) => net.waited(ms),
  };
  parentPort.on('message', async ({ op, args }) => {
    answer((await does[op](...args)) ?? 0);
  });
}
