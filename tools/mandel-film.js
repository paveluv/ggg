// tools/mandel-film.js - what is done at the console for a film of the
// Mandelbrot set, made there a statement at a time, and changed as it
// is drawn:
//
//   - how many steps a point takes to escape, a function that the
//     prompt answers on the CPU;
//   - a buffer of the GPU's, which the prompt is refused a look at, and
//     a shader that computes, which has that function for each pixel;
//     a paint that colors by what the shader wrote; and the two run
//     with each frame;
//   - the function brought back with Up and changed by one sign, which
//     is another set on the screen at once, and another answer at the
//     prompt; and changed back;
//   - the paint brought back and one of its numbers changed, which is
//     other colors at once;
//   - the constant that both are made of changed, and changed again;
//   - and the view drawn closer with each frame, to a point where the
//     set has a small copy of itself, and that copy one of its own;
//     and out again from the second, which is as far as the 32-bit
//     floats of a shader tell one pixel from the next.
//
//   node --experimental-websocket tools/shot.mjs console \
//     --size 1280x720 --scale 1.5 --film out/mandel.mp4 \
//     --eval "$(cat tools/mandel-film.js)"
//
// It is JavaScript for the console's page, which tools/shot.mjs runs
// there, as tools/console-film.js is: the keys are sent as a host sends
// them, by the film's own clock, and as someone types them. Without a
// film it runs at once, to see where it comes to: window.stopAt, the
// name of one of its parts, ends it there.
(async () => {
  const filmed = !!window.film;
  const sleep = (ms) => (filmed ? film.wait(ms)
    : new Promise((r) => setTimeout(r, Math.min(ms, 40))));
  let seed = 20261203;
  const drawn = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (least, most) => least + (most - least) * drawn();
  const LEFT = 1, UP = 3, BACKSPACE = 8, RETURN = 13, DELETE = 127;
  const CONTROL = 2;

  // Types a text as it is typed: no two keys as far apart, longer at a
  // new word and for a sign that wants Shift, and now and then a
  // thought.
  const type = async (text) => {
    let before = '';
    for (const c of text) {
      let ms = between(30, 72);
      if (c === before) ms = between(26, 46);
      else if (before === ' ') ms += between(10, 55);
      if ('()[]*+!<>'.includes(c) && c !== before) ms += between(5, 30);
      if (drawn() < 0.03) ms += between(160, 380);
      await sleep(ms);
      ggg.app.key(c.codePointAt(0), 0);
      before = c;
    }
  };
  const press = async (key, mods = 0, times = 1, least = 110, most = 190) => {
    for (let i = 0; i < times; i++) {
      await sleep(between(least, most));
      ggg.app.key(key, mods);
    }
  };
  const enter = async () => {
    await press(RETURN, 0, 1, 170, 380);
    await sleep(filmed ? between(260, 420) : 400);
  };
  // Enters a statement, a line at a time, after a moment's thought.
  const say = async (...lines) => {
    await sleep(between(320, 680));
    for (const line of lines) {
      await type(line);
      await enter();
    }
  };
  // Brings back the statement that was entered so many before, as the
  // key is pressed again and again, and goes so many words back in it.
  const back = async (statements, words) => {
    await sleep(between(350, 600));
    await press(UP, 0, statements, 85, 150);
    await sleep(between(450, 700));
    await press(LEFT, CONTROL, words, 75, 130);
    await sleep(between(300, 500));
  };
  const part = (name) => {
    if (window.stopAt === name) throw new Error(`stopped at ${name}`);
  };

  window.film?.place(1130, 668);
  await sleep(900);
  // how many steps, at most; and how many a point takes to escape
  await say('(const cap 200)');
  await say('(func (escape [cr f32] [ci f32]) -> i32',
            '(let ([zr 0.0] [zi 0.0] [n 0])',
            '(while (and (< n cap) (<= (+ (* zr zr) (* zi zi)) 4.0))',
            '(let ([r (+ (- (* zr zr) (* zi zi)) cr)])',
            '(set! zi (+ (* 2.0 (* zr zi)) ci)) (set! zr r))',
            '(inc! n)) n))');
  // which the prompt answers, on the CPU
  await say('(escape 1.0 1.0)');
  await sleep(600);
  await say('(escape -0.5 0.5)');
  await sleep(1000);
  // a buffer of the GPU's, where the CPU cannot look; and a shader
  // that fills it with that
  await say('(shader-memory counts)');
  await sleep(300);
  await say('(i32.load counts 0)');
  await sleep(1500);
  part('refused');
  await say('(func (mandel [x i32] [y i32] [with f32x4])',
            '(i32.store counts (shl (+ x (* y (i32 (lane with 3)))) 2)',
            '(escape (+ (lane with 0) (* (lane with 2) (f32 x)))',
            '(+ (lane with 1) (* (lane with 2) (f32 y))))))');
  await sleep(500);
  await say('(shader mandel-counts mandel)');
  await sleep(1200);
  // a paint that colors by what it wrote
  await say('(func (view [p f32x2] [with f32x4]) -> f32x4',
            '(let ([at (* p (lane with 1))]',
            '[n (i32.load counts (shl (+ (i32 (lane at 0))',
            '(* (i32 (lane at 1)) (i32 (lane with 0)))) 2))]',
            '[t (sqrt (/ (f32 n) (f32 cap)))] [u (- 1.0 t)])',
            '(if (>= n cap) (f32x4 0.0 0.0 0.0 1.0)',
            '(f32x4 (* 9.0 (* u (* t (* t t)))) (* 15.0 (* (* u u) (* t t)))',
            '(* 8.5 (* (* u (* u u)) t)) 1.0))))');
  await sleep(500);
  // the two, with each frame: how wide the view is in the plane, and
  // a count for every pixel of the screen
  await say('(var cells i32 0)');
  await say('(var span f32 3.4)');
  await say('(impl (app-draw [w f32] [h f32])',
            '(when (= cells 0) (set! cells (gpu-buffer (* 4096 4096)))',
            '(gpu-bind counts cells))',
            '(let ([across (* w gfx-scale)] [down (* h gfx-scale)]',
            '[step (/ span (* w gfx-scale))])',
            '(gpu-compute mandel-counts (i32 across) (i32 down)',
            '(- -1.7864402 (* step (* 0.2 across)))',
            '(* step (* -0.5 down)) step across)',
            '(fill-box 0.0 0.0 w h (shaded view across gfx-scale 0.0 0.0))))');
  await sleep(3200);
  part('drawn');

  // the function, eleven statements back: one sign in it, and it is
  // another set, in the shader that computes and at the prompt
  await back(11, 11);
  await type('-');
  await sleep(350);
  await enter();
  await sleep(3200);
  await say('(escape -0.5 0.5)');
  await sleep(1800);
  part('sign');
  // and back: the sign taken out again
  await back(2, 11);
  await press(DELETE, 0, 1, 200, 320);
  await sleep(300);
  await enter();
  await sleep(2400);
  part('back');

  // the paint, seven back: less blue in it
  await back(7, 9);
  await press(DELETE, 0, 3, 95, 160);
  await type('0.5');
  await sleep(350);
  await enter();
  await sleep(3200);
  part('paint');

  // fewer steps: what both are made of, so both shaders are rewritten
  await say('(const cap 30)');
  await sleep(3000);
  // and many more: the last statement again, with another number
  await sleep(between(300, 500));
  await press(UP, 0, 1, 200, 320);
  await sleep(400);
  await press(LEFT, 0, 1, 150, 240);
  await press(BACKSPACE, 0, 2, 120, 200);
  await type('900');
  await sleep(300);
  await enter();
  await sleep(3200);
  part('cap');

  // closer with each frame, to the point that the view is drawn about:
  // a copy of the set comes up there, and in it another, where the
  // view turns and comes out again
  await say('(var pace f32 0.99)');
  await say('(impl (app-frame [t f64])',
            '(when (< span 0.0012) (set! pace 1.01))',
            '(when (> span 3.4) (set! pace 0.99))',
            '(set! span (* span pace)))');
  await sleep(13600);
})()
