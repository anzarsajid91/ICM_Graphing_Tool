const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {performance}=require('node:perf_hooks');
const {chromium,firefox}=require('playwright');
const origin=process.env.ICM_COORDINATE_URL || 'http://127.0.0.1:8890';
const nodeCount=1600, linkCount=nodeCount-1, limit=100000;
const fixedPaths=new Set(['/assets/network-coordinate-worker.js','/vendor/proj4js-2.23.0/proj4.js','/vendor/ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz']);

function fixture(extra) {
  const easting=i=>91492.146+i*2;
  const northing=11318.804;
  const nodes=Array.from({length:nodeCount},(_,i)=>`N${i},${i===nodeCount-1?'Outfall':'Manhole'},${easting(i).toFixed(3)},${northing}`);
  const lengths=Array.from({length:linkCount},(_,i)=>61+(i<861+extra?1:0));
  assert.equal(lengths.reduce((sum,n)=>sum+n,nodeCount),limit+extra);
  const links=lengths.map((length,i)=>{
    const vertices=Array.from({length},(_,j)=>`${(easting(i)+j*2/(length-1)).toFixed(3)},${northing}`);
    return `N${i},N${i+1},1,CIRC,2,"{${vertices.join(',')}}"`;
  });
  return Buffer.from(['**** hw_node','node_id,node_type,x,y',...nodes,
    '**** hw_conduit','us_node_id,ds_node_id,link_suffix,shape,conduit_length,point_array',...links].join('\n'));
}

async function run(engine) {
  const browser=await engine.launch();
  try {
    const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
    const paths=[],violations=[];
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin||request.method()!=='GET'||request.postData()){
        violations.push(request.url());await route.abort();return;
      }
      paths.push(url.pathname);
      await route.continue();
    });
    const page=await context.newPage();
    await page.goto(origin+'/');
    await page.getByRole('link',{name:'Open network schematic'}).click();
    async function importNetwork(data){
      await page.setInputFiles('#nsLoadInput',{name:'synthetic-dense.csv',mimeType:'text/csv',buffer:data});
      await page.locator('#nsContextUnits').check();
      await page.locator('#nsContextApply').click();
      await page.locator('#nsContextApply').waitFor({state:'hidden'});
    }
    async function openExport(){
      const menu=page.locator('.ns-export-menu > summary');
      if(!await menu.evaluate(el=>el.parentElement.open))await menu.click();
      await page.locator('#nsCoordinateExport').click();
      await page.locator('#nsCoordinateConfirm').check();
    }
    const csv=fixture(0);
    const startImport=performance.now();
    await importNetwork(csv);
    const importMs=performance.now()-startImport;
    const before=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
    assert.deepEqual([before.nodes.length,before.edges.length],[nodeCount,linkCount]);
    assert.equal(paths.filter(path=>fixedPaths.has(path)).length,0);
    await openExport();
    const begin=performance.now();
    const waiting=page.waitForEvent('download');
    await page.locator('#nsCoordinateDownload').click();
    const download=await waiting;
    const bytes=await readFile(await download.path());
    const exportMs=performance.now()-begin;
    const report=JSON.parse(bytes);
    assert.deepEqual([report.nodes.length,report.links.length],[nodeCount,linkCount]);
    assert.equal(report.links.reduce((total,link)=>total+link.originalVertices.length,report.nodes.length),limit);
    assert.equal(report.links.at(-1).originalVertices.at(-1).easting,report.nodes.at(-1).easting);
    assert.ok(report.nodes.every(({longitude,latitude})=>Number.isFinite(latitude)&&Number.isFinite(longitude)));
    assert.deepEqual(await page.evaluate(()=>ICMNetworkSchematic.snapshot()),before);
    const assets=paths.filter(path=>fixedPaths.has(path));
    await importNetwork(fixture(1));
    await openExport();
    let unexpectedDownload=false;
    page.on('download',()=>{unexpectedDownload=true;});
    await page.locator('#nsCoordinateDownload').click();
    await page.locator('#nsCoordinateStatus').getByText(/exceeds 100,000 points/).waitFor();
    assert.deepEqual(paths.filter(path=>fixedPaths.has(path)),assets);
    assert.equal(unexpectedDownload,false);
    assert.deepEqual(violations,[]);
    return {engine:engine.name(),version:browser.version(),nodes:nodeCount,links:linkCount,positions:limit,
      csvBytes:csv.length,outputBytes:bytes.length,importMs,exportMs,aboveLimitRejectedBeforeWorker:true,
      disallowedRequests:violations.length};
  } finally {await browser.close();}
}
(async()=>{
  const results=[];
  for(const engine of [chromium,firefox])results.push(await run(engine));
  console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
