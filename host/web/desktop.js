// host/web/desktop.js - a desktop in a browser's page: sessions of a tree,
// each in a window of its own. The tree is the core's (ggg-core.js), the
// compiler, in a worker; each session is a window's, run by a worker of
// its own (ggg-window.js), which draws on the window's canvas itself.
//
// The first session is the core's own, and has no window to be seen.
// Below it, the desktop (desktop/desktop.schwa) is loaded into a session
// of its own, the ground under the windows; and each app it opens, as a
// page opens another (open-app), is loaded into a session below the
// desktop's, in a window. Windows are placed and stacked here: one is
// moved by its bar, and made bigger or smaller at its corner. The
// pointer goes to the window it is over, and the keys to the one last
// clicked, the one with a blue edge. A window's "stop" button, or
// Control-G, stops what runs in it, at its next look; "close" ends its
// session, and those below it, and their workers are ended, their
// memories given back. A window's bar says how it draws: frames a
// second, those of the screen's that it missed, and how long from a key
// or the pointer until the frame that answers it is given to the GPU
// (show).
//
// The line at the foot takes a statement for the window that has the
// keys, or for the ground if none has; ":load (games tailwind)" loads a
// file as that session's own, and ":open (games tailwind)" a file into
// a new window below the ground. What the sessions say is written above
// the line, and logged.
//
//   desktop.html?open=games/tailwind,games/fireflies   opens each so
//   &desktop=desktop/desktop   the desktop's file, this one if none is
//                              said; with &desktop= alone, no desktop:
//                              the first session is the ground
//   &headless                  frames are drawn where only a test
//                              reads them (tools/shot.mjs)
//
// For a test, window.ggg is as index.html's is to tools/shot.mjs: read()
// returns a picture of the whole desktop, each window's last frame
// where the window is; frames and records count those of all windows.

import { KEYS, mods, COMMANDS } from './page.js';

// Every session's memory is shared by its threads, and a page must be
// isolated from other sites to share memory: where its server didn't
// send it so, the worker that index.html has adds what it lacks
// (../isolate.js), and the page is loaded again, once.
if (!globalThis.crossOriginIsolated && navigator.serviceWorker
    && !sessionStorage.getItem('isolating')) {
  sessionStorage.setItem('isolating', '1');
  await navigator.serviceWorker.register('../isolate.js');
  await navigator.serviceWorker.ready;
  location.reload();
  await new Promise(() => {});
}
sessionStorage.removeItem('isolating');

const query = new URLSearchParams(location.search);
const headless = query.has('headless');
const desk = document.getElementById('desk');
const said = document.getElementById('said');
const typed = document.getElementById('typed');

const windows = new Map();              // by the session's number
const heard = [];                       // what each has said, for a test
let keys = null;                        // the window that has the keys
let stacked = 1;                        // the topmost window's z
const desktop = query.get('desktop') ?? 'desktop/desktop';
let ground = desktop ? -1 : 0;          // the ground's session, once
                                        // it has one
let next = null;                        // what the next session is: its
                                        // title, and whether the ground

const core = new Worker(new URL('../js/ggg-core.js', import.meta.url),
                        { type: 'module' });
const waiting = [];                     // who waits for each answer

const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
  (c === 'n' ? '\n' : c === 't' ? '\t' : c));

// Writes a line of what was said, above the line that is typed in.
function say(text, kind) {
  const line = document.createElement('div');
  line.textContent = text;
  if (kind) line.className = kind;
  said.append(line);
  said.scrollTop = said.scrollHeight;
  console.log(text);
}

// Asks the core, and returns its answer, once the answers before it.
function ask(what) {
  core.postMessage(what);
  return new Promise((done) => waiting.push(done));
}

core.onmessage = ({ data }) => {
  if (data.session) open(data.session);
  else if (data.answered) {
    for (const [what, a] of data.answered) {
      if (what === 'say') say(plain(a));
      else if (what === 'error') say(plain(a), 'mistake');
      else if (what === 'end') {
        for (const n of a.split(' ').map(Number)) close(n);
      }
    }
    waiting.shift()?.(data.answered);
  }
};
core.onerror = (e) => say(`the core can't run: ${e.message}`, 'mistake');

// Where the next window goes: side by side, then a little down and
// across from those before, to the right of the desktop's list.
function placed() {
  const k = [...windows.values()].filter((one) => one.element).length;
  const left = desktop ? 290 : 20;
  const w = Math.min(640, Math.max(240, (innerWidth - left) / 2 - 30));
  const h = Math.min(680, Math.max(200, innerHeight - 200));
  return [left + (k % 2) * (w + 20) + Math.floor(k / 2) * 30,
          20 + Math.floor(k / 2) * 30, w, h];
}

function button(text, does) {
  const b = document.createElement('button');
  b.textContent = text;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    does();
  });
  return b;
}

// The window of a session that began: its canvas, handed to a worker of
// its own, with the port to the core that the core made for it.
function open({ number, label: called, port }) {
  const canvas = document.createElement('canvas');
  // what the window shows of its canvas, which may be bigger (size)
  const pane = document.createElement('div');
  pane.className = 'pane';
  pane.append(canvas);
  const label = next?.title ?? called;
  if (next?.ground) ground = number;
  const as = next;
  next = null;
  let element = null;
  let stats = null;
  if (number === ground) {
    pane.classList.add('ground');
    desk.append(pane);
  } else if (number === 0) {
    // the core's own, which a console will show
    pane.classList.add('hidden');
    desk.append(pane);
  } else {
    element = document.createElement('div');
    element.className = 'window';
    const [x, y, w, h] = placed();
    Object.assign(element.style, {
      left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
      zIndex: String(++stacked),
    });
    const bar = document.createElement('div');
    bar.className = 'bar';
    const name = document.createElement('span');
    name.textContent = label;
    stats = document.createElement('span');
    stats.className = 'stats';
    stats.title = STATS;
    bar.append(name, stats, button('stop', () => stopIn(one)),
               button('close', () => ask({ ask: 'end', n: number })));
    element.append(bar, pane);
    desk.append(element);
    // a window is moved by its bar, and comes to the top; a button of
    // the bar's is pressed as it is, since a pointer that the bar took
    // would be clicked on the bar and not the button
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) {
        giveKeys(one);
        return;
      }
      bar.setPointerCapture(e.pointerId);
      giveKeys(one);
      const from = [e.clientX - element.offsetLeft,
                    e.clientY - element.offsetTop];
      const move = (m) => {
        element.style.left = `${m.clientX - from[0]}px`;
        element.style.top = `${Math.max(0, m.clientY - from[1])}px`;
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', () => {
        bar.removeEventListener('pointermove', move);
      }, { once: true });
    });
  }
  const worker = new Worker(new URL('../js/ggg-window.js', import.meta.url),
                            { type: 'module' });
  const one = {
    number, label, worker, element, pane, canvas, word: null,
    frames: 0, records: 0, longest: 0, reading: [], down: new Map(),
    heard: false, sound: null, told: [],
    // how it draws, for its bar (show): when its last frame was begun,
    // what it said of the last two seconds, and the last mean of how
    // long what happened took to be answered
    stats, lastAt: 0, spans: [], given: -1,
  };
  windows.set(number, one);
  // The window's size, and its canvas's, as big or bigger, in steps: so
  // as a window is made bigger or smaller, its canvas is made anew only
  // now and then, and a frame drawn for its old size is shown as it
  // was, a part of it or with room beside it, while the next is being
  // drawn, and not stretched to the new size. The worker draws each
  // frame in the canvas's top left corner, as big as the window.
  let room = [0, 0];
  const size = () => {
    const w = Math.max(1, pane.clientWidth);
    const h = Math.max(1, pane.clientHeight);
    const step = (n, had) => Math.max(had, Math.ceil(n / 256) * 256);
    if (step(w, room[0]) !== room[0] || step(h, room[1]) !== room[1]) {
      room = [step(w, room[0]), step(h, room[1])];
      canvas.style.width = `${room[0]}px`;
      canvas.style.height = `${room[1]}px`;
    }
    return [w, h, window.devicePixelRatio || 1, ...room];
  };
  // A window that an app is loaded into begins once it has the app's
  // code: until then its session has the bodies of the shell's hooks
  // that the session above it gave, the desktop's, and would begin as
  // the desktop does. What the core sends it meanwhile waits for it.
  one.begin = () => {
    one.begin = null;
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({
      begin: { canvas: offscreen, size: size(), headless, number,
               origin: performance.timeOrigin },
    }, [offscreen]);
  };
  worker.postMessage({ port }, [port]);
  if (as?.loading) as.loading(one);
  else one.begin();
  new ResizeObserver(() => worker.postMessage({ size: size() }))
    .observe(pane);
  worker.onmessage = ({ data }) => {
    if (data.said) {
      const { kind, text } = data.said;
      heard.push({ number, kind, text });
      say(`${label}: ${text}`,
          kind === 1 || kind === 4 ? 'mistake' : kind === 2 ? 'value' : '');
    } else if (data.word) {
      one.word = new Int32Array(data.word.buffer, data.word.at, 1);
    } else if (data.cursor !== undefined) {
      canvas.style.cursor = data.cursor === 1 ? '' : 'none';
    } else if (data.open !== undefined) {
      openFile(data.open);
    } else if (data.heard) {
      one.heard = true;
      if (pressed) hear(one);
      else worker.postMessage({ unheard: true });
    } else if (data.counts) {
      ({ frames: one.frames, records: one.records } = data.counts);
      tally(one, data.counts);
    } else if (data.pixels) one.reading.shift()?.(data.pixels);
    else if (data.stopped) say(`${label} stopped: ${data.stopped}`, 'mistake');
    else if (data.failed) say(`${label} can't run: ${data.failed}`, 'mistake');
  };
  worker.onerror = (e) => say(`${label} can't run: ${e.message}`, 'mistake');
  listen(one);
  if (element) giveKeys(one);
}

// A session that ended: its worker is ended, and its window gone.
function close(n) {
  const one = windows.get(n);
  if (!one) return;
  one.worker.terminate();
  if (one.sound?.port) {
    one.sound.port.postMessage({ end: true });
    one.sound.disconnect();
  }
  (one.element ?? one.pane).remove();
  windows.delete(n);
  if (keys === one) keys = null;
}

// One sound device for the desktop, made when a window's session first
// says something is to be heard, once someone has pressed a key or a
// button, as a browser lets a page be heard then and not before. Each
// window that is heard has a node of its own on it: its session's sound
// side (ggg-sound.js), made of the session's pieces, which its worker
// sends it, and then what is to be heard. A window whose session says
// nothing has none. Nothing is heard of a page that isn't seen.
let audio = null;
let soundThread = null;                 // the device thread's file, added
let pressed = false;                    // a key or a button, ever

function wake() {
  pressed = true;
  if (audio?.state === 'suspended' && !document.hidden) audio.resume();
  for (const one of windows.values()) {
    if (one.heard && !one.sound) hear(one);
  }
}
window.addEventListener('pointerdown', wake, true);
window.addEventListener('keydown', wake, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio?.suspend();
  else audio?.resume();
  if (document.hidden) hiddenAt = performance.now();
  else shownAt = performance.now();
});

// How a window draws, as its bar says it: of the last two seconds, the
// frames it drew a second; of the screen's frames, those that it missed,
// a frame that comes two of the screen's refreshes after its last having
// missed one, and so on, but none for a wait in which the page was
// hidden; and how long from a key or the pointer until the frame that
// answers it is given to the GPU, at the mean. When that frame is on the
// screen, no browser says. A window that has drawn nothing for a second
// says for how long.
const STATS = 'Of the last two seconds: frames drawn a second; frames '
  + 'missed of those that the screen could have shown; and from a key '
  + 'or the pointer until the frame that answers it is given to the '
  + 'GPU, at the mean (when it is on the screen, no browser says)';
const SPANS = 4;                        // of half a second each
let refresh = 1000 / 60;                // the screen's, in ms
let hiddenAt = -1;                      // when the page was last hidden,
let shownAt = 0;                        // and shown again

// The screen's refresh: the middle of the last 32 waits between the
// page's own frames, each as long as a refresh or, now and then, longer.
{
  const waits = [];
  let last = 0;
  const frame = (t) => {
    if (last && t > last) {
      waits.push(t - last);
      if (waits.length > 32) waits.shift();
    }
    last = t;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  setInterval(() => {
    if (waits.length >= 8) {
      refresh = waits.toSorted((a, b) => a - b)[waits.length >> 1];
    }
    for (const one of windows.values()) show(one);
  }, 500);
}

// What a window's worker said of the last half second: when each of its
// frames was begun, and how long what happened took to be answered.
function tally(one, { times, given }) {
  let drawn = 0, missed = 0, spent = 0;
  for (const at of times) {
    const wait = at - one.lastAt;
    if (one.lastAt && wait > 0
        && !(one.lastAt < hiddenAt && hiddenAt < at)) {
      drawn++;
      spent += wait;
      missed += Math.max(0, Math.round(wait / refresh) - 1);
      // the longest wait between two of its frames, for a test
      one.longest = Math.max(one.longest, wait);
    }
    one.lastAt = at;
  }
  one.spans.push([drawn, missed, spent, ...given]);
  if (one.spans.length > SPANS) one.spans.shift();
  show(one);
}

function show(one) {
  if (!one.stats || !one.lastAt) return;
  const waited = performance.now() - Math.max(one.lastAt, shownAt);
  if (waited > 1000) {
    one.stats.textContent = `no frame for ${Math.floor(waited / 1000)} s`;
    return;
  }
  const [drawn, missed, spent, sum, count] = one.spans.reduce(
    (all, span) => all.map((n, k) => n + span[k]));
  if (count) one.given = sum / count;
  const some = (n) => (n === 0 ? '0' : n < 10 ? n.toFixed(1)
                                              : String(Math.round(n)));
  const says = [];
  if (drawn) {
    says.push(`${Math.round(drawn * 1000 / spent)} fps`,
              `${some(100 * missed / (drawn + missed))}% missed`);
  }
  if (one.given >= 0) says.push(`input ${some(one.given)} ms`);
  one.stats.textContent = says.join(' \u00b7 ');
}

async function hear(one) {
  one.sound = 'coming';
  try {
    audio ??= new AudioContext({ latencyHint: 'interactive' });
    if (audio.state === 'suspended' && !document.hidden) audio.resume();
    soundThread ??= audio.audioWorklet.addModule(
      new URL('ggg-sound.js', import.meta.url));
    await soundThread;
  } catch (e) {
    say(`${one.label} can't be heard: ${e.message}`, 'mistake');
    one.worker.postMessage({ unheard: true });
    return;
  }
  if (windows.get(one.number) !== one) return;
  const node = new AudioWorkletNode(audio, 'ggg-sound', {
    numberOfInputs: 0, outputChannelCount: [2],
    processorOptions: { session: true },
  });
  const { port1, port2 } = new MessageChannel();
  node.port.postMessage({ side: port1 }, [port1]);
  one.worker.postMessage({ sound: port2 }, [port2]);
  node.port.onmessage = ({ data }) => {
    if (data.stopped) {
      say(`${one.label}: its sound: ${data.stopped}`, 'mistake');
    } else if (data.log) {
      say(`${one.label}: ${new TextDecoder().decode(data.log)}`);
    } else if (data.told) one.told.shift()?.(data.told);
  };
  node.connect(audio.destination);
  one.sound = node;
}

// The window that has the keys is the one on top.
function giveKeys(one) {
  if (keys?.element) keys.element.classList.remove('keys');
  keys = one;
  if (one.element) {
    one.element.classList.add('keys');
    one.element.style.zIndex = String(++stacked);
  }
}

// Stops what runs in a window at its next look: bit 1 of its word.
function stopIn(one) {
  if (one?.word) Atomics.or(one.word, 0, 1);
}

// What happens over a window's canvas is its own: where the pointer is
// in it, and the wheel; a button that goes down gives it the keys.
function listen(one) {
  const { canvas, worker } = one;
  const pointer = (what) => (e) => {
    const box = canvas.getBoundingClientRect();
    worker.postMessage({ pointer: [what, e.clientX - box.left,
                                   e.clientY - box.top, e.button,
                                   e.timeStamp] });
  };
  canvas.addEventListener('pointermove', pointer(0));
  canvas.addEventListener('pointerdown', (e) => {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // a pointer that a test made up has nothing to capture
    }
    typed.blur();
    giveKeys(one);
  });
  canvas.addEventListener('pointerdown', pointer(1));
  canvas.addEventListener('pointerup', pointer(2));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  canvas.addEventListener('wheel', (e) => {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    worker.postMessage({ wheel: [e.deltaX * unit, e.deltaY * unit,
                                 e.timeStamp] });
    e.preventDefault();
  }, { passive: false });
}

// The keys go to the window that has them, unless a statement is being
// typed. A key is told as up to the window it was told as down to.
const coded = (e) =>
  KEYS[e.key] ?? (e.key.length === 1 ? e.key.codePointAt(0) : 0);
const down = new Map();                 // a key's place -> [window, code]
window.addEventListener('keydown', (e) => {
  if (document.activeElement === typed || !keys) return;
  if (e.ctrlKey && e.key === 'g') {
    stopIn(keys);
    e.preventDefault();
    return;
  }
  const key = coded(e);
  if (!key || e.altKey) return;
  if (e.repeat && !down.has(e.code)) return;
  if ((e.ctrlKey || e.metaKey) && !COMMANDS.has(e.key)) return;
  down.set(e.code, [keys, key]);
  keys.worker.postMessage({ key: [key, mods(e), e.timeStamp] });
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  const was = down.get(e.code);
  if (!was) return;
  down.delete(e.code);
  was[0].worker.postMessage({ keyUp: [was[1], mods(e), e.timeStamp] });
});
window.addEventListener('blur', () => {
  for (const [one, key] of down.values()) {
    // let go when nobody pressed anything: so with no time
    one.worker.postMessage({ keyUp: [key, 0] });
  }
  down.clear();
});
document.addEventListener('paste', (e) => {
  if (document.activeElement === typed || !keys) return;
  const text = e.clipboardData.getData('text/plain');
  if (text) keys.worker.postMessage({ paste: text });
  e.preventDefault();
});

// A file opened in a window of its own, below the ground. It is named
// as the core loads it, as (games tailwind), or as a page opens it, by
// its module's name: then it is a game's, or else an app's.
async function openFile(name, as = {}) {
  let file = name;
  if (!name.startsWith('(')) {
    const game = await fetch(new URL(`../../games/${name}.schwa`,
                                     import.meta.url), { method: 'HEAD' });
    file = `(${game.ok ? 'games' : 'apps'} ${name})`;
  }
  await ask({ ask: 'use', n: Math.max(0, ground) });
  let one = null;
  next = {
    title: file.slice(1, -1).split(' ').pop(), ...as,
    loading: (opened) => { one = opened; },
  };
  await ask({ ask: 'child', text: '' });
  const answer = await ask({ ask: 'load', text: file });
  if (!one) return;
  // one that can't be loaded is no app, and its window goes
  if (answer.some(([what]) => what === 'error')) {
    await ask({ ask: 'end', n: one.number });
  } else one.begin?.();
}

typed.addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter' || !typed.value.trim()) return;
  const text = typed.value.trim();
  typed.value = '';
  say(`> ${text}`);
  if (text.startsWith(':open ')) {
    await openFile(text.slice(6));
    return;
  }
  await ask({ ask: 'use', n: keys?.number ?? 0 });
  if (text.startsWith(':load ')) {
    await ask({ ask: 'load', text: text.slice(6) });
  } else await ask({ ask: 'statement', text });
});

// For a test: the frames of every window, and a picture of them all.
async function readOf(one) {
  one.worker.postMessage({ read: true });
  return Promise.race([
    new Promise((done) => one.reading.push(done)),
    // a window that draws nothing has no frame to give
    new Promise((done) => setTimeout(() => done(null), 2000)),
  ]);
}
window.ggg = {
  stopped: null,
  windows,
  heard,
  open: openFile,
  // how many frames a window's sound device has been given, and the
  // loudest sample since this was last asked
  told: (one) => new Promise((tell) => {
    if (!one.sound?.port) return tell({ frames: 0, loudest: 0 });
    one.told.push(tell);
    one.sound.port.postMessage({ ask: true });
  }),
  get ground() {
    return ground;
  },
  get keys() {
    return keys;
  },
  // the sound device's state, or null if there is none yet
  get audio() {
    return audio?.state ?? null;
  },
  get frames() {
    return [...windows.values()].reduce((sum, one) => sum + one.frames, 0);
  },
  get records() {
    return [...windows.values()].reduce((sum, one) => sum + one.records, 0);
  },
  took: -1,
  readOf,
  ask,
  async read() {
    const scale = window.devicePixelRatio || 1;
    const width = Math.round(innerWidth * scale);
    const height = Math.round(innerHeight * scale);
    const copy = new OffscreenCanvas(width, height);
    const pen = copy.getContext('2d');
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, width, height);
    const z = (one) => Number(one.element?.style.zIndex ?? 0);
    const stack = [...windows.values()].sort((a, b) => z(a) - z(b));
    for (const one of stack) {
      if (one.pane.classList.contains('hidden')) continue;
      if (one.element) {
        const at = one.element.getBoundingClientRect();
        pen.fillStyle = '#1c1e26';
        pen.fillRect(at.left * scale, at.top * scale, at.width * scale,
                     24 * scale);
        pen.fillStyle = '#ccd';
        pen.font = `${12 * scale}px sans-serif`;
        pen.fillText(one.label, (at.left + 6) * scale, (at.top + 16) * scale);
        const stats = one.stats.getBoundingClientRect();
        pen.fillStyle = '#889';
        pen.fillText(one.stats.textContent, stats.left * scale,
                     (at.top + 16) * scale);
      }
      const got = await readOf(one);
      if (!got) continue;
      const box = one.pane.getBoundingClientRect();
      pen.putImageData(new ImageData(got.data, got.width, got.height),
                       Math.round(box.left * scale),
                       Math.round(box.top * scale));
    }
    return { width, height, data: pen.getImageData(0, 0, width, height).data };
  },
};

// every session is interruptible, on a memory that its threads share,
// as the terminal's is (tools/repl-worker.mjs): so what runs in it can
// be stopped
await ask({ begin: '(interruptible) (shared-memory 16384) (ggg base)' });
if (desktop) {
  await openFile(`(${desktop.replace('/', ' ')})`,
                 { ground: true, title: 'desktop' });
}
for (const name of (query.get('open') ?? '').split(',').filter(Boolean)) {
  await openFile(`(${name.replace('/', ' ')})`);
}
