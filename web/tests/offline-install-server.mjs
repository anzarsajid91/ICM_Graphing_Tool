// Acceptance fixture only. Observe browser-managed service worker reads at
// the HTTP boundary because page-level request events omit install fetches.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {extname,resolve} from 'node:path';

const MIME = new Map([
  ['.html','text/html'], ['.js','application/javascript'], ['.css','text/css'],
  ['.json','application/json'], ['.svg','image/svg+xml'], ['.png','image/png'],
  ['.wasm','application/wasm'], ['.woff2','font/woff2'],
]);

export async function offlineInstallServer(site, buildToken) {
  const manifest = JSON.parse(await readFile(resolve(site,'release-integrity.json'),'utf8'));
  assert.equal(manifest.commit,buildToken);
  const expected = Object.keys(manifest.files).filter(path =>
    path!=='offline-worker.js' && !Object.hasOwn(manifest.deployment_controls,path));
  const regular = new Set([...expected,'offline-worker.js','release-integrity.json']);
  const readPaths = new Set(expected);
  for(const path of regular)assert.match(path,/^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*$/);
  const scope = '/ICM_Graphing_Tool/';
  const installed = new Set(), violations = [];
  let watching = false;
  const server = createServer((request,response)=>{
    const url = new URL(request.url,'http://127.0.0.1');
    if(url.pathname==='/favicon.ico'&&!url.search&&request.method==='GET'){response.writeHead(404).end();return;}
    const path = url.pathname.slice(scope.length)||'index.html';
    if(!url.pathname.startsWith(scope)||!regular.has(path)||url.hash||request.method!=='GET'||
       request.headers['content-length']||request.headers['transfer-encoding']||
       (url.search&&url.search!=='?v='+buildToken)){
      violations.push('Unexpected request method, body, path or query');
      response.writeHead(400).end();
      return;
    }
    if(watching&&readPaths.has(path)&&!url.search&&!request.headers.referer&&!request.headers.cookie)
      installed.add(path);
    const stream=createReadStream(resolve(site,path));
    stream.once('open',()=>{
      response.writeHead(200,{'Content-Type':MIME.get(extname(path))||'application/octet-stream','Cache-Control':'no-store'});
      stream.pipe(response);
    });
    stream.once('error',()=>{
      violations.push('Fixed release resource unavailable');
      if(!response.headersSent)response.writeHead(404);
      response.end();
    });
  });
  await new Promise((success,fail)=>{
    server.once('error',fail);
    server.listen(0,'127.0.0.1',success);
  });
  return {
    base:'http://127.0.0.1:'+server.address().port+scope,
    observePreparation(){watching=true;},
    assertPrepared(){
      watching=false;
      assert.deepEqual([...installed].sort(),expected.sort(),'Every installed resource is observed as a fixed queryless, cookie- and referrer-free request');
      return installed.size;
    },
    assertClean(){assert.deepEqual(violations,[],'Unexpected requests reached the offline HTTP fixture');},
    async close(){
      server.closeAllConnections();
      await new Promise(success=>server.close(success));
    }
  };
}
