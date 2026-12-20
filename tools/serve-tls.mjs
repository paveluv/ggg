// tools/serve-tls.mjs - the tree's own servers of HTTPS and HTTP, on this
// machine, for the checks of apps/fetch.schwa that need no internet:
//
//   node tools/serve-tls.mjs
//
// Its certificates are made by OpenSSL into out/serve-tls/ as it begins,
// and the root of them is out/serve-tls/root.pem, which Fetch trusts
// besides the system's store. Control+C ends it.
//
//   https://localhost:8443/hello         a small body, a field x-ggg;
//                                        gzipped where it is asked so,
//                                        as by a browser
//   https://localhost:8443/chunks        20 lines in chunks, over 2
//                                        seconds, their size not said
//   https://localhost:8443/redirect/3    three redirects, then /hello
//   https://localhost:8443/big           10 MB, its size said
//   https://localhost:8443/echo          what a POST sent: its method,
//                                        Content-Type, x-ggg-key and
//                                        body; and a browser's asking
//                                        first (OPTIONS) is let through
//   https://localhost:8444/              a certificate for other.test
//   https://localhost:8445/              one that ran out on 2025-06-01
//   https://localhost:8446/hello         /hello, by TLS 1.2 alone
//   http://localhost:8080/hello          /hello, with nothing secured
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

const dir = 'out/serve-tls';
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

function cert(name, { subject, by, ext, until = '20350101000000Z',
                      keyOf = name }) {
  const dates = ['-not_before', '20250101000000Z', '-not_after', until];
  if (!by) {
    openssl('req', '-x509', '-new', '-config', 'req.cnf', '-key',
            `${keyOf}.key`, '-subj', subject, ...dates,
            ...ext.flatMap((e) => ['-addext', e]), '-out', `${name}.pem`);
    return;
  }
  openssl('req', '-new', '-config', 'req.cnf', '-key', `${keyOf}.key`,
          '-subj', subject, '-out', `${name}.csr`);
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

key('root', 'rsa');
cert('root', { subject: '/O=ggg/CN=ggg test root', ext: ca });
key('middle', 'P-384');
cert('middle', { subject: '/O=ggg/CN=ggg test middle', by: 'root', ext: ca });
key('leaf', 'P-256');
cert('leaf', { subject: '/O=ggg/CN=localhost', by: 'middle',
               ext: server('DNS:localhost', 'IP:127.0.0.1', 'IP:::1') });
cert('other', { subject: '/O=ggg/CN=other.test', by: 'middle', keyOf: 'leaf',
                ext: server('DNS:other.test') });
cert('old', { subject: '/O=ggg/CN=localhost', by: 'middle', keyOf: 'leaf',
              until: '20250601000000Z',
              ext: server('DNS:localhost', 'IP:127.0.0.1', 'IP:::1') });

const chain = (name) => ({
  key: read('leaf.key'),
  cert: Buffer.concat([read(`${name}.pem`), read('middle.pem')]) });

// 10 MB of lines of 64 letters, each line's a letter on from the last's:
// they slant to the right
const big = Buffer.alloc(10 * 1024 * 1024);
for (let k = 0; k < big.length; k++) {
  const line = k >> 6;
  big[k] = (k & 63) === 63 ? 10 : 33 + (((k & 63) - line) % 94 + 94) % 94;
}

function answer(q, a) {
  // a page of another origin may read it, as Fetch in a browser does,
  // and is shown x-ggg, but not Content-Encoding: as a site of the
  // internet exposes a list of its fields, if any
  a.setHeader('access-control-allow-origin', '*');
  a.setHeader('access-control-expose-headers', 'x-ggg');
  const redirect = /^\/redirect\/(\d+)$/.exec(q.url);
  if (q.method === 'OPTIONS') {
    // a browser asks first whether a page of another site may send a
    // POST of JSON and a field of its own
    a.writeHead(204, {
      'access-control-allow-methods': 'POST',
      'access-control-allow-headers': 'content-type, x-ggg-key' });
    a.end();
  } else if (q.url === '/echo') {
    const parts = [];
    q.on('data', (b) => parts.push(b));
    q.on('end', () => {
      const b = Buffer.concat(parts);
      a.writeHead(200, { 'content-type': 'text/plain' });
      a.end(`${q.method}, Content-Type ${q.headers['content-type'] ?? '-'}` +
            `, x-ggg-key ${q.headers['x-ggg-key'] ?? '-'}, ` +
            `${b.length} bytes\n${b}`);
    });
  } else if (redirect) {
    const n = Number(redirect[1]);
    a.writeHead(302, { location: n > 1 ? `/redirect/${n - 1}` : '/hello' });
    a.end();
  } else if (q.url === '/chunks') {
    a.writeHead(200, { 'content-type': 'text/plain' });
    let k = 0;
    const next = setInterval(() => {
      a.write(`chunk ${String(k).padStart(2, '0')} `.padEnd(63, '.') +
              '\n');
      if (++k === 20) { clearInterval(next); a.end(); }
    }, 100);
    a.on('close', () => clearInterval(next));
  } else if (q.url === '/big') {
    a.writeHead(200, { 'content-type': 'text/plain',
                       'content-length': big.length });
    a.end(big);
  } else {
    // its length is of the bytes sent, which a browser inflates for a
    // page: of another site, with no word that it did
    const plain = 'Hello from the tree\'s own server.\n';
    const gzip = /\bgzip\b/.test(q.headers['accept-encoding'] ?? '');
    const b = gzip ? zlib.gzipSync(plain) : plain;
    a.writeHead(q.url === '/hello' ? 200 : 404, {
      'content-type': 'text/plain', 'content-length': b.length,
      ...(gzip ? { 'content-encoding': 'gzip' } : {}), 'x-ggg': 'hello' });
    a.end(b);
  }
}

const listen = (s, port) => new Promise((done) => {
  s.on('error', (e) => {
    console.log(`port ${port}: ${e.message}`);
    process.exit(1);
  });
  s.listen(port, 'localhost', done);
});
await listen(https.createServer(chain('leaf'), answer), 8443);
await listen(https.createServer(chain('other'), answer), 8444);
await listen(https.createServer(chain('old'), answer), 8445);
await listen(https.createServer({ ...chain('leaf'), maxVersion: 'TLSv1.2' },
                                answer), 8446);
await listen(http.createServer(answer), 8080);
console.log(`serving https at localhost 8443 to 8446, and http at ` +
            `8080; the root is ${dir}/root.pem. Control+C ends it.`);
