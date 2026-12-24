// tests/desktop.js - what tools/shot.mjs runs in host/web/desktop.html,
// with no desktop of its own (&desktop=), headless: two windows, each a
// session below the first, each an app typed as statements that keeps
// what it was last told, and draws a color of its own. The pointer is
// to go to the window it is over, the top one where two are, and the
// keys to the one last clicked; a window that is closed is to end its
// session and its worker, and leave the other drawing. A window's
// "stop" is to stop its app, between two frames or in code that never
// ends: it draws nothing and is told nothing of the keys, its session
// runs statements still, and "go on" has it draw again, told then of a
// key that was let go. A statement that never ends in a stopped window
// is to be broken off by the button too, and the window to stay stopped.
// A window made smaller keeps its canvas, and draws its next frame at
// its new size, in the canvas's corner. A window's bar says how it
// draws: frames a second and those missed, and how long the keys and
// the pointer took to be answered, which is more than none and less
// than a second; that it has drawn no frame while a statement runs; and
// once it draws again, that it missed frames.
// It logs "desktop: ok", or what went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (why) => {
    throw new Error(why);
  };
  // Waits for what a window says after `since`, of a kind (2 a value, 4
  // that it stopped), and returns it.
  async function said(number, since, kinds = [2, 4]) {
    for (let t = 0; t < 400; t++) {
      const got = ggg.heard.slice(since).find(
        (h) => h.number === number && kinds.includes(h.kind));
      if (got) return got.text;
      await sleep(25);
    }
    return fail(`window ${number} said nothing`);
  }
  // A statement for a window, and what it said of it.
  async function value(number, text) {
    const since = ggg.heard.length;
    await ggg.ask({ ask: 'use', n: number });
    const answer = await ggg.ask({ ask: 'statement', text });
    const wrong = answer.find(([what]) => what === 'error');
    if (wrong) fail(`${text}: ${wrong[1]}`);
    return said(number, since);
  }
  const app = (color) => `
    (import (ggg gfx) (ggg shell))
    (var seen-key i32 0)
    (var seen-up i32 0)
    (var seen-x f32 -1.0)
    (impl (app-key [key i32] [mods i32]) (set! seen-key key))
    (impl (app-key-up [key i32] [mods i32]) (set! seen-up key))
    (impl (app-pointer [what i32] [x f32] [y f32] [button i32])
      (when (= what pointer-down) (set! seen-x x)))
    (impl (app-draw [w f32] [h f32])
      (fill-box 0.0 0.0 w h (rgb ${color})))`;
  // a window below the first, with the app in it
  async function window_(color) {
    await ggg.ask({ ask: 'use', n: 0 });
    const made = await ggg.ask({ ask: 'child', text: '' });
    const number = Math.max(...ggg.windows.keys());
    const answer = await ggg.ask({ ask: 'statement', text: app(color) });
    const wrong = [...made, ...answer].find(([what]) => what === 'error');
    if (wrong) fail(wrong[1]);
    return ggg.windows.get(number);
  }
  // A click where (x, y) is on the page, by the browser's own mouse
  // (tools/shot.mjs), and what was there; a key, by its keyboard; and a
  // click on a button of a window's bar.
  async function click(x, y) {
    const under = document.elementFromPoint(x, y);
    await shot(`click:${Math.round(x)}:${Math.round(y)}`);
    return under;
  }
  const key = (name) => shot(`key:${name}`);
  function press(one, text) {
    const button = [...one.element.querySelectorAll('.bar button')]
      .find((b) => b.textContent === text);
    const box = button.getBoundingClientRect();
    return click((box.left + box.right) / 2, (box.top + box.bottom) / 2);
  }
  // What a window's bar says of how it draws, once it is like `like`.
  // The page looks at a window twice a second, and says that it is
  // silent after a second and a half: so that may take two seconds, and
  // this waits for five. What it said last is what is told of it.
  async function bar(one, like) {
    let last = '';
    for (let t = 0; t < 200; t++) {
      last = one.stats.textContent;
      const got = like.exec(last);
      if (got) return got;
      await sleep(25);
    }
    return fail(`window ${one.number}'s bar says "${last}", not ${like}`);
  }
  const frames = async (one) => {
    const was = one.frames;
    await sleep(1600);
    return one.frames - was;
  };

  try {
    await sleep(500);
    const a = await window_('#x336699');
    const b = await window_('#x993366');
    // b moved over a part of a
    b.element.style.left = `${a.element.offsetLeft + 120}px`;
    b.element.style.top = `${a.element.offsetTop + 60}px`;
    await sleep(1500);
    // b is over a where they meet: a click there is b's
    const boxA = a.pane.getBoundingClientRect();
    const boxB = b.pane.getBoundingClientRect();
    if (boxB.left >= boxA.right) fail('the windows do not meet');
    if (await click(boxA.left + 40, boxA.top + 40) !== a.canvas) {
      fail('a click on the first window is not on its canvas');
    }
    await key('a');
    if (await value(a.number, 'seen-key') !== '97'
        || await value(a.number, 'seen-x') !== '40') {
      fail('the first window was not told of the click, and the key');
    }
    if (await value(b.number, 'seen-key') !== '0') {
      fail('the key went to the window that was not clicked');
    }
    // where they meet, the one clicked last is on top: a, and then b
    const meet = [boxB.left + 10, boxB.top + 30];
    if (await click(...meet) !== a.canvas) {
      fail('the window clicked last is not on top');
    }
    if (await click(boxB.right - 10, boxB.top + 100) !== b.canvas) {
      fail('a click on the second window is not on its canvas');
    }
    if (await click(...meet) !== b.canvas) {
      fail('the window clicked last is not on top');
    }
    await key('b');
    if (await value(b.number, 'seen-key') !== '98'
        || await value(b.number, 'seen-x') !== '10'
        || await value(a.number, 'seen-key') !== '97'
        || await value(a.number, 'seen-x') !== String(meet[0] - boxA.left)) {
      fail('a click where the windows meet was not the top one\'s alone');
    }
    // its bar: frames, and the keys and clicks answered in good time
    await bar(b, /^\d+ fps \u00b7 [\d.]+% missed \u00b7 input [\d.]+ ms$/);
    const [, given] = await bar(b, /input ([\d.]+) ms/);
    if (!(given > 0 && given < 1000)) {
      fail(`the keys and the pointer were answered in ${given} ms`);
    }
    // the picture: both, each its color, b over a
    const shot = await ggg.read();
    const at = (x, y) => {
      const i = 4 * (Math.round(y) * shot.width + Math.round(x));
      return [...shot.data.slice(i, i + 3)];
    };
    const near = (c, hex) => c.every((v, k) =>
      Math.abs(v - ((hex >> (16 - 8 * k)) & 255)) < 8);
    if (!near(at(boxA.left + 20, boxA.top + 20), 0x336699)
        || !near(at(...meet), 0x993366)) {
      fail('the windows do not draw their colors where they are');
    }
    // made smaller, a window keeps its canvas, which is not stretched,
    // and draws its next frame as big as it is now
    const canvasWas = b.canvas.style.width;
    b.element.style.width = `${b.element.offsetWidth - 40}px`;
    await sleep(300);
    const smaller = await ggg.readOf(b);
    if (b.canvas.style.width !== canvasWas) {
      fail('a window made smaller is given another canvas');
    }
    const scale = window.devicePixelRatio || 1;
    if (smaller?.width !== Math.round(b.pane.clientWidth * scale)) {
      fail(`a window made smaller draws ${smaller?.width} across, and not `
           + `${Math.round(b.pane.clientWidth * scale)}`);
    }
    // closed, a window's session ends, and its worker
    await press(a, 'close');
    for (let t = 0; t < 100 && ggg.windows.has(a.number); t++) await sleep(25);
    if (ggg.windows.has(a.number) || a.element.isConnected) {
      fail('the window that was closed is still there');
    }
    if (await frames(b) < 10) fail('the window left does not draw');
    // what runs, stopped
    const since = ggg.heard.length;
    await ggg.ask({ ask: 'use', n: b.number });
    await ggg.ask({ ask: 'statement', text: '(while 1 (nop))' });
    await sleep(500);
    if (await frames(b) > 2) fail('frames are drawn while a statement runs');
    await bar(b, /^no frame for [1-9]\d* s$/);
    await press(b, 'stop');
    const why = await said(b.number, since);
    if (!/stopped/.test(why)) fail(`the stop: ${why}`);
    await bar(b, /^stopped$/);
    if (await value(b.number, 'seen-key') !== '98') {
      fail('the session does not go on after a stop');
    }
    await press(b, 'go on');
    const [, missed] = await bar(b, /([\d.]+)% missed/);
    if (!(missed > 20)) fail(`${missed}% missed, while a statement ran`);
    if (await frames(b) < 10) fail('the window does not draw after a stop');
    // an app that draws, stopped between two of its frames: nothing is
    // broken off, and a key let go meanwhile is told as it goes on
    const happens = (what, name, more) => window.dispatchEvent(
      new KeyboardEvent(what, { key: name, code: `Key${name.toUpperCase()}`,
                                ...more }));
    const quietly = ggg.heard.length;
    const missedWas = b.watched.missed;
    happens('keydown', 'c');
    await sleep(100);
    await press(b, 'stop');
    await bar(b, /^stopped$/);
    happens('keyup', 'c');
    happens('keydown', 'd');
    happens('keyup', 'd');
    await sleep(600);
    if (await frames(b)) fail('a stopped window draws');
    if (await value(b.number, 'seen-key') !== '99'
        || await value(b.number, 'seen-up') !== '98') {
      fail('a stopped window was told of the keys');
    }
    // in it, a statement that never ends
    const again = ggg.heard.length;
    await ggg.ask({ ask: 'statement', text: '(while 1 (nop))' });
    await bar(b, /^no answer for [1-9]\d* s$/);
    await press(b, 'stop');
    if (!/stopped/.test(await said(b.number, again))) {
      fail('a statement in a stopped window is not broken off');
    }
    await bar(b, /^stopped$/);
    if (await frames(b)) fail('a stopped window draws after a statement');
    if (ggg.heard.slice(quietly, again).some((h) => h.kind === 4)) {
      fail('what a window draws was broken off, and not only stopped');
    }
    // Control-G does as the button
    happens('keydown', 'g', { ctrlKey: true });
    await bar(b, /fps/);
    if (await frames(b) < 10) fail('the window does not go on');
    if (await value(b.number, 'seen-up') !== '99') {
      fail('a key let go while a window was stopped is not told');
    }
    const more = b.watched.missed - missedWas;
    if (more > 30) fail(`${more} frames missed by being stopped`);
    console.log('desktop: ok, two windows told the pointer and the keys '
                + `apart, one closed, one stopped and gone on; input ${given} `
                + `ms, ${missed}% missed after a statement, ${more} frames `
                + 'by being stopped');
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
