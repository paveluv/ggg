// tests/desktop-bars.js - what tools/shot.mjs runs in
// host/web/desktop.html with Fireflies and Sand opened, headless: what
// the desktop draws around the windows, and what is done there
// (desktop/desktop.schwa). A bar's buttons put a window away, in which
// it draws nothing, stop its app, have it fill the desktop, and close
// it; the taskbar brings it back; a button says what it does once the
// pointer rests on it. A menu is chosen from by the keys and the
// pointer, and a click beside it closes it and does no more. The
// launcher finds an app by what is typed, of which no other app hears.
// The windows are put side by side, and one has the whole screen. The
// height of the bars is defined again by a statement. It logs "desktop:
// bars ok", or what went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (why) => {
    throw new Error(why);
  };
  const until = async (what, why, times = 160) => {
    for (let t = 0; t < times; t++) {
      if (await what()) return;
      await sleep(25);
    }
    fail(typeof why === 'function' ? why() : why);
  };
  const of = (label) =>
    [...ggg.windows.values()].find((o) => o.label === label);
  const box = ({ element }) => [element.offsetLeft, element.offsetTop,
                                element.offsetWidth, element.offsetHeight];
  const at = (one, want, what) => until(
    () => box(one).every((v, k) => Math.abs(v - want[k]) <= 1),
    () => `${what}: ${one.label} is at ${box(one)}, not ${want}`);
  const z = (one) => Number(one.element.style.zIndex);
  const isTop = (one) => ggg.keys === one
    && [...ggg.windows.values()].every(
      (o) => !o.element || o.away || o === one || z(o) < z(one));
  const top = (one, what) => until(
    () => isTop(one), `${what}: ${one.label} is not on top with the keys`);
  // the desktop's own faces: the taskbar, a tip, what is over everything
  const [TASKS, TIP, OVER] = [-3, -4, -5];
  const face = (n) => ggg.owns.get(n)?.element;
  const shown = (n, is, what) => until(
    () => (face(n)?.style.visibility === '') === is, what);
  // the middle of the kth button from the right of a window's bar
  const [CLOSE, FILL, AWAY, STOP] = [0, 1, 2, 3];
  const button = (one, k) => {
    const [x, y, w] = box(one);
    return `${Math.round(x + w - 4 - 28 * (k + 0.5))}:${y + 14}`;
  };
  // and of the nth window's in the taskbar, from 1
  const task = (n) => `${92 + 200 * (n - 1) + 100}:${innerHeight - 20}`;
  // what an app is told
  const told = [];
  const hear = (one) => {
    const post = one.worker.postMessage.bind(one.worker);
    one.worker.postMessage = (what, ...more) => {
      if (what.key) told.push(`${one.label} key ${what.key[0]}`);
      if (what.pointer?.[0] === 1) told.push(`${one.label} pressed`);
      post(what, ...more);
    };
  };
  const draws = async (one) => {
    const was = one.frames;
    await sleep(300);
    return one.frames - was;
  };
  try {
    await until(() => of('fireflies')?.frames > 10 && of('sand')?.frames > 10,
                'the apps draw nothing', 1600);
    const a = of('fireflies'), b = of('sand');
    const ground = ggg.windows.get(ggg.ground);
    hear(a);
    hear(b);
    await top(b, 'opened last');
    // each bar is a picture of the desktop's, as wide as its window, and
    // the one that has the keys is another than the others
    const [barA, barB] = [await ggg.face(a.number), await ggg.face(b.number)];
    const color = ({ width, data }) => {
      const k = 4 * (3 * width + 40);
      return data.slice(k, k + 4).join();
    };
    if (barA.width !== box(a)[2] || barA.height !== 30) {
      fail(`the bar of fireflies is ${barA.width} by ${barA.height}`);
    }
    if (color(barA) === color(barB)) {
      fail(`both bars are ${color(barA)}, with the keys and without`);
    }
    // away, and back by the taskbar
    await shot(`click:${button(b, AWAY)}`);
    await until(() => b.element.style.visibility === 'hidden',
                'the button does not put the window away');
    await top(a, 'the other put away');
    await until(async () => await draws(b) === 0,
                'a window that is away draws', 20);
    await shot(`click:${task(2)}`);
    await until(() => b.element.style.visibility === '',
                'the taskbar brings nothing back');
    await top(b, 'back');
    await until(() => draws(b), 'a window that is back draws nothing');
    // a click on the button of the top one puts it away, as Alt+M does
    await shot(`click:${task(2)}`);
    await until(() => b.away, 'the taskbar puts nothing away');
    await shot(`click:${task(2)}`);
    await until(() => !b.away, 'the taskbar brings nothing back again');
    await shot('key:alt+m');
    await until(() => b.away, 'Alt+M puts nothing away');
    await shot(`click:${task(2)}`);
    await top(b, 'back from Alt+M');
    // it fills the desktop, but for the taskbar, and is put back
    const was = box(b);
    await shot(`click:${button(b, FILL)}`);
    await at(b, [0, 0, innerWidth, innerHeight - 40], 'filled by its button');
    await shot(`click:${button(b, FILL)}`);
    await at(b, was, 'put back by its button');
    // stopped, and gone on
    await shot(`click:${button(b, STOP)}`);
    await until(() => b.stopped, 'the button stops nothing');
    await shot(`click:${button(b, STOP)}`);
    await until(() => !b.stopped, 'the button has nothing go on');
    // a button that the pointer leaves while it is down does nothing
    const [x, y] = button(b, CLOSE).split(':');
    await shot(`down:${x}:${y}`);
    await shot(`move:${x - 200}:${y}`);
    await shot(`up:${x - 200}:${y}`);
    // what a button does is said beside it
    await shot(`move:${button(b, FILL)}`);
    await shown(TIP, true, 'no tip for a button that is rested on');
    await shot(`move:${button(b, FILL).replace(/\d+$/, '300')}`);
    await shown(TIP, false, 'the tip stays');
    if (!ggg.windows.has(b.number)) fail('closed by a button let go beside');
    // a menu on the ground, by the keys: Down goes over the line in it
    told.length = 0;
    await shot(`right:20:${innerHeight - 80}`);
    await shown(OVER, true, 'no menu on the ground');
    for (let k = 0; k < 3; k++) await shot('key:down');
    await shot('key:return');
    const h = innerHeight - 40 - 8;
    const w = (innerWidth - 8) / 2;
    await at(a, [8, 8, Math.floor(w - 8), h - 8], 'tiled');
    await at(b, [8 + w, 8, Math.floor(w - 8), h - 8], 'tiled');
    await shown(OVER, false, 'the menu stays once it is chosen from');
    // a window's, by the pointer; and a click beside it is only that
    const bar = `${box(a)[0] + 60}:${box(a)[1] + 14}`;
    await shot(`right:${bar}`);
    await shown(OVER, true, "no menu on a window's bar");
    await until(() => z(a) > z(b) && ggg.keys === ground,
                'a menu has not the keys, or its window is not on top');
    await shot('click:700:500');
    await shown(OVER, false, 'a click beside a menu leaves it open');
    if (told.length) fail(`the apps were told ${told.join(', ')}`);
    await shot(`right:${bar}`);
    await shown(OVER, true, "no menu on a window's bar again");
    await shot('key:escape');
    await shown(OVER, false, 'Escape leaves a menu open');
    // the whole screen
    await shot('key:alt+f');
    await until(() => box(a)[2] === innerWidth && box(a)[3] === innerHeight
                      && a.strip.offsetHeight === 0,
                () => `with the whole screen it is at ${box(a)}`);
    await shown(TASKS, false, 'the taskbar is over the whole screen');
    await shot('key:alt+f');
    await at(a, [8, 8, Math.floor(w - 8), h - 8], 'the whole screen left');
    await shown(TASKS, true, 'the taskbar is not back');
    // the launcher: what is typed is its own, and Return opens what it
    // found, though one of that name is open
    await shot('key:f1');
    await shown(OVER, true, 'F1 opens no launcher');
    await shot('type:sAN');
    await sleep(100);
    const before = ggg.windows.size;
    await shot('key:return');
    await until(() => ggg.windows.size > before, 'the launcher opens nothing',
                800);
    const c = [...ggg.windows.values()].at(-1);
    if (c.label !== 'sand') fail(`"sAN" opens ${c.label}`);
    await top(c, 'opened by the launcher');
    if (told.length) fail(`typed in the launcher, told: ${told.join(', ')}`);
    await shot('key:f1');
    await shown(OVER, true, 'F1 opens no launcher again');
    await shot('key:f1');
    await shown(OVER, false, 'F1 leaves the launcher');
    await shot(`click:${button(c, CLOSE)}`);
    await until(() => !ggg.windows.has(c.number), 'the button closes nothing');
    // the bars, defined again: their windows are as they were, and what
    // the apps have is less by that
    await ggg.ask({ ask: 'statement', n: ground.number,
                    text: '(const desk-bar-h 50.0)' });
    await until(() => a.strip.offsetHeight === 50, 'the bars are no higher');
    await until(async () => (await ggg.face(a.number)).height === 50,
                'the bars are not drawn higher');
    if (a.pane.offsetHeight !== box(a)[3] - 50) {
      fail(`a bar of 50 leaves ${a.pane.offsetHeight} of ${box(a)[3]}`);
    }
    console.log('desktop: bars ok, with their buttons, the taskbar, menus '
                + 'and the launcher');
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})();
