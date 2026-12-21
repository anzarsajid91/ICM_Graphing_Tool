const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium,firefox} = require('playwright');
const input = readFileSync('ostn15.gsb.gz').toString('base64');
const expectedDigest = 'bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2';
const size = 15240384;
async function check(engine) {
  const browser = await engine.launch({headless:true});
  try {
    const ctx = await browser.newContext({serviceWorkers:'block'});
    const testUrl = 'https://hydra-grid-test.invalid/';
    let requests = 0;
    await ctx.route('**/*', async route => {
      if (route.request().url() === testUrl && route.request().isNavigationRequest()) {
        await route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local grid controls</title>'});
        return;
      }
      requests++; await route.abort();
    });
    const page=await ctx.newPage();
    await page.goto(testUrl);
    await ctx.setOffline(true);
    const result = await page.evaluate(async ({input,size}) => {
      const bytes=Uint8Array.from(atob(input),char=>char.charCodeAt(0));
      async function expand(source,max) {
        const stream = new Blob([source]).stream().pipeThrough(new DecompressionStream('gzip'));
        const reader = stream.getReader();
        const dest = new Uint8Array(max);
        let offset = 0;
        try {
          while (true) {
            const {done,value} = await reader.read();
            if (done) break;
            if (offset + value.length > max) throw new RangeError('Unexpected grid size');
            dest.set(value,offset);
            offset += value.length;
          }
        } finally {
          await reader.cancel().catch(()=>{});
          reader.releaseLock();
        }
        if (offset !== max) throw new RangeError('Unexpected grid size');
        return dest;
      }
      const start=performance.now();
      const unpacked=await expand(bytes,size);
      const unpackMs=performance.now()-start;
      const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',unpacked)),b=>b.toString(16).padStart(2,'0')).join('');
      async function rejected(data,limit) {
        try { await expand(data,limit); return false; } catch { return true; }
      }
      return {bytes:unpacked.length,unpackMs,digest:hex,truncatedRejected:await rejected(bytes.slice(0,-28),size),capacityRejected:await rejected(bytes,size-1)};
    },{input,size});
    assert.equal(result.digest,expectedDigest);
    assert.equal(requests,0);
    assert.ok(result.truncatedRejected&&result.capacityRejected);
    return {engine:engine.name(),browser:browser.version(),requests,...result};
  } finally { await browser.close(); }
}
Promise.all([check(chromium),check(firefox)]).then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e);process.exitCode=1;});
