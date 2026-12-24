# The network: downloads, with TLS written in schwa

*A design of 2026-12-18, whose four decisions were taken that day as
recommended (What I want your word on); being built, ring by ring, as
What is built says. Where it says "I propose", that is the part to
argue with; "Open" marks what has no firm answer yet.*

## What an app can do

An app, or a program of the command line, downloads a URL, `http` or
`https`, and is told as it goes what is happening: what it is doing,
how many bytes have come and of how many, the response's status and
headers, the redirects it was sent through, and, of an `https`
download, what was agreed with the server and the chain of
certificates that vouched for it, down to the one of the system's own
store that it ended at. A download that fails says why, in words, and
never waits for good: each step has a time it must be done in.

```scheme
(module (apps fetch)
  (import (ggg base) (ggg shell) (ggg net download)))

(var job (@? download) none)

(impl (app-init)
  (set! job (download-start none "https://example.org/")))

(impl (app-frame [t f64])
  (net-turn!))                  ; once a frame: the bytes are moved

(impl (app-draw [w f32] [h f32])
  (when-some (d job)
    (case (download.state d)
      [(download-done) ... (download-body d) ...]      ; a text of bytes
      [(download-failed) ... (download-why d) ...]     ; a string
      [else ... (download.got d) (download.size d) ...])))
```

A program waits for it, and the host sleeps while nothing comes:

```scheme
(impl (main) -> i32
  (let ([d (download-start none (arg none 0))])
    (download-wait! d)          ; turns it until it is done or failed
    (if (= (download.state d) download-done)
        (let ([b (download-body d)])
          (drop (file-write (arg none 1) (text-start b) (text-size b)))
          0)
        (else (log (download-why d)) 1))))
```

An app may ask by a request of its own, as a service's API wants: a
method, fields and a body.

```scheme
(let ([r (request-new none "POST")])
  (request-field! r "Content-Type" "application/json")
  (request-field! r "xi-api-key" key)
  (text-str! (request.body r) json)        ; a text of bytes
  (set! job (download-send none url r)))   ; which frees it at its end
```

A request that is wrong is not sent, and the download fails saying
what: a method not in capitals, a name that is no field's, a value
with a line's end in it, a body to `GET` or `HEAD`, or a field that the
download writes itself (`Host`, `Content-Length`, `Transfer-Encoding`,
`Connection`, `Accept-Encoding`). The app's `Accept` and `User-Agent`
stand in ggg's. A redirect asks again as HTTP has it (HTTP/1.1, below),
and none of the app's fields go to another site.

What it can see, at any frame:

- **What it is doing**: looking the name up, connecting, securing (the
  TLS handshake), asking (the request is sent, the status has not
  come), reading the body, done, or failed; and when each began, in
  milliseconds, so an app can show where the time went.
- **How far it is**: the bytes of the body that have come, and how many
  there are to come, or -1 where the server did not say (a body in
  chunks, or one that ends when the connection does).
- **The response**: its status and the server's word for it (`200`,
  `OK`), and its headers, by name in any case, or each in turn.
- **Where it went**: the URL it ended at, and each redirect on the way;
  ten at most.
- **What was agreed**, of `https`: TLS 1.3 or 1.2, the cipher
  (`TLS_CHACHA20_POLY1305_SHA256`), the key exchange (`x25519`). And
  the chain, a record for each certificate: whom it names and who
  vouched for it (each by its common name and organization), from when
  and until when it holds, its key (`RSA 2048`, `EC P-256`), how it is
  signed, the names it is good for (the server's own), and which one
  is from the system's store.
- **Why it failed**, as a person would say it:
  `no such name: exmaple.org`;
  `nothing listens at 93.184.215.14 port 443`;
  `no answer from 93.184.215.14 in 10 seconds`;
  `the certificate is for www.example.org, not example.org`;
  `the certificate for example.org ran out on 2026-01-05`;
  `nothing in the system's store vouches for example.org`;
  `the server speaks no TLS that is spoken here, 1.3 or 1.2`;
  `the server ended the connection while it was sending the body`;
  `an https page sent it to http, which is not followed`;
  `more than 10 redirects`;
  `this host has no network`.

Below the download, each layer is a library of its own that an app or
a new protocol may use alone (The layers): a connection by name and
port; TLS over any connection; a request and its response over any
stream. A protocol that is added later is written in schwa on these,
and the host is not changed for it.

## What it sees on each host

| Host | Connects by | Secured by | The chain |
|---|---|---|---|
| A browser | the browser's `fetch` (decision 1) | the browser | not shown |
| Node with a window | `node:net` | schwa | shown |
| Node with no screen | `node:net`, in a worker | schwa | shown |
| The program in C, any GPU | the system's sockets | schwa | shown |
| A binary with no engine | the system's sockets | schwa | shown |

- **The same code everywhere.** An app does not ask where it is: what
  differs is said in the table, and in a browser by the download's own
  word (`(download.secured-by d)`).
- **A browser has no sockets**, and so TLS in schwa can't run in one: a
  page can't open a connection to a server, only ask the browser for a
  URL. Decision 1 is what it does instead. A site reads there only if
  it lets pages of other sites read it (CORS), and then its body's size
  is not known till its end: the browser inflates a compressed body,
  and does not show a page that it came compressed. A request of the
  app's own with a body of JSON or a field of its own is asked of the
  site first (`OPTIONS`), and sent only if the site allows it.
- **A host with no network** (a test's that brings none, a thread of a
  module, a module's sound side) fails a download at once, with `this
  host has no network`.
- **Trust** is the system's store (decision 2), read as a file, on
  every host but the browser; an app may add certificates of its own to
  trust, as a test does its own certificate authority.

## What a host does

Seven functions, and nothing else of the network is the host's. Each
is something that schwa can't do itself:

- a connection is the system's, and only the system makes one;
- what a name stands for is the system's answer, which only it knows:
  its files of names, the servers it asks, a VPN's, a local network's;
- the bytes a key is made of must be ones that no one could guess,
  which only the system has: a module's own seeds are its clock's.

```scheme
;; Writes `bytes` random bytes at `at`, from the system's source of
;; secrets, and returns how many: all of them, or 0 where the host has
;; none, which TLS refuses to begin without.
(host-func (host-random [at (@ u8)] [bytes i32]) -> i32 "host" "random")

;; Begins to look a name up, and returns its handle. Its answer comes as
;; bytes do on a connection (net-receive): 16 bytes an address, an IPv4
;; address as ::ffff:a.b.c.d, in the order the system gives them; then
;; the end. Or a failure, no such name.
(host-func (net-lookup [name (@ str)]) -> i32 "net" "lookup")

;; Begins to connect to the 16 bytes of an address at `address` and a
;; port, and returns its handle. `kind` is 0, a stream of bytes (TCP);
;; 1 is kept for datagrams (UDP), which no host has yet.
(host-func (net-open [kind i32] [address (@ u8)] [port i32]) -> i32
  "net" "open")

;; Hands over up to `bytes` bytes at `at`, and returns how many the
;; system took: 0 where it can take none now, as while connecting. Of
;; 0 bytes it says whether the connection is made: 1, or 0 while it is
;; being made, so that a module trying several addresses at once knows
;; which connected with no byte sent to any.
(host-func (net-send [h i32] [at (@ u8)] [bytes i32]) -> i32
  "net" "send")

;; Writes up to `room` bytes that have come at `at`, and returns how
;; many: 0 where none have yet.
(host-func (net-receive [h i32] [at (@ u8)] [room i32]) -> i32
  "net" "receive")

;; Ends a connection, or a lookup, and gives its handle back.
(host-func (net-close [h i32]) "net" "close")

;; Sleeps until some handle may have news, or `ms` have gone, and
;; returns 1 or 0. A host with a screen, and a browser, return at once:
;; a frame is never held up by the network.
(host-func (net-wait [ms i32]) -> i32 "net" "wait")
```

What the numbers mean, the same for all seven:

- **A handle** is 1 or more. 0 is a host that has no network, as any
  host returns of a function it has none of; -1 one that couldn't now
  (too many open, a kind it has not).
- **What `net-send` and `net-receive` return** below 0: -1 is the end,
  in order (the other side closed, or a lookup's answer is all read);
  -2 refused (nothing listens there); -3 unreachable; -4 timed out (by
  the system's own clock: schwa keeps a shorter one); -5 reset; -6 no
  such name; -7 any other failure. Once one is said, it is said again
  until the handle is closed.
- **No call waits but `net-wait`.** A lookup and a connection are begun
  and go on in the host; bytes are taken as the system has room, and
  given as they have come.
- **A host holds no more than it must.** What has come waits in the
  system, or in the host where the system hands it on unasked
  (JavaScript): there a host stops reading a connection that holds a
  megabyte nobody has taken, until it is taken.

What is schwa's, and no host's: which of a name's addresses to try,
in what order and for how long; what to do when one fails; every time
limit; TLS, certificates and trust; HTTP; redirects; proxies, if any
come. A host does; schwa decides.

How each host does them (lines are guesses, to be counted when built):

- **The hosts in C** (`host/c/net.h`, which `window.c` and `program.c`
  both take, as they take `folder.h`): sockets that never block, a
  connection known made by `poll` and `SO_ERROR`; a lookup by
  `getaddrinfo` in a thread of its own, which writes its answer under a
  lock; `poll` for `net-wait`; `getentropy`, 256 bytes a call. The
  ahead-of-time builds have the same table, and so the same. Some 250
  lines.
- **JavaScript in the module's thread** (`host/js/ggg-net.js`): under
  Node, `node:net`, `dns.lookup` with every address, and
  `crypto.getRandomValues`; what comes is queued, and `net-wait` is
  at once. `ggg.js` gives it to a page and to the window under Node,
  `ggg-app.js` to an app in a thread of its own. Some 150 lines.
- **Node with no screen** (`host/node/node-net.mjs`): `tools/run.mjs`
  and `tools/test.mjs` call `main` and the tests through, never
  letting Node's own loop turn, so the connections are in a worker,
  which runs the same `ggg-net.js`; each call is a message to it and
  a wait on a word of a shared memory for the answer, and `net-wait`
  is a real sleep. The worker is made at a module's first call of the
  group. Some 100 lines.
- **A browser**: no sockets, so `net-lookup` and `net-open` return 0;
  `host-random` is `crypto.getRandomValues`; and what decision 1 says,
  `net-fetch`: the request's first line and the app's own fields,
  written as HTTP/1.1 has them, and its body, which the browser's
  `fetch` is given as a method, `Headers` and a body. ggg's own fields
  are left to the browser, which writes its own: a page that sent a
  `User-Agent` would have a site asked first (CORS) for every `GET`.

## The layers

```
 an app, a program
  download   ggg/net/download   45   a URL: redirects, what is seen
  http       ggg/net/http       40   a request and its response, bodies
  tls        ggg/net/tls        35   a stream over a stream
  x509       ggg/net/x509       33   certificates, chains, the store
  crypto     ggg/crypto/*       30   hashes, ciphers, keys, signatures
  tcp        ggg/net/tcp        30   a stream over a connection, by name
  stream     ggg/net/stream     30   bytes both ways, and the turn
  url        ggg/net/url        30   a URL's parts
 the host    ggg/host           10   host-random, net-*
```

`ggg/crypto/` has no network and no clock in it: what it does is of
the bytes it is given, and a game may take a hash from it alone.

### Streams, the one idea

Every layer that carries bytes is a **stream**: bytes come up out of
it, for the layer above to read, and go down into it, from the layer
above. A stream has a kind, which is a function of its own, the
**turn**: it moves what it can, both ways, between its own two queues
and whatever it is carried on, and says how it stands.

```scheme
(signature (stream-turn [s (@ stream)]) -> i32)

(layout stream
  [turn i32]                    ; (function stream-turn ...) of its kind
  [below (@? stream)]           ; what it is carried on; none: the host
  [state i32]                   ; opening, open, ended, failed
  [why (@? str)]                ; what failed, in words
  [got (vec u8)]                ; come up: for the layer above to take
  [put (vec u8)]                ; to go down: put by the layer above
  [done i32])                   ; the layer above will put no more

(layout tcp (sub stream) [handle i32] ...)   ; ggg/net/tcp
(layout tls (sub stream) ...)                ; ggg/net/tls
```

- A **TCP stream** is opened by name and port: it looks the name up,
  tries the addresses in turn (an IPv6 one first, an IPv4 one 250 ms
  later if the first has not connected, as browsers do), and its turn
  is `net-send` of what was put and `net-receive` into what came.
- A **TLS stream** is opened over any stream and a server's name: its
  turn turns the stream below, reads records out of what came up from
  it, and writes records into what goes down; what comes up out of it
  is what the server sent, deciphered.
- **HTTP reads and writes a stream**, any stream: it does not know
  whether TLS is under it, or what is under that.
- **`net-turn!`** turns every stream that is open, from the top down,
  and `net-wait-turn!` does so and then, if nothing moved, sleeps in
  `net-wait`; `download-wait!` is that until the download is over. An
  app calls `net-turn!` once a frame, as it calls `clips-feed!` for
  clips: a stream is moved in no other way, and nothing runs behind
  the app's back.

Nothing in a layer waits: a turn takes what has come, does what it can
with it, and returns. So a handshake goes a step a frame as its bytes
come, and the frame is never held up for the network, only for the
arithmetic of a step (What it costs).

So a protocol that comes later is a stream, or something that reads
and writes one, and the host is not changed for it:

- **WebSocket**: an HTTP request that asks to upgrade, then frames,
  over the same TLS stream.
- **Mail with STARTTLS**: lines over a TCP stream, then a TLS stream
  opened over that one.
- **A proxy** (HTTP's `CONNECT`, SOCKS): a stream whose turn speaks to
  the proxy, under the TLS stream.
- **HTTP/2**: frames over the TLS stream, chosen by ALPN.
- **Names asked over HTTPS** (DoH): an HTTP request.
- **A game's own protocol**: its messages over a TCP stream.
- **QUIC and HTTP/3**, a game's datagrams, names asked of a server
  ourselves: datagrams, which `net-open` has the number for. That is
  the one change of a host's that is foreseen, done once, and no
  protocol after it needs another.

### Each layer

- **`url`**: a URL's scheme, host, port and path, and one URL read
  against another (RFC 3986), as a redirect's `Location` is.
- **`stream`** and **`tcp`**: above.
- **`crypto`**: the primitives (The algorithms), each a library:
  `sha256`, `sha512`, `hmac` (with HKDF), `chacha` (with Poly1305 and
  the two together), `aes` (with GHASH and GCM), `x25519`, `big` (big
  numbers modulo, by Montgomery), `rsa`, `ec` (P-256 and P-384).
- **`x509`**: DER read, certificates read, a chain built and checked
  against trusted certificates, a server's name matched; PEM read; the
  system's store found and read once (decision 2).
- **`tls`**: a TLS client as a stream (decision 3).
- **`http`**: a request written, a response read (its status, its
  headers, its body by its length, in chunks or to the end), over any
  stream (decision 4).
- **`download`**: a URL to bytes. It chooses the stream (TCP, then TLS
  for `https`), follows redirects, keeps the times and what is seen,
  and says failures in words. In a browser it goes by decision 1.

## The algorithms

Each from its standard, written in schwa from the text, with no code
of anyone else's. What each is for:

| What | For | Standard | Its time |
|---|---|---|---|
| SHA-256 | TLS, certificates | FIPS 180-4 | the same always |
| SHA-384, SHA-512 | TLS, certificates | FIPS 180-4 | the same always |
| HMAC, HKDF | TLS's keys | RFC 2104, 5869 | the same always |
| ChaCha20, Poly1305 | a cipher of TLS | RFC 8439 | constant |
| AES-128, AES-256 | a cipher of TLS | FIPS 197 | constant |
| GHASH, GCM | the same | SP 800-38D | constant |
| X25519 | the key exchange | RFC 7748 | constant |
| P-256, the exchange | when a server asks | SEC 1 | constant |
| big numbers, modulo | RSA, P-256, P-384 | Montgomery | constant, of secrets |
| RSA, PKCS #1 v1.5, PSS | signatures, checked | RFC 8017 | public |
| ECDSA, P-256 and P-384 | signatures, checked | FIPS 186-5 | public |
| DER, X.509 | certificates | X.690, RFC 5280 | public |

What the system's store asks for: of its 148 certificates here, 106
have RSA keys (65 of 4096 bits, 41 of 2048), 38 EC keys on P-384 and 4
on P-256. No other kind of key is in it, nor is one in the
certificates that the web's servers send today, as far as I know: no
Ed25519, no P-521, which are left out.

### Keeping secrets out of the time

Code that handles a secret takes the same time and touches the same
memory whatever the secret is: the ciphers, GHASH and Poly1305 of the
key and of what is deciphered, X25519 of its private key, the P-256
exchange, and the compare of a tag.

- No `if`, `br_if`, loop count or `select` on a secret, and no address
  that depends on one: a choice is made by masks, `(bit-xor b (bit-and
  (bit-xor a b) m))`, a where m has bits and b elsewhere, with the mask
  made by shifts. V8 makes a `select` of floats a jump
  (schwa-manual/fast-cpu.md), and an engine owes us nothing of the time
  of any of them: masks are what is left to it.
- **AES with no table**: an S-box read from memory at a secret's
  address is the classic leak. Four blocks at a time are bits laid side
  by side in eight `i64`s, and the S-box is a circuit of `bit-and` and
  `bit-xor` (as Boyar and Peralta found it). The same for its keys.
- **GHASH with no carry-less multiply**, which WebAssembly has none
  of: whole-number multiplies of a word whose bits are spread out with
  holes between them, so that no carry reaches the next bit that
  counts, and the holes masked away after.
- **Big numbers by 32-bit limbs**, a product of two in an `i64`:
  `a*b + c + d` of 32-bit numbers fits in 64 bits. Montgomery's
  multiply, its last subtraction by a mask.
- **X25519** by its ladder: ten limbs of 25 and 26 bits, swapped by a
  mask at each of the 255 steps.
- Signatures that are checked, certificates, hashes and the key
  schedule's HMACs need none of it: what they work on is public, or
  their time is the same whatever the bytes are.

How it is checked: by reading each such function for the rules
above, and Open: a test that times them, of random secrets against
fixed ones, in the manner of dudect, is flaky on a machine that others
share, and I propose to leave it out.

### Certificates

- **Read strictly**: DER as X.690 has it, lengths of four bytes at
  most; a certificate of version 3; its outer and inner signature
  algorithms the same; an extension that is marked critical and is
  not known here fails the chain.
- **A chain** is built from the server's certificate up, by the issuer
  of each to the subject of another, among those the server sent and
  the trusted ones, trying another where one fails (a server may send
  a chain that leads to an expired root where a newer one is trusted),
  ten deep and thirty tries at most. Each link: the signature checked
  by the issuer's key; now within its dates (by `host-now`); the
  issuer allowed to vouch (`basicConstraints` says so, `keyUsage` lets
  it sign certificates, a path length kept to); `extKeyUsage`, where
  there is one, allows a server; `nameConstraints` kept to, of names,
  or the chain fails. A trusted certificate is its name and key: its
  own dates and signature are not looked at (RFC 5280, 6.1).
- **Signatures allowed**: RSA with SHA-256, -384 or -512, by PKCS #1
  v1.5, or by PSS; ECDSA on P-256 or P-384 with SHA-256 or -384. Not
  SHA-1. An RSA key of fewer than 2048 bits is refused.
- **The server's name** is matched to the names it is good for
  (`subjectAltName`), never to its common name (RFC 9525): a star only
  as the whole of the leftmost label, `*.example.org` for
  `a.example.org` and not for `example.org` or `a.b.example.org`; an
  address to an address. Names are compared without case, and of
  ASCII alone: a name in other letters must be given in its `xn--`
  form (What it does not do).
- **Not checked**: whether a certificate was revoked (neither OCSP nor
  lists), as curl and most programs don't; nor that it was logged in
  public.

### TLS 1.3

As RFC 8446 has it, a client:

- **ClientHello**: 32 random bytes and a session id of 32 more (the
  mode for boxes in the middle, D.4); the ciphers
  `TLS_CHACHA20_POLY1305_SHA256` (first: in software it is the faster
  and the simpler to keep constant), `TLS_AES_128_GCM_SHA256` and
  `TLS_AES_256_GCM_SHA384`; the server's name (SNI), unless it is an
  address; versions; groups `x25519` and `secp256r1`, with a key
  share of `x25519`; the signature schemes above; ALPN `http/1.1`.
- **A HelloRetryRequest** is met: a key share of the group it asks
  for, and its cookie sent back. P-256's exchange is there for that,
  since RFC 8446 says every client must have it; a server that takes
  `x25519` never asks.
- **The key schedule** of HKDF, the transcript hashed as it goes;
  `EncryptedExtensions`; `Certificate`, its chain checked as above;
  `CertificateVerify`, the server's key's signature over the
  transcript (RSA by PSS, or ECDSA); `Finished` checked, and ours sent.
  A `CertificateRequest` is answered with no certificate.
- **After**: records of 16 KB at most, deciphered in place; a
  `KeyUpdate` met (and answered, if it asks); a `NewSessionTicket`
  passed over; `close_notify` sent at the end and taken as the end.
  Every failure is said to the server too, by the alert that says it.
- **Not done**: resuming a session, early data, a client's own
  certificate.

TLS 1.2, if it is wanted (decision 3), only as it is safe: the key
exchanged by ECDHE (X25519, P-256), signed by RSA or ECDSA, the same
three ciphers, the extended master secret (RFC 7627) required, and no
renegotiation. (Built so, with P-384 among the groups too: a server of
1.2 takes an ECDSA certificate only on a curve that the client names
as a group, RFC 8422 5.1.)

### HTTP/1.1

- **The request**: `GET` (decision 4), or the app's own method, the
  path and query, `Host`, `User-Agent: ggg` and `Accept: */*` where
  the app's fields have none, `Accept-Encoding: identity`, `Connection:
  close`, the app's fields as it gave them, and `Content-Length` of a
  body, or of none but to `GET` and `HEAD`.
- **The response** (RFC 9112): the status line, headers of 64 KB at
  most, a `1xx` passed over. The body by RFC 9112 6.3: none to `HEAD`,
  `204` and `304`; in chunks where `Transfer-Encoding` ends in
  `chunked`, its trailers read and passed over; by `Content-Length`,
  two that differ refused; else to the connection's end, which TLS
  must say was in order (`close_notify`) or the body is said to be
  maybe cut short.
- **Redirects**: `301`, `302`, `303`, `307` and `308`, ten at most,
  `Location` read against the URL that sent it. `303`, and `301` and
  `302` of a `POST`, ask with `GET`, with no body and no fields of
  `Content-`; the rest ask again as they were asked, the body too
  (RFC 9110 15.4). The app's fields go to the same site alone, by
  scheme, name and port. I propose that an `https` URL sending it to an
  `http` one is refused, said as such.
- **Times** (I propose): a name 10 s, a connection 10 s an address,
  the handshake 10 s, then 30 s with nothing come at any point of
  the response.

### URLs

`http` and `https`; a host by name, as an IPv4 address, or as IPv6 in
brackets; a port, 80 and 443 if none; the path and query, a space and
any byte past ASCII written as `%XX` as browsers do; a fragment
dropped. A name is made lower case. A user and password in a URL are
refused.

## What it costs

In bytes of a module, guessed from how much schwa writes for a line of
the like (a line of `ggg/decimal.schwa` is some 10 bytes); each will
be measured as it is built, and this table kept:

| Layer | Bytes |
|---|---|
| host calls, streams, TCP | 1.6 KB |
| url | 1.2 KB |
| http | 3.0 KB |
| download | 1.5 KB |
| SHA-256; SHA-384 and -512 | 1.2 KB; 1.8 KB |
| HMAC, HKDF | 0.6 KB |
| ChaCha20, Poly1305, their AEAD | 2.0 KB |
| AES, GHASH, GCM | 4.0 KB |
| X25519 | 1.5 KB |
| big numbers | 1.5 KB |
| RSA | 1.0 KB |
| P-256, P-384 (checks and the exchange) | 3.5 KB |
| DER, X.509, PEM, the store | 5.5 KB |
| TLS 1.3 | 7.0 KB |
| the failures, in words | 2.5 KB |
| **an app that downloads** | **about 38 KB** |
| TLS 1.2 besides (decision 3) | 4.0 KB |
| streams and HTTP alone, no TLS | about 7 KB |

Fireflies is 46 KB, for a scale. A module that imports none of it
pays nothing; one that imports `(ggg net download)` pays all of it,
since a URL is not known as the module is built.

The hosts: some 250 lines of C, shared by every host in C; some 250 of
JavaScript.

Memory: a connection's records, 17 KB each way; while securing, the
handshake's messages, to 64 KB, given back after; the body as it
comes. The system's store, read once in a module: 222 KB of text,
kept as 158 KB of certificates (the text given back), a few
milliseconds to read.

Time (guesses, to be measured): a handshake's arithmetic, X25519 and
a chain of three checked with the server's signature, 3 to 15 ms in
V8: the frame that it is done in is that much longer, once a
download. The body's deciphering: ChaCha20-Poly1305 some 150 MB a
second, AES-GCM by bits some 40 (four blocks at once by vectors is
Open, for later).

## How it is tested

The suite never touches the internet.

- **Each primitive by its standard's examples**, in a module of tests
  (`tests/crypto.schwa`): the examples of FIPS 180-4, RFC 4231 (HMAC),
  RFC 5869 (HKDF), RFC 8439 (ChaCha20, Poly1305, the AEAD), FIPS 197
  and the GCM paper's cases, RFC 7748 (X25519, with its thousand
  turns), RFC 6979's keys and signatures on P-256 and P-384.
- **Each primitive against Node's** (`tests/crypto.mjs`):
  thousands of random inputs of random lengths, to every hash, HMAC,
  HKDF and cipher, each way, and to X25519; signatures made by
  `node:crypto` with keys it makes (RSA of 2048, 3072 and 4096 bits,
  both paddings; ECDSA on both curves) checked, and each with a bit
  changed refused. The examples above are typed in from the
  standards, and Node checks each too, so a mistake of typing is
  found.
- **Certificates**: chains made by `openssl` as the test runs, in
  `out/net/`: good ones, of RSA and of EC, through one and two
  intermediates; and each fault said above, expired, not yet valid,
  another name, a star too wide, signed by no one trusted, a CA that
  may not vouch, a path too long, an unknown critical extension, a
  bad signature. Each must be said in its words.
- **TLS and HTTP against local servers** (`tests/net.mjs`), `node:tls`
  and `node:https` with those certificates, at 127.0.0.1: each cipher
  forced in turn, a HelloRetryRequest forced, a key update, records
  of one byte at a time, a body of 10 MB; the key schedule held to
  the server's own key log (`keylog`), secret for secret; a server of
  TLS 1.2 only; bodies by length, in chunks and to the end; redirects,
  relative, too many, to `http`; a server that stops in the middle;
  one that never answers; a request of the app's own, to the byte, its
  body echoed, asked again by each redirect as HTTP has it, and what
  is wrong with one refused. The client is the program
  `tests/get.schwa`, run by `tools/run.mjs` in a process of its own,
  and by the binary with no engine; the window hosts run the demo
  with `--hidden --mute` for a download from the same server.
- **Every host's seven functions** by a program that looks up
  `localhost` and sends and reads bytes of an echo server, and by
  what each says of a port where nothing listens.
- All of it in `tests/programs.sh`.

## The order of work

Each a commit that the suite passes.

1. **The host calls**, on every host: `host-random`, `net-lookup`,
   `net-open`, `net-send`, `net-receive`, `net-close`, `net-wait`;
   `ggg/net/stream` and `ggg/net/tcp`; the echo test.
2. **`url`, `http` and `download`, over plain `http`**, against a local
   `node:http`: lengths, chunks, ends, redirects, the times. The layers
   are then all there, but TLS.
3. **The hashes, HMAC and HKDF; the ciphers; X25519**, each with its
   tests.
4. **Big numbers, RSA, ECDSA, P-256's exchange**, with theirs.
5. **DER, X.509, PEM and the store**, with the chains made by
   `openssl`.
6. **TLS 1.3** as a stream, against `node:tls`.
7. **`https` in the download; the demo**; `schwa-manual/network.md`,
   `host/README.md` (What a host does), `README.md` (the layers, the
   demo). Measured: each layer's bytes, a handshake's time, the ciphers'
   speed; this file's tables made true.
8. **TLS 1.2**, if decision 3 asks for it.
9. **One real download** from the internet, by the demo and by the
   program, when you say so; and the browser's way (decision 1)
   tried in a browser.
10. **A request of the app's own**, a method, fields and a body, when
    an app asks (decision 4).

**The demo**, `apps/fetch.schwa`, a test made by hand: it shows a
check at a time, what to do and what is then to be seen. A server of
the tree's own is run beside it (`node tools/serve-tls.mjs`, with the
tests' certificates, which the demo trusts) for checks that need no
internet: a download whose chain, cipher, headers and size are said
on the screen beforehand; a body in chunks, its size not known till
the end; three redirects; another name; an expired certificate. Then
a field to type any URL into, for the internet, when you choose. Its
progress, headers, chain and times are drawn by the widget kit.

## What is built

Kept as each ring lands; where it differs from the design above, it is
said here.

- **1. The host calls**, on every host: `host-random` and the group
  "net" in `host/c/net.h` (the hosts in C, `window.c` and `program.c`),
  `host/js/ggg-net.js` (a page, the window under Node, an app's own
  thread) and `host/node/node-net.mjs` (Node with no screen, by a
  worker). `net-send` of 0 bytes says whether a connection is made: 1,
  or 0 while it is being made, so that addresses tried side by side
  are known connected with no byte sent. A thread of a module has no
  network on any host. `./build program FILE` makes any program of
  the command line a binary with no engine, as `schwac-native` is
  made. `ggg/net/stream` and `ggg/net/tcp`: a name's lookup has 10
  seconds, as a connection has. `tests/echo.schwa` and
  `tests/net.mjs`.
- **2. `url`, `http`, `download`**, over plain `http`. The download is
  a stream itself, whose bytes are the body, and its step is
  `(download.step d)` (a stream's `state` is the stream's): the
  stream's turn moves the response, follows redirects and keeps when
  each step began. A download is done whatever the status is, as curl
  is. `tests/urls.schwa` (RFC 3986's examples, RFC 5952's addresses),
  `tests/get.schwa` and `tests/http.mjs`, by Node and with no engine.
  `https` failed, "https is not read here yet", until ring 6.
- **3. Hashes, HMAC and HKDF, the ciphers, X25519**, in `ggg/crypto`:
  `sha256`, `sha512` (and 384), `hash` (the three behind one record),
  `hmac` (and HKDF), `chacha` (ChaCha20, Poly1305 and the two
  together), `aes` (AES-128 and -256, GHASH, GCM) and `x25519`, on
  `bytes` (big-endian words, a compare of secrets, wiping).
  `tests/crypto.schwa` and `tests/crypto.mjs`: the examples of FIPS
  180-4, RFC 4231, 5869, 8439 and 7748 (with its iterations, to 1000),
  FIPS 197 and the GCM paper's cases, typed from the texts, and
  node:crypto's answers of inputs drawn by chance at every length near
  a block's edges; a tag with any one bit changed refused, and nothing
  deciphered then. Of X25519, the points that give a secret of 0 are
  left to TLS to refuse, as RFC 7748 6.1 asks of it.
- **4. Big numbers, RSA, ECDSA, P-256's exchange**: `big` (Montgomery's
  products by words of 32 bits, of any odd modulus to 8192 bits), `rsa`
  (PKCS #1 v1.5 and PSS, checked; a key of fewer than 2048 bits, or an
  e of more than 64, refused) and `ec` (P-256 and P-384, by Renes,
  Costello and Batina's complete sums: ECDSA checked, a public key and
  a shared secret). Held to BigInt's powers modulo odd numbers of 1 to
  1024 bytes, and to node:crypto's keys of 2048, 2049, 2056, 3072 and
  4096 bits, its signatures, its public keys and its secrets, with
  every change that should be refused refused: a bit of a signature or
  a digest, a key's n as the signature, PSS for PKCS #1, r of 0, s of
  n, points off the curve, of p, cut short or compressed.
- **5. DER, X.509, PEM, the store**: `ggg/net/der` (DER's elements,
  PEM's certificates, the two kinds of time, a date written) and
  `ggg/net/x509` (a certificate read, a server's name matched, a chain
  searched and checked, the store). Where it differs from the design:
  ECDSA with SHA-512 is taken too, as RSA's is; of `nameConstraints`,
  the names and the addresses are kept to, and the other kinds of name
  (mail, URIs, directory names) let be, as they name no server; the
  extensions of keys' identifiers, policies, revocation and the like
  are known and nothing done with them, so that one marked critical
  does not fail the chain. A failure is said in words, as "the
  certificate for localhost ran out on 2025-01-01", and a chain that
  holds by its names, "Leaf 1 < Inter 1 < Root A". `tests/certs.schwa`
  and `tests/certs.mjs`: chains made by `openssl` for each rule, with
  RSA, PSS and both curves, every failure's message; a chain that
  leads to a root that ran out where a newer one is trusted; 400
  certificates cut short or with a byte changed, each to be refused
  with no trap and no hang; dates against JavaScript's; the system's
  store read, every certificate of it.
- **6. TLS 1.3, and `https`**: `ggg/net/tls`, a stream over a stream,
  and the download over it for `https`, by the system's store and ALPN
  `http/1.1`; the step `securing` while its handshake goes on. HTTP
  reads what has come before it looks at how the stream below stands,
  so that a body that came whole is whole though the connection failed
  after it. Where it differs from the design: the alert
  `protocol_version` to the hello is said as a server of TLS 1.2 is;
  no `psk_key_exchange_modes` is sent, so that a server has no tickets
  to send; and the key schedule is held to Node's and OpenSSL's by
  every handshake finishing, Finished checked both ways and every
  record opened, not to a key log secret by secret, which would cost
  the client a way to write its secrets out. `tests/tls.mjs`, against
  `node:https` and `node:tls` and run by `tests/programs.sh`, by Node
  and with no engine: each cipher forced; RSA by PSS, ECDSA on P-256
  and on P-384; a chain through an intermediate; by an address; a
  HelloRetryRequest (a server of P-256 alone); a CertificateRequest;
  the server's bytes a byte at a time; 10 MB; a body to the end, ended
  by close_notify, and with close_notify taken away on the way; a
  KeyUpdate that asks for ours, by `openssl s_server`; and each failure
  in its words: another name, a certificate that ran out, nothing
  trusted, TLS 1.2 alone, no TLS, an alert, a handshake not finished in
  10 seconds, an https page that sends it to http.
- **7. The demo**, `apps/fetch.schwa` (117 KB, the widget kit in it),
  in the demos' list; `tools/serve-tls.mjs` its servers, on 8443 (a
  chain of three, P-256 under P-384 under RSA: /hello, /chunks,
  /redirect/3, /big), 8444 (other.test), 8445 (ran out) and 8080
  (plain), each answer readable by a page of another origin, as the
  browser's fetch needs. Ten checks, each with what to do and what is
  then seen; 1 to 7 are the servers' downloads, 9 a URL of the
  internet, only if you choose. Where it differs: the body shows its
  last lines, which show a body in chunks as it comes; the chain is
  marked trusted only once the handshake took it (`tls-trusted?`),
  and is otherwise the path as far as it was checked; a cipher is
  named only once the server chose one. Looked at by the host in C
  (`--hidden --mute --shot`), every check, and by headless Chromium
  (`tools/shot.mjs`, `--ignore-certificate-errors` of that throwaway
  browser for the tree's root): the browser's fetch over http and
  https, its fields, x-ggg among them, read. Found by it: a body of
  long lines cost 10 ms a frame to lay out, and now a row is 160 bytes
  at most (2 ms); 10 MB over TLS come in 160 ms, reading included.
- **8. TLS 1.2**, in `ggg/net/tls` beside 1.3, which it shares its
  ciphers, records' reading and the chain's check with: ECDHE of
  X25519, P-256 or P-384, signed by RSA (PKCS #1 or PSS) or ECDSA, by
  the three AEADs alone (six suites); the PRF of HMAC; the extended
  master secret required (a server without is refused, "the server's
  TLS 1.2 has no extended master secret (RFC 7627)"); a server of 1.3
  that says in its random that it was made to speak 1.2 refused ("the
  server speaks TLS 1.3, and was made to speak 1.2 on the way");
  HelloRequest passed over, so no renegotiation. Where it differs from
  the design: P-384 is a group as well, in both versions, since a
  server of 1.2 takes an ECDSA certificate only on a curve that the
  client names as a group (RFC 8422 5.1), and a HelloRetryRequest may
  then ask for it; `(tls.version t)`, `tls-suite-name` and
  `tls-group-name` say what was agreed. The server's empty server_name
  in a hello of 1.2, that it used the name, is taken. Measured: 4.0 KB
  more (TLS 13.6 KB), 0.5 KB of it text; a handshake of 1.2 takes
  what one of 1.3 does (2.4 to 3.2 ms with RSA, against 2.3 to 3.4,
  measured side by side), and P-384's exchange some 11 ms, its two
  multiplications on the bigger curve. `tests/tls.mjs` has 14 checks
  more, by Node and with no engine: the six suites, PKCS #1, the
  shares of P-256 and P-384 (and a HelloRetryRequest for P-384), 10
  MB, a byte at a time with a CertificateRequest, and the three
  failures, the third a server of 1.1 alone. Fetch has a check of 1.2,
  and `tools/serve-tls.mjs` a server of it on 8446.
- **9. One real download**, with your yes, on 2026-12-19. The program
  (`tests/get.schwa`), by Node and with no engine, downloaded nine
  sites, each by TLS 1.3 and x25519, ChaCha20 chosen by every one as
  the first offered: example.org (a chain of four, Cloudflare's to
  SSL.com's root), www.wikipedia.org and wikipedia.org (a redirect),
  http://github.com (to https), www.google.com, www.apple.com (RSA, to
  DigiCert's root), letsencrypt.org, www.debian.org (RSA, to ISRG Root
  X1) and www.kernel.org: bodies of 577 bytes to 533 KB, by length
  and by chunks, in 50 to 350 ms each, as many bytes by both but
  Google's, whose page is made anew. Copies of the client changed
  outside the tree had the same servers choose the rest, each done:
  AES-128-GCM and AES-256-GCM in 1.3; 1.2 alone, the sentinel not
  checked, with ECDSA and RSA, each AEAD, and each group (Wikipedia
  chooses P-384 itself); a first share of P-256 or P-384 in 1.3, which
  five took and example.org and Google answered with a
  HelloRetryRequest for x25519. badssl.com's servers speak 1.2 without
  the extended master secret, and are refused at the hello, as
  decision 3 has it, so their faults of certificates are not reached;
  1.0 alone, RSA's exchange alone and DHE alone end in the server's
  alert handshake_failure. The demo, by the host in C, downloaded
  example.org typed into it, its chain with the root marked trusted.
  In a browser (headless Chromium, by `tools/shot.mjs`), example.org
  is refused by CORS; api.github.com/zen, which any page may read,
  failed, "the server ended the connection while it was sending the
  body": the browser hands a page a body inflated and the length of
  the gzip, and shows a page of another site Content-Encoding only if
  the site exposes it, which GitHub does not. So `host/js/ggg-net.js`
  now says no length of another site's response, whose body then runs
  to its end; `tools/serve-tls.mjs` gzips /hello where it is asked so,
  and exposes x-ggg alone, as a site does, and Fetch's check 1 in a
  browser goes that way (it failed so before). The browser's failure
  says why it most often is ("the site lets no page of another site
  read it (CORS)"), and Fetch draws a failure in as many lines as it
  takes (`label-danger`, a style more of `ggg/ui`). Found on the way:
  serve-tls's /big had bytes past its line 94,000 that were not
  letters, a remainder of a number below 0.
- **10. A request of the app's own**, 2026-12-19, as one that an app
  sends to a service (a POST of JSON, say, with a key in a field of
  its head): `request-new`, `request-field!`, `(request.body r)` and
  `download-send` in `ggg/net/http` and `ggg/net/download`, as What an
  app can do has it. The head is written by `http-request-head!`, for a
  connection of schwa's with ggg's fields and for a browser with the
  app's alone; `net-fetch` takes the head and the body (What a host
  does), the program in C's stub too. `tests/get.schwa` takes a method,
  a file of the body and fields after its other arguments, and
  `tests/http.mjs` checks, by Node and with no engine: three requests
  to the byte as a raw server takes them (a POST of JSON and a key; a
  GET whose Accept and User-Agent are the app's; a PUT of no body, with
  `Content-Length: 0`); 5 MB sent and echoed; a 303 and a 302 of a
  POST asked again by GET, with no body and no Content-Type, a 302 of a
  PUT and a 307 asked again as they were, and a 307 to another port
  with none of the app's fields; and the five refusals, each in its
  words. `tests/tls.mjs` sends 10 MB by a POST, echoed, by 1.3 and by
  1.2. Fetch has a check 9, a POST of JSON with a field `x-ggg-key`
  that `tools/serve-tls.mjs` says back at `/echo`, letting a browser's
  question first (`OPTIONS`) through: done by the host in C, by our TLS
  1.3, and in headless Chromium, which asked the server first and was
  given the method, the two fields and 16 bytes, and for a `GET` no
  field at all. What a request does in a download, it carries as
  function values that `request-new` sets, as a stream carries its turn
  (its fields and Content-Length written, its redirect's rules, its
  ending), and what the head needs of it are numbers worked out as it
  is made, its method's kind and whether the app gave User-Agent or
  Accept: so a program that only GETs has none of its code. Written
  first as calls of the request, which such a program had all of, it
  was 1.37 KB larger (66,474 bytes, from 65,108); so 0.42 KB (65,524):
  the head written by a function of its own, for a browser too, 142
  bytes; the browser given the head and the body 99; the three calls
  through the request 72; names 67. One that asks by a request of its
  own is 2.2 KB more: the request made and checked 0.7 KB, its fields
  and its redirect's rules 0.5, 0.6 KB of text, the refusals in words
  most of it, and 0.1 of names.

Measured, of a program that does the least with each (`out/probe`,
not in the tree), against one of `(ggg text)` alone:

| Layers | Guessed | Measured |
|---|---|---|
| host calls, streams, TCP | 1.6 KB | 5.7 KB |
| url | 1.2 KB | 3.4 KB |
| http | 3.0 KB | 4.9 KB |
| download | 1.5 KB | 1.8 KB |
| SHA-256; SHA-384 and -512 | 1.2 KB; 1.8 KB | 1.5 KB; 2.3 KB |
| HMAC, HKDF | 0.6 KB | 0.9 KB |
| ChaCha20, Poly1305, their AEAD | 2.0 KB | 3.5 KB |
| AES, GHASH, GCM | 4.0 KB | 6.1 KB |
| X25519 | 1.5 KB | 2.5 KB |
| big numbers | 1.5 KB | 2.1 KB |
| RSA | 1.0 KB | 1.6 KB |
| P-256, P-384 (checks and the exchange) | 3.5 KB | 3.7 KB |
| DER, X.509, PEM, the store | 5.5 KB | 10.0 KB |
| TLS 1.3 | 7.0 KB | 9.6 KB |
| TLS 1.2 besides, and P-384's exchange | 4.0 KB | 4.0 KB |

TCP is the most over: reading and writing addresses is 1.3 KB of it,
and trying them side by side 1.1 KB; the guess counted neither. A
module's names of its functions, which the build keeps, are some 0.9
KB of the 5.7, and some 5% of each of the ciphers'. X.509 is the
other: of its 10 KB, DER and a certificate and its extensions read
are 3.1, the failures said in words 1.3 of code and 1 of text, the
dates (read in two forms and written) 0.9, the names and addresses
matched 1.0, PEM and the store 0.7, the chain's search 0.6, the
signatures' forms 0.4.

How fast, in Node 26 on this machine, of 512 KB: SHA-256 320 MB a
second, SHA-384 550; ChaCha20-Poly1305 670; AES-128-GCM 120 and
AES-256-GCM 95, of which GHASH alone is 560; X25519 0.3 ms. The
guesses were 150 MB a second for ChaCha20-Poly1305 and 40 for AES-GCM:
each is faster than a gigabit's 120 MB a second, or as fast. An RSA
signature is checked in 0.22 ms, of 2048 to 4096 bits; an ECDSA
signature in 0.38 ms on P-256 and 1.2 on P-384; a public key of P-256
is made in 0.8 ms, by the same work at every bit (the guess for a whole
handshake's arithmetic was 3 to 15 ms: it is some 2 to 3). A chain
of three of RSA keys, read from PEM and checked, takes 0.8 ms, and a
leaf of P-256 under a root of P-384 1.9 ms; the system's store of 148
certificates is read in 1.3 ms. A handshake, from the connection made
to the request sent, with a server of Node's on this machine: 1.2 ms
of an RSA key and X25519, 2.4 ms of a chain of P-256 or of a
HelloRetryRequest for P-256, 3.2 ms of P-384. TLS 1.3 alone was 6.2 KB
of code and 2.5 KB of text: the failures in words, the alerts' names,
HKDF's labels. With 1.2 (ring 8) it is 13.6 KB, 0.5 KB more of it
text.

## What it does not do

None of these is needed for a download, and each can come later
without a change to any host but the one said:

- a server, a connection that is listened for (a host's call more);
- datagrams (the host's one change foreseen, above);
- HTTP/2 and HTTP/3; compression; a connection kept for another
  request; cookies, and passwords; a body sent as it is made, or from
  a file as it is read: a request's body is whole in memory;
  `multipart/form-data` written for the app, which writes it itself;
- proxies, and the system's word for one;
- resuming a TLS session, early data, a client's certificate, keys
  shared by ML-KEM against the computers that may come (X25519MLKEM768,
  which browsers now offer: SHA-3 and ML-KEM, some 5 KB);
- revocation, public logs of certificates;
- names in other letters than ASCII (IDNA's tables are large);
- a body written to a file as it comes: a file is written whole
  (`ggg/file`), so a body is whole in memory first, which a module's
  memory keeps under 4 GB;
- the network in a module's threads, or its sound side.

## What I want your word on

**1. The browser.** A page has no sockets: TLS in schwa can't run in
one, whatever the host does. Three ways:

- (a) **The browser's `fetch`, behind the same download.** One call
  more, the browser's alone: `(net-fetch url)`, a handle whose bytes
  are the response written as HTTP/1.1, which the same `http` reads.
  The browser secures it and follows its redirects; a page reads only
  its own site's files, and other sites' that allow it (CORS), which
  many don't; no chain is shown. Some 60 lines of JavaScript.
- (b) **No network in a browser**: `this host has no network`.
- (c) **A relay**: a server beside the page that carries a WebSocket's
  bytes to TCP, so that TLS in schwa runs in the page too, the relay
  seeing only what is enciphered. It needs that server, which GitHub
  Pages is not, and is a proxy for anyone who reaches it.

*I recommend (a)*: it is the only way a page of the demos downloads
anything, and an app is written once for both; (c) may come later,
for a page served by a machine of one's own.

**2. Trust.** Whose certificates vouch for a server:

- (a) **The system's store**, read by the file calls a host has
  already: `/etc/ssl/certs/ca-certificates.crt` (Debian, Ubuntu, Arch,
  Alpine), `/etc/pki/tls/certs/ca-bundle.crt` (Fedora, RHEL),
  `/etc/ssl/cert.pem` (a Mac, the BSDs), the first that is there, as
  Go looks. It changes as the system is updated, costs a module
  nothing, and no host is changed for it. A Mac's file is Apple's
  list, without what a user added to the Keychain. Windows has no
  such file, and no host yet.
- (b) **Mozilla's list, kept in the tree** and shipped beside the
  modules: the same on every host, but old unless it is fetched again
  (from the internet, with your yes, each time), and 160 KB.

*I recommend (a)*, with certificates an app adds of its own; (b) when
a host with no store comes (Windows, a phone).

**3. TLS versions.**

- (a) **1.3 first, then 1.2** as its own step of this work (8 above),
  limited to what is safe: ECDHE, the three ciphers, the extended
  master secret. Some 4 KB more. Many servers still speak 1.2 and no
  later; I have no count of them that I can check without the
  internet.
- (b) **1.3 only.** Smaller and simpler, and a server of 1.2 only is a
  failure that says so.
- (c) **Both from the start.**

*I recommend (a)*: a download that fails on a server that most
programs reach is a surprise, and 1.3 first keeps the first TLS small
and testable.

**4. What else is in scope.**

- *Methods*: `GET` and `HEAD` (no body to read), I recommend; `POST`
  and `PUT` with a body when an app asks.
- *Compression*: none, I recommend: the request says `identity`, and
  servers send the bytes as they are. Inflating (gzip) is some 3 KB, a
  library of its own that PNGs and ZIPs would want too, for when one
  does.
- *Keeping a connection*: none, I recommend: one connection a download,
  closed at its end.
- *Datagrams*: the number kept in `net-open`, and no host has them
  yet, I recommend.

**And one more yes:** may I download, once, the RFCs and FIPS papers
whose examples the tests use (RFC 4231, 5869, 7748, 8439, 8446, 8448,
6979; FIPS 180-4, 197; the GCM paper), from rfc-editor.org and
nist.gov, into `out/` and not into the tree? Without it the examples
are typed from memory and held to Node's answers, and RFC 8448's
traces, too long to type, are left out.
