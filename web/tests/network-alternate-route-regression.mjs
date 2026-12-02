import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium, firefox} from 'playwright';
import {browserLaunchOptions, browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL, sha=process.env.GITHUB_SHA;
const engine=process.env.ICM_BROWSER||'chromium';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
const privacy=installPrivacyGuard(context,base,{buildToken:sha,canaries:['A302-ALTERNATE']});
const page=await context.newPage(), errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(22000);
const available=async selector=>await page.locator(selector).isVisible()&&await page.locator(selector).isEnabled();
const name='A302-ALTERNATE';
const fixture=[
  '**** hw_node',
  'node_id,node_type,x,y,ground_level,chamber_floor',
  'A,manhole,0,0,15,10','B,manhole,100,0,14,9','D,manhole,100,60,14,9','C,outfall,200,0,13,8',
  '**** hw_conduit',
  'us_node_id,ds_node_id,link_suffix,conduit_length,conduit_width,conduit_height,us_invert,ds_invert,flow_direction',
  'A,B,1,100,600,600,10,9,Nominal','B,C,1,100,600,600,9,8,Nominal',
  'A,D,2,120,900,900,10,9,Nominal','D,C,1,120,900,900,9,8,Nominal','',
].join('\n');
const replay={base,engine,browser:browser.version(),errors};
const assertDownload = async selector => {
  const pending=page.waitForEvent('download');
  await page.locator(selector).click();
  const dl=await pending;
  assert.match(await readFile(await dl.path(),'utf8'),/<svg/);
};
const displayedLinks=()=>page.locator('#nsProfileRows [data-ns-profile-link]:visible').evaluateAll(items=>items.map(item=>item.textContent));
try {
  replay.identity=await (await page.request.get(new URL('build.json',base).href)).json();
  assert.equal(replay.identity.commit,sha);
  await privacy.navigate(page,base);
  await page.getByRole('link',{name:'Open network schematic'}).click();
  await page.locator('#nsLoadInput').setInputFiles({name:name+'.csv',mimeType:'text/csv',buffer:Buffer.from(fixture)});
  await page.locator('#nsContextUnits').check();
  await page.locator('#nsContextApply').click();
  await page.locator('#nsContextApply').waitFor({state:'hidden'});
  await page.locator('#nsDetailed').click();
  await page.locator('#nsEdit').click();
  const alternate=page.locator('#nsSvg').getByRole('button',{name:'Connector A.2',exact:true});
  await alternate.press('Enter');
  const direction=page.locator('#nsTopologyDirection');
  await direction.selectOption('unknown');
  await page.locator('#nsLongSection').click();
  await page.selectOption('#nsRouteStart','A');
  await page.selectOption('#nsRouteEnd','C');
  await page.locator('#nsOpenProfile').click();
  replay.initialLinks=await displayedLinks();
  assert.deepEqual(replay.initialLinks,['A.1','B.1']);
  await assertDownload('#nsProfileSvgDownload');
  if(!await direction.isVisible()) await alternate.press('Enter');
  await direction.selectOption('nominal');
  replay.afterReconfirmation={message:await page.locator('#nsRouteMessage').innerText(),
    openProfileAvailable:await available('#nsOpenProfile'),detailsVisible:await page.locator('#nsProfile').isVisible(),
    visibleLinks:await displayedLinks(),modelLevelFormVisible:await page.locator('#nsProfileModelForm').isVisible(),
    capacityAvailable:await available('#nsProfileCapacity'),saveAvailable:await available('#nsSaveRoute'),
    exportAvailable:await available('#nsProfileSvgDownload'),visibleBranches:await page.locator('#nsRouteBranch select:visible').count()};
  assert.match(replay.afterReconfirmation.message,/Multiple forward routes/);
  assert.equal(replay.afterReconfirmation.visibleBranches,1);
  assert.equal(replay.afterReconfirmation.openProfileAvailable,false);
  assert.equal(replay.afterReconfirmation.detailsVisible,false);
  assert.deepEqual(replay.afterReconfirmation.visibleLinks,[]);
  assert.equal(replay.afterReconfirmation.modelLevelFormVisible,false);
  assert.equal(replay.afterReconfirmation.capacityAvailable,false);
  assert.equal(replay.afterReconfirmation.saveAvailable,false);
  assert.equal(replay.afterReconfirmation.exportAvailable,false);
  await page.locator('#nsRouteBranch select').selectOption({label:'A.2 → D'});
  await page.locator('#nsOpenProfile').click();
  replay.chosenAlternative=await displayedLinks();
  assert.deepEqual(replay.chosenAlternative,['A.2','D.1']);
  await assertDownload('#nsProfileSvgDownload');
  // The chosen route stays valid when an unrelated route disappears and returns.
  await alternate.press('Enter');
  await direction.selectOption('unknown');
  assert.equal(await page.locator('#nsProfile').isVisible(),false);
  await direction.selectOption('nominal');
  await page.locator('#nsRouteBranch select').selectOption({label:'A.1 → B'});
  await page.locator('#nsOpenProfile').click();
  await alternate.press('Enter');
  await direction.selectOption('unknown');
  assert.equal(await page.locator('#nsProfile').isVisible(),true);
  assert.deepEqual(await displayedLinks(),['A.1','B.1']);
  await direction.selectOption('nominal');
  assert.equal(await page.locator('#nsProfile').isVisible(),true);
  assert.deepEqual(await displayedLinks(),['A.1','B.1']);
  await assertDownload('#nsProfileSvgDownload');
  assert.deepEqual(errors,[]);
  privacy.assertClean();
  replay.guard='pass';
  console.log(JSON.stringify(replay,null,2));
} catch(error) {
  replay.failure=String(error);
  console.error(error);
  process.exitCode=1;
} finally {
  await browser.close();
}
