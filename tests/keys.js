// tests/keys.js - run in the page of an app (tools/shot.mjs --eval): a
// key that the app is told of as down is told as up, by the code that
// it was told as down by, though what the key types changes while it is
// held. An app that goes while a key is held would else go on for good:
// as it would by a repeat of the key that comes after the key came up,
// or by a key that comes up with no place said.
(() => {
  const told = [];
  const { key, keyUp } = ggg.app;
  ggg.app.key = (code, held) => {
    told.push(`down ${code}`);
    return key(code, held);
  };
  ggg.app.keyUp = (code, held) => {
    told.push(`up ${code}`);
    return keyUp(code, held);
  };
  const send = (type, typed, shiftKey) => window.dispatchEvent(
    new KeyboardEvent(type, { key: typed, code: 'KeyW', shiftKey }));
  // with Shift held W goes down; Shift comes up, and then the key, which
  // types w by then
  send('keydown', 'W', true);
  send('keyup', 'w', false);
  // w goes down; Shift goes down, and the key repeats as W; it comes up
  send('keydown', 'w', false);
  send('keydown', 'W', true);
  send('keyup', 'W', true);
  // and the window is left with the key held
  send('keydown', 'w', false);
  window.dispatchEvent(new Event('blur'));
  send('keyup', 'w', false);
  // a repeat that comes after its key came up is of no key
  send('keydown', 'w', false);
  send('keyup', 'w', false);
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', repeat: true }));
  // and a key that comes up with no place said is the one that is down
  // and types the same
  send('keydown', 'w', false);
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'W', code: '' }));
  send('keydown', 'w', false);
  send('keyup', 'w', false);
  const want = 'down 87, up 87, down 119, up 119, down 87, up 87, '
    + 'down 119, up 119, down 119, up 119, down 119, up 119, '
    + 'down 119, up 119';
  console.log(told.join(', ') === want ? 'keys: ok'
              : `keys: ${told.join(', ')}`);
})()
