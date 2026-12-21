/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

for (const file of ['fastpath-worker.js', 'analysis-worker.js']) {
  const script = await readFile(new URL('../assets/'+file, import.meta.url), 'utf8');
  for (const dedicated of [true, false]) {
    class DedicatedWorkerGlobalScope {}
    class MessageEvent {
      constructor(options) {
        Object.assign(this, { origin:'', isTrusted:true, source:null, ports:[], data:{type:'ping',id:1} }, options);
      }
    }
    let receive;
    const replies = [];
    const self = dedicated ? new DedicatedWorkerGlobalScope() : {};
    Object.assign(self, {
      location:new URL('https://example.test/assets/'+file),
      addEventListener(type, callback) { assert.equal(type,'message'); receive=callback; },
      postMessage(message) { replies.push(message.id); },
    });
    vm.runInNewContext(script, {self, DedicatedWorkerGlobalScope, MessageEvent, URL, importScripts() {}});
    for (const options of [{origin:'https://foreign.test'}, {isTrusted:false}, {source:{}}, {ports:[{}]}]) {
      receive(new MessageEvent(options));
    }
    receive({...new MessageEvent()});
    receive(new MessageEvent({data:{type:'ping',id:2}}));
    receive(new MessageEvent({origin:self.location.origin,data:{type:'ping',id:3}}));
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(replies,dedicated?[2,3]:[],file+' accepts only trusted owner-channel messages');
  }
  console.log(file+' channel checks passed');
}
