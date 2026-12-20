// tests/http.mjs - URLs downloaded over HTTP/1.1 (ggg/net/download.schwa,
// ggg/net/http.schwa), from servers of this script's on this machine:
// nothing here needs the internet.
//
//   node tests/http.mjs out/get.wasm [out/get-program]
//
// tests/get.schwa is run as a program, by Node and, where it is given,
// as a binary with no engine in it, for:
//
// - the request as it is sent, to the byte;
// - a body by its length, in chunks with an extension and a trailer, and
//   to the connection's end, with a field folded over two lines; 5 MB
//   each way, which must come as they were sent;
// - a 103 passed over, a 204 with no body, a 404 that is done;
// - a request of the app's own, to the byte: a method, fields and a
//   body, its Accept and User-Agent in ggg's place, a PUT of no body;
//   5 MB sent and echoed; a 303, a 302 of a POST and of a PUT, a 307,
//   and a 307 to another site, which none of the app's fields go to;
//   and a request that is wrong, refused in words;
// - redirects, a Location read against the URL that sent it, and more
//   than ten of them;
// - what is wrong with a response, each said in words: a body cut short,
//   two lengths, a head of more than 64 KB, an answer that is not HTTP,
//   an end before any answer, a coding that is not read, a server that
//   sends nothing; and a URL that is not one.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';

const [module, binary] = process.argv.slice(2);
const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };
const body = 'out/http-body.bin';

// What a run of the program says, a line each, and its status.
function run(how, args) {
  const [command, ...before] = how === 'node'
    ? [process.execPath, 'tools/run.mjs', module] : [binary];
  return new Promise((done) => {
    const child = spawn(command, [...before, ...args]);
    let said = '';
    child.stdout.on('data', (b) => { said += b; });
    child.stderr.on('data', (b) => { said += b; });
    const late = setTimeout(() => child.kill(), 20000);
    child.on('close', (status) => {
      clearTimeout(late);
      done({ said: said.trim().split('\n'), status });
    });
  });
}

const hosts = binary ? ['node', 'binary'] : ['node'];

// Downloads a URL on every host: what it says must have every line of
// `lines`, in their order, among its own, and its status must be
// `status`; and the body, if one is given, must be those bytes. A
// request of its own is `asking`: a method, a file of its body or '-',
// and its fields.
async function expect(what, url, lines, status = 0, bytes, quiet,
                      asking = []) {
  for (const how of hosts) {
    rmSync(body, { force: true });
    const args = [url, bytes ? body : '-',
                  ...(quiet || asking.length ? [quiet ? String(quiet) : '-']
                    : []),
                  ...(asking.length ? ['-', ...asking] : [])];
    const { said, status: was } = await run(how, args);
    let at = 0;
    for (const line of said) if (line === lines[at]) at++;
    if (at < lines.length || was !== status) {
      fail(`${what}, on ${how}: status ${was}, it lacks "${lines[at]}", ` +
           `and it said:\n` +
           said.slice(0, 30).map((l) => l.slice(0, 200)).join('\n'));
    }
    if (bytes && !readFileSync(body).equals(bytes)) {
      fail(`${what}, on ${how}: the body is not what was sent`);
    }
  }
}

// A server of node:http, and one that answers each connection with the
// bytes that `answer` gives of what it was sent first.
function listening(s) {
  return new Promise((done) => s.listen(0, '127.0.0.1', () => done(s)));
}
const raw = (answer) => listening(net.createServer((c) => {
  c.on('error', () => {});
  c.once('data', (b) => answer(c, b));
}));

const big = randomBytes(5 << 20);
const server = await listening(http.createServer((q, r) => {
  const to = (status, location) => {
    r.writeHead(status, { location }).end('moved');
  };
  switch (q.url) {
    case '/length':
      r.setHeader('content-type', 'text/plain');
      return r.end('hello, length');
    case '/big': return r.end(big);
    case '/big-chunks':
      for (let at = 0; at < big.length; at += 65536) {
        r.write(big.subarray(at, at + 65536));
      }
      return r.end();
    case '/early':
      r.writeEarlyHints({ link: '</a.css>; rel=preload' });
      return r.end('after hints');
    case '/none': return r.writeHead(204).end();
    case '/missing':
      return r.writeHead(404, { 'content-length': 12 }).end('no such page');
    case '/r1': return to(302, 'r2?x');
    case '/r2?x': return to(307, `http://localhost:${port}/length`);
    case '/loop': return to(301, '/loop');
    default: return r.writeHead(500).end();
  }
}));
const port = server.address().port;
const at = (path) => `http://127.0.0.1:${port}${path}`;

await expect('a body by its length', at('/length'),
  ['step: connecting', 'step: asking', 'step: done',
   'status: 200 OK', 'field: content-type: text/plain',
   'field: Content-Length: 13', `route: ${at('/length')}`,
   'body: 13 of 13'], 0, Buffer.from('hello, length'));
await expect('5 MB by their length', at('/big'),
  [`body: ${big.length} of ${big.length}`], 0, big);
await expect('5 MB in chunks', at('/big-chunks'),
  ['field: Transfer-Encoding: chunked', `body: ${big.length} of -1`], 0,
  big);
await expect('a 103 passed over', at('/early'),
  ['status: 200 OK', 'body: 11 of 11'], 0, Buffer.from('after hints'));
await expect('a 204', at('/none'), ['status: 204 No Content', 'body: 0 of -1']);
await expect('a 404', at('/missing'),
  ['step: done', 'status: 404 Not Found', 'body: 12 of 12'], 0,
  Buffer.from('no such page'));
await expect('redirects', at('/r1'),
  ['status: 200 OK', `route: ${at('/r1')}`, `route: ${at('/r2?x')}`,
   `route: http://localhost:${port}/length`, 'body: 13 of 13'], 0,
  Buffer.from('hello, length'));
await expect('more than ten redirects', at('/loop'),
  ['step: failed', 'why: more than 10 redirects'], 1);

// the request, as it is sent
let asked = '';
const echo = await raw((c, b) => {
  asked = b.toString('latin1');
  c.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
});
await expect('a request', `http://127.0.0.1:${echo.address().port}` +
             '/a b/./c/../d?q=1#f', ['body: 2 of 2']);
const request = `GET /a%20b/d?q=1 HTTP/1.1\r\nHost: 127.0.0.1:` +
  `${echo.address().port}\r\nUser-Agent: ggg\r\nAccept: */*\r\n` +
  'Accept-Encoding: identity\r\nConnection: close\r\n\r\n';
if (asked !== request) fail(`the request was:\n${asked}`);

// a request of the app's own, as it is sent: whole, its body too
let sent = Buffer.alloc(0);
const taker = await raw((c, first) => {
  sent = first;
  const whole = () => {
    const end = sent.indexOf('\r\n\r\n');
    const length = /content-length: (\d+)/i.exec(sent.toString('latin1'));
    if (end >= 0 && sent.length >= end + 4 + Number(length?.[1] ?? 0)) {
      c.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
      return true;
    }
    return false;
  };
  if (!whole()) {
    c.on('data', (b) => { sent = Buffer.concat([sent, b]); whole(); });
  }
});
const json = 'out/http-post.json';
writeFileSync(json, '{"text": "Hallo"}');
const taken = `http://127.0.0.1:${taker.address().port}`;
const head = (method, ...fields) => `${method} /p HTTP/1.1\r\nHost: ` +
  `127.0.0.1:${taker.address().port}\r\n` + fields.join('');
const ours = 'User-Agent: ggg\r\nAccept: */*\r\n';
const closing = 'Accept-Encoding: identity\r\nConnection: close\r\n';
for (const [what, asking, request] of [
  ['a POST with fields and a body',
   ['POST', json, 'Content-Type: application/json', 'xi-api-key: test-key'],
   head('POST', ours, closing, 'Content-Type: application/json\r\n',
        'xi-api-key: test-key\r\nContent-Length: 17\r\n\r\n',
        '{"text": "Hallo"}')],
  ["the app's Accept and User-Agent in ggg's place",
   ['GET', '-', 'Accept: audio/mpeg', 'User-Agent: book/1'],
   head('GET', closing, 'Accept: audio/mpeg\r\nUser-Agent: book/1\r\n',
        '\r\n')],
  ['a PUT of no body', ['PUT', '-'],
   head('PUT', ours, closing, 'Content-Length: 0\r\n\r\n')],
]) {
  await expect(what, `${taken}/p`, ['body: 2 of 2'], 0, undefined, 0,
               asking);
  if (sent.toString('latin1') !== request) {
    fail(`${what}: the request was:\n${sent.toString('latin1')}`);
  }
}
taker.close();

// 5 MB sent, and echoed; and what a request is when it is asked again
const told = (q, r) => {
  const parts = [];
  q.on('data', (b) => parts.push(b));
  q.on('end', () => {
    const b = Buffer.concat(parts);
    if (q.url === '/echo') return r.end(b);
    const go = { '/see-other': 303, '/found': 302, '/keep': 307 }[q.url];
    if (go) return r.writeHead(go, { location: '/show' }).end();
    if (q.url === '/away') {
      return r.writeHead(307, {
        location: `http://localhost:${r.socket.localPort}/show` }).end();
    }
    return r.end(`${q.method} ${q.headers['content-type'] ?? '-'} ` +
                 `${q.headers['xi-api-key'] ?? '-'} ${b.length}`);
  });
};
const teller = await listening(http.createServer(told));
const tell = (path) => `http://127.0.0.1:${teller.address().port}${path}`;
const bigFile = 'out/http-post.bin';
writeFileSync(bigFile, big);
await expect('5 MB sent, and echoed', tell('/echo'),
             [`body: ${big.length} of ${big.length}`], 0, big, 0,
             ['POST', bigFile, 'Content-Type: application/octet-stream']);
const keyed = (method) => [method, json, 'Content-Type: application/json',
                           'xi-api-key: test-key'];
for (const [what, path, method, answer] of [
  ['a 303 asks again by GET', '/see-other', 'POST', 'GET - test-key 0'],
  ['a 302 of a POST asks again by GET', '/found', 'POST', 'GET - test-key 0'],
  ['a 302 of a PUT asks again by PUT', '/found', 'PUT',
   'PUT application/json test-key 17'],
  ['a 307 asks again as it was', '/keep', 'POST',
   'POST application/json test-key 17'],
  ["a 307 to another site, with none of the app's fields", '/away', 'POST',
   'POST - - 17'],
]) {
  await expect(what, tell(path), ['status: 200 OK'], 0, Buffer.from(answer),
               0, keyed(method));
}
teller.close();
rmSync(bigFile, { force: true });

// a request that is wrong, which is not sent
for (const [what, asking, why] of [
  ['a method not in capitals', ['post', '-'],
   "a request's method is a word in capitals, as POST is"],
  ['a field that the download writes', ['POST', '-', 'Host: elsewhere'],
   'Host, Content-Length, Transfer-Encoding, Connection and ' +
   'Accept-Encoding are fields that the download writes itself'],
  ['a name that is no name', ['POST', '-', 'Bad Name: x'],
   "a field's name has what no name has: a space, a colon, a line's " +
   'end, or one of "(),/;<=>?@[\\]{}'],
  ["a value with a line's end", ['POST', '-', 'X-A: a\r\nX-B: b'],
   "a field's value has a line's end in it"],
  ['a GET with a body', ['GET', json], 'a GET or a HEAD has no body'],
]) {
  await expect(what, at('/length'), ['step: failed', `why: ${why}`], 1,
               undefined, 0, asking);
}
rmSync(json, { force: true });

// answers written to the byte
const answers = [
  ['chunks with an extension and a trailer',
   'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5;x=1\r\nhello' +
   '\r\n7\r\n, world\r\n0\r\nX-Trailer: t\r\n\r\n',
   ['body: 12 of -1'], 0, 'hello, world'],
  ['a body to the end, a field folded',
   'HTTP/1.0 200 OK\r\nX-Folded: a\r\n  b\r\n\r\nto the end',
   ['field: X-Folded: a    b', 'body: 10 of -1'], 0, 'to the end'],
  ['lines that end in LF alone',
   'HTTP/1.1 200 OK\nContent-Length: 3\n\nabc', ['body: 3 of 3'], 0, 'abc'],
  ['a body cut short',
   'HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nonly this',
   ['why: the server ended the connection while it was sending the body'],
   1],
  ['chunks cut short',
   'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n10\r\nshort',
   ['why: the server ended the connection while it was sending the body'],
   1],
  ['two lengths',
   'HTTP/1.1 200 OK\r\nContent-Length: 3\r\nContent-Length: 4\r\n\r\nabcd',
   ['why: the server said two lengths of the body'], 1],
  ['one length twice', 'HTTP/1.1 200 OK\r\nContent-Length: 3, 3\r\n\r\nabc',
   ['body: 3 of 3'], 0, 'abc'],
  ['a head of more than 64 KB',
   `HTTP/1.1 200 OK\r\nX-Long: ${'a'.repeat(70000)}\r\n\r\n`,
   ['why: the server\'s answer has a head of more than 64 KB'], 1],
  ['an answer that is not HTTP', 'SSH-2.0-OpenSSH_9.9\r\n\r\n',
   ['why: the server\'s answer is not HTTP/1.1'], 1],
  ['a field that is none', 'HTTP/1.1 200 OK\r\nNo Colon\r\n\r\n',
   ['why: the server\'s answer has a field that is none'], 1],
  ['an end before any answer', '',
   ['why: the server ended the connection before it answered'], 1],
  ['a coding that is not read',
   'HTTP/1.1 200 OK\r\nTransfer-Encoding: gzip, chunked\r\n\r\n',
   ['why: the body comes in a coding that is not read here'], 1],
];
for (const [what, answer, lines, status, sent] of answers) {
  const s = await raw((c) => c.end(answer));
  await expect(what, `http://127.0.0.1:${s.address().port}/`, lines,
               status, sent && Buffer.from(sent));
  s.close();
}

// a server that sends nothing, with a second to do it in
const mute = await raw(() => {});
await expect('a server that sends nothing',
             `http://127.0.0.1:${mute.address().port}/`,
             ['step: asking', 'why: the server sent nothing for 1 second'],
             1, undefined, 1);
mute.close();

await expect('a URL that is not one', 'ftp://example.org/',
             ['step: failed', 'why: only http and https URLs are downloaded'],
             1);

server.close();
echo.close();
rmSync(body, { force: true });
console.log('a program downloads over HTTP/1.1: a body by its length, in ' +
            'chunks and to the end, 5 MB each way; a 1xx passed over, a ' +
            '204, a 404; redirects, ten at most; a request of its own, ' +
            'a method, fields and a body, 5 MB sent, asked again by a ' +
            'redirect as HTTP has it, its fields to no other site; and ' +
            'it says in words what is wrong with an answer or a request; ' +
            'by Node' + (binary ? ' and with no engine' : ''));
