// host/node/node-thread.mjs - a thread of a module, under Node: a worker
// that makes its own instance of the module, with the memory of the
// thread that started it, and calls what the instance exports as
// "thread" (ggg/thread.schwa). The thread is over when that returns. It
// has no network, as a thread has on no host (NETWORK.md).
//
// A thread that fails ends the program, as the first one does, where
// the program's runner says how (tools/run.mjs): the runner is told
// what the failure says, in Node's own thread. That thread may be
// waiting in the module, where no worker's message reaches it; what
// the inspector sends does, since V8 interrupts the thread for it, and
// this worker opens a session of the inspector's there. Where no runner
// says how, or Node has no inspector, the error goes to the thread that
// started this one, as any worker's does.
import { workerData } from 'node:worker_threads';
import { failure, nodeInstance } from './node.mjs';

const { module, memory, args, body, arg } = workerData;
const none = () => 0;
const net = { lookup: none, open: none, send: none, receive: none,
              close: none, wait: none, fetch: none };
try {
  nodeInstance(module, args, memory, { net }).thread(body, arg);
} catch (e) {
  const said = failure(e);
  if (said) await told(said);
  throw e;
}

// Tells Node's own thread what the failure says, and returns only if
// nothing there ends the program for it.
async function told(said) {
  let Session;
  try {
    ({ Session } = await import('node:inspector/promises'));
  } catch {
    return;
  }
  const session = new Session();
  session.connectToMainThread();
  // a timer keeps the worker until the answer comes, which it does only
  // if the program goes on: Node would end the worker before
  const held = setInterval(none, 1 << 30);
  await session.post('Runtime.evaluate', { expression:
    `globalThis[Symbol.for('ggg thread failed')]?.(${JSON.stringify(said)})`,
  });
  clearInterval(held);
  session.disconnect();
}
