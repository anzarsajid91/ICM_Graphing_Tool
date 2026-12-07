const assert = require('node:assert/strict');
const {readFileSync, writeFileSync} = require('node:fs');
const {chromium, firefox} = require('playwright');
const gridName = 'OSTN15_NTv2_OSGBtoETRS';
const grid = readFileSync(gridName+'.gsb').toString('base64');
function controls(name) {
  return Object.fromEntries(readFileSync('OSTN15_Test'+name+'.txt','utf8').trim().split(/\r?\n/).slice(1).map(line => {
    const [id,x,y] = line.split(',');
    return [id,[Number(x),Number(y)]];
  }));
}
const samples = {forwardIn:controls('Input_ETRStoOSGB'),forwardOut:controls('Output_ETRStoOSGB'),inverseIn:controls('Input_OSGBtoETRS'),inverseOut:controls('Output_OSGBtoETRS')};
async function check(engine) {
  const browser = await engine.launch({headless:true});
  try {
    const context = await browser.newContext({offline:true,serviceWorkers:'block'});
    const requests = [];
    await context.route('**/*',async route => {requests.push(route.request().url());await route.abort();});
    const page = await context.newPage();
    await page.addScriptTag({content:readFileSync('package/dist/proj4.js','utf8')});
    const result = await page.evaluate(({gridName,grid,samples}) => {
      proj4.nadgrid(gridName,Uint8Array.from(atob(grid),char=>char.charCodeAt(0)).buffer);
      proj4.defs('ETRS89','+proj=longlat +ellps=GRS80 +no_defs +type=crs');
      proj4.defs('BNG','+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids='+gridName+' +units=m +no_defs +type=crs');
      const errors = (inputs,outputs,inverse)=>Object.entries(inputs).map(([id,point])=>{
        const actual = inverse ? proj4('BNG','ETRS89',point) : proj4('ETRS89','BNG',[point[1],point[0]]);
        const [a,b]=outputs[id];
        return inverse ? Math.max(Math.abs(actual[0]-b),Math.abs(actual[1]-a)) : Math.hypot(actual[0]-a,actual[1]-b);
      });
      const forward = errors(samples.forwardIn,samples.forwardOut,false);
      const inverse = errors(samples.inverseIn,samples.inverseOut,true);
      const bad = [[170,12],[53,-2],[null,53]].map(point=>{
        try{return !proj4('ETRS89','BNG',point).every(Number.isFinite);}catch{return true;}
      });
      return {forwardCount:forward.length,inverseCount:inverse.length,forwardMaxMetres:Math.max(...forward),inverseMaxDegrees:Math.max(...inverse),invalidRejected:bad.every(Boolean)};
    },{gridName,grid,samples});
    assert.equal(result.forwardCount,40);assert.equal(result.inverseCount,40);
    assert.ok(result.forwardMaxMetres<=.025 && result.inverseMaxDegrees<=3e-7 && result.invalidRejected);
    assert.equal(requests.length,0);
    return {engine:engine.name(),browser:browser.version(),offline:true,requests:requests.length,...result};
  } finally { await browser.close(); }
}
Promise.all([check(chromium),check(firefox)]).then(results=>{
  const output=JSON.stringify(results,null,2)+'\n';writeFileSync('browser-results.json',output);console.log(output);
}).catch(error=>{console.error(error);process.exitCode=1;});
