// host/ggg.js - the browser's host for a module of the stack: all of ggg
// that isn't WebAssembly. It gives the module what ggg/host.schwa names (a
// log, the time, threads, the GPU, fonts) and calls what ggg/shell.schwa
// exports (resize, init, frame, pointer, key). It knows what a record is
// only as far as the vertex layout below; what records mean is the
// shader's business, and the shader comes from the module.

import { importsOf, stringAt, threadGroups, why } from './ggg-thread.js';

const RECORD_BYTES = 32;
const ATLAS_SIZE = 2048;
const GLYPH_FIRST = 32;
const GLYPH_COUNT = 95;

// The keys that have a code of their own (ggg/shell.schwa); any other key
// that types one character is that character.
const KEYS = {
  ArrowLeft: 1, ArrowRight: 2, ArrowUp: 3, ArrowDown: 4,
  Enter: 13, Escape: 27, ' ': 32,
};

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

  let memory;                   // the module's
  let reader = null;            // who waits for the next frame's pixels
  const state = {
    exports: null, frames: 0, records: 0,
    stopped: null,              // why the app stopped, if it has
    // Returns the next frame as { width, height, data }, data being its
    // pixels as RGBA bytes, row after row: what the GPU drew, for a test
    // or a picture.
    read: () => new Promise((done) => { reader = done; }),
  };

  // A string in the module's memory: its length, then its UTF-8.
  const string = (at) => stringAt(memory, at);

  // ---- the GPU

  const uniforms = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const atlas = device.createTexture({
    size: [ATLAS_SIZE, ATLAS_SIZE],
    format: 'r8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  let pipeline, bindGroup;
  let records = null, extras = null;    // GPU buffers, grown as needed

  // Returns a buffer of at least `bytes`: `buffer` if it is big enough.
  function grown(buffer, bytes, usage) {
    if (buffer && buffer.size >= bytes) return buffer;
    buffer?.destroy();
    bindGroup = null;
    let size = 4096;
    while (size < bytes) size *= 2;
    return device.createBuffer({
      size, usage: usage | GPUBufferUsage.COPY_DST,
    });
  }

  const blend = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };

  function shader(source) {
    const module = device.createShaderModule({ code: string(source) });
    module.getCompilationInfo().then((info) => {
      for (const m of info.messages) {
        console[m.type === 'error' ? 'error' : 'warn'](
          `gfx.wgsl:${m.lineNum}:${m.linePos}: ${m.message}`);
      }
    });
    pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [{
          arrayStride: RECORD_BYTES,
          stepMode: 'instance',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'uint32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32x4' },
            { shaderLocation: 2, offset: 24, format: 'float32x2' },
          ],
        }],
      },
      fragment: {
        module,
        entryPoint: 'fs',
        // colors are premultiplied
        targets: [{ format, blend: { color: blend, alpha: blend } }],
      },
      primitive: { topology: 'triangle-list' },
    });
    bindGroup = null;
  }

  function submit(recordsAt, count, extrasAt, words, clear) {
    if (!pipeline) return;
    flushAtlas();
    records = grown(records, count * RECORD_BYTES, GPUBufferUsage.VERTEX);
    extras = grown(extras, words * 4, GPUBufferUsage.STORAGE);
    if (count) {
      device.queue.writeBuffer(records, 0, memory.buffer, recordsAt,
                               count * RECORD_BYTES);
    }
    if (words) {
      device.queue.writeBuffer(extras, 0, memory.buffer, extrasAt,
                               words * 4);
    }
    device.queue.writeBuffer(
      uniforms, 0, new Float32Array([canvas.width, canvas.height, 0, 0]));
    bindGroup ??= device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniforms } },
        { binding: 1, resource: { buffer: extras } },
        { binding: 2, resource: atlas.createView() },
      ],
    });
    const channel = (shift) => ((clear >>> shift) & 255) / 255;
    const target = frameTarget();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: target.createView(),
        clearValue: {
          r: channel(16), g: channel(8), b: channel(0), a: channel(24),
        },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.setVertexBuffer(0, records);
    pass.draw(6, count);
    pass.end();
    const reading = reader && readBack(encoder, target);
    device.queue.submit([encoder.finish()]);
    reading?.();
    state.frames++;
    state.records = count;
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

  // ---- fonts
  // The atlas is drawn on a 2D canvas, white on clear, in rows, and its
  // coverage goes up to the GPU before the next frame is drawn.

  const sheet = new OffscreenCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const pen = sheet.getContext('2d', { willReadFrequently: true });
  let rowX = 0, rowY = 0, rowHeight = 0;
  let dirtyFrom = ATLAS_SIZE, dirtyTo = 0;

  function fontReset() {
    pen.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    rowX = rowY = rowHeight = 0;
    dirtyFrom = 0;
    dirtyTo = ATLAS_SIZE;
  }

  // Writes at `out` the font's ascent and descent, then for each glyph
  // its box in the atlas (u v w h), where the box's left edge is from
  // the pen, how far its top is above the baseline, and its advance.
  function fontLoad(family, px, weight, out) {
    pen.font = `${weight} ${px}px ${string(family)}`;
    pen.textBaseline = 'alphabetic';
    pen.fillStyle = '#fff';
    const line = pen.measureText('Mg');
    const table = new Float32Array(2 + 7 * GLYPH_COUNT);
    table[0] = line.fontBoundingBoxAscent;
    table[1] = line.fontBoundingBoxDescent;
    for (let i = 0; i < GLYPH_COUNT; i++) {
      const char = String.fromCharCode(GLYPH_FIRST + i);
      const m = pen.measureText(char);
      // a pixel to spare on each side, for what antialiasing spills
      const left = Math.ceil(m.actualBoundingBoxLeft) + 1;
      const top = Math.ceil(m.actualBoundingBoxAscent) + 1;
      const w = left + Math.ceil(m.actualBoundingBoxRight) + 1;
      const h = top + Math.ceil(m.actualBoundingBoxDescent) + 1;
      const inked = m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0
        && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0;
      const row = 2 + 7 * i;
      table[row + 6] = m.width;
      if (!inked) continue;
      if (rowX + w > ATLAS_SIZE) {
        rowX = 0;
        rowY += rowHeight;
        rowHeight = 0;
      }
      if (rowY + h > ATLAS_SIZE) {
        console.warn('ggg: the glyph atlas is full');
        break;
      }
      pen.fillText(char, rowX + left, rowY + top);
      table.set([rowX, rowY, w, h, -left, top], row);
      dirtyFrom = Math.min(dirtyFrom, rowY);
      dirtyTo = Math.max(dirtyTo, rowY + h);
      rowX += w;
      rowHeight = Math.max(rowHeight, h);
    }
    new Float32Array(memory.buffer, out, table.length).set(table);
  }

  function flushAtlas() {
    if (dirtyTo <= dirtyFrom) return;
    const rows = dirtyTo - dirtyFrom;
    const rgba = pen.getImageData(0, dirtyFrom, ATLAS_SIZE, rows).data;
    const coverage = new Uint8Array(ATLAS_SIZE * rows);
    for (let i = 0; i < coverage.length; i++) coverage[i] = rgba[4 * i + 3];
    device.queue.writeTexture(
      { texture: atlas, origin: [0, dirtyFrom] }, coverage,
      { bytesPerRow: ATLAS_SIZE }, [ATLAS_SIZE, rows]);
    dirtyFrom = ATLAS_SIZE;
    dirtyTo = 0;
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
  const groups = {
    ...threadGroups(module, () => memory, stop),
    gpu: { shader, submit },
    font: { load: fontLoad, reset: fontReset },
  };
  // the page goes to another app, as it is otherwise
  groups.host.open = (name) => {
    const query = new URLSearchParams(location.search);
    query.set('app', string(name));
    location.search = query.toString();
  };
  const instance =
    await WebAssembly.instantiate(module, importsOf(module, groups, memory));
  const app = instance.exports;
  memory = app.memory;
  state.exports = app;
  // a browser's first thread may not sleep
  app['no-sleeping']?.();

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
  // an app that stops before it has begun is the page's to say, as one
  // that can't be loaded is: boot throws
  app.resize(...sized());
  app.init();
  new ResizeObserver(() => call(app.resize, ...sized())).observe(canvas);

  const pointer = (what) => (e) => {
    const box = canvas.getBoundingClientRect();
    call(app.pointer, what, e.clientX - box.left, e.clientY - box.top,
         e.button);
  };
  canvas.addEventListener('pointermove', pointer(0));
  canvas.addEventListener('pointerdown', pointer(1));
  canvas.addEventListener('pointerup', pointer(2));
  window.addEventListener('keydown', (e) => {
    const key = KEYS[e.key] ?? (e.key.length === 1 ? e.key.codePointAt(0) : 0);
    if (!key || e.ctrlKey || e.metaKey || e.altKey) return;
    call(app.key, key);
    e.preventDefault();
  });

  function frame(t) {
    call(app.frame, t);
    if (!state.stopped) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return state;
}
