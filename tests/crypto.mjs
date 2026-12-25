// tests/crypto.mjs - the primitives of ggg/crypto (tests/crypto.schwa)
// held to the examples of their standards, and to node:crypto over many
// inputs drawn by chance, of every length near a block's edges:
//
//   node tests/crypto.mjs out/crypto.wasm
//
// The examples are typed here from the standards: FIPS 180-4's of
// SHA-256, -384 and -512, RFC 4231's of HMAC and RFC 5869's of HKDF,
// RFC 8439's of ChaCha20 and Poly1305, RFC 7748's of X25519, FIPS
// 197's of AES and the GCM paper's. Powers modulo big numbers are held
// to BigInt's; RSA and the curves to keys that node:crypto makes, and
// to its signatures, public keys and secrets.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const m = nodeInstance(new WebAssembly.Module(readFileSync(process.argv[2])));
const fail = (what) => { console.log(`FAIL ${what}`); process.exit(1); };
const input = m.input();
const output = m.output();
const memory = () => new Uint8Array(m.memory.buffer);
const hex = (text) => Buffer.from(text.replace(/\s/g, ''), 'hex');

// Writes buffers one after another into the module's input, and returns
// where each went.
function given(...buffers) {
  let at = input;
  return buffers.map((b) => {
    memory().set(b, at);
    const place = at;
    at += b.length + 16;
    return place;
  });
}
const made = (n, from = output) =>
  Buffer.from(memory().subarray(from, from + n));

// Numbers by chance, the same each time.
let seed = 0x9e3779b9;
function random(n) {
  const b = Buffer.alloc(n);
  for (let k = 0; k < n; k++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    b[k] = seed & 0xff;
  }
  return b;
}
const below = (n) => random(4).readUInt32LE() % n;

// Lengths to try: every one up to a few blocks, then some by chance.
const lengths = [];
for (let n = 0; n <= 300; n++) lengths.push(n);
for (let k = 0; k < 40; k++) lengths.push(300 + below(100000));

// ---------------------------------------------------------------- hashes

const hashes = [['sha256', 0, 32], ['sha384', 1, 48], ['sha512', 2, 64]];
const hashOf = (kind, bytes, piece = 0) => {
  const [at] = given(bytes);
  m.hash(kind, at, bytes.length, piece);
  return made([32, 48, 64][kind]);
};

const abc = Buffer.from('abc');
const long = Buffer.from(
  'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq');
const examples = [
  [0, abc, 'ba7816bf 8f01cfea 414140de 5dae2223 b00361a3 96177a9c ' +
   'b410ff61 f20015ad'],
  [0, Buffer.alloc(0), 'e3b0c442 98fc1c14 9afbf4c8 996fb924 27ae41e4 ' +
   '649b934c a495991b 7852b855'],
  [0, long, '248d6a61 d20638b8 e5c02693 0c3e6039 a33ce459 64ff2167 ' +
   'f6ecedd4 19db06c1'],
  [1, abc, 'cb00753f45a35e8b b5a03d699ac65007 272c32ab0eded163 ' +
   '1a8b605a43ff5bed 8086072ba1e7cc23 58baeca134c825a7'],
  [2, abc, 'ddaf35a193617aba cc417349ae204131 12e6fa4e89a97ea2 ' +
   '0a9eeee64b55d39a 2192992a274fc1a8 36ba3c23a3feebbd 454d4423643ce80e ' +
   '2a9ac94fa54ca49f'],
];
for (const [kind, bytes, answer] of examples) {
  if (!hashOf(kind, bytes).equals(hex(answer))) {
    fail(`${hashes[kind][0]} of "${bytes}" is ${hashOf(kind, bytes)
      .toString('hex')}`);
  }
}
// a million a's, given in pieces of every size about a block's
const million = Buffer.alloc(1000000, 'a');
for (const piece of [0, 1, 63, 64, 65, 127, 128, 129, 1000]) {
  if (!hashOf(0, million, piece).equals(hex('cdc76e5c 9914fb92 81a1c7e2 ' +
      '84d73e67 f1809a48 a497200e 046d39cc c7112cd0'))) {
    fail(`sha256 of a million a's, in pieces of ${piece}`);
  }
}
for (const [name, kind] of hashes) {
  for (const n of lengths) {
    const bytes = random(n);
    const piece = below(3) && below(200) + 1;
    const want = crypto.createHash(name).update(bytes).digest();
    if (!hashOf(kind, bytes, piece).equals(want)) {
      fail(`${name} of ${n} bytes in pieces of ${piece}`);
    }
  }
}

// ---------------------------------------------------------------- HMAC

const hmacOf = (kind, key, bytes) => {
  const [k, at] = given(key, bytes);
  m.hmac(kind, k, key.length, at, bytes.length);
  return made([32, 48, 64][kind]);
};
// RFC 4231, cases 1, 2 and 6 (a key longer than a block)
const rfc4231 = [
  [Buffer.alloc(20, 0x0b), Buffer.from('Hi There'),
   'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
   '87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cde' +
   'daa833b7d6b8a702038b274eaea3f4e4be9d914eeb61f1702e696c203a126854'],
  [Buffer.from('Jefe'), Buffer.from('what do ya want for nothing?'),
   '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
   '164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea250554' +
   '9758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737'],
  [Buffer.alloc(131, 0xaa),
   Buffer.from('Test Using Larger Than Block-Size Key - Hash Key First'),
   '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
   '80b24263c7c1a3ebb71493c1dd7be8b49b46d1f41b4aeec1121b013783f8f352' +
   '6b56d037e05f2598bd0fd2215d6a1e5295e64f73f63f0aec8b915a985d786598'],
];
for (const [key, bytes, a256, a512] of rfc4231) {
  if (!hmacOf(0, key, bytes).equals(hex(a256)) ||
      !hmacOf(2, key, bytes).equals(hex(a512))) {
    fail(`HMAC of RFC 4231's key of ${key.length} bytes`);
  }
}
for (const [name, kind] of hashes) {
  for (let k = 0; k < 300; k++) {
    const key = random(below(200));
    const bytes = random(below(400));
    const want = crypto.createHmac(name, key).update(bytes).digest();
    if (!hmacOf(kind, key, bytes).equals(want)) {
      fail(`HMAC-${name} of a key of ${key.length} bytes and ` +
           `${bytes.length} bytes`);
    }
  }
}

// ---------------------------------------------------------------- HKDF

const hkdfOf = (kind, salt, ikm, info, n) => {
  const [s, i, f] = given(salt, ikm, info);
  m.hkdf(kind, s, salt.length, i, ikm.length, f, info.length, n);
  return [made([32, 48, 64][kind]), made(n, output + 64)];
};
// RFC 5869, cases 1 and 3 (no salt and no info)
{
  const [key, made1] = hkdfOf(0, hex('000102030405060708090a0b0c'),
                              Buffer.alloc(22, 0x0b),
                              hex('f0f1f2f3f4f5f6f7f8f9'), 42);
  if (!key.equals(hex('077709362c2e32df0ddc3f0dc47bba63' +
                      '90b6c73bb50f9c3122ec844ad7c2b3e5')) ||
      !made1.equals(hex('3cb25f25faacd57a90434f64d0362f2a' +
                        '2d2d0a90cf1a5a4c5db02d56ecc4c5bf' +
                        '34007208d5b887185865'))) {
    fail('HKDF, RFC 5869 case 1');
  }
  const [, made3] = hkdfOf(0, Buffer.alloc(0), Buffer.alloc(22, 0x0b),
                           Buffer.alloc(0), 42);
  if (!made3.equals(hex('8da4e775a563c18f715f802a063c5a31' +
                        'b8a11f5c5ee1879ec3454e5f3c738d2d' +
                        '9d201395faa4b61a96c8'))) {
    fail('HKDF, RFC 5869 case 3');
  }
}
for (const [name, kind, size] of hashes) {
  for (let k = 0; k < 100; k++) {
    const salt = random(below(3) ? below(100) : 0);
    const ikm = random(below(100));
    const info = random(below(100));
    const n = 1 + below(size * 8);
    const want = Buffer.from(crypto.hkdfSync(name, ikm, salt, info, n));
    if (!hkdfOf(kind, salt, ikm, info, n)[1].equals(want)) {
      fail(`HKDF-${name} of ${n} bytes`);
    }
  }
}
// Written over its key, or over what it is for: right for as many bytes
// as the hash has, which are written once all of it is read, and more
// than those stop the module, for it reads both again.
for (const [name, kind, size] of hashes) {
  const [ikm, info] = [random(40), random(10)];
  const want = (n) =>
    Buffer.from(crypto.hkdfSync(name, ikm, Buffer.alloc(0), info, n));
  const over = (at, forWhat, n) => {
    hkdfOf(kind, Buffer.alloc(0), ikm, Buffer.alloc(0), 1);
    memory().set(info, output + forWhat);
    m['hkdf-over'](kind, at, forWhat, info.length, n);
    return made(n, output + at);
  };
  const stops = (...how) => {
    try { over(...how); } catch (e) {
      return e instanceof WebAssembly.RuntimeError;
    }
    return false;
  };
  const far = 4 * size;
  if (!over(0, far, size).equals(want(size)) ||
      !over(far, far, size).equals(want(size)) ||
      !over(size, far, 3 * size).equals(want(3 * size))) {
    fail(`HKDF-${name} over its key, or beside it`);
  }
  if (!stops(0, far, size + 1) || !stops(size - 1, far, 2 * size) ||
      !stops(size, 2 * size, 2 * size) || !stops(far, far, size + 1)) {
    fail(`HKDF-${name} goes on over what it reads again`);
  }
}

// ---------------------------------------------------------------- ChaCha20

const ladies = Buffer.from('Ladies and Gentlemen of the class of \'99: If I ' +
  'could offer you only one tip for the future, sunscreen would be it.');
const counting = (from, n) =>
  Buffer.from([...Array(n)].map((_, k) => from + k));

// The cipher where the bytes are, the stream begun at block `count`.
const chachaOf = (key, nonce, count, bytes) => {
  const [k, v, at] = given(key, nonce, bytes);
  m.chacha(k, v, count, at, bytes.length);
  return made(bytes.length, at);
};
// RFC 8439 2.4.2
if (!chachaOf(counting(0, 32), hex('000000000000004a00000000'), 1, ladies)
    .equals(hex('6e2e359a2568f98041ba0728dd0d6981e97e7aec1d4360c20a27afcc' +
                'fd9fae0bf91b65c5524733ab8f593dabcd62b3571639d624e65152ab' +
                '8f530c359f0861d807ca0dbf500d6a6156a38e088a22b65e52bc514d' +
                '16ccf806818ce91ab77937365af90bbf74a35be6b40b8eedf2785e42' +
                '874d'))) {
  fail('ChaCha20, RFC 8439 2.4.2');
}
for (const n of lengths.slice(0, 200)) {
  const key = random(32);
  const nonce = random(12);
  const count = below(1000);
  const bytes = random(n);
  const iv = Buffer.concat([Buffer.alloc(4), nonce]);
  iv.writeUInt32LE(count);
  const cipher = crypto.createCipheriv('chacha20', key, iv);
  const want = Buffer.concat([cipher.update(bytes), cipher.final()]);
  if (!chachaOf(key, nonce, count, bytes).equals(want)) {
    fail(`ChaCha20 of ${n} bytes from block ${count}`);
  }
}

// Poly1305 of RFC 8439 2.5.2, at once and in pieces
{
  const key = hex('85d6be7857556d337f4452fe42d506a8' +
                  '0103808afb0db2fd4abff6af4149f51b');
  const bytes = Buffer.from('Cryptographic Forum Research Group');
  for (const piece of [0, 1, 5, 15, 16, 17]) {
    const [k, at] = given(key, bytes);
    m.poly1305(k, at, bytes.length, piece);
    if (!made(16).equals(hex('a8061dc1305136c6c22b8baf0c0127a9'))) {
      fail(`Poly1305, RFC 8439 2.5.2, in pieces of ${piece}`);
    }
  }
  // a key whose sums come near 2^130 - 5, in pieces and at once
  for (let k = 0; k < 200; k++) {
    const key = Buffer.concat([Buffer.alloc(16, 0xff), random(16)]);
    const bytes = below(2) ? Buffer.alloc(below(300), 0xff)
      : random(below(300));
    const [kk, at] = given(key, bytes);
    m.poly1305(kk, at, bytes.length, 0);
    const whole = made(16);
    m.poly1305(kk, at, bytes.length, 1 + below(40));
    if (!made(16).equals(whole)) fail('Poly1305 in pieces and at once');
  }
}

// the two together: RFC 8439 2.8.2, and node:crypto's
const sealOf = (key, nonce, aad, bytes) => {
  const [k, v, a, at] = given(key, nonce, aad, Buffer.alloc(bytes.length + 16));
  memory().set(bytes, at);
  m.seal(k, v, a, aad.length, at, bytes.length);
  return made(bytes.length + 16, at);
};
const openOf = (key, nonce, aad, sealed) => {
  const [k, v, a, at] = given(key, nonce, aad, sealed);
  const right = m.open(k, v, a, aad.length, at, sealed.length - 16);
  return [right, made(sealed.length - 16, at)];
};
{
  const key = counting(0x80, 32);
  const nonce = hex('070000004041424344454647');
  const aad = hex('50515253c0c1c2c3c4c5c6c7');
  const want = hex(
    'd31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d6' +
    '3dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b36' +
    '92ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc' +
    '3ff4def08e4b7a9de576d26586cec64b6116' +
    '1ae10b594f09e26a7e902ecbd0600691');
  if (!sealOf(key, nonce, aad, ladies).equals(want)) {
    fail('ChaCha20-Poly1305, RFC 8439 2.8.2');
  }
  const [right, opened] = openOf(key, nonce, aad, want);
  if (right !== 1 || !opened.equals(ladies)) {
    fail('ChaCha20-Poly1305 opens RFC 8439 2.8.2\'s otherwise');
  }
}
for (const n of lengths.slice(0, 200)) {
  const key = random(32);
  const nonce = random(12);
  const aad = random(below(40));
  const bytes = random(n);
  const cipher = crypto.createCipheriv('chacha20-poly1305', key, nonce,
                                       { authTagLength: 16 });
  cipher.setAAD(aad, { plaintextLength: n });
  const want = Buffer.concat([cipher.update(bytes), cipher.final(),
                              cipher.getAuthTag()]);
  if (!sealOf(key, nonce, aad, bytes).equals(want)) {
    fail(`ChaCha20-Poly1305 of ${n} bytes, ${aad.length} of aad`);
  }
  const [right, opened] = openOf(key, nonce, aad, want);
  if (right !== 1 || !opened.equals(bytes)) {
    fail(`ChaCha20-Poly1305 opens ${n} bytes otherwise`);
  }
  // one bit changed anywhere, of the bytes, the tag or the aad, and it
  // is not opened, and nothing is deciphered
  const changed = Buffer.from(want);
  const bit = below(changed.length * 8);
  changed[bit >> 3] ^= 1 << (bit & 7);
  const [wrong, left] = openOf(key, nonce, aad, changed);
  if (wrong !== 0 || !left.equals(changed.subarray(0, n))) {
    fail(`ChaCha20-Poly1305 opens ${n} bytes with bit ${bit} changed`);
  }
  if (aad.length) {
    const other = Buffer.from(aad);
    other[below(aad.length)] ^= 1;
    if (openOf(key, nonce, other, want)[0] !== 0) {
      fail('ChaCha20-Poly1305 opens with its aad changed');
    }
  }
}

// ---------------------------------------------------------------- X25519

const x25519Of = (scalar, point) => {
  const [s, p] = given(scalar, point);
  m.x25519(s, p);
  return made(32);
};
const publicOf = (scalar) => {
  const [s] = given(scalar);
  m['x25519-base'](s);
  return made(32);
};
// RFC 7748 5.2, and its scalar and point given back to it, 1000 times
const rfc7748 = [
  ['a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4',
   'e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c',
   'c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552'],
  ['4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d',
   'e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493',
   '95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957'],
];
for (const [scalar, point, answer] of rfc7748) {
  if (!x25519Of(hex(scalar), hex(point)).equals(hex(answer))) {
    fail(`X25519, RFC 7748 5.2: ${x25519Of(hex(scalar), hex(point))
      .toString('hex')}`);
  }
}
{
  let k = hex('09' + '00'.repeat(31));
  let u = Buffer.from(k);
  const after = {};
  const started = performance.now();
  for (let turn = 1; turn <= 1000; turn++) {
    const next = x25519Of(k, u);
    u = k;
    k = next;
    if (turn === 1 || turn === 1000) after[turn] = k.toString('hex');
  }
  const each = (performance.now() - started) / 1000;
  if (after[1] !== '422c8e7a6227d7bca1350b3e2bb7279f' +
                   '7897b87bb6854b783c60e80311ae3079' ||
      after[1000] !== '684cf59ba83309552800ef566f2f4d3c' +
                      '1c3887c49360e3875f2eb94d99532c51') {
    fail(`X25519 given back to itself: ${after[1]}, ${after[1000]}`);
  }
  console.log(`X25519 takes ${each.toFixed(3)} ms`);
}
// RFC 7748 6.1: the two public keys
if (!publicOf(hex('77076d0a7318a57d3c16c17251b26645' +
                  'df4c2f87ebc0992ab177fba51db92c2a'))
    .equals(hex('8520f0098930a754748b7ddcb43ef75a' +
                '0dbf3a0d26381af4eba4a98eaa9b4e6a')) ||
    !publicOf(hex('5dab087e624a8a4b79e17f8b83800ee6' +
                  '6f3bb1292618b6fd1c2f8b27ff88e0eb'))
    .equals(hex('de9edb7d7b7dc1b4d35b61c2ece43537' +
                '3f8343c85b78674dadfc7e146f882b4f'))) {
  fail('X25519, the public keys of RFC 7748 6.1');
}
// node:crypto's, of keys drawn by chance, and of points with the bit
// above 255 set and at or above p, which are read modulo p (p + 2 to p
// + 11: p, p + 1 and p - 1 are of the few points whose secret is 0,
// which OpenSSL refuses, and TLS must too)
const pkcs8 = hex('302e020100300506032b656e04220420');
const spki = hex('302a300506032b656e032100');
for (let k = 0; k < 200; k++) {
  const scalar = random(32);
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8, scalar]), format: 'der', type: 'pkcs8' });
  const own = crypto.createPublicKey(privateKey)
    .export({ format: 'der', type: 'spki' }).subarray(-32);
  if (!publicOf(scalar).equals(own)) fail('X25519, a public key');
  const point = k < 190 ? random(32)
    : Buffer.concat([Buffer.from([0xef + (k - 190)]), Buffer.alloc(30, 0xff),
                     Buffer.from([0x7f + 0x80 * (k & 1)])]);
  const masked = Buffer.from(point);
  masked[31] &= 0x7f;
  const publicKey = crypto.createPublicKey({
    key: Buffer.concat([spki, masked]), format: 'der', type: 'spki' });
  const want = crypto.diffieHellman({ privateKey, publicKey });
  if (!x25519Of(scalar, point).equals(want)) {
    fail(`X25519 of a point ${point.toString('hex')}`);
  }
}

// ---------------------------------------------------------------- AES

const aesOf = (key, blocks) => {
  const [k, at] = given(key, blocks);
  m.aes(k, key.length, at);
  return made(64, at);
};
// FIPS 197, C.1 and C.3, among four blocks
{
  const plain = hex('00112233445566778899aabbccddeeff');
  const four = Buffer.concat([random(16), plain, random(16), plain]);
  const c1 = aesOf(counting(0, 16), four);
  const c3 = aesOf(counting(0, 32), four);
  if (!c1.subarray(16, 32).equals(hex('69c4e0d86a7b0430d8cdb78070b4c55a')) ||
      !c1.subarray(48).equals(hex('69c4e0d86a7b0430d8cdb78070b4c55a'))) {
    fail(`AES-128, FIPS 197 C.1: ${c1.subarray(16, 32).toString('hex')}`);
  }
  if (!c3.subarray(16, 32).equals(hex('8ea2b7ca516745bfeafc49904b496089'))) {
    fail(`AES-256, FIPS 197 C.3: ${c3.subarray(16, 32).toString('hex')}`);
  }
}
for (const size of [16, 32]) {
  for (let k = 0; k < 100; k++) {
    const key = random(size);
    const blocks = random(64);
    const cipher = crypto.createCipheriv(`aes-${size * 8}-ecb`, key, null)
      .setAutoPadding(false);
    const want = Buffer.concat([cipher.update(blocks), cipher.final()]);
    if (!aesOf(key, blocks).equals(want)) fail(`AES-${size * 8}`);
  }
}

const gcmSealOf = (key, nonce, aad, bytes) => {
  const [k, v, a, at] = given(key, nonce, aad,
                              Buffer.alloc(bytes.length + 16));
  memory().set(bytes, at);
  m['gcm-seal'](k, key.length, v, a, aad.length, at, bytes.length);
  return made(bytes.length + 16, at);
};
const gcmOpenOf = (key, nonce, aad, sealed) => {
  const [k, v, a, at] = given(key, nonce, aad, sealed);
  const right = m['gcm-open'](k, key.length, v, a, aad.length, at,
                              sealed.length - 16);
  return [right, made(sealed.length - 16, at)];
};
// the GCM paper's cases 3 and 4 (AES-128) and 15 (AES-256), with their
// nonces of 96 bits
{
  const key = hex('feffe9928665731c6d6a8f9467308308');
  const nonce = hex('cafebabefacedbaddecaf888');
  const plain = hex(
    'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72' +
    '1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b391aafd255');
  const cipher = hex(
    '42831ec2217774244b7221b784d0d49ce3aa212f2c02a4e035c17e2329aca12e' +
    '21d514b25466931c7d8f6a5aac84aa051ba30b396a0aac973d58e091473f5985');
  const case3 = gcmSealOf(key, nonce, Buffer.alloc(0), plain);
  if (!case3.equals(Buffer.concat([cipher,
                                   hex('4d5c2af327cd64a62cf35abd2ba6fab4')]))) {
    fail(`AES-GCM, the paper's case 3: ${case3.subarray(-16).toString('hex')}`);
  }
  const aad = hex('feedfacedeadbeeffeedfacedeadbeefabaddad2');
  const case4 = gcmSealOf(key, nonce, aad, plain.subarray(0, 60));
  if (!case4.equals(Buffer.concat([cipher.subarray(0, 60),
                                   hex('5bc94fbc3221a5db94fae95ae7121a47')]))) {
    fail(`AES-GCM, the paper's case 4: ${case4.subarray(-16).toString('hex')}`);
  }
  const case15 = gcmSealOf(Buffer.concat([key, key]), nonce, Buffer.alloc(0),
                           plain);
  if (!case15.subarray(-16).equals(hex('b094dac5d93471bdec1a502270e3cc6c'))) {
    fail(`AES-GCM, the paper's case 15: ${case15.subarray(-16)
      .toString('hex')}`);
  }
}
for (const size of [16, 32]) {
  for (const n of lengths.slice(0, 150)) {
    const key = random(size);
    const nonce = random(12);
    const aad = random(below(40));
    const bytes = random(n);
    const cipher = crypto.createCipheriv(`aes-${size * 8}-gcm`, key, nonce);
    cipher.setAAD(aad);
    const want = Buffer.concat([cipher.update(bytes), cipher.final(),
                                cipher.getAuthTag()]);
    if (!gcmSealOf(key, nonce, aad, bytes).equals(want)) {
      fail(`AES-${size * 8}-GCM of ${n} bytes, ${aad.length} of aad`);
    }
    const [right, opened] = gcmOpenOf(key, nonce, aad, want);
    if (right !== 1 || !opened.equals(bytes)) {
      fail(`AES-${size * 8}-GCM opens ${n} bytes otherwise`);
    }
    const changed = Buffer.from(want);
    const bit = below(changed.length * 8);
    changed[bit >> 3] ^= 1 << (bit & 7);
    const [wrong, left] = gcmOpenOf(key, nonce, aad, changed);
    if (wrong !== 0 || !left.equals(changed.subarray(0, n))) {
      fail(`AES-${size * 8}-GCM opens ${n} bytes with bit ${bit} changed`);
    }
  }
}

// ---------------------------------------------------------------- big numbers

const big = (b) => (b.length ? BigInt('0x' + b.toString('hex')) : 0n);
const bytesOf = (x, n) => Buffer.from(x.toString(16).padStart(n * 2, '0'),
                                      'hex');
const powerOf = (mod, a, e) => {
  let r = 1n;
  a %= mod;
  for (; e > 0n; e >>= 1n) {
    if (e & 1n) r = r * a % mod;
    a = a * a % mod;
  }
  return r;
};
const powered = (mod, a, e) => {
  const [mm, aa, ee] = given(mod, a, e);
  return m.power(mm, mod.length, aa, a.length, ee, e.length)
    ? made(mod.length) : null;
};
for (let k = 0; k < 300; k++) {
  const size = 1 + (k < 260 ? k % 130 : below(1024));
  const mod = random(size);
  if (k % 3 === 0) mod[0] = 1 + below(4);       // a top word short
  mod[size - 1] |= 1;
  if (size === 1 && mod[0] === 1) mod[0] = 3;
  const a = k % 7 === 0 ? bytesOf(big(mod) - 1n, size) : random(size);
  if (big(a) >= big(mod)) a[0] = 0;
  const e = random(k < 260 ? 1 + below(size) : 3);
  const want = bytesOf(powerOf(big(mod), big(a), big(e)), size);
  const got = powered(mod, a, e);
  if (!got || !got.equals(want)) {
    fail(`a power modulo ${size} bytes: ${got?.toString('hex')}, not ` +
         want.toString('hex'));
  }
}
if (powered(hex('0102'), hex('05'), hex('03')) !== null ||
    powered(hex('0001'), hex('00'), hex('03')) !== null) {
  fail('an even modulus, or 1, is taken');
}

// ---------------------------------------------------------------- RSA

const kinds = { sha256: 0, sha384: 1, sha512: 2 };
const rsaChecked = (how, key, sig, alg, digest) => {
  const [n, e, sg, dg] = given(key.n, key.e, sig, digest);
  return m[how](n, key.n.length, e, key.e.length, sg, sig.length,
                kinds[alg], dg);
};
const pss = { padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
              saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST };
let rsaTime = 0;
let rsaChecks = 0;
for (const [bits, e] of [[2048, 65537], [2049, 65537], [2056, 3],
                         [3072, 65537], [4096, 65537], [1024, 65537]]) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: bits, publicExponent: e });
  const jwk = publicKey.export({ format: 'jwk' });
  const key = { n: Buffer.from(jwk.n, 'base64url'),
                e: Buffer.from(jwk.e, 'base64url') };
  // a key's n as DER has it, with a 0 in front
  if (bits === 3072) key.n = Buffer.concat([Buffer.alloc(1), key.n]);
  for (const alg of bits < 2048 ? ['sha256'] : Object.keys(kinds)) {
    const message = random(below(200));
    const digest = crypto.createHash(alg).update(message).digest();
    const signed = crypto.sign(alg, message, privateKey);
    const signedPss = crypto.sign(alg, message, { key: privateKey, ...pss });
    const started = performance.now();
    const right = [rsaChecked('rsa-pkcs1', key, signed, alg, digest),
                   rsaChecked('rsa-pss', key, signedPss, alg, digest)];
    rsaTime += performance.now() - started;
    rsaChecks += 2;
    const want = bits >= 2048 ? 1 : 0;
    if (right[0] !== want || right[1] !== want) {
      fail(`RSA of ${bits} bits and ${alg}: PKCS #1 ${right[0]}, ` +
           `PSS ${right[1]}`);
    }
    if (bits < 2048) continue;
    const other = Buffer.from(digest);
    other[below(other.length)] ^= 1 << below(8);
    const changed = Buffer.from(signed);
    changed[below(changed.length)] ^= 1 << below(8);
    const changedPss = Buffer.from(signedPss);
    changedPss[below(changedPss.length)] ^= 1 << below(8);
    const otherAlg = alg === 'sha256' ? 'sha384' : 'sha256';
    const wrong = [
      rsaChecked('rsa-pkcs1', key, signed, alg, other),
      rsaChecked('rsa-pss', key, signedPss, alg, other),
      rsaChecked('rsa-pkcs1', key, changed, alg, digest),
      rsaChecked('rsa-pss', key, changedPss, alg, digest),
      rsaChecked('rsa-pss', key, signed, alg, digest),
      rsaChecked('rsa-pkcs1', key, signedPss, alg, digest),
      rsaChecked('rsa-pkcs1', key, signed, otherAlg,
                 crypto.createHash(otherAlg).update(message).digest()),
      rsaChecked('rsa-pkcs1', key, signed.subarray(1), alg, digest),
      rsaChecked('rsa-pkcs1', key, bytesOf(big(key.n), signed.length), alg,
                 digest),
    ];
    if (wrong.some((x) => x !== 0)) {
      fail(`RSA of ${bits} bits takes what is not signed: ${wrong}`);
    }
  }
}
console.log(`an RSA signature takes ${(rsaTime / rsaChecks).toFixed(2)} ms ` +
            'to check, of 2048 to 4096 bits');

// ---------------------------------------------------------------- curves

const curves = [{ name: 'prime256v1', size: 32, which: 0, alg: 'sha256' },
                { name: 'secp384r1', size: 48, which: 1, alg: 'sha384' }];
const orders = [
  big(hex('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551')),
  big(hex('ffffffffffffffffffffffffffffffffffffffffffffffffc7634d81' +
          'f4372ddf581a0db248b0a77aecec196accc52973')),
];
const primes = [
  big(hex('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff')),
  big(hex('ffffffffffffffffffffffffffffffffffffffffffffffffffffffff' +
          'fffffffeffffffff0000000000000000ffffffff')),
];
const timed = {};
const time = (what, f) => {
  const started = performance.now();
  const x = f();
  timed[what] = (timed[what] ?? 0) + performance.now() - started;
  return x;
};
for (const curve of curves) {
  const n = orders[curve.which];
  const publicOf = (key) => {
    const [k] = given(key);
    const fine = time(`${curve.name} public`,
                      () => m['ec-public'](curve.which, k));
    return [fine, made(1 + 2 * curve.size)];
  };
  const sharedOf = (key, peer) => {
    const [k, pp] = given(key, peer);
    const fine = m['ec-shared'](curve.which, k, pp, peer.length);
    return [fine, made(curve.size)];
  };
  for (let k = 0; k < 40; k++) {
    const key = k === 0 ? bytesOf(1n, curve.size)
      : k === 1 ? bytesOf(n - 1n, curve.size) : random(curve.size);
    if (big(key) >= n || big(key) === 0n) continue;
    const ecdh = crypto.createECDH(curve.name);
    ecdh.setPrivateKey(key);
    const [fine, own] = publicOf(key);
    if (fine !== 1 || !own.equals(ecdh.getPublicKey())) {
      fail(`${curve.name}: the public key of ${key.toString('hex')}`);
    }
    const other = crypto.createECDH(curve.name);
    other.generateKeys();
    const [shared, secret] = sharedOf(key, other.getPublicKey());
    if (shared !== 1 || !secret.equals(ecdh.computeSecret(
      other.getPublicKey()))) {
      fail(`${curve.name}: the secret shared with a key of node's`);
    }
  }
  for (const key of [0n, n, n + 1n]) {
    if (key < 2n ** BigInt(8 * curve.size) &&
        publicOf(bytesOf(key, curve.size))[0] !== 0) {
      fail(`${curve.name}: a key of ${key} is taken`);
    }
  }
  // points that are none: off the curve, a number of p or more, cut
  // short, compressed
  const other = crypto.createECDH(curve.name);
  other.generateKeys();
  const point = other.getPublicKey();
  const off = Buffer.from(point);
  off[off.length - 1] ^= 1;
  const tooBig = Buffer.concat([Buffer.from([4]),
                                bytesOf(primes[curve.which], curve.size),
                                point.subarray(1 + curve.size)]);
  const key = random(curve.size);
  key[0] &= 0x7f;
  const compressed = other.getPublicKey(null, 'compressed');
  for (const [what, peer] of [['off the curve', off],
                              ['of p', tooBig],
                              ['cut short', point.subarray(0, -1)],
                              ['compressed', compressed]]) {
    if (sharedOf(key, peer)[0] !== 0) {
      fail(`${curve.name}: a point ${what} is taken`);
    }
  }
  // ECDSA, of both hashes
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: curve.name });
  const jwk = publicKey.export({ format: 'jwk' });
  const raw = Buffer.concat([Buffer.from([4]),
                             Buffer.from(jwk.x, 'base64url'),
                             Buffer.from(jwk.y, 'base64url')]);
  const ecdsaOf = (sig, digest, r = sig.subarray(0, curve.size),
                   s = sig.subarray(curve.size)) => {
    const [kk, rr, ss, dd] = given(raw, r, s, digest);
    return time(`${curve.name} ECDSA`, () => m.ecdsa(
      curve.which, kk, raw.length, rr, r.length, ss, s.length, dd,
      digest.length));
  };
  for (let k = 0; k < 20; k++) {
    const alg = k % 2 ? 'sha256' : 'sha384';
    const message = random(below(100));
    const digest = crypto.createHash(alg).update(message).digest();
    const sig = crypto.sign(alg, message, { key: privateKey,
                                            dsaEncoding: 'ieee-p1363' });
    if (ecdsaOf(sig, digest) !== 1) {
      fail(`${curve.name}: ECDSA of ${alg} refused`);
    }
    // r with a 0 in front, as DER writes one whose top bit is set
    if (ecdsaOf(sig, digest, Buffer.concat([Buffer.alloc(1),
                                            sig.subarray(0, curve.size)]))
        !== 1) {
      fail(`${curve.name}: ECDSA with a 0 in front of r refused`);
    }
    const changed = Buffer.from(sig);
    changed[below(changed.length)] ^= 1 << below(8);
    // of the digest's bytes that count: as many as n has
    const other = Buffer.from(digest);
    other[below(Math.min(other.length, curve.size))] ^= 1 << below(8);
    const r = sig.subarray(0, curve.size);
    const s = sig.subarray(curve.size);
    const wrong = [
      ecdsaOf(changed, digest), ecdsaOf(sig, other),
      ecdsaOf(sig, digest, Buffer.alloc(curve.size), s),
      ecdsaOf(sig, digest, r, bytesOf(n, curve.size)),
      ecdsaOf(sig, digest, r, bytesOf(big(s) + n, curve.size + 1)),
      ecdsaOf(sig, digest, Buffer.concat([Buffer.from([1]), r]), s),
    ];
    if (wrong.some((x) => x !== 0)) {
      fail(`${curve.name}: ECDSA takes what is not signed: ${wrong}`);
    }
  }
}
console.log(Object.entries(timed).map(([what, ms]) => `${what} ` +
  `${(ms / (what.endsWith('ECDSA') ? 140 : 40)).toFixed(2)} ms`).join(', '));

// ---------------------------------------------------------------- compare

{
  const a = random(100);
  const b = Buffer.from(a);
  const [x, y] = given(a, b);
  if (m.same(x, y, 100) !== 1) fail('the same bytes are not the same');
  for (const k of [0, 50, 99]) {
    memory()[y + k] ^= 1 << below(8);
    if (m.same(x, y, 100) !== 0) fail(`bytes that differ at ${k} are same`);
    memory()[y + k] = a[k];
  }
}

// built with checks, the module looks at all its memory once more
m['heap-check']();

console.log('SHA-256, -384 and -512, HMAC, HKDF, ChaCha20, Poly1305, ' +
            'the two together, X25519, AES, GCM, big numbers, RSA, ' +
            'P-256 and P-384 give what their ' +
            'standards\' examples do, and what node:crypto does of inputs ' +
            'drawn by chance; a tag with a bit changed is refused');
