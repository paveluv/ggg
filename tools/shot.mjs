// tools/shot.mjs - runs an app in headless Chromium, which draws with
// WebGPU in software if it has to, and takes a picture of it:
//
//   node --experimental-websocket tools/shot.mjs APP [PNG] [options]
//     --ms N        how long to let it run first (3000)
//     --size WxH    the window, in CSS pixels (960x640)
//     --scale N     device pixels per CSS pixel (1)
//     --do STEPS    what to do before the picture, separated by commas:
//                   move:X:Y, click:X:Y, right:X:Y, a click of the
//                   right button, down:X:Y and up:X:Y, the button of a
//                   drag, key:NAME, or key:alt+NAME and so with ctrl
//                   and shift, type:TEXT, a key for each of its
//                   characters, wait:MS, put:FROM:TO, which writes
//                   what a file of the tree has over another, as an
//                   editor that saves a change does
//     --eval JS     JavaScript to run in the page before the steps, where
//                   ggg.exports is the module's exports, and ggg.app
//                   what an app is sent: ggg.app.key(code, mods). What
//                   it returns is waited for, if it is a promise. It
//                   may do a step itself, as a person would, with the
//                   mouse and the keys that the browser has, and not
//                   events of its own: await shot('click:X:Y')
//     --film FILE   films the app while --eval's JavaScript runs, in
//                   place of the picture: an MP4, or whatever else
//                   FILE's name says, which ffmpeg makes of the frames
//     --fps N       how many frames a second the film has (60)
//
// A film is made a frame at a time, on a clock of its own: the app is
// told that a frame's time has passed, makes the frame, and that is
// read back as the GPU drew it, however long it took. So the film is
// the app as it is at that many frames a second, at any size, whatever
// this machine could show as it happens. What is done in the film
// waits by the film's clock: film.wait(ms), where it would set a timer.
// A frame that is read back has nobody's mouse in it, so the film has
// a pointer of its own, drawn on each frame: film.place(x, y) puts it
// somewhere, film.move(x, y, ms) takes it to a place over so long, and
// film.click() clicks where it is. The app is told of each as it is of
// a mouse.
//     --page PATH   another page of the tree to load, in place of the
//                   host's: its text is printed, and a picture taken if
//                   it runs a module
//     --no-picture  take no picture: for a test of what the page says,
//                   which then need not wait for a GPU that is long at
//                   an app's shaders to draw a frame
//     --plain       serve the tree as any static server does. Otherwise
//                   its pages are served as isolated from other sites,
//                   which an app that runs threads needs; served plain,
//                   such an app's page has to see to that itself
//
// It serves the tree itself, prints what the page logs, and then the
// frames and records the host counted. It talks to Chromium over the
// DevTools protocol, with nothing but Node.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import {
  mkdtempSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const plain = flag('plain');
const blind = flag('no-picture');
const ms = Number(option('ms', 3000));
const [width, height] = option('size', '960x640').split('x').map(Number);
const scale = Number(option('scale', 1));
const steps = option('do', '').split(',').filter(Boolean);
const page = option('page', null);
const script = option('eval', null);
const film = option('film', null);
const fps = Number(option('fps', 60));
const app = args[0] ?? 'fireflies';
const png = args[1] ?? `out/${app}.png`;
const home = `host/web/index.html?app=${app}&headless${film ? '&stepped' : ''}`;

const sleep = (t) => new Promise((done) => setTimeout(done, t));

// ---- the tree, served

const types = {
  '.html': 'text/html', '.js': 'text/javascript',
  '.wasm': 'application/wasm', '.png': 'image/png',
};
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, 'http://x').pathname);
  try {
    const body = readFileSync(join('.', path));
    response.writeHead(200, {
      'content-type': types[extname(path)] ?? 'application/octet-stream',
      // as most servers say it: a browser may then take a file that is
      // old for one that stays as it is, and not ask for it again
      'last-modified': statSync(join('.', path)).mtime.toUTCString(),
      ...(plain ? {} : {
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'require-corp',
      }),
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- Chromium, and the protocol

const profile = mkdtempSync(join(tmpdir(), 'ggg-shot-'));
// GGG_CHROMIUM_FLAGS replaces the flags that choose how Chromium draws.
const drawing = process.env.GGG_CHROMIUM_FLAGS?.split(' ').filter(Boolean)
  ?? (process.platform === 'darwin' ? ['--enable-unsafe-webgpu']
    : ['--enable-unsafe-webgpu', '--enable-features=Vulkan']);
// A Mac's Chromium draws by Metal, and runs in its sandbox as it is;
// Linux's, in a container or as root, starts only without one.
const unboxed = process.platform === 'darwin' ? [] : ['--no-sandbox'];
// It is muted: an app that is heard is run here with nobody to hear, and
// a browser with no screen still has the machine's speakers. Its sound
// is made all the same, and a test asks the host what was.
const chromium = spawn('chromium', [
  '--headless=new', ...unboxed, '--hide-scrollbars', '--mute-audio',
  ...drawing, '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

const endpoint = await new Promise((done, fail) => {
  let text = '';
  chromium.stderr.on('data', (chunk) => {
    text += chunk;
    const found = text.match(/DevTools listening on (ws:\/\/\S+)/);
    if (found) done(found[1]);
  });
  chromium.on('exit', () => fail(new Error('Chromium exited early')));
});

const socket = new WebSocket(endpoint);
await new Promise((done) => socket.addEventListener('open', done));
let nextId = 1;
const waiting = new Map();
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const { done, fail } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) fail(new Error(message.error.message));
    else done(message.result);
    return;
  }
  const p = message.params;
  if (message.method === 'Runtime.consoleAPICalled') {
    const text = p.args.map((a) => a.value ?? a.description).join(' ');
    console.log(`[${p.type}] ${text}`);
  } else if (message.method === 'Runtime.exceptionThrown') {
    const d = p.exceptionDetails;
    console.log(`[exception] ${d.exception?.description ?? d.text}`);
  } else if (message.method === 'Log.entryAdded') {
    console.log(`[${p.entry.level}] ${p.entry.text}`);
  } else if (message.method === 'Runtime.bindingCalled'
             && p.name === 'shotStep') {
    // a step that the page's script asked for, and then the page is
    // told that it is done
    step(p.payload).then(
      () => send('Runtime.evaluate', { expression: 'shotStepped(true)' }),
      () => send('Runtime.evaluate', { expression: 'shotStepped(false)' }));
  }
});

let sessionId;
function send(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((done, fail) => waiting.set(id, { done, fail }));
}

const keys = {
  left: ['ArrowLeft', 37], right: ['ArrowRight', 39], up: ['ArrowUp', 38],
  down: ['ArrowDown', 40], space: [' ', 32], return: ['Enter', 13],
  escape: ['Escape', 27], backspace: ['Backspace', 8],
  home: ['Home', 36], end: ['End', 35],
  f1: ['F1', 112],
  backquote: ['`', 192, 'Backquote'],
};

let pressed = 0;                        // the mouse's buttons that are down

async function step(text) {
  const [what, a, b] = text.split(':');
  const at = { x: Number(a), y: Number(b), button: 'left', clickCount: 1 };
  if (what === 'wait') {
    await sleep(Number(a));
  } else if (what === 'put') {
    writeFileSync(b, readFileSync(a));
  } else if (what === 'move') {
    await send('Input.dispatchMouseEvent',
               { type: 'mouseMoved', x: at.x, y: at.y, buttons: pressed,
                 button: pressed ? 'left' : 'none' });
  } else if (what === 'down') {
    pressed = 1;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
  } else if (what === 'up') {
    pressed = 0;
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
  } else if (what === 'click' || what === 'right') {
    if (what === 'right') at.button = what;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
  } else if (what === 'key') {
    const held = a.split('+');
    const named = held.pop();
    const modifiers = held.reduce(
      (sum, name) => sum | { alt: 1, ctrl: 2, shift: 8 }[name], 0);
    const [key, number, place] = keys[named]
      ?? [named, named.toUpperCase().charCodeAt(0)];
    const code = place ? place
      : /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}`
      : /^[0-9]$/.test(key) ? `Digit${key}` : key === ' ' ? 'Space' : key;
    const event = { key, code, modifiers, windowsVirtualKeyCode: number };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  } else if (what === 'type') {
    for (const key of text.slice(5)) {
      const event = { key, text: key };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key });
    }
  } else {
    throw new Error(`${text} is not a step`);
  }
}

// The picture is the frame as the GPU drew it, read back by the host:
// headless Chromium's own screenshot leaves a WebGPU canvas out.
const picture = `ggg.read().then(({ width, height, data }) => {
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  copy.getContext('2d').putImageData(
    new ImageData(data, width, height), 0, 0);
  return copy.toDataURL('image/png');
})`;

// What a film has in the page. film.wait(ms) waits by the film's clock.
// filmStep(ms) moves the clock on and has the app make the frame, after
// what was waiting for that time has gone on; filmFrame(ms) does too,
// and returns the frame as a JPEG in base64, after "1" if what is done
// in the film is over, or "0". The pointer is in the page's pixels, and
// is drawn on a frame once it has been put somewhere: an arrow, and
// for a third of a second after a click a ring that widens.
const filming = `(() => {
  const copy = document.createElement('canvas');
  let pen = null;
  let now = 0;
  let waits = [];
  const pointer = { x: 0, y: 0, seen: false, clicked: -1000 };
  const arrow = [[0, 0], [0, 16.5], [4.2, 12.6], [7.2, 19.2], [9.9, 18],
                 [6.9, 11.6], [12.4, 11.6]];
  window.film = {
    over: false,
    wait: (ms) => new Promise((done) => waits.push({ at: now + ms, done })),
    place(x, y) {
      Object.assign(pointer, { x, y, seen: true });
      ggg.app.pointer(0, x, y, 0);
    },
    // slowly away, quickly across, and slowly in
    async move(x, y, ms = 700) {
      const from = { x: pointer.x, y: pointer.y };
      const began = now;
      pointer.seen = true;
      while (now - began < ms) {
        const part = (now - began) / ms;
        const eased = part * part * (3 - 2 * part);
        film.place(from.x + (x - from.x) * eased,
                   from.y + (y - from.y) * eased);
        await film.wait(1);
      }
      film.place(x, y);
    },
    async click() {
      pointer.clicked = now;
      ggg.app.pointer(1, pointer.x, pointer.y, 0);
      await film.wait(90);
      ggg.app.pointer(2, pointer.x, pointer.y, 0);
    },
  };
  // Draws the pointer on the frame, k of the frame's pixels to one of
  // the page's.
  const point = (k) => {
    const since = now - pointer.clicked;
    if (since < 330) {
      pen.beginPath();
      pen.arc(pointer.x * k, pointer.y * k, (5 + 15 * since / 330) * k,
              0, 2 * Math.PI);
      pen.strokeStyle = 'rgba(255, 255, 255, ' + (1 - since / 330) + ')';
      pen.lineWidth = 2 * k;
      pen.stroke();
    }
    pen.save();
    pen.translate(pointer.x * k, pointer.y * k);
    pen.scale(1.15 * k, 1.15 * k);
    pen.beginPath();
    arrow.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
    pen.closePath();
    pen.shadowColor = 'rgba(0, 0, 0, 0.6)';
    pen.shadowBlur = 3 * k;
    pen.shadowOffsetY = k;
    pen.fillStyle = '#fff';
    pen.fill();
    pen.shadowColor = 'transparent';
    pen.lineJoin = 'round';
    pen.lineWidth = 1.2;
    pen.strokeStyle = '#111';
    pen.stroke();
    pen.restore();
  };
  window.filmStep = async (ms) => {
    now += ms;
    const due = waits.filter((w) => w.at <= now);
    waits = waits.filter((w) => w.at > now);
    for (const w of due) w.done();
    // what waited does what it does next, before the frame is made
    await new Promise((turn) => setTimeout(turn, 0));
    await ggg.step(now);
  };
  window.filmFrame = async (ms) => {
    const read = ggg.read();
    await filmStep(ms);
    const f = await read;
    if (!pen) {
      copy.width = f.width;
      copy.height = f.height;
      pen = copy.getContext('2d');
    }
    pen.putImageData(new ImageData(f.data, f.width, f.height), 0, 0);
    if (pointer.seen) point(f.width / innerWidth);
    return (film.over ? '1' : '0')
      + copy.toDataURL('image/jpeg', 0.97).split(',')[1];
  };
})()`;

// Films the app while `script` runs in its page: a second of the app
// first, which is not in the film, and then a frame at a time, each
// handed to ffmpeg as it is made.
async function makeFilm() {
  const run = async (expression) => {
    const made = await send('Runtime.evaluate',
                            { expression, awaitPromise: true });
    if (made.exceptionDetails) {
      throw new Error(`the film: ${made.exceptionDetails.text}`);
    }
    return made.result.value;
  };
  await run(filming);
  for (let i = 0; i < fps; i++) await run(`filmStep(${1000 / fps})`);
  const ffmpeg = spawn('ffmpeg', [
    '-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps),
    '-c:v', 'mjpeg', '-i', '-', '-pix_fmt', 'yuv420p', '-crf', '16',
    '-preset', 'slow', '-movflags', '+faststart', film,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ended = new Promise((done, fail) => {
    ffmpeg.on('error', () => fail(
      new Error('a film needs ffmpeg, and there is none')));
    ffmpeg.on('exit', done);
  });
  await run(`void Promise.resolve(${script ?? 'null'}).then(
    () => { film.over = true; },
    (e) => { film.over = true; console.error(String(e)); })`);
  let frames = 0;
  for (;;) {
    const made = await run(`filmFrame(${1000 / fps})`);
    const more = ffmpeg.stdin.write(Buffer.from(made.slice(1), 'base64'));
    if (!more) await new Promise((go) => ffmpeg.stdin.once('drain', go));
    frames++;
    if (made[0] === '1') break;
  }
  ffmpeg.stdin.end();
  if (await ended !== 0) throw new Error('ffmpeg made no film');
  console.log(`${film}: ${frames} frames, ${(frames / fps).toFixed(1)} s`);
}

let failed = false;
try {
  const { targetId } = await send('Target.createTarget',
                                  { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget',
                              { targetId, flatten: true }));
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Runtime.addBinding', { name: 'shotStep' });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.shot = (step) => new Promise((done, fail) => {
      window.shotStepped = (ok) =>
        ok ? done() : fail(new Error(step + ' is not a step'));
      shotStep(step);
    });`,
  });
  await send('Emulation.setDeviceMetricsOverride',
             { width, height, deviceScaleFactor: scale, mobile: false });
  await send('Page.navigate',
             { url: `${origin}/${page ?? home}` });
  await sleep(ms);
  if (film) {
    await makeFilm();
  } else if (script) {
    const ran = await send('Runtime.evaluate',
                           { expression: script, awaitPromise: true });
    const threw = ran.exceptionDetails;
    if (threw) {
      throw new Error('--eval threw: '
                      + (threw.exception?.description ?? threw.text));
    }
  }
  for (const s of steps) await step(s);
  // an app that stopped draws no more, so there is no frame to wait for:
  // what the page says of it is written in the picture's place
  const runs = await send('Runtime.evaluate',
                          { expression: '!!window.ggg && !ggg.stopped' });
  const state = await send('Runtime.evaluate', {
    expression: 'window.ggg ? JSON.stringify({ frames: ggg.frames, ' +
      'records: ggg.records, took: ggg.took }) + (ggg.stopped ? "\\n" + ' +
      'document.body.innerText.trim() : "") : document.body.innerText',
  });
  console.log(state.result.value);
  // a film is in the picture's place: no frame is made unasked there
  if (runs.result.value && !film && !blind) {
    const shot = await send('Runtime.evaluate',
                            { expression: picture, awaitPromise: true });
    if (!shot.result.value) throw new Error('the page gave no picture');
    writeFileSync(png,
                  Buffer.from(shot.result.value.split(',')[1], 'base64'));
    console.log(png);
  }
} catch (e) {
  console.log(`failed: ${e.message}`);
  failed = true;
}
socket.close();
chromium.kill();
server.close();
await sleep(200);
rmSync(profile, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
