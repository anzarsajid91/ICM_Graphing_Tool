const assert=require('node:assert/strict');
const {mkdir,readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium,firefox}=require('playwright');
const origin=process.env.ICM_COORDINATE_URL || 'http://127.0.0.1:8890';
const artifacts=process.env.ICM_SCHEMATIC_ARTIFACTS;
const csv=['**** hw_node','node_id,node_type,x,y','A,Manhole,100,100','B,Outfall,200,100',
  '**** hw_conduit','us_node_id,ds_node_id,link_suffix,route_type,hydraulic_type,flow_direction',
  'A,B,1,Overflow,Pumped,Unconfirmed'].join('\n');
async function check(engine){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const page=await context.newPage();
    await page.goto(origin);
    await page.getByRole('link',{name:'Open network schematic'}).click();
    await page.setInputFiles('#nsLoadInput',{name:'synthetic-multiclass.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await page.locator('#nsContextUnits').check();
    await page.locator('#nsContextApply').click();
    const source=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
    const modes=[['nsSimplified','simplified'],['nsOverview','engineering'],['nsStrategic','strategic'],['nsSystem','system']];
    for(const [id,mode] of modes){
      await page.locator('#'+id).click();
      const connector=page.locator('#nsSvg [data-ns-edge]');
      await page.locator('#nsFit').click();
      const caption=await connector.getAttribute('aria-label');
      assert.match(caption,/Direction unconfirmed.*Pumped route.*Overflow route/);
      const label=connector.locator('[data-ns-route-classifications]');
      await label.waitFor({state:'visible',timeout:5000});
      assert.match(await label.textContent(),/Pumped \/ Overflow/);
      assert.equal(await connector.locator('[data-ns-direction]').count(),0);
      if(mode==='engineering'){
        await connector.press('Enter');
        const details=page.getByText('Identifiers and classification',{exact:true});
        if(!await details.evaluate(summary=>summary.parentElement.open))await details.click();
        const drawer=page.locator('#nsPopup');
        await drawer.getByText('Pumped',{exact:true}).waitFor();
        await drawer.getByText('Overflow',{exact:true}).waitFor();
        if(artifacts)await page.screenshot({path:join(artifacts,engine.name()+'-classification-canvas.png')});
      }
      await page.locator('#nsFit').click();
      const summary=page.locator('.ns-export-menu > summary');
      if(!await summary.evaluate(element=>element.parentElement.open))await summary.click();
      await page.locator('#nsPublicationScope').selectOption('entire');
      const download=page.waitForEvent('download');
      await page.locator('#nsSvgExport').click();
      const svg=await readFile(await (await download).path(),'utf8');
      const metadata=await page.evaluate(text=>JSON.parse(new DOMParser().parseFromString(text,'image/svg+xml').querySelector('metadata').textContent),svg);
      assert.equal(metadata.mode,mode);
      assert.deepEqual(metadata.reaches[0].memberRouteKinds,[['pumped','overflow']]);
      assert.deepEqual(metadata.reaches[0].members,[source.edges[0].id]);
      const exported=await page.evaluate(text=>{
        const svg=new DOMParser().parseFromString(text,'image/svg+xml');
        return [...svg.querySelectorAll('text[data-ns-route-classifications],text[data-ns-publication-classifications]')].map(node=>node.textContent).join(' ');
      },svg);
      assert.match(exported,/Pumped.*Overflow/,mode);
      if(artifacts&&mode==='engineering'){
        if(!await summary.evaluate(element=>element.parentElement.open))await summary.click();
        const pending=page.waitForEvent('download');
        await page.locator('#nsPngExport').click();
        await(await pending).saveAs(join(artifacts,engine.name()+'-classification-publication.png'));
        if(!await summary.evaluate(element=>element.parentElement.open))await summary.click();
        const opened=page.waitForEvent('popup');
        await page.locator('#nsPdfExport').click();
        const print=await opened;
        await print.waitForLoadState();
        await print.emulateMedia({media:'print'});
        const printedText=await print.locator('text[data-ns-route-classifications],text[data-ns-publication-classifications]').allTextContents();
        assert.match(printedText.join(' '),/Pumped.*Overflow/);
        await print.screenshot({path:join(artifacts,engine.name()+'-classification-print.png')});
        await print.close();
      }
    }
    await page.locator('#nsOverview').click();
    await page.locator('#nsFit').click();
    await page.evaluate(()=>{
      const state=ICMNetworkSchematic.snapshot();
      const svg=document.querySelector('#nsSvg');
      const route=svg.querySelector('[data-ns-wire]');
      state.camera.y+=svg.clientHeight-5-route.getBBox().y;
      ICMNetworkSchematic.restore(state);
    });
    const cropped=await page.locator('#nsSvg').evaluate(svg=>{
      const label=svg.querySelector('[data-ns-route-classifications]');
      const wire=svg.querySelector('[data-ns-wire]');
      return {wireInCrop:wire.getBBox().y<svg.clientHeight, labelOutsideCrop:label.getBBox().y>svg.clientHeight};
    });
    assert.deepEqual(cropped,{wireInCrop:true,labelOutsideCrop:true});
    const summary=page.locator('.ns-export-menu > summary');
    if(!await summary.evaluate(element=>element.parentElement.open))await summary.click();
    await page.locator('#nsPublicationScope').selectOption('viewport');
    const cropDownload=page.waitForEvent('download');
    await page.locator('#nsSvgExport').click();
    const croppedSvg=await readFile(await (await cropDownload).path(),'utf8');
    const visibleCrop=await page.evaluate(text=>{
      const svg=new DOMParser().parseFromString(text,'image/svg+xml');
      return {scope:JSON.parse(svg.querySelector('metadata').textContent).scope,
        wire:svg.querySelectorAll('[data-ns-wire]').length,
        outsideLabels:svg.querySelectorAll('text[data-ns-route-classifications]').length,
        note:svg.querySelector('text[data-ns-publication-classifications]')?.textContent};
    },croppedSvg);
    assert.deepEqual(visibleCrop,{scope:'viewport',wire:1,outsideLabels:0,note:'A.1 · Pumped route / Overflow route'});
    const after=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
    assert.deepEqual(after.nodes,source.nodes);
    assert.deepEqual(after.edges,source.edges);
    return {engine:engine.name(),browser:browser.version(),modes:4,sourceUnchanged:true,
      classifications:['pumped','overflow'],nominalDirection:'unconfirmed',exportMetadataVerified:true,visibleConnectorClassification:true,sourceInspectorVerified:true,visibleSvgClassification:true,viewportFallbackVerified:true};
  }finally{await browser.close();}
}
(async()=>{
  if(artifacts)await mkdir(artifacts,{recursive:true});
  console.log(JSON.stringify([await check(chromium),await check(firefox)],null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
