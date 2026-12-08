// tests/beeps.js - apps/beeps.schwa in a browser, heard by nobody: the
// host's part of sound (host/web/ggg-sound.js). No device is asked for
// until a key goes down; the key's own sound is then made, in the
// device's thread, of the record that the page sent there; eight
// voices that are each as loud as a wave can be come out within 1; and
// when they are over there is silence. What the sounds are like is
// checked by ear, by the checks that the app shows. Run in the page by
// tools/shot.mjs as its --eval, which presses the keys after it: 1,
// and when that is over 9.
(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const told = () => ggg.sound.told();
  // Asks ten times a second until something has been heard and is
  // over, and returns the loudest sample of it. An answer of silence
  // says that it is over only if frames were made since the answer
  // before: on a busy machine two come with none made between them.
  const heard = async (what) => {
    let most = 0;
    let made = 0;
    for (let asked = 0; asked < 150; asked++) {
      await wait(100);
      const { frames, loudest } = await told();
      if (most > 0 && loudest === 0 && frames > made) return most;
      most = Math.max(most, loudest);
      made = frames;
    }
    throw new Error(`${what} was waited for, and ${most ? 'went on' : 'none'}`);
  };
  try {
    await wait(300);
    if ((await told()).frames) throw new Error('a device before any key');
    // a coin, half as loud as a wave can be, in the middle: each side
    // has it at the square root of a half of that
    const coin = await heard('a coin');
    if (Math.abs(coin - 0.5 * Math.SQRT1_2) > 0.01) {
      throw new Error(`a coin's loudest sample was ${coin}`);
    }
    const eight = await heard('eight voices');
    if (!(eight > 0.9 && eight <= 1)) {
      throw new Error(`eight loud voices came out at ${eight}`);
    }
    if (ggg.sound.rate < 8000) throw new Error(`a rate of ${ggg.sound.rate}`);
    console.log(`beeps: ok at ${ggg.sound.rate}`);
  } catch (e) {
    console.log(`beeps: ${e.message}`);
  }
})();
0;
