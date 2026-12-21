// tests/desktop-sound.js - what tools/shot.mjs runs in host/web/desktop.html
// with Beeps opened in a window (apps/beeps.schwa), headless: the
// window's session is heard by a sound side of its own, made of its
// pieces in the thread that the browser has for a sound device, once it
// says something is to be heard. No device is made for a button that
// goes down while nothing has been said; then a key that the app plays a
// coin at makes one, and the coin is heard whole, half as loud as a wave
// can be, in the middle (as tests/beeps.js hears it of the module). The
// desktop's own session and the console's, which say nothing, have no
// sound side; and closed, the window is heard no more. It logs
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
    // closed, by its button, as a person closes it
    const close = [...beeps.element.querySelectorAll('.bar button')]
      .find((b) => b.textContent === 'close').getBoundingClientRect();
    await shot(`click:${Math.round((close.left + close.right) / 2)}:`
               + `${Math.round((close.top + close.bottom) / 2)}`);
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
