// tests/desktop-theme.js - what tools/shot.mjs runs in
// host/web/desktop.html with Widgets and Monitor opened, headless: the
// desktop's theme is what the apps in it are drawn in. A function typed
// in the desktop's console has the desktop, both apps, the console and
// the windows' bars in another theme, and Alt+T in the next one. An app
// in which a theme was chosen keeps it, until the desktop's is chosen
// there. A theme that traps stops every app that is drawn in it, and
// they go on once it is mended. A definition of the desktop's that an
// app uses can't become what the app no longer builds with: it is
// refused, and says which app. It logs "desktop: theme ok", or what
// went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (why) => {
    throw new Error(why);
  };
  const until = async (what, why, times = 200) => {
    for (let t = 0; t < times; t++) {
      if (await what()) return;
      await sleep(25);
    }
    fail(typeof why === 'function' ? await why() : why);
  };
  const of = (label) =>
    [...ggg.windows.values()].find((o) => o.label === label);
  // what a statement of a window's session gives
  const value = async (one, text) => {
    const from = ggg.heard.length;
    await ggg.ask({ ask: 'statement', n: one.number, text });
    const said = () => ggg.heard.slice(from).find(
      (line) => line.number === one.number && line.kind !== 5);
    await until(said, `${one.label} doesn't answer ${text}`);
    return said().text;
  };
  const hex = (n) => (Number(n) >>> 0).toString(16);
  // the ground of each theme (ggg/ui/themes.schwa)
  const [dusk, paper, line] = ['ff0c0f22', 'fff4eee3', 'fff2f1ec'];
  const ground = (one) => value(one, '(i32 (theme.ground ui-theme))');
  const all = async (color, ...ones) => {
    for (const one of ones) {
      let last = '';
      await until(async () => (last = hex(await ground(one))) === color,
                  () => `${one.label}'s ground is ${last}, not ${color}`);
    }
  };
  // a window's bar is drawn by the desktop on a canvas of its own: what
  // is under its first pixels is the color of all that has no picture on
  // it, and the window's frame is over the theme's ground
  const bars = async (color, bar) => {
    const one = of('widgets');
    const near = (of, want) => [0, 2, 4].every((at, k) => Math.abs(
      of[k] - parseInt(want.slice(at, at + 2), 16)) < 3);
    const seen = async () => {
      const { width, data } = await ggg.face(one.number);
      const at = 4 * (3 * width + 40);
      return [...data.slice(at, at + 3)];
    };
    await until(async () => near(await seen(), bar)
      && near(getComputedStyle(one.element).backgroundColor.match(/\d+/g),
              color),
    async () => `the bar of ${one.label} is ${await seen()}, over ${
      getComputedStyle(one.element).backgroundColor}, not ${bar} over ${
      color}`);
  };
  const enter = async (text) => {
    await shot(`type:${text}`);
    await shot('key:return');
  };
  const theme = (does) => `(func (desk-theme! [t (@ theme)]) ${does})`;
  try {
    await until(() => of('widgets')?.frames > 5 && of('monitor')?.frames > 5,
                'the apps draw nothing', 1600);
    const desk = ggg.windows.get(ggg.ground);
    const widgets = of('widgets');
    const monitor = of('monitor');
    await all(dusk, desk, widgets, monitor);
    await bars('0c0f22', '151935');
    // by the desktop's console
    await shot(`click:20:${innerHeight - 60}`);
    await until(() => ggg.keys === desk, 'the ground has not the keys');
    await shot('key:alt+c');
    await until(() => of('console: desktop')?.frames > 5, 'no console', 400);
    const con = of('console: desktop');
    await enter(theme('(paper t)'));
    await all(paper, desk, widgets, monitor, con);
    await bars('f4eee3', 'fffcf6');
    const inks = await value(con, '(i32 (look.ground view-look))');
    if (hex(inks) !== paper) fail(`the console's ground is ${hex(inks)}`);
    // what is written over a theme reaches them too
    await enter(theme('(paper t) (set! (theme.accent t) (rgb #x2a6f97))'));
    await until(async () =>
      hex(await value(monitor, '(i32 (theme.accent ui-theme))'))
        === 'ff2a6f97', 'the accent is not in Monitor');
    // a theme chosen in an app is kept there
    for (let k = 0; k < 4 && ggg.keys !== widgets; k++) {
      await shot('key:alt+n');
      await sleep(100);
    }
    if (ggg.keys !== widgets) fail('Alt+N doesn\'t come to Widgets');
    await shot('key:t');
    await all(dusk, widgets);
    await shot('key:alt+t');            // Paper again, or the one after
    await shot('key:alt+t');
    await shot('key:alt+t');
    await all(line, desk, monitor, con);
    await all(dusk, widgets);
    // and the desktop's, which comes after the last of them
    for (let k = 0; k < 4; k++) {
      await shot('key:t');
      await sleep(60);
    }
    await all(line, widgets);
    if (await value(widgets, '(theme-now)') !== '4') {
      fail("the desktop's theme is not the one chosen in Widgets");
    }
    // a theme that traps, and is mended
    await ggg.ask({ ask: 'statement', n: desk.number,
                    text: theme('(unreachable)') });
    const ones = [desk, widgets, monitor, con];
    await until(() => ones.every((o) => !o.drawing),
                'a theme that traps stops nothing');
    await ggg.ask({ ask: 'statement', n: desk.number,
                    text: theme('(paper t)') });
    await until(() => ones.every((o) => o.drawing),
                () => `still stopped: ${ones.filter((o) => !o.drawing)
                  .map((o) => o.label)}`);
    await all(paper, ...ones);
    // what an app no longer builds with is refused, and changes nothing
    await ggg.ask({ ask: 'statement', n: desk.number,
                    text: '(const desk-step 8.0)' });
    await ggg.ask({ ask: 'statement', n: widgets.number,
                    text: '(func (its) -> f32 (* 2.0 desk-step))' });
    const answer = await ggg.ask({ ask: 'statement', n: desk.number,
                                   text: '(const desk-step "wide")' });
    const why = answer.find(([what]) => what === 'error')?.join(' ') ?? '';
    if (!why.includes('then its of (apps widgets) no longer builds:')) {
      fail(`a change that breaks an app answers ${JSON.stringify(answer)}`);
    }
    if (await value(widgets, '(its)') !== '16') {
      fail('what was refused was done');
    }
    // a name that the desktop only imports, an app has for itself, and
    // the desktop as it was
    await ggg.ask({ ask: 'statement', n: monitor.number,
                    text: '(func (win-show) -> i32 42)' });
    if (await value(monitor, '(win-show)') !== '42') {
      fail("Monitor can't have a name of its own for one that the "
           + 'desktop imports');
    }
    await shot('key:alt+n');
    await until(() => ggg.keys !== widgets, 'the desktop shows no table');
    console.log('desktop: theme ok, the apps are drawn in it');
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})();
