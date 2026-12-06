const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {chromium,firefox}=require('playwright');
const origin=process.env.ICM_COORDINATE_URL || 'http://127.0.0.1:8890';
const fixtureDirectory=process.argv[2];
assert.ok(fixtureDirectory,'Pass the directory containing the official OSTN15 control files.');
const vertices=Array.from({length:37},(_,i)=>`${91492.146+i},11318.804`);
const csv=['**** hw_node','node_id,node_type,x,y,ground_level',
  'A,Manhole,91492.146,11318.804,82.5','B,Outfall,91528.146,11318.804,80',
  '**** hw_conduit','us_node_id,ds_node_id,link_suffix,shape,conduit_length,point_array',
  `A,B,1,CIRC,42,"{${vertices.join(',')}}"`].join('\n');
(async()=>{
  const results=[];
  const expected=(await readFile(require('node:path').join(fixtureDirectory,'OSTN15_TestOutput_OSGBtoETRS.txt'),'utf8')).split(/\r?\n/)[1].split(',').slice(1).map(Number);
  for (const engine of [chromium,firefox]) {
    const browser=await engine.launch();
    try {
      const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
      const requests=[],errors=[];
      await context.route('**/*',async route=>{
        const request=route.request();
        const url=new URL(request.url());
        if(url.origin!==origin||request.method()!=='GET'||request.postData()) {
          errors.push(request.url());await route.abort();return;
        }
        requests.push(url.pathname);await route.continue();
      });
      const page=await context.newPage();
      await page.goto(origin+'/');
      await page.getByRole('link',{name:'Open network schematic'}).click();
      await page.setInputFiles('#nsLoadInput',{name:'synthetic-bng.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
      await page.locator('#nsContextUnits').check();
      await page.locator('#nsContextApply').click();
      const source=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
      assert.equal(source.nodes.length,2);
      assert.equal(source.nodes[0].y,-11318.804);
      assert.ok(!requests.some(path=>/ostn15|proj4|coordinate-worker/.test(path)));
      const menu=page.locator('.ns-export-menu > summary');
      await menu.click();
      await page.locator('#nsCoordinateExport').click();
      assert.equal(await page.locator('#nsCoordinateDownload').isDisabled(),true);
      await page.locator('#nsCoordinateConfirm').check();
      const downloaded=page.waitForEvent('download');
      await page.locator('#nsCoordinateDownload').click();
      const artifact=await downloaded;
      const json=JSON.parse(await readFile(await artifact.path(),'utf8'));
      assert.equal(json.source,'EPSG:27700');
      assert.equal(json.target,'EPSG:4258');
      assert.equal(json.links[0].originalVertices.length,37);
      assert.ok(Math.abs(json.nodes[0].latitude-expected[0])<3e-7);
      assert.ok(Math.abs(json.nodes[0].longitude-expected[1])<3e-7);
      assert.deepEqual(await page.evaluate(()=>ICMNetworkSchematic.snapshot()),source);
      assert.deepEqual(errors,[]);
      assert.ok(requests.every(path=>!/91492|11318|synthetic-bng/.test(path)));
      results.push({engine:engine.name(),version:browser.version(),requests:requests.length,
        appCoordinatePaths:requests.filter(path=>/ostn15|proj4|coordinate-worker/.test(path)),
        fixtureNodes:2,retainedVertices:37,sourceUnchanged:true});
    } finally {await browser.close();}
  }
  console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
