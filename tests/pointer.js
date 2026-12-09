// tests/pointer.js - run in the page of an app that has the page hold
// the pointer for it (tools/shot.mjs --eval, with apps/starlings.schwa,
// which asks at M and lets go at Escape). A browser gives a pointer,
// refuses it and takes it back by rules of its own, so the browser's
// part is played here: what is tried is the page's, that a pointer
// which is held is told on past the app's edge by how far the mouse
// went, and that the app is told when it is refused or taken back.
(async () => {
  const canvas = document.getElementById('screen');
  const told = [];
  const { pointer } = ggg.app;
  ggg.app.pointer = (what, x, y, button) => {
    told.push([what, Math.round(x), Math.round(y)].join(' '));
    return pointer(what, x, y, button);
  };
  let locked = false, gives = false;
  Object.defineProperty(document, 'pointerLockElement',
                        { get: () => (locked ? canvas : null),
                          configurable: true });
  const changed = () => document.dispatchEvent(new Event('pointerlockchange'));
  canvas.requestPointerLock = () => {
    if (!gives) return Promise.reject(new Error('refused'));
    locked = true;
    changed();
    return Promise.resolve();
  };
  document.exitPointerLock = () => {
    locked = false;
    changed();
  };
  const box = canvas.getBoundingClientRect();
  const move = (x, y, movementX, movementY) => canvas.dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: box.left + x, clientY: box.top + y, movementX, movementY,
      bubbles: true }));
  const key = (code) => {
    ggg.app.key(code, 0);
    ggg.app.keyUp(code, 0);
  };
  const soon = () => new Promise((done) => setTimeout(done, 50));
  const said = [];
  const next = async () => {
    await soon();
    said.push(told.splice(0).join(', '));
  };

  // the app has the mouse given back, whatever it began with
  key(27);
  await next();
  said.length = 0;
  // M: the pointer is asked for, and refused: the app is told
  key(109);
  await next();
  // given: where it is goes on from where it was, past any edge
  gives = true;
  move(100, 50, 0, 0);
  key(109);
  move(100, 50, 30, -10);
  move(100, 50, 2000, 0);
  await next();
  // the browser takes it back, as at Escape: the app is told
  locked = false;
  changed();
  await next();
  // the app lets go of it itself: it is told nothing
  key(109);
  key(27);
  move(300, 200, 0, 0);
  await next();
  const want = ['3 0 0', '0 100 50, 0 130 40, 0 2130 40', '3 2130 40',
                '0 300 200'];
  console.log(JSON.stringify(said) === JSON.stringify(want)
              && !locked ? 'pointer: ok'
              : `pointer: ${JSON.stringify(said)} ${locked}`);
})()
