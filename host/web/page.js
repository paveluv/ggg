// host/web/page.js - a browser's page as a place for a module: what the
// host in JavaScript (ggg.js) asks of wherever it runs, as a page has
// it. A canvas to draw frames on, by the browser's WebGPU; the canvas's
// size; the keys, the pointer and the wheel, as the browser's events
// tell them; a copy, a cut and a paste; the browser's own time for a
// frame; and the sound, in the thread that the browser has for a sound
// device (ggg-sound.js).

import { soundOf } from './ggg-sound.js';

// The keys that have a code of their own (ggg/shell.schwa); any other key
// that types one character is that character.
export const KEYS = {
  ArrowLeft: 1, ArrowRight: 2, ArrowUp: 3, ArrowDown: 4,
  Home: 5, End: 6, Backspace: 8, Tab: 9, PageUp: 11, PageDown: 12,
  Enter: 13, Escape: 27, ' ': 32, Delete: 127,
};

// What a key went down with, a bit each (ggg/shell.schwa).
export const mods = (e) => (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0)
  | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);

// The keys that an app has though Control or Command is held: the rest
// of those are the browser's, as a new tab is, or come by another way,
// as a paste does.
export const COMMANDS = new Set([
  'a', 'g', 'z', 'y', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'Backspace', 'Delete', 'Enter',
]);

// What a key is to an app: its code, or 0 if it has none.
export const coded = (e) =>
  KEYS[e.key] ?? (e.key.length === 1 ? e.key.codePointAt(0) : 0);

// The pointer and the wheel over a canvas, for the app that draws on
// it. listen(to) has them told from then on, as ggg.js's `listen` says,
// and cursor(how) shows the pointer, hides it or holds it.
//
// The pointer that an app has the page hold (cursor(2)) is what a
// browser calls a locked one: it is not seen, and the browser says how
// far the mouse went, not where the pointer is; so where the app is told
// that it is goes on from where it was held, past the app's edge. A
// browser gives it only when a key or a button has just gone down, and
// takes it back at Escape, by a rule of its own: the app is told when it
// is refused and when it is taken back (`freed`), and asks again when it
// will. Once `signal` is aborted, if there is one, the page forgets the
// canvas.
export function pointing(canvas, signal) {
  let wanted = false;
  let at = [0, 0];
  let freed = null;             // tells the app, once it listens
  let owed = false;             // the app is to be told when it does
  const held = () => document.pointerLockElement === canvas;
  const lost = () => {
    if (!wanted || held()) return;
    wanted = false;
    canvas.style.cursor = '';
    if (freed) freed();
    else owed = true;
  };
  document.addEventListener('pointerlockchange', lost, { signal });
  document.addEventListener('pointerlockerror', lost, { signal });

  return {
    cursor(how) {
      canvas.style.cursor = how === 1 ? '' : 'none';
      wanted = how === 2;
      if (wanted && !held()) {
        // an older browser answers with an event alone
        try {
          canvas.requestPointerLock()?.catch?.(lost);
        } catch {
          lost();
        }
      } else if (!wanted && held()) document.exitPointerLock();
    },

    // Takes the pointer back from an app that holds it, which is told.
    free() {
      if (held()) document.exitPointerLock();
    },

    listen(to) {
      const pointer = (what) => (e) => {
        if (held()) at = [at[0] + e.movementX, at[1] + e.movementY];
        else {
          const box = canvas.getBoundingClientRect();
          at = [e.clientX - box.left, e.clientY - box.top];
        }
        to.pointer(what, at[0], at[1], e.button, e.timeStamp);
      };
      freed = () => to.pointer(3, at[0], at[1], -1);
      if (owed) freed();
      owed = false;
      canvas.addEventListener('pointermove', pointer(0));
      canvas.addEventListener('pointerdown', pointer(1));
      canvas.addEventListener('pointerup', pointer(2));
      // a button that went down on the app comes up to it, wherever the
      // pointer is by then; and the right button is the app's as the
      // left is, with no menu of the browser's
      canvas.addEventListener('pointerdown', (e) => {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // a pointer that a test made up has nothing to capture
        }
      });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      // and so is the middle one, which a browser may scroll by
      canvas.addEventListener('mousedown', (e) => {
        if (e.button === 1) e.preventDefault();
      });
      canvas.addEventListener('wheel', (e) => {
        // a line of the wheel is some sixteen pixels
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        to.wheel(e.deltaX * unit, e.deltaY * unit, e.timeStamp);
        e.preventDefault();
      }, { passive: false });
    },
  };
}

// The keys, a copy, a cut and a paste, for whoever has them as each
// comes: whose() returns what tells it, as ggg.js's `listen` says, or
// null if they are the page's own. A key that one was told of as down is
// told as up to that one, by the code that it was told as down by: when
// it comes up, and when the window is left, since it may come up unseen.
// Returns what lets go of every key that is down, for when they become
// another's. What a key types may change while it is held, w to W as
// Shift goes down: so a key is known by where it is on the keyboard, and
// when it types another character the first is told as up.
export function keyboard(whose) {
  const down = new Map();       // where a key is -> [who was told, code]
  const place = (e) => e.code || e.key;
  const small = (key) => (key >= 65 && key <= 90 ? key + 32 : key);
  window.addEventListener('keydown', (e) => {
    const key = coded(e);
    const to = key ? whose() : null;
    if (!to) return;
    // a key that repeats is one that is down. A browser makes the
    // repeats by a clock of its own, and when it is busy one may come
    // after the key came up: taken for the key going down, it would
    // leave the key down for good, with nothing after it to say it up
    if (e.repeat && !down.has(place(e))) return;
    if ((e.ctrlKey || e.metaKey) && !COMMANDS.has(e.key)) {
      // the browser's, but for what the app is told as it goes by: a
      // copy, a cut and a paste come to it another way as well
      if ('cxv'.includes(e.key)) to.key(key, mods(e), e.timeStamp);
      return;
    }
    if (e.altKey) return;
    const was = down.get(place(e));
    if (was && was[1] !== key) was[0].keyUp(was[1], mods(e));
    down.set(place(e), [to, key]);
    to.key(key, mods(e), e.timeStamp, e.repeat);
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    let at = place(e);
    if (!down.has(at)) {
      // it came up by another name than it went down by (with no place
      // said, as some input methods have it): then it is the key that is
      // down and types the same
      const types = small(coded(e));
      for (const [where, [, key]] of down) {
        if (types && small(key) === types) at = where;
      }
    }
    const was = down.get(at);
    if (!was) return;
    down.delete(at);
    was[0].keyUp(was[1], mods(e), e.timeStamp);
  });
  const letGo = () => {
    for (const [to, key] of down.values()) to.keyUp(key, 0);
    down.clear();
  };
  window.addEventListener('blur', letGo);

  // a copy or a cut takes what the app last offered; a paste is the
  // app's to put where it will
  const copy = (e) => {
    const offered = whose()?.offered();
    if (!offered) return;
    e.clipboardData.setData('text/plain', offered);
    e.preventDefault();
  };
  document.addEventListener('copy', copy);
  document.addEventListener('cut', copy);
  document.addEventListener('paste', (e) => {
    const to = whose();
    if (!to) return;
    const text = e.clipboardData.getData('text/plain');
    if (text) to.paste(text, e.timeStamp);
    e.preventDefault();
  });
  return letGo;
}

// Returns the page as a place, with frames drawn on `canvas`.
export function page(canvas) {
  const mouse = pointing(canvas);

  return {
    gpu: navigator.gpu,

    surface(device, usage) {
      const format = navigator.gpu.getPreferredCanvasFormat();
      const context = canvas.getContext('webgpu');
      context.configure({ device, format, alphaMode: 'opaque', usage });
      return { format, texture: () => context.getCurrentTexture() };
    },

    // The canvas has a device pixel for each pixel of the screen it
    // covers, and the module is told its size in CSS's pixels.
    size() {
      const scale = window.devicePixelRatio || 1;
      const w = Math.max(1, canvas.clientWidth);
      const h = Math.max(1, canvas.clientHeight);
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      return [w, h, canvas.width / w];
    },

    frame: (f) => requestAnimationFrame(f),

    listen(to) {
      new ResizeObserver(() => to.resized()).observe(canvas);
      document.addEventListener('visibilitychange',
                                () => to.hidden(document.hidden));

      // a button or a key that goes down is when a page may first be
      // heard; and of a finger, when it is lifted
      canvas.addEventListener('pointerdown', () => to.woke());
      canvas.addEventListener('pointerup', () => to.woke());
      window.addEventListener('keydown', () => to.woke());
      mouse.listen(to);
      keyboard(() => to);
    },

    cursor: mouse.cursor,

    // the page goes to another app, as it is otherwise
    open(name) {
      const query = new URLSearchParams(location.search);
      query.set('app', name);
      location.search = query.toString();
    },

    // nothing is heard until a key or a button is pressed, or of a page
    // that is hidden: a browser's rule, and the first is why it is told
    // of those (woke)
    sound: soundOf,

    async picture(url) {
      const got = await fetch(url);
      if (!got.ok) throw new Error(`${got.status}`);
      const picture = await createImageBitmap(
        await got.blob(), { premultiplyAlpha: 'premultiply' });
      const { width, height } = picture;
      return {
        width, height,
        onto: (device, texture) => device.queue.copyExternalImageToTexture(
          { source: picture }, { texture, premultipliedAlpha: true },
          [width, height]),
      };
    },
  };
}
