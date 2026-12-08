/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
'use strict';

// This template only replaces the worker in a separately reviewed rollback
// release. Wait for the incumbent release's controlled tabs to close.
self.addEventListener('activate', event => event.waitUntil((async () => {
  const scope = new URL(self.registration.scope);
  const namespace = 'hydra-bench-assets-v1:' + scope.pathname + ':';
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith(namespace)).map(key => caches.delete(key)));
  await self.registration.unregister();
})()));
