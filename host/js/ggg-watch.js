// host/js/ggg-watch.js - how the apps that a page runs draw, half a
// second at a time: what a window's bar says (host/web/desktop.js), and
// what an app that watches them all is told, as Monitor is
// (ggg/watch.schwa, apps/monitor.schwa).
//
// Each app's thread says what it did since it was last asked (ggg.js,
// state.span): when each of its frames was begun, how long each that it
// gave the GPU took, and the rest. The page, which knows the screen's
// refresh, makes a span of that: the frames drawn, those of the
// screen's that the app missed, and so on (FIELDS); and keeps an app's
// last two minutes of spans, and its counts since it began.
//
// Pages of one site that run apps tell each other of them, by a channel
// of the browser's, while one of them has an app that watches: so a
// monitor in one tab sees the apps of the others, a desktop's windows
// and the app of a page of its own alike. A page tells its apps' spans
// as it makes them, and all that it kept when a page that watches is
// new; a page that is closed says so, and one that says nothing for
// three seconds is taken to have been.

export const SPAN = 500;                // ms, of each span
export const KEPT = 240;                // spans kept of each app's
// A span is so many numbers, each an f32, in this order: the frames
// drawn; of the screen's, those missed; the ms that the frames drawn
// took, from the one before each; from a key or the pointer until the
// frame that answered it was given to the GPU, as a sum of ms and how
// many; from the app's being asked for a frame until it was given to
// the GPU, so; and until the GPU had done it, so, of the frames that
// were timed (ggg.js); the frames not drawn again, being as the last;
// the app's memory, in MiB; and 1 if the app was not seen at the
// span's end, as a window that is hidden is not.
export const FIELDS = 12;
const NAME = 32;                        // bytes of an app's name
const HEAD = 20;                        // of what a watcher is told
const APP_HEAD = 36 + NAME;             // and of each app in it
const APP = APP_HEAD + KEPT * FIELDS * 4;

// When this page was last hidden, and shown again: a wait between two
// frames in which it was hidden is no frame missed.
const page = { hiddenAt: -1, shownAt: 0 };
if (globalThis.document) {
  document.addEventListener('visibilitychange', () => {
    page[document.hidden ? 'hiddenAt' : 'shownAt'] = performance.now();
  });
}
export const shownAt = () => page.shownAt;

// The screen's refresh, in ms, as this page's own frames say it: the
// middle of the last 32 waits between them, each as long as a refresh
// or, now and then, longer.
let refresh = 1000 / 60;
let measuring = false;
export function screenRefresh() {
  if (!measuring && globalThis.requestAnimationFrame) {
    measuring = true;
    const waits = [];
    let last = 0;
    const frame = (t) => {
      if (last && t > last) {
        waits.push(t - last);
        if (waits.length > 32) waits.shift();
        if (waits.length >= 8) {
          refresh = waits.toSorted((a, b) => a - b)[waits.length >> 1];
        }
      }
      last = t;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  return refresh;
}

// One app's spans, and its counts since it began.
export class Watched {
  constructor(id, name, kind) {
    Object.assign(this, { id, name, kind });
    this.spans = new Float32Array(KEPT * FIELDS);  // the oldest first
    this.count = 0;
    this.fresh = null;          // the last, for the other pages
    this.lastAt = 0;            // when its last frame was begun
    this.longest = 0;           // the longest wait between two frames
    this.drawn = 0;             // frames since it began
    this.missed = 0;
    this.begun = performance.now();
    this.unseen = false;        // it is given no frames now
    this.stopped = false;
    this.away = false;          // its window is put away
    this.restedAt = Infinity;   // when it was last given none, being
    this.wentOnAt = 0;          // stopped or away, and when it was to
  }                             // go on

  // It is given no frames from `at` on, until it is to go on.
  rest(at) {
    this.stopped = true;
    this.idle(at);
  }

  goOn() {
    this.stopped = false;
    this.idle();
  }

  // Its window is put away, or is back: the same, but for its name.
  hide(is) {
    this.away = this.unseen = is;
    this.idle();
  }

  idle(at = performance.now()) {
    if (!this.stopped && !this.away) this.wentOnAt = performance.now();
    else if (this.wentOnAt !== Infinity) {
      this.restedAt = at;
      this.wentOnAt = Infinity;
    }
  }

  // A span of what its thread said of the last half second, its times
  // by the page's clock, with the screen's refresh as the page has it.
  add({ times = [], given = [0, 0], made = [0, 0], took = [0, 0],
        skipped = 0, memory = 0 }) {
    const screen = screenRefresh();
    let drawn = 0, missed = 0, spent = 0;
    for (const at of times) {
      const wait = at - this.lastAt;
      if (this.lastAt && this.restedAt < at && this.lastAt < this.wentOnAt) {
        // the first since it was stopped: what it missed is up to then,
        // as while what ran was stuck
        const stuck = Math.max(0, this.restedAt - this.lastAt);
        const some = Math.floor(stuck / screen);
        if (some) {
          missed += some;
          spent += stuck;
          this.longest = Math.max(this.longest, stuck);
        }
      } else if (this.lastAt && wait > 0
          && !(this.lastAt < page.hiddenAt && page.hiddenAt < at)) {
        drawn++;
        spent += wait;
        missed += Math.max(0, Math.round(wait / screen) - 1);
        this.longest = Math.max(this.longest, wait);
      }
      this.lastAt = at;
    }
    this.drawn += drawn;
    this.missed += missed;
    this.push([drawn, missed, spent, ...given, ...made, ...took, skipped,
               memory / 2 ** 20, this.unseen || this.stopped ? 1 : 0]);
  }

  push(span) {
    if (this.count === KEPT) {
      this.spans.copyWithin(0, FIELDS);
      this.count--;
    }
    this.spans.set(span, this.count * FIELDS);
    this.count++;
    this.fresh = this.spans.slice((this.count - 1) * FIELDS,
                                  this.count * FIELDS);
  }

  // Each field of its last n spans, summed.
  sums(n) {
    const all = new Array(FIELDS).fill(0);
    for (let k = Math.max(0, this.count - n); k < this.count; k++) {
      for (let f = 0; f < FIELDS; f++) all[f] += this.spans[k * FIELDS + f];
    }
    return all;
  }

  // What a page that watches is told of it, with its spans or the last
  // of them.
  told(place, flags, all = true) {
    return {
      id: this.id, name: this.name, kind: this.kind, place,
      flags: flags | (this.unseen ? 1 : 0) | (this.stopped ? 2 : 0),
      drawn: this.drawn, missed: this.missed, longest: this.longest,
      age: (performance.now() - this.begun) / 1000, count: this.count,
      spans: all ? this.spans.slice(0, this.count * FIELDS) : this.fresh,
    };
  }
}

// The apps of a page, of a kind (0 the windows of a desktop, 1 the app
// of a page of its own), and those of the other pages that it hears of.
export class Watch {
  constructor(kind) {
    screenRefresh();
    this.kind = kind;
    this.apps = new Map();      // its own, by their numbers
    this.pages = new Map();     // the others', by theirs: a number for
    this.places = 0;            // each, and when it was last heard
    this.id = `${Math.random()}`;
    this.watchers = new Map();  // pages that watch, and when last heard
    this.watching = false;      // an app of this page's watches
    this.saidAt = 0;            // when this page last said so
    this.askedAt = 0;           // and when that app last asked
    this.told = null;           // what it was told last, which it is
                                // told again until there is news
    this.channel = globalThis.BroadcastChannel
      ? new BroadcastChannel('ggg-watch') : null;
    if (!this.channel) return;
    this.channel.onmessage = ({ data }) => this.heard(data);
    addEventListener('pagehide', () => {
      this.channel.postMessage({ gone: this.id });
    });
  }

  add(id, name) {
    const one = new Watched(id, name, this.kind);
    this.apps.set(id, one);
    return one;
  }

  remove(id) {
    this.apps.delete(id);
  }

  // Each half second, once this page's apps have their spans: they go
  // to the pages that watch, and this page says that it does.
  tell() {
    this.told = null;
    const now = performance.now();
    if (now - this.askedAt > 5000) this.watching = false;
    if (this.watching && now - this.saidAt > 2000) {
      this.saidAt = now;
      this.channel?.postMessage({ watching: this.id });
    }
    for (const [id, other] of this.pages) {
      if (now - other.heard > 3000) this.pages.delete(id);
    }
    for (const [id, at] of this.watchers) {
      if (now - at > 5000) this.watchers.delete(id);
    }
    if (this.watchers.size) this.send(false);
  }

  send(all) {
    if (!this.apps.size) return;
    this.channel?.postMessage({
      from: this.id, kind: this.kind, all,
      apps: [...this.apps.values()].map((one) => one.told(0, 0, all)),
    });
  }

  heard(data) {
    const now = performance.now();
    if (data.watching) {
      const fresh = !this.watchers.has(data.watching);
      this.watchers.set(data.watching, now);
      if (fresh) this.send(true);
    } else if (data.gone) {
      this.pages.delete(data.gone);
      this.watchers.delete(data.gone);
    } else if (data.from && this.watching) {
      let other = this.pages.get(data.from);
      if (!other) {
        other = { place: ++this.places, apps: new Map() };
        this.pages.set(data.from, other);
      }
      other.heard = now;
      // an app that it no longer tells of is gone
      const apps = new Map();
      for (const a of data.apps) {
        let one = other.apps.get(a.id);
        if (!one || data.all) {
          one = new Watched(a.id, a.name, data.kind);
          if (data.all) {
            one.spans.set(a.spans);
            one.count = a.count;
          }
        }
        if (!data.all && a.spans) one.push(a.spans);
        Object.assign(one, {
          drawn: a.drawn, missed: a.missed, longest: a.longest,
          begun: now - a.age * 1000, unseen: !!(a.flags & 1),
          stopped: !!(a.flags & 2),
        });
        apps.set(a.id, one);
      }
      other.apps = apps;
      this.told = null;
    }
  }

  // What an app of this page's that watches is told: this page's apps
  // and the others', each with where it is, and itself marked (4); the
  // same, until there is news, the page's spans or another page's.
  board(self) {
    this.askedAt = performance.now();
    if (!this.watching) {
      this.watching = true;
      this.tell();
    }
    if (this.told?.self === self) return this.told;
    const apps = [];
    for (const one of this.apps.values()) {
      apps.push(one.told(0, one.id === self ? 4 : 0));
    }
    for (const other of this.pages.values()) {
      for (const one of other.apps.values()) {
        apps.push(one.told(other.place, 0));
      }
    }
    this.told = { self, refresh: screenRefresh(), apps };
    return this.told;
  }
}

// Writes what a watcher is told (Watch.board) at `at` in a memory's
// buffer, as ggg/watch.schwa lays it out, if it fits in `room` bytes.
// Returns how many bytes it is, whether it fit or not.
export function boardWrite(board, buffer, at, room) {
  const size = HEAD + board.apps.length * APP;
  if (size > room) return size;
  const view = new DataView(buffer, at, size);
  const bytes = new Uint8Array(buffer, at, size);
  view.setInt32(0, board.apps.length, true);
  view.setInt32(4, KEPT, true);
  view.setInt32(8, FIELDS, true);
  view.setFloat32(12, SPAN, true);
  view.setFloat32(16, board.refresh, true);
  board.apps.forEach((a, k) => {
    const o = HEAD + k * APP;
    [a.id, a.kind, a.place, a.flags, a.count, a.drawn, a.missed]
      .forEach((n, i) => view.setInt32(o + 4 * i, n, true));
    view.setFloat32(o + 28, a.longest, true);
    view.setFloat32(o + 32, a.age, true);
    const name = new TextEncoder().encode(a.name);
    bytes.fill(0, o + 36, o + APP_HEAD);
    // cut at a character's start, with a 0 after it
    let n = Math.min(name.length, NAME - 1);
    while (n > 0 && (name[n] & 0xc0) === 0x80) n--;
    bytes.set(name.subarray(0, n), o + 36);
    bytes.set(new Uint8Array(a.spans.buffer, a.spans.byteOffset,
                             a.count * FIELDS * 4), o + APP_HEAD);
  });
  return size;
}
