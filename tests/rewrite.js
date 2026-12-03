// tests/rewrite.js - what the browser's host does with the shaders that
// a session gives it as it draws:
//
//   - a statement that makes one shader another has that one made
//     again, and no other: a session gives its host what is new or
//     another, and the host makes what it is given;
//   - a text that the GPU refuses, given for a shader that draws,
//     leaves that shader drawing as it did;
//   - and a shader that is new and refused is not drawn with, so the
//     frame that asks for it is drawn without it, and is not lost.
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
  // the color of a pixel of the pane, where the session draws
  const color = async () => {
    const { width, height, data } = await ggg.read();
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
  say('(shader-memory cells)\n'
      + '(func (fill [x i32] [y i32]) (i32.store cells (shl x 2) y))\n'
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
  console.log('rewrite: ok');
})()
