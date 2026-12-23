// tests/rewrite.js - what the browser's host does with the shaders that
// a session gives it as it draws:
//
//   - a statement that makes one shader another has that one made
//     again, and no other: a session gives its host what is new or
//     another, and the host makes what it is given;
//   - a text that the GPU refuses, given for a shader that draws,
//     leaves that shader drawing as it did;
//   - a shader that is new and refused is not drawn with, so the
//     frame that asks for it is drawn without it, and is not lost;
//   - a library that fills a hook, (ggg image), has its pool bound by
//     the hook as each frame of the session's is presented, and drawn
//     by the shader that asks for it;
//   - and a shader that draws, given in place of one, draws from the
//     session's next frame on: the frame that the pane has until then
//     was made for the one there was, and is drawn by it, though the
//     new one asks for a memory that the next frame binds;
//   - what a statement does once, a run or a pass, right after a
//     shader was changed, is done by the shader as it is then, though
//     the GPU is still at its text; by the one there was, if the GPU
//     refuses the text; and a frame that comes meanwhile is drawn
//     after, with the glyphs that came with it;
//   - and a paint that a statement which only runs is the first to use
//     is in the shader that it draws with, once, and the shader is not
//     made again for the next that uses it.
//
// It is JavaScript for the console's page, which tools/shot.mjs runs
// there (tests/programs.sh). It throws at what is not so, and logs a
// line if all is.
(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const until = async (what, wrong) => {
    for (let i = 0; i < 200; i++) {
      if (await what()) return;
      await wait(50);
    }
    throw new Error(wrong);
  };
  // a statement, pasted and entered
  const say = (text) => {
    ggg.app.paste(text);
    ggg.app.key(13, 0);
  };
  // the color of a pixel of the pane, where the session draws; or why
  // no frame comes
  const color = async () => {
    const read = await Promise.race([ggg.read(), wait(2000)]);
    if (!read) return ggg.stopped ? `stopped: ${ggg.stopped}` : 'no frame';
    const { width, height, data } = read;
    const at = 4 * (Math.round(0.75 * width)
                    + width * Math.round(0.3 * height));
    return data.slice(at, at + 3).join(' ');
  };
  const drawn = (wanted) => async () => (await color()) === wanted;
  const stays = async (wanted, wrong) => {
    for (let i = 0; i < 3; i++) {
      const found = await color();
      if (found !== wanted) throw new Error(`${wrong}: ${found}`);
    }
  };

  // the app's shader, and the session's as it began
  await until(() => ggg.made >= 2, 'the session gave its host no shader');
  await wait(300);

  // a paint of the session's: the shader that draws records is another
  let made = ggg.made;
  say('(func (red [p f32x2] [with f32x4]) -> f32x4 (f32x4 1.0 0.0 0.0 1.0))\n'
      + '(impl (app-draw [w f32] [h f32])\n'
      + '  (fill-box 0.0 0.0 w h (shaded red 0.0 0.0 0.0 0.0)))');
  await until(drawn('255 0 0'), 'the pane is not painted by a function');
  if (ggg.made !== made + 1) {
    throw new Error(`${ggg.made - made} shaders were made for a paint`);
  }

  // a shader that computes, which is new: the one that draws is as it
  // was, and is not made again
  made = ggg.made;
  say('(shader-memory cells i32)\n'
      + '(func (fill [x i32] [y i32]) (i32.store (+ cells x) y))\n'
      + '(shader filling fill)');
  await until(() => ggg.made > made, 'a shader that computes is not given');
  await wait(300);
  if (ggg.made !== made + 1) {
    throw new Error(`${ggg.made - made} shaders were made for one`);
  }

  // a text that is no shader, for the shader that draws records: it
  // is refused, and the pane is drawn as it was
  let refused = ggg.refused;
  ggg.shader('pane', '//! shader 0 rec-shader draws\nfn broken( {\n');
  await until(() => ggg.refused === refused + 1,
              'the GPU took a text that is no shader');
  await stays('255 0 0', 'a refused text is in a shader\'s place');

  // and one for a shader that is new: what draws with it is drawn
  // without it
  refused = ggg.refused;
  ggg.shader('pane', '//! shader 9 broken draws\nfn broken( {\n');
  await until(() => ggg.refused === refused + 1,
              'the GPU took a text that is no shader, for a new one');
  say('(impl (app-draw [w f32] [h f32])\n'
      + '  (fill-box 0.0 0.0 w h (rgb #x00ff00))\n'
      + '  (draw-with 9 1))');
  await until(drawn('0 255 0'), 'a frame is lost to a shader that is none');
  await stays('0 255 0', 'a frame is lost to a shader that is none');

  // a library whose paint reads a memory of its own: the shader that
  // draws records asks for the pool of (ggg image) once a statement
  // draws by way of the library, and the pool is bound as the
  // session's next frame is presented
  say('(import (ggg image))');
  await wait(300);
  say('(impl (app-draw [w f32] [h f32])\n'
      + '  (fill-box 0.0 0.0 w h (rgb #x0000ff)))');
  const why = 'a shader that asks for a memory drew a frame before it';
  for (let i = 0; i < 100 && (await color()) !== '0 0 255'; i++) {
    await wait(50);
  }
  await stays('0 0 255', why);

  // a paint that reads a memory, which the statement that gives it
  // binds as the session's next frame is drawn
  say('(begin\n'
      + ' (shader-memory tint f32)\n'
      + ' (var tint-buf i32 0)\n'
      + ' (func (tinted [p f32x2] [with f32x4]) -> f32x4\n'
      + '   (f32x4 1.0 1.0 (^ tint) 1.0))\n'
      + ' (impl (app-draw [w f32] [h f32])\n'
      + '   (when (= tint-buf 0)\n'
      + '     (set! tint-buf (gpu-buffer 1))\n'
      + '     (gpu-bind tint tint-buf))\n'
      + '   (fill-box 0.0 0.0 w h (shaded tinted 0.0 0.0 0.0 0.0))))');
  for (let i = 0; i < 100 && (await color()) !== '255 255 0'; i++) {
    await wait(50);
  }
  await stays('255 255 0', why);

  // What is done once. The session keeps what it reads back: two words
  // of a buffer that a shader writes, and a texel of a texture that a
  // paint is drawn onto; and how often it read the texture. It paints a
  // row with each, 20 pixels high.
  const rows = async () => {
    const { width, data } = await ggg.read();
    return [0, 1, 2, 3].map((k) => {
      const at = 4 * (Math.round(0.75 * width) + width * (20 * k + 10));
      return data.slice(at, at + 3).join(' ');
    });
  };
  say('(import (ggg onto))\n'
      + '(shader-memory found i32)\n'
      + '(func (worth) -> i32 1)\n'
      + '(func (mark [x i32] [y i32] [with f32x4])\n'
      + '  (i32.store (+ found (i32 (lane with 0))) (worth)))\n'
      + '(shader marking mark)\n'
      + '(func (stain [p f32x2] [with f32x4]) -> f32x4\n'
      + '  (f32x4 0.0 0.0 0.0 1.0))\n'
      + '(var found-buf i32 0)\n'
      + '(var sheet i32 0)\n'
      + '(buffer seen i32 4)\n'
      + '(buffer big font 1)\n'
      + '(func (stain-sheet)\n'
      + '  (draw-onto (sheet 8 8 0)\n'
      + '    (fill-box 0.0 0.0 8.0 8.0 (shaded stain 0.0 0.0 0.0 0.0)))\n'
      + '  (gpu-read-texture sheet 0 0))\n'
      + '(func (draw-seen [w f32])\n'
      + '  (for (k 0 4)\n'
      + '    (fill-box 0.0 (* 20.0 (f32 k)) w 20.0\n'
      + '              (bit-or #xff000000\n'
      + '                      (bit-and #xffffff (i64 (^ (+ seen k))))))))\n'
      + '(impl (app-read [buffer i32] [at i32] [from (@ i32)] [words i32])\n'
      + '  (cond [(= buffer sheet)\n'
      + '         (set! (^ (+ seen 2)) (^ from))\n'
      + '         (inc! (^ (+ seen 3)))]\n'
      + '        [else (set! (^ seen) (^ from))\n'
      + '              (set! (^ (+ seen 1)) (^ (+ from 1)))]))\n'
      + '(impl (app-draw [w f32] [h f32]) (draw-seen w))\n'
      + '(begin (set! found-buf (gpu-buffer 2))\n'
      + '       (gpu-bind found found-buf)\n'
      + '       (set! sheet (gpu-texture "rgba8unorm" 8 8))\n'
      + '       (font-init! big "monospace" 90.0 400))\n'
      + '(stain-sheet)');
  let reads = 1;
  const read = async () => (await rows())[3] === `0 0 ${reads}`;
  await until(read, 'the session does not read back what it drew');

  // in one go: two texts of the shader that computes, each run once
  // before the next is given, and one of the shader that draws records,
  // with a pass that draws by it once
  const once = async (told, texts, wanted) => {
    say(`${texts}\n(gpu-read found-buf 0 2)\n(stain-sheet)`);
    told();
    reads++;
    await until(read, 'what was asked with a shader\'s text is not done');
    const found = (await rows()).slice(0, 3).join(', ');
    if (found !== wanted) {
      throw new Error('what is done once is not done by the shader as it '
                      + `was then: ${found} and not ${wanted}`);
    }
  };
  for (let i = 2; i < 7; i++) {
    await once(() => {},
               `(func (worth) -> i32 #x${i}0${i}000)\n`
               + '(gpu-compute marking 1 1 0.0 0.0 0.0 0.0)\n'
               + `(func (worth) -> i32 #x0000${i}0)\n`
               + '(gpu-compute marking 1 1 1.0 0.0 0.0 0.0)\n'
               + '(func (stain [p f32x2] [with f32x4]) -> f32x4\n'
               + `  (f32x4 ${i / 5 - 0.2} 0.0 1.0 1.0))`,
               `${16 * i} ${16 * i} 0, 0 0 ${16 * i}, 255 0 ${51 * (i - 1)}`);
  }

  // and with a text that the GPU refuses
  refused = ggg.refused;
  await once(() => ggg.shader('pane',
                              '//! shader 0 rec-shader draws\nfn no( {\n'),
             '(gpu-compute marking 1 1 0.0 0.0 0.0 0.0)',
             '0 0 96, 0 0 96, 255 0 255');
  if (ggg.refused !== refused + 1) {
    throw new Error('the GPU took a text that is no shader');
  }

  // and with a paint that nothing used before: the statement that draws
  // with it defines nothing, and has the shader made with it, the first
  // time and no more
  made = ggg.made;
  say('(func (fresh [p f32x2] [with f32x4]) -> f32x4\n'
      + '  (f32x4 (lane with 0) 1.0 0.0 1.0))');
  for (const [red, wanted] of [['0.2', '0 255 51'], ['0.4', '0 255 102']]) {
    say('(draw-onto (sheet 8 8 0)\n'
        + `  (fill-box 0.0 0.0 8.0 8.0 (shaded fresh ${red} 0.0 0.0 0.0)))`);
    say('(gpu-read-texture sheet 0 0)');
    reads++;
    await until(read, 'the session does not read back what it drew');
    const [, , found] = await rows();
    if (found !== wanted) {
      throw new Error('a statement that only runs draws without its paint: '
                      + `${found} and not ${wanted}`);
    }
    if (ggg.made !== made + 1) {
      throw new Error(`${ggg.made - made} shaders were made for a paint `
                      + 'that a statement only ran with');
    }
  }

  // A frame that comes while the GPU is at a text. The page gives texts
  // for another shader of the session's, each before the GPU is done
  // with the one before, while a statement draws with a shader of its
  // own, and a letter that no frame had: its rows of the atlas come
  // with that one frame. Any frame that is drawn of the new records has
  // both.
  const long = (k) => {
    const steps = Array.from({ length: 20 }, (_, i) => i);
    return '//! shader 20 long computes\n//! group 8 8 1\n'
      + '@group(0) @binding(0) var<storage, read_write> o: array<f32>;\n'
      + steps.map((i) => `fn step_${i}(x: f32) -> f32 {
           var y = x;
           for (var j = 0; j < 9; j++) { y = y * ${i}.5 + sin(y + ${k}.0); }
           return y;
         }\n`).join('')
      + '@compute @workgroup_size(8, 8) fn cs() {\n  var x = 1.0;\n'
      + steps.map((i) => `  x = step_${i}(x);\n`).join('')
      + '  o[0] = x;\n}\n';
  };
  const giving = (async () => {
    for (let k = 0; k < 30; k++) {
      ggg.shader('pane', long(k));
      await wait(10);
    }
  })();
  say('(func (whole [corner i32] [which i32]) -> f32x4\n'
      + '  (f32x4 (if (one-of corner 1 3 5) 1.0 -1.0)\n'
      + '         (if (one-of corner 2 4 5) 1.0 -1.0) 0.0 1.0))\n'
      + '(func (green [at f32x4]) -> f32x4 (f32x4 0.0 1.0 0.0 1.0))\n'
      + '(shader greening whole green)\n'
      + '(impl (app-draw [w f32] [h f32])\n'
      + '  (draw-with greening 1)\n'
      + '  (fill-box 0.0 0.0 w 20.0 (rgb #xffff00))\n'
      + '  (drop (draw-text 20.0 90.0 "W" (rgb #xffffff) big)))');
  const since = performance.now();
  for (let drawn = 0; drawn < 5;) {
    if (performance.now() - since > 10000) {
      throw new Error('no frame comes after one that waited for a shader');
    }
    const { width, height, data } = await ggg.read();
    const [first, painted] = [10, 30].map((y) => {
      const at = 4 * (Math.round(0.75 * width) + width * y);
      return data.slice(at, at + 3).join(' ');
    });
    if (first !== '255 255 0') continue;
    drawn++;
    if (painted !== '0 255 0') {
      throw new Error('a frame is drawn without what was asked drawn with '
                      + `it: ${painted}`);
    }
    let lit = 0;
    for (let y = 90; y < Math.min(200, height); y++) {
      for (let x = Math.round(width / 2) + 4; x < width; x++) {
        if (data[4 * (y * width + x)] > 200) lit++;
      }
    }
    if (lit < 300) throw new Error('a letter is lost while a shader is made');
  }
  await giving;
  console.log('rewrite: ok');
})()
