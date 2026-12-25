// host/web/desktop.js - a desktop in a browser's page: sessions of a tree,
// each in a window of its own. The tree is the core's (ggg-core.js), the
// compiler, in a worker; each session is a window's, run by a worker of
// its own (ggg-window.js), which draws on the window's canvas itself.
//
// The first session is the core's own, and has no window to be seen.
// Below it, the desktop (desktop/desktop.schwa) is loaded into a
// session of its own, the ground under the windows; and each app it
// opens, as a page opens another (open-app), is loaded into a session
// below the desktop's, in a window. Where the windows are, which is
// over which, and which has the keys, the one with a blue edge, is the
// desktop's to say (ggg/windows.schwa), as one table, which is applied
// here (decided). The desktop draws the windows' bars too, and what it
// has over the windows, its taskbar and its menus, each on a canvas of
// its own that is put where the table says (faceOf; ggg/faces.schwa).
// What happens goes to the app it is for straight from here, by that
// table: the pointer and the wheel to the window it is over, the keys
// to the one that has them, but for those that the desktop keeps. With
// no desktop, or while it is broken or busy, the windows have bars of
// the page's own; a click here has a window come to the top and gives
// it the keys, its bar moves it, and its edges make it bigger or
// smaller (byItself).
//
// A window that is stopped, by its bar or Control-G, is given no
// frames, and told nothing of the keys and the pointer, and its sound
// is quiet, until it is to go on. Code that runs on and on is broken
// off, at its next look. The session is kept meanwhile, and runs the
// statements that it is given. A window that is closed has its session
// ended, and those below it, and their workers are ended, their
// memories given back. A window that isn't seen, while the page is
// hidden, or while the desktop has it away, or the core's own
// session's, draws nothing. How each draws is told to the desktop, for
// its bar: frames a second, those of the screen's that it missed, and
// how long from a key or the pointer until the frame that answers it is
// given to the GPU (drawsOf). An app that watches the others, as
// Monitor does, is told all that of every window, of their last two
// minutes, and of the apps of the other pages of this site that run
// them (ggg-watch.js).
//
// A console is an app too (desktop/console.schwa), which the desktop
// opens for a window, or for itself: it joins that one's session
// (ggg/sessions.schwa), and is told here of all that is said of it,
// first of the last LINES lines from before, and of what it asks the
// core, a statement's being done among them.
//
// The core's own console is the line at the foot, which needs no
// desktop: Control-` shows it and puts it away, and it shows itself
// when something goes wrong that no console is there to say, or with
// no desktop. It takes a statement for the window that has the keys, or
// for the ground if none has; ":load (games tailwind)" loads a file as
// that session's own, ":in (games tailwind field) statement" is for one
// of its libraries, and ":open (games tailwind)" loads a file into a new
// window below the ground. All that the sessions say is written above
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

import { coded, keyboard, mods, pointing } from './page.js';
import { Watch, shownAt } from '../js/ggg-watch.js';
import { GONE, raiseStop } from '../js/ggg-thread.js';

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
const line = document.getElementById('line');

const windows = new Map();              // by the session's number
const watch = new Watch(0);             // how each draws
const heard = [];                       // what each has said, for a test,
                                        // which is headless
let keys = null;                        // the window that has the keys
let stacked = 1;                        // the topmost window's z
const desktop = query.get('desktop') ?? 'desktop/desktop';
let ground = desktop ? -1 : 0;          // the ground's session, once
                                        // it has one
let next = null;                        // what the next session is: its
                                        // title, and whether the ground

const core = new Worker(new URL('../js/ggg-core.js', import.meta.url),
                        { type: 'module' });
const waiting = [];                     // who waits for each answer, and
                                        // what was asked

const plain = (text) => text.replace(/\\(.)/g, (_, c) =>
  (c === 'n' ? '\n' : c === 't' ? '\t' : c));

// The core's own console, shown or put away.
function foot(shown) {
  line.classList.toggle('away', !shown);
  if (!shown) typed.blur();
}
foot(!desktop);

// Writes a line of what was said there, above the one that is typed in.
// A mistake that is said nowhere else has it shown.
const FOOT = 500;                       // lines, and no more
function say(text, kind, elsewhere) {
  const one = document.createElement('div');
  one.textContent = text;
  if (kind) one.className = kind;
  said.append(one);
  if (said.childElementCount > FOOT) said.firstElementChild.remove();
  if (kind === 'mistake' && !elsewhere) foot(true);
  said.scrollTop = said.scrollHeight;
  console.log(text);
}

// A line that is said of a session, of a kind that ggg-session.js
// numbers, or a statement that was entered: kept, told to its consoles,
// but for the one that it came `from`, which has it, and written at the
// foot, after `label` if there is one.
const LINES = 200;
const [SAID, MISTAKE, VALUE, , STOPPED, STATEMENT] = [0, 1, 2, 3, 4, 5];
function note(one, kind, text, label = '', from = null) {
  if (one) {
    one.lines.push([kind, text]);
    if (one.lines.length > LINES) one.lines.shift();
    for (const [by, as] of one.consoles) {
      if (by !== from) tellConsole(by, 'said', text, as, kind);
    }
  }
  if (kind === STATEMENT) say(`${label}> ${text}`);
  else {
    say(label ? `${label}: ${text}` : text,
        kind === MISTAKE || kind === STOPPED ? 'mistake'
          : kind === VALUE ? 'value' : '', one?.consoles.size > 0);
  }
}

// Asks the core, and returns its answer, once the answers before it:
// lines, or a text. What it says is of the session that it was asked of,
// if it is asked of one, `n`.
function ask(what) {
  core.postMessage(what);
  return new Promise((done) => waiting.push({ done, what }));
}

core.onmessage = ({ data }) => {
  if (data.session) open(data.session);
  else if (data.answered !== undefined) {
    const { done: tell, what: { ask: about, n } = {} }
      = waiting.shift() ?? {};
    // each is done once its worker says so
    for (const k of data.given ?? []) {
      const one = windows.get(k);
      if (one) one.given.asked++;
    }
    const one = windows.get(n);
    if (typeof data.answered !== 'string') {
      for (const [what, a] of data.answered) {
        if (what === 'say') note(one, SAID, plain(a));
        else if (what === 'error') {
          note(one, MISTAKE, plain(a).replace(/^%run: /, ''));
        }
        else if (what === 'end') {
          for (const k of a.split(' ').map(Number)) close(k);
        }
      }
    }
    if (one && ['statement', 'load', 'in'].includes(about)) {
      for (const [by, as] of one.consoles) {
        tellConsole(by, 'changed', undefined, as);
      }
    }
    tell?.(data.answered);
  }
};
core.onerror = (e) => say(`the core can't run: ${e.message}`, 'mistake');

// Where the next window goes, if the desktop doesn't say: side by side,
// then a little down and across from those before.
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
function open({ number, label: called, port, given }) {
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
  let strip = null;
  let stats = null;
  let stopper = null;
  if (number === ground) {
    pane.classList.add('ground');
    desk.append(pane);
  } else if (number === 0) {
    // the core's own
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
    // the bar that the desktop draws, and the page's own, for when it
    // can't be asked for one (desktop.html, .alone)
    strip = document.createElement('div');
    strip.className = 'strip';
    const bar = document.createElement('div');
    bar.className = 'bar';
    const name = document.createElement('span');
    name.textContent = label;
    stats = document.createElement('span');
    stats.className = 'stats';
    stats.title = STATS;
    stopper = button('stop', () => stopIn(one));
    bar.append(name, stats);
    if (as?.of === undefined) {
      bar.append(button('console', () => {
        raise(one);
        giveKeys(one);
        foot(true);
        typed.focus();
      }));
    }
    bar.append(stopper,
               button('close', () => ask({ ask: 'end', n: number })));
    const inside = document.createElement('div');
    inside.className = 'inside';
    strip.append(bar);
    inside.append(strip, pane);
    element.append(inside);
    desk.append(element);
    // it is seen once the desktop says where it is, or soon
    if (desktop) {
      element.style.visibility = 'hidden';
      setTimeout(() => { element.style.visibility = ''; }, 1000);
    }
    // its bar, and its edges, a bit each (ggg/windows.schwa)
    const parts = [[strip, 1]];
    for (const [name, part] of EDGES) {
      const edge = document.createElement('div');
      edge.className = `edge ${name}`;
      element.append(edge);
      parts.push([edge, part]);
    }
    for (const [of, part] of parts) {
      const does = (what) => (e) => {
        // a button of the bar's is pressed as it is, since a pointer
        // that the bar took would be clicked on the bar and not on it
        if (what === 1 && e.target.closest('button')) {
          onWindow(one, 0, what, e);
          return;
        }
        if (what === 1) of.setPointerCapture(e.pointerId);
        onWindow(one, part, what, e);
      };
      of.addEventListener('pointermove', does(0));
      of.addEventListener('pointerdown', does(1));
      of.addEventListener('pointerup', does(2));
      of.addEventListener('pointerleave', (e) => {
        const who = manager();
        if (who) {
          tellDesktop(who, 'pointer', number, OFF, 0, e.clientX, e.clientY,
                      -1);
        }
      });
    }
  }
  const worker = new Worker(new URL('../js/ggg-window.js', import.meta.url),
                            { type: 'module' });
  const ends = new AbortController();
  const one = {
    number, label, worker, element, strip, pane, canvas, word: null,
    // whether the desktop has it away, and what it was last told of how
    // the window draws
    away: false, toldDraws: '',
    frames: 0, records: 0, reading: [], readingFaces: [], down: new Map(),
    heard: false, sound: null, told: [],
    // how it draws, for its bar (show) and for an app that watches,
    // and the last mean of how long what happened took to be answered;
    // and whether it is such an app
    stats, watched: watch.add(number, number === 0 ? 'core' : label),
    answers: -1, watching: false,
    // the last that was said of its session; the consoles that joined
    // it, each with the number that it has it by, and if it is one, of
    // which it is; and how many of the core's messages were for it, how
    // many it has done, and who waits for one to be
    lines: [], consoles: new Map(), of: as?.of,
    given: { asked: given ? 1 : 0, done: 0, waits: [] },
    // whether it is stopped, the button that says so, and the timer of
    // a stop not yet answered, and whether it is to rest then; when its
    // worker last counted its frames, which it does twice a second
    // unless something keeps it, and whether its session still draws;
    // and what its app is to be told as it goes on
    stopped: false, stopper, stopping: null, rests: false, countedAt: 0,
    failed: false, drawing: true, owed: [], sized: null,
    // what ends as it is closed; the pointer over its canvas, how its
    // app is told of what happens, and what a copy would take of it
    ends, mouse: pointing(canvas, ends.signal), tells: null, offered: '',
  };
  one.tells = tellsOf(one);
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
               origin: performance.timeOrigin, hidden: unseen(one),
               args: one.of === undefined ? [] : [String(one.of)] },
    }, [offscreen]);
  };
  worker.postMessage({ port }, [port]);
  if (as?.loading) as.loading(one);
  else one.begin();
  // a stopped window keeps its canvas and its last frame as they are
  one.sized = () => {
    if (!one.stopped) worker.postMessage({ size: size() });
  };
  one.seen = () => worker.postMessage({ hidden: unseen(one) });
  new ResizeObserver(one.sized).observe(pane);
  worker.onmessage = ({ data }) => {
    if (data.said) {
      const { kind, text } = data.said;
      if (headless) heard.push({ number, kind, text });
      note(one, kind, text, label);
    } else if (data.ran) {
      one.given.done++;
      hasDone(one);
    } else if (data.word) {
      one.word = new Int32Array(data.word.buffer, data.word.at, 1);
    } else if (data.cursor !== undefined) {
      // only the window that has the keys may hold the pointer
      if (data.cursor === 2 && keys !== one) one.tells.pointer(3, 0, 0, -1);
      else one.mouse.cursor(data.cursor);
    } else if (data.offered !== undefined) {
      one.offered = data.offered;
    } else if (data.windows) {
      if (number === ground) decided(one, data.windows);
    } else if (data.sessions) {
      asked(one, data.sessions);
    } else if (data.open !== undefined) {
      openFile(data.open);
    } else if (data.heard) {
      one.heard = true;
      if (pressed) hear(one);
      else worker.postMessage({ unheard: true });
    } else if (data.counts) {
      ({ frames: one.frames, records: one.records } = data.counts);
      one.countedAt = performance.now();
      one.drawing = data.counts.drawing;
      one.watched.unseen = unseen(one);
      one.watched.add(data.counts);
      show(one);
    } else if (data.watching) one.watching = true;
    else if (data.pixels) one.reading.shift()?.(data.pixels);
    else if (data.facePixels !== undefined) {
      one.readingFaces.shift()?.(data.facePixels);
    }
    else if (data.answered) hasStopped(one, data.answered);
    else if (data.stopped || data.failed) {
      one.failed = true;
      one.watched.stopped = true;
      note(one, STOPPED, data.stopped ? `stopped: ${data.stopped}`
        : `can't run: ${data.failed}`, label);
    }
  };
  worker.onerror = (e) => say(`${label} can't run: ${e.message}`, 'mistake');
  one.mouse.listen(one.tells);
  canvas.addEventListener('pointerdown', (e) => {
    typed.blur();
    onWindow(one, 0, 1, e);
  });
  if (element && !manager()) {
    raise(one);
    giveKeys(one);
  }
  inform();
}

// A session that ended: its worker is ended, and its window gone.
function close(n) {
  const one = windows.get(n);
  if (!one) return;
  clearInterval(one.stopping);
  one.ends.abort();
  // what runs in any of its threads stops where it is, which the browser
  // would let go on for a while
  if (one.word) Atomics.or(one.word, 0, GONE);
  one.worker.terminate();
  if (one.sound?.port) {
    one.sound.port.postMessage({ end: true });
    one.sound.disconnect();
  }
  (one.element ?? one.pane).remove();
  windows.delete(n);
  dropFace(n);
  watch.remove(n);
  for (const [by, as] of one.consoles) {
    tellConsole(by, 'ended', undefined, as);
  }
  for (const other of windows.values()) other.consoles.delete(one);
  one.given.done = Infinity;
  hasDone(one);
  if (keys === one) keys = null;
  inform();
}

// What a console asks of the session of another window, or of the
// desktop's own, -1 (ggg/sessions.schwa): to be told of it; a thing of
// the core, which it is told is answered, a statement or a file loaded
// once what that ran is done; or to have what runs broken off.
const ASKS = ['statement', 'load', 'in', 'list', 'about', 'words'];
// what is typed for each that runs, before its text
const TYPED = ['', ':load ', ':in '];
const named = (n) => windows.get(n === -1 ? ground : n);
const tellConsole = (by, what, text, ...of) =>
  by.worker.postMessage({ sessions: { what, text, of } });

async function asked(by, { join, ask: as, what, text, stop }) {
  if (stop !== undefined) {
    if (named(stop)) stopIn(named(stop), false);
    return;
  }
  const one = named(as ?? join);
  if (!one) tellConsole(by, 'ended', undefined, as ?? join);
  else if (join !== undefined) {
    one.consoles.set(by, join);
    for (const [kind, said] of one.lines) {
      tellConsole(by, 'said', said, join, kind);
    }
  } else if (ASKS[what]) {
    const runs = what < TYPED.length;
    if (runs) {
      note(one, STATEMENT, TYPED[what] + text, one.label, by);
    }
    const answer = await ask({ ask: ASKS[what], n: one.number, text });
    if (runs) await done(one);
    if (windows.get(one.number) !== one) return;
    tellConsole(by, 'answered', typeof answer === 'string' ? answer : '',
                as, what);
  }
}

// Returns once a window's session has done all that the core has given
// it so far, or is no more.
function done({ given }) {
  return new Promise((go) => {
    if (given.done >= given.asked) go();
    else given.waits.push({ at: given.asked, go });
  });
}

function hasDone({ given }) {
  while (given.waits.length && given.waits[0].at <= given.done) {
    given.waits.shift().go();
  }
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
  for (const one of windows.values()) one.seen();
});

// Whether a window is seen: not while the page is hidden, or the desktop
// has it away, and never the core's own session's. One that isn't is
// given no frames (ggg-window.js).
const unseen = (one) => document.hidden || one.away
  || one.pane.classList.contains('hidden');

// How a window draws, for its bar: of the last two seconds, the
// frames it drew a second; of the screen's frames, those that it missed
// (ggg-watch.js); and how long from a key or the pointer until the
// frame that answers it is given to the GPU, at the mean. When that
// frame is on the screen, no browser says. A window that has drawn
// nothing for a second says for how long, and one that is stopped, that
// it is.
const STATS = 'Of the last two seconds: frames drawn a second; frames '
  + 'missed of those that the screen could have shown; and from a key '
  + 'or the pointer until the frame that answers it is given to the '
  + 'GPU, at the mean (when it is on the screen, no browser says)';
const SPANS = 4;                        // of half a second each

// Twice a second: each window's bar, and what an app that watches is
// told of them all, and of other pages' apps.
setInterval(() => {
  alone();
  inform();
  for (const one of windows.values()) show(one);
  watch.tell();
  for (const one of windows.values()) {
    if (one.watching && !one.stopped) {
      one.worker.postMessage({ board: watch.board(one.number) });
    }
  }
}, 500);

// Returns it as the desktop is told it (win-told): how, for how many
// seconds, and the three numbers, -1 where there is none.
const [DRAWS, STILL, STOPS, STUCK, FAILED] = [0, 1, 2, 3, 4];
function drawsOf(one) {
  const { lastAt, wentOnAt } = one.watched;
  const none = [0, -1, -1, -1];
  if (one.failed) return [FAILED, ...none];
  const stuck = (one.stopped || one.stopping) && silent(one);
  if (stuck) return [STUCK, stuck, -1, -1, -1];
  if (one.stopped) return [STOPS, ...none];
  // or it has just gone on, and its frames since aren't counted yet
  if (!lastAt || one.away) return [DRAWS, ...none];
  const waited = performance.now() - Math.max(lastAt, shownAt(), wentOnAt);
  if (waited > 1000) return [STILL, Math.floor(waited / 1000), -1, -1, -1];
  if (lastAt < wentOnAt) return [DRAWS, ...none];
  const [drawn, missed, spent, sum, count] = one.watched.sums(SPANS);
  if (count) one.answers = sum / count;
  const tenths = (n) => (n < 0 ? -1 : n < 10 ? Math.round(n * 10) / 10
                                             : Math.round(n));
  return [DRAWS, 0, drawn ? Math.round(drawn * 1000 / spent) : -1,
          drawn ? tenths(100 * missed / (drawn + missed)) : -1,
          tenths(one.answers)];
}

// Has the desktop told of it, if it is another than it was, and the
// page's own bar say it.
function show(one) {
  if (!one.stats) return;
  const draws = drawsOf(one);
  const [how, waited, fps, missed, answer] = draws;
  one.stopper.textContent = how === STOPS ? 'go on' : 'stop';
  one.stats.textContent = how === STUCK ? `no answer for ${waited} s`
    : how === STOPS ? 'stopped' : how === FAILED ? 'broken'
      : how === STILL ? `no frame for ${waited} s`
        : [fps < 0 ? '' : `${fps} fps`, missed < 0 ? '' : `${missed}% missed`,
           answer < 0 ? '' : `input ${answer} ms`].filter(Boolean)
          .join(' \u00b7 ');
  const who = manager();
  if (who && known.has(one.number) && one.toldDraws !== `${draws}`) {
    one.toldDraws = `${draws}`;
    tellDesktop(who, 'told', one.number, ...draws);
  }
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
  quiet(one, one.stopped || !!one.stopping);
}

// The keys go to a window, or to the ground. What was down is let go by
// the one that had them, and so is the pointer, if it was held.
function giveKeys(one) {
  if (keys === one) return;
  letGo();
  keys?.mouse.free();
  keys?.element?.classList.remove('keys');
  keys = one;
  one?.element?.classList.add('keys');
}

function raise(one) {
  if (one.element) one.element.style.zIndex = String(++stacked);
}

// The ground's window, if its session is a desktop that says where the
// windows are, and can be told of them now: it has said a table, it
// isn't broken, and nothing that runs keeps it.
function manager() {
  const one = windows.get(ground);
  return one?.decides && one.drawing && !one.failed && !silent(one)
    ? one : null;
}
const tellDesktop = (who, ...what) =>
  who.worker.postMessage({ windows: what });

// Shows the page's own bars while there is no such desktop, none of what
// the desktop has over the windows, and those that it had away, which
// nothing else would bring back. Once there is one again, all is as it
// last said.
let table = null;                       // that, a table of win-show
function alone() {
  const is = !manager();
  if (desk.classList.contains('alone') === is) return;
  desk.classList.toggle('alone', is);
  if (!is) {
    if (table) decided(windows.get(ground), table);
    return;
  }
  for (const one of windows.values()) {
    if (!one.away) continue;
    one.away = false;
    one.element.style.visibility = '';
    one.watched.hide(false);
    one.seen();
  }
}

// The canvases that the desktop draws on beside its ground, by their
// numbers: a window's bar, in its strip, or one of the desktop's own
// (OWN and below), which is as a window with nothing but it. Each is
// handed to the desktop's worker, and is as big as what is shown of it
// or bigger, in steps, as a window's is; one of the desktop's own that
// isn't shown has no room.
const OWN = -3;
const OFF = 32;                         // win-off
const faces = new Map();
function faceOf(who, number, into, w, h) {
  let f = faces.get(number);
  let canvas;
  if (!f) {
    const shown = document.createElement('canvas');
    into.prepend(shown);
    f = { shown, room: [0, 0], size: '' };
    faces.set(number, f);
    canvas = shown.transferControlToOffscreen();
  }
  const scale = window.devicePixelRatio || 1;
  const step = (n, had, by) => Math.max(had, Math.ceil(n / by) * by);
  f.room = w && h ? [step(w, f.room[0], 256), step(h, f.room[1], 8)] : [0, 0];
  const size = f.room.map((n) => Math.round(n * scale));
  if (!canvas && `${size}` === f.size) return;
  f.size = `${size}`;
  f.shown.style.width = `${f.room[0]}px`;
  f.shown.style.height = `${f.room[1]}px`;
  who.worker.postMessage({ face: { number, canvas, size } },
                         canvas ? [canvas] : []);
}

function dropFace(number) {
  if (!faces.delete(number)) return;
  windows.get(ground)?.worker.postMessage({ face: { number, size: [0, 0] } });
}

// A place for one of the desktop's own faces: what the pointer does on
// it is told to the desktop, and the wheel as over its ground.
const owns = new Map();
function ownOf(who, number) {
  if (!owns.has(number)) {
    const element = document.createElement('div');
    element.className = 'own';
    const does = (what) => (e) => {
      if (what === 1) {
        typed.blur();
        element.setPointerCapture(e.pointerId);
      }
      tellDesktop(who, 'pointer', number, 0, what, e.clientX, e.clientY,
                  e.button);
    };
    element.addEventListener('pointermove', does(0));
    element.addEventListener('pointerdown', does(1));
    element.addEventListener('pointerup', does(2));
    element.addEventListener('pointerleave', (e) => tellDesktop(
      who, 'pointer', number, OFF, 0, e.clientX, e.clientY, -1));
    element.addEventListener('wheel', (e) => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      who.tells.wheel(e.deltaX * unit, e.deltaY * unit, e.timeStamp);
      e.preventDefault();
    }, { passive: false });
    desk.append(element);
    owns.set(number, { number, element, strip: element, away: false });
  }
  return owns.get(number);
}
// the right button is the desktop's, with no menu of the browser's
desk.addEventListener('contextmenu', (e) => e.preventDefault());

// How a window is framed (win-look), each color #xAARRGGBB.
const rgba = (c) => `#${(((c << 8) | (c >>> 24)) >>> 0).toString(16)
  .padStart(8, '0')}`;
function framed({ style }, look) {
  if (!look) return;
  const { ground: under, edge, line, round, shade, fall, blur } = look;
  style.background = rgba(under);
  style.borderRadius = `${round}px`;
  style.boxShadow = [
    line > 0 ? `0 0 0 ${line}px ${rgba(edge)}` : '',
    shade >>> 24 ? `0 ${fall}px ${blur}px ${rgba(shade)}` : '',
  ].filter(Boolean).join(', ') || 'none';
}

// Tells the desktop of the windows that were opened and closed since it
// was last told: at once, or once it can be.
const known = new Set();                // those that it was told of
function inform() {
  const who = manager();
  if (!who) return;
  for (const n of known) {
    if (windows.has(n)) continue;
    known.delete(n);
    tellDesktop(who, 'closed', n);
  }
  for (const [n, one] of windows) {
    if (!one.element || known.has(n)) continue;
    known.add(n);
    one.toldDraws = '';
    who.worker.postMessage({ windows: ['opened', n, one.of ?? -2],
                             text: one.label });
  }
}

// What the desktop has done with the windows (ggg/windows.schwa).
let kept = [];                          // the keys it keeps
function decided(who, { show: places, keys: n, keep, open: file, of,
                       close: ends, stop, whole }) {
  if (places) {
    table = { show: places, keys: n };
    who.decides = who.drawing = true;
    if (!who.countedAt) who.countedAt = performance.now();
    const put = new Set();
    places.forEach(({ number, x, y, w, h, bar, away, look }, k) => {
      const own = number <= OWN;
      const one = own ? ownOf(who, number) : windows.get(number);
      if (!one?.element) return;
      if (own && !away) put.add(number);
      Object.assign(one.element.style, {
        left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
        zIndex: String(k + 1), visibility: away ? 'hidden' : '',
      });
      framed(one.element, look);
      if (!own) one.strip.style.height = `${bar}px`;
      const high = own ? h : bar;
      if (high > 0 && !away) faceOf(who, number, one.strip, w, high);
      if (!own && one.away !== away) {
        one.away = away;
        one.watched.hide(away);
        one.seen();
      }
    });
    for (const [number, { element }] of owns) {
      if (put.has(number)) continue;
      element.style.visibility = 'hidden';
      faceOf(who, number, element, 0, 0);
    }
    stacked = Math.max(stacked, places.length);
    giveKeys(windows.get(n)?.element ? windows.get(n) : who);
    alone();
    inform();
  } else if (keep) kept = keep;
  else if (whole !== undefined) {
    // a browser may refuse, and then it is as big as the page
    if (whole) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen();
  } else if (file) openFile(file, of === -2 ? {} : { of });
  else if (windows.get(ends)?.element) ask({ ask: 'end', n: ends });
  else if (windows.get(stop)?.element) stopIn(windows.get(stop));
}

document.addEventListener('fullscreenchange', () => {
  const who = !document.fullscreenElement && manager();
  if (who) tellDesktop(who, 'full-screen-left');
});

// What the pointer does on a window: on its bar or an edge, or a button
// that goes down in its app (part 0). It is the desktop's to answer.
const EDGES = [
  ['left', 2], ['right', 4], ['top', 8], ['bottom', 16],
  ['corner top left', 10], ['corner top right', 12],
  ['corner bottom left', 18], ['corner bottom right', 20],
];
function onWindow(one, part, what, e) {
  const who = manager();
  if (!who) byItself(one, part, what, e);
  else if (one.element) {
    tellDesktop(who, 'pointer', one.number, part, what, e.clientX,
                e.clientY, e.button);
  }
}

// And with no desktop to answer: a click raises a window and gives it
// the keys, and its bar and its edges are dragged.
let dragged = null;                     // where the pointer was, and the
                                        // window's place then
function byItself(one, part, what, e) {
  if (what === 1) {
    raise(one);
    giveKeys(one);
    const { offsetLeft: x, offsetTop: y, offsetWidth: w,
            offsetHeight: h } = one.element ?? {};
    dragged = part ? { at: [e.clientX, e.clientY], x, y, w, h } : null;
  } else if (what === 2) dragged = null;
  if (what !== 0 || !dragged) return;
  const dx = e.clientX - dragged.at[0], dy = e.clientY - dragged.at[1];
  let { x, y, w, h } = dragged;
  if (part === 1) [x, y] = [x + dx, Math.max(0, y + dy)];
  if (part & 4) w = Math.max(160, w + dx);
  if (part & 16) h = Math.max(120, h + dy);
  if (part & 2) [x, w] = [x + w - Math.max(160, w - dx),
                          Math.max(160, w - dx)];
  if (part & 8) [y, h] = [y + h - Math.max(120, h - dy),
                          Math.max(120, h - dy)];
  Object.assign(one.element.style, {
    left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
  });
}

// For how many seconds a window's worker has said nothing, which counts
// its frames twice a second: 0 unless something that runs keeps it.
function silent(one) {
  const since = Math.max(one.countedAt, shownAt());
  const waited = one.countedAt ? performance.now() - since : 0;
  return waited > 1500 ? Math.floor(waited / 1000) : 0;
}

// Its sound makes nothing for now, or goes on from where it was.
function quiet(one, is) {
  one.sound?.port?.postMessage({ quiet: is });
}

// Stops a window, or has it go on if it is stopped. Its worker answers
// once the frame that it is making is done, and asks for no more. What
// keeps it from answering for half a second is code that runs on: that
// is broken off at its next look (bit 1 of the session's word), and so
// is what runs after it, until there is an answer. In a stopped window
// that is a statement, and the window stays stopped. The ground, or the
// core's own session, has no button to go on by: only code that runs on
// is broken off there; and so it is where a console asks (`rests` is
// not so), and at once if what runs is a statement. A window that is
// asked to stop again before it has answered is not waited for: its code
// is stopped at its next look, or if it was to stop at that already and
// hasn't looked since, wherever it is (ggg/host.schwa).
const PATIENCE = 500;
function stopIn(one, rests = !!one?.element) {
  if (!one || one.failed) return;
  if (one.stopping) {
    if (one.word) raiseStop(one.word, 1);
    return;
  }
  const stuck = silent(one) || (!rests && one.given.done < one.given.asked);
  if (rests && one.stopped && !stuck) {
    goOn(one);
    return;
  }
  const breakOff = () => {
    if (one.word) raiseStop(one.word, 1, true);
  };
  if (rests) quiet(one, true);
  one.rests = rests;
  one.stopping = setInterval(breakOff, PATIENCE);
  one.worker.postMessage({ stop: rests });
  if (stuck) breakOff();
}

function hasStopped(one, at) {
  clearInterval(one.stopping);
  one.stopping = null;
  if (one.countedAt) one.countedAt = performance.now();
  if (one.rests && !one.stopped) {
    one.stopped = true;
    one.watched.rest(at);
    one.mouse.free();
  }
  show(one);
}

function goOn(one) {
  one.stopped = false;
  one.watched.goOn();
  one.sized();
  one.worker.postMessage({ goOn: true });
  for (const what of one.owed.splice(0)) one.worker.postMessage(what);
  quiet(one, false);
  show(one);
}

// How a window's app is told of what happens, straight to its worker,
// each with when it happened by the page's clock. A window that is
// stopped is told nothing; but a button or a key that it was told is
// down, and that is let go meanwhile, or the pointer that it held, taken
// back, it is told as it goes on: with no time, since that is not what
// it answers.
function tellsOf(one) {
  const down = new Set();               // what it was told is down
  const send = (what) => one.worker.postMessage(what);
  const told = (name, args, when) => {
    if (one.stopped) one.owed.push({ [name]: args });
    else send({ [name]: [...args, when] });
  };
  return {
    pointer(what, x, y, button, when) {
      const args = [what, x, y, button];
      if (what === 2) {
        if (down.delete(`button ${button}`)) told('pointer', args, when);
      } else if (what === 3) told('pointer', args, when);
      else if (!one.stopped) {
        if (what === 1) down.add(`button ${button}`);
        send({ pointer: [...args, when] });
      }
    },
    key(key, held, when) {
      if (one.stopped) return;
      down.add(key);
      send({ key: [key, held, when] });
    },
    keyUp(key, held, when) {
      if (down.delete(key)) told('keyUp', [key, held], when);
    },
    wheel(dx, dy, when) {
      if (!one.stopped) send({ wheel: [dx, dy, when] });
    },
    paste(text) {
      if (!one.stopped) send({ paste: text });
    },
    offered: () => one.offered,
  };
}

// The keys that no app has. Control-G is the page's own, whatever the
// desktop says, and while a statement is typed too, as that may be what
// is to be stopped: in a console it is for the window that the console
// is of. So is Control-`, the core's own console. And those that the
// desktop keeps: while a statement is typed, only with Control, Alt or
// Meta held.
window.addEventListener('keydown', (e) => {
  const mine = () => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  if (e.ctrlKey && e.key === 'g') {
    if (!e.repeat) {
      const of = keys?.of !== undefined && named(keys.of);
      stopIn(of || (keys ?? windows.get(0)));
    }
    mine();
    return;
  }
  if (e.ctrlKey && e.code === 'Backquote') {
    if (!e.repeat) {
      foot(line.classList.contains('away'));
      if (!line.classList.contains('away')) typed.focus();
    }
    mine();
    return;
  }
  const who = manager();
  const held = mods(e);
  if (!who || (document.activeElement === typed && !(held & ~1))) return;
  // a letter is one by what it types, or, where Alt makes that another
  // character, by where it is on the keyboard; and F1 to F12 have codes
  // for this alone (win-key-f1)
  const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase().codePointAt(0)
    : /^F\d+$/.test(e.key) ? 0x10f000 + Number(e.key.slice(1))
    : held & 4 && /^Key[A-Z]$/.test(e.code) ? e.code.charCodeAt(3) + 32
      : coded(e);
  if (key && kept.some(([k, m]) => k === key && m === held)) {
    // one that is held down is told once: it closes one window
    if (!e.repeat) tellDesktop(who, 'key', key, held);
    mine();
  }
}, true);

// The rest go to the window that has them, unless a statement is being
// typed, and so do a paste and a copy.
const letGo = keyboard(() =>
  (document.activeElement === typed ? null : keys?.tells));

// A file opened in a window of its own, below the ground, once those
// asked for before are. It is named as the core loads it, as (games
// tailwind), or as a page opens it, by its module's name: then it is a
// game's, or else an app's. `as` says its title, whether it is the
// ground, and the window that it is opened for (`of`).
let opening = Promise.resolve();
function openFile(name, as = {}) {
  opening = opening.then(() => opens(name, as))
    .catch((e) => say(`${name} can't be opened: ${e.message}`, 'mistake'));
  return opening;
}

async function opens(name, as) {
  let file = name;
  if (!name.startsWith('(')) {
    const game = await fetch(new URL(`../../games/${name}.schwa`,
                                     import.meta.url), { method: 'HEAD' });
    file = `(${game.ok ? 'games' : 'apps'} ${name})`;
  }
  const last = file.slice(1, -1).split(' ').pop();
  let one = null;
  next = {
    title: as.of === undefined ? last
      : `${last}: ${named(as.of)?.label ?? 'none'}`,
    ...as, loading: (opened) => { one = opened; },
  };
  await ask({ ask: 'child', n: Math.max(0, ground), text: '' });
  if (!one) return;
  const answer = await ask({ ask: 'load', n: one.number, text: file });
  // one that can't be loaded is no app, and its window goes
  if (answer.some(([what]) => what === 'error')) {
    await ask({ ask: 'end', n: one.number });
  } else one.begin?.();
}

typed.addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter' || !typed.value.trim()) return;
  const text = typed.value.trim();
  typed.value = '';
  if (text.startsWith(':open ')) {
    say(`> ${text}`);
    await openFile(text.slice(6));
    return;
  }
  const one = keys ?? windows.get(0);
  note(one, STATEMENT, text);
  if (text.startsWith(':load ')) {
    await ask({ ask: 'load', n: one.number, text: text.slice(6) });
  } else if (text.startsWith(':in ')) {
    await ask({ ask: 'in', n: one.number, text: text.slice(4) });
  } else await ask({ ask: 'statement', n: one.number, text });
});
document.getElementById('away').addEventListener('click', () => foot(false));

// For a test: the frames of every window, and a picture of them all.
async function readOf(one) {
  one.worker.postMessage({ read: true });
  return Promise.race([
    new Promise((done) => one.reading.push(done)),
    // a window that draws nothing has no frame to give
    new Promise((done) => setTimeout(() => done(null), 2000)),
  ]);
}
function face(number) {
  const who = windows.get(ground);
  who.worker.postMessage({ readFace: number });
  return new Promise((done) => who.readingFaces.push(done));
}
window.ggg = {
  stopped: null,
  windows,
  heard,
  watch,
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
  // a face of the desktop's, by its number, as readOf is a window; and
  // where its own ones are
  face,
  owns,
  async read() {
    const scale = window.devicePixelRatio || 1;
    const width = Math.round(innerWidth * scale);
    const height = Math.round(innerHeight * scale);
    const copy = new OffscreenCanvas(width, height);
    const pen = copy.getContext('2d');
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, width, height);
    // pixels, whose colors have their alpha in them, over what is there,
    // at a place of the page and within a box of it
    const lay = (got, box) => {
      if (!got) return;
      const { data } = got;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a === 0 || a === 255) continue;
        for (let k = i; k < i + 3; k++) data[k] = data[k] * 255 / a;
      }
      const one = new OffscreenCanvas(got.width, got.height);
      one.getContext('2d').putImageData(
        new ImageData(data, got.width, got.height), 0, 0);
      pen.drawImage(one, Math.round(box.left * scale),
                    Math.round(box.top * scale));
    };
    const z = (one) => Number(one.element?.style.zIndex ?? 0);
    const own = [...owns.values()].filter(
      (one) => !desk.classList.contains('alone')
        && one.element.style.visibility !== 'hidden');
    const stack = [...windows.values(), ...own].sort((a, b) => z(a) - z(b));
    for (const one of stack) {
      if (one.away || one.pane?.classList.contains('hidden')) continue;
      pen.save();
      if (one.element) {
        const at = one.element.getBoundingClientRect();
        const { boxShadow, borderRadius, backgroundColor }
          = getComputedStyle(one.element);
        const shape = new Path2D();
        shape.roundRect(at.left * scale, at.top * scale, at.width * scale,
                        at.height * scale, parseFloat(borderRadius) * scale);
        // its shadow, and its edge, which is the first of the two
        const [, edge, line] = /^(rgba?\(.*?\)) 0px 0px 0px (\S+)px/
          .exec(boxShadow) ?? [];
        const [, shade, fall, blur] = /(rgba?\([^()]*\)) 0px (\S+)px (\S+)px/
          .exec(boxShadow.replace(/^rgba?\(.*?\) 0px 0px 0px \S+px 0px/, ''))
          ?? [];
        if (shade) {
          pen.save();
          pen.shadowColor = shade;
          pen.shadowOffsetY = fall * scale;
          pen.shadowBlur = blur * scale;
          pen.fill(shape);
          pen.restore();
        }
        if (edge) {
          pen.strokeStyle = edge;
          pen.lineWidth = 2 * line * scale;
          pen.stroke(shape);
        }
        pen.clip(shape);
        pen.fillStyle = backgroundColor;
        pen.fill(shape);
        if (!desk.classList.contains('alone')) {
          if (faces.has(one.number)) lay(await face(one.number), at);
        } else if (one.stats) {
          const bar = getComputedStyle(one.stats.parentElement);
          pen.fillStyle = bar.backgroundColor;
          const high = one.strip.offsetHeight;
          pen.fillRect(at.left * scale, at.top * scale, at.width * scale,
                       high * scale);
          pen.fillStyle = bar.color;
          pen.font = `${12 * scale}px sans-serif`;
          pen.fillText(one.label, (at.left + 6) * scale,
                       (at.top + 16) * scale);
          const stats = one.stats.getBoundingClientRect();
          pen.fillStyle = getComputedStyle(one.stats).color;
          pen.fillText(one.stats.textContent, stats.left * scale,
                       (at.top + 16) * scale);
        }
      }
      if (one.pane) lay(await readOf(one), one.pane.getBoundingClientRect());
      pen.restore();
    }
    return { width, height, data: pen.getImageData(0, 0, width, height).data };
  },
};

// every session is interruptible, on a memory that its threads share,
// as the terminal's is (tools/repl-worker.mjs): so what runs in it can
// be stopped
await ask({ begin: '(interruptible) (shared-memory 16384) (ggg base)' });
if (desktop) {
  await openFile(`(${desktop.replaceAll('/', ' ')})`,
                 { ground: true, title: 'desktop' });
}
for (const name of (query.get('open') ?? '').split(',').filter(Boolean)) {
  await openFile(`(${name.replaceAll('/', ' ')})`);
}
