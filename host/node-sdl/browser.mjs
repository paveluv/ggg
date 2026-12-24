// host/node-sdl/browser.mjs - what a browser has and Node lacks, of the
// little that the host in JavaScript (host/js/) calls by a browser's
// own names: a worker, as a browser's script has one; a canvas that is
// on no page, for the glyphs of a font; and the word that a page's
// memory may be shared. Whatever imports this file has them, in any
// thread.
//
// This file is also what a worker runs first, under Node: it gives the
// thread the names that a browser's worker has for itself, and then
// loads the file that the worker was made of.

import {
  Worker as Thread, isMainThread, parentPort, workerData,
} from 'node:worker_threads';
import { createRequire } from 'node:module';

// Node's threads share a memory with nothing asked.
globalThis.crossOriginIsolated = true;

// loaded for the first canvas: a thread of an app's has none
let canvas = null;
globalThis.OffscreenCanvas = function OffscreenCanvas(width, height) {
  canvas ??= createRequire(import.meta.url)('@napi-rs/canvas');
  return canvas.createCanvas(width, height);
};

const threads = new Set();      // the workers made here, while they run

globalThis.Worker = class Worker {
  constructor(url) {
    this.onmessage = null;
    this.onerror = null;
    const thread = new Thread(new URL(import.meta.url), {
      workerData: { runs: String(url) },
    });
    this.thread = thread;
    threads.add(thread);
    thread.on('message', (data) => this.onmessage?.({ data }));
    thread.on('error', (e) => this.onerror?.({ message: e.message }));
    thread.on('exit', () => threads.delete(thread));
  }

  postMessage(what, given) {
    this.thread.postMessage(what, given);
  }

  terminate() {
    this.thread.terminate();
  }
};

// Ends every worker that this thread made and that still runs, and
// with each the workers that it made: an app that is left takes its
// threads with it. Returns once they have ended.
export function endWorkers() {
  const ending = [...threads].map((thread) => thread.terminate());
  threads.clear();
  return Promise.all(ending);
}

if (!isMainThread && workerData?.runs) {
  globalThis.self = globalThis;
  globalThis.WorkerGlobalScope = class WorkerGlobalScope {
    static [Symbol.hasInstance](what) {
      return what === globalThis;
    }
  };
  globalThis.postMessage = (what, given) => parentPort.postMessage(what, given);
  globalThis.close = () => process.exit();
  await import(workerData.runs);
  // what was sent meanwhile has waited for this
  parentPort.on('message', (data) => globalThis.onmessage?.({ data }));
}
