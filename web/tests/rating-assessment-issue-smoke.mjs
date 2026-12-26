import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserContextOptions,browserLaunchOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
  context.setDefaultTimeout(60000);
  const guard=installPrivacyGuard(context,base);
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await guard.navigate(page,base);
  const route=(area,section)=>page.evaluate(([a,s])=>__ICM_PRECISION_WORKBENCH__.navigate(a,s,true),[area,section]);
  await route('data','time-series');
  const content='Timestamp,Depth (m),Flow (m3/s)\n'+[1,2,3,4,5,6].map((h,i)=>'2026-01-01T00:'+String(i*5).padStart(2,'0')+':00,'+h+','+0.2*h*h).join('\n');
  await page.setInputFiles('#fileInput',{name:'synthetic-rating.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'));
  await route('graphs','rating');
  const selectRating=target=>target.evaluate(()=>{
    for(const [id,label] of [['ratingObsDepth','Depth'],['ratingObsFlow','Flow']]){
      const select=$(id);
      select.value=[...select.options].find(option=>option.textContent.includes(label)).value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  await selectRating(page);
  const run=()=>page.locator('#runRatingBtn').click();
  const ready=()=>page.waitForFunction(()=>state.rating?.kind==='flow-depth'&&$('ratingChart').data?.length&&!document.body.classList.contains('operation-busy'));
  await run();await ready();
  const reportRoute=()=>route('reports','report-generation');
  await reportRoute();
  await page.getByLabel('Report template',{exact:true}).selectOption('verification');
  await page.locator('#reportIncludeTimeSeries').uncheck();
  const preview=page.getByRole('button',{name:'Preview assessment report',exact:true});
  const dialog=page.getByRole('dialog',{name:'Assessment report preview'});
  const save=dialog.getByRole('button',{name:'Download preview'});
  const close=dialog.getByRole('button',{name:'Close',exact:true});
  const frame=dialog.frameLocator('iframe');
  const ratingAlt='Flow–depth rating plot';
  const ratingImage=frame.getByAltText(ratingAlt);
  const downloads=[];
  page.on('download',download=>downloads.push(download));
  const holdImage=()=>page.evaluate(()=>{
    window.releaseAssessmentImage=null;
    const original=Plotly.toImage;
    Plotly.toImage=async function(chart,...args){
      const image=await original.call(this,chart,...args);
      if(chart.id==='ratingChart'){
        Plotly.toImage=original;
        window.heldAssessmentImage=image;
        await new Promise(resolve=>{window.releaseAssessmentImage=resolve;});
      }
      return image;
    };
  });
  const waitHeld=()=>page.waitForFunction(()=>window.releaseAssessmentImage);
  const release=()=>page.evaluate(()=>window.releaseAssessmentImage());
  await holdImage();
  await preview.click();
  await waitHeld();
  assert(await preview.isDisabled());
  await route('graphs','rating');
  const depth=page.locator('#ratingObsDepth');
  const originalDepth=await depth.inputValue();
  const alternate=await depth.locator('option').evaluateAll(options=>options.find(option=>option.value)?.value);
  if(alternate&&alternate!==originalDepth)await depth.selectOption(alternate);
  else await depth.selectOption('');
  await depth.selectOption(originalDepth);
  await run();
  await page.waitForFunction(()=>state.rating?.kind==='flow-depth'&&$('ratingChart').data?.length);
  await reportRoute();
  await release();
  await page.waitForFunction(()=>$('workspaceStatus').textContent.includes('Rating results changed after report capture'));
  assert(!(await dialog.isVisible()));
  assert.equal(downloads.length,0);
  assert(await preview.isEnabled());
  console.log('PASS R1.rating.assessment.image-aba actual capture rejected after inputs return and a newer Rating result replaces A');

  await preview.click();
  await ratingImage.waitFor();
  const sha=text=>createHash('sha256').update(text).digest('hex');
  const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
    Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const readIssue=()=>frame.locator('html').evaluate(el=>{
    const meta=name=>el.querySelector('meta[name="'+name+'"]').content;
    return {manifest:meta('hb-report-manifest'),digest:meta('hb-report-manifest-sha256'),issue:meta('hb-report-issue'),
      filename:meta('hb-report-filename'),state:meta('hb-report-state'),title:el.querySelector('title').textContent,
      receipt:el.querySelector('body').textContent};
  });
  const current=await readIssue();
  const manifest=JSON.parse(current.manifest);
  const section=manifest.sections.find(item=>item.key==='comparison');
  assert.equal(section.state,'included');
  assert.match(section.payload_sha256,/^[a-f0-9]{64}$/);
  assert.equal(section.image_uri_sha256.rating,sha(await ratingImage.getAttribute('src')));
  assert(manifest.source_sha256.includes(sha(content)));
  assert.equal(current.manifest,canonical(manifest));
  assert.equal(current.digest,sha(current.manifest));
  assert.equal(current.state,manifest.state);
  assert.equal(current.issue,'g'+manifest.workspace_generation+'-'+current.digest.slice(0,12));
  assert(current.title.startsWith(current.state+' · '+current.issue));
  assert(current.receipt.includes(current.digest)&&current.receipt.includes(current.filename));
  assert(current.filename.endsWith('-'+current.issue+'-'+current.state+'.html'));
  assert.equal(await dialog.getByText(/^Suggested filename: /).textContent(),'Suggested filename: '+current.filename);
  const exactPreview=await dialog.locator('iframe').getAttribute('srcdoc');
  const issue=page.waitForEvent('download');
  await save.click();
  const file=await issue;
  assert.equal(file.suggestedFilename(),current.filename);
  assert.deepEqual(await readFile(await file.path()),Buffer.from(exactPreview));
  console.log('PASS R1.rating.assessment.issue-manifest recomputes canonical SHA-256 and Rating content hash with exact preview/download bytes and naming');

  await page.evaluate(()=>{
    const session=HBWorkspaceSession,original=session.publish;
    session.publish=async function(...args){
      session.publish=original;
      await new Promise(resolve=>{window.releaseObsoleteAssessmentSave=resolve;});
      try{return await original.apply(this,args);}
      finally{window.obsoleteAssessmentSettled=true;}
    };
  });
  await save.click();
  await page.waitForFunction(()=>window.releaseObsoleteAssessmentSave);
  await close.click();
  await dialog.waitFor({state:'hidden'});
  await preview.click();
  await ratingImage.waitFor();
  const winning=await readIssue();
  await page.evaluate(()=>window.releaseObsoleteAssessmentSave());
  await page.waitForFunction(()=>window.obsoleteAssessmentSettled);
  assert.equal((await readIssue()).issue,winning.issue);
  assert.equal(await dialog.getByText(/^Suggested filename: /).textContent(),'Suggested filename: '+winning.filename);
  assert(await save.isEnabled());
  assert.equal(downloads.length,1);
  console.log('PASS R1.rating.assessment.obsolete-save a closed preview cannot issue or change the newer preview');

  await close.click();
  await dialog.waitFor({state:'hidden'});
  await holdImage();
  await preview.click();
  await waitHeld();
  const other=await context.newPage();
  await guard.navigate(other,base);
  await other.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('reports','workspace',true));
  const generation=await other.evaluate(()=>HBWorkspaceSession.generation());
  await other.locator('#workspaceName').fill('Synthetic Rating concurrent commit');
  await other.locator('#saveNamedWorkspaceBtn').click();
  await other.waitForFunction(prior=>HBWorkspaceSession.generation()>prior,generation);
  await release();
  await page.waitForFunction(()=>/Qualified export withheld/i.test($('workspaceStatus').textContent));
  assert(!(await dialog.isVisible()));
  assert.equal(downloads.length,1);
  assert.deepEqual(errors,[]);
  console.log('PASS R1.rating.assessment.image-generation rejects completed old image after another tab commits before preview publication');

  await other.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true));
  await other.setInputFiles('#fileInput',{name:'synthetic-rating.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
  await other.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'));
  const observed=await other.locator('#observedSelect option').filter({hasText:'Depth'}).first().getAttribute('value');
  await other.selectOption('#observedSelect',observed);
  await other.locator('#applyMappingBtn').click();
  await other.waitForFunction(()=>state.mapping.observed&&!document.body.classList.contains('operation-busy'));
  await other.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('graphs','rating',true));
  await selectRating(other);
  await other.locator('#runRatingBtn').click();
  await other.waitForFunction(()=>state.rating?.kind==='flow-depth'&&$('ratingChart').data?.length&&!document.body.classList.contains('operation-busy'));
  const capturedInput=await other.evaluate(()=>ratingInputSignature());
  await other.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('reports','report-generation',true));
  await other.getByLabel('Report template',{exact:true}).selectOption('verification');
  await other.evaluate(()=>{
    const original=Plotly.toImage;
    Plotly.toImage=function(chart,...args){
      if(chart.id!=='ratingChart')return original.call(this,chart,...args);
      Plotly.toImage=original;
      window.ratingCaptureFailureReached=true;
      return Promise.reject(Error('Synthetic Rating renderer failure'));
    };
  });
  const newPreview=other.getByRole('button',{name:'Preview assessment report',exact:true});
  const newDialog=other.getByRole('dialog',{name:'Assessment report preview'});
  const newFrame=newDialog.frameLocator('iframe');
  const meta=name=>newFrame.locator('meta[name="hb-report-'+name+'"]');
  const statusFrom=async state=>{
    await newFrame.locator('meta[name="hb-report-state"][content="'+state+'"]').waitFor({state:'attached'});
    const raw=await meta('manifest').getAttribute('content');
    assert.equal(await meta('manifest-sha256').getAttribute('content'),sha(raw));
    return JSON.parse(raw);
  };
  const exactDownload=async()=>{
    const expected=await newDialog.locator('iframe').getAttribute('srcdoc');
    const [download]=await Promise.all([other.waitForEvent('download'),newDialog.getByRole('button',{name:'Download preview'}).click()]);
    assert.equal(download.suggestedFilename(),await meta('filename').getAttribute('content'));
    const bytes=await readFile(await download.path());
    assert.deepEqual(bytes,Buffer.from(expected));
    return sha(bytes);
  };
  await newPreview.click();
  const failed=await statusFrom('DRAFT');
  assert(await other.evaluate(()=>window.ratingCaptureFailureReached));
  const failedSection=failed.sections.find(item=>item.key==='comparison');
  assert.equal(failedSection.state,'withheld');
  assert.match(failedSection.reason,/Rating plot capture failed.*Recalculate Rating/);
  assert.equal(failedSection.rating_basis_sha256,undefined);
  assert.deepEqual(failedSection.image_uri_sha256,{});
  assert.equal(await newFrame.getByAltText(ratingAlt).count(),0);
  assert.equal(await newFrame.getByText(failedSection.reason,{exact:false}).count()>0,true);
  const failedBytes=await exactDownload();
  if(process.env.ICM_RATING_EVIDENCE)await other.screenshot({path:process.env.ICM_RATING_EVIDENCE+'/withheld.png'});

  await newDialog.getByRole('button',{name:'Omit Comparison diagnostics and refresh'}).click();
  const remainder=await statusFrom('CURRENT');
  assert.equal(remainder.sections.find(item=>item.key==='comparison').state,'intentionally omitted');
  assert.equal(remainder.sections.find(item=>item.key==='time-series').state,'included');
  assert.equal(await newFrame.getByAltText(ratingAlt).count(),0);
  const remainderBytes=await exactDownload();
  assert.notEqual(remainderBytes,failedBytes);
  console.log('PASS U422 actual Rating image failure issues explicit DRAFT withholding and one-click omission issues exact CURRENT remainder');

  await newDialog.getByRole('button',{name:'Close',exact:true}).click();
  await other.locator('#reportIncludeComparison').check();
  await newPreview.click();
  const freshFigure=newFrame.getByAltText(ratingAlt).locator('..');
  await freshFigure.waitFor();
  const fresh=JSON.parse(await meta('manifest').getAttribute('content'));
  const freshSection=fresh.sections.find(item=>item.key==='comparison');
  const basis=freshSection.rating_basis;
  assert.equal(freshSection.state,'included');
  assert.equal(basis.workspace_generation,fresh.workspace_generation);
  assert.equal(basis.kind,'flow-depth');
  assert.equal(basis.mode,'data-fitted-generic');
  assert.equal(basis.diameter_mm,null);
  assert.equal(basis.input_sha256,sha(capturedInput));
  assert.deepEqual(basis.sources.map(({role,sha256,column})=>({role,sha256,column})),[
    {role:'observedDepth',sha256:sha(content),column:'Depth (m)'},
    {role:'observedFlow',sha256:sha(content),column:'Flow (m3/s)'},
  ]);
  assert.equal(freshSection.rating_basis_sha256,sha(canonical(basis)));
  assert.equal(await freshFigure.locator('figcaption').textContent(),'Generic data-fitted Q–H rating curve');
  const basisText=await freshFigure.locator('.rating-issue-basis').textContent();
  assert(basisText.includes('Workspace generation '+basis.workspace_generation));
  for(const source of basis.sources)assert(basisText.includes(source.name+' · '+source.column+' ('+source.unit+')'));
  assert(basisText.includes(freshSection.rating_basis_sha256));
  assert.equal(freshSection.image_uri_sha256.rating,sha(await newFrame.getByAltText(ratingAlt).getAttribute('src')));
  const freshBytes=await exactDownload();
  assert.notEqual(freshBytes,remainderBytes);
  if(process.env.ICM_RATING_EVIDENCE){
    await other.screenshot({path:process.env.ICM_RATING_EVIDENCE+'/fresh-rating.png'});
    await writeFile(process.env.ICM_RATING_EVIDENCE+'/receipt.json',JSON.stringify({
      failed:failedSection,failedBytes,remainder:remainder.sections,remainderBytes,
      fresh:freshSection,freshBytes,basisText,alt:ratingAlt,caption:await freshFigure.locator('figcaption').textContent()
    },null,2));
  }
  console.log('PASS U422 fresh positive after failures binds Rating basis, image, caption, alt and adjacent text to exact issue bytes');
  guard.assertClean();
}finally{await browser.close();}
