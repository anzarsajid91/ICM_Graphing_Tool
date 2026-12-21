import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import { chromium, firefox } from 'playwright';

const browserName=String(process.env.ICM_BROWSER||'firefox').toLowerCase();
const launcher=browserName==='chromium'?chromium:firefox;
const baseUrl=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await launcher.launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000}});
const page=await context.newPage();
const errors=[];
page.on('pageerror',e=>errors.push('pageerror '+String(e?.name||'Error')+': '+String(e?.message||String(e))+(e?.stack?' | '+String(e.stack).replace(/\s+/g,' '):'')));
page.on('console',m=>{if(m.type()==='error'){const loc=m.location?.()||{};errors.push('console: '+m.text()+(loc.url?' @ '+loc.url+':'+String((loc.lineNumber??0)+1)+':'+String((loc.columnNumber??0)+1):''));}});
try{
  console.log('SHELL STEP load application');
  await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>Boolean(window.__ICM_PRECISION_WORKBENCH__?.navigate),null,{timeout:30000});
  console.log('SHELL STEP navigation shell');
  const labels=(await page.locator('.pw-primary-nav button').allTextContents()).map(x=>x.replace(/^[^A-Za-z]+/,'').trim());
  if(labels.join('|')!=='Home|Data / time series|Spills|Network Schematic|Flow survey|Verification|Hydraulic Calculations|Detriment assessment|Reports')throw new Error('Primary workspaces mismatch: '+JSON.stringify(labels));
  const navigationOwnership=await page.evaluate(()=>({
    legacyDisplay:getComputedStyle(document.querySelector('nav.tabs')).display,
    precisionVisible:[...document.querySelectorAll('.pw-primary-nav button')].filter(x=>x.getClientRects().length>0).length,
    legacyLabels:[...document.querySelectorAll('nav.tabs .tab')].map(x=>x.textContent.trim()),
  }));
  if(navigationOwnership.legacyDisplay!=='none'||navigationOwnership.precisionVisible!==9)throw new Error('Precision ROUTES must be the sole visible primary navigation owner: '+JSON.stringify(navigationOwnership));
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__.route().workspace==='home');
  if(new URL(page.url()).hash)throw new Error('The default Home route must leave the ordinary application URL intact.');
  if(!await page.locator('#tab-home .hb-welcome-network').isVisible()||
     await page.locator('#dropzone').isVisible()||
     await page.locator('#timeChart').isVisible())throw new Error('Home must contain the schematic and keep Data controls on their own route.');
  const brandPulse=page.locator('.pw-brand-icon .hb-brand-pulse');
  if(await brandPulse.count()!==1||await page.locator('.pw-brand-title').textContent()!=='HydraBench')
    throw new Error('The header must show the HydraBench mark and stable wordmark.');
  if(await brandPulse.evaluate(el=>getComputedStyle(el).animationDuration)!=='7s')
    throw new Error('The brand pulse must include its resting interval.');
  await page.emulateMedia({reducedMotion:'reduce'});
  if(await brandPulse.evaluate(el=>getComputedStyle(el).animationName)!=='none')
    throw new Error('The brand pulse must respect reduced motion.');
  const animation=await page.locator('.hb-welcome-flow').first().evaluate(el=>getComputedStyle(el).animationName);
  if(animation!=='none')throw new Error('Home schematic must respect reduced motion.');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const homeLink=page.locator('#welcomeAddSources');
  await homeLink.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__.route().workspace==='data');
  // Firefox's protocol can lose precision subtracting fractional viewport
  // coordinates. Measure the rendered DOMRect directly in CSS pixels.
  const dropzone=page.locator('#dropzone');
  if(await page.locator('#tab-home').isVisible()||!await dropzone.isVisible()||
     await dropzone.evaluate(el=>el.getBoundingClientRect().height)<102)throw new Error('Data must show the enlarged drop area with Home hidden.');
  await page.goBack({waitUntil:'commit'});
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__.route().workspace==='home');
  if(new URL(page.url()).hash)throw new Error('Back must restore the ordinary Home URL.');
  const deepLinkPage=await context.newPage();
  try{
    await deepLinkPage.goto(new URL('#/data/time-series',baseUrl).href,{waitUntil:'domcontentloaded'});
    await deepLinkPage.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route().workspace==='data');
    if(!await deepLinkPage.locator('#dropzone').isVisible())throw new Error('An explicit Data link must open its time-series workflow.');
    await deepLinkPage.goto(new URL('#/spills/network',baseUrl).href,{waitUntil:'domcontentloaded'});
    await deepLinkPage.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route().workspace==='network');
    await deepLinkPage.locator('#nsSvg').waitFor({state:'visible'});
    if(await deepLinkPage.locator('.pw-primary-nav [data-workspace="network"]').getAttribute('aria-current')!=='page')
      throw new Error('The old Spills schematic link must select the standalone Network Schematic workspace.');
    for(const [name,workspace,subpage] of [
      ['Start verification','graphs','overview'],
      ['Run hydraulic calculations','hydraulics','capacity'],
      ['Review flow survey','survey','fdv-check'],
      ['Assess spills','spills','assessment'],
      ['Open network schematic','network','schematic'],
      ['Compare detriment scenarios','detriment','flooding'],
      ['Restore workspace','reports','workspace'],
      ['Open reports','reports','report-generation'],
    ]){
      await deepLinkPage.goto(new URL('#/home/overview',baseUrl).href,{waitUntil:'domcontentloaded'});
      await deepLinkPage.getByRole('link',{name,exact:true}).click();
      await deepLinkPage.waitForFunction(([workspace,page])=>{
        const route=window.__ICM_PRECISION_WORKBENCH__.route();
        return route.workspace===workspace&&route.page===page;
      },[workspace,subpage]);
    }
  }finally{await deepLinkPage.close();}
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','fdv-check',false));
  const surveyTabs=(await page.locator('#pwSecondaryNav button').allTextContents()).map(x=>x.trim());
  if(surveyTabs.join('|')!=='FDV check|Rainfall check|Volume balance|Monthly review')throw new Error('Flow survey subtab order mismatch: '+JSON.stringify(surveyTabs));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',false));
  const dataTabs=(await page.locator('#pwSecondaryNav button').allTextContents()).map(x=>x.trim());
  if(dataTabs.join('|')!=='Time series')throw new Error('Data workspace must be one continuous Time series workflow: '+JSON.stringify(dataTabs));
  const unifiedData=await page.evaluate(()=>{
    const visible=el=>Boolean(el)&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).display!=='none';
    return {
      setup:visible(document.querySelector('#pwDataSetupSurface')),
      sources:visible(document.querySelector('.source-panel')),
      mapping:visible(document.querySelector('.mapping-panel')),
      graph:visible(document.querySelector('#timeChart')),
      standaloneEvents:visible(document.querySelector('#pwTimeSeriesEventSurface')),
      eventParent:document.querySelector('#runRainEventsBtn')?.closest('#pwTimeSeriesEventSurface')?.id||null,
    };
  });
  if(!unifiedData.setup||!unifiedData.sources||!unifiedData.mapping||!unifiedData.graph||!unifiedData.standaloneEvents||unifiedData.eventParent!=='pwTimeSeriesEventSurface')throw new Error('Upload → assign → graph → standalone WAPUG must share the Data / time series workspace: '+JSON.stringify(unifiedData));
  const wapugPresets=await page.evaluate(()=>{
    const select=document.querySelector('#rainCriteriaMode');
    const values=[...select.options].map(x=>x.value);
    select.value='wapug-under50';select.dispatchEvent(new Event('change',{bubbles:true}));
    const under=window.__ICM_WORKBENCH__.appliedRainCriteria?.();
    const underVisible={streak:document.querySelector('#rainIntensityDuration').value,duration:document.querySelector('#rainEventDuration').value};
    select.value='wapug';select.dispatchEvent(new Event('change',{bubbles:true}));
    const over=window.__ICM_WORKBENCH__.appliedRainCriteria?.();
    const overVisible={streak:document.querySelector('#rainIntensityDuration').value,duration:document.querySelector('#rainEventDuration').value};
    return {values,under,over,underVisible,overVisible};
  });
  if(wapugPresets.values.join('|')!=='wapug|wapug-under50|manual'||wapugPresets.under?.minimum_intensity_duration_min!==4||wapugPresets.under?.minimum_event_duration_min!==30||wapugPresets.over?.minimum_intensity_duration_min!==6||wapugPresets.over?.minimum_event_duration_min!==60||wapugPresets.underVisible.streak!=='4'||wapugPresets.underVisible.duration!=='30'||wapugPresets.overVisible.streak!=='6'||wapugPresets.overVisible.duration!=='60')throw new Error('Standalone WAPUG population presets are incorrect or visually inconsistent: '+JSON.stringify(wapugPresets));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('reports','report-generation',false));
  const reportTabs=(await page.locator('#pwSecondaryNav button').allTextContents()).map(x=>x.trim());
  if(reportTabs[0]!=='Report generation')throw new Error('Reports must land on Report generation first: '+JSON.stringify(reportTabs));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('verification','storage',false));
  const migrated=await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.route());
  if(migrated.workspace!=='spills'||migrated.page!=='storage')throw new Error('Legacy Storage route did not migrate: '+JSON.stringify(migrated));
  const productTitle=((await page.locator('.pw-brand-title').textContent())||'').trim();
  if(productTitle!=='HydraBench')throw new Error('Product wordmark must be HydraBench, got '+JSON.stringify(productTitle));
  if(await page.locator('#pwBrandToggle').count()!==1)throw new Error('Navigation rail needs an explicit collapse/expand control.');
  if(await page.locator('[data-pw-page="provenance"]').count()!==0)throw new Error('User-facing provenance route should be removed.');

  // Navigation is expanded by default on every route. Focus canvas remains
  // available only as an explicit user choice.
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',false));
  const defaultLayout=await page.evaluate(()=>({
    focus:document.body.classList.contains('pw-focus-canvas'),
    rail:document.querySelector('.pw-rail')?.getBoundingClientRect().width||0,
    labelled:[...document.querySelectorAll('.pw-primary-nav .pw-nav-label')].every(x=>getComputedStyle(x).display!=='none'),
    railToggleHidden:!document.querySelector('#pwBrandToggle')?.getClientRects().length,
    scopebarCount:document.querySelectorAll('#pwScopebar,.pw-scopebar').length
  }));
  if(defaultLayout.focus||defaultLayout.rail<180||!defaultLayout.labelled||defaultLayout.railToggleHidden||defaultLayout.scopebarCount!==0)throw new Error('Every route must default to expanded labelled navigation without the global analysis scope strip: '+JSON.stringify(defaultLayout));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.setFocus(true));
  await page.waitForFunction(()=>document.body.classList.contains('pw-focus-canvas'));
  const explicitFocus=await page.evaluate(()=>({
    focus:document.body.classList.contains('pw-focus-canvas'),
    rail:document.querySelector('.pw-rail')?.getBoundingClientRect().width||0,
    railToggleHidden:!document.querySelector('#pwBrandToggle')?.getClientRects().length
  }));
  if(!explicitFocus.focus||explicitFocus.rail>90||explicitFocus.railToggleHidden)throw new Error('Explicit Focus canvas did not maximise the analytical workspace: '+JSON.stringify(explicitFocus));
  const graphDominance=await page.evaluate(()=>({
    viewport:document.documentElement.clientWidth,
    panel:document.querySelector('#tab-graph>.panel')?.getBoundingClientRect().width||0,
    chart:document.querySelector('#timeChart')?.getBoundingClientRect().width||0
  }));
  if(graphDominance.panel/graphDominance.viewport<0.82||graphDominance.chart/graphDominance.viewport<0.78)throw new Error('Explicit focused graph workspace is not sufficiently dominant: '+JSON.stringify(graphDominance));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.setFocus(false));
  await page.waitForFunction(()=>!document.body.classList.contains('pw-focus-canvas'));
  const railExpanded=await page.locator('.pw-rail').evaluate(el=>el.getBoundingClientRect().width);
  if(railExpanded<180)throw new Error('Standard layout did not restore labelled navigation width: '+railExpanded);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.click('#pwBrandToggle');
  const railCollapsed=await page.locator('.pw-rail').evaluate(el=>el.getBoundingClientRect().width);
  if(!(railCollapsed<railExpanded))throw new Error('Rail collapse control did not reduce navigation width: '+JSON.stringify({railExpanded,railCollapsed}));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','fdv-check',false));
  const railAfterRoute=await page.locator('.pw-rail').evaluate(el=>el.getBoundingClientRect().width);
  if(Math.abs(railAfterRoute-railCollapsed)>2)throw new Error('Route change mutated the user-selected rail collapse state: '+JSON.stringify({railCollapsed,railAfterRoute}));
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.click('#pwBrandToggle');
  const inspectorContainment=await page.evaluate(()=>{
    const inspector=document.querySelector('#pwInspector'),toolbar=document.querySelector('#v2GraphToolbar');
    return{inspectorClient:inspector?.clientWidth||0,inspectorScroll:inspector?.scrollWidth||0,toolbarClient:toolbar?.clientWidth||0,toolbarScroll:toolbar?.scrollWidth||0};
  });
  if(inspectorContainment.inspectorScroll>inspectorContainment.inspectorClient+1||inspectorContainment.toolbarScroll>inspectorContainment.toolbarClient+1)throw new Error('Docked time-series Inspector controls overflow horizontally: '+JSON.stringify(inspectorContainment));

  // Refinement acceptance: shared legacy tabs must expose only the surface owned by the selected route.
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','volume-balance',false));
  const continuityComposition=await page.evaluate(()=>{
    const visible=el=>Boolean(el)&&!el.hidden&&el.getClientRects().length>0;
    return{
      balance:visible(document.querySelector('#surveyBalancePanel')),
      completeSurvey:visible(document.querySelector('#completeSurveyPanel')),
      rawHealth:visible(document.querySelector('#healthBody')?.closest('.table-wrap')),
      professional:visible(document.querySelector('.survey-professional')),
    };
  });
  if(!continuityComposition.balance||continuityComposition.completeSurvey||continuityComposition.rawHealth||continuityComposition.professional)throw new Error('Flow continuity route ownership is incorrect: '+JSON.stringify(continuityComposition));

  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','fdv-check',false));
  if(await page.locator('#pwDataHealthSummary').count()!==1)throw new Error('FDV check must lead with a monitor/source triage summary before raw channel/week detail.');
  const healthComposition=await page.evaluate(()=>({
    summaryVisible:getComputedStyle(document.querySelector('#pwDataHealthSummary')).display!=='none',
    rawInsideDetails:Boolean(document.querySelector('#pwDataHealthDetails #healthBody')),
  }));
  if(!healthComposition.summaryVisible||!healthComposition.rawInsideDetails)throw new Error('FDV check summary/detail composition is incomplete: '+JSON.stringify(healthComposition));

  console.log('SHELL STEP review ledger and monthly evidence');
  const reviewLayer=await page.evaluate(()=>{
    const survey=window.__ICM_WORKBENCH__.survey;
    survey.balance=null;
    survey.reviews={};
    survey.batchSignature=window.__ICM_WORKBENCH__.surveyDependencySignature('complete');
    survey.balanceSignature='balance-sig-a';
    const balanceRow={week_ending:'2026-09-06',downstream_monitor:'FM03',upstream_monitors:['FM01','FM02'],rag:'Red',balance_ratio:1.42,recommendation:'Investigate FM03 and upstream support.'};
    survey.batch={
      monitors:[{monitor:'SM-Overflow',status:'complete',rain_gauge:'RG01',diameter_mm:600,weekly:{weeks:[{week_ending:'2026-09-06',rag:'Red',decision_path:'Automated low-response flag'}]},event_response:{rows:[]},contracts:{}}],
      network:{
        gauge_count:1,
        criteria:{minimum_operational_gauges:1,spatial_cv_limit_percent:40},
        gauge_summary:[{gauge:'RG01',status:'Amber',operational_coverage_percent:88,event_strike_count:1,current_dynamic_status:'Review'}],
        gauge_weekly:[{gauge:'RG01',week_ending:'2026-09-06',rag:'Amber'}],
        candidate_wapug_events:[{event:1,start:'2026-09-05T12:00:00',end:'2026-09-05T14:00:00',mean_depth_mm:8.2,spatial_cv_percent:52,operational_gauges:1,qualifies_network_wapug:false}],
        qualified_wapug_events:[]
      },
      volume_balance:{rows:[balanceRow],summary:{Green:0,Amber:0,Red:1,Grey:0}},
      analysis_controls:{}
    };
    window.__ICM_WORKBENCH__.workflow26.render();

    const wf=window.__ICM_WORKBENCH__.workflow26;
    const monitorWeekKey=wf.weekKey('SM-Overflow',survey.batch.monitors[0].weekly.weeks[0]);
    const gaugeWeekKey=wf.weekKey('RG01',survey.batch.network.gauge_weekly[0]);
    let monitorMissingReason=false,gaugeMissingReason=false;
    try{wf.applyWeeklyReview('monitor-week','SM-Overflow',monitorWeekKey,'Green','','AS');}catch{monitorMissingReason=true;}
    try{wf.applyWeeklyReview('gauge-week','RG01',gaugeWeekKey,'Green','','AS');}catch{gaugeMissingReason=true;}

    wf.applyWeeklyReview('monitor-week','SM-Overflow',monitorWeekKey,'Green','Monitor installed on overflow link; intermittent response is expected.','AS');
    window.__ICM_WORKBENCH__.workflow26.saveMonitorComment('SM-Overflow','Tidal impact noted; pumping influence noted.','AS');
    const savedComment=window.__ICM_WORKBENCH__.workflow26.monitorComment('SM-Overflow');
    const originalSignature=survey.batchSignature;
    survey.batchSignature=window.__ICM_WORKBENCH__.surveyDependencySignature('complete');
    const monthlyHtml=window.__ICM_WORKBENCH__.workflow26.monthlyReportHtml();
    const workspaceComment=workspaceObject()?.survey?.monitor_comments?.['SM-Overflow']||null;
    survey.batchSignature=originalSignature;
    wf.applyWeeklyReview('gauge-week','RG01',gaugeWeekKey,'Green','Nearby gauges and site inspection confirm the logger remained representative.','AS');
    const balanceKey=window.__ICM_WORKBENCH__.workflow26.balanceRowKey(balanceRow);
    window.__ICM_WORKBENCH__.workflow26.applyReview('balance',balanceKey,'Red','Amber','Known lateral inflow explains part of the imbalance; retain investigation action.','AS');

    const boundaryMonthlyStatus=window.__ICM_WORKBENCH__.workflow26.calculatedMonitorStatus({
      monitor:'Boundary-Test',
      status:'complete',
      weekly:{weeks:[
        {start:'2026-02-01T00:00:00',end:'2026-02-01T23:58:00',rag:'Amber'},
        {start:'2026-02-02T00:00:00',end:'2026-02-08T23:58:00',rag:'Green'}
      ]}
    });
    const monitorCurrent=window.__ICM_WORKBENCH__.workflow26.reviewedMonitorState(survey.batch.monitors[0]);
    const gaugeCurrent=window.__ICM_WORKBENCH__.workflow26.reviewedGaugeState(survey.batch.network.gauge_summary[0]);
    const balanceCurrent=window.__ICM_WORKBENCH__.workflow26.reviewedBalanceState(balanceRow);

    survey.batchSignature='survey-sig-b';
    survey.balanceSignature='balance-sig-b';
    const monitorSignatureChanged=window.__ICM_WORKBENCH__.workflow26.reviewedMonitorState(survey.batch.monitors[0]);
    const gaugeSignatureChanged=window.__ICM_WORKBENCH__.workflow26.reviewedGaugeState(survey.batch.network.gauge_summary[0]);
    const balanceSignatureChanged=window.__ICM_WORKBENCH__.workflow26.reviewedBalanceState(balanceRow);

    survey.batch.monitors[0].weekly.weeks[0].rag='Amber';
    survey.batch.network.gauge_summary[0].status='Green';
    survey.batch.network.gauge_weekly[0].rag='Green';
    balanceRow.rag='Amber';
    window.__ICM_WORKBENCH__.workflow26.render();

    const monitorChanged=window.__ICM_WORKBENCH__.workflow26.reviewedMonitorState(survey.batch.monitors[0]);
    const gaugeChanged=window.__ICM_WORKBENCH__.workflow26.reviewedGaugeState(survey.batch.network.gauge_summary[0]);
    const balanceChanged=window.__ICM_WORKBENCH__.workflow26.reviewedBalanceState(balanceRow);
    const retained=JSON.parse(JSON.stringify(survey.reviews));
    const retainedWeekly=Boolean(retained['monitor-week:'+monitorWeekKey]?.reason&&retained['gauge-week:'+gaugeWeekKey]?.reason);

    window.__ICM_WORKBENCH__.workflow26.revertReview('monitor-week',monitorWeekKey);
    window.__ICM_WORKBENCH__.workflow26.revertReview('gauge-week',gaugeWeekKey);
    window.__ICM_WORKBENCH__.workflow26.revertReview('balance',balanceKey);

    return {
      monitorMissingReason,gaugeMissingReason,
      savedComment,workspaceComment,boundaryMonthlyStatus,
      monthlyCommentIncluded:monthlyHtml.includes('Tidal impact noted; pumping influence noted.'),
      monthlyWapugRejectionIncluded:monthlyHtml.includes('Not qualified')&&monthlyHtml.includes('spatial CV')&&monthlyHtml.includes('52'),
      monthlyPdfButton:Boolean(document.querySelector('#surveyMonthlyPdfBtn')),
      monitorCurrent,gaugeCurrent,balanceCurrent,
      monitorSignatureChanged,gaugeSignatureChanged,balanceSignatureChanged,
      monitorChanged,gaugeChanged,balanceChanged,retained,retainedWeekly,
      headerVisible:Boolean(document.querySelector('#surveyReviewHeader')?.getClientRects().length),
      monitorDetail:Boolean(document.querySelector('#surveyMonitorDetail')),
      gaugeDetail:Boolean(document.querySelector('#surveyGaugeDetail')),
      balanceDetail:Boolean(document.querySelector('#surveyBalanceReviewDetail')),
    };
  });
  if(
    !reviewLayer.monitorMissingReason||!reviewLayer.gaugeMissingReason||
    reviewLayer.savedComment?.text!=='Tidal impact noted; pumping influence noted.'||
    reviewLayer.workspaceComment?.text!=='Tidal impact noted; pumping influence noted.'||
    reviewLayer.boundaryMonthlyStatus!=='Green'||
    !reviewLayer.monthlyCommentIncluded||!reviewLayer.monthlyWapugRejectionIncluded||!reviewLayer.monthlyPdfButton||
    !reviewLayer.monitorCurrent.review_current||reviewLayer.monitorCurrent.reviewed!=='Green'||
    !reviewLayer.gaugeCurrent.review_current||reviewLayer.gaugeCurrent.reviewed!=='Green'||
    !reviewLayer.balanceCurrent.review_current||reviewLayer.balanceCurrent.reviewed!=='Amber'||
    reviewLayer.monitorSignatureChanged.review_current||reviewLayer.monitorSignatureChanged.reviewed!=='Red'||
    reviewLayer.gaugeSignatureChanged.review_current||reviewLayer.gaugeSignatureChanged.reviewed!=='Amber'||
    reviewLayer.balanceSignatureChanged.review_current||reviewLayer.balanceSignatureChanged.reviewed!=='Red'||
    reviewLayer.monitorChanged.review_current||reviewLayer.monitorChanged.reviewed!=='Amber'||
    reviewLayer.gaugeChanged.review_current||reviewLayer.gaugeChanged.reviewed!=='Green'||
    reviewLayer.balanceChanged.review_current||reviewLayer.balanceChanged.reviewed!=='Amber'||
    !reviewLayer.retainedWeekly||
    !reviewLayer.headerVisible||!reviewLayer.monitorDetail||!reviewLayer.gaugeDetail||!reviewLayer.balanceDetail
  )throw new Error('Engineer review / stale-review safeguards failed: '+JSON.stringify(reviewLayer));

  console.log('SHELL STEP rainfall route');
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','rainfall-check',false));
  const rainfallSeparation=await page.evaluate(()=>{
    const visible=el=>Boolean(el)&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).display!=='none';
    return {
      flowSurveyRain:visible(document.querySelector('#surveyRainfallReview')),
      statusHeader:visible(document.querySelector('#surveyReviewHeader')),
      standaloneTimeSeriesEvents:visible(document.querySelector('#pwTimeSeriesEventSurface')),
    };
  });
  if(!rainfallSeparation.flowSurveyRain||!rainfallSeparation.statusHeader||rainfallSeparation.standaloneTimeSeriesEvents)throw new Error('Flow survey rainfall and standalone Time series WAPUG state/surfaces are not separated: '+JSON.stringify(rainfallSeparation));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','fdv-check',false));
  console.log('SHELL STEP typography');
  const typeScale=await page.evaluate(()=>({
    title:Number.parseFloat(getComputedStyle(document.querySelector('.pw-page-title')).fontSize),
    section:Number.parseFloat(getComputedStyle(document.querySelector('.panel-head h2')).fontSize),
    subsection:Number.parseFloat(getComputedStyle(document.querySelector('h3')).fontSize),
    nav:Number.parseFloat(getComputedStyle(document.querySelector('.pw-primary-nav button')).fontSize),
    secondary:Number.parseFloat(getComputedStyle(document.querySelector('.pw-secondary-nav button')).fontSize),
    tableHeading:Number.parseFloat(getComputedStyle(document.querySelector('#pwDataHealthSummary th')).fontSize),
  }));
  if(typeScale.title<24||typeScale.section<20||typeScale.subsection<16||typeScale.nav<15||typeScale.secondary>13||typeScale.nav<=typeScale.secondary||typeScale.tableHeading<13)throw new Error('Precision typography hierarchy is below the strict PR25 minimums: '+JSON.stringify(typeScale));

  const rhythm=await page.evaluate(()=>{
    const values={};
    const take=(name,el,props)=>{const s=getComputedStyle(el);for(const prop of props)values[name+'.'+prop]=Number.parseFloat(s[prop]);};
    take('workarea',document.querySelector('.pw-workarea'),['gap','paddingTop','paddingBottom']);
    take('context',document.querySelector('.pw-context'),['gap','paddingTop','paddingBottom']);
    take('primaryNav',document.querySelector('.pw-primary-nav'),['gap']);
    take('panel',document.querySelector('.panel'),['paddingTop','paddingRight','paddingBottom','paddingLeft']);
    take('button',document.querySelector('.btn'),['paddingTop','paddingRight','paddingBottom','paddingLeft']);
    return values;
  });
  const rhythmFailures=Object.entries(rhythm).filter(([,v])=>Number.isFinite(v)&&v!==0&&Math.round(v)%4!==0);
  if(rhythmFailures.length)throw new Error('PR25 spacing rhythm must resolve to 8px base / 4px micro-spacing on structural surfaces: '+JSON.stringify({rhythm,rhythmFailures}));

  console.log('SHELL STEP stylesheet spacing');
  const precisionCss=await (await fetch(new URL('assets/precision-workbench.css',baseUrl))).text();
  const stylesheetRhythmFailures=[];
  for(const match of precisionCss.matchAll(/(?:^|[;{])\s*(gap|padding(?:-(?:top|right|bottom|left))?|margin(?:-(?:top|right|bottom|left))?)\s*:\s*([^;}]+)/gm)){
    const bad=[...match[2].matchAll(/(\d+(?:\.\d+)?)px/g)].map(x=>Number(x[1])).filter(n=>n!==0&&n%4!==0);
    if(bad.length)stylesheetRhythmFailures.push({property:match[1],value:match[2].trim(),bad});
  }
  if(stylesheetRhythmFailures.length)throw new Error('Precision stylesheet contains spacing outside the 8px base / 4px micro rhythm: '+JSON.stringify(stylesheetRhythmFailures));

  console.log('SHELL STEP primary actions');
  const primaryRoutes=[
    ['survey','fdv-check','runCompleteSurveyBtn'],
    ['survey','volume-balance','runCompleteSurveyBtn'],
    ['survey','rainfall-check','runCompleteSurveyBtn'],
    ['graphs','comparison','runCompareBtn'],
    ['graphs','rating','runRatingBtn'],
    ['graphs','dwf','runDwfBtn'],
    ['spills','storage','runStorageBtn'],
    ['spills','assessment','runSpillsBtn'],
    ['reports','report-generation','downloadReportBtn'],
  ];
  for(const [workspace,route,expected] of primaryRoutes){
    await page.evaluate(([w,p])=>window.__ICM_PRECISION_WORKBENCH__.navigate(w,p,false),[workspace,route]);
    await page.waitForTimeout(20);
    const visiblePrimary=await page.locator('.btn.primary').evaluateAll(nodes=>nodes.filter(el=>!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).display!=='none').map(el=>el.id).filter(Boolean));
    if(visiblePrimary.length!==1||visiblePrimary[0]!==expected){
      const routeState=await page.evaluate(expectedId=>{
        const describe=el=>el?{id:el.id,classes:el.className,hidden:el.hidden,display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility,rects:el.getClientRects().length}:null;
        const target=document.getElementById(expectedId);
        return {body:document.body.className,target:describe(target),ancestors:target?[...function*(){let el=target.parentElement;while(el){yield describe(el);el=el.parentElement;}}()]:[]};
      },expected);
      throw new Error('Route must expose exactly one obvious primary action: '+JSON.stringify({workspace,route,expected,visiblePrimary,routeState}));
    }
  }

  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('spills','storage',false));
  const verificationContainment=await page.evaluate(()=>{
    const state=(id,selector)=>{const root=document.getElementById(id);const el=selector?root?.querySelector(selector):root;const css=el?getComputedStyle(el):null;return {id,selector:selector||null,hidden:el?.hidden??null,display:css?.display??null,visibility:css?.visibility??null,rects:el?.getClientRects().length??0};};
    return {comparison:state('tab-compare',':scope > .panel'),storage:state('tab-storage')};
  });
  if(verificationContainment.comparison.rects!==0||verificationContainment.comparison.display!=='none'||verificationContainment.storage.rects===0){
    throw new Error('Storage route must contain the legacy comparison surface: '+JSON.stringify(verificationContainment));
  }

  console.log('SHELL STEP responsive surfaces');
  const quietSurfaces=await page.evaluate(()=>{
    const inspect=(workspace,route,selector)=>{
      window.__ICM_PRECISION_WORKBENCH__.navigate(workspace,route,false);
      const el=document.querySelector(selector);const s=el?getComputedStyle(el):null;
      return {workspace,route,selector,exists:Boolean(el),shadow:s?.boxShadow||'',overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
    };
    return [
      inspect('data','time-series','#tab-graph>.panel'),
      inspect('survey','rainfall-check','#surveyRainfallReview'),
      inspect('graphs','comparison','#tab-compare>.panel'),
      inspect('spills','storage','#tab-storage>.panel'),
      inspect('spills','assessment','#tab-spills>.panel'),
      inspect('reports','report-generation','#tab-workspace>.panel'),
    ];
  });
  const noisySurface=quietSurfaces.find(x=>!x.exists||x.overflow>1||(x.shadow&&x.shadow!=='none'));
  if(noisySurface)throw new Error('Major route surface violates quiet-surface containment: '+JSON.stringify({noisySurface,quietSurfaces}));

  const inspectorText=(await page.locator('#pwInspectorBody').textContent())||'';
  if(inspectorText.includes('Live context'))throw new Error('Inspector must not present the hard-coded Live context result state.');

  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('reports','report-generation',false));
  const reportComposition=await page.evaluate(()=>{
    const visible=el=>Boolean(el)&&!el.hidden&&el.getClientRects().length>0;
    return{
      builder:visible(document.querySelector('#pwReportBuilderSurface')),
      workspace:visible(document.querySelector('#pwWorkspaceSurface')),
      readiness:visible(document.querySelector('#reportPreflight')),
      options:visible(document.querySelector('#pwReportOptions')),
      scenarioSelect:visible(document.querySelector('#reportScenarioSelect')),
      scatterScale:visible(document.querySelector('#reportScatterScale')),
      reportExport:visible(document.querySelector('#downloadReportBtn')),
      workspaceExport:visible(document.querySelector('#downloadWorkspaceBtn')),
    };
  });
  if(!reportComposition.builder||reportComposition.workspace||!reportComposition.readiness||!reportComposition.options||!reportComposition.scenarioSelect||!reportComposition.scatterScale||!reportComposition.reportExport||reportComposition.workspaceExport)throw new Error('Report builder ownership/options are incorrect: '+JSON.stringify(reportComposition));
  // 683×384 is the CSS-pixel layout equivalent of a 1366×768 viewport at
  // 200% browser zoom. Keep it alongside the native desktop window sizes.
  for(const size of [{width:1366,height:768},{width:1487,height:1058},{width:1920,height:1080},{width:1024,height:844},{width:683,height:384}]){
    await page.setViewportSize(size);
    await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('data','sources',false));
    const layout=await page.evaluate(()=>({
      overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
      sourceVisible:getComputedStyle(document.querySelector('.source-panel')).display!=='none',
      railVisible:getComputedStyle(document.querySelector('.pw-rail')).display!=='none',
      overflowElements:[...document.querySelectorAll('body *')].map(el=>{const r=el.getBoundingClientRect();return {tag:el.tagName,id:el.id,classes:el.className,right:Math.round(r.right),width:Math.round(r.width),scrollWidth:el.scrollWidth};}).filter(x=>x.right>document.documentElement.clientWidth+1).sort((a,b)=>b.right-a.right).slice(0,8)
    }));
    if(layout.overflow>1||!layout.sourceVisible||!layout.railVisible)throw new Error('Responsive shell failure '+size.width+'x'+size.height+': '+JSON.stringify(layout));
  }
  await page.setViewportSize({width:683,height:384});
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('reports','report-generation',false));
  const zoom200=await page.evaluate(()=>({
    overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    reportButtonVisible:Boolean(document.querySelector('#downloadReportBtn')?.getClientRects().length),
    secondaryNavVisible:Boolean(document.querySelector('#pwSecondaryNav')?.getClientRects().length),
    menuVisible:Boolean(document.querySelector('#pwBrandToggle')?.getClientRects().length),
  }));
  if(zoom200.overflow>1||!zoom200.reportButtonVisible||!zoom200.secondaryNavVisible||!zoom200.menuVisible)throw new Error('200% zoom-equivalent layout lost navigation or report actions: '+JSON.stringify(zoom200));
  await page.setViewportSize({width:1440,height:1000});

  // Browser history must restore canonical Precision routes, not only the URL.
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('data','sources',true));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','rainfall-check',true));
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('reports','report-generation',true));
  await page.goBack({waitUntil:'commit'});
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().workspace==='survey'&&window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='rainfall-check');
  await page.goBack({waitUntil:'commit'});
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().workspace==='data'&&window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='time-series');
  await page.goForward({waitUntil:'commit'});
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().workspace==='survey'&&window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='rainfall-check');

  // Secondary workspaces support deterministic keyboard order and visible focus.
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','fdv-check',false));
  await page.locator('#pwSecondaryNav button').first().focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='rainfall-check');
  const keyboardFocus=await page.evaluate(()=>({
    page:window.__ICM_PRECISION_WORKBENCH__.route().page,
    activeText:document.activeElement?.textContent?.trim()||'',
    outline:getComputedStyle(document.activeElement).outlineStyle,
    outlineWidth:getComputedStyle(document.activeElement).outlineWidth,
  }));
  if(keyboardFocus.activeText!=='Rainfall check'||keyboardFocus.outline==='none'||Number.parseFloat(keyboardFocus.outlineWidth||'0')<=0)throw new Error('Keyboard subtab focus/navigation failed: '+JSON.stringify(keyboardFocus));
  await page.keyboard.press('End');
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='monthly-review');
  await page.keyboard.press('Home');
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='fdv-check');

  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('survey','fdv-check',true));
  await page.waitForFunction(()=>location.hash==='#/survey/fdv-check');
  if((await page.locator('#pwPageTitle').textContent())?.trim()!=='FDV check')throw new Error('Canonical FDV check deep-link title mismatch');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='fdv-check',null,{timeout:30000});
  // Legacy PR25-era deep links remain accepted, but resolve to the new canonical route.
  await page.evaluate(()=>{location.hash='#/survey/data-health';});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.route?.().page==='fdv-check',null,{timeout:30000});
  if((await page.locator('#pwPageTitle').textContent())?.trim()!=='FDV check')throw new Error('Legacy Data Health deep link did not migrate to FDV check.');
  if(errors.length)throw new Error('Browser errors: '+errors.join(' | '));
  console.log(browserName+' Precision Workbench shell acceptance passed.');
}finally{
  await browser.close();
}
