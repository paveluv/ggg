// tests/desktop-threads.js - what tools/shot.mjs runs in
// host/web/desktop.html with Galaxy opened, headless: an app in a window
// has threads of its own, as many as the machine runs, all at one job at
// once. What is typed is what they all run, and so is a library that is
// loaded again. A job that never ends is
// broken off by the window's button, and the app has all its threads
// again; while its app is stopped, a thread waits where it is; and it
// ends with its window. It logs "desktop: threads ok", or what went
// otherwise.
(async () => {
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const fail = (why) => {
    throw new Error(why);
  };
  const until = async (what, why, times = 400) => {
    for (let t = 0; t < times; t++) {
      if (await what()) return;
      await sleep(25);
    }
    fail(typeof why === 'function' ? why() : why);
  };
  const said = (one, from) => ggg.heard.slice(from).filter(
    (line) => line.number === one.number && line.kind !== 5);
  // enters a statement, and returns what the compiler says of it, or
  // what it gives
  const enter = async (one, text) => {
    const from = ggg.heard.length;
    const answer = await ggg.ask({ ask: 'statement', n: one.number, text });
    const line = answer.find(([what]) => what === 'say' || what === 'error');
    if (line) return line[1];
    await until(() => said(one, from).length, `no answer to ${text}`);
    return said(one, from)[0].text;
  };
  const want = async (one, text, wanted) => {
    const got = await enter(one, text);
    if (!wanted.test(got)) fail(`${text} says "${got}", not ${wanted}`);
  };
  try {
    const cores = navigator.hardwareConcurrency;
    let one;
    await until(() => {
      one = [...ggg.windows.values()].find((o) => o.label === 'galaxy');
      return one && said(one, 0).some(({ text }) => /ms a step/.test(text));
    }, 'galaxy times no step', 1600);
    const [{ text: step }] = said(one, 0).filter(
      ({ text }) => /ms a step/.test(text));
    if (!step.startsWith(`galaxy: ${cores} threads`)) {
      fail(`it says "${step}", on ${cores}`);
    }

    // a job that ends only if every thread is at it at once
    await want(one, '(buffer cells i32 4)', /^defined/);
    await want(one, `(func (cell [i i32]) -> (@ i32) (+ cells i))`,
               /^defined/);
    await want(one, '(func (worth) -> i32 1)', /^defined/);
    await want(one, `(func (meet [from i32] [to i32] [all i32])
      (drop (i32.atomic.rmw.add (cell 0) 1))
      (while (< (i32.atomic.load (cell 0)) all) (nop))
      (drop (i32.atomic.rmw.add (cell 1) (worth))))`, /^defined/);
    await want(one, `(func (together) -> i32
      (i32.atomic.store (cell 0) 0)
      (i32.atomic.store (cell 1) 0)
      (let ([all (+ (pool-threads) 1)])
        (parallel-each (function range-body meet) 0 all all))
      (^ (cell 1)))`, /^defined/);
    const all = (n) => want(one, '(together)', new RegExp(`^${n * cores}$`));
    await all(1);
    await want(one, '(func (worth) -> i32 7)', /^redefined/);
    await all(7);
    // and so is the pool's own library, loaded again: each number of a
    // job is done twice by it, in every thread
    await shot('put:next/pool.schwa:ggg/pool.schwa');
    const [[, loaded]] = await ggg.ask({ ask: 'load', n: one.number,
                                         text: '(ggg pool)' });
    if (!loaded.includes('1 redefined')) fail(`it says "${loaded}"`);
    await all(14);

    // the app's own job never ends: nothing is drawn, and its button
    // has it stop, and go on
    const { stopper } = one;
    await want(one, `(func (pull [from i32] [to i32] [arg i32])
      (while 1 (nop)))`, /^redefined/);
    await until(() => /^no frame for/.test(one.stats.textContent),
                () => `with a job that never ends, its bar says "${
                  one.stats.textContent}"`);
    stopper.click();
    await until(() => one.stopped, 'its button does not stop it');
    await want(one, `(func (pull [from i32] [to i32] [arg i32])
      (for (i from to)
        (set! (body-ax i) 0.0)
        (set! (body-ay i) 0.0)))`, /^redefined/);
    stopper.click();
    const { frames } = one;
    await until(() => one.frames > frames + 20, 'it does not go on');
    await all(14);

    // a thread of its own, which counts in the window's memory
    await want(one, `(func (counts [at i32])
      (while 1 (drop (i32.atomic.rmw.add ((@ i32) at) 1))))`, /^defined/);
    const at = Number(await enter(one, '(i32 (cell 2))'));
    const counted = () => Atomics.load(
      new Int32Array(one.word.buffer, at, 1), 0);
    await ggg.ask({ ask: 'statement', n: one.number,
                    text: `(thread-start (function thread-body counts) ${
                      at})` });
    await until(counted, 'its thread does not count');
    const goesOn = async () => {
      const was = counted();
      await sleep(150);
      return counted() !== was;
    };
    if (!await goesOn()) fail('its thread does not go on');
    stopper.click();
    await until(() => one.stopped, 'its button does not stop it again');
    await sleep(100);
    if (await goesOn()) fail('it is stopped, and its thread goes on');
    stopper.click();
    await sleep(100);
    if (!await goesOn()) fail('it goes on, and its thread does not');
    await ggg.ask({ ask: 'end', n: one.number });
    await until(() => !ggg.windows.has(one.number), 'it does not close');
    await sleep(400);
    if (await goesOn()) fail('it is closed, and its thread goes on');
    console.log(`desktop: threads ok, ${cores} at once`);
  } catch (e) {
    console.log(`desktop: FAIL ${e.message}`);
  }
})()
