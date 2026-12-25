# The network

Downloads, streams and TLS. [NETWORK.md](../NETWORK.md) has the design
and the measured sizes. The first argument of `download-start`,
`download-send` and `request-new` says who gives the memory: `none` is
the heap ([memory.md](memory.md), which has texts too).

`ggg/net/` downloads, and `ggg/crypto/` is what TLS is made of, all in
schwa; a host gives only connections, names looked up, a sleep until
there is news, and random bytes (NETWORK.md, host/README.md). So a
protocol more is a library more, and no host's change.

```scheme
;; (import (ggg net download)            ; download-start and the rest
;;         (ggg net stream)              ; net-turn!, net-wait-turn!
;;         (ggg net http)                ; request-new, request-field!
;;         (ggg net tls))                ; tls.path
;; an app: started once, moved by net-turn! once a frame
(var d (@? download) none)
(set! d (download-start none "https://example.org/"))
(impl (app-frame [t f64]) (drop (net-turn!)))
;; then, in the drawing: (download.step d), (download.got d),
;; (download.size d) or -1, (download.status d), (download-body d),
;; (download-why d), (download.tls d) and its (tls.path t)

;; a program: (download-wait! d) sleeps in the host until it is done

;; a request of its own, which the download frees at its end
(let ([r (request-new none "POST")])
  (request-field! r "Content-Type" "application/json")
  (text-str! (request.body r) "{}")     ; its body, a text
  (set! d (download-send none "https://example.org/" r)))
```

- **Nothing waits.** A stream is turned, moves what it can both ways,
  and returns; `net-turn!` turns every stream that is watched. A
  program's `net-wait-turn!` and `download-wait!` sleep in the host
  between turns; an app's frame never does.
- **A protocol is a kind of stream** (`ggg/net/stream.schwa`): a layout
  `(sub stream)` with what it keeps, made by `stream-init!` with its
  turn and its ending, `(function my-turn)`, and the stream it is
  carried on. Its turn takes what came up from below (`stream-came`,
  `stream-take!`), gives what it makes of that to the layer above
  (`stream-give!`), takes what that layer put (`stream-going`,
  `stream-gone!`) and puts it below (`stream-put!`), turns the one
  below, and says `stream-opened!`, `stream-end!` or `stream-fail!` with
  a reason in words. TLS (`tls-open`, 1.3 or 1.2 as the server has) is
  such a stream over TCP, HTTP (`http-ask`) one over either. Read what
  came before looking at a failure below: the last bytes may have come
  with it.
- **A failure is said in words**, for a person: "the certificate for
  localhost ran out on 2025-06-01", "nothing listens at 127.0.0.1 port
  8443". Write the reason where it is known, with what it was about.
  A thing built of many calls, as a request is of its fields, keeps the
  first that was wrong (`request.why`), and what it is given to fails
  with it, unsent: no call of it needs checking.
- **What a program may never use, it carries as function values**: a
  function is in a module only where something calls it or takes its
  value, so a choice that some programs never make goes in a function
  that what makes the choice sets, as `request-new` sets a request's
  `(function request-writes written!)`, and the download calls it
  through the request. What is asked of it on every path is kept as
  numbers, worked out as it is made (`request.kind`), not asked by a
  call. A program that only GETs then has none of a request's code:
  0.42 KB where calls of it had cost 1.37 (NETWORK.md, ring 10).
- **Secrets** (`ggg/crypto/bytes.schwa`): a branch or an index of
  memory never depends on a secret; tags and MACs are compared by
  `same-secret?`, whose time is the length's alone; a key, a share, a
  traffic secret are `wipe!`d once done with, and so are a stream's
  keys at its ending. Big numbers are of words with every word worked
  on, whatever its value: the time of a private key's use is of its
  size alone.
- **Where a key and what it makes are in one buffer**: `hkdf-expand`
  keys its HMAC again for each block it writes, so its key and its
  output must not be the same bytes. TLS's "derive a secret from the
  last" goes through a buffer apart.
- **Reading DER** (`der-next`): a failure gives the end, not where it
  stopped, so that every walk over a cut or a changed certificate ends.
  A walk over what the server sent is fuzzed so (tests/certs.mjs, 400
  cut or changed).
- **Testing**, with no internet: each primitive is held to RFC
  vectors and to `node:crypto` with random inputs (tests/crypto.mjs);
  chains are made by `openssl` and checked (tests/certs.mjs);
  downloads go to Node's own servers of TLS and HTTP, made in the test
  with certificates of its own, and through a proxy that cuts or
  trickles (tests/tls.mjs, tests/http.mjs). By hand: `node
  tools/serve-tls.mjs` and the Fetch app's checks.
- **What it costs**, in bytes of a module, as measured (NETWORK.md
  has each): the crypto TLS needs 24 KB, X.509 with the store 10 KB,
  TLS 1.3 and 1.2 13.6 KB, and streams, TCP, URLs, HTTP and the
  download 16 KB: a program that downloads over https is 68 KB
  (tests/get.schwa). A handshake with an RSA chain takes 1.2 ms, with
  a P-256 one 2.4 ms; 10 MB came over TLS from this machine's own
  server in 160 ms.
