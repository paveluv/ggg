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
// memories given back.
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
  const label = next?.title ?? called;
  if (next?.ground) ground = number;
  const as = next;
  next = null;
  let element = null;
  if (number === ground) {
    canvas.className = 'ground';
    desk.append(canvas);
  } else if (number === 0) {
    // the core's own, which a console will show
    canvas.className = 'hidden';
    desk.append(canvas);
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
    bar.append(name, button('stop', () => stopIn(one)),
               button('close', () => ask({ ask: 'end', n: number })));
    element.append(bar, canvas);
    desk.append(element);
    // a window is moved by its bar, and comes to the top
    bar.addEventListener('pointerdown', (e) => {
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
    number, label, worker, element, canvas, word: null,
    frames: 0, records: 0, reading: [], down: new Map(),
  };
  windows.set(number, one);
  const size = () => [Math.max(1, canvas.clientWidth),
                      Math.max(1, canvas.clientHeight),
                      window.devicePixelRatio || 1];
  // A window that an app is loaded into begins once it has the app's
  // code: until then its session has the bodies of the shell's hooks
  // that the session above it gave, the desktop's, and would begin as
  // the desktop does. What the core sends it meanwhile waits for it.
  one.begin = () => {
    one.begin = null;
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ begin: { canvas: offscreen, size: size(),
                                  headless, number } }, [offscreen]);
  };
  worker.postMessage({ port }, [port]);
  if (as?.loading) as.loading(one);
  else one.begin();
  new ResizeObserver(() => worker.postMessage({ size: size() }))
    .observe(canvas);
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
    } else if (data.counts) {
      ({ frames: one.frames, records: one.records } = data.counts);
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
  (one.element ?? one.canvas).remove();
  windows.delete(n);
  if (keys === one) keys = null;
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
    one.worker.postMessage({ keyUp: [key, 0, 0] });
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
  get ground() {
    return ground;
  },
  get keys() {
    return keys;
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
      if (one.canvas.className === 'hidden') continue;
      if (one.element) {
        const at = one.element.getBoundingClientRect();
        pen.fillStyle = '#1c1e26';
        pen.fillRect(at.left * scale, at.top * scale, at.width * scale,
                     24 * scale);
        pen.fillStyle = '#ccd';
        pen.font = `${12 * scale}px sans-serif`;
        pen.fillText(one.label, (at.left + 6) * scale, (at.top + 16) * scale);
      }
      const got = await readOf(one);
      if (!got) continue;
      const box = one.canvas.getBoundingClientRect();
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
