// host/node/node-thread.mjs - a thread of a module, under Node: a worker
// that makes its own instance of the module, with the memory of the
// thread that started it, and calls what the instance exports as
// "thread" (ggg/thread.schwa). The thread is over when that returns.
import { workerData } from 'node:worker_threads';
import { nodeInstance } from './node.mjs';

const { module, memory, args, body, arg } = workerData;
nodeInstance(module, args, memory).thread(body, arg);
