// tests/desktop-apps.js - what tools/shot.mjs runs in host/web/desktop.html
// with apps opened, headless: the desktop's ground and each app's window
// are to draw, each its own frames, read back from its own GPU device;
// and the core's own session, which isn't seen, is to draw none. It
// logs "desktop: apps ok", or what went otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const lit = ({ width, height, data }) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] + data[i + 1] + data[i + 2] > 30) n++;
    }
    return n / (width * height);
  };
  try {
    const seen = [];
    for (let t = 0; t < 120; t++) {
      if ([...ggg.windows.values()].filter((one) => one.frames > 30)
        .length >= 3) break;
      await sleep(250);
    }
    const core = ggg.windows.get(0);
    if (!core || core.frames) {
      throw new Error(`the core's own session, unseen, drew ${
        core?.frames} frames`);
    }
    for (const one of ggg.windows.values()) {
      if (one.number === 0) continue;
      const got = await ggg.readOf(one);
      if (!got || lit(got) < 0.5) {
        throw new Error(`${one.label} draws ${got ? 'little' : 'nothing'}`);
      }
      seen.push(`${one.label} ${one.frames} frames`);
    }
    if (seen.length < 3) throw new Error(`only ${seen.join(', ')}`);
    console.log(`desktop: apps ok, ${seen.join(', ')}`);
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
