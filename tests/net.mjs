// tests/net.mjs - a stream over a connection of the host's
// (ggg/net/tcp.schwa), against servers of this script's, on this
// machine only: nothing here needs the internet.
//
//   node tests/net.mjs out/echo.wasm [out/echo-program]
//
// tests/echo.schwa is run as a program, by Node (tools/run.mjs, whose
// network is a worker's) and, where it is given, as a binary with no
// engine in it (host/c/program.c), against:
//
// - a server that sends back what it is sent, at 127.0.0.1, at ::1, and
//   at localhost, which the system looks up: 3 MB, more than the system
//   holds both ways at once, must come back as they were sent;
// - the same at 127.0.0.1 alone, while localhost is looked up as ::1
//   first: ::1 refuses, and 127.0.0.1 is the one that is kept;
// - a port that nothing listens at;
// - a server that ends the connection after a few bytes, and one that
//   resets it.
import { spawn } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const [module, binary] = process.argv.slice(2);
const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };

// A server at an address, on a port the system gives, which does with
// each connection as `each` says. Returns it, listening.
function server(host, each) {
  const s = net.createServer(each);
  return new Promise((done, failed) => {
    s.once('error', failed);
    s.listen(0, host, () => done(s));
  });
}

const echo = (c) => { c.on('error', () => {}); c.pipe(c); };

// What a run of the program says, and its status.
function run(how, name, port) {
  const [command, ...args] = how === 'node'
    ? [process.execPath, 'tools/run.mjs', module] : [binary];
  return new Promise((done) => {
    const child = spawn(command, [...args, name, String(port)]);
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

// Runs the program on every host, and holds what it says to `last`, a
// line or a pattern, and its status to `status`.
async function expect(what, name, port, last, status) {
  for (const how of hosts) {
    const { said, status: was } = await run(how, name, port);
    const line = said[said.length - 1];
    const fits = last instanceof RegExp ? last.test(line) : line === last;
    if (!fits || was !== status) {
      fail(`${what}, on ${how}: status ${was}, and it said:\n` +
           said.join('\n'));
    }
  }
}

const both = await server('::', echo).catch(() => null);
const loopbacks = await lookup('localhost', { all: true, verbatim: true });
const six = loopbacks.some((a) => a.address === '::1') && both;

const four = await server('127.0.0.1', echo);
await expect('an echo at 127.0.0.1', '127.0.0.1', four.address().port,
             'echoed 3145728 bytes from 127.0.0.1', 0);
if (six) {
  const port = both.address().port;
  await expect('an echo at ::1', '::1', port,
               'echoed 3145728 bytes from ::1', 0);
  await expect('an echo at localhost', 'localhost', port,
               /^echoed 3145728 bytes from (::1|127\.0\.0\.1)$/, 0);
}
// localhost looked up as ::1 first, where nothing listens on the port
if (six && loopbacks[0].address === '::1') {
  await expect('an echo at localhost, of IPv4 alone', 'localhost',
               four.address().port, 'echoed 3145728 bytes from 127.0.0.1',
               0);
}
both?.close();
four.close();

// a port that nothing listens at: one that the system gave, and took
// back
const gone = await server('127.0.0.1', echo);
const free = gone.address().port;
await new Promise((done) => gone.close(done));
await expect('a port that nothing listens at', '127.0.0.1', free,
             `nothing listens at 127.0.0.1 port ${free}`, 1);

// a server that ends the connection after a few bytes
const short = await server('127.0.0.1', (c) => {
  c.on('error', () => {});
  c.once('data', (b) => c.end(b.subarray(0, 5)));
});
await expect('a connection that ends', '127.0.0.1', short.address().port,
             'the connection ended after 5 bytes', 1);
short.close();

// and one that resets it
const reset = await server('127.0.0.1', (c) => {
  c.on('error', () => {});
  c.once('data', () => c.resetAndDestroy());
});
const port = reset.address().port;
await expect('a connection that is reset', '127.0.0.1', port,
             `the connection was reset by 127.0.0.1 port ${port}`, 1);
reset.close();

console.log(`a program connects by a name or an address, IPv4's or ` +
            `IPv6's, and sends and reads 3 MB both ways; it tries the ` +
            `next address where one refuses, and says why a connection ` +
            `was refused, ended or reset; by Node` +
            (binary ? ' and with no engine' : ''));
