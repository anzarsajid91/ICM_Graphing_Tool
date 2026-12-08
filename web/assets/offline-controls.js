/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(() => {
  'use strict';
  const action = document.getElementById('hbOfflinePrepare');
  const remove = document.getElementById('hbOfflineRemove');
  const status = document.getElementById('hbOfflineStatus');
  const build = document.querySelector('meta[name="icm-build-sha"]')?.content;
  if (!action || !remove || !status || !build) return;
  const scope = new URL('./', document.baseURI);
  const script = new URL('offline-worker.js', scope);
  const cachePrefix = 'hydra-bench-assets-v1:' + scope.pathname + ':';
  const preparing = 'Preparing the offline application. Keep this page open.';
  const failed = 'Offline preparation did not finish. Check your connection and available storage, then try again.';
  if (!('serviceWorker' in navigator)) {
    action.disabled = true;
    status.textContent = 'Offline setup requires a supported browser and a secure connection.';
    return;
  }
  const observed = new WeakSet();
  let observation = 0;
  let removing = false;
  function update(message, disabled) {
    action.disabled = disabled;
    status.textContent = message;
  }
  function releaseOf(worker) {
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const end = value => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(value);
      };
      const timeout = setTimeout(() => end(null), 3000);
      channel.port1.onmessage = event => end(event.data);
      try {
        worker.postMessage('hydra-offline-release', [channel.port2]);
      } catch {
        end(null);
      }
    });
  }
  async function inspect(registration, attempted = false) {
    if (removing) return;
    const sequence = ++observation;
    const active = registration?.active;
    const transition = registration?.installing || registration?.waiting ||
      (active?.state === 'activating' ? active : null);
    remove.hidden = active?.scriptURL !== script.href;
    remove.disabled = Boolean(transition);
    if (transition) {
      const updating = Boolean(active && registration.waiting);
      update(updating ? 'An offline update is ready. Save your work and close all Hydra Bench tabs before reopening.' : preparing, true);
      transition.addEventListener('statechange', () => void inspect(registration, true), {once: true});
      return;
    }
    if (active?.scriptURL === script.href) {
      const revision = await releaseOf(active);
      if (sequence !== observation) return;
      if (revision?.sha === build && revision.complete) {
        update('Offline copy prepared for this browser. Save your work, then reopen this same address to use it offline.', true);
        return;
      }
      if (revision?.sha && revision.sha !== build) {
        update('A different release is prepared. Close other Hydra Bench tabs and reload while online to finish updating.', false);
        return;
      }
      if (revision?.sha === build) {
        update('This browser no longer has the full offline copy. Remove it and prepare it again while online.', true);
        return;
      }
    }
    if (attempted) update(failed, false);
  }
  function observe(registration) {
    if (registration && !observed.has(registration)) {
      observed.add(registration);
      registration.addEventListener('updatefound', () => void inspect(registration, true));
    }
  }
  navigator.serviceWorker.getRegistration(scope.href).then(registration => {
    observe(registration);
    void inspect(registration);
  }, () => {});
  remove.addEventListener('click', async () => {
    removing = true;
    ++observation;
    update('Removing the offline application copy.', true);
    remove.disabled = true;
    try {
      const registration = await navigator.serviceWorker.getRegistration(scope.href);
      if (registration?.scope === scope.href && registration.active?.scriptURL === script.href) {
        await registration.unregister();
      }
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.filter(name => name.startsWith(cachePrefix)).map(name => caches.delete(name)));
      remove.hidden = true;
      update('Offline copy removed. Save your work and close all Hydra Bench tabs before reopening while online.', true);
    } catch {
      remove.disabled = false;
      removing = false;
      update('The offline copy could not be removed. Try again.', true);
    }
  });
  action.addEventListener('click', async () => {
    update(preparing, true);
    try {
      const registration = await navigator.serviceWorker.register(script, {scope: scope.href, updateViaCache: 'none'});
      observe(registration);
      void inspect(registration, true);
    } catch {
      update(failed, false);
    }
  });
})();
