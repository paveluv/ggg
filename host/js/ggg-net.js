// host/js/ggg-net.js - the group "net" of ggg/host.schwa, and "host"
// "random", for a host in JavaScript (NETWORK.md, What a host does).
// Under Node a connection is node:net's and a name is looked up by
// node:dns, with every address the system has for it; a browser has no
// connections to give, and asks for a URL with its own fetch instead.
//
// Nothing here waits: what comes on a connection is queued as Node
// hands it on, until the module takes it, and a connection that holds
// a megabyte that nobody has taken is read no more until it is taken.
// What a module is told is only what the system said: which address,
// how long to wait and what to do next are the module's own to decide.
//
// `Net` is the handles, with bytes as JavaScript has them, and
// `netGroups` gives them to a module in its own thread, where net-wait
// is at once. Node's host for a program of the command line runs the
// same `Net` in a worker of its own (host/node/node-net.mjs), whose
// net-wait sleeps.

const builtin = globalThis.process?.getBuiltinModule;
const sockets = builtin?.('node:net');
const names = builtin?.('node:dns');

// What a connection may hold that nobody has taken, before it is read
// no more until some is.
const MOST = 1 << 20;

// What a failure is to a module, by the system's code for it.
const FAILED = {
  ECONNREFUSED: -2,
  ENETUNREACH: -3, EHOSTUNREACH: -3, ENETDOWN: -3, EHOSTDOWN: -3,
  EADDRNOTAVAIL: -3,
  ETIMEDOUT: -4,
  ECONNRESET: -5, EPIPE: -5, ECONNABORTED: -5,
  ENOTFOUND: -6, ENODATA: -6,
};
const failed = (e) => FAILED[e?.code] ?? -7;

// An address as 16 bytes, IPv6's, of which an IPv4 address is
// ::ffff:a.b.c.d; or null for one that has a zone, which no 16 bytes
// say.
export function addressBytes(text) {
  const bytes = new Uint8Array(16);
  if (!text.includes(':')) {
    bytes[10] = bytes[11] = 0xff;
    text.split('.').forEach((part, k) => { bytes[12 + k] = Number(part); });
    return bytes;
  }
  if (text.includes('%')) return null;
  // an IPv4 address at its end is two groups
  const last = text.lastIndexOf(':');
  if (text.includes('.', last)) {
    const four = addressBytes(text.slice(last + 1)).subarray(12);
    text = `${text.slice(0, last)}:${((four[0] << 8) | four[1]).toString(16)}`
      + `:${((four[2] << 8) | four[3]).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const groups = (part) => (part ? part.split(':') : []);
  const front = groups(head);
  const back = tail === undefined ? [] : groups(tail);
  const all = [...front,
    ...Array(8 - front.length - back.length).fill('0'), ...back];
  all.forEach((group, k) => {
    const n = parseInt(group, 16);
    bytes[2 * k] = n >> 8;
    bytes[2 * k + 1] = n & 0xff;
  });
  return bytes;
}

// The text of an address of 16 bytes, as Node takes one.
export function addressText(bytes) {
  const mapped = bytes.subarray(0, 10).every((b) => b === 0)
    && bytes[10] === 0xff && bytes[11] === 0xff;
  if (mapped) return [...bytes.subarray(12)].join('.');
  const groups = [];
  for (let k = 0; k < 16; k += 2) {
    groups.push(((bytes[k] << 8) | bytes[k + 1]).toString(16));
  }
  return groups.join(':');
}

// Random bytes from the system's source of secrets, n of them.
export function randomBytes(n) {
  const bytes = new Uint8Array(n);
  for (let at = 0; at < n; at += 65536) {
    crypto.getRandomValues(bytes.subarray(at, Math.min(n, at + 65536)));
  }
  return bytes;
}

// The handles of one module: lookups and connections, and a browser's
// fetches, each a queue of what has come and how it ended.
export class Net {
  constructor() {
    this.handles = new Map();
    this.next = 1;
    this.news = false;          // something happened since net-wait
    this.woken = null;          // what net-wait sleeps on, if it does
  }

  // There is news: whoever sleeps in net-wait wakes.
  tell() {
    this.news = true;
    const woken = this.woken;
    this.woken = null;
    woken?.();
  }

  made(more) {
    const handle = { queue: [], queued: 0, end: 0, wantRead: false,
                     wantWrite: false, ...more };
    const h = this.next++;
    this.handles.set(h, handle);
    return [h, handle];
  }

  // What has come on a handle: queued, and news if it was waited for.
  came(handle, bytes) {
    handle.queue.push(bytes);
    handle.queued += bytes.length;
    if (handle.queued >= MOST) handle.pause?.();
    if (handle.wantRead) {
      handle.wantRead = false;
      this.tell();
    }
  }

  // A handle ended, in order (-1) or not: said once, and kept.
  ended(handle, how) {
    if (!handle.end) handle.end = how;
    this.tell();
  }

  lookup(name) {
    if (!names) return 0;
    const [h, handle] = this.made({});
    names.lookup(name, { all: true, verbatim: true }, (e, found) => {
      if (!this.handles.has(h)) return;
      if (e) return this.ended(handle, failed(e));
      for (const { address } of found) {
        const bytes = addressBytes(address);
        if (bytes) this.came(handle, bytes);
      }
      this.ended(handle, -1);
    });
    return h;
  }

  open(kind, address, port) {
    if (!sockets) return 0;
    if (kind !== 0) return -1;
    const socket = sockets.connect({ host: addressText(address), port });
    socket.setNoDelay(true);
    const [h, handle] = this.made({
      socket, connected: false,
      pause: () => socket.pause(),
      resume: () => socket.resume(),
    });
    const writable = () => {
      if (handle.wantWrite) {
        handle.wantWrite = false;
        this.tell();
      }
    };
    socket.on('connect', () => {
      handle.connected = true;
      writable();
    });
    socket.on('drain', writable);
    socket.on('data', (bytes) => this.came(handle, new Uint8Array(bytes)));
    socket.on('end', () => this.ended(handle, -1));
    socket.on('error', (e) => this.ended(handle, failed(e)));
    socket.on('close', () => this.ended(handle, -1));
    return h;
  }

  // Hands over `bytes`, a view that the caller may write over after,
  // and says how many were taken; of none, 1 if the connection is made.
  send(h, bytes) {
    const handle = this.handles.get(h);
    if (!handle?.socket) return -7;
    if (handle.end < -1) return handle.end;
    if (handle.end || handle.socket.writableEnded) return -1;
    if (!handle.connected || handle.socket.writableLength >= MOST) {
      handle.wantWrite = true;
      return 0;
    }
    if (!bytes.length) return 1;
    handle.socket.write(bytes.slice());
    return bytes.length;
  }

  // Writes what has come into `to`, as much as fits, and says how much;
  // or 0, or how it ended.
  receive(h, to) {
    const handle = this.handles.get(h);
    if (!handle) return -7;
    if (!handle.queued) {
      if (handle.end) return handle.end;
      handle.wantRead = true;
      return 0;
    }
    let n = 0;
    while (n < to.length && handle.queue.length) {
      const first = handle.queue[0];
      const part = Math.min(first.length, to.length - n);
      to.set(first.subarray(0, part), n);
      n += part;
      if (part === first.length) handle.queue.shift();
      else handle.queue[0] = first.subarray(part);
    }
    handle.queued -= n;
    if (handle.queued < MOST) handle.resume?.();
    return n;
  }

  close(h) {
    const handle = this.handles.get(h);
    if (!handle) return;
    this.handles.delete(h);
    handle.socket?.destroy();
    handle.cancel?.();
  }

  // A browser's: a request for a URL, its head written as HTTP/1.1 has
  // it (its first line, and the app's own fields) and its body, which
  // the browser's own fetch is given as a method, fields and a body; and
  // the response, written as HTTP/1.1
  // would have it, with the URL that it came from at last (after the
  // redirects that the browser followed) as a header of the host's own,
  // ggg-url; its body as it comes, which the browser has already taken
  // out of its chunks and inflated, so that it ends where the response
  // does. Its length is said only where it is the body's: not where it
  // came compressed, nor from another site, whose Content-Encoding a page
  // is not shown unless that site exposes it, as GitHub's API does not.
  fetch(url, asked, body) {
    if (sockets || typeof fetch !== 'function') return 0;
    let room = null;            // what the reader waits on while full
    const stop = new AbortController();
    const [h, handle] = this.made({
      resume() {
        const go = room;
        room = null;
        go?.();
      },
      cancel: () => stop.abort(),
    });
    const encoder = new TextEncoder();
    (async () => {
      // the head's bytes as they are, which is what a field's value is
      let text = '';
      for (const b of asked) text += String.fromCharCode(b);
      const [line, ...fields] = text.split('\r\n');
      const headers = new Headers();
      for (const field of fields) {
        const colon = field.indexOf(':');
        if (colon > 0) {
          headers.append(field.slice(0, colon), field.slice(colon + 1).trim());
        }
      }
      const response = await fetch(url, {
        method: line.slice(0, line.indexOf(' ')), headers,
        body: body.length ? body : undefined, signal: stop.signal,
      });
      const unsure = response.headers.has('content-encoding')
        || response.type === 'cors';
      let head = `HTTP/1.1 ${response.status} ${response.statusText}\r\n`
        + `ggg-url: ${response.url}\r\n`;
      for (const [name, value] of response.headers) {
        if (['transfer-encoding', 'connection', 'keep-alive',
          'content-encoding'].includes(name)) continue;
        if (name === 'content-length' && unsure) continue;
        head += `${name}: ${value}\r\n`;
      }
      this.came(handle, encoder.encode(`${head}\r\n`));
      const reader = response.body?.getReader();
      for (;;) {
        const part = await reader?.read();
        if (!part || part.done) break;
        this.came(handle, part.value);
        if (handle.queued >= MOST) await new Promise((go) => { room = go; });
      }
      this.ended(handle, -1);
    })().catch(() => this.ended(handle, -7));
    return h;
  }

  // Whether there was news since this was last asked, at once.
  polled() {
    const news = this.news;
    this.news = false;
    return news ? 1 : 0;
  }

  // Resolves to 1 at news, or to 0 once `ms` have gone.
  waited(ms) {
    if (this.news) return Promise.resolve(this.polled());
    return new Promise((done) => {
      const timer = setTimeout(() => {
        this.woken = null;
        done(0);
      }, ms);
      this.woken = () => {
        clearTimeout(timer);
        done(this.polled());
      };
    });
  }

  // Ends every connection, as a module that is left is done with them.
  closeAll() {
    for (const h of [...this.handles.keys()]) this.close(h);
  }
}

// The groups "net", and "random" of "host", for a module in this
// thread: `memory` returns its memory, and `string` reads a string of
// it. net-wait is at once here, where the thread may not sleep.
export function netGroups(net, memory, string) {
  // an address past 2 GB comes as a number below 0
  const bytes = (at, n) => new Uint8Array(memory().buffer, at >>> 0, n);
  return {
    random(at, n) {
      bytes(at, n).set(randomBytes(n));
      return n;
    },
    net: {
      lookup: (name) => net.lookup(string(name)),
      open: (kind, at, port) => net.open(kind, bytes(at, 16).slice(), port),
      send: (h, at, n) => net.send(h, bytes(at, n)),
      receive: (h, at, room) => net.receive(h, bytes(at, room)),
      close: (h) => net.close(h),
      wait: () => net.polled(),
      fetch: (url, head, headSize, body, bodySize) => net.fetch(
        string(url), bytes(head, headSize).slice(),
        bytes(body, bodySize).slice()),
    },
  };
}
