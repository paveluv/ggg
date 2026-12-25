// host/js/ggg.js - the host in JavaScript for a module of the stack: all
// of ggg that isn't WebAssembly, wherever JavaScript and WebGPU are. It
// gives the module what ggg/host.schwa names (a log, the time, threads,
// the GPU, fonts) and calls what ggg/shell.schwa exports (resize, init,
// frame, pointer, key, key-up, wheel, paste). It knows a record only as
// 32 bytes; what records mean is a shader's business, and the shaders
// come with the module: functions of the module's own, which its
// compiler wrote for a GPU that takes WGSL, as this one does, in a
// section named "wgsl". A module that draws and has no such section was
// built for another host, and is turned away.
//
// Where it runs is a place: a browser's page (host/web/page.js), or a
// window under Node (host/node-sdl/window.mjs). A place has what this
// file has no one way to: something to draw frames on, a size, the
// keys and the pointer, a sound device, when the next frame is due.
// What a place is asked is said at boot, below.
//
// A shader is handed what it reads as memories of its host's, each by a
// name, and says ahead of its text which it goes to. This host has four
// for a shader that draws a frame's records (ggg/gfx.schwa): "records"
// and "extras", as the module wrote them; "screen", the size of the
// part of the screen that is drawn in and then its corner, four floats;
// and "atlas", the glyphs, a byte of cover for each pixel.
//
// A module runs in this thread, the place's, unless it is interruptible
// (it has a section that says so): that one runs in a thread of its
// own (ggg-app.js), where it can be stopped, and can be long at a thing
// while the place goes on. This thread then has the GPU and the keys:
// it draws the frames that the other sends, and sends it what happens.
//
// A module that is heard has a second instance of itself, its sound
// side, which the place makes where its sound device is. This thread
// sends that one what the module says is to be heard.

import { importsOf, raiseStop, stringAt, threadGroups, why }
  from './ggg-thread.js';
import { args as argsOf, files as filesOf } from './ggg-file.js';
import { Net, netGroups } from './ggg-net.js';
import { ATLAS_SIZE, fonts } from './ggg-font.js';
import { boardWrite } from './ggg-watch.js';

const RECORD_BYTES = 32;

// What a frame's shader is handed by its host, by these names.
const FRAME_MEMORIES = new Set(['screen', 'atlas', 'records', 'extras']);

// The language that this host's GPU takes a shader in, as a module that
// has a compiler in it is told (ggg/host.schwa): WGSL.
export const SHADING_WGSL = 1;

// Runs a module at a place: `from` is the module's URL, or its bytes.
// Returns what a page or a test may want of it: the module's exports,
// a count of the frames drawn, and a way to read a frame back.
//
// What a place is asked:
//   gpu                the GPU, as a browser's navigator.gpu is
//   surface(device, usage)
//                      what frames are drawn on, of a device and for
//                      those uses of a texture: its `format`,
//                      `texture()` for the next frame, and `shown()`,
//                      if a frame that was drawn is yet to be put on
//                      the screen
//   late               true where the GPU's answers come late, not as
//                      they are ready: no frame is timed there
//   size()             what the app is told of its size: across, down,
//                      and the screen's pixels to one of those; what
//                      frames are drawn on is at least that size (a
//                      place may give a bigger surface, so as not to
//                      make it anew with every change of size), and a
//                      frame is drawn in its top left corner
//   frame(f)           calls f once, with the time, when the next frame
//                      is due
//   listen(to)         has what happens told from here on: to.resized();
//                      to.pointer(what, x, y, button); to.key(code,
//                      held, when, again) and to.keyUp, the keys by
//                      their codes (ggg/shell.schwa), and whether one
//                      is held down and repeats; to.wheel(dx, dy), in pixels;
//                      to.paste(text); to.woke(), when a key or a
//                      button goes down; to.hidden(is), when the place
//                      is no longer seen, or is again. And asks
//                      to.offered() for what a copy takes
//   cursor(how)        shows the pointer over the app (1), hides it
//                      (0), or holds it for the app (2): unseen, and
//                      told on past the app's edge by how far the mouse
//                      went; to.pointer(3, x, y, -1) says that it is
//                      held no longer, or can't be
//   offered(text)      what a copy would take now, for a place that
//                      can't ask to.offered(); if it has this
//   windows(what)      what a desktop has done with the windows of its
//                      apps (ggg/windows.schwa); if it has any
//   face(number, device, format, usage)
//                      the canvas that a desktop draws one of its own
//                      pictures on (ggg/faces.schwa), or null if there
//                      is none yet: its `width` and `height`, `era`,
//                      another number whenever what was drawn on it is
//                      gone, and `texture()`; if it has any
//   open(name)         leaves for another app
//   sound(bytes, { stopped, log, why })
//                      the sound side of a module that is heard, made
//                      of its bytes: say(records), wake(), hide(is);
//                      `why` says why it stopped, of an error. Or of a
//                      session, with bytes null: the place makes it of
//                      the session's pieces itself
//   picture(url)       an image file: its width and height, and
//                      onto(device, texture), which puts its pixels on
//                      a texture of that size, premultiplied
//
// With options.headless, frames are drawn on a texture of the place's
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
//
// With options.session, what runs is no module but a session of a tree
// of them, whose pieces come a statement at a time (ggg-window.js), and
// `from` is nothing. options.session(host) is called once, and returns
// the app as this thread calls it, as here() below does a module's, and
// read(id, at, bytes) and timed({ by, ms }) besides. It makes each piece
// with host.imports(piece, memory, kept), the groups that this host has
// for a module with the pieces' own in them; host.shader(text) gives
// it shaders that are new or another.
export async function boot(place, from, options = {}) {
  // A session's code can be made to wait, where the engine lets it (as
  // ggg-session.js calls it): so its pipelines are made apart, and what
  // it asks of the GPU that needs one waits until it is made
  // (pipelineOf).
  const waitsForGpu = !!options.session
    && typeof WebAssembly.Suspending === 'function';
  const adapter = await place.gpu?.requestAdapter();
  if (!adapter) throw new Error('There is no WebGPU adapter here.');
  // with everything that the GPU has besides what every GPU has: a
  // shader says what it needs of that, and is refused by name where
  // the GPU has none of it
  // and with buffers as big as it can have them
  const device = await adapter.requestDevice({
    requiredFeatures: [...adapter.features],
    requiredLimits: {
      maxBufferSize: adapter.limits.maxBufferSize,
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
    },
  });
  // how many words the biggest buffer is that a shader may have
  const mostWords = Math.min(0x7fffffff, Math.floor(Math.min(
    device.limits.maxBufferSize, device.limits.maxStorageBufferBindingSize,
  ) / 4));
  device.addEventListener('uncapturederror', (e) => {
    console.error(`ggg: the GPU refused something: ${e.error.message}`);
  });
  device.lost.then((e) => {
    // one that its place put away is not lost
    if (e.reason === 'destroyed') return;
    console.error(`ggg: the GPU device is lost (${e.reason}): ${e.message}`);
  });
  // COPY_SRC, so that a frame can be read back (state.read)
  const targetUsage =
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC;
  const surface = options.headless
    ? null : place.surface(device, targetUsage);
  const format = surface?.format ?? 'rgba8unorm';
  let offscreen = null;         // the headless frame's texture
  let pixels = [1, 1];          // what frames are drawn on, across and down

  // Returns the texture that the next frame is drawn on.
  function frameTarget() {
    if (surface) return surface.texture();
    const [width, height] = pixels;
    if (offscreen?.width !== width || offscreen?.height !== height) {
      offscreen?.destroy();
      offscreen = device.createTexture({
        size: [width, height], format, usage: targetUsage,
      });
    }
    return offscreen;
  }

  let memory;                   // the module's, if it runs here
  let clock = null;             // the time, where frames are stepped
  // how long the last frame that was timed took to make, in
  // milliseconds: from when the app was asked for it until the GPU had
  // done what it was given, not the wait for the screen; -1 until one
  // was
  let took = -1;
  let turned = 0;               // when the app was last asked for one
  let finished = 0;             // and when the GPU had last done one
  // To be told when the GPU has done a frame costs a turn of its own of
  // the browser's thread for every GPU, which it shares with every
  // app's GPU and with the screen's: half again what the frame costs
  // it. So a frame is timed if the app asked how long one took since
  // the one before (gpu-took), and otherwise one in so many.
  const TIMED_EVERY = 30;
  let untimed = 0;              // frames until the next is timed unasked
  let changed = true;           // what is drawn, since the last frame was,
                                // besides the frame (sameAsLast)
  let facesEra = 0;             // and as often as that was, for the faces
  const touched = () => {
    changed = true;
    facesEra++;
  };
  let reader = null;            // who waits for the next frame's pixels
  // What the app did since the place last asked (state.span): when each
  // frame was begun; from when it was asked for each until that was
  // given to the GPU, and until the GPU had done it, of those timed,
  // each as a sum of ms and how many; and the frames not drawn again,
  // being as the last.
  const spanOf = () => ({ times: [], made: [0, 0], took: [0, 0], skipped: 0 });
  let spanned = spanOf();
  let givenWas = [0, 0];        // the latencies when it last asked
  const madeIn = () => {
    spanned.made[0] += performance.now() - turned;
    spanned.made[1]++;
  };
  const tookIn = (ms) => {
    took = ms;
    spanned.took[0] += ms;
    spanned.took[1]++;
  };

  // How long what happens takes to be seen, as the host in C has it
  // (host/c/window.c): each thing that the app is told of with when it
  // happened, a key, the pointer, the wheel, a paste, from then until
  // the frame that the app drew next was given to the screen (0); and
  // until that frame was on the screen (1), which a browser says of a
  // key or a button that took 16 milliseconds or more, to 8 of them
  // (Event Timing), and of nothing else. The app asks for the mean of
  // each since it last asked ("host" "latency"): its sum, and how many.
  let lately = [[0, 0], [0, 0]];
  const latencies = [[0, 0], [0, 0]];   // of all of them, for a test
  let owing = 0, owingAt = 0;           // told of, and in no frame yet
  const timed = (to, count, sum) => {
    for (const of of [lately[to], latencies[to]]) {
      of[0] += sum;
      of[1] += count;
    }
  };
  const told = (when) => {
    if (when === undefined) return;
    owing++;
    owingAt += when;
  };
  // the sums since they were last taken, and none from then on
  const lateness = () => {
    const were = lately;
    lately = [[0, 0], [0, 0]];
    return were;
  };
  const latency = (to) => {
    const [sum, count] = lately[to ? 1 : 0];
    lately[to ? 1 : 0] = [0, 0];
    return count ? sum / count : 0;
  };
  const SEEN = new Set(['keydown', 'keyup', 'pointerdown', 'pointerup']);
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('event')) {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (SEEN.has(e.name)) timed(1, 1, e.duration);
      }
    }).observe({ type: 'event', durationThreshold: 16 });
  }

  const ends = [];              // what is to be done as the app is left
  const state = {
    exports: null,              // the module's, if it runs here
    frames: 0, records: 0,
    made: 0, refused: 0,        // shaders that the GPU was given, and
                                // those of them that it refused
    stopped: null,              // why the app stopped, if it has
    // how long the last frame that was timed took to make, in
    // milliseconds, or -1
    get took() { return took; },
    // how long what happened took to be given to the screen, and to be
    // seen, at the mean of all of it, in milliseconds, or -1
    get latency() {
      return latencies.map(([sum, count]) => (count ? sum / count : -1));
    },
    // What the app did since this was last asked, for a place that
    // tells it (ggg-watch.js): when each frame was begun, by this
    // thread's clock; how long each took to be given to the GPU, and to
    // be done by it, of those timed, each as a sum of ms and how many;
    // the frames not drawn again; how long what happened took to be
    // given to the GPU, so; and the bytes of the app's memory.
    span() {
      const was = spanned;
      spanned = spanOf();
      const [sum, count] = latencies[0];
      was.given = [sum - givenWas[0], count - givenWas[1]];
      givenWas = [sum, count];
      was.memory = memory?.buffer.byteLength ?? 0;
      return was;
    },
    // Leaves the app, for another or for nothing: no more of it is
    // called, and its connections are ended. Its threads and its sound
    // are the place's to end.
    end() {
      state.stopped ??= 'it was left';
      for (const ending of ends) ending();
    },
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
        // what the module bound by one of those four names: the frame
        // has the host's by it all the same, and a pass has these
        given: {},
        buffers: new Map(),             // the module's own, by number
        asked: [],                      // what it asked drawn by shaders
        keeps: [],                      // and kept of the frame, once drawn
                                        // of its own, for its next frame
        drawing: [],                    // and for the frame it has
        shaders: [],                    // by their numbers
        waiting: [],                    // those taken that wait to draw
                                        // (takeOver)
        making: false,                  // a text was given for a shader
                                        // it has, and the GPU has yet
                                        // to take or refuse it
        held: [],                       // what was asked since (inTurn)
        shader: 0,                      // the one its records are drawn by
        count: 0,                       // the records it has
        pass: null,                     // the pass onto textures that is
                                        // being said: what it draws on,
                                        // and what is drawn
      });
    }
    return layers.get(name);
  }

  // Returns a buffer of a layer's of at least `bytes`: `buffer` if it is
  // big enough.
  function grown(of, buffer, bytes) {
    if (buffer && buffer.size >= bytes) return buffer;
    buffer?.destroy();
    for (const s of of.shaders) {
      s?.bindGroups.clear();
      s?.givenGroups.clear();
    }
    let size = 4096;
    while (size < bytes) size *= 2;
    return device.createBuffer({
      size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  // What a shader that draws says of how what it draws is put on what
  // it is drawn on, from the lines of its text that say it, each
  // "//! draw word ...", as its form in the module had them
  // (ggg/gpu.schwa):
  //   corners n      how many corners each thing drawn has: 6
  //   shape s        triangles, strip, lines, line-strip or points
  //   blend none     what is drawn takes the place of what was there;
  //   blend op src dst [op src dst]
  //                  or is put with it so, its colors and then its
  //                  alpha, by the GPU's names for the ways: over what
  //                  was there, its colors premultiplied, unless said
  //   depth how [keep]
  //                  a pixel is drawn where its depth is `how` to the
  //                  depth that is there, less or greater-equal or
  //                  always; and its depth is then the one there,
  //                  unless it says keep
  //   cull side      triangles that face away are not drawn: back,
  //                  front or none
  //   front way      which way a triangle that faces the eye goes
  //                  round: ccw or cw
  //   stencil how pass [fail [behind]]
  //                  a pixel is drawn where the number that is kept for
  //                  it is `how` to the pass's own; and that number is
  //                  then as `pass` says, or as `fail` and `behind` say
  //                  where the pixel is not drawn for that, or for its
  //                  depth: keep, zero, replace, invert, increment-wrap
  //   stencil-back ...   the same of triangles that face away, if they
  //                  differ; stencil-masks read write, the bits of it
  //   bias n slope most   a depth is moved so before it is compared
  //   write letters  which of a color's numbers are written: rgba, or
  //                  some of those letters, or none
  //   coverage       a pixel's alpha is how many of its samples it has
  //   unclipped      what is nearer or farther than is drawn is not
  //                  cut away, where the GPU has that
  //   vertices name stride parameter format place ...
  //                  what the vertex function takes after its two
  //                  numbers comes from a buffer, by the name it is
  //                  bound as: so many bytes for each corner, and each
  //                  parameter by the GPU's name for how it is kept
  //                  there, at so many bytes in
  //   instances ...  the same, of a buffer with as much for each thing
  //                  that is drawn
  const SHAPES = {
    triangles: 'triangle-list', strip: 'triangle-strip', lines: 'line-list',
    'line-strip': 'line-strip', points: 'point-list',
  };
  function drawnOf(text) {
    const over = {
      operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha',
    };
    const said = {
      corners: 6, topology: 'triangle-list',
      blend: { color: over, alpha: over },
      depth: null, cull: 'none', front: 'ccw',
      stencil: null, stencilBack: null, masks: null, bias: null,
      write: GPUColorWrite.ALL, coverage: false, buffers: [],
      targets: Number(text.match(/^\/\/! targets (\d+)$/m)?.[1] ?? 1),
      // where the vertex function has each thing that a buffer gives
      attributes: Object.fromEntries(
        [...text.matchAll(/^\/\/! attribute (\d+) (\S+)$/gm)]
          .map(([, at, param]) => [param, Number(at)])),
    };
    const stencil = ([compare, passOp, failOp, depthFailOp]) => ({
      compare, passOp: passOp ?? 'keep', failOp: failOp ?? 'keep',
      depthFailOp: depthFailOp ?? 'keep',
    });
    for (const [, line] of text.matchAll(/^\/\/! draw (.*)$/gm)) {
      const [word, ...rest] = line.split(' ');
      if (word === 'corners') said.corners = Number(rest[0]);
      else if (word === 'shape') said.topology = SHAPES[rest[0]] ?? rest[0];
      else if (word === 'cull') [said.cull] = rest;
      else if (word === 'front') [said.front] = rest;
      else if (word === 'depth') {
        said.depth = { compare: rest[0], write: rest[1] !== 'keep' };
      } else if (word === 'blend') {
        const part = ([operation, srcFactor, dstFactor]) => (
          { operation, srcFactor, dstFactor });
        said.blend = rest[0] === 'none' ? null : {
          color: part(rest),
          alpha: part(rest.length > 3 ? rest.slice(3) : rest),
        };
      } else if (word === 'stencil') said.stencil = stencil(rest);
      else if (word === 'stencil-back') said.stencilBack = stencil(rest);
      else if (word === 'stencil-masks') said.masks = rest.map(Number);
      else if (word === 'bias') said.bias = rest.map(Number);
      else if (word === 'coverage') said.coverage = true;
      else if (word === 'unclipped') said.unclipped = true;
      else if (word === 'write') {
        said.write = [...(rest[0] === 'none' ? '' : rest[0])].reduce(
          (bits, letter) => bits | { r: 1, g: 2, b: 4, a: 8 }[letter], 0);
      } else if (word === 'vertices' || word === 'instances') {
        const [from, stride, ...parts] = rest;
        const attributes = [];
        for (let k = 0; k + 2 < parts.length; k += 3) {
          if (!(parts[k] in said.attributes)) {
            console.error(`ggg: a shader reads ${parts[k]} from a buffer, `
                          + 'and its vertex function takes none such');
            continue;
          }
          attributes.push({
            shaderLocation: said.attributes[parts[k]], format: parts[k + 1],
            offset: Number(parts[k + 2]),
          });
        }
        said.buffers.push({
          name: from, arrayStride: Number(stride), attributes,
          stepMode: word === 'vertices' ? 'vertex' : 'instance',
        });
      } else console.error(`ggg: a shader says ${word}, which is unknown`);
    }
    return said;
  }

  // Returns a shader's pipeline for what it is drawn on: the formats of
  // the colors, the depth's or nothing, and the samples of a pixel.
  // One that computes has one pipeline.
  //
  // Where what the app does can wait (waitsForGpu), a pipeline is made
  // apart from all else that the GPU is given, by another of its
  // threads: so the GPU of every other app goes on meanwhile. Until it
  // is made, this returns null, and by.making has the promise of it;
  // whatever needs it waits for that first (waitFor).
  function pipelineOf(by, formats, depth, samples) {
    const key = `${formats.join(' ')}/${depth ?? ''}/${samples}`;
    if (!by.pipelines.has(key)) {
      const { module, said } = by;
      const described = {
        layout: 'auto',
        vertex: {
          module, entryPoint: 'vs',
          buffers: said.buffers.map(({ arrayStride, stepMode, attributes }) => (
            { arrayStride, stepMode, attributes })),
        },
        // with no color to draw on, no pixel is colored: the depths
        // are the corners' own
        ...(formats.length ? {
          fragment: {
            module,
            entryPoint: 'fs',
            targets: formats.map((f) => ({
              format: f, writeMask: said.write,
              // whole numbers are put where they are drawn as they are
              ...(said.blend && !/int$/.test(f) ? { blend: said.blend } : {}),
            })),
          },
        } : {}),
        primitive: {
          topology: said.topology, cullMode: said.cull, frontFace: said.front,
          // where the GPU has it: what is nearer or farther than it
          // draws is drawn at its nearest and farthest, and not cut
          ...(said.unclipped && device.features.has('depth-clip-control')
            ? { unclippedDepth: true } : {}),
        },
        ...(depth ? {
          depthStencil: {
            format: depth,
            // of a format that has depths, and of one that has the
            // numbers a stencil is
            ...(/depth/.test(depth) ? {
              depthCompare: said.depth?.compare ?? 'always',
              depthWriteEnabled: said.depth?.write ?? false,
            } : {}),
            ...(said.bias ? {
              depthBias: said.bias[0], depthBiasSlopeScale: said.bias[1] ?? 0,
              depthBiasClamp: said.bias[2] ?? 0,
            } : {}),
            ...(said.stencil && /stencil/.test(depth) ? {
              stencilFront: said.stencil,
              stencilBack: said.stencilBack ?? said.stencil,
              stencilReadMask: said.masks?.[0] ?? 0xffffffff,
              stencilWriteMask: said.masks?.[1] ?? 0xffffffff,
            } : {}),
          },
        } : {}),
        // alpha as coverage is of a pixel's samples: with one, there is
        // nothing to cover, and WebGPU refuses it (as every host leaves
        // it out); the shader is tried so as it is made
        multisample: {
          count: samples, alphaToCoverageEnabled: said.coverage && samples > 1,
        },
      };
      if (waitsForGpu) {
        by.pipelines.set(key, null);
        by.making.set(key, device.createRenderPipelineAsync(described).then(
          (made) => {
            by.pipelines.set(key, made);
            touched();
          },
          (e) => refused(by, e)).finally(() => by.making.delete(key)));
      } else by.pipelines.set(key, device.createRenderPipeline(described));
    }
    return by.pipelines.get(key);
  }

  // A pipeline that the GPU would not make: its shader draws and
  // computes nothing from then on.
  function refused(by, e) {
    by.broken = true;
    state.refused++;
    console.error(`ggg: the shader ${by.called}: ${e.message}`);
  }

  // Waits until every pipeline is made that the GPU is to be given work
  // by: a list of [shader] of one that computes, and [shader, formats,
  // depth, samples] of one that draws. Returns a promise, or null if
  // there is nothing to wait for.
  function waitFor(needs) {
    const making = [];
    for (const [by, ...on] of needs) {
      if (!by || by.broken) continue;
      if (!by.computes) pipelineOf(by, ...on);
      for (const m of by.making.values()) making.push(m);
    }
    return making.length ? Promise.all(making) : null;
  }

  // Has the GPU make a shader of its text, and returns it. Its `taken`
  // is whether the GPU took the text, once that is known, or nothing if
  // it never will be: the device is lost.
  function made(name, called, does, memories, text) {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code: text });
    const by = {
      module, pipelines: new Map(), making: new Map(),
      said: does === 'draws' && drawnOf(text), called: `${called} of ${name}`,
      computes: does !== 'draws',
    };
    // the one that it is first wanted by: for the screen, if it draws,
    // as the frame is drawn now where the app can wait for it
    const computing = { layout: 'auto', compute: { module, entryPoint: 'cs' } };
    let pipeline = null;
    if (does !== 'draws' && waitsForGpu) {
      by.making.set('', device.createComputePipelineAsync(computing).then(
        (made) => { by.pipeline = made; },
        (e) => refused(by, e)).finally(() => by.making.delete('')));
    } else if (does !== 'draws') {
      pipeline = device.createComputePipeline(computing);
    } else if (by.said.targets === 1) {
      pipeline = waitsForGpu ? pipelineOf(by, [format], framing.depth
        ? FRAME_DEPTH : null, framing.samples)
        : pipelineOf(by, [format], null, 1);
    }
    const taken = Promise.all([
      module.getCompilationInfo(), device.popErrorScope(),
      ...by.making.values(),
    ]).then(([info, refused]) => {
      let wrong = !!refused || by.broken;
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
    return Object.assign(by, {
      memories, pipeline: by.pipeline ?? pipeline, taken,
      bindGroups: new Map(), givenGroups: new Map(), with: null, grid: null,
      broken: by.broken ?? false,       // the GPU refused its text
    });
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
  // no frame is lost to a text that is no shader. What the module asks
  // after it gave the text is held for that moment (inTurn): a pass or
  // a run that it asks once is done by the shader that it was written
  // for.
  //
  // One that draws, taken in place of one that draws, waits until the
  // module draws anew, a frame or a pass of the layer's (takeOver). The
  // frame that the layer has until then was made for the one there
  // was, and is drawn by it again as often as the screen is: the new
  // one may ask for a memory that the module binds only as it draws
  // anew, as a session's frame does that has just come to (ggg image).
  function shader(name, text) {
    const of = layer(name);
    touched();
    for (const part of text.split(/^(?=\/\/! shader )/m)) {
      const head = part.match(/^\/\/! shader (\d+) (\S+) (\S+)$/m);
      if (!head) continue;
      const [, number, called, does] = head;
      const at = Number(number);
      // what it needs of the GPU that not every GPU has
      const lacks = [...part.matchAll(/^\/\/! needs (\S+)$/gm)]
        .map(([, need]) => need).filter((need) => !device.features.has(need)
          && !place.gpu.wgslLanguageFeatures?.has(need.replace(/-/g, '_')));
      if (lacks.length) {
        console.error(`ggg: the shader ${called} of ${name} needs `
                      + `${lacks.join(', ')}, which this GPU has none of`);
        state.refused++;
        // it is there, and nothing is drawn or run by it
        of.shaders[at] ??= {
          broken: true, computes: does !== 'draws', bindGroups: new Map(),
          givenGroups: new Map(),
        };
        continue;
      }
      // one that is uniform is bound as so many words, and no more
      const memories = [...part.matchAll(
        /^\/\/! memory (\d+) (\S+) \S+(?: uniform (\d+))?$/gm)]
        .map(([, binding, memory, words]) => ({
          binding: Number(binding), memory,
          size: words && Math.ceil(Number(words) / 4) * 16,
        }));
      // a texture, as the shader sees it, and how one is sampled
      for (const [, binding, memory, view, storage] of part.matchAll(
        /^\/\/! texture (\d+) (\S+) (\S+)( storage)?$/gm)) {
        memories.push({
          binding: Number(binding), memory, view, storage: !!storage,
        });
      }
      for (const [, binding, memory, words] of part.matchAll(
        /^\/\/! sampler (\d+) (\S+) ?(.*)$/gm)) {
        memories.push({
          binding: Number(binding), memory, sampling: words.split(' '),
        });
      }
      const fresh = made(name, called, does, memories, part);
      // the cells of a group, across and down, of one that computes
      fresh.group = (part.match(/^\/\/! group (\d+) (\d+) (\d+)$/m)
        ?? [0, 8, 8, 1]).slice(1).map(Number);
      inTurn(of, () => {
        if (!of.shaders[at] || of.shaders[at].broken) of.shaders[at] = fresh;
        const replaces = of.shaders[at] !== fresh;
        of.making = replaces;
        fresh.taken.then((taken) => {
          const was = of.shaders[at];
          touched();
          if (taken === false) {
            fresh.broken = true;
            state.refused++;
            console.error(`ggg: the shader ${called} of ${name} is `
                          + (replaces ? 'kept as it was' : 'not used'));
          } else if (taken && replaces) {
            if (was.computes && fresh.computes) {
              fresh.with = was.with;
              fresh.grid = was.grid;
            }
            if (!was.broken && !was.computes && !fresh.computes) {
              of.waiting[at] = fresh;
            } else {
              of.waiting[at] = null;
              of.shaders[at] = fresh;
            }
          }
          if (replaces) {
            of.making = false;
            goOn(of);
          }
        });
      });
    }
    return of.making ? new Promise((go) => inTurn(of, go)) : null;
  }

  // Does what a layer's module asked of the GPU, or takes what a frame
  // of its brought, in the order that the module did: now, or while a
  // text is in the making for a shader that the layer has, once the GPU
  // has taken or refused it. Until then the layer is drawn as it was.
  // Texts are given in turn too, so each is what draws and computes for
  // what was asked between it and the next; the GPU is at each from
  // when it comes.
  //
  // It is for a module in a thread of its own. One in this thread gives
  // shaders only as it is loaded, which are new, and nothing waits; and
  // a session's host waits itself, by the promise that shader returns,
  // before it does the next thing of the session's.
  function inTurn(of, does) {
    of.held.push(does);
    goOn(of);
  }

  function goOn(of) {
    while (of.held.length && !of.making) of.held.shift()();
  }

  // The shaders that wait to draw in a layer take the places of those
  // they were given for: its module draws anew, a frame or a pass.
  function takeOver(of) {
    if (!of.waiting.length) return;
    facesEra++;
    of.waiting.forEach((fresh, at) => {
      if (fresh) of.shaders[at] = fresh;
    });
    of.waiting = [];
  }

  // Returns the memories that a shader of a layer goes to, each where
  // the shader has it bound: a buffer of the host's or of the module's,
  // by its name.
  // A pipeline has its own bindings, though another of the same shader
  // has the same: so they are kept by the pipeline.
  // In a pass, what the module bound by the name of one of the frame's
  // own is taken in its place (of.given), and is bound apart.
  // What a pass draws onto can't be bound in it for a shader to read,
  // read or not. The shader that draws records has every paint of the
  // app's in it, one that samples the texture among them, whatever the
  // pass draws: so there it has an empty texture of the same kind in
  // its place, for the pass alone. In an app's own shader it is a
  // mistake, and the GPU says so.
  // A face's are its own buffers, of none that is kept (paintFace).
  function bound(of, by, pipeline = by.pipeline, given = null, onto = [],
                 kept = given ? by.givenGroups : by.bindGroups) {
    const drawnOnto = (m, has) => m.view && has?.texture && onto.some(
      (on) => on.has === has && !(m.view === '2d' && on.layer)
        && !(m.storage && on.level));
    const apart = onto.length > 0
      && by.memories.some((m) => m.memory === 'records')
      && by.memories.some((m) => drawnOnto(m, of.memories[m.memory]));
    const groups = apart ? new Map() : kept;
    if (!groups.has(pipeline)) {
      groups.set(pipeline, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: by.memories.map((m) => {
          const { binding, memory, size } = m;
          if (m.sampling) return { binding, resource: samplerOf(m.sampling) };
          // a run's four numbers and its grid's size are the shader's
          // own
          const has = by.computes && memory === 'with' ? by.with
            : by.computes && memory === 'grid' ? by.grid
              : given?.[memory] ?? of.memories[memory];
          if (!has) {
            throw new Error(`a shader asks for the memory ${memory}, `
                            + 'which nothing has given it');
          }
          if (m.view) {
            if (!has.texture) {
              throw new Error(`${memory} is a texture to a shader, and `
                              + 'is given a buffer');
            }
            const texture = apart && drawnOnto(m, has) ? emptyOf(has)
              : has.texture;
            return {
              binding,
              resource: texture.createView({
                dimension: m.view,
                // one that shaders write is one level of it, the first
                ...(m.storage ? { mipLevelCount: 1 } : {}),
              }),
            };
          }
          return {
            binding, resource: size ? { buffer: has, size } : { buffer: has },
          };
        }),
      }));
    }
    return groups.get(pipeline);
  }

  // An empty texture of a texture's kind, as small as one can be.
  function emptyOf(has) {
    const { format, dimension, depthOrArrayLayers, sampleCount, usage } =
      has.texture;
    has.empty ??= device.createTexture({
      format, dimension, sampleCount, usage,
      size: [1, 1, depthOrArrayLayers],
    });
    return has.empty;
  }

  // How a texture is sampled, from the words that its shader says of
  // it: nearest or linear between texels, linear unless said; mips, if
  // between its levels too; repeat, mirror or clamp past its edges,
  // clamp unless said; compare=how, of a depth; anisotropy=n.
  const samplers = new Map();
  function samplerOf(words) {
    const key = words.join(' ');
    if (!samplers.has(key)) {
      const filter = words.includes('nearest') ? 'nearest' : 'linear';
      const address = words.includes('repeat') ? 'repeat'
        : words.includes('mirror') ? 'mirror-repeat' : 'clamp-to-edge';
      const valued = (name) => words.find((w) => w.startsWith(`${name}=`))
        ?.slice(name.length + 1);
      samplers.set(key, device.createSampler({
        magFilter: filter, minFilter: filter,
        mipmapFilter: words.includes('mips') ? 'linear' : 'nearest',
        addressModeU: address, addressModeV: address, addressModeW: address,
        ...(valued('compare') ? { compare: valued('compare') } : {}),
        maxAnisotropy: Number(valued('anisotropy') ?? 1),
      }));
    }
    return samplers.get(key);
  }

  // Draws what one draw says, in a pass that has its shader's pipeline
  // and bindings set: so many things of so many corners, numbered by a
  // buffer's words or from 0; or as many as a buffer says.
  function drawn(pass, of, own, d) {
    own.said.buffers.forEach((b, slot) => {
      const from = of.memories[b.name];
      if (!from || from.texture) {
        throw new Error(`a shader reads its corners from ${b.name}, `
                        + 'which nothing has given it a buffer for');
      }
      pass.setVertexBuffer(slot, from);
    });
    const indices = d.indices ? of.buffers.get(d.indices) : null;
    if (indices) pass.setIndexBuffer(indices, 'uint32');
    if (d.counts) {
      const counts = of.buffers.get(d.counts);
      if (indices) pass.drawIndexedIndirect(counts, d.at * 4);
      else pass.drawIndirect(counts, d.at * 4);
    } else if (indices) {
      pass.drawIndexed(d.corners, d.count, d.from, 0, d.first ?? 0);
    } else pass.draw(d.corners ?? own.said.corners, d.count, 0, d.first ?? 0);
  }

  // What times a pass for a shader that asked to be timed, where the
  // GPU tells time, or nothing: `writes` is for the pass as it begins,
  // `after` for the commands once it has ended, and `then` gives the
  // milliseconds when they are known.
  function timing(s, by) {
    if (!s.timed) return null;
    s.timed = false;
    const set = device.createQuerySet({ type: 'timestamp', count: 2 });
    const kept = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const back = device.createBuffer({
      size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    return {
      by,
      writes: {
        querySet: set, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1,
      },
      after(encoder) {
        encoder.resolveQuerySet(set, 0, 2, kept, 0);
        encoder.copyBufferToBuffer(kept, 0, back, 0, 16);
      },
      then(told) {
        back.mapAsync(GPUMapMode.READ).then(() => {
          const [from, to] = new BigUint64Array(back.getMappedRange());
          told(Number(to - from) / 1e6);
          back.destroy();
          kept.destroy();
          set.destroy();
        }, () => {});
      },
    };
  }

  // How many bytes a texel of a format is, of those that are read
  // back; 0 of the others.
  const texelBytes = (kind) => (/^rgba32/.test(kind) ? 16
    : /^(rgba16|rg32)/.test(kind) ? 8
      : /^(rgba8|bgra8|rg16|r32|rgb10a2|rg11b10|depth32float$)/.test(kind) ? 4
        : /^(rg8|r16|depth16)/.test(kind) ? 2 : /^r8/.test(kind) ? 1 : 0);

  // Where the tree's files are, for an image that a module names, and
  // a file that it reads or a folder that it lists.
  const files = new URL(options.files ?? '../..', import.meta.url).href;

  // The formats of textures that shaders may write texels of.
  const STORED = new Set([
    'rgba8unorm', 'rgba8snorm', 'rgba8uint', 'rgba8sint', 'rgba16uint',
    'rgba16sint', 'rgba16float', 'r32uint', 'r32sint', 'r32float',
    'rg32uint', 'rg32sint', 'rg32float', 'rgba32uint', 'rgba32sint',
    'rgba32float',
  ]);

  // Makes each smaller level of a texture of the one before it: drawn
  // on, by a shader of the host's own that samples between four texels.
  const halving = new Map();            // a pipeline for each format
  function smaller(texture) {
    const { format: kind } = texture;
    if (!halving.has(kind)) {
      const module = device.createShaderModule({ code: `
        @group(0) @binding(0) var larger: texture_2d<f32>;
        @group(0) @binding(1) var how: sampler;
        struct Corner { @builtin(position) at: vec4f, @location(0) uv: vec2f }
        @vertex fn vs(@builtin(vertex_index) k: u32) -> Corner {
          let p = vec2f(f32((k << 1u) & 2u), f32(k & 2u));
          return Corner(vec4f(p * 2.0 - 1.0, 0.0, 1.0),
                        vec2f(p.x, 1.0 - p.y));
        }
        @fragment fn fs(c: Corner) -> @location(0) vec4f {
          return textureSample(larger, how, c.uv);
        }` });
      halving.set(kind, device.createRenderPipeline({
        layout: 'auto',
        vertex: { module },
        fragment: { module, targets: [{ format: kind }] },
      }));
    }
    const pipeline = halving.get(kind);
    const how = samplerOf(['linear']);
    const encoder = device.createCommandEncoder();
    for (let layer = 0; layer < texture.depthOrArrayLayers; layer++) {
      for (let level = 1; level < texture.mipLevelCount; level++) {
        const of = (at) => texture.createView({
          dimension: '2d', baseMipLevel: at, mipLevelCount: 1,
          baseArrayLayer: layer, arrayLayerCount: 1,
        });
        const drawing = encoder.beginRenderPass({
          colorAttachments: [{
            view: of(level), loadOp: 'clear', storeOp: 'store',
          }],
        });
        drawing.setPipeline(pipeline);
        drawing.setBindGroup(0, device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: of(level - 1) },
            { binding: 1, resource: how },
          ],
        }));
        drawing.draw(3);
        drawing.end();
      }
    }
    device.queue.submit([encoder.finish()]);
  }

  // What a module does with buffers of its own on the GPU, and with its
  // shaders that compute, in a layer (ggg/gpu.schwa). A buffer's number
  // is the module's to choose.
  const gpuOf = (name) => {
    const of = layer(name);
    touched();
    const unbound = () => {
      for (const s of of.shaders) {
        s?.bindGroups.clear();
        s?.givenGroups.clear();
      }
    };

    return {
      // a buffer is whatever a shader or a draw has it as: words that
      // shaders read and write, corners' numbers, what corners are
      // read from, how many to draw or to run
      buffer(id, words) {
        of.buffers.set(id, device.createBuffer({
          size: Math.max(4, words * 4),
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM
            | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
            | GPUBufferUsage.INDEX | GPUBufferUsage.VERTEX
            | GPUBufferUsage.INDIRECT,
        }));
      },
      // `words` is the words to write, as bytes of their own
      write(id, at, words) {
        const to = of.buffers.get(id);
        if (to) device.queue.writeBuffer(to, at * 4, words);
      },
      // Returns a buffer's words as bytes of their own, once the GPU
      // has done what it was asked so far; or nothing, of no buffer.
      read(id, at, words) {
        const from = of.buffers.get(id);
        if (!from || words < 1 || (at + words) * 4 > from.size) {
          return Promise.resolve(null);
        }
        const back = device.createBuffer({
          size: words * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(from, at * 4, back, 0, words * 4);
        device.queue.submit([encoder.finish()]);
        return back.mapAsync(GPUMapMode.READ).then(() => {
          const bytes = new Uint8Array(back.getMappedRange()).slice();
          back.destroy();
          return bytes;
        }, () => null);
      },
      // Returns a level of a layer of a texture as bytes of their own,
      // its texels row after row, filled out to whole words; or
      // nothing, of no texture or one whose texels are not read so.
      readTexture(id, level, slice) {
        const has = of.buffers.get(id);
        const each = has?.texture ? texelBytes(has.format) : 0;
        if (!each || has.samples > 1) return Promise.resolve(null);
        const w = Math.max(1, has.texture.width >> level);
        const h = Math.max(1, has.texture.height >> level);
        const stride = Math.ceil(w * each / 256) * 256;
        const back = device.createBuffer({
          size: stride * h,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer(
          { texture: has.texture, mipLevel: level, origin: [0, 0, slice] },
          { buffer: back, bytesPerRow: stride }, [w, h, 1]);
        device.queue.submit([encoder.finish()]);
        return back.mapAsync(GPUMapMode.READ).then(() => {
          const rows = new Uint8Array(back.getMappedRange());
          const bytes = new Uint8Array(Math.ceil(w * each * h / 4) * 4);
          for (let y = 0; y < h; y++) {
            bytes.set(rows.subarray(y * stride, y * stride + w * each),
                      y * w * each);
          }
          back.destroy();
          return bytes;
        }, () => null);
      },
      // A texture of an image file's pixels, with its smaller levels:
      // one texel, of nothing, until the file is read. Returns its
      // size once it is, two words, across and down, or two of 0 if
      // there is no such image.
      image(id, path) {
        const usage = GPUTextureUsage.TEXTURE_BINDING
          | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC
          | GPUTextureUsage.RENDER_ATTACHMENT;
        const has = {
          format: 'rgba8unorm', samples: 1,
          texture: device.createTexture({
            format: 'rgba8unorm', size: [1, 1], usage,
          }),
        };
        of.buffers.set(id, has);
        return place.picture(new URL(path, files))
          .then((picture) => {
            const { width, height } = picture;
            const texture = device.createTexture({
              format: 'rgba8unorm', size: [width, height], usage,
              mipLevelCount: 1 + Math.floor(Math.log2(Math.max(width, height))),
            });
            picture.onto(device, texture);
            smaller(texture);
            if (of.buffers.get(id) !== has) {
              texture.destroy();
              return null;
            }
            has.texture.destroy();
            has.texture = texture;
            unbound();
            touched();
            return new Uint8Array(new Uint32Array([width, height]).buffer);
          }).catch((e) => {
            console.error(`ggg: no image ${path}: ${e.message}`);
            return new Uint8Array(8);
          });
      },
      // Asks that a shader's next run be timed, by the GPU's own
      // clock: the layer's `told` is given the shader and how long it
      // took, in milliseconds, or -1 where the GPU tells no time.
      time(by) {
        const s = of.shaders[by];
        if (!s) return;
        if (device.features.has('timestamp-query')) s.timed = true;
        else queueMicrotask(() => of.told?.(by, -1));
      },
      free(id) {
        const gone = of.buffers.get(id);
        if (!gone) return;
        for (const [memory, buffer] of Object.entries(of.memories)) {
          if (buffer === gone) of.memories[memory] = null;
        }
        for (const [memory, buffer] of Object.entries(of.given)) {
          if (buffer === gone) delete of.given[memory];
        }
        (gone.texture ?? gone).destroy();
        gone.empty?.destroy();
        of.buffers.delete(id);
        unbound();
      },
      // A texture: of a format, by the GPU's name for it; so many
      // texels across and down; `deep` layers, or slices if it is a
      // volume; so many levels, each half the one before; and so many
      // samples to a pixel. It is all that its format lets it be: one
      // that shaders sample, that is drawn on, that shaders write.
      // "screen" is the format of the frame on the screen, whichever
      // that is here.
      texture(id, named, w, h, deep, levels, samples, volume) {
        const kind = named === 'screen' ? format : named;
        const depth = /^depth|^stencil/.test(kind);
        const drawable = depth
          || !/snorm|rgb9e5|^bc|^etc|^eac|^astc/.test(kind);
        const usage = GPUTextureUsage.TEXTURE_BINDING
          | (drawable ? GPUTextureUsage.RENDER_ATTACHMENT : 0)
          | (samples > 1 ? 0 : GPUTextureUsage.COPY_SRC
             | GPUTextureUsage.COPY_DST
             | (STORED.has(kind) ? GPUTextureUsage.STORAGE_BINDING : 0));
        of.buffers.set(id, {
          format: kind, samples: Math.max(1, samples),
          texture: device.createTexture({
            format: kind, usage, dimension: volume ? '3d' : '2d',
            size: [Math.max(1, w), Math.max(1, h), Math.max(1, deep)],
            mipLevelCount: Math.max(1, levels),
            sampleCount: Math.max(1, samples),
          }),
        });
      },
      // Writes a level of a layer of a texture, all of it: `bytes` is
      // its texels, row after row, w by h of them.
      paint(id, level, layer, bytes, w, h) {
        const has = of.buffers.get(id);
        if (!has?.texture) return;
        // a format that is kept in blocks has a row of bytes for each
        // row of blocks
        const block = /^(bc|etc2|eac)/.test(has.format) ? 4
          : Number(/^astc-\d+x(\d+)/.exec(has.format)?.[1] ?? 1);
        const rows = Math.ceil(h / block);
        device.queue.writeTexture(
          { texture: has.texture, mipLevel: level, origin: [0, 0, layer] },
          bytes, { bytesPerRow: bytes.length / rows, rowsPerImage: rows },
          [w, h, 1]);
      },
      // Makes a texture's smaller levels of its first, each of the one
      // before it, a texel of four.
      mips(id) {
        const has = of.buffers.get(id);
        if (has?.texture) smaller(has.texture);
      },
      // Begins a pass that draws on a texture, by shaders that draw: on
      // a level of a layer of it, with a depth for each pixel if a
      // texture is given for that. What is there is cleared first, the
      // colors to `clear` and the depths to the farthest, unless
      // `clear` is -1, when it is drawn over as it is.
      pass(color, layer, level, depth, clear) {
        takeOver(of);
        of.pass = {
          // with 0 for the color it draws on a depth texture alone
          colors: color ? [{ id: color, layer, level }] : [], depth, clear,
          resolve: null, draws: [],
        };
      },
      // One more texture that the pass draws on, at a level of a layer
      // of it: a shader gives a color for each.
      passAlso(color, slice = 0, level = 0) {
        of.pass?.colors.push({ id: color, layer: slice, level });
      },
      // Where the samples of the pass's pixels are made one, for a
      // texture that has several to a pixel: a level of a layer of a
      // texture of one sample, as a pass draws on one.
      passResolve(color, layer = 0, level = 0) {
        if (of.pass) of.pass.resolve = { id: color, layer, level };
      },
      passDraw(by, first, count) {
        of.pass?.draws.push({ by, first, count });
      },
      // The same, of things whose corners are numbered by the words of
      // a buffer, from its word `from` on, or counted from 0 if
      // `indices` is 0: `corners` of them for each thing.
      passDrawBy(by, indices, from, corners, first, count) {
        of.pass?.draws.push({ by, indices, from, corners, first, count });
      },
      // And of as many as a buffer says, at its word `at`: how many
      // corners, how many things, and where each begins.
      passDrawFrom(by, indices, counts, at) {
        of.pass?.draws.push({ by, indices, counts, at, count: 1 });
      },
      // What the draws after it are drawn with: the part of what is
      // drawn on that they fill, the part outside which nothing is
      // drawn, the number that a stencil compares with, and the color
      // that a blend's constant is.
      passView(x, y, w, h) {
        of.pass?.draws.push({ view: [x, y, w, h, 0, 1] });
      },
      passClip(x, y, w, h) {
        of.pass?.draws.push({ clip: [x, y, w, h] });
      },
      passStencil(reference) {
        of.pass?.draws.push({ reference });
      },
      passConstant(color) {
        of.pass?.draws.push({ constant: color });
      },
      // Glyphs that were drawn since the frame before are the GPU's
      // from here on, for a pass that draws text ahead of the frame.
      glyphs({ from, coverage }) {
        device.queue.writeBuffer(of.memories.atlas, from * ATLAS_SIZE,
                                 coverage);
      },
      // Runs the pass, ahead of the frame that is being drawn: where the
      // app can wait, once the pipelines that it draws by are made.
      passEnd() {
        const said = of.pass;
        of.pass = null;
        if (!said) return;
        const waiting = waitsForGpu && waitFor(said.draws
          .filter((d) => d.by !== undefined).map((d) => {
            const colors = said.colors.map((c) => of.buffers.get(c.id));
            const depth = of.buffers.get(said.depth);
            return [of.shaders[d.by], colors.map((c) => c?.format),
                    depth?.format, (colors[0] ?? depth)?.samples];
          }));
        return waiting ? waiting.then(() => passRun(said)) : passRun(said);
      },
      // a buffer, or a texture: whichever the number is of
      bind(memory, id) {
        if (FRAME_MEMORIES.has(memory)) {
          if (of.buffers.has(id)) of.given[memory] = of.buffers.get(id);
          else delete of.given[memory];
        } else {
          of.memories[memory] = of.buffers.get(id) ?? null;
        }
        unbound();
      },
      // How the frame on the screen is drawn from here on: with so
      // many samples to a pixel, and with a depth for each or without.
      frame(samples, depth) {
        framing.samples = samples >= 4 ? 4 : 1;
        framing.depth = !!depth;
      },
      // Once the frame that is being made is drawn, a part of it is
      // copied to a texture, one of the format "screen": the part that
      // is as big as the texture, with its corner at (x, y), counted
      // in the screen's own pixels and kept within the screen.
      frameKeep(id, x, y) {
        of.keeps.push({ id, x, y });
      },
      // with the frame that is being drawn, once the first `after` of
      // its records are: `count` rectangles, by a shader that draws
      // numbered from `first` on
      draw(by, first, count, after) {
        of.asked.push({ by, first, count, after });
      },
      // the same, of things whose corners a buffer numbers
      drawBy(by, indices, from, corners, first, count, after) {
        of.asked.push({ by, indices, from, corners, first, count, after });
      },
      // and of as many as a buffer says, at its word `at`
      drawFrom(by, indices, counts, at, after) {
        of.asked.push({ by, indices, counts, at, count: 1, after });
      },
      // runs at once, and so ahead of the frame that is being drawn
      // `deep` is 1 of a grid of two ways. With `counts`, a buffer,
      // the groups to run are the three words at its word `at`, and
      // every cell of them is run.
      compute(by, ...run) {
        const s = of.shaders[by];
        if (!s?.computes) throw new Error(`no shader ${by} computes`);
        const waiting = waitsForGpu && waitFor([[s]]);
        return waiting ? waiting.then(() => computeNow(by, ...run))
          : computeNow(by, ...run);
      },
    };
    function passRun(said) {
    const colors = said.colors.map((c) => of.buffers.get(c.id));
    const depth = of.buffers.get(said.depth);
    if (colors.some((c) => !c?.texture)) {
      throw new Error('a pass draws on what is no texture');
    }
    const channel = (shift) => ((said.clear >>> shift) & 255) / 255;
    const load = said.clear === -1 ? 'load' : 'clear';
    // the pass is timed for the first of its shaders that asked
    const asked = said.draws.find((d) => of.shaders[d.by]?.timed);
    const clock = asked && timing(of.shaders[asked.by], asked.by);
    const view = (has, c) => has.texture.createView({
      dimension: '2d', baseMipLevel: c.level, mipLevelCount: 1,
      baseArrayLayer: c.layer, arrayLayerCount: 1,
    });
    const encoder = device.createCommandEncoder();
    const drawing = encoder.beginRenderPass({
      colorAttachments: colors.map((has, k) => ({
        view: view(has, said.colors[k]),
        ...(k === 0 && said.resolve ? {
          resolveTarget:
            view(of.buffers.get(said.resolve.id), said.resolve),
        } : {}),
        clearValue: {
          r: channel(16), g: channel(8), b: channel(0), a: channel(24),
        },
        loadOp: load, storeOp: 'store',
      })),
      ...(depth?.texture ? {
        depthStencilAttachment: {
          view: depth.texture.createView(),
          ...(/depth/.test(depth.format) ? {
            depthClearValue: 1, depthLoadOp: load, depthStoreOp: 'store',
          } : {}),
          ...(/stencil/.test(depth.format) ? {
            stencilClearValue: 0, stencilLoadOp: load,
            stencilStoreOp: 'store',
          } : {}),
        },
      } : {}),
      ...(clock ? { timestampWrites: clock.writes } : {}),
    });
    // what it draws onto, each a level of a layer
    const onto = said.colors.map(({ level, layer }, k) => ({
      has: colors[k], level, layer,
    }));
    if (said.resolve) {
      onto.push({ ...said.resolve, has: of.buffers.get(said.resolve.id) });
    }
    if (depth?.texture) onto.push({ has: depth, level: 0, layer: 0 });
    for (const d of said.draws) {
      if (d.view) drawing.setViewport(...d.view);
      if (d.clip) drawing.setScissorRect(...d.clip);
      if (d.reference !== undefined) {
        drawing.setStencilReference(d.reference);
      }
      if (d.constant !== undefined) {
        const part = (shift) => ((d.constant >>> shift) & 255) / 255;
        drawing.setBlendConstant(
          [part(16), part(8), part(0), part(24)]);
      }
      if (d.by === undefined) continue;
      const own = of.shaders[d.by];
      if (!own || own.computes || own.broken || d.count < 1) continue;
      // where there is no color to give, a shader's are not asked
      if (colors.length && own.said.targets !== colors.length) {
        throw new Error(`a shader gives ${own.said.targets} colors, and `
                        + `its pass draws on ${colors.length} textures`);
      }
      const pipeline = pipelineOf(
        own, colors.map((c) => c.format), depth?.format,
        (colors[0] ?? depth).samples);
      if (!pipeline) continue;
      drawing.setPipeline(pipeline);
      drawing.setBindGroup(
        0, bound(of, own, pipeline, of.given, onto));
      drawn(drawing, of, own, d);
    }
    drawing.end();
    clock?.after(encoder);
    device.queue.submit([encoder.finish()]);
    clock?.then((ms) => of.told?.(clock.by, ms));
    }
    function computeNow(by, across, down, deep, numbers, counts, at) {
    const s = of.shaders[by];
    if (!s?.computes || s.broken || !s.pipeline) return;
    s.with ??= device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    s.grid ??= device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(s.with, 0, new Float32Array(numbers));
    device.queue.writeBuffer(
      s.grid, 0, new Uint32Array([across, down, deep, 0]));
    const clock = timing(s, by);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass(
      clock ? { timestampWrites: clock.writes } : undefined);
    pass.setPipeline(s.pipeline);
    pass.setBindGroup(0, bound(of, s));
    if (counts) {
      pass.dispatchWorkgroupsIndirect(of.buffers.get(counts), at * 4);
    } else {
      // in groups of cells, as the shader says they are
      pass.dispatchWorkgroups(
        Math.max(1, Math.ceil(across / s.group[0])),
        Math.max(1, Math.ceil(down / s.group[1])),
        Math.max(1, Math.ceil(deep / s.group[2])));
    }
    pass.end();
    clock?.after(encoder);
    device.queue.submit([encoder.finish()]);
    clock?.then((ms) => of.told?.(by, ms));
    }
  };

  // How the frame on the screen is drawn, as its app says (gpu-frame):
  // with so many samples to a pixel, 1 or 4, and with a depth for each
  // pixel or without. `kept` is the textures that it is drawn on
  // besides the screen, as big as the screen is.
  const FRAME_DEPTH = 'depth24plus';
  const framing = { samples: 1, depth: false, kept: null };

  function besideOf(target) {
    const { width, height } = target;
    const key = `${width} ${height} ${framing.samples} ${framing.depth}`;
    if (framing.kept?.key !== key) {
      framing.kept?.samples?.destroy();
      framing.kept?.depth?.destroy();
      framing.kept = {
        key,
        samples: framing.samples > 1 ? device.createTexture({
          size: [width, height], format, sampleCount: framing.samples,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        }) : null,
        depth: framing.depth ? device.createTexture({
          size: [width, height], format: FRAME_DEPTH,
          sampleCount: framing.samples,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        }) : null,
      };
    }
    return framing.kept;
  }

  // Takes what a frame brings to a layer (draw): rows of glyphs, and
  // the records that it is drawn of from here on, with their extras and
  // what was asked drawn with them.
  function brought(of, f) {
    const has = of.memories;
    if (f.drawn) {
      device.queue.writeBuffer(has.atlas, f.drawn.from * ATLAS_SIZE,
                               f.drawn.coverage);
    }
    if (!f.bytes) return;
    takeOver(of);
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
  const kept = [];              // the copies that a frame ends with
  // What a frame waits for before it is drawn, where the app can wait:
  // the pipelines of the shaders that it is drawn by, as frames are
  // drawn now (waitFor).
  function frameWaits(frame) {
    const needs = [];
    const on = [[format], framing.depth ? FRAME_DEPTH : null, framing.samples];
    for (const f of frame) {
      const of = layer(f.name);
      // a shader that waits to take another's place does so as it draws
      const at = (k) => (f.bytes && of.waiting[k]) || of.shaders[k];
      const drawing = f.bytes ? of.asked : of.drawing;
      for (const by of [at(f.bytes ? f.shader ?? 0 : of.shader),
                        ...drawing.map((d) => at(d.by))]) {
        if (by && !by.computes && by.said.targets === 1) {
          needs.push([by, ...on]);
        }
      }
    }
    return waitFor(needs);
  }

  // The last frame that was drawn on the screen, as it was given, if it
  // was small enough to keep: a frame the same as it, given when
  // nothing else that is drawn has changed, is not drawn again, and the
  // screen goes on showing the last. So an app whose picture stands
  // still costs its GPU nothing, nor the browser's thread that every
  // app's GPU shares with the screen's. What else changes what is
  // drawn: the size, a shader, what the app does on the GPU besides its
  // frame (gpuOf), a pipeline or an image that comes later.
  const KEPT_MOST = 1 << 20;            // bytes of records and extras
  let last = null;                      // { clear, layers }

  // Whether `n` bytes at `at` of `bytes`, a buffer or a view of one, are
  // those at `to` of `kept`, a view of its own.
  function sameBytes(kept, to, bytes, at, n) {
    const offset = (bytes.byteOffset ?? 0) + at;
    const wide = !((offset | to | n) & 3);
    const Of = wide ? Int32Array : Uint8Array;
    const a = new Of(kept.buffer, to, wide ? n >> 2 : n);
    const b = new Of(bytes.buffer ?? bytes, offset, wide ? n >> 2 : n);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function sameAsLast(frame, clear) {
    if (changed || !last || reader || !surface || last.clear !== clear
        || last.layers.length !== frame.length) return false;
    return frame.every((f, k) => {
      const was = last.layers[k];
      if (f.name !== was.name || f.drawn || `${f.view}` !== was.view) {
        return false;
      }
      // what its module asked of the GPU waits, and may be drawn with
      // this frame (inTurn)
      if (layer(f.name).held.length) return false;
      // a layer that is as it was last drawn
      if (!f.bytes) return true;
      const records = f.count * RECORD_BYTES;
      return !!was.bytes && (f.shader ?? 0) === was.shader
        && f.count === was.count && f.words === was.words
        && sameBytes(was.bytes, 0, f.bytes, f.recordsAt, records)
        && sameBytes(was.bytes, records, f.bytes, f.extrasAt, f.words * 4);
    });
  }

  // Keeps a frame that was drawn on the screen, to tell the next by.
  function keep(frame, clear) {
    let size = 0;
    for (const f of frame) {
      if (f.bytes) size += f.count * RECORD_BYTES + f.words * 4;
    }
    const had = last?.layers ?? [];
    last = size > KEPT_MOST ? null : {
      clear,
      layers: frame.map((f, k) => {
        const was = had[k]?.name === f.name ? had[k] : { bytes: null };
        const view = `${f.view}`;
        if (!f.bytes) return { ...was, name: f.name, view };
        const records = f.count * RECORD_BYTES;
        const n = records + f.words * 4;
        // in the room the layer had, if it is enough
        const bytes = was.bytes?.length >= n ? was.bytes : new Uint8Array(n);
        const from = f.bytes.buffer ?? f.bytes;
        const at = f.bytes.byteOffset ?? 0;
        bytes.set(new Uint8Array(from, at + f.recordsAt, records));
        bytes.set(new Uint8Array(from, at + f.extrasAt, f.words * 4),
                  records);
        return {
          name: f.name, view, shader: f.shader ?? 0, count: f.count,
          words: f.words, bytes,
        };
      }),
    };
  }

  function draw(frame, clear) {
    if (sameAsLast(frame, clear)) {
      state.frames++;
      spanned.skipped++;
      madeIn();
      answered();
      return;
    }
    changed = false;
    const channel = (shift) => ((clear >>> shift) & 255) / 255;
    const target = frameTarget();
    // the frame, in the top left corner of what it is drawn on
    const across = Math.min(target.width, pixels[0]);
    const down = Math.min(target.height, pixels[1]);
    // a frame that nobody will see, where frames are only read back and
    // nobody is reading, is not drawn: its layers are kept as they come,
    // for the next that is
    const seen = !options.headless || reader;
    const encoder = seen && device.createCommandEncoder();
    // what the frame is drawn on besides the screen, if its app said:
    // a texture with several samples to a pixel, which are made one on
    // the screen, and a depth for each pixel, the farthest as it begins
    const beside = seen && besideOf(target);
    const pass = seen && encoder.beginRenderPass({
      colorAttachments: [{
        view: (beside.samples ?? target).createView(),
        ...(beside.samples ? { resolveTarget: target.createView() } : {}),
        clearValue: {
          r: channel(16), g: channel(8), b: channel(0), a: channel(24),
        },
        loadOp: 'clear',
        storeOp: beside.samples ? 'discard' : 'store',
      }],
      ...(beside.depth ? {
        depthStencilAttachment: {
          view: beside.depth.createView(), depthClearValue: 1,
          depthLoadOp: 'clear', depthStoreOp: 'discard',
        },
      } : {}),
    });
    // a shader's pipeline for the frame as it is
    const framed = (by) => pipelineOf(
      by, [format], framing.depth ? FRAME_DEPTH : null, framing.samples);
    let count = 0;
    for (const f of frame) {
      const of = layer(f.name);
      const has = of.memories;
      if (f.drawn || f.bytes) inTurn(of, () => brought(of, f));
      const by = of.shaders[of.shader];
      if (!by || by.computes || by.broken || !has.records) continue;
      // its part of the screen, kept within the screen
      const within = (at, most) => Math.max(0, Math.min(most, Math.round(at)));
      const x = f.view ? within(f.view[0], across) : 0;
      const y = f.view ? within(f.view[1], down) : 0;
      const w = f.view ? within(f.view[2], across - x) : across;
      const h = f.view ? within(f.view[3], down - y) : down;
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
      // (a pipeline that is still being made draws nothing, and the
      // frame is drawn again once it is)
      const records = (from, to) => {
        const pipeline = framed(by);
        changed ||= !pipeline;
        if (to <= from || !pipeline) return;
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bound(of, by, pipeline));
        pass.draw(6, to - from, 0, from);
      };
      let from = 0;
      for (const d of of.drawing) {
        const to = Math.max(from, Math.min(d.after, of.count));
        records(from, to);
        from = to;
        const own = of.shaders[d.by];
        if (!own || own.computes || own.broken || d.count < 1) continue;
        if (own.said.targets !== 1) {
          console.error('ggg: a shader that gives several colors draws '
                        + 'on textures, in a pass, and not on the screen');
          continue;
        }
        const pipeline = framed(own);
        changed ||= !pipeline;
        if (!pipeline) continue;
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bound(of, own, pipeline));
        drawn(pass, of, own, d);
      }
      records(from, of.count);
    }
    state.frames++;
    state.records = count;
    // the parts of it that were asked for, as textures
    for (const f of frame) {
      for (const k of layer(f.name).keeps.splice(0)) {
        const to = seen && layer(f.name).buffers.get(k.id);
        if (!to) continue;
        if (to.format !== format || to.samples > 1) {
          console.error('ggg: a part of the frame is kept in a texture of '
                        + 'the format "screen", of one sample to a pixel');
          continue;
        }
        const w = Math.min(to.texture.width, across);
        const h = Math.min(to.texture.height, down);
        const within = (at, most) => Math.max(0, Math.min(most, at | 0));
        kept.push([
          { texture: target, origin: [
            within(k.x, across - w), within(k.y, down - h),
          ] },
          { texture: to.texture }, [w, h],
        ]);
      }
    }
    madeIn();
    if (!seen) {
      answered();
      return;
    }
    pass.end();
    for (const copy of kept.splice(0)) encoder.copyTextureToTexture(...copy);
    const reading = reader
      && readBack(encoder, target, across, down, reader);
    reader = null;
    device.queue.submit([encoder.finish()]);
    if (surface) keep(frame, clear);
    // How long the frame took to make: until the GPU has done what it
    // was given, as near as it says when. Where the GPU has a frame
    // waiting behind the one it is at, that is no longer than from
    // the one's being done to the next's. A place where the GPU's
    // answers come late has no such time.
    const since = turned;
    if (!place.late && --untimed < 0) {
      untimed = TIMED_EVERY - 1;
      device.queue.onSubmittedWorkDone().then(() => {
        const now = performance.now();
        tookIn(Math.min(now - since, finished ? now - finished : Infinity));
        finished = now;
      });
    }
    surface?.shown?.();
    answered();
    reading?.();
  }

  // ---- faces
  // The pictures that a desktop draws on canvases of the place's own,
  // beside its frame: its windows' bars, and what it has over them
  // (ggg/faces.schwa). Each is records and extras as a frame is, drawn
  // by the same shader with the same glyphs, over nothing: where it
  // draws nothing, what is under the canvas is seen. A desktop says all
  // of them at every frame, and one that is as it was is not drawn
  // again. What can't be drawn yet, its shader being made or its canvas
  // not there, is as it is said again, a frame later. Where frames are
  // only read back, so is a face (state.readFace).
  const faces = new Map();              // by number
  let facing = null;                    // the commands of those drawn that
                                        // the GPU is yet to be given

  // `drawn` is the glyphs' rows that are new, or null.
  function face(drawn, number, w, h, shader, recordsAt, count, extrasAt,
                words) {
    const of = layer('app');
    if (drawn) inTurn(of, () => brought(of, { drawn }));
    let f = faces.get(number);
    if (!f) {
      f = {
        bytes: null, count: 0, words: 0, shader: 0, w: 0, h: 0, era: -1,
        on: -1, screen: null, records: null, extras: null,
      };
      faces.set(number, f);
    }
    const records = count * RECORD_BYTES;
    const from = memory.buffer;
    if (!f.bytes || f.w !== w || f.h !== h || f.shader !== shader
        || f.count !== count || f.words !== words
        || !sameBytes(f.bytes, 0, from, recordsAt, records)
        || !sameBytes(f.bytes, records, from, extrasAt, words * 4)) {
      const n = records + words * 4;
      if (!(f.bytes?.length >= n)) f.bytes = new Uint8Array(2 * n);
      f.bytes.set(new Uint8Array(from, recordsAt, records));
      f.bytes.set(new Uint8Array(from, extrasAt, words * 4), records);
      Object.assign(f, { w, h, shader, count, words, era: -1 });
    }
    const on = surface && place.face?.(number, device, format, targetUsage);
    if (!on || (f.era === facesEra && f.on === on.era)) return;
    if (on.width < w || on.height < h) return;
    facing ??= device.createCommandEncoder();
    if (paintFace(f, on.texture, facing)) {
      f.era = facesEra;
      f.on = on.era;
    }
  }

  // Draws a face on the texture that `texture` gives, and returns
  // whether it could.
  function paintFace(f, texture, encoder) {
    const of = layer('app');
    const by = of.shaders[f.shader];
    if (!by || by.computes || by.broken || of.held.length) return false;
    const pipeline = pipelineOf(by, [format], null, 1);
    if (!pipeline) return false;
    const records = f.count * RECORD_BYTES;
    for (const [name, at, bytes] of [['records', 0, records],
                                     ['extras', records, f.words * 4]]) {
      if (!(f[name]?.size >= bytes)) {
        f[name]?.destroy();
        f[name] = device.createBuffer({
          size: Math.max(1024, 2 * bytes),
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
      }
      if (bytes) device.queue.writeBuffer(f[name], 0, f.bytes, at, bytes);
    }
    f.screen ??= device.createBuffer({
      size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(f.screen, 0,
                             new Float32Array([f.w, f.h, 0, 0]));
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: texture().createView(), clearValue: [0, 0, 0, 0],
        loadOp: 'clear', storeOp: 'store',
      }],
    });
    pass.setViewport(0, 0, f.w, f.h, 0, 1);
    pass.setScissorRect(0, 0, f.w, f.h);
    if (f.count) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bound(of, by, pipeline, f, [], new Map()));
      pass.draw(6, f.count);
    }
    pass.end();
    return true;
  }

  // Gives the GPU the faces that were drawn: before the app may wait,
  // since a canvas's texture is good only until then.
  function faced() {
    if (!facing) return;
    device.queue.submit([facing.finish()]);
    facing = null;
  }

  // Returns a face's pixels, as state.read does a frame's, or null for
  // one that there isn't.
  async function readFace(number) {
    const f = faces.get(number);
    if (!f?.bytes) return null;
    const texture = device.createTexture({
      size: [f.w, f.h], format, usage: targetUsage,
    });
    for (let k = 0; k < 100; k++) {
      const encoder = device.createCommandEncoder();
      if (paintFace(f, () => texture, encoder)) {
        const got = await new Promise((done) => {
          const reading = readBack(encoder, texture, f.w, f.h, done);
          device.queue.submit([encoder.finish()]);
          reading();
        });
        texture.destroy();
        return got;
      }
      await new Promise((done) => setTimeout(done, 20));
    }
    texture.destroy();
    return null;
  }
  state.readFace = readFace;

  // The frame that was drawn answers what the app was told of before
  // it: it was given to the screen, or where nobody sees the frames,
  // made.
  function answered() {
    if (!owing) return;
    timed(0, owing, owing * performance.now() - owingAt);
    owing = 0;
    owingAt = 0;
  }

  // Copies the frame on `target` to a buffer as part of the frame's
  // commands, and returns what to call once they are submitted: it hands
  // the pixels to whoever asked.
  function readBack(encoder, target, width, height, done) {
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

  // the module's bytes are kept if it is to be heard: its sound side
  // is made of them, in the device's thread. A session has none
  let bytes = options.session ? null
    : typeof from === 'string' || from instanceof URL
      ? await (await fetch(from)).arrayBuffer() : from;
  const module = bytes && await WebAssembly.compile(bytes);
  const section = (name) => (module
    ? WebAssembly.Module.customSections(module, name) : []);
  if (module && !WebAssembly.Module.exports(module)
    .some((e) => e.name === 'sound-fill')) bytes = null;
  // a module that asks to be given its memory says the memory's pages
  // in a section named "memory": at first and at most, if its threads
  // share the memory, or only at first
  const [wanted] = section('memory');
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
  // What the place tells of the apps that it runs, and of those it
  // hears of, for an app that watches them (ggg/watch.schwa): written
  // at `at` when it is new since the app was last given it, and fits.
  let watched = null;
  const watchRead = (at, room) => {
    const board = place.watch?.();
    if (!board || board === watched) return 0;
    const size = boardWrite(board, memory.buffer, at, room);
    if (size <= room) watched = board;
    return size;
  };

  // The module's sound, if it has any: what its game side says goes
  // there. A place may have nothing heard until a key or a button is
  // pressed, as a page does, and nothing of what is not seen. If the
  // sound stops, the app goes on without it.
  const sound = (bytes || options.session) && place.sound?.(bytes, {
    stopped: (reason) => console.error(`ggg: ${reason}`),
    log: (text) => console.log(new TextDecoder().decode(text)),
    why,
  });

  // the module's shader, in the language that this host's GPU takes
  const [shaded] = section('wgsl');
  if (shaded) shader('app', new TextDecoder().decode(shaded));
  else if (module && WebAssembly.Module.imports(module)
    .some((i) => i.module === 'gpu' && i.name === 'submit')) {
    throw new Error('it draws, and has no shader in WGSL, which this '
                    + 'host takes: it was built for another host, or for '
                    + 'none.');
  }

  // The app is what this thread calls of the module, wherever it runs:
  // resize, init, frame, pointer, key, wheel, and paste with a text.
  const [interruptible] = section('interruptible');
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
    let session = null;                 // the app, if it is a session
    // Gives the app what it asked of the GPU, once that has come: bytes
    // written where the module has room, and then its hook, with what
    // was asked for.
    const given = (id, at) => (bytes) => {
      if (!bytes) return;
      if (session) {
        session.read(id, at, bytes);
        return;
      }
      call(() => {
        const to = its.room(bytes.length);
        new Uint8Array(memory.buffer, to >>> 0, bytes.length).set(bytes);
        its.read(id, at, bytes.length / 4);
      });
    };
    let its = null;             // the module's exports, once it is made
    // its connections, which end with it (state.end)
    const handles = new Net();
    const network = netGroups(handles, () => memory, string);
    ends.push(() => handles.closeAll());
    const groups = {
      ...threadGroups(module, () => memory, stop, () => clock),
      gpu: {
        shading: () => SHADING_WGSL,
        submit(by, recordsAt, count, extrasAt, words, clear) {
          faced();
          const frame = [{
            name: 'app', shader: by, bytes: memory.buffer,
            // an address past 2 GB comes as a number below 0, here and below
            recordsAt: recordsAt >>> 0, count, extrasAt: extrasAt >>> 0,
            words, drawn: glyphs.drawn(),
          }];
          const waiting = waitsForGpu && frameWaits(frame);
          return waiting ? waiting.then(() => draw(frame, clear))
            : draw(frame, clear);
        },
        buffer(words) {
          gpuOf('app').buffer(++buffers, words);
          return buffers;
        },
        write: (id, at, from, words) => gpuOf('app').write(
          id, at, new Uint8Array(memory.buffer, from >>> 0, words * 4)),
        // the words come later, to the app's hook, as a pasted text
        // does: in room that the module gives
        read(id, at, words) {
          gpuOf('app').read(id, at, words).then(given(id, at));
        },
        'read-texture': (id, level, slice) => {
          gpuOf('app').readTexture(id, level, slice).then(given(id, level));
        },
        image(path) {
          const id = ++buffers;
          gpuOf('app').image(id, string(path)).then(given(id, 0));
          return id;
        },
        time: (by) => gpuOf('app').time(by),
        frame: (samples, depth) => gpuOf('app').frame(samples, depth),
        'frame-keep': (id, x, y) => gpuOf('app').frameKeep(id, x, y),
        'most-words': () => mostWords,
        // and the next frame is timed
        took() {
          untimed = 0;
          return took;
        },
        free: (id) => gpuOf('app').free(id),
        bind: (name, id) => gpuOf('app').bind(string(name), id),
        compute: (by, across, down, a, b, c, d) =>
          gpuOf('app').compute(by, across, down, 1, [a, b, c, d]),
        'compute-deep': (by, across, down, deep, a, b, c, d) =>
          gpuOf('app').compute(by, across, down, deep, [a, b, c, d]),
        'compute-by': (by, counts, at, a, b, c, d) => gpuOf('app').compute(
          by, 0xffffffff, 0xffffffff, 0xffffffff, [a, b, c, d], counts, at),
        draw: (...what) => gpuOf('app').draw(...what),
        'draw-by': (...what) => gpuOf('app').drawBy(...what),
        'draw-from': (...what) => gpuOf('app').drawFrom(...what),
        'pass-draw-by': (...what) => gpuOf('app').passDrawBy(...what),
        'pass-draw-from': (...what) => gpuOf('app').passDrawFrom(...what),
        'pass-view': (...what) => gpuOf('app').passView(...what),
        'pass-clip': (...what) => gpuOf('app').passClip(...what),
        'pass-stencil': (...what) => gpuOf('app').passStencil(...what),
        'pass-constant': (...what) => gpuOf('app').passConstant(...what),
        texture(kind, w, h, deep, levels, samples, volume) {
          gpuOf('app').texture(++buffers, string(kind), w, h, deep, levels,
                               samples, volume);
          return buffers;
        },
        paint: (id, level, layer, from, bytes, w, h) => gpuOf('app').paint(
          id, level, layer,
          new Uint8Array(memory.buffer, from >>> 0, bytes), w, h),
        mips: (id) => gpuOf('app').mips(id),
        pass: (...what) => gpuOf('app').pass(...what),
        'pass-also': (...what) => gpuOf('app').passAlso(...what),
        'pass-resolve': (...what) => gpuOf('app').passResolve(...what),
        'pass-draw': (...what) => gpuOf('app').passDraw(...what),
        'pass-end': () => {
          const fresh = glyphs.drawn();
          if (fresh) gpuOf('app').glyphs(fresh);
          return gpuOf('app').passEnd();
        },
      },
      font: { load: glyphs.load, glyph: glyphs.glyph, reset: glyphs.reset },
      clip: {
        offer: (s) => {
          offered = string(s);
          place.offered?.(offered);
        },
      },
      file: filesOf(files, string, () => memory),
      args: argsOf(options.args ?? [], () => memory),
      net: network.net,
      sound: {
        // a copy: the bytes are the module's to write over
        send: (at, n) => sound?.say(
          new Uint8Array(memory.buffer, at >>> 0, n).slice()),
      },
      watch: { read: watchRead },
      // what an app that is a desktop has done with the windows of its
      // apps (ggg/windows.schwa), where the place has them: a table of
      // them, each a win-place with its win-look; the keys it keeps; an
      // app to open for a window; a window's number; whether the page
      // is to have the whole screen; and a face, which is drawn here
      windows: {
        show: (at, n, keys) => {
          const look = (of) => {
            if (!of) return null;
            const [ground, edge, , , shade] = new Uint32Array(
              memory.buffer, of, 7);
            const [, , line, round, , fall, blur] = new Float32Array(
              memory.buffer, of, 7);
            return { ground, edge, line, round, shade, fall, blur };
          };
          place.windows?.({
            show: Array.from({ length: n }, (_, k) => {
              const from = at + 32 * k;
              const [x, y, w, h, bar] = new Float32Array(
                memory.buffer, from + 4, 5);
              const [away, of] = new Int32Array(memory.buffer, from + 24, 2);
              return {
                number: new Int32Array(memory.buffer, from, 1)[0],
                x, y, w, h, bar, away: !!away, look: look(of),
              };
            }),
            keys,
          });
        },
        face: (...what) => face(glyphs.drawn(), ...what),
        keep: (at, n) => place.windows?.({
          keep: Array.from({ length: n }, (_, k) =>
            [...new Int32Array(memory.buffer, at + 8 * k, 2)]),
        }),
        open: (file, of) => place.windows?.({ open: string(file), of }),
        close: (window) => place.windows?.({ close: window }),
        stop: (window) => place.windows?.({ stop: window }),
        'full-screen': (is) => place.windows?.({ whole: !!is }),
      },
      // what a console asks of the session of another window
      // (ggg/sessions.schwa)
      sessions: {
        join: (of) => place.sessions?.({ join: of }),
        ask: (of, what, text) => place.sessions?.({
          ask: of, what, text: string(text),
        }),
        stop: (of) => place.sessions?.({ stop: of }),
      },
    };
    groups.host.random = network.random;
    groups.host.pointer = (how) => place.cursor(how);
    groups.host.latency = latency;
    // the place goes to another app, as it is otherwise
    groups.host.open = (name) => place.open(string(name));
    if (options.session) {
      // a session's pieces, each made with these groups and with what
      // the pieces before it export, the session's own group "host" in
      // place of some of this one's; and its memory is the app's
      // what it asks of the GPU that may need a pipeline still being
      // made waits for it, and nothing else of the session's runs
      // meanwhile (pipelineOf)
      const gpuWaits = { ...groups.gpu };
      if (waitsForGpu) {
        for (const name of ['submit', 'compute', 'compute-deep',
                            'compute-by', 'pass-end']) {
          gpuWaits[name] = new WebAssembly.Suspending((...what) => {
            faced();
            return groups.gpu[name](...what);
          });
        }
      }
      session = options.session({
        imports(piece, shared, kept) {
          memory = shared;
          return importsOf(piece, {
            ...groups, ...kept, host: { ...groups.host, ...kept.host },
            gpu: gpuWaits,
          }, shared);
        },
        shader: (text) => shader('app', text),
      });
      layer('app').told = (by, ms) => session.timed({ by, ms });
      return session;
    }
    const instance = await WebAssembly.instantiate(
      module, importsOf(module, groups, memory));
    const made = instance.exports;
    its = made;
    memory = made.memory;
    state.exports = made;
    // a shader's run that was asked to be timed, to the app's hook
    layer('app').told = (by, ms) => call(() => made.timed?.(by, ms));
    // a browser's first thread may not sleep; and wherever this is,
    // the thread that has the keys is not to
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
      keyUp: (key, held) => made['key-up'] && call(made['key-up'], key, held),
      wheel: (dx, dy) => call(made.wheel, dx, dy),
      paste(text) {
        const bytes = new TextEncoder().encode(text);
        call(() => {
          // the room first: the module's memory may grow to give it,
          // and its bytes are then another buffer than they were
          const at = made.room(bytes.length);
          new Uint8Array(memory.buffer, at >>> 0, bytes.length).set(bytes);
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
    let watching = false;               // it asked what the place tells
                                        // of the apps (watchRead)
    let asked = false;                  // a frame is asked for
    let framed = null;                  // who waits for it to be drawn
    const raise = () => {
      for (const word of words) Atomics.or(word, 0, 2);
    };
    const send = (what) => {
      // an app that stopped is told nothing more
      if (state.stopped) return;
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
          const { layer: of, op, args } = data.gpu;
          inTurn(layer(of), () => {
            try {
              const done = gpuOf(of)[op](...args);
              // a buffer's words, a texture's or an image's size go back
              // to the module, when they come
              if (op === 'read' || op === 'readTexture' || op === 'image') {
                done.then((bytes) => bytes && send({
                  read: {
                    layer: of, id: args[0], bytes,
                    at: op === 'image' ? 0 : args[1],
                  },
                }));
              }
            } catch (e) {
              console.error(`ggg: ${e.message}`);
            }
          });
        }
        else if (data.frame) {
          // a frame that can't be drawn stops the app, as it does one
          // that runs in the page's own thread; and it is answered, so
          // that nothing waits for it; and is timed, if the app asked
          // how long one took
          if (data.frame.timed) untimed = 0;
          try {
            draw(data.frame.layers, data.frame.clear);
          } catch (e) {
            stop(why(e));
          }
          answered();
        } else if (data.idle) answered();
        else if (data.watching) watching = true;
        else if (data.offer !== undefined) offered = data.offer;
        else if (data.sound) sound?.say(data.sound);
        else if (data.pointer !== undefined) place.cursor(data.pointer);
        else if (data.word) {
          words.push(new Int32Array(data.word.buffer, data.word.at, 1));
          stops ||= data.word.stops;
        } else if (data.begun) yes();
        else if (data.failed) no(new Error(data.failed));
        else if (data.stopped) stop(data.stopped);
      };
    });
    worker.postMessage({
      module, memory, stepped: !!options.stepped, mostWords,
      args: options.args ?? [],
      // where the tree's files are, for a module that reads them
      files: new URL(options.files ?? '../..', import.meta.url).href,
    });
    for (const of of ['app', 'pane']) {
      layer(of).told = (by, ms) => send({ timed: { layer: of, by, ms } });
    }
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
        turned = performance.now();
        // and what the place tells of the apps, if it is new
        const board = watching && place.watch?.();
        const fresh = board && board !== watched ? { board } : {};
        if (board) watched = board;
        send({ call: 'frame', args: [t], took, latency: lateness(),
               ...fresh });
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
      key(key, held, again) {
        // where what runs can't be made to wait while its app sees to
        // the keys, Escape and Control-G stop it from here: bit 1.
        // Elsewhere bit 16 only says that such a key was pressed. Where
        // one is pressed and what runs hasn't looked since the last, it
        // is stopped at once
        if (key === 27 || (key === 103 && (held & 10))) {
          for (const word of words) raiseStop(word, stops ? 1 : 16, again);
        }
        send({ call: 'key', args: [key, held] });
      },
      keyUp: (key, held) => send({ call: 'key-up', args: [key, held] }),
      wheel: (dx, dy) => send({ call: 'wheel', args: [dx, dy] }),
      paste: (text) => send({ paste: text }),
    };
  }

  // The app is told its size in the place's own measure, and how many
  // of the screen's pixels there are to one of that.
  function sized() {
    const [w, h, scale] = place.size();
    changed = true;
    pixels = [Math.max(1, Math.round(w * scale)),
              Math.max(1, Math.round(h * scale))];
    return [w, h, scale];
  }
  app.resize(...sized());
  await app.init();

  // What happens at the place is the app's to be told.
  place.listen({
    resized: () => app.resize(...sized()),
    // each with when it happened, if it is the app's to see
    pointer(what, x, y, button, when) {
      app.pointer(what, x, y, button);
      told(when);
    },
    key(key, held, when, again) {
      app.key(key, held, again);
      told(when);
    },
    keyUp(key, held, when) {
      app.keyUp(key, held);
      told(when);
    },
    wheel(dx, dy, when) {
      app.wheel(dx, dy);
      told(when);
    },
    // a paste is the app's to put where it will
    paste(text, when) {
      app.paste(text);
      told(when);
    },
    // a copy or a cut takes what the app last offered
    offered: () => offered,
    woke: () => sound?.wake(),
    hidden: (is) => sound?.hide(is),
  });

  if (options.stepped) {
    state.step = async (t) => {
      clock = t;
      turned = performance.now();
      await app.frame(t);
    };
  } else {
    const frame = (t) => {
      if (state.stopped) return;
      turned = performance.now();
      spanned.times.push(t);
      app.frame(t);
      if (state.stopped) return;
      // with no screen to show a frame on, nothing holds the next one
      // back until the GPU has done this one's work: so that is waited
      // for, or what an app asks of the GPU each frame would pile up,
      // and what it asks to read would never come
      if (options.headless) {
        device.queue.onSubmittedWorkDone().then(() => {
          // and so long the frame took to make
          tookIn(performance.now() - turned);
          place.frame(frame);
        });
      } else place.frame(frame);
    };
    place.frame(frame);
  }
  // for a test: what the app would be sent
  // a layer given shaders as a module gives them, for a test
  state.shader = shader;
  state.app = app;
  state.sound = sound;
  return state;
}
