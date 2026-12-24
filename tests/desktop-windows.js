// tests/desktop-windows.js - what tools/shot.mjs runs in
// host/web/desktop.html with Fireflies and Sand opened, headless: the
// desktop says where the windows are, which is over which, and which has
// the keys (desktop/desktop.schwa), and the page does as it says. Two
// windows are side by side, the last with the keys; a bar moves its
// window, an edge and a corner make it bigger or smaller, and two clicks
// on the bar have it fill the desktop and go back; Alt+N, Alt+Return and
// Alt+W are the desktop's and no app's. A key goes to the window that
// has the keys, and is let go there if they become another's as it is
// held. A copy takes what the window with the keys offered, and only
// that window may hold the pointer. Where the next window goes is
// defined again by a statement; and broken by one, the desktop leaves
// the windows to the page, until a statement mends it. It logs
// "desktop: windows ok", or what went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (why) => {
    throw new Error(why);
  };
  const until = async (what, why) => {
    for (let t = 0; t < 120; t++) {
      if (await what()) return;
      await sleep(25);
    }
    fail(typeof why === 'function' ? why() : why);
  };
  const of = (label) =>
    [...ggg.windows.values()].find((o) => o.label === label);
  const box = (one) => {
    const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h }
      = one.element;
    return [x, y, w, h];
  };
  const same = (a, b) => a.every((v, k) => Math.abs(v - b[k]) <= 1);
  const at = (one, want, what) => until(
    () => same(box(one), want),
    () => `${what}: ${one.label} is at ${box(one)}, not ${want}`);
  const z = (one) => Number(one.element.style.zIndex);
  const top = (one, what) => until(
    () => ggg.keys === one && [...ggg.windows.values()].every(
      (o) => !o.element || o === one || z(o) < z(one)),
    `${what}: ${one.label} is not on top with the keys`);
  const drag = async ([x, y], [dx, dy]) => {
    const p = (k) => `${Math.round(x + k * dx)}:${Math.round(y + k * dy)}`;
    await shot(`down:${p(0)}`);
    await shot(`move:${p(0.5)}`);
    await shot(`move:${p(1)}`);
    await shot(`up:${p(1)}`);
  };
  const say = async (one, text) => {
    await ggg.ask({ ask: 'use', n: one.number });
    const answer = await ggg.ask({ ask: 'statement', text });
    const wrong = answer.find(([what]) => what === 'error');
    if (wrong) fail(`${text}: ${wrong[1]}`);
  };
  // what an app is told of the keys and the pointer's being let go
  const told = [];
  const hear = (one) => {
    const { worker } = one;
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (what, ...more) => {
      if (what.key) told.push(`${one.label} ${what.key[0]}`);
      if (what.keyUp) told.push(`${one.label} up ${what.keyUp[0]}`);
      if (what.pointer?.[0] === 3) told.push(`${one.label} freed`);
      post(what, ...more);
    };
  };
  const key = (what, name, more) => window.dispatchEvent(new KeyboardEvent(
    what, { key: name, code: `Key${name.toUpperCase()}`, ...more }));

  try {
    for (let t = 0; t < 160 && !(of('fireflies')?.frames > 10
                                 && of('sand')?.frames > 10); t++) {
      await sleep(250);
    }
    const a = of('fireflies'), b = of('sand');
    if (!a || !b) fail('the apps have no windows');
    const ground = ggg.windows.get(ggg.ground);
    if (!ground.decides) fail('the desktop said nothing of the windows');
    hear(a);
    hear(b);
    // side by side, as the desktop has them, the last with the keys
    const w = Math.min(760, (innerWidth - 40) / 2 - 30);
    const h = Math.min(720, innerHeight - 140);
    await at(a, [40, 28, w, h], 'opened');
    await at(b, [40 + w + 20, 28, w, h], 'opened');
    await top(b, 'opened last');
    // the bar, an edge, a corner
    await drag([90, 40], [40, 60]);
    await at(a, [80, 88, w, h], 'moved by its bar');
    await top(a, 'moved');
    await drag([80 + w + 3, 300], [-70, 25]);
    await at(a, [80, 88, w - 70, h], 'made smaller by its right edge');
    await drag([78, 86], [30, 20]);
    await at(a, [110, 108, w - 100, h - 20], 'made smaller by its corner');
    const small = box(a);
    // fills the desktop, and back, by its bar and by a key
    const bar = `click:${small[0] + 30}:${small[1] + 12}`;
    const filled = [0, 0, innerWidth, innerHeight - 40];
    await shot(bar);
    await shot(bar);
    await at(a, filled, 'two clicks');
    await shot('click:30:12');
    await shot('click:30:12');
    await at(a, small, 'two clicks more');
    await shot('key:alt+return');
    await at(a, filled, 'Alt+Return');
    await shot('key:alt+return');
    await at(a, small, 'Alt+Return again');
    // the keys: held as they become another window's
    key('keydown', 'q');
    await shot('key:alt+n');
    await top(b, 'Alt+N');
    key('keydown', 'q', { repeat: true });
    key('keyup', 'q');
    await shot('key:j');
    const want = 'fireflies 113, fireflies up 113, sand 106, sand up 106';
    if (told.join(', ') !== want) fail(`the keys: ${told.join(', ')}`);
    // a copy, of the window that has the keys
    const copied = () => {
      const e = new ClipboardEvent('copy', {
        clipboardData: new DataTransfer(), cancelable: true });
      document.dispatchEvent(e);
      return e.clipboardData.getData('text/plain');
    };
    await say(b, '(import (ggg shell)) (offer-copy "a handful")');
    await until(() => copied() === 'a handful', `a copy took ${copied()}`);
    // the pointer, held for it alone, and let go with the keys
    await say(a, '(import (ggg shell)) (hold-pointer 1)');
    await until(() => told.includes('fireflies freed'),
                'a window without the keys may hold the pointer');
    await shot(`click:${Math.round(40 + w + 60)}:300`);
    await say(b, '(hold-pointer 1)');
    await until(() => document.pointerLockElement === b.canvas,
                'the pointer is not held');
    await shot('key:alt+n');
    await until(() => !document.pointerLockElement
                      && told.includes('sand freed'),
                'the pointer is held still by a window without the keys');
    await top(a, 'Alt+N');
    // the ground, clicked, has the keys, and what is typed is its own
    await shot(`click:20:${innerHeight - 160}`);
    await until(() => ggg.keys === ground, 'the ground has not the keys');
    await say(ground, `(func (desk-place! [p (@ win-place)] [k i32])
      (desk-put! p 420.0 (+ 90.0 (* 40.0 (f32 k))) 300.0 210.0))`);
    await ggg.open('(games fireflies)');
    const c = [...ggg.windows.values()].at(-1);
    await at(c, [420, 90, 300, 210], 'opened where a statement says');
    await top(c, 'opened');
    await shot('key:alt+w');
    await until(() => !ggg.windows.has(c.number), 'Alt+W closes nothing');
    await top(a, 'closed, the next');
    // broken, the desktop leaves the windows to the page
    await shot('key:alt+m');
    await until(() => a.away, 'Alt+M puts nothing away');
    const pointer = `(impl (win-pointer [window i32] [part i32] [what i32]
                       [x f32] [y f32] [button i32])`;
    await say(ground, `${pointer} (unreachable))`);
    const onB = `click:${Math.round(40 + w + 60)}:300`;
    await shot(onB);
    await until(() => !ground.drawing, 'the desktop is not seen as broken');
    // and shows bars of its own
    const own = b.stats.parentElement;
    await until(() => getComputedStyle(own).display === 'flex',
                'with the desktop broken there are no bars');
    // and what was away, with no taskbar to bring it back
    await until(() => !a.away && a.element.style.visibility === '',
                'with the desktop broken a window is away still');
    await shot(onB);
    await top(b, 'clicked with the desktop broken');
    // and mended, says it all again
    await say(ground, `${pointer}
      (cond
        [(= window desk-task) (desk-on-task! what x y button)]
        [(= what pointer-down)
         (desk-raise! (desk-find window))
         (desk-show!)]))`);
    await until(() => ground.drawing, 'the desktop is broken still');
    await until(() => getComputedStyle(own).display === 'none',
                "the page's bars are over the desktop's");
    await until(() => a.away, 'the mended desktop has nothing away');
    // the core's console, which said what was wrong, is over the taskbar
    await shot('key:ctrl+backquote');
    await shot(`click:${92 + 100}:${innerHeight - 20}`);
    await until(() => !a.away, 'the taskbar brings nothing back');
    await shot(`click:${small[0] + 30}:${small[1] + 12}`);
    await top(a, 'clicked with the desktop mended');
    console.log('desktop: windows ok, placed, moved, sized and filled by '
                + 'the desktop, its keys its own, and by the page while it '
                + 'was broken');
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
