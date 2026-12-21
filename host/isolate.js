// host/isolate.js - a service worker that serves its site's own pages as
// isolated from other sites, which a page must be before it may share
// memory between threads. A server says so with two headers; where the
// server can't be told to, as GitHub Pages can't, this worker adds them
// to what the server sends. The page asks for it and loads again
// (web/index.html, web/desktop.html), and only an app that runs threads
// needs it. It reaches no further than the folder that it is in, and a
// thread's own file is its to answer too, so it is here, above both the
// pages and the threads' files (js/).

// The site's own files are asked of the server every time: it answers
// that one is as it was (304), or sends it as it is now. A browser that
// is not told how long a file stays as it is, as a plain server of files
// doesn't tell it, keeps one for a while unasked, in its cache and in
// the page's memory; so a page and the threads' files could be of two
// versions, after a change to some.
const ours = (request) =>
  new URL(request.url).origin === self.location.origin;
const fresh = (request) => {
  if (request.method !== 'GET' || request.cache !== 'default'
      || !ours(request)) {
    return request;
  }
  // a page's own request can't be made again with anything changed
  if (request.mode === 'navigate') {
    return new Request(request.url, {
      cache: 'no-cache', credentials: 'same-origin', redirect: 'manual',
    });
  }
  return new Request(request, { cache: 'no-cache' });
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const request = e.request;
  // a request that only a cache may answer isn't this worker's to make
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }
  e.respondWith(fetch(fresh(request)).then((response) => {
    // what came from another site, unread, is passed on as it is
    if (response.status === 0) return response;
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    if (ours(request)) headers.set('Cache-Control', 'no-cache');
    return new Response(response.body, {
      status: response.status, statusText: response.statusText, headers,
    });
  }));
});
