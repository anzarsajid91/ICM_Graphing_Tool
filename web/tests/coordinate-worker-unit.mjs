/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../assets/network-coordinate-worker.js', import.meta.url), 'utf8');

async function scenario(scope, overrides = {}, prime = false) {
  class DedicatedWorkerGlobalScope {}
  class MessageEvent {
    constructor() {
      Object.assign(this, { isTrusted: true, origin: '', source: null, ports: [],
        data: { points: new Float64Array([1, 2]) } }, overrides);
    }
  }
  const self = scope === 'dedicated' ? new DedicatedWorkerGlobalScope() : {};
  self.location = { origin: 'https://example.test' };
  const sent = [];
  let networkCalls = 0;
  let handler;
  const context = vm.createContext({ self, DedicatedWorkerGlobalScope, MessageEvent, Float64Array,
    addEventListener(type, callback) { assert.equal(type, 'message'); handler = callback; },
    postMessage(message) { sent.push(message); },
    importScripts() { networkCalls++; }, fetch() { networkCalls++; throw new Error('unexpected fetch'); },
  });
  vm.runInContext(source, context);
  if (prime) vm.runInContext('conversion = Promise.resolve({ forward: ([x, y]) => [x + 10, y + 20] })', context);
  await handler(new MessageEvent());
  return { sent, networkCalls };
}

for (const [scope, event] of [
  ['window', {}], ['shared', {}], ['dedicated', { origin: 'https://foreign.test' }],
  ['dedicated', { isTrusted: false }], ['dedicated', { source: {} }],
  ['dedicated', { ports: [{}] }],
]) {
  const result = await scenario(scope, event);
  assert.equal(result.sent.length, 0, `rejected ${scope} message must not respond`);
  assert.equal(result.networkCalls, 0, `rejected ${scope} message must not load resources`);
}
for (const points of [null, [1, 2], new Float64Array(0), new Float64Array(3), new Float64Array(12002)]) {
  const result = await scenario('dedicated', { data: { points } });
  assert.equal(result.networkCalls, 0);
  assert.equal(result.sent.length, 1);
  assert.equal(result.sent[0].error, 'Invalid coordinate batch.');
}
for (const origin of ['', 'https://example.test']) {
  const result = await scenario('dedicated', { origin }, true);
  assert.equal(result.networkCalls, 0);
  assert.equal(result.sent.length, 1);
  assert.deepEqual(Array.from(result.sent[0].points), [11, 22]);
}
console.log('coordinate worker unit tests passed');
