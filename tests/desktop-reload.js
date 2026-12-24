// tests/desktop-reload.js - what tools/shot.mjs runs in
// host/web/desktop.html with Widgets and Monitor opened, headless, in a
// copy of the tree whose ggg/ it writes other libraries into (next/,
// tests/programs.sh). Each is loaded again as someone who works on it
// would, by the console of an app: what draws the buttons, a field more
// in every theme, and the shader that draws all there is. The apps, the
// desktop and the windows' bars are drawn by the new one at once, and
// go on with what they had. A change that an app no longer builds with
// is refused and says which app, and the apps go on as they were. An
// app that is opened after has the libraries as they are. It logs
// "desktop: reload ok", or what went otherwise.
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
  const value = async (one, text) => {
    const from = ggg.heard.length;
    await ggg.ask({ ask: 'statement', n: one.number, text });
    const said = () => ggg.heard.slice(from).find(
      (line) => line.number === one.number && line.kind !== 5);
    await until(said, `${one.label} doesn't answer ${text}`);
    return said().text;
  };
  const same = async (one, text, is) => {
    const now = await value(one, text);
    if (now !== is) fail(`${text} of ${one.label} is ${now}, not ${is}`);
  };
  // a library of ggg/ has another file, and is loaded again
  const load = async (one, file, name) => {
    await shot(`put:next/${file}:ggg/${file}`);
    const answer = await ggg.ask({ ask: 'load', n: one.number, text: name });
    return answer.map(([, ...words]) => words.join(' ')).join('\n');
  };
  const wants = (said, ...parts) => {
    for (const part of parts) {
      if (!said.includes(part)) fail(`no "${part}" in ${said}`);
    }
  };
  // how bright what a window draws is, of all its pixels
  const light = async (picture) => {
    const { data } = await picture;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i + 1];
    return sum / (data.length / 4);
  };
  try {
    await until(() => of('widgets')?.frames > 5 && of('monitor')?.frames > 5,
                'the apps draw nothing', 1600);
    const desk = ggg.windows.get(ggg.ground);
    const widgets = of('widgets');
    const monitor = of('monitor');
    const ones = [desk, widgets, monitor];
    const go = async (what) => {
      const from = ones.map((o) => o.frames);
      await until(() => ones.every((o, k) => o.drawing
                                             && o.frames > from[k] + 5),
                  () => `${what}: still ${ones.filter((o) => !o.drawing)
                    .map((o) => o.label)}`);
    };
    // what the apps have, which they are to keep
    await value(widgets, '(var its i32 40) (set! page 3) page');
    await value(monitor, '(var its i32 2) its');
    // how wide a button is, which each app has in a text size of its own
    const wide = (one) => value(one, '(i32 (ui-button-w "wide" 0))');
    const were = [await wide(widgets), await wide(monitor)].map(Number);
    // by the console of Monitor, as it is typed: the buttons
    if (ggg.keys !== monitor) fail('Monitor has not the keys');
    await shot('key:alt+c');
    await until(() => of('console: monitor')?.frames > 5, 'no console', 400);
    await shot('put:next/ui/controls.schwa:ggg/ui/controls.schwa');
    await shot('type::load (ggg ui controls)');
    await shot('key:return');
    for (const [k, one] of [widgets, monitor].entries()) {
      let now;
      await until(async () => (now = Number(await wide(one)))
                                === were[k] + 100,
                  () => `a button of ${one.label} is ${now} wide, and was ${
                    were[k]}`);
    }
    await go('the buttons');
    // the theme has a field more, and is made anew
    wants(await load(monitor, 'ui/kit.schwa', '(ggg ui kit)'),
          'redefined in (ggg ui kit): theme, maker, ui-theme, theme-wanted!, ',
          'begun again in (ggg ui kit): ui-theme, around, asked',
          'in (desktop desktop)', 'in (apps widgets)', 'in (apps monitor)');
    await go('the theme');
    for (const one of ones) {
      await until(async () =>
        (Number(await value(one, '(i32 (theme.ground ui-theme))')) >>> 0)
          .toString(16) === 'ff0c0f22', `${one.label} has no theme`);
      await same(one, '(theme.extra ui-theme)', '0');
    }
    // the shader that everything is drawn by, each app its own
    const was = [];
    for (const o of ones) was.push(await light(ggg.readOf(o)));
    was.push(await light(ggg.face(widgets.number)));
    wants(await load(widgets, 'record.schwa', '(ggg record)'),
          'the shader rec-shader is rewritten');
    await go('the shader');
    for (const [k, read] of [...ones.map((o) => () => ggg.readOf(o)),
                             () => ggg.face(widgets.number)].entries()) {
      let now;
      await until(async () => (now = await light(read())) < 0.7 * was[k],
                  () => `picture ${k} is as light as it was: ${now} of ${
                    was[k]}`, 40);
    }
    await same(widgets, '(+ its page)', '43');
    await same(monitor, 'its', '2');
    // a name that Widgets has from it, which it has no more
    wants(await load(monitor, 'ui/lists.schwa', '(ggg ui lists)'),
          '(ggg ui lists) has no ui-tree-item to import now:',
          'of (apps widgets) no longer builds:');
    await go('what was refused');
    await same(widgets, '(+ its page)', '43');
    // and an app that begins now
    await ggg.open('(apps fetch)');
    await until(() => of('fetch')?.frames > 5, 'no app is opened', 300);
    await value(of('fetch'), '(import (ggg ui kit) (ggg ui controls)) 1');
    await same(of('fetch'), '(theme.extra ui-theme)', '0');
    if (Number(await wide(of('fetch'))) < 100) {
      fail('an app that begins has the old buttons');
    }
    console.log('desktop: reload ok');
  } catch (e) {
    console.log(`desktop: ${e.message ?? e}`);
  }
})()
