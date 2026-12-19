// host/node/node-thread.mjs - a thread of a module, under Node: a worker
// that makes its own instance of the module, with the memory of the
// thread that started it, and calls what the instance exports as
// "thread" (ggg/thread.schwa). The thread is over when that returns. It
// has no network, as a thread has on no host (NETWORK.md).
import { workerData } from 'node:worker_threads';
import { nodeInstance } from './node.mjs';

const { module, memory, args, body, arg } = workerData;
const none = () => 0;
const net = { lookup: none, open: none, send: none, receive: none,
              close: none, wait: none, fetch: none };
nodeInstance(module, args, memory, { net }).thread(body, arg);
