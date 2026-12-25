// host/node-sdl/window.mjs - a window as a place for a module, under Node:
// what the host in JavaScript (host/js/ggg.js) asks of wherever it
// runs, as three packages give it. `@kmamal/sdl` is SDL: the window,
// its keys and mouse, a sound device, what a copy takes. `@kmamal/gpu`
// is Dawn, the WebGPU that Chrome has: it takes the module's shaders as
// they are, in WGSL, and draws on the window. `@napi-rs/canvas` draws
// the glyphs of a font (browser.mjs) and reads an image file.
//
// A window has one app at a time, and an app may leave for another
// (ggg/host.schwa), as a page goes to another: the window stays, with
// its GPU. Alt and the left arrow goes back to the app before, as it
// does in a browser. F11, or Alt and Enter, has the window fill the
// screen, or not.

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import sdl from '@kmamal/sdl';
import gpu from '@kmamal/gpu';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { endWorkers } from './browser.mjs';
import { soundOf } from './sound.mjs';
import { boot } from '../js/ggg.js';

// what a browser has by these names, of the GPU's
for (const name of ['GPUBufferUsage', 'GPUColorWrite', 'GPUMapMode',
  'GPUShaderStage', 'GPUTextureUsage']) {
  globalThis[name] ??= gpu[name];
}

// This Dawn takes no bytes of a memory that threads share, as a
// browser's does, though it takes an array of them: so it is given one.
const { writeBuffer } = gpu.GPUQueue.prototype;
gpu.GPUQueue.prototype.writeBuffer = function write(to, at, data, ...part) {
  return writeBuffer.call(this, to, at, data instanceof SharedArrayBuffer
    ? new Uint8Array(data) : data, ...part);
};

// The keys that have a code of their own (ggg/shell.schwa), by SDL's
// names for them; any other key that types a character is that
// character.
const KEYS = {
  left: 1, right: 2, up: 3, down: 4, home: 5, end: 6, backspace: 8, tab: 9,
  pageUp: 11, pageDown: 12, return: 13, enter: 13, escape: 27, delete: 127,
};

// What a key went down with, a bit each (ggg/shell.schwa).
const mods = (e) => (e.shift ? 1 : 0) | (e.ctrl ? 2 : 0)
  | (e.alt ? 4 : 0) | (e.super ? 8 : 0);

// A wheel's notch, in the pixels that a browser says one is.
const NOTCH = 100;

// How many of the screen's pixels a desktop has to one of its own
// units, as a browser's page has so many to one of CSS's: 2, where a
// screen of many pixels is set to show things twice as large. An app
// is told its size in those units, and draws as large in a window as
// in a page. SDL counts in them itself on a Mac. On X11 a window is
// counted in pixels, and the desktop says its scale by a resource of
// the screen's, Xft.dpi: 96 is one to one.
function desktopScale() {
  if (sdl.info.drivers.video.current !== 'x11') return 1;
  try {
    const said = execFileSync('xrdb', ['-query'], {
      encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'],
    });
    const dpi = Number(/^Xft\.dpi:\s*([\d.]+)/m.exec(said)?.[1]);
    if (dpi >= 48 && dpi <= 960) return dpi / 96;
  } catch {
    // then the screen's resources are not to be asked
  }
  const asked = Number(process.env.GDK_SCALE);
  return asked >= 1 ? asked : 1;
}

// Opens a window, and returns it as what runs apps:
//   run(name)          leaves the app that the window has, if any, and
//                      runs the module out of `modules`, a directory,
//                      by its name; returns what boot does of it, or
//                      nothing if it can't run here
//   state, sound       the app that the window has, and its sound
//   window             SDL's own
//   close()            closes the window
//   zoom               SDL's units to one of the app's
// `width` and `height` are the window's size in the desktop's units,
// as an app is told it; `scale` is the screen's pixels to one of
// those, the desktop's own if it is not given. `left` is called once
// the window is closed and what it had is let go of. With `hidden`,
// the window is never shown, and with `mute`, nothing is heard: a test
// has both.
export async function opened({
  modules, files, title = 'ggg', width = 960, height = 600, scale,
  hidden = false, mute = false, fullscreen = false, left, args = [],
} = {}) {
  // SDL's units, in which it says a window's size and where the mouse
  // is, to one of the desktop's
  let zoom = scale ?? desktopScale();
  const window = sdl.video.createWindow({
    title, width: Math.round(width * zoom), height: Math.round(height * zoom),
    resizable: true, webgpu: true, visible: !hidden, fullscreen,
  });
  // On a Mac SDL's units are the desktop's already, of which a screen
  // of many pixels has `dense` to one: a scale that was asked for is
  // so many pixels to one of the app's units there too, and not that
  // many times the desktop's.
  const dense = window.pixelWidth / window.width;
  if (scale && dense > 1) {
    zoom = scale / dense;
    window.setSize(Math.round(width * zoom), Math.round(height * zoom));
  }
  // this Dawn makes no view of a texture but with a feature that it
  // keeps among those it calls unsafe: so they are let in, and the
  // host asks for all that the GPU has, that one too (ggg.js)
  const instance = gpu.create(['enable-dawn-features=allow_unsafe_apis']);
  const adapter = await instance.requestAdapter();
  if (!adapter) throw new Error('there is no WebGPU adapter here');
  let device = null;            // one for the window, whichever app it has
  // what puts its frames on the window. Only views of the window's
  // texture are asked of it: the texture itself comes with a hold on
  // the device that it never took, and the device is gone too soon
  let renderer = null;
  let to = null;                // what the app is told by, once it listens
  let state = null;             // the app, as boot returns it
  let sound = null;             // and its sound
  let name = null;              // its name
  const before = [];            // the apps that were left for it
  let closed = false;
  let swapped = false;          // a frame was shown since one was asked
  let last = 0;                 // when the last frame began

  // ---- frames

  // A frame is drawn on a texture of the host's own, and that is put
  // on the window's: the window's own can't be read back, nor copied
  // of, as a test and an app may ask.
  //
  // What the window has to draw on, its surface, is made once, twice
  // as big each way as the largest screen, and never again. This
  // version of the package makes a second surface for a window that
  // has changed size, which a driver may refuse, and then the device
  // is lost. A surface that is not the window's size Dawn puts on the
  // window scaled, each pixel of the window from the two of the
  // surface that are nearest it each way; so the frame is put on the
  // surface scaled the other way, a pixel of the frame for each of the
  // surface's that it covers. While the surface is twice the window or
  // more, those two are the same pixel of the frame, and the frame
  // comes to the window as it was drawn: read back from the screen,
  // it was, at sizes up to the screen's own. A screen so large that
  // twice its size is more than a texture may be has its largest
  // windows a little soft.
  let own = null, shows = null, put = null;
  let vast = null;              // the surface's size, in pixels
  function show() {
    if (closed || !shows) return;
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: renderer.getCurrentTextureView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear', storeOp: 'store',
      }],
    });
    pass.setPipeline(put);
    pass.setBindGroup(0, shows);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
    // the screen is waited for here: the queue of what is heard is
    // filled first
    sound?.fill();
    renderer.swap();
    swapped = true;
  }

  function surface() {
    if (!renderer) {
      // the package makes the surface as big as the window says it is
      const dense = window.pixelWidth / window.width;
      const real = [window._pixelWidth, window._pixelHeight];
      const most = device.limits.maxTextureDimension2D;
      vast = sdl.video.displays.reduce(([w, h], { geometry }) => [
        Math.max(w, Math.ceil(geometry.width * dense)),
        Math.max(h, Math.ceil(geometry.height * dense)),
      ], real).map((size) => Math.min(most, 2 * size));
      [window._pixelWidth, window._pixelHeight] = vast;
      renderer = gpu.renderGPUDeviceToWindow({ device, window });
      [window._pixelWidth, window._pixelHeight] = real;
    }
    const format = renderer.getPreferredFormat();
    if (!put) {
      const module = device.createShaderModule({ code: `
        @group(0) @binding(0) var frame: texture_2d<f32>;
        @vertex fn vs(@builtin(vertex_index) k: u32)
          -> @builtin(position) vec4f {
          return vec4f(f32((k << 1u) & 2u) * 2.0 - 1.0,
                       f32(k & 2u) * 2.0 - 1.0, 0.0, 1.0);
        }
        @fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
          let size = textureDimensions(frame);
          let its = vec2u(at.xy * vec2f(size)
                          / vec2f(${vast[0]}.0, ${vast[1]}.0));
          return vec4f(textureLoad(frame, min(its, size - 1u), 0).rgb, 1.0);
        }` });
      put = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
      });
    }
    return {
      format,
      texture() {
        const w = window.pixelWidth, h = window.pixelHeight;
        if (own?.width !== w || own?.height !== h) {
          own?.destroy();
          own = device.createTexture({
            size: [w, h], format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT
              | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
          });
          shows = device.createBindGroup({
            layout: put.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: own.createView() }],
          });
        }
        return own;
      },
      shown: show,
    };
  }

  // A frame that was shown waited for the screen, and the next is due
  // at once. One that drew nothing, or that nothing held back, as of a
  // window that isn't seen, waits here: a sixtieth of a second.
  function frame(f) {
    if (closed) return;
    const since = performance.now() - last;
    const go = () => {
      last = performance.now();
      f(last);
    };
    if (swapped && since >= 3) setImmediate(go);
    else setTimeout(go, Math.max(1, 16 - since));
    swapped = false;
  }

  // ---- what an app is given

  const place = () => ({
    gpu: {
      wgslLanguageFeatures: instance.wgslLanguageFeatures,
      requestAdapter: async () => ({
        features: adapter.features, limits: adapter.limits,
        requestDevice: async (wanted) =>
          (device ??= await adapter.requestDevice(wanted)),
      }),
    },
    surface,
    // this package asks the GPU for its answers ten times a second, so
    // when the GPU had done a frame is not known to a frame's length
    late: true,
    // in the desktop's units, and the screen's pixels to one of them
    size() {
      const w = Math.max(1, Math.round(window.width / zoom));
      const h = Math.max(1, Math.round(window.height / zoom));
      return [w, h, window.pixelWidth / w];
    },
    frame,
    listen(told) { to = told; },
    // this host can't hold the pointer for an app: it says so, and
    // the pointer is shown
    cursor(how) {
      sdl.mouse.showCursor(how !== 0);
      if (how === 2) setImmediate(() => to?.pointer(3, 0, 0, -1));
    },
    // once the app has returned from where it asked
    open(next) {
      before.push(name);
      setImmediate(() => run(next));
    },
    // a window is heard from the start, with no key asked for first
    sound(bytes, hooks) {
      sound = soundOf(sdl, bytes, { ...hooks, mute });
      sound.wake();
      return sound;
    },
    async picture(url) {
      const image = await loadImage(await readFile(url));
      const { width, height } = image;
      const pen = createCanvas(width, height).getContext('2d');
      pen.drawImage(image, 0, 0);
      const { data } = pen.getImageData(0, 0, width, height);
      for (let k = 0; k < data.length; k += 4) {
        const alpha = data[k + 3] / 255;
        for (let c = k; c < k + 3; c++) data[c] = Math.round(data[c] * alpha);
      }
      return {
        width, height,
        onto: (on, texture) => on.queue.writeTexture(
          { texture }, data, { bytesPerRow: width * 4 }, [width, height]),
      };
    },
  });

  // Leaves the app that the window has: no more of it is called, and
  // its threads and its sound are ended.
  let ended = Promise.resolve();        // once its threads have
  function leave() {
    state?.end();
    state = null;
    sound?.end();
    sound = null;
    ended = endWorkers();
    to = null;
    down.clear();
    typing = null;
    sdl.mouse.showCursor(true);
  }

  async function run(next) {
    leave();
    name = next;
    window.setTitle(next);
    try {
      const bytes = await readFile(new URL(`${next}.wasm`, modules));
      const made = await boot(place(), bytes, {
        files, args,
        // an app that stops as it runs is said to have, where a window
        // has room to say it
        stopped: (reason) => window.setTitle(`${next} stopped: ${reason}`),
      });
      if (closed || name !== next) made.end();
      else state = made;
      return state;
    } catch (e) {
      console.error(`ggg: ${next} can't run here: ${e.message}`);
      window.setTitle(`${next} can't run here: ${e.message}`);
      return null;
    }
  }

  // ---- what happens

  window.on('resize', () => to?.resized());
  // a window that was covered is shown what it had
  window.on('expose', show);
  window.on('minimize', () => to?.hidden(true));
  window.on('restore', () => to?.hidden(false));
  // The window is closed: what keeps Node from ending is let go of,
  // the threads first and then the GPU, and Node ends by itself. Told
  // to exit while Dawn has a device, it now and then stops on the way
  // out, at a heap that is broken.
  window.on('close', async () => {
    closed = true;
    leave();
    await ended;
    device?.destroy();
    gpu.destroy(instance);
    left?.();
  });

  const BUTTONS = {
    [sdl.mouse.BUTTON.LEFT]: 0, [sdl.mouse.BUTTON.MIDDLE]: 1,
    [sdl.mouse.BUTTON.RIGHT]: 2,
  };
  let held = 0;                 // the buttons that are down
  // A button that went down on the app comes up to it, wherever the
  // pointer is by then, where the screen lets a window have that.
  const capture = (on) => {
    try {
      sdl.mouse.capture(on);
    } catch {
      // then it comes up to whatever it is over
    }
  };
  // the pointer is told where it is in the desktop's units; and each
  // thing that happens with when it was seen here, which SDL's package
  // doesn't say (ggg.js times what happens from then)
  const pointer = (what, e, button) =>
    to?.pointer(what, e.x / zoom, e.y / zoom, button, performance.now());
  window.on('mouseMove', (e) => pointer(0, e, -1));
  window.on('mouseButtonDown', (e) => {
    to?.woke();
    if (held++ === 0) capture(true);
    pointer(1, e, BUTTONS[e.button] ?? e.button - 1);
  });
  window.on('mouseButtonUp', (e) => {
    pointer(2, e, BUTTONS[e.button] ?? e.button - 1);
    held = Math.max(0, held - 1);
    if (held === 0) capture(false);
  });
  window.on('mouseWheel', (e) => {
    // SDL counts up and away as more, and a browser down and toward
    const way = e.flipped ? -1 : 1;
    to?.wheel(e.dx * NOTCH * way, -e.dy * NOTCH * way, performance.now());
  });

  // A key is told as a browser tells it: by its own code, if it has
  // one, or as the character that it types, which SDL says after the
  // key, as text. A key that the app was told of as down is told as up
  // by the same code: when it comes up, and when the window is left.
  const down = new Map();       // by the key's place on the keyboard
  let typing = null;            // a key whose text is yet to come
  const press = (e, code, when) => {
    down.set(e.scancode, code);
    to?.key(code, mods(e), when, e.repeat);
  };
  // the text never came: the key is told by the character it is named
  // for
  const untyped = () => {
    if (!typing) return;
    const { e, char, when } = typing;
    typing = null;
    press(e, (e.shift ? char.toUpperCase() : char).codePointAt(0), when);
  };
  const fills = () => window.setFullscreen(!window.fullscreen);
  window.on('keyDown', (e) => {
    const when = performance.now();
    to?.woke();
    untyped();
    if (e.alt) {
      // not the app's, as in a browser
      if (e.key === 'left' && !e.repeat && before.length) run(before.pop());
      if (e.key === 'return' && !e.repeat) fills();
      return;
    }
    if (e.key === 'f11') {
      if (!e.repeat) fills();
      return;
    }
    const commanded = e.ctrl || e.super;
    const char = e.key === 'space' ? ' '
      : e.key && [...e.key].length === 1 ? e.key : null;
    if (char && !commanded) {
      typing = { e, char, when };
      setTimeout(untyped, 30);
      return;
    }
    const code = KEYS[e.key] ?? char?.codePointAt(0);
    if (!code) return;
    press(e, code, when);
    // a copy or a cut takes what the app last offered; a paste is the
    // app's to put where it will
    if (commanded && (char === 'c' || char === 'x')) {
      const offered = to?.offered();
      if (offered) sdl.clipboard.setText(offered);
    }
    if (commanded && char === 'v') {
      const text = sdl.clipboard.text;
      if (text) to?.paste(text, when);
    }
  });
  window.on('textInput', ({ text }) => {
    const from = typing;
    typing = null;
    for (const c of text) {
      if (from) press(from.e, c.codePointAt(0), from.when);
      else to?.key(c.codePointAt(0), 0, performance.now());
    }
  });
  window.on('keyUp', (e) => {
    if (typing?.e.scancode === e.scancode) untyped();
    const code = down.get(e.scancode);
    if (code === undefined) return;
    down.delete(e.scancode);
    to?.keyUp(code, mods(e), performance.now());
  });
  window.on('blur', () => {
    typing = null;
    for (const code of down.values()) to?.keyUp(code, 0);
    down.clear();
  });

  return {
    window, run, zoom,
    // Closes the window, as whoever is at it does; Node ends once
    // nothing else keeps it.
    close: () => window.destroy(),
    get state() { return state; },
    get sound() { return sound; },
  };
}
