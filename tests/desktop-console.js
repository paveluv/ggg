// tests/desktop-console.js - what tools/shot.mjs runs in
// host/web/desktop.html with Fireflies opened, headless: a console of
// its session (desktop/console.schwa) opened by Alt+C, which goes back
// and forth between the two. The console has what was said before it
// was; a statement typed in it, by the keys, changes the game as it
// goes on; a definition that is clicked is shown as it was written, and
// comes to be typed, to be changed; a statement that never ends, for
// which the game waits and the console doesn't, is stopped by Escape;
// Control-G in it stops the game. The desktop has a console of its own,
// which mends it after a statement broke it. A window's console closes
// with it. The core's own console is hidden until Control-` or a
// mistake that no other console tells. In a console of Tailwind, which
// that one opened, a statement is for one of its libraries, and the
// form that made a library's definition comes to be typed for it. It
// logs "desktop: console ok", or what went otherwise.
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
  const opened = (label) => until(() => of(label)?.frames > 3,
                                  `${label} has no window that draws`);
  // what is on a console's screen (view-text of desktop/console/view
  // .schwa), which its session says when it is asked to
  const seen = async (one) => {
    const from = ggg.heard.length;
    await ggg.ask({ ask: 'statement', n: one.number,
                    text: '(log (view-text))' });
    const said = () => ggg.heard.slice(from).find(
      (line) => line.number === one.number && line.kind === 3);
    await until(said, `${one.label} doesn't say what it shows`);
    return said().text;
  };
  const shows = async (one, text) => {
    let last = '';
    for (let t = 0; t < 60; t++) {
      last = await seen(one);
      if (last.includes(text)) return last;
      await sleep(50);
    }
    return fail(`${one.label} doesn't show ${text}, but ${last}`);
  };
  const enter = async (text) => {
    await shot(`type:${text}`);
    await shot('key:return');
  };
  const at = (one, x, y) => {
    const box = one.pane.getBoundingClientRect();
    return `click:${Math.round(box.left + x)}:${Math.round(box.top + y)}`;
  };
  // A click is for what is on the screen, and a console says what it
  // shows before the frame that draws it: so its next one is waited for.
  const click = async (one, x, y) => {
    await ggg.readOf(one);
    await shot(at(one, x, y));
  };
  const foot = () => !document.getElementById('line')
    .classList.contains('away');
  try {
    for (let t = 0; t < 160 && !(of('fireflies')?.frames > 10); t++) {
      await sleep(250);
    }
    const game = of('fireflies');
    if (!game) fail('the game has no window');
    if (foot()) fail("the core's console is shown, and nothing is wrong");
    // opened beside the game, with what was said before; and once,
    // however often it is asked for before it is there: so both are
    // pressed in one turn of the page, since once it is there the keys
    // would go back to the game
    for (let k = 0; k < 2; k++) {
      for (const what of ['keydown', 'keyup']) {
        document.body.dispatchEvent(new KeyboardEvent(what, {
          key: 'c', code: 'KeyC', altKey: true, bubbles: true,
          cancelable: true,
        }));
      }
    }
    await opened('console: fireflies');
    const its = of('console: fireflies');
    if (ggg.keys !== its) fail('the console has not the keys');
    const consoles = [...ggg.windows.values()].filter(
      (o) => o.label === 'console: fireflies').length;
    if (consoles !== 1) fail(`the game has ${consoles} consoles`);
    if (its.element.offsetLeft
        < game.element.offsetLeft + game.element.offsetWidth) {
      fail('the console is over its game');
    }
    if ([...its.element.querySelectorAll('button')].some(
      (b) => b.textContent === 'console')) {
      fail('a console has a button for a console');
    }
    await shows(its, '0 loaded (games fireflies)');
    // a statement
    await enter('(const ff-jar-r 60.0)');
    await shows(its, '5 (const ff-jar-r 60.0)\n0 redefined ff-jar-r\n'
                + '0 recompiled: ff-head!, ff-draw-jar\n--\n\n--\n');
    await enter('ff-jar-r');
    await shows(its, '\n2 60');
    await enter('(log "from the game")');
    await shows(its, '\n3 from the game');
    // the first definition, clicked, and what made it, clicked
    await click(its, 60, 44);
    await shows(its, '\n:(const ff-jar-r 60.0)');
    const over = Math.floor(0.44 * (its.pane.offsetHeight - 31));
    await click(its, 60, over - 61);
    await shows(its, '--\n(const ff-jar-r 60.0)\n--');
    await shot('key:end');
    for (let k = 0; k < 5; k++) await shot('key:backspace');
    await enter('32.0)');
    await enter('ff-jar-r');
    await shows(its, '\n2 32');
    await shows(its, '\n:(const ff-jar-r 32.0)');
    if ([...ggg.windows.values()].filter((o) => o.of === game.number)
      .length !== 1) {
      fail('the game has two consoles');
    }
    // there and back
    await shot('key:alt+c');
    await until(() => ggg.keys === game, 'Alt+C goes to no game');
    await shot('key:alt+c');
    await until(() => ggg.keys === its, 'Alt+C goes to no console');
    // what never ends
    await enter('(forever (nop))');
    await until(() => game.given.done < game.given.asked,
                'the statement is not begun');
    const from = its.frames;
    await until(() => its.frames > from + 20,
                'the console stands while a statement runs');
    await shot('key:escape');
    await until(() => game.given.done >= game.given.asked,
                'Escape stops no statement');
    const then = game.frames;
    await until(() => game.frames > then + 5,
                'the game stands after its statement was stopped');
    if (game.stopped) fail('Escape stopped the game');
    await enter('(+ 40 2)');
    await shows(its, '\n2 42');
    // Control-G is for the game
    await shot('key:ctrl+g');
    await until(() => game.stopped, 'Control-G stops no game');
    await shot('key:ctrl+g');
    await until(() => !game.stopped, 'Control-G has no game go on');
    // the desktop's own, by the ground
    const ground = ggg.windows.get(ggg.ground);
    await shot(`click:20:${innerHeight - 60}`);
    await until(() => ggg.keys === ground, 'the ground has not the keys');
    await shot('key:alt+c');
    await opened('console: desktop');
    const own = of('console: desktop');
    await enter('desk-open');
    await shows(own, '\n2 3');
    // which breaks it, and mends it
    await enter('(impl (win-key [key i32] [mods i32]) (unreachable))');
    await shows(own, 'reimplemented win-key');
    await shot('key:alt+n');
    await until(() => !ground.drawing, 'the desktop is not broken');
    await shows(own, '\n4 what the session draws: it stopped');
    if (foot()) fail("the core's console tells what another did");
    await enter('(impl (win-key [key i32] [mods i32])'
                + ' (when (= key #\\w) (win-close desk-keys)))');
    await until(() => ground.drawing, 'the desktop is broken still');
    await shot('key:alt+w');
    await until(() => !ggg.windows.has(own.number),
                'the desktop is not mended');
    // the core's own, by its key, and by a mistake
    await shot('key:ctrl+backquote');
    if (!foot()) fail("Control-` shows no console of the core's");
    await shot('key:ctrl+backquote');
    if (foot()) fail("Control-` leaves the core's console there");
    await ggg.ask({ ask: 'statement', n: ground.number, text: '(nothing)' });
    if (!foot()) fail('a mistake is told nowhere');
    document.getElementById('away').click();
    if (foot()) fail("its button leaves the core's console there");
    // closed with its window
    await shot(at(game, 60, -12));
    await until(() => ggg.keys === game, 'the game has not the keys');
    await shot('key:alt+w');
    await until(() => ggg.windows.size === 2,
                () => `still there: ${[...ggg.windows.values()]
                  .map((o) => o.label)}`);
    // an app with libraries of its own, a file each
    await shot('key:ctrl+backquote');
    await enter(':open (games tailwind)');
    await until(() => of('tailwind')?.frames > 3,
                'the line at the foot opens nothing', 400);
    await enter(':in (games tailwind fliers) (const red (rgb #xff0000))');
    await shot('key:ctrl+backquote');
    // by the button of its bar, the fifth from the right
    const { left, top, width } = of('tailwind').element
      .getBoundingClientRect();
    await shot(`click:${left + width - 4 - 28 * 4.5}:${top + 14}`);
    await opened('console: tailwind');
    const beside = of('console: tailwind');
    await shows(beside, '5 :in (games tailwind fliers) '
                + '(const red (rgb #xff0000))\n'
                + '0 redefined in (games tailwind fliers): red\n');
    // which the library has to itself
    await enter('red');
    await shows(beside, 'red is not defined');
    // its row, once the wheel, with the pointer over the list, has it at
    // the top; and the form that made it, clicked
    const row = (await seen(beside)).split('\n--\n')[2].split('\n')
      .findIndex((r) => r.startsWith('const red '));
    await click(beside, 60, 44);
    await shows(beside, '\n:(const field-most 600.0)');
    beside.worker.postMessage({ wheel: [0, 19 * row, performance.now()] });
    await click(beside, 60, 44);
    await shows(beside, '\n:(const red (rgb #xff0000))');
    // above what it makes, which may take a line or some: a click there
    // does nothing
    const under = Math.floor(0.44 * (beside.pane.offsetHeight - 31));
    for (let k = 0; k < 5 && !(await seen(beside)).includes('\n:in'); k++) {
      await click(beside, 60, under - 61 - 19 * k);
      await sleep(50);
    }
    await shows(beside, '--\n:in (games tailwind fliers)\n'
                + '(const red (rgb #xff0000))\n--');
    await shot('key:end');
    for (let k = 0; k < 8; k++) await shot('key:backspace');
    await enter('0000ff))');
    await shows(beside, '\n:(const red (rgb #x0000ff))');
    await enter(':in (games tailwind fliers) (= red (rgb #x0000ff))');
    await shows(beside, '\n2 1\n');
    await enter(':on');
    await shows(beside, 'a colon begins :load (file) or :in (library)');
    console.log('desktop: console ok, a session changed, asked and stopped '
                + "from an app of its own, the desktop's too");
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
