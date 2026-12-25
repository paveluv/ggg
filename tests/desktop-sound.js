// tests/desktop-sound.js - what tools/shot.mjs runs in host/web/desktop.html
// with Beeps opened in a window (apps/beeps.schwa), headless: the
// window's session is heard by a sound side of its own, made of its
// pieces in the thread that the browser has for a sound device, once it
// says something is to be heard. No device is made for a button that
// goes down while nothing has been said; then a key that the app plays a
// coin at makes one, and the coin is heard whole, half as loud as a wave
// can be, in the middle (as tests/beeps.js hears it of the module); and
// again, by the library that mixes it as another file has it. The
// desktop's own session and the console's, which say nothing, have no
// sound side. An engine that goes on and on is quiet while the window is
// stopped, and is heard again once it goes on; and closed, the window
// is heard no more. It logs
// "desktop: sound ok", or what went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  // Asks ten times a second until something has been heard and is over,
  // and returns the loudest sample of it (tests/beeps.js).
  const heard = async (one, what) => {
    let most = 0;
    let made = 0;
    for (let asked = 0; asked < 150; asked++) {
      await sleep(100);
      const { frames, loudest } = await ggg.told(one);
      if (most > 0 && loudest === 0 && frames > made) return most;
      most = Math.max(most, loudest);
      made = frames;
    }
    throw new Error(`${what} was waited for, and ${most ? 'went on' : 'none'}`);
  };
  try {
    let beeps = null;
    for (let t = 0; t < 120 && !(beeps?.frames > 10); t++) {
      beeps = [...ggg.windows.values()].find((o) => o.label === 'beeps');
      await sleep(250);
    }
    if (!beeps) throw new Error('Beeps has no window');
    const sides = () => [...ggg.windows.values()].filter((o) => o.sound)
      .map((o) => o.label).join(', ');
    if (ggg.audio || sides()) {
      throw new Error(`a sound device before any button: ${sides()}`);
    }
    // its bar, which gives it the keys and plays nothing
    const bar = beeps.element.querySelector('.bar').getBoundingClientRect();
    await shot(`click:${Math.round(bar.left + 12)}:`
               + `${Math.round((bar.top + bar.bottom) / 2)}`);
    await sleep(300);
    if (ggg.audio || sides()) {
      throw new Error(`a sound device with nothing said: ${sides()}`);
    }
    await shot('key:1');
    const coin = await heard(beeps, 'a coin');
    if (sides() !== 'beeps') {
      throw new Error(`sound sides for ${sides()}, not Beeps alone`);
    }
    if (Math.abs(coin - 0.5 * Math.SQRT1_2) > 0.01) {
      throw new Error(`a coin's loudest sample was ${coin}`);
    }
    // the library that mixes what is heard, loaded again, is another in
    // the sound side too, which goes on: half as loud
    await shot('put:next/sound.schwa:ggg/sound.schwa');
    await ggg.ask({ ask: 'load', n: beeps.number, text: '(ggg sound)' });
    await shot('key:1');
    const quieter = await heard(beeps, 'a coin of the new library');
    if (Math.abs(quieter - 0.5 * coin) > 0.01) {
      throw new Error(`a coin that was ${coin} loud is ${quieter}, by a `
                      + 'library that makes it half');
    }
    // a button of its bar, pressed as a person presses it
    const press = (text) => {
      const box = [...beeps.element.querySelectorAll('.bar button')]
        .find((b) => b.textContent === text).getBoundingClientRect();
      return shot(`click:${Math.round((box.left + box.right) / 2)}:`
                  + `${Math.round((box.top + box.bottom) / 2)}`);
    };
    // the loudest of the next half second
    const next = async () => {
      await ggg.told(beeps);
      await sleep(500);
      return (await ggg.told(beeps)).loudest;
    };
    await shot('key:e');
    await sleep(500);
    const engine = await next();
    if (!(engine > 0)) throw new Error('the engine is not heard');
    await press('stop');
    await sleep(300);
    if (await next() !== 0) throw new Error('a stopped window is heard');
    await press('go on');
    await sleep(300);
    const after = await next();
    if (!(after > 0.5 * engine)) {
      throw new Error(`the engine, as loud as ${engine}, is ${after} once `
                      + 'the window goes on');
    }
    await press('close');
    for (let t = 0; t < 40 && ggg.windows.has(beeps.number); t++) {
      await sleep(50);
    }
    if (ggg.windows.has(beeps.number)) throw new Error('it was not closed');
    const was = (await ggg.told(beeps)).frames;
    await sleep(400);
    if ((await ggg.told(beeps)).frames !== was) {
      throw new Error('its sound device goes on after it was closed');
    }
    console.log(`desktop: sound ok, a coin as loud as ${coin.toFixed(3)}`);
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
