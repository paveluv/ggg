// tests/desktop-monitor.js - what tools/shot.mjs runs in
// host/web/desktop.html with Monitor and Fireflies opened, headless, and
// beside them a page that runs Tailwind alone (index.html, in a frame of
// this page's, as another tab of the site would): Monitor is to be told
// of every window of the desktop, itself marked, and of Tailwind in the
// other page, each with its frames; to read what it was told as the
// host wrote it; and to draw. It logs "desktop: monitor ok", or what
// went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (why) => {
    throw new Error(why);
  };
  // A statement for a window, and the value it said of it.
  async function value(number, text) {
    const since = ggg.heard.length;
    await ggg.ask({ ask: 'use', n: number });
    const answer = await ggg.ask({ ask: 'statement', text });
    const wrong = answer.find(([what]) => what === 'error');
    if (wrong) fail(`${text}: ${wrong[1]}`);
    for (let t = 0; t < 400; t++) {
      const got = ggg.heard.slice(since).find(
        (h) => h.number === number && h.kind === 2);
      if (got) return got.text;
      await sleep(25);
    }
    return fail(`Monitor said nothing of ${text}`);
  }
  const lit = ({ width, height, data }) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] + data[i + 1] + data[i + 2] > 30) n++;
    }
    return n / (width * height);
  };
  try {
    const page = document.createElement('iframe');
    page.src = 'index.html?app=tailwind&headless';
    Object.assign(page.style, {
      position: 'fixed', right: '0', bottom: '0', width: '320px',
      height: '240px', border: '0', zIndex: '100000',
    });
    document.body.append(page);
    // what the host tells Monitor, once Tailwind's page has drawn
    let monitor = null;
    let board = null;
    const named = (name) => board?.apps.find((a) => a.name === name);
    for (let t = 0; t < 160; t++) {
      monitor = [...ggg.windows.values()].find((one) =>
        one.label === 'monitor');
      if (monitor?.watching) {
        board = ggg.watch.board(monitor.number);
        if (named('tailwind')?.drawn > 30 && named('fireflies')?.drawn > 30) {
          break;
        }
      }
      await sleep(250);
    }
    if (!monitor?.watching) fail('Monitor does not watch');
    const tailwind = named('tailwind');
    const fireflies = named('fireflies');
    const itself = named('monitor');
    if (!fireflies?.drawn || fireflies.place !== 0 || fireflies.kind !== 0) {
      fail(`Monitor is told of Fireflies so: ${JSON.stringify(fireflies)}`);
    }
    if (!tailwind?.drawn || tailwind.place < 1 || tailwind.kind !== 1) {
      fail('Monitor is told of Tailwind alone in its page so: '
           + `${JSON.stringify({ ...tailwind, spans: undefined })}`);
    }
    if (!(itself?.flags & 4)) fail('Monitor is not told which is itself');
    // and it reads it as the host wrote it
    await sleep(1000);
    board = ggg.watch.board(monitor.number);
    const k = board.apps.findIndex((a) => a.name === 'tailwind');
    const apps = Number(await value(monitor.number, '(apps)'));
    const place = Number(await value(monitor.number,
                                     `(watched-app.place (app-at ${k}))`));
    const length = Number(await value(
      monitor.number, `(watch-name-length (app-at ${k}))`));
    if (apps !== board.apps.length || place !== tailwind.place
        || length !== 'tailwind'.length) {
      fail(`Monitor reads ${apps} apps, Tailwind's place ${place} and its `
           + `name ${length} long; the host told ${board.apps.length}, `
           + `${tailwind.place}, 8`);
    }
    const got = await ggg.readOf(monitor);
    if (!got || lit(got) < 0.5) {
      fail(`Monitor draws ${got ? 'little' : 'nothing'}`);
    }
    console.log(`desktop: monitor ok, ${apps} apps told and read, `
                + `Tailwind in another page at ${
                  Math.round(tailwind.drawn / tailwind.age)} fps`);
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
