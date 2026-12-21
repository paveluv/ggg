// host/isolate.js - a service worker that serves its site's own pages as
// isolated from other sites, which a page must be before it may share
// memory between threads. A server says so with two headers; where the
// server can't be told to, as GitHub Pages can't, this worker adds them
// to what the server sends. The page asks for it and loads again
// (web/index.html, web/desktop.html), and only an app that runs threads
// needs it. It reaches no further than the folder that it is in, and a
// thread's own file is its to answer too, so it is here, above both the
// pages and the threads' files (js/).

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const request = e.request;
  // a request that only a cache may answer isn't this worker's to make
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }
  e.respondWith(fetch(request).then((response) => {
    // what came from another site, unread, is passed on as it is
    if (response.status === 0) return response;
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    return new Response(response.body, {
      status: response.status, statusText: response.statusText, headers,
    });
  }));
});
