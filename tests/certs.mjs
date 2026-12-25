// tests/certs.mjs - certificates and their chains (ggg/net/x509.schwa,
// by tests/certs.schwa), made here by OpenSSL in out/certs/: a chain
// that holds is found, each way that one fails says why, and a
// certificate cut or with bytes changed is refused and never traps.
// And every certificate of the system's store, where there is one, is
// read.
//
//   node tests/certs.mjs out/certs.wasm
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const m = nodeInstance(
  new WebAssembly.Module(fs.readFileSync(process.argv[2])));
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };
const input = m.input();
const output = m.output();
const memory = () => new Uint8Array(m.memory.buffer);
const said = (n) => Buffer.from(memory().subarray(output, output + n))
  .toString();

const dir = 'out/certs';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/req.cnf`, '[req]\ndistinguished_name = dn\n[dn]\n');
const openssl = (...args) => execFileSync(
  'openssl', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });

const keys = {};
function key(name, kind) {
  if (kind.startsWith('rsa')) {
    openssl('genpkey', '-algorithm', 'RSA', '-pkeyopt',
            `rsa_keygen_bits:${kind.slice(3)}`, '-out', `${name}.key`);
  } else {
    openssl('genpkey', '-algorithm', 'EC', '-pkeyopt',
            `ec_paramgen_curve:${kind}`, '-out', `${name}.key`);
  }
  keys[name] = kind;
}

// A certificate named `name`, of the key `key`, signed by the key of
// `by` (its certificate `by`), or by its own.
const pems = {};
function cert(name, { key: k = name, cn, by, ext = [], digest = 'sha256',
                      pss = false, from = '20250101000000Z',
                      until = '20350101000000Z' }) {
  const dates = ['-not_before', from, '-not_after', until];
  if (!by) {
    openssl('req', '-x509', '-new', '-config', 'req.cnf', '-key', `${k}.key`,
            '-subj', `/CN=${cn}`, `-${digest}`, ...dates,
            ...ext.flatMap((e) => ['-addext', e]), '-out', `${name}.pem`);
  } else {
    openssl('req', '-new', '-config', 'req.cnf', '-key', `${k}.key`,
            '-subj', `/CN=${cn}`, '-out', `${name}.csr`);
    fs.writeFileSync(`${dir}/${name}.ext`, ext.join('\n') + '\n');
    openssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${by}.pem`,
            '-CAkey', `${pemKey[by]}.key`, '-set_serial',
            String(1 + Math.floor(Math.random() * 1e9)), `-${digest}`,
            ...dates, ...(pss ? ['-sigopt', 'rsa_padding_mode:pss',
                                 '-sigopt', 'rsa_pss_saltlen:digest'] : []),
            ...(ext.length ? ['-extfile', `${name}.ext`] : []),
            '-out', `${name}.pem`);
  }
  pemKey[name] = k;
  pems[name] = fs.readFileSync(`${dir}/${name}.pem`);
}
const pemKey = {};

const ca = ['basicConstraints=critical,CA:true',
            'keyUsage=critical,keyCertSign,cRLSign'];
const server = (...names) => [
  `subjectAltName=${names.join(',')}`,
  'extendedKeyUsage=serverAuth',
  'keyUsage=critical,digitalSignature'];

key('rootA', 'rsa2048');
key('rootB', 'P-384');
key('rootC', 'P-256');
cert('rootA', { cn: 'Root A', ext: ca });
cert('rootB', { cn: 'Root B', ext: ca, digest: 'sha384' });
cert('rootC', { cn: 'Root C', ext: ca });

key('inter1', 'P-256');
cert('inter1', { cn: 'Inter 1', by: 'rootA', ext: [
  'basicConstraints=critical,CA:true,pathlen:0',
  'keyUsage=critical,keyCertSign,cRLSign'] });
cert('inter1old', { key: 'inter1', cn: 'Inter 1', by: 'rootA', ext: ca,
                    from: '20150101000000Z', until: '20200101000000Z' });
key('leaf1', 'P-256');
cert('leaf1', { cn: 'Leaf 1', by: 'inter1', ext: server(
  'DNS:localhost', 'DNS:*.example.test', 'IP:127.0.0.1', 'IP:::1') });

key('leaf2', 'rsa2048');
cert('leaf2', { cn: 'Leaf 2', by: 'rootB', digest: 'sha384',
                ext: server('DNS:direct.test') });

key('inter2', 'rsa2048');
cert('inter2', { cn: 'Inter 2', by: 'rootA', pss: true, ext: ca });
key('leaf3', 'P-384');
cert('leaf3', { cn: 'Leaf 3', by: 'inter2', pss: true, digest: 'sha384',
                ext: server('DNS:pss.test') });

key('inter3', 'P-256');
cert('inter3', { cn: 'Inter 3', by: 'rootA', ext: [
  'basicConstraints=critical,CA:false'] });
cert('leaf4', { key: 'leaf1', cn: 'Leaf 4', by: 'inter3',
                ext: server('DNS:notca.test') });

key('inter4', 'P-256');
cert('inter4', { cn: 'Inter 4', by: 'inter1', ext: ca });
cert('leaf5', { key: 'leaf1', cn: 'Leaf 5', by: 'inter4',
                ext: server('DNS:long.test') });

key('inter5', 'P-256');
cert('inter5', { cn: 'Inter 5', by: 'rootA', ext: [...ca,
  'nameConstraints=critical,permitted;DNS:allowed.test,' +
  'excluded;DNS:bad.allowed.test,permitted;IP:10.0.0.0/255.0.0.0'] });
cert('leaf6', { key: 'leaf1', cn: 'Leaf 6', by: 'inter5',
                ext: server('DNS:www.allowed.test', 'IP:10.1.2.3') });
cert('leaf7', { key: 'leaf1', cn: 'Leaf 7', by: 'inter5',
                ext: server('DNS:www.allowed.test', 'DNS:other.test') });
cert('leaf8', { key: 'leaf1', cn: 'Leaf 8', by: 'inter5',
                ext: server('DNS:x.bad.allowed.test') });
cert('leaf8b', { key: 'leaf1', cn: 'Leaf 8b', by: 'inter5',
                 ext: server('DNS:www.allowed.test', 'IP:11.1.2.3') });

cert('leaf9', { key: 'leaf1', cn: 'Leaf 9', by: 'inter1', ext: [
  ...server('DNS:odd.test'), '1.2.3.4=critical,ASN1:NULL'] });
cert('leaf10', { key: 'leaf1', cn: 'Leaf 10', by: 'inter1', ext: [
  'subjectAltName=DNS:client.test', 'extendedKeyUsage=clientAuth'] });
cert('leaf11', { key: 'leaf1', cn: 'Leaf 11', by: 'rootA', digest: 'sha1',
                 ext: server('DNS:sha1.test') });
key('small', 'rsa1024');
cert('leaf12', { key: 'small', cn: 'Leaf 12', by: 'rootA',
                 ext: server('DNS:small.test') });
cert('leaf13', { key: 'leaf1', cn: 'Leaf 13', by: 'inter1', ext: [
  'subjectAltName=DNS:sign.test', 'keyUsage=critical,keyEncipherment'] });

// ---------------------------------------------------------------- checks

const at2030 = Date.UTC(2030, 0, 1) / 1000;
function check(chain, roots, host, now = at2030) {
  const c = Buffer.concat(chain.map((name) =>
    Buffer.isBuffer(name) ? name : pems[name]));
  const r = Buffer.concat(roots.map((name) => pems[name]));
  const h = Buffer.from(host);
  memory().set(c, input);
  memory().set(r, input + c.length);
  memory().set(h, input + c.length + r.length);
  return said(m.check(input, c.length, input + c.length, r.length,
                      input + c.length + r.length, h.length, now));
}
let checks = 0;
function expect(chain, roots, host, want, now) {
  const got = check(chain, roots, host, now);
  checks++;
  if (got !== want) {
    fail(`${chain.map((x) => Buffer.isBuffer(x) ? 'bytes' : x).join(' ')} ` +
         `for ${host}: "${got}", not "${want}"`);
  }
}

const ok1 = 'ok: Leaf 1 < Inter 1 < Root A';
expect(['leaf1', 'inter1'], ['rootA', 'rootB'], 'localhost', ok1);
expect(['leaf1', 'inter1'], ['rootB', 'rootA'], '127.0.0.1', ok1);
expect(['leaf1', 'inter1'], ['rootA'], '::1', ok1);
expect(['leaf1', 'inter1'], ['rootA'], 'a.example.test', ok1);
expect(['leaf1', 'inter1'], ['rootA'], 'A.Example.TEST', ok1);
expect(['leaf1', 'inter1', 'rootA'], ['rootA'], 'localhost', ok1);
expect(['leaf1', 'rootC', 'inter1'], ['rootA'], 'localhost', ok1);
for (const host of ['example.test', 'a.b.example.test', '127.0.0.2',
                    'localhost.test']) {
  expect(['leaf1', 'inter1'], ['rootA'], host,
         `no: the certificate is for localhost and 3 more, not ${host}`);
}
expect(['leaf2'], ['rootB'], 'direct.test', 'ok: Leaf 2 < Root B');
expect(['leaf3', 'inter2'], ['rootA'], 'pss.test',
       'ok: Leaf 3 < Inter 2 < Root A');
expect(['leaf6', 'inter5'], ['rootA'], 'www.allowed.test',
       'ok: Leaf 6 < Inter 5 < Root A');
// another way where the first fails: Inter 1 sent twice, once expired
expect(['leaf1', 'inter1old', 'inter1'], ['rootA'], 'localhost', ok1);

// the server's own dates, and what it is for
expect(['leaf1', 'inter1'], ['rootA'], 'localhost',
       'no: the certificate for localhost ran out on 2035-01-01',
       Date.UTC(2036, 0, 1) / 1000);
expect(['leaf1', 'inter1'], ['rootA'], 'localhost',
       'no: the certificate for localhost holds from 2025-01-01',
       Date.UTC(2024, 5, 1) / 1000);
expect(['leaf9', 'inter1'], ['rootA'], 'odd.test',
       'no: the certificate for odd.test is not one that is read here');
expect(['leaf10', 'inter1'], ['rootA'], 'client.test',
       'no: the certificate for client.test is not for a server');
expect(['leaf13', 'inter1'], ['rootA'], 'sign.test',
       'no: the certificate for sign.test may not sign');
expect(['leaf11'], ['rootA'], 'sha1.test', 'no: the certificate for ' +
       'sha1.test is signed in a way that is not trusted here');
expect(['leaf12'], ['rootA'], 'small.test', 'no: the certificate for ' +
       'small.test has an RSA key of 1024 bits, fewer than 2048');

// the chain above it
expect(['leaf1', 'inter1'], ['rootB'], 'localhost',
       'no: nothing in the system\'s store vouches for localhost');
expect(['leaf1'], ['rootA'], 'localhost',
       'no: nothing in the system\'s store vouches for localhost');
expect(['leaf1', 'inter1old'], ['rootA'], 'localhost',
       'no: a certificate that vouches for localhost ran out on 2020-01-01');
expect(['leaf4', 'inter3'], ['rootA'], 'notca.test',
       'no: a certificate that vouches for notca.test is not one that may');
expect(['leaf5', 'inter4', 'inter1'], ['rootA'], 'long.test',
       'no: the chain for long.test is longer than one of it allows');
for (const name of ['leaf7', 'leaf8', 'leaf8b']) {
  const host = name === 'leaf8' ? 'x.bad.allowed.test' : 'www.allowed.test';
  expect([name, 'inter5'], ['rootA'], host, `no: the certificate for ${host}` +
         ' has a name that one that vouches for it may not');
}
// a signature with a byte changed
const der = (name) => Buffer.from(pems[name].toString()
  .replace(/-----[^-]*-----/g, '').replace(/\s/g, ''), 'base64');
const pem = (bytes) => Buffer.from('-----BEGIN CERTIFICATE-----\n' +
  bytes.toString('base64').replace(/.{64}/g, '$&\n') +
  '\n-----END CERTIFICATE-----\n');
{
  const changed = der('leaf1');
  changed[changed.length - 5] ^= 1;
  expect([pem(changed), 'inter1'], ['rootA'], 'localhost',
         'no: a certificate of the chain for localhost is not signed by ' +
         'the key it names');
}
expect([], ['rootA'], 'localhost', 'no: the server sent no certificate');

// cut, and with bytes changed: refused, or taken where a byte changed
// is one that no check sees, and never a trap
for (let k = 0; k < 400; k++) {
  const bytes = der(['leaf1', 'leaf3', 'inter2', 'leaf6'][k % 4]);
  const changed = k < 200
    ? bytes.subarray(0, Math.floor(Math.random() * bytes.length))
    : Buffer.from(bytes);
  if (k >= 200) {
    for (let j = 0; j < 1 + (k % 3); j++) {
      changed[Math.floor(Math.random() * changed.length)] =
        Math.floor(Math.random() * 256);
    }
  }
  check([pem(changed), 'inter1', 'inter2', 'inter5'], ['rootA'], 'localhost');
}

// dates as they are written
for (const t of [0, 951782400, 1709164800, 4102444800, at2030,
                 Math.floor(Math.random() * 4e9)]) {
  const got = said(m.date(t));
  const want = new Date(t * 1000).toISOString().slice(0, 10);
  if (got !== want) fail(`the date of ${t}: ${got}, not ${want}`);
}

// the system's store
const stored = '/etc/ssl/certs/ca-certificates.crt';
let store = 'no store here';
if (fs.existsSync(stored)) {
  const want = (fs.readFileSync(stored, 'latin1')
    .match(/-----BEGIN CERTIFICATE-----/g) ?? []).length;
  const began = performance.now();
  const got = m['store-count']();
  const took = performance.now() - began;
  if (got !== want) fail(`the system's store: ${got} of ${want} read`);
  store = `all ${got} of the system's store read, in ${took.toFixed(1)} ms`;
}

// how long a chain of three takes, of RSA keys of 2048 bits, and of a
// leaf of P-256 under a root of P-384
const timed = (chain, roots, host) => {
  const began = performance.now();
  for (let k = 0; k < 20; k++) check(chain, roots, host);
  return ((performance.now() - began) / 20).toFixed(2);
};
const rsa = timed(['leaf1', 'inter1'], ['rootA'], 'localhost');
const ec = timed(['leaf2'], ['rootB'], 'direct.test');

// built with checks, the module looks at all its memory once more
m['heap-check']();

console.log(`certificates: ${checks} chains checked, each as it should be; ` +
            `400 cut or changed, and no trap; ${store}; a chain of RSA ` +
            `${rsa} ms, of P-256 under P-384 ${ec} ms`);
