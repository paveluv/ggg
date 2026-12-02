// tools/console-film.js - what is done at the console for a film of it:
// a thing drawn; set moving, and changed as it moves, each by bringing
// the statement back with Up and changing a little of it; then a
// drawing made of a constant, by way of another constant and an inline
// function, and the first constant changed, which has the three made
// of it recompiled; a click on one of them, among what the session
// has; and a statement that never ends, stopped.
//
//   node --experimental-websocket tools/shot.mjs console \
//     --size 1280x720 --scale 1.5 --film out/console.mp4 \
//     --eval "$(cat tools/console-film.js)"
//
// It is JavaScript for the console's page, which tools/shot.mjs runs
// there: the keys are sent as a host sends them, by the film's own
// clock, and as someone types them, no two as far apart. The times are
// drawn from a number that is the same each time, so the film is too.
(async () => {
  const sleep = (ms) => (window.film ? film.wait(ms)
    : new Promise((r) => setTimeout(r, ms)));
  let seed = 20261202;
  const drawn = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (least, most) => least + (most - least) * drawn();

  // The keys: a letter is itself, and these have numbers of their own
  // (ggg/shell.schwa); held with Control, a key's second number is 2.
  const LEFT = 1, UP = 3, BACKSPACE = 8, RETURN = 13, ESCAPE = 27;
  const DELETE = 127, CONTROL = 2;

  // Types a text as it is typed: a key takes the time it takes to find,
  // longer at a new word and for a sign that wants Shift, less for the
  // key that was just pressed; and now and then there is a thought.
  const type = async (text) => {
    let before = '';
    for (const c of text) {
      let ms = between(45, 105);
      if (c === before) ms = between(40, 65);
      else if (before === ' ') ms += between(20, 90);
      if ('()[]#*+!'.includes(c) && c !== before) ms += between(10, 50);
      if (drawn() < 0.04) ms += between(220, 480);
      await sleep(ms);
      ggg.app.key(c.codePointAt(0), 0);
      before = c;
    }
  };
  // Presses a key so many times, as a key is pressed again and again.
  const press = async (key, mods = 0, times = 1, least = 110, most = 190) => {
    for (let i = 0; i < times; i++) {
      await sleep(between(least, most));
      ggg.app.key(key, mods);
    }
  };
  const enter = async () => {
    await press(RETURN, 0, 1, 180, 420);
    await sleep(between(250, 400));
  };
  // Enters a statement, a line at a time, after a moment's thought.
  const say = async (...lines) => {
    await sleep(between(300, 700));
    for (const line of lines) {
      await type(line);
      await enter();
    }
  };
  // Brings back the statement that was entered so many before.
  const back = (statements) => press(UP, 0, statements, 260, 420);

  // The mouse is somewhere out of the way until it is wanted. Without
  // a film there is no pointer to see, and a click is only a click.
  const rest = () => window.film?.place(1130, 668);
  const click = async (x, y) => {
    if (window.film) {
      await film.move(x, y, 950);
      await sleep(between(180, 320));
      await film.click();
    } else {
      ggg.app.pointer(1, x, y, 0);
      ggg.app.pointer(2, x, y, 0);
    }
  };

  rest();
  await sleep(1000);
  // something to look at
  await say('(impl (app-draw [w f32] [h f32])',
            '(fill-circle (* w 0.5) (/ h 2.0) 60.0 (rgb #xffc857)))');
  await sleep(1500);
  // something for it to move by; and the drawing brought back, which
  // is two statements up, to have it drawn there: 0.5 becomes x
  await say('(var x f32 0.5)');
  await sleep(500);
  await back(2);
  await sleep(500);
  await press(LEFT, CONTROL, 7);
  await sleep(350);
  await press(DELETE, 0, 3, 90, 150);
  await type('x');
  await enter();
  await sleep(900);
  // and x made to change, with which it moves
  await say('(impl (app-frame [t f64])',
            '(set! x (+ 0.5 (* 0.35 (sin (f32 (/ t 500.0)))))))');
  await sleep(2800);
  // changed as it moves: two statements up again, and one letter of it
  await back(2);
  await sleep(500);
  await press(LEFT, CONTROL, 3);
  await sleep(300);
  await press(DELETE);
  await type('9');
  await enter();
  await sleep(2800);
  // one thing made of another: how many boxes, how far apart that puts
  // them, where each one's top is, and the drawing of them
  await say('(const boxes 5)');
  await say('(const step (/ 390.0 boxes))');
  await say('(func inline (top [i i32]) -> f32 (+ 20.0 (* step (f32 i))))');
  await say('(impl (app-draw [w f32] [h f32])',
            '(fill-box 0.0 0.0 w h (rgb #x10203a))',
            '(for (i 0 boxes)',
            '(fill-round-box (- (* w x) 50.0) (top i) 100.0 (* step 0.7)',
            '(rgb #x4fd1c5) 12.0)))');
  await sleep(2500);
  // and the first of them changed, four statements up: the rest are
  // recompiled, in turn
  await back(4);
  await sleep(450);
  await press(LEFT);
  await press(BACKSPACE);
  await type('8');
  await enter();
  await sleep(3000);
  await back(1);
  await sleep(400);
  await press(LEFT);
  await press(BACKSPACE);
  await type('3');
  await enter();
  await sleep(2500);
  // what the session has: a click on its fourth, which is step
  await click(900, 541);
  await sleep(3500);
  // a statement that never ends, stopped with Escape
  await say('(func (spin) (loop again (br again)))');
  await say('(spin)');
  await sleep(2500);
  await press(ESCAPE);
  await sleep(2500);
})()
