// host/node-sdl/sound.mjs - a module's sound side, in a window under Node:
// an instance of the module of its own, with a memory of its own, which
// makes the frames that a sound device plays (ggg/sound.schwa). No
// sample is made here: a host has the device, and knows nothing of what
// is heard.
//
// SDL's device plays what is put in a queue, and the queue is filled
// from the thread that has the window. So the sound side is in that
// thread: it is asked for frames whenever the queue runs low, by a
// timer and before each frame is shown, and what the module's game
// side says is written to it at once. A thread that is long at
// something else leaves the queue to run out, and that is heard as a
// gap.
//
// No key has to go down first, as in a browser: a window is heard from
// the start. With `mute`, no device is opened: the frames are made as
// often as a device would take them, and nobody hears them, which is
// how a test has it.

import { why } from '../js/ggg-thread.js';

const BLOCK = 256;              // the frames made at a time
const AHEAD = 0.045;            // the seconds kept in the queue

// Returns the memory that a module asks to be given, or undefined if
// it makes its own (host/js/ggg.js): the pages are in a section named
// "memory", in digits.
function memoryOf(module) {
  const [section] = WebAssembly.Module.customSections(module, 'memory');
  if (!section) return undefined;
  const [initial, maximum] =
    new TextDecoder().decode(section).split(' ').map(Number);
  return new WebAssembly.Memory(
    maximum === undefined ? { initial } : { initial, maximum, shared: true });
}

// Returns the sound of a module, by its bytes, played by a device of
// `sdl`. `stopped` is told if the sound side stops, by a trap or by
// what it throws, and `log` is given what it logs, as bytes of UTF-8.
export function soundOf(sdl, bytes, { stopped, log, mute } = {}) {
  let its = null;               // what the sound side exports
  let memory;
  let device = null;
  let timer = null;
  let hidden = false;
  let frames = 0, loudest = 0;  // for a test
  let made = 0;                 // when frames were last made, with no device
  const rate = 48000;

  function stop(e) {
    its = null;
    stopped?.(`its sound: ${why(e)}`);
  }

  try {
    const module = new WebAssembly.Module(bytes);
    const given = memoryOf(module);
    // the module's own imports: here its functions do nothing, but for
    // the log
    const imports = {};
    for (const { module: m, name, kind }
      of WebAssembly.Module.imports(module)) {
      const group = (imports[m] ??= {});
      if (kind === 'memory') group[name] = given;
      else if (kind === 'tag') group[name] = WebAssembly.JSTag;
      else if (kind !== 'function') continue;
      else if (m === 'host' && name === 'log') {
        group[name] = (s) => {
          const at = s >>> 0;   // past 2 GB it comes as a number below 0
          const length = new Uint32Array(memory.buffer, at, 1)[0];
          log?.(new Uint8Array(memory.buffer, at + 4, length).slice());
        };
      } else group[name] = () => 0;
    }
    its = new WebAssembly.Instance(module, imports).exports;
    memory = given ?? its.memory;
  } catch (e) {
    stop(e);
  }

  // Has the sound side make a block of frames, and returns them as
  // bytes of the module's memory, or nothing if it has stopped.
  function block() {
    let at;
    try {
      at = its['sound-fill'](BLOCK, rate) >>> 0;
    } catch (e) {
      stop(e);
      return null;
    }
    const floats = new Float32Array(memory.buffer, at, BLOCK * 2);
    for (const sample of floats) {
      const size = Math.abs(sample);
      if (size > loudest) loudest = size;
    }
    frames += BLOCK;
    return Buffer.from(memory.buffer, at, BLOCK * 8);
  }

  // Fills the queue to what is kept ahead in it. With no device, makes
  // as many frames as the time since they were last made.
  function fill() {
    if (!its || hidden) return;
    if (!device) {
      const now = performance.now();
      let owed = Math.min(AHEAD, (now - made) / 1000) * rate;
      made = now;
      for (; owed >= BLOCK && its; owed -= BLOCK) block();
      made -= owed / rate * 1000;
      return;
    }
    while (its && device.queued < AHEAD * rate * 8) {
      const some = block();
      if (some) device.enqueue(some);
    }
  }

  function wake() {
    if (timer || !its) return;
    if (!mute) {
      try {
        device = sdl.audio.openDevice({ type: 'playback' }, {
          channels: 2, frequency: rate, format: 'f32', buffered: 512,
        });
        device.play();
      } catch (e) {
        stopped?.(`its sound: no device plays it (${e.message})`);
        device = null;
      }
    }
    made = performance.now();
    timer = setInterval(fill, 4);
    fill();
  }

  return {
    // Records from the game side: written where the module has room.
    say(records) {
      if (!its) return;
      try {
        const to = its['sound-room'](records.length);
        if (to) {
          new Uint8Array(memory.buffer, to >>> 0, records.length).set(records);
        }
      } catch (e) {
        stop(e);
      }
    },
    wake,
    fill,
    // The window is not seen, or is again: nothing is heard of one that
    // isn't, and the sound goes on from where it was.
    hide(is) {
      hidden = is;
      device?.play(!is);
      made = performance.now();
    },
    // The app is left: its device is another's to have.
    end() {
      clearInterval(timer);
      timer = null;
      its = null;
      device?.close();
      device = null;
    },
    // For a test: how many frames have been made, and the loudest
    // sample among them since this was last asked.
    told() {
      const what = { frames, loudest };
      loudest = 0;
      return Promise.resolve(what);
    },
    get rate() { return timer ? rate : 0; },
  };
}
