// tests/tls.mjs - URLs downloaded over HTTPS, by TLS 1.3 and 1.2 written
// in schwa (ggg/net/tls.schwa), from servers of node:tls and node:https on
// this machine, with certificates that OpenSSL makes as it runs:
// nothing here needs the internet.
//
//   node tests/tls.mjs out/get.wasm [out/get-program]
//
// tests/get.schwa is run as a program, by Node and, where it is given,
// as a binary with no engine in it, for:
//
// - each of the three ciphers, forced in turn; each way a server signs
//   its handshake, RSA by PSS and ECDSA on P-256 and on P-384; a chain
//   through an intermediate, and by an address as well as a name;
// - a HelloRetryRequest, of a server that takes P-256 alone, and one of
//   P-384;
// - a CertificateRequest, answered with no certificate;
// - the server's bytes given a byte at a time; a body of 10 MB, which
//   must come as it was sent; 10 MB sent by a POST, and echoed, by 1.3
//   and by 1.2;
// - a body to the connection's end, which close_notify ends, and the
//   same with close_notify taken away on the way, which fails;
// - a KeyUpdate that asks for ours, by `openssl s_server`, where it is;
// - TLS 1.2: each of its six suites, ECDHE with RSA and with ECDSA;
//   signed by PKCS #1 and by PSS, on P-256 and on P-384; the shares of
//   P-256 and P-384; 10 MB; a byte at a time; a CertificateRequest;
// - what is wrong, each said in words: a name the certificate is not
//   for, a certificate that ran out, a chain to nothing trusted, a
//   server of TLS 1.1 alone, one of 1.2 with no extended master secret,
//   one of 1.3 made to speak 1.2 on the way, one that does not speak
//   TLS, one that sends an alert, one whose alert has no form, one
//   that never finishes the handshake, and an https page that sends it
//   to http;
// - a host whose random bytes run out, at each place that wants some:
//   it fails there, and goes on with no key that nobody chose.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

const [module, binary] = process.argv.slice(2);
const fail = (said) => { console.log(`FAIL ${said}`); process.exit(1); };
const dir = 'out/tls';
const body = `${dir}/body.bin`;
const began = performance.now();

// ---------------------------------------------------------------- certificates

fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/req.cnf`, '[req]\ndistinguished_name = dn\n[dn]\n');
const openssl = (...args) => execFileSync(
  'openssl', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
const read = (name) => fs.readFileSync(`${dir}/${name}`);

function key(name, kind) {
  openssl('genpkey', ...(kind === 'rsa'
    ? ['-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048']
    : ['-algorithm', 'EC', '-pkeyopt', `ec_paramgen_curve:${kind}`]),
  '-out', `${name}.key`);
}

// A certificate of the key of the same name, signed by `by`'s, or by
// its own.
function cert(name, { cn, by, ext, until = '20350101000000Z' }) {
  const dates = ['-not_before', '20250101000000Z', '-not_after', until];
  if (!by) {
    openssl('req', '-x509', '-new', '-config', 'req.cnf', '-key',
            `${name}.key`, '-subj', `/CN=${cn}`, ...dates,
            ...ext.flatMap((e) => ['-addext', e]), '-out', `${name}.pem`);
    return;
  }
  openssl('req', '-new', '-config', 'req.cnf', '-key', `${name}.key`,
          '-subj', `/CN=${cn}`, '-out', `${name}.csr`);
  fs.writeFileSync(`${dir}/${name}.ext`, ext.join('\n') + '\n');
  openssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${by}.pem`,
          '-CAkey', `${by}.key`, '-set_serial',
          String(1 + Math.floor(Math.random() * 1e9)), ...dates,
          '-extfile', `${name}.ext`, '-out', `${name}.pem`);
}

const ca = ['basicConstraints=critical,CA:true',
            'keyUsage=critical,keyCertSign,cRLSign'];
const server = (...names) => [
  `subjectAltName=${names.join(',')}`, 'extendedKeyUsage=serverAuth',
  'keyUsage=critical,digitalSignature'];
const here = server('DNS:localhost', 'IP:127.0.0.1');

key('root', 'rsa');
cert('root', { cn: 'Root T', ext: ca });
key('middle', 'P-256');
cert('middle', { cn: 'Middle T', by: 'root', ext: ca });
key('rsa', 'rsa');
cert('rsa', { cn: 'Leaf RSA', by: 'root', ext: here });
key('p256', 'P-256');
cert('p256', { cn: 'Leaf P-256', by: 'middle', ext: here });
key('p384', 'P-384');
cert('p384', { cn: 'Leaf P-384', by: 'root', ext: here });
key('other', 'P-256');
cert('other', { cn: 'Leaf other', by: 'root',
                ext: server('DNS:other.test') });
fs.copyFileSync(`${dir}/rsa.key`, `${dir}/old.key`);
cert('old', { cn: 'Leaf old', by: 'root', ext: here,
              until: '20250601000000Z' });

const trust = `${dir}/root.pem`;
// a server's key and its chain, its own first
const side = (name, ...above) => ({
  key: read(`${name}.key`),
  cert: Buffer.concat([name, ...above].map((n) => read(`${n}.pem`))) });

// ---------------------------------------------------------------- running

// What a run of the program says, a line each, and its status; `how` is
// a host, or how many times a host of Node's gives random bytes.
function run(how, args) {
  const [command, ...before] = how === 'binary' ? [binary]
    : how === 'node' ? [process.execPath, 'tools/run.mjs', module]
      : [process.execPath, 'tests/dry.mjs', String(how), module];
  return new Promise((done) => {
    const child = spawn(command, [...before, ...args]);
    let said = '';
    child.stdout.on('data', (b) => { said += b; });
    child.stderr.on('data', (b) => { said += b; });
    const late = setTimeout(() => child.kill(), 30000);
    child.on('close', (status) => {
      clearTimeout(late);
      done({ said: said.trim().split('\n'), status });
    });
  });
}

const hosts = binary ? ['node', 'binary'] : ['node'];
let checks = 0;

// Downloads a URL on every host, the test's root trusted unless `alone`:
// what it says must have every line of `lines`, in their order, among
// its own, and its status must be `status`; and the body, if one is
// given, must be those bytes.
async function expect(what, url, lines,
                      { status = 0, bytes, alone = false, asking,
                        on = hosts } = {}) {
  for (const how of on) {
    fs.rmSync(body, { force: true });
    const args = [url, bytes ? body : '-', '-', alone ? '-' : trust,
                  ...(asking ?? [])];
    const { said, status: was } = await run(how, args);
    let at = 0;
    for (const line of said) if (line === lines[at]) at++;
    if (at < lines.length || was !== status) {
      fail(`${what}, on ${how}: status ${was}, it lacks "${lines[at]}", ` +
           `and it said:\n` +
           said.slice(0, 30).map((l) => l.slice(0, 200)).join('\n'));
    }
    if (bytes && !fs.readFileSync(body).equals(bytes)) {
      fail(`${what}, on ${how}: the body is not what was sent`);
    }
  }
  checks++;
}

function listening(s) {
  return new Promise((done) => s.listen(0, '127.0.0.1', () => done(s)));
}
const port = (s) => s.address().port;
const small = Buffer.from('hello over TLS\n');
const big = randomBytes(10 * 1024 * 1024);

// A server of node:https with these options, which answers /big with
// 10 MB, /echo with what it was sent, and anything else with `small`,
// each by its length.
const web = (options) => listening(https.createServer(options, (q, a) => {
  const parts = [];
  q.on('data', (b) => parts.push(b));
  q.on('end', () => {
    const b = q.url === '/echo' ? Buffer.concat(parts)
      : q.url === '/big' ? big : small;
    a.writeHead(200, { 'content-length': b.length });
    a.end(b);
  });
}));
const sending = `${dir}/sent.bin`;

const ok = (suite, group, chain, n = small.length, version = '1.3') => [
  'status: 200 OK', `secured: TLS ${version} ${suite} ${group}`,
  `chain: ${chain}`, `body: ${n} of ${n}`];
const ok12 = (suite, group, chain, n = small.length) =>
  ok(suite, group, chain, n, '1.2');
const chacha = 'TLS_CHACHA20_POLY1305_SHA256';
const aes128 = 'TLS_AES_128_GCM_SHA256';
const aes256 = 'TLS_AES_256_GCM_SHA384';    // Node's first, if not told

// ---------------------------------------------------------------- what works

// a server that never finishes the handshake, begun first, as it takes
// 10 seconds
const mute = await listening(net.createServer((c) => c.on('error', () => {})));
const muted = expect('a server that never finishes the handshake',
                     `https://localhost:${port(mute)}/`,
                     ['step: securing', "why: the server did not finish " +
                      "TLS's handshake in 10 seconds"], { status: 1 });

for (const suite of [chacha, aes128, aes256]) {
  const s = await web({ ...side('rsa'), ciphers: suite });
  await expect(`the cipher ${suite}`, `https://localhost:${port(s)}/`,
               ['step: securing', ...ok(suite, 'x25519', 'Leaf RSA < Root T')],
               { bytes: small });
  s.close();
}

{
  const s = await web(side('p256', 'middle'));
  await expect('ECDSA on P-256, through an intermediate, by an address',
               `https://127.0.0.1:${port(s)}/`,
               ok(aes256, 'x25519', 'Leaf P-256 < Middle T < Root T'));
  await expect('10 MB', `https://localhost:${port(s)}/big`,
               ok(aes256, 'x25519', 'Leaf P-256 < Middle T < Root T',
                  big.length), { bytes: big });
  fs.writeFileSync(sending, big);
  await expect('10 MB sent by a POST, and echoed',
               `https://localhost:${port(s)}/echo`,
               ok(aes256, 'x25519', 'Leaf P-256 < Middle T < Root T',
                  big.length), { bytes: big, asking: ['POST', sending] });
  s.close();
}

{
  const s = await web({ ...side('p384'), ciphers: aes256 });
  await expect('ECDSA on P-384', `https://localhost:${port(s)}/`,
               ok(aes256, 'x25519', 'Leaf P-384 < Root T'));
  s.close();
}

for (const group of ['P-256', 'P-384']) {
  const s = await web({ ...side('rsa'), ecdhCurve: group });
  await expect(`a HelloRetryRequest for ${group}`,
               `https://localhost:${port(s)}/`,
               ok(aes256, group, 'Leaf RSA < Root T'), { bytes: small });
  s.close();
}

{
  const s = await web({ ...side('rsa'), requestCert: true,
                        rejectUnauthorized: false });
  await expect('a CertificateRequest', `https://localhost:${port(s)}/`,
               ok(aes256, 'x25519', 'Leaf RSA < Root T'), { bytes: small });
  s.close();
}

// A proxy to a server: what the client sends goes on as it is, and
// what the server sends goes back a byte at a time, each written alone;
// or, with `cut`, a record at a time, but for those of an alert's size
// enciphered (19 bytes), which are dropped: close_notify.
function proxy(to, cut = false) {
  return listening(net.createServer((c) => {
    const s = net.connect(port(to), '127.0.0.1');
    s.setNoDelay(true);
    c.setNoDelay(true);
    c.on('error', () => {});
    s.on('error', () => {});
    c.on('data', (b) => s.write(b));
    let held = Buffer.alloc(0);
    let sending = Promise.resolve();
    s.on('data', (b) => {
      if (cut) {
        held = Buffer.concat([held, b]);
        while (held.length >= 5 && held.length >= 5 + held.readUInt16BE(3)) {
          const n = 5 + held.readUInt16BE(3);
          if (!(held[0] === 23 && n === 24)) c.write(held.subarray(0, n));
          held = held.subarray(n);
        }
        return;
      }
      sending = sending.then(async () => {
        for (const x of b) {
          c.write(Buffer.from([x]));
          await new Promise((done) => setImmediate(done));
        }
      });
    });
    s.on('end', () => sending.then(() => c.end()));
  }));
}

{
  const s = await web(side('p256', 'middle'));
  const p = await proxy(s);
  await expect('a byte at a time', `https://localhost:${port(p)}/`,
               ok(aes256, 'x25519', 'Leaf P-256 < Middle T < Root T'),
               { bytes: small });
  s.close();
  p.close();
}

// A server of node:tls that answers with `small` to its end, no length
// said, and ends with close_notify.
const toEnd = await listening(tls.createServer(side('rsa'), (c) => {
  c.on('error', () => {});
  c.once('data', () => {
    c.end(Buffer.concat([Buffer.from(
      'HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n'), small]));
  });
}));
await expect('a body to the end, and close_notify',
             `https://localhost:${port(toEnd)}/`,
             ['status: 200 OK', `body: ${small.length} of -1`],
             { bytes: small });

{
  // close_notify is the last record, 24 bytes enciphered: taken away
  const p = await proxy(toEnd, true);
  await expect('a body to the end, cut short',
               `https://localhost:${port(p)}/`,
               ['why: the server ended the connection without ' +
                "TLS's close_notify"], { status: 1 });
  p.close();
}
toEnd.close();

// ---------------------------------------------------------------- TLS 1.2

const v12 = { maxVersion: 'TLSv1.2' };
const ecdhe = (by, cipher) => `TLS_ECDHE_${by}_WITH_${cipher}`;
for (const [leaf, by, chain] of [
  [['rsa'], 'RSA', 'Leaf RSA < Root T'],
  [['p256', 'middle'], 'ECDSA', 'Leaf P-256 < Middle T < Root T']]) {
  for (const [openssl, iana] of [
    ['CHACHA20-POLY1305', 'CHACHA20_POLY1305_SHA256'],
    ['AES128-GCM-SHA256', 'AES_128_GCM_SHA256'],
    ['AES256-GCM-SHA384', 'AES_256_GCM_SHA384']]) {
    const s = await web({ ...side(...leaf), ...v12,
                          ciphers: `ECDHE-${by}-${openssl}` });
    await expect(`TLS 1.2's ${ecdhe(by, iana)}`,
                 `https://localhost:${port(s)}/`,
                 ok12(ecdhe(by, iana), 'x25519', chain), { bytes: small });
    s.close();
  }
}

const rsa12 = ecdhe('RSA', 'AES_128_GCM_SHA256');
{
  const s = await web({ ...side('rsa'), ...v12, sigalgs: 'RSA+SHA256' });
  await expect("TLS 1.2's key share signed by PKCS #1",
               `https://localhost:${port(s)}/`,
               ok12(rsa12, 'x25519', 'Leaf RSA < Root T'));
  s.close();
}

{
  const s = await web({ ...side('rsa'), ...v12, ecdhCurve: 'P-256' });
  await expect("TLS 1.2's share of P-256", `https://localhost:${port(s)}/`,
               ok12(rsa12, 'P-256', 'Leaf RSA < Root T'));
  await expect('TLS 1.2, 10 MB', `https://localhost:${port(s)}/big`,
               ok12(rsa12, 'P-256', 'Leaf RSA < Root T', big.length),
               { bytes: big });
  await expect('TLS 1.2, 10 MB sent by a POST, and echoed',
               `https://localhost:${port(s)}/echo`,
               ok12(rsa12, 'P-256', 'Leaf RSA < Root T', big.length),
               { bytes: big, asking: ['POST', sending] });
  fs.rmSync(sending, { force: true });
  s.close();
}

{
  const s = await web({ ...side('p384'), ...v12, ecdhCurve: 'P-384' });
  await expect("TLS 1.2 by ECDSA on P-384, and P-384's share",
               `https://localhost:${port(s)}/`,
               ok12(ecdhe('ECDSA', 'AES_128_GCM_SHA256'), 'P-384',
                    'Leaf P-384 < Root T'));
  s.close();
}

{
  const s = await web({ ...side('rsa'), ...v12, requestCert: true,
                        rejectUnauthorized: false });
  const p = await proxy(s);
  await expect('TLS 1.2, a byte at a time, and a CertificateRequest',
               `https://localhost:${port(p)}/`,
               ok12(rsa12, 'x25519', 'Leaf RSA < Root T'), { bytes: small });
  s.close();
  p.close();
}

// ---------------------------------------------------------------- what fails

{
  const s = await web(side('other'));
  await expect('a name the certificate is not for',
               `https://localhost:${port(s)}/`,
               ['why: the certificate is for other.test, not localhost'],
               { status: 1 });
  s.close();
}

{
  const s = await web(side('old'));
  await expect('a certificate that ran out', `https://localhost:${port(s)}/`,
               ['why: the certificate for localhost ran out on 2025-06-01'],
               { status: 1 });
  s.close();
}

{
  const s = await web(side('rsa'));
  await expect('a chain to nothing trusted', `https://localhost:${port(s)}/`,
               ["why: nothing in the system's store vouches for localhost"],
               { status: 1, alone: true });
  s.close();
}

{
  const s = await web({ ...side('rsa'), minVersion: 'TLSv1.1',
                        maxVersion: 'TLSv1.1', ciphers: 'DEFAULT@SECLEVEL=0' });
  await expect('a server of TLS 1.1 alone', `https://localhost:${port(s)}/`,
               ['why: the server speaks no TLS that is spoken here, 1.3 or ' +
                '1.2'], { status: 1 });
  s.close();
}

{
  // The versions the client offers, 1.3 and 1.2, made 1.2 twice on the
  // way: a server of 1.3 then says so in its random.
  const s = await web(side('rsa'));
  const offered = Buffer.from('002b00050403040303', 'hex');
  const p = await listening(net.createServer((c) => {
    const to = net.connect(port(s), '127.0.0.1');
    c.on('error', () => {});
    to.on('error', () => {});
    c.on('data', (b) => {
      const at = b.indexOf(offered);
      if (at >= 0) b[at + 6] = 3;
      to.write(b);
    });
    to.on('data', (b) => c.write(b));
    to.on('end', () => c.end());
  }));
  await expect('a server of 1.3 made to speak 1.2 on the way',
               `https://localhost:${port(p)}/`,
               ['why: the server speaks TLS 1.3, and was made to speak 1.2 ' +
                'on the way'], { status: 1 });
  s.close();
  p.close();
}

{
  // openssl s_server of TLS 1.2 with no extended master secret
  const free = await listening(net.createServer());
  const at = port(free);
  free.close();
  const s = spawn('openssl', ['s_server', '-accept', `127.0.0.1:${at}`,
                              '-cert', 'rsa.pem', '-key', 'rsa.key',
                              '-tls1_2', '-no_ems', '-www'], { cwd: dir });
  s.stdout.on('data', () => {});
  s.stderr.on('data', () => {});
  await new Promise((done) => setTimeout(done, 500));
  await expect('a server of TLS 1.2 with no extended master secret',
               `https://localhost:${at}/`,
               ["why: the server's TLS 1.2 has no extended master secret " +
                '(RFC 7627)'], { status: 1 });
  s.kill();
}

{
  const s = await listening(http.createServer((q, a) => a.end('plain')));
  await expect('a server that does not speak TLS',
               `https://localhost:${port(s)}/`,
               ['why: the server sent what is not TLS'], { status: 1 });
  s.close();
}

{
  const s = await web({ ...side('rsa'), ALPNProtocols: ['h2'] });
  await expect('a server that sends an alert', `https://localhost:${port(s)}/`,
               ['why: the server sent the alert no_application_protocol ' +
                '(120)'], { status: 1 });
  s.close();
}

{
  const plain = await listening(http.createServer((q, a) => a.end('plain')));
  const s = await listening(https.createServer(side('rsa'), (q, a) => {
    a.writeHead(302, { location: `http://localhost:${port(plain)}/` });
    a.end();
  }));
  await expect('an https page that sends it to http',
               `https://localhost:${port(s)}/`,
               ['why: an https page sent it to http, which is not followed'],
               { status: 1 });
  s.close();
  plain.close();
}

// An alert is two bytes: one of none and one of one are refused, and
// nothing is read past them.
for (const n of [0, 1]) {
  const s = await listening(net.createServer((c) => {
    c.on('error', () => {});
    c.write(Buffer.from([21, 3, 3, 0, n, ...Array(n).fill(2)]));
  }));
  await expect(`an alert of ${n} bytes`, `https://localhost:${port(s)}/`,
               ['why: the server sent an alert of no form'], { status: 1 });
  s.close();
}

// A host whose random bytes run out. A download asks for some for its
// session's name, for the hello's random and for its private key; for
// the last two again where the server wants another group; and by 1.2
// for the key of the group that the server chose.
{
  const none = ['why: this host gives no random bytes, which TLS needs'];
  const curve = { ecdhCurve: 'P-256' };
  for (const [what, options, wanted, said] of [
    ['TLS 1.3', {}, 3, ok(aes256, 'x25519', 'Leaf RSA < Root T')],
    ['a HelloRetryRequest', curve, 5,
     ok(aes256, 'P-256', 'Leaf RSA < Root T')],
    ['TLS 1.2', { ...v12, ...curve }, 4,
     ok12(rsa12, 'P-256', 'Leaf RSA < Root T')]]) {
    const s = await web({ ...side('rsa'), ...options });
    const url = `https://localhost:${port(s)}/`;
    for (let times = 0; times < wanted; times++) {
      await expect(`${what}, with random bytes ${times} times`, url, none,
                   { status: 1, on: [times] });
    }
    await expect(`${what}, with random bytes ${wanted} times`, url, said,
                 { on: [wanted] });
    s.close();
  }
}

await muted;
mute.close();

// ---------------------------------------------------------------- KeyUpdate

// openssl s_server, told on its input to send a KeyUpdate that asks for
// ours, then the answer, then to end
let updated;
async function keyUpdate(how) {
  const free = await listening(net.createServer());
  const at = port(free);
  free.close();
  const s = spawn('openssl', ['s_server', '-accept', `127.0.0.1:${at}`,
                              '-cert', 'rsa.pem', '-key', 'rsa.key',
                              '-tls1_3', '-ign_eof'], { cwd: dir });
  let out = '';
  s.stdout.on('data', (b) => {
    out += b;
    if (out.includes('GET / HTTP/1.1') && !out.includes('KEY UPDATE')) {
      out += 'KEY UPDATE';
      s.stdin.write('K\n');
      setTimeout(() => {
        s.stdin.write('HTTP/1.1 200 OK\r\ncontent-length: ' +
                      `${small.length}\r\n\r\n${small}`);
      }, 200);
    }
  });
  s.stderr.on('data', () => {});
  await new Promise((done) => setTimeout(done, 500));
  const { said, status } = await run(how, [`https://localhost:${at}/`,
                                           body, '-', trust]);
  s.kill();
  if (status !== 0 || !said.includes(`body: ${small.length} of ` +
                                     `${small.length}`) ||
      !fs.readFileSync(body).equals(small)) {
    fail(`a KeyUpdate, on ${how}: it said:\n${said.join('\n')}`);
  }
}
for (const how of hosts) await keyUpdate(how);
updated = 'a KeyUpdate met and answered';
checks++;

const seconds = ((performance.now() - began) / 1000).toFixed(1);
console.log(`tls: ${checks} downloads over TLS 1.3 and 1.2, each as it ` +
            `should be, ` +
            `on ${hosts.join(' and ')}; ${updated}; in ${seconds} s`);
