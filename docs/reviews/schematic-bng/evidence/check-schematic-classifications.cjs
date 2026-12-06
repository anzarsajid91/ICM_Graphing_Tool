const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {chromium,firefox}=require('playwright');
const origin=process.env.ICM_COORDINATE_URL || 'http://127.0.0.1:8890';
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
      const caption=await connector.getAttribute('aria-label');
      assert.match(caption,/Direction unconfirmed.*Pumped route.*Overflow route/);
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
    }
    const after=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
    assert.deepEqual(after.nodes,source.nodes);
    assert.deepEqual(after.edges,source.edges);
    return {engine:engine.name(),browser:browser.version(),modes:4,sourceUnchanged:true,
      classifications:['pumped','overflow'],nominalDirection:'unconfirmed',exportMetadataVerified:true};
  }finally{await browser.close();}
}
(async()=>{
  console.log(JSON.stringify([await check(chromium),await check(firefox)],null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
