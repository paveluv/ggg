// host/web/ggg-sound.js - a module's sound side, in a browser: an instance of
// the module of its own, with a memory of its own, in the thread that
// the sound device calls (ggg/sound.schwa). The device asks it for
// frames, 128 at a time, and plays what it makes; the page sends it the
// records that the module's game side says. No sample is made here: a
// host has the device, and knows nothing of what is heard.
//
// This file is both what starts the sound, in the page, and what the
// device's thread runs. It imports nothing: that thread is given one
// file.
//
// A browser lets a page be heard only once whoever is at it has pressed
// a key or a button. So the device is asked for then (wake): what the
// module says before that is heard by nobody, and what it says while
// the device is being made is heard as soon as it is.

// Returns the sound of a module, by its bytes: the thread compiles them
// for itself, since not every browser hands a compiled module to it.
// `stopped` is told if the sound side stops, by a trap or by what it
// throws; `why` says that of an error, by its message and its stack
// (host/js/ggg-thread.js); and `log` is given what the side logs, as
// bytes of UTF-8.
export function soundOf(bytes, { stopped, log, why = (e) => e.message } = {}) {
  let context = null;
  let node = null;
  let waiting = [];                     // records, until there is a node
  let hidden = false;
  const asked = [];                     // who waits to be told

  async function make() {
    try {
      await context.audioWorklet.addModule(import.meta.url);
      const made = new AudioWorkletNode(context, 'ggg-sound', {
        numberOfInputs: 0, outputChannelCount: [2],
        processorOptions: { bytes },
      });
      made.port.onmessage = ({ data }) => {
        if (data.stopped) stopped?.(`its sound: ${why(data.stopped)}`);
        else if (data.log) log?.(data.log);
        else if (data.told) asked.shift()?.(data.told);
      };
      made.connect(context.destination);
      node = made;
      for (const records of waiting) say(records);
      waiting = [];
    } catch (e) {
      stopped?.(`its sound: ${e.message}`);
    }
  }

  // Sends records to the sound side, a Uint8Array that is this
  // function's to give away.
  function say(records) {
    if (node) node.port.postMessage({ records }, [records.buffer]);
    else if (context) waiting.push(records);
  }

  return {
    say,
    // Whoever is at the page has pressed something: the device may be
    // had now.
    wake() {
      if (!context) {
        context = new AudioContext({ latencyHint: 'interactive' });
        make();
      }
      if (!hidden && context.state === 'suspended') context.resume();
    },
    // The page is hidden, or shown again: nothing is heard of a page
    // that isn't seen, and the sound goes on from where it was.
    hide(is) {
      hidden = is;
      if (!context) return;
      if (is) context.suspend();
      else context.resume();
    },
    // For a test: how many frames the device has been given, and the
    // loudest sample among them since this was last asked.
    told: () => new Promise((tell) => {
      if (!node) return tell({ frames: 0, loudest: 0 });
      asked.push(tell);
      node.port.postMessage({ ask: true });
    }),
    get rate() { return context?.sampleRate ?? 0; },
  };
}

// ---- the device's thread

if (typeof AudioWorkletGlobalScope !== 'undefined') {
  // as many of the functions that a trap was in as a page is told
  // (host/js/ggg-thread.js), where Chromium keeps ten
  Error.stackTraceLimit = 50;

  // Returns the memory that a module asks to be given, or undefined if
  // it makes its own (host/js/ggg.js): the pages are in a section named
  // "memory", in digits.
  const memoryOf = (module) => {
    const [section] = WebAssembly.Module.customSections(module, 'memory');
    if (!section) return undefined;
    const [initial, maximum] =
      String.fromCharCode(...new Uint8Array(section)).split(' ').map(Number);
    return new WebAssembly.Memory(
      maximum === undefined ? { initial } : { initial, maximum, shared: true });
  };

  registerProcessor('ggg-sound', class extends AudioWorkletProcessor {
    constructor(options) {
      super();
      this.frames = 0;
      this.loudest = 0;
      this.floats = null;
      try {
        const module = new WebAssembly.Module(options.processorOptions.bytes);
        const given = memoryOf(module);
        // the module's own imports: here its functions do nothing, but
        // for the log, which goes to the page
        const imports = {};
        for (const { module: m, name, kind }
          of WebAssembly.Module.imports(module)) {
          const group = (imports[m] ??= {});
          if (kind === 'memory') group[name] = given;
          else if (kind === 'tag') group[name] = WebAssembly.JSTag;
          else if (kind !== 'function') continue;
          else if (m === 'host' && name === 'log') {
            group[name] = (s) => this.log(s);
          } else group[name] = () => 0;
        }
        this.its = new WebAssembly.Instance(module, imports).exports;
        this.memory = given ?? this.its.memory;
      } catch (e) {
        this.stop(e);
      }
      this.port.onmessage = ({ data }) => {
        if (data.records) this.take(data.records);
        else if (data.ask) {
          this.port.postMessage({
            told: { frames: this.frames, loudest: this.loudest },
          });
          this.loudest = 0;
        }
      };
    }

    // The sound side has stopped: it is not called again. The page is
    // told of what was thrown as plain texts, since not every error can
    // be sent to it.
    stop(e) {
      this.its = null;
      this.port.postMessage({
        stopped: e instanceof WebAssembly.Exception
          ? { message: 'it threw something that nothing caught' }
          : { message: String(e.message ?? e), stack: e.stack },
      });
    }

    // A string of the module's, to the page, which can read it.
    log(s) {
      const length = new Uint32Array(this.memory.buffer, s, 1)[0];
      this.port.postMessage({
        log: new Uint8Array(this.memory.buffer, s + 4, length).slice(),
      });
    }

    // Records from the game side: written where the module has room.
    take(records) {
      if (!this.its) return;
      try {
        const to = this.its['sound-room'](records.length);
        if (to) {
          new Uint8Array(this.memory.buffer, to, records.length).set(records);
        }
      } catch (e) {
        this.stop(e);
      }
    }

    process(inputs, [[left, right]]) {
      if (!this.its || !left) return !!this.its;
      const frames = left.length;
      let at;
      try {
        at = this.its['sound-fill'](frames, sampleRate) >> 2;
      } catch (e) {
        this.stop(e);
        return false;
      }
      // the memory's bytes are another buffer once it has grown
      if (this.floats?.buffer !== this.memory.buffer) {
        this.floats = new Float32Array(this.memory.buffer);
      }
      const floats = this.floats;
      let loudest = this.loudest;
      for (let i = 0; i < frames; i++) {
        const l = floats[at + 2 * i], r = floats[at + 2 * i + 1];
        left[i] = l;
        if (right) right[i] = r;
        loudest = Math.max(loudest, Math.abs(l), Math.abs(r));
      }
      this.loudest = loudest;
      this.frames += frames;
      return true;
    }
  });
}
