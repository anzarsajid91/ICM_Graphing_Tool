/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
'use strict';

const release = /* HYDRA_RELEASE */ null;
const scope = new URL(self.registration.scope);
const prefix = 'hydra-bench-assets-v1:' + scope.pathname + ':';
const cacheName = prefix + release.key;
const entries = new Map(Object.entries(release.files));
const localUrl = path => new URL(path, scope).href;
const digestHex = bytes => Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');

async function prepare() {
  // Verify every fetched response before placing it in this release cache.
  const cache = await caches.open(cacheName);
  const pending = Array.from(entries);
  async function next() {
    for (let entry = pending.shift(); entry; entry = pending.shift()) {
      const [path, hash] = entry;
      const url = localUrl(path);
      const response = await fetch(url, {
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      if (!response.ok || response.url !== url) throw new Error('Offline resource was unavailable.');
      const actual = digestHex(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()));
      if (actual !== hash) throw new Error('Offline resource did not match the release.');
      await cache.put(url, response);
    }
  }
  // Settle all writes before removing an incomplete candidate cache. The
  // incumbent release uses its own cache key and remains available.
  const results = await Promise.allSettled(Array.from({length: 4}, next));
  if (results.some(result => result.status === 'rejected')) {
    await caches.delete(cacheName);
    throw new Error('Offline preparation did not finish.');
  }
}

self.addEventListener('install', event => event.waitUntil(prepare()));
self.addEventListener('activate', event => {
  // Browser activation waits for clients of the preceding release to close.
  // This worker deliberately does not replace a worker already controlling them.
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)));
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'hydra-offline-release' && event.ports.length === 1) {
    event.waitUntil((async () => {
      const cache = await caches.open(cacheName);
      const paths = new Set((await cache.keys()).map(request => request.url));
      const complete = paths.size === entries.size && [...entries.keys()].every(path => paths.has(localUrl(path)));
      event.ports[0].postMessage({sha: release.sha, complete});
    })());
  }
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const relative = url.pathname.slice(scope.pathname.length);
  const path = relative || 'index.html';
  if (!entries.has(path)) return;
  // The controlling release is an immutable set. The browser updates the
  // worker script outside this handler and activates only after old tabs close.
  if (event.request.method !== 'GET' || event.request.headers.has('range') ||
      (url.search && url.search !== '?v=' + release.sha)) {
    event.respondWith(Response.error());
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(localUrl(path), {cacheName});
    if (!cached || !url.search) return cached || Response.error();
    // A cached response has its original URL. Construct a response without
    // that URL so versioned worker scripts keep their requested query string.
    const headers = new Headers(cached.headers);
    headers.delete('Content-Encoding');
    headers.delete('Content-Length');
    return new Response(cached.body, {status: cached.status, headers});
  })());
});
