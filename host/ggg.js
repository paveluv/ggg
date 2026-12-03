// host/ggg.js - the browser's host for a module of the stack: all of ggg
// that isn't WebAssembly. It gives the module what ggg/host.schwa names (a
// log, the time, threads, the GPU, fonts) and calls what ggg/shell.schwa
// exports (resize, init, frame, pointer, key, wheel, paste). It knows
// a record only as 32 bytes; what records mean is a shader's business,
// and the shaders come with the module: functions of the module's own,
// which its compiler wrote for a GPU that takes WGSL, as this one does,
// in a section named "wgsl". A module that draws and has no such
// section was built for another host, and is turned away.
//
// A shader is handed what it reads as memories of its host's, each by a
// name, and says ahead of its text which it goes to. This host has four
// for a shader that draws a frame's records (ggg/gfx.schwa): "records"
// and "extras", as the module wrote them; "screen", the size of the
// part of the screen that is drawn in and then its corner, four floats;
// and "atlas", the glyphs, a byte of cover for each pixel.
//
// A module runs in this thread, the page's, unless it is interruptible
// (it has a section that says so): that one runs in a thread of its
// own (ggg-app.js), where it can be stopped, and can be long at a thing
// while the page goes on. This thread then has the GPU and the keys:
// it draws the frames that the other sends, and sends it what happens.

import { importsOf, stringAt, threadGroups, why } from './ggg-thread.js';
import { ATLAS_SIZE, fonts } from './ggg-font.js';

const RECORD_BYTES = 32;

// The language that this host's GPU takes a shader in, as a module that
// has a compiler in it is told (ggg/host.schwa): WGSL.
export const SHADING_WGSL = 1;

// The keys that have a code of their own (ggg/shell.schwa); any other key
// that types one character is that character.
const KEYS = {
  ArrowLeft: 1, ArrowRight: 2, ArrowUp: 3, ArrowDown: 4,
  Home: 5, End: 6, Backspace: 8, Tab: 9, PageUp: 11, PageDown: 12,
  Enter: 13, Escape: 27, ' ': 32, Delete: 127,
};

// What a key went down with, a bit each (ggg/shell.schwa).
const mods = (e) => (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0)
  | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);

// The keys that an app has though Control or Command is held: the rest
// of those are the browser's, as a new tab is, or come by another way,
// as a paste does.
const COMMANDS = new Set([
  'a', 'g', 'z', 'y', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'Backspace', 'Delete', 'Enter',
]);

// Runs the module at url on the canvas. Returns what a page or a test
// may want of it: the module's exports, a count of the frames drawn, and
// a way to read a frame back.
//
// With options.headless, frames are drawn on a texture of the canvas's
// size and never shown: a browser with no screen may have a GPU and yet
// no way to put a frame on a canvas, and a test only reads frames back.
//
// A module whose threads share its memory needs a page that is isolated
// from other sites. Where the page isn't, the error thrown has
// needsIsolation set, for the page to see to it (index.html).
//
// With options.stepped, no frame is asked for as the screen is ready
// for one: state.step(t) has the app make the frame of time t, and
// returns once it is drawn, and the time that the app is told of is t
// from then on. So a film is made a frame at a time, each as long in
// the making as it takes, and is the app as it would be at that many
// frames a second.
//
// A module that stops as it runs, by a trap such as a read outside its
// memory or by what it throws and doesn't catch, is not called again:
// what it was at is half done. options.stopped is told why, for the
// page to say, and state.stopped is the reason.
export async function boot(canvas, url, options = {}) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('This browser has no WebGPU adapter.');
  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (e) => {
    console.error(`ggg: the GPU refused something: ${e.error.message}`);
  });
  device.lost.then((e) => {
    console.error(`ggg: the GPU device is lost (${e.reason}): ${e.message}`);
  });
  const format = options.headless
    ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat();
  // COPY_SRC, so that a frame can be read back (state.read)
  const targetUsage =
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC;
  const context = options.headless ? null : canvas.getContext('webgpu');
  context?.configure({
    device, format, alphaMode: 'opaque', usage: targetUsage,
  });
  let offscreen = null;         // the headless frame's texture

  // Returns the texture that the next frame is drawn on.
  function frameTarget() {
    if (context) return context.getCurrentTexture();
    if (offscreen?.width !== canvas.width
        || offscreen?.height !== canvas.height) {
      offscreen?.destroy();
      offscreen = device.createTexture({
        size: [canvas.width, canvas.height], format, usage: targetUsage,
      });
    }
    return offscreen;
  }

  let memory;                   // the module's, if it runs here
  let clock = null;             // the time, where frames are stepped
  let reader = null;            // who waits for the next frame's pixels
  const state = {
    exports: null,              // the module's, if it runs here
    frames: 0, records: 0,
    made: 0, refused: 0,        // shaders that the GPU was given, and
                                // those of them that it refused
    stopped: null,              // why the app stopped, if it has
    // Returns the next frame as { width, height, data }, data being its
    // pixels as RGBA bytes, row after row: what the GPU drew, for a test
    // or a picture.
    read: () => new Promise((done) => { reader = done; }),
  };

  // A string in the module's memory: its length, then its UTF-8.
  const string = (at) => stringAt(memory, at);

  // ---- the GPU
  // A frame is drawn in layers, one over another. An app's own frame is
  // one; what an app shows of something else is another, as the console
  // shows what its session draws. Each layer has its shader, its glyphs
  // and its buffers, and the part of the screen that it is drawn in.

  const layers = new Map();             // by name

  function layer(name) {
    if (!layers.has(name)) {
      layers.set(name, {
        // what a shader is handed, by the names it asks by
        memories: {
          screen: device.createBuffer({
            size: 16,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          }),
          atlas: device.createBuffer({
            size: ATLAS_SIZE * ATLAS_SIZE,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          }),
          records: null, extras: null,  // grown as needed
        },
        buffers: new Map(),             // the module's own, by number
        asked: [],                      // what it asked drawn by shaders
                                        // of its own, for its next frame
        drawing: [],                    // and for the frame it has
        shaders: [],                    // by their numbers
        coming: [],                     // the last given for each
        shader: 0,                      // the one its records are drawn by
        count: 0,                       // the records it has
      });
    }
    return layers.get(name);
  }

  // Returns a buffer of a layer's of at least `bytes`: `buffer` if it is
  // big enough.
  function grown(of, buffer, bytes) {
    if (buffer && buffer.size >= bytes) return buffer;
    buffer?.destroy();
    for (const s of of.shaders) if (s) s.bindGroup = null;
    let size = 4096;
    while (size < bytes) size *= 2;
    return device.createBuffer({
      size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  const blend = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };

  // Has the GPU make a shader of its text, and returns it. Its `taken`
  // is whether the GPU took the text, once that is known, or nothing if
  // it never will be: the device is lost.
  function made(name, called, does, memories, text) {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code: text });
    const pipeline = does !== 'draws'
      ? device.createComputePipeline({
        layout: 'auto', compute: { module, entryPoint: 'cs' },
      })
      : device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: 'fs',
          // colors are premultiplied
          targets: [{ format, blend: { color: blend, alpha: blend } }],
        },
        primitive: { topology: 'triangle-list' },
      });
    const taken = Promise.all(
      [module.getCompilationInfo(), device.popErrorScope()],
    ).then(([info, refused]) => {
      let wrong = !!refused;
      for (const m of info.messages) {
        wrong ||= m.type === 'error';
        console[m.type === 'error' ? 'error' : 'warn'](
          `the shader ${called} of ${name}:${m.lineNum}:${m.linePos}: `
          + m.message);
      }
      if (refused) {
        console.error(`the shader ${called} of ${name}: ${refused.message}`);
      }
      return !wrong;
    }, () => null);
    state.made++;
    // one that computes is run for each cell of a grid, when the module
    // asks, and is told the run's four numbers and the grid's size; one
    // that draws is run for the six corners of a rectangle, once for
    // each record, and reads the record itself
    return {
      memories, pipeline, taken, bindGroup: null,
      computes: does !== 'draws', with: null, grid: null,
      broken: false,                    // the GPU refused its text
    };
  }

  // Gives a layer shaders, as a compiler wrote them: one after another,
  // each begun by a line that says its number, its name and what it
  // does, and then a line for each memory that it goes to, with the
  // memory's place among its bindings. The layer's other shaders are
  // left as they are: what is given is what is new, or another now.
  //
  // Whether the GPU takes a text is known a moment after it is given.
  // A shader that is new is used at once, as a module that has just
  // been loaded runs its shaders, and no more if the GPU refuses it.
  // One that there was draws and computes as it did until the GPU has
  // taken the new text, and stays as it was if the GPU refuses that. So
  // no frame is lost to a text that is no shader.
  function shader(name, text) {
    const of = layer(name);
    for (const part of text.split(/^(?=\/\/! shader )/m)) {
      const head = part.match(/^\/\/! shader (\d+) (\S+) (\S+)$/m);
      if (!head) continue;
      const [, number, called, does] = head;
      const at = Number(number);
      const memories = [...part.matchAll(/^\/\/! memory (\d+) (\S+) /gm)]
        .map(([, binding, memory]) => ({ binding: Number(binding), memory }));
      const fresh = made(name, called, does, memories, part);
      if (!of.shaders[at] || of.shaders[at].broken) of.shaders[at] = fresh;
      of.coming[at] = fresh;
      fresh.taken.then((taken) => {
        const was = of.shaders[at];
        if (taken === false) {
          fresh.broken = true;
          state.refused++;
          console.error(`ggg: the shader ${called} of ${name} is `
                        + (was === fresh ? 'not used' : 'kept as it was'));
        } else if (taken && of.coming[at] === fresh && was !== fresh) {
          // unless another text came for it since
          if (was.computes && fresh.computes) {
            fresh.with = was.with;
            fresh.grid = was.grid;
          }
          of.shaders[at] = fresh;
        }
      });
    }
  }

  // Returns the memories that a shader of a layer goes to, each where
  // the shader has it bound: a buffer of the host's or of the module's,
  // by its name.
  function bound(of, by) {
    by.bindGroup ??= device.createBindGroup({
      layout: by.pipeline.getBindGroupLayout(0),
      entries: by.memories.map(({ binding, memory }) => {
        // a run's four numbers and its grid's size are the shader's own
        const buffer = by.computes && memory === 'with' ? by.with
          : by.computes && memory === 'grid' ? by.grid
            : of.memories[memory];
        if (!buffer) {
          throw new Error(`a shader asks for the memory ${memory}, `
                          + 'which nothing has given it');
        }
        return { binding, resource: { buffer } };
      }),
    });
    return by.bindGroup;
  }

  // What a module does with buffers of its own on the GPU, and with its
  // shaders that compute, in a layer (ggg/gpu.schwa). A buffer's number
  // is the module's to choose.
  const gpuOf = (name) => {
    const of = layer(name);
    const unbound = () => {
      for (const s of of.shaders) if (s) s.bindGroup = null;
    };
    return {
      buffer(id, words) {
        of.buffers.set(id, device.createBuffer({
          size: Math.max(4, words * 4),
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
            | GPUBufferUsage.COPY_SRC,
        }));
      },
      // `words` is the words to write, as bytes of their own
      write(id, at, words) {
        const to = of.buffers.get(id);
        if (to) device.queue.writeBuffer(to, at * 4, words);
      },
      free(id) {
        const gone = of.buffers.get(id);
        if (!gone) return;
        for (const [memory, buffer] of Object.entries(of.memories)) {
          if (buffer === gone) of.memories[memory] = null;
        }
        gone.destroy();
        of.buffers.delete(id);
        unbound();
      },
      bind(memory, id) {
        of.memories[memory] = of.buffers.get(id) ?? null;
        unbound();
      },
      // with the frame that is being drawn, once the first `after` of
      // its records are: `count` rectangles, by a shader that draws
      draw(by, count, after) {
        of.asked.push({ by, count, after });
      },
      // runs at once, and so ahead of the frame that is being drawn
      compute(by, across, down, numbers) {
        const s = of.shaders[by];
        if (!s?.computes) throw new Error(`no shader ${by} computes`);
        if (s.broken) return;
        s.with ??= device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        s.grid ??= device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(s.with, 0, new Float32Array(numbers));
        device.queue.writeBuffer(s.grid, 0, new Uint32Array([across, down]));
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(s.pipeline);
        pass.setBindGroup(0, bound(of, s));
        // in groups of eight cells by eight, as the shader is written
        pass.dispatchWorkgroups(Math.max(1, Math.ceil(across / 8)),
                                Math.max(1, Math.ceil(down / 8)));
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
    };
  };

  // Draws a frame: its layers, the first under the rest, over a screen
  // cleared to a color. A layer is
  //   { name, shader, bytes, recordsAt, count, extrasAt, words, drawn,
  //     view }
  // `shader` is the number of the shader that its records are drawn by;
  // `bytes` holds `count` records at `recordsAt` and `words` words of
  // extras at `extrasAt`, and a layer that is as it was last drawn has
  // none of the four; `drawn` is the rows of its glyph atlas that are
  // new, or nothing; `view` is the part of the screen that it is drawn
  // in, as [x, y, w, h] in device pixels, or nothing for the whole of
  // it.
  function draw(frame, clear) {
    const channel = (shift) => ((clear >>> shift) & 255) / 255;
    const target = frameTarget();
    // a frame that nobody will see, where frames are only read back and
    // nobody is reading, is not drawn: its layers are kept as they come,
    // for the next that is
    const seen = !options.headless || reader;
    const encoder = seen && device.createCommandEncoder();
    const pass = seen && encoder.beginRenderPass({
      colorAttachments: [{
        view: target.createView(),
        clearValue: {
          r: channel(16), g: channel(8), b: channel(0), a: channel(24),
        },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    let count = 0;
    for (const f of frame) {
      const of = layer(f.name);
      const has = of.memories;
      if (f.drawn) {
        device.queue.writeBuffer(has.atlas, f.drawn.from * ATLAS_SIZE,
                                 f.drawn.coverage);
      }
      if (f.bytes) {
        has.records = grown(of, has.records, f.count * RECORD_BYTES);
        has.extras = grown(of, has.extras, f.words * 4);
        if (f.count) {
          device.queue.writeBuffer(has.records, 0, f.bytes, f.recordsAt,
                                   f.count * RECORD_BYTES);
        }
        if (f.words) {
          device.queue.writeBuffer(has.extras, 0, f.bytes, f.extrasAt,
                                   f.words * 4);
        }
        of.count = f.count;
        of.shader = f.shader ?? 0;
        of.drawing = of.asked;
        of.asked = [];
      }
      const by = of.shaders[of.shader];
      if (!by || by.computes || by.broken || !has.records) continue;
      // its part of the screen, kept within the screen
      const within = (at, most) => Math.max(0, Math.min(most, Math.round(at)));
      const x = f.view ? within(f.view[0], target.width) : 0;
      const y = f.view ? within(f.view[1], target.height) : 0;
      const w = f.view ? within(f.view[2], target.width - x) : target.width;
      const h = f.view ? within(f.view[3], target.height - y) : target.height;
      if (w < 1 || h < 1) continue;
      // the shader is told the part's size as its screen's, and where
      // the part's corner is: a pixel's place comes to it from the
      // corner of all that is drawn on
      device.queue.writeBuffer(has.screen, 0, new Float32Array([w, h, x, y]));
      count += of.count;
      if (!seen) continue;
      pass.setViewport(x, y, w, h, 0, 1);
      pass.setScissorRect(x, y, w, h);
      // the records in order, and between them what the module draws
      // by shaders of its own, each where it was asked
      const records = (from, to) => {
        if (to <= from) return;
        pass.setPipeline(by.pipeline);
        pass.setBindGroup(0, bound(of, by));
        pass.draw(6, to - from, 0, from);
      };
      let from = 0;
      for (const d of of.drawing) {
        const to = Math.max(from, Math.min(d.after, of.count));
        records(from, to);
        from = to;
        const own = of.shaders[d.by];
        if (!own || own.computes || own.broken || d.count < 1) continue;
        pass.setPipeline(own.pipeline);
        pass.setBindGroup(0, bound(of, own));
        pass.draw(6, d.count);
      }
      records(from, of.count);
    }
    state.frames++;
    state.records = count;
    if (!seen) return;
    pass.end();
    const reading = reader && readBack(encoder, target);
    device.queue.submit([encoder.finish()]);
    reading?.();
  }

  // Copies the frame on `target` to a buffer as part of the frame's
  // commands, and returns what to call once they are submitted: it hands
  // the pixels to whoever asked.
  function readBack(encoder, target) {
    const done = reader;
    reader = null;
    const { width, height } = target;
    const stride = Math.ceil(width * 4 / 256) * 256;
    const buffer = device.createBuffer({
      size: stride * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    encoder.copyTextureToBuffer(
      { texture: target }, { buffer, bytesPerRow: stride }, [width, height]);
    return async () => {
      await buffer.mapAsync(GPUMapMode.READ);
      const rows = new Uint8Array(buffer.getMappedRange());
      const data = new Uint8ClampedArray(width * height * 4);
      const bgra = format.startsWith('bgra');
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const from = y * stride + 4 * x, to = 4 * (y * width + x);
          data[to] = rows[from + (bgra ? 2 : 0)];
          data[to + 1] = rows[from + 1];
          data[to + 2] = rows[from + (bgra ? 0 : 2)];
          data[to + 3] = rows[from + 3];
        }
      }
      buffer.destroy();
      done({ width, height, data });
    };
  }

  // ---- the module

  const module = await WebAssembly.compileStreaming(fetch(url));
  // a module that asks to be given its memory says the memory's pages
  // in a section named "memory": at first and at most, if its threads
  // share the memory, or only at first
  const [wanted] = WebAssembly.Module.customSections(module, 'memory');
  if (wanted) {
    const [initial, maximum] =
      new TextDecoder().decode(wanted).split(' ').map(Number);
    if (maximum !== undefined && !globalThis.crossOriginIsolated) {
      throw Object.assign(
        new Error('it runs threads, and this page is not isolated from '
                  + 'other sites, as a page that shares memory must be.'),
        { needsIsolation: true });
    }
    memory = new WebAssembly.Memory(
      maximum === undefined ? { initial }
        : { initial, maximum, shared: true });
  }
  // The app has stopped: nothing of it is called from here on.
  function stop(reason) {
    if (state.stopped) return;
    state.stopped = reason;
    console.error(`ggg: the app stopped: ${reason}`);
    options.stopped?.(reason);
  }
  // what a copy takes, as the app last said
  let offered = '';

  // the module's shader, in the language that this host's GPU takes
  const [shaded] = WebAssembly.Module.customSections(module, 'wgsl');
  if (shaded) shader('app', new TextDecoder().decode(shaded));
  else if (WebAssembly.Module.imports(module)
    .some((i) => i.module === 'gpu' && i.name === 'submit')) {
    throw new Error('it draws, and has no shader in WGSL, which this '
                    + 'host takes: it was built for another host, or for '
                    + 'none.');
  }

  // The app is what this thread calls of the module, wherever it runs:
  // resize, init, frame, pointer, key, wheel, and paste with a text.
  const [interruptible] =
    WebAssembly.Module.customSections(module, 'interruptible');
  const app = interruptible ? await apart() : await here();

  // The module in this thread.
  async function here() {
    // Calls a function of the app's, unless the app has stopped; and if
    // it stops here, says so.
    function call(f, ...args) {
      if (state.stopped) return;
      try {
        f(...args);
      } catch (e) {
        stop(why(e));
      }
    }
    const glyphs = fonts(string, () => memory);
    let buffers = 0;                    // on the GPU, made so far
    const groups = {
      ...threadGroups(module, () => memory, stop, () => clock),
      gpu: {
        shading: () => SHADING_WGSL,
        submit: (by, recordsAt, count, extrasAt, words, clear) => draw([{
          name: 'app', shader: by, bytes: memory.buffer, recordsAt, count,
          extrasAt, words, drawn: glyphs.drawn(),
        }], clear),
        buffer(words) {
          gpuOf('app').buffer(++buffers, words);
          return buffers;
        },
        write: (id, at, from, words) => gpuOf('app').write(
          id, at, new Uint8Array(memory.buffer, from, words * 4)),
        free: (id) => gpuOf('app').free(id),
        bind: (name, id) => gpuOf('app').bind(string(name), id),
        compute: (by, across, down, a, b, c, d) =>
          gpuOf('app').compute(by, across, down, [a, b, c, d]),
        draw: (by, count, after) => gpuOf('app').draw(by, count, after),
      },
      font: { load: glyphs.load, reset: glyphs.reset },
      clip: { offer: (s) => { offered = string(s); } },
    };
    // the page goes to another app, as it is otherwise
    groups.host.open = (name) => {
      const query = new URLSearchParams(location.search);
      query.set('app', string(name));
      location.search = query.toString();
    };
    const instance = await WebAssembly.instantiate(
      module, importsOf(module, groups, memory));
    const made = instance.exports;
    memory = made.memory;
    state.exports = made;
    // a browser's first thread may not sleep
    made['no-sleeping']?.();
    return {
      // an app that stops before it has begun is the page's to say, as
      // one that can't be loaded is: boot throws
      resize: (...size) => (state.frames ? call(made.resize, ...size)
                            : made.resize(...size)),
      init: () => made.init(),
      frame: (t) => call(made.frame, t),
      pointer: (...what) => call(made.pointer, ...what),
      key: (key, held) => call(made.key, key, held),
      wheel: (dx, dy) => call(made.wheel, dx, dy),
      paste(text) {
        const bytes = new TextEncoder().encode(text);
        call(() => {
          // the room first: the module's memory may grow to give it,
          // and its bytes are then another buffer than they were
          const at = made.room(bytes.length);
          new Uint8Array(memory.buffer, at, bytes.length).set(bytes);
          made.paste();
        });
      },
    };
  }

  // The module in a thread of its own (ggg-app.js), which is sent what
  // happens and sends back the frames to draw. It is at one frame at a
  // time: while it is long at something, the frames it wasn't asked for
  // are not owed. A word that it names is raised with all that it is
  // sent: the word that what it runs looks at, to see that there is
  // something to turn to (ggg/host.schwa).
  async function apart() {
    const worker = new Worker(new URL('./ggg-app.js', import.meta.url),
                              { type: 'module' });
    const words = [];
    let stops = false;                  // a key stops what runs, from here
    let asked = false;                  // a frame is asked for
    let framed = null;                  // who waits for it to be drawn
    const raise = () => {
      for (const word of words) Atomics.or(word, 0, 2);
    };
    const send = (what) => {
      raise();
      worker.postMessage(what);
    };
    const answered = () => {
      asked = false;
      framed?.();
      framed = null;
    };
    const begun = new Promise((yes, no) => {
      worker.onerror = (e) => no(new Error(e.message));
      worker.onmessage = ({ data }) => {
        if (data.shader) shader(data.layer, data.shader);
        else if (data.gpu) {
          // what the module does with its buffers and its shaders that
          // compute, in the order it did
          try {
            gpuOf(data.gpu.layer)[data.gpu.op](...data.gpu.args);
          } catch (e) {
            console.error(`ggg: ${e.message}`);
          }
        }
        else if (data.frame) {
          draw(data.frame.layers, data.frame.clear);
          answered();
        } else if (data.idle) answered();
        else if (data.offer !== undefined) offered = data.offer;
        else if (data.word) {
          words.push(new Int32Array(data.word.buffer, data.word.at, 1));
          stops ||= data.word.stops;
        } else if (data.begun) yes();
        else if (data.failed) no(new Error(data.failed));
        else if (data.stopped) stop(data.stopped);
      };
    });
    worker.postMessage({
      module, memory, stepped: !!options.stepped,
      // where the tree's files are, for a module that reads them
      files: new URL(options.files ?? '..', import.meta.url).href,
    });
    const size = (w, h, scale) => send({ call: 'resize', args: [w, h, scale] });
    return {
      resize: size,
      init: () => { send({ call: 'init', args: [] }); return begun; },
      // Returns once the frame is drawn, to whoever waits for that.
      frame(t) {
        if (state.stopped) return undefined;
        // a frame that is still owed: whatever runs there is to turn
        // to it
        if (asked) {
          raise();
          return undefined;
        }
        asked = true;
        send({ call: 'frame', args: [t] });
        return new Promise((done) => {
          // and is told so again and again until it has
          const again = setInterval(raise, 4);
          framed = () => {
            clearInterval(again);
            done();
          };
        });
      },
      pointer: (...what) => send({ call: 'pointer', args: what }),
      key(key, held) {
        // where what runs can't be made to wait while its app sees to
        // the keys, Escape and Control-G stop it from here: bit 1
        if (stops && (key === 27 || (key === 103 && (held & 10)))) {
          for (const word of words) Atomics.or(word, 0, 1);
        }
        send({ call: 'key', args: [key, held] });
      },
      wheel: (dx, dy) => send({ call: 'wheel', args: [dx, dy] }),
      paste: (text) => send({ paste: text }),
    };
  }

  // The canvas has a device pixel for each pixel of the screen it
  // covers, and the module is told its size in CSS's pixels. Returns
  // what it is told: its width, its height, and the pixels to one of
  // CSS's.
  function sized() {
    const scale = window.devicePixelRatio || 1;
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    return [w, h, canvas.width / w];
  }
  app.resize(...sized());
  await app.init();
  new ResizeObserver(() => app.resize(...sized())).observe(canvas);

  const pointer = (what) => (e) => {
    const box = canvas.getBoundingClientRect();
    app.pointer(what, e.clientX - box.left, e.clientY - box.top, e.button);
  };
  canvas.addEventListener('pointermove', pointer(0));
  canvas.addEventListener('pointerdown', pointer(1));
  canvas.addEventListener('pointerup', pointer(2));
  canvas.addEventListener('wheel', (e) => {
    // a line of the wheel is some sixteen pixels
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    app.wheel(e.deltaX * unit, e.deltaY * unit);
    e.preventDefault();
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    const key = KEYS[e.key] ?? (e.key.length === 1 ? e.key.codePointAt(0) : 0);
    if (!key) return;
    if ((e.ctrlKey || e.metaKey) && !COMMANDS.has(e.key)) {
      // the browser's, but for what the app is told as it goes by: a
      // copy, a cut and a paste come to it another way as well
      if ('cxv'.includes(e.key)) app.key(key, mods(e));
      return;
    }
    if (e.altKey) return;
    app.key(key, mods(e));
    e.preventDefault();
  });
  // a copy or a cut takes what the app last offered; a paste is the
  // app's to put where it will
  const copy = (e) => {
    if (!offered) return;
    e.clipboardData.setData('text/plain', offered);
    e.preventDefault();
  };
  document.addEventListener('copy', copy);
  document.addEventListener('cut', copy);
  document.addEventListener('paste', (e) => {
    const text = e.clipboardData.getData('text/plain');
    if (text) app.paste(text);
    e.preventDefault();
  });

  if (options.stepped) {
    state.step = async (t) => {
      clock = t;
      await app.frame(t);
    };
  } else {
    const frame = (t) => {
      app.frame(t);
      if (!state.stopped) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  // for a test: what the app would be sent
  // a layer given shaders as a module gives them, for a test
  state.shader = shader;
  state.app = app;
  return state;
}
