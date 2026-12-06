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
      let gridMode='normal',onGridRequest,releaseGrid;
      await context.route('**/*',async route=>{
        const request=route.request();
        const url=new URL(request.url());
        if(url.origin!==origin||request.method()!=='GET'||request.postData()) {
          errors.push(request.url());await route.abort();return;
        }
        requests.push(url.pathname);
        if(url.pathname.endsWith('.gsb.gz')){
          if(gridMode==='missing'){await route.fulfill({status:404,body:'missing'});return;}
          if(gridMode==='damaged'){await route.fulfill({status:200,contentType:'application/gzip',body:'synthetic corrupt grid'});return;}
          if(gridMode==='hold'){
            await new Promise(resolve=>{releaseGrid=resolve;onGridRequest();});
            await route.abort().catch(()=>{});
            return;
          }
        }
        await route.continue();
      });
      const page=await context.newPage();
      const logs=[];
      page.on('console',message=>logs.push(message.text()));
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
      const coordinateDownload=page.locator('#nsCoordinateDownload');
      const dialog=page.getByRole('dialog',{name:'Export ETRS89 coordinates'});
      const coordinateStatus=page.locator('#nsCoordinateStatus');
      const outputEvents=[];
      page.on('download',download=>outputEvents.push(download.suggestedFilename()));
      async function showMenu(){
        if(!await menu.evaluate(el=>el.parentElement.open))await menu.click();
      }
      async function open(){
        await showMenu();
        await page.locator('#nsCoordinateExport').click();
        assert.equal(await coordinateDownload.isDisabled(),true);
        assert.equal(await dialog.getAttribute('aria-describedby'),'nsCoordinateDescription nsCoordinateStatus');
        assert.match(await coordinateStatus.innerText(),/Imported nodes included: 2.*Imported links included: 1/);
        await page.locator('#nsCoordinateConfirm').check();
      }
      async function finish(){
        const downloaded=page.waitForEvent('download');
        await coordinateDownload.click();
        const artifact=await downloaded;
        await dialog.waitFor({state:'hidden'});
        return JSON.parse(await readFile(await artifact.path(),'utf8'));
      }
      gridMode='hold';
      await open();
      const started=new Promise(resolve=>{onGridRequest=resolve;});
      await coordinateDownload.click();
      await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error('No grid request to cancel')),5000))]);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      releaseGrid();
      assert.equal(outputEvents.length,0);
      await page.waitForFunction(()=>document.activeElement===document.querySelector('.ns-export-menu > summary')||
        document.activeElement===document.querySelector('#nsCoordinateExport'));
      for(const mode of ['missing','damaged']){
        gridMode=mode;
        await open();
        await coordinateDownload.click();
        await coordinateStatus.getByText(/conversion is unavailable/i).waitFor();
        assert.equal(await coordinateDownload.isEnabled(),true);
        assert.equal(outputEvents.length,0);
        await page.locator('#nsCoordinateCancel').click();
        await dialog.waitFor({state:'hidden'});
      }
      gridMode='normal';
      await open();
      const json=await finish();
      assert.equal(json.source,'EPSG:27700');
      assert.equal(json.target,'EPSG:4258');
      assert.equal(json.links[0].originalVertices.length,37);
      assert.ok(Math.abs(json.nodes[0].latitude-expected[0])<3e-7);
      assert.ok(Math.abs(json.nodes[0].longitude-expected[1])<3e-7);
      assert.deepEqual(await page.evaluate(()=>ICMNetworkSchematic.snapshot()),source);
      await showMenu();
      const save=page.waitForEvent('download');
      await page.locator('#nsSave').click();
      const saved=await readFile(await (await save).path());
      await page.setInputFiles('#nsLoadInput',{name:'synthetic-saved.json',mimeType:'application/json',buffer:saved});
      await page.locator('#nsStatus').getByText(/Network restored/).waitFor();
      await open();
      assert.deepEqual(await finish(),json);
      const invalid=JSON.parse(saved);
      invalid.nodes[0].sourceAttributes.fields.find(field=>field.name.toLowerCase()==='x').value='-950000';
      await page.setInputFiles('#nsLoadInput',{name:'synthetic-outside-grid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalid))});
      await page.locator('#nsStatus').getByText(/Network restored/).waitFor();
      await open();
      await coordinateDownload.click();
      await coordinateStatus.getByText(/supported grid/i).waitFor();
      assert.equal(outputEvents.length,3);
      await page.locator('#nsCoordinateCancel').click();
      assert.deepEqual(errors,[]);
      assert.ok(logs.every(text=>!/Failed to find a grid shift table|950000/.test(text)));
      assert.ok(requests.every(path=>!/91492|11318|synthetic-bng/.test(path)));
      results.push({engine:engine.name(),version:browser.version(),requests:requests.length,
        appCoordinatePaths:requests.filter(path=>/ostn15|proj4|coordinate-worker/.test(path)),
        fixtureNodes:2,retainedVertices:37,sourceUnchanged:true, cancelled:true, missingGridRejected:true,
        damagedGridRejected:true, validRetry:true, restoredExportConsistent:true, outOfGridRejected:true, coordinateDiagnosticSuppressed:true});
    } finally {await browser.close();}
  }
  console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
