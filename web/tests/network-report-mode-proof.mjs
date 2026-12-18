import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard,resourcePaths} from './privacy-network.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL;
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true});
const sources=resourcePaths(process.env.HB_FIXTURE_SOURCE_ROOT||process.cwd());
const privacy=installPrivacyGuard(context,base,{paths:sources,canaries:['SyntheticNetworkReport']});
const page=await context.newPage();
try{
  await privacy.navigate(page,base);
  const reportPage=page.locator('.pw-primary-nav [data-workspace="reports"]');
  const template=page.getByLabel('Report template',{exact:true});
  await reportPage.click();
  await template.selectOption('network');
  await page.locator('#downloadReportBtn').click();
  await page.locator('#pwReportStatusMirror').getByText(/Import or create a network/).waitFor();
  await page.locator('.pw-primary-nav [data-workspace="network"]').click();
  await page.setInputFiles('#nsLoadInput',{name:'SyntheticNetworkReport.csv',mimeType:'text/csv',buffer:await readFile(new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url))});
  await page.locator('#nsContextUnits').check();
  await page.locator('#nsContextApply').click();
  await page.locator('#nsContextApply').waitFor({state:'hidden'});
  const modes=process.env.HB_NETWORK_REPORT_ALL?
    [['nsDetailed','Detailed network'],['nsSimplified','Simplified network'],['nsOverview','Engineering schematic'],['nsStrategic','Strategic asset diagram'],['nsSystem','System overview']]:
    [['nsStrategic','Strategic asset diagram']];
  const observed=[];
  for(const [button,expected] of modes){
    await page.locator('#'+button).click();
    assert.equal(await page.locator('#nsSvg').getAttribute('aria-label'),expected);
    const identities=await page.locator('#nsSvg').evaluate(svg=>
      ['data-ns-node','data-ns-edge'].map(key=>Array.from(svg.querySelectorAll('['+key+']'),e=>e.getAttribute(key)).sort()));
    assert(identities.every(ids=>ids.length>0));
    await reportPage.click();
    assert.equal(await template.inputValue(),'network','Report template survives moving between report and network');
    const pending=page.waitForEvent('download',{timeout:30000});
    await page.locator('#downloadReportBtn').click();
    const report=await readFile(await (await pending).path(),'utf8');
    const output=await page.evaluate(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      const heading=[...doc.querySelectorAll('h2')].find(el=>el.textContent==='Network schematic');
      const figure=heading?.nextElementSibling;
      const svg=figure.querySelector('svg');
      const ids=['data-ns-node','data-ns-edge'].map(key=>Array.from(svg.querySelectorAll('['+key+']'),e=>e.getAttribute(key)).sort());
      const buttons=svg.querySelectorAll('[tabindex],[role="button"]').length;
      return {ids,buttons,label:figure?.querySelector('svg')?.getAttribute('aria-label'),caption:figure?.querySelector('figcaption')?.textContent};
    },report);
    const desired=process.env.HB_EXPECT_REPORT_MODE!=='baseline';
    assert.equal(output.label===expected,desired,JSON.stringify(output));
    assert.equal(output.caption.includes(expected),desired,JSON.stringify(output));
    assert.deepEqual(output.ids,identities,expected+' preserves displayed asset identities');
    assert.equal(output.buttons,0,expected+' is a static report without inactive buttons');
    observed.push({expected,label:output.label,caption:output.caption});
    await page.locator('.pw-primary-nav [data-workspace="network"]').click();
  }
  privacy.assertClean();
  console.log(JSON.stringify({engine,observed}));
}finally{await browser.close();}
