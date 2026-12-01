// tools/shot.mjs - runs an app in headless Chromium, which draws with
// WebGPU in software if it has to, and takes a picture of it:
//
//   node --experimental-websocket tools/shot.mjs APP [PNG] [options]
//     --ms N        how long to let it run first (3000)
//     --size WxH    the window, in CSS pixels (960x640)
//     --scale N     device pixels per CSS pixel (1)
//     --do STEPS    what to do before the picture, separated by commas:
//                   move:X:Y, click:X:Y, key:NAME, wait:MS
//     --eval JS     JavaScript to run in the page before the steps, where
//                   ggg.exports is the module's exports
//     --page PATH   another page of the tree to load, in place of the
//                   host's: its text is printed, and a picture taken if
//                   it runs a module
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
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const ms = Number(option('ms', 3000));
const [width, height] = option('size', '960x640').split('x').map(Number);
const scale = Number(option('scale', 1));
const steps = option('do', '').split(',').filter(Boolean);
const page = option('page', null);
const script = option('eval', null);
const app = args[0] ?? 'fireflies';
const png = args[1] ?? `out/${app}.png`;
const home = `host/index.html?app=${app}&headless`;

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
  ?? ['--enable-unsafe-webgpu', '--enable-features=Vulkan'];
const chromium = spawn('chromium', [
  '--headless=new', '--no-sandbox', '--hide-scrollbars', ...drawing,
  '--remote-debugging-port=0', `--user-data-dir=${profile}`,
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
};

async function step(text) {
  const [what, a, b] = text.split(':');
  const at = { x: Number(a), y: Number(b), button: 'left', clickCount: 1 };
  if (what === 'wait') {
    await sleep(Number(a));
  } else if (what === 'move') {
    await send('Input.dispatchMouseEvent',
               { type: 'mouseMoved', x: at.x, y: at.y });
  } else if (what === 'click') {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
  } else if (what === 'key') {
    const [key, code] = keys[a] ?? [a, a.toUpperCase().charCodeAt(0)];
    const event = { key, windowsVirtualKeyCode: code };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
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

let failed = false;
try {
  const { targetId } = await send('Target.createTarget',
                                  { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget',
                              { targetId, flatten: true }));
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',
             { width, height, deviceScaleFactor: scale, mobile: false });
  await send('Page.navigate',
             { url: `${origin}/${page ?? home}` });
  await sleep(ms);
  if (script) {
    const ran = await send('Runtime.evaluate',
                           { expression: script, awaitPromise: true });
    if (ran.exceptionDetails) throw new Error('--eval threw');
  }
  for (const s of steps) await step(s);
  // an app that stopped draws no more, so there is no frame to wait for:
  // what the page says of it is written in the picture's place
  const runs = await send('Runtime.evaluate',
                          { expression: '!!window.ggg && !ggg.stopped' });
  const state = await send('Runtime.evaluate', {
    expression: 'window.ggg ? JSON.stringify({ frames: ggg.frames, ' +
      'records: ggg.records }) + (ggg.stopped ? "\\n" + ' +
      'document.body.innerText.trim() : "") : document.body.innerText',
  });
  console.log(state.result.value);
  if (runs.result.value) {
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
