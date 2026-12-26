// Normal synthetic FDV/R/workbook imports and actual complete/balance engines.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, firefox } from "playwright";
import {
  browserLaunchOptions,
  browserContextOptions,
} from "./browser-environment.mjs";
import { installPrivacyGuard } from "./privacy-network.mjs";
import { writeEvidence } from "./evidence-output.mjs";
import XLSX from "../vendor/sheetjs-0.20.3/xlsx.full.min.js";
const base = process.env.ICM_BASE_URL || "http://127.0.0.1:8008/";
const browserName = process.env.ICM_BROWSER || "chromium";
const coldWaitMs=Number(process.env.ICM_COLD_WAIT_MS||240000);
const browser = await { chromium, firefox }[browserName].launch(
  browserLaunchOptions(),
);
const outcomes = [];
const failures=[];
const verify=(name,actual,expected)=>{const pass=actual===expected;console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
const record = (route, control, expected, observed) => {
  outcomes.push({
    route: "survey/" + route,
    control,
    status: "PASS",
    expected,
    observed,
  });
  console.log(
    "SURVEY_PROCESS_PASS " + browserName + " " + route + " " + control,
  );
};
try {
  const context = await browser.newContext({
    ...browserContextOptions(),
    acceptDownloads: true,
    viewport: { width: 1440, height: 1000 },
  });
  const guard = installPrivacyGuard(context, base),
    page = await context.newPage(),
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await guard.navigate(page, base);
  await page.waitForFunction(() => window.__ICM_WORKBENCH__?.workflow26);
  assert.equal(
    await page.locator('meta[name="icm-build-sha"]').getAttribute("content"),
    process.env.GITHUB_SHA,
  );
  const noPopup=async label=>{
    const before=context.pages().length;
    const result=await page.evaluate(async()=>{
      let opened=0,original=window.open;
      window.open=function(...args){opened++;return original.apply(this,args)};
      try{await window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf();return {opened,error:null};}
      catch(error){return {opened,error:String(error.message)};}
      finally{window.open=original;}
    });
    verify(label+' rejects',Boolean(result.error),true);
    verify(label+' no popup',result.opened,0);
    for(const extra of context.pages().slice(before))await extra.close();
  };
  await noPopup('Before run');
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  const count = 2016,
    upstream = Array.from({ length: count + 1 }, (_, i) =>
      Number((0.1 + 0.01 * Math.sin((2 * Math.PI * i) / 288)).toFixed(6)),
    );
  const expectedUp = upstream
    .slice(1)
    .reduce((sum, value, i) => sum + (upstream[i] + value) * 150, 0);
  const fdv = (name, multiplier) => ({
    name: name + ".fdv",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "**IDENTIFIER: 1," +
        name +
        "\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,m3/s,m,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 5\n*CEND\n" +
        upstream
          .map(
            (flow, i) =>
              (flow * multiplier).toFixed(6) +
              " " +
              (0.25 + 0.025 * Math.sin((2 * Math.PI * i) / 288) + (i>=2*288&&i%288>=100&&i%288<136?0.15:0)).toFixed(6) +
              " " +
              (0.5 + 0.12 * Math.cos((2 * Math.PI * i) / 288) + (i>=2*288&&i%288>=100&&i%288<136?0.20:0)).toFixed(6),
          )
          .join("\n") +
        "\n",
    ),
  });
  // Retain two genuinely dry antecedent days before the first event so the
  // positive qualification fixture has full dry 24 h DWF plus 12 h rainfall support.
  const rain = {
    name: "RG01.R",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601050000 2601120000 5\n*CEND\n" +
        Array.from({ length: count }, (_, i) =>
          i >= 2 * 288 && i < 6 * 288 && i % 288 >= 96 && i % 288 < 120 ? "12" : "0",
        ).join(" ") +
        "\n",
    ),
  };
  await page.setInputFiles("#fileInput", [
    fdv("FM01", 1),
    fdv("FM02", 1),
    fdv("FM03", 2),
    rain,
  ]);
  await page.waitForFunction(
    () =>
      state.files.size === 4 &&
      [...state.files.values()].every((file) => file.status === "ready") &&
      !document.body.classList.contains("operation-busy"),
    null,
    { timeout: coldWaitMs },
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["FDV_Name", "RG", "Pipe Diameter (mm)", "Upstream Trace"],
      ["FM03", "RG02", 600, "FM01, FM02"],
      ["FM01", "RG01", 450, ""],
      ["FM02", "RG01", 450, ""],
    ]),
    "Associations",
  );
  await page.setInputFiles("#assocFileInput", {
    name: "fm_rg_assoc.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(XLSX.write(book, { type: "array", bookType: "xlsx" })),
  });
  await page.waitForFunction(
    () =>
      window.__ICM_WORKBENCH__.survey.association?.records?.length === 3 &&
      !document.body.classList.contains("operation-busy"),
    null,
    { timeout: 90000 },
  );
  const navigate = async (route) => {
    await page.evaluate(
      (route) =>
        window.__ICM_PRECISION_WORKBENCH__.navigate("survey", route, false),
      route,
    );
  };

  await navigate('monthly-review');
  const run=async()=>{
    await page.evaluate(()=>{const panel=document.getElementById('completeSurveyPanel');if(panel.classList.contains('tool-collapsed'))panel.querySelector('.tool-collapse-toggle').click();});
    const generation=await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.generation);
    await page.locator('#runCompleteSurveyBtn').click();
    await page.waitForFunction(g=>{const wb=window.__ICM_WORKBENCH__;return wb.survey.generation>g&&wb.surveyFresh('complete')&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled},generation,{timeout:coldWaitMs});
  };
  await run();
  const evidenceDir=process.env.ICM_EVIDENCE_DIR||'./test-results';
  const fsPath=evidenceDir+'/monthly-draft-'+browserName;
  await fs.mkdir(evidenceDir,{recursive:true});
  const report=async()=>page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,html=wb.workflow26.monthlyReportHtml(),doc=new DOMParser().parseFromString(html,'text/html');
    const sources=[...state.files.values()].map(f=>({name:f.displayName,hash:f.hash}));
    const row=wb.survey.balance.rows[0];
    return {html,title:doc.title,body:doc.body.textContent,watermark:!!doc.querySelector('.monthly-draft-watermark'),sources,associationHash:wb.survey.associationSource.sha256,monitor:wb.survey.batch.monitors.find(m=>m.monitor==='FM03'),balance:{ratio:row.balance_ratio,downstream:row.downstream_volume_m3,upstream:row.upstream_sum_m3,formal:row.formal_decision_eligible}};
  });
  function parseCsv(text){
 const rows=[];let row=[],part='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){part+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(part);part='';}else if(c==='\n'&&!quoted){row.push(part.replace(/\r$/,''));rows.push(row);row=[];part='';}else part+=c;}
 row.push(part.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);
 const headers=rows.shift();return rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]])));
}
  const evidenceCsv=async(scope,tag)=>{
    const btn=page.locator('#surveyEvidenceCsvBtn');await btn.click();
    await page.locator('#surveyCsvScope').selectOption(scope);
    await page.waitForFunction(()=>!document.getElementById('surveyCsvDownload').disabled,null,{timeout:20000});
    await page.screenshot({path:evidenceDir+'/survey-csv-'+tag+'.png'});
    const pending=page.waitForEvent('download');await page.locator('#surveyCsvDownload').click();
    const file=await pending;const path=evidenceDir+'/survey-csv-'+tag+'.csv';await file.saveAs(path);
    const rows=parseCsv(await fs.readFile(path,'utf8'));await page.locator('#surveyCsvCancel').click();
    verify(tag+' has exact scope fingerprint',rows.length>0&&rows.every(r=>/^[a-f0-9]{64}$/.test(r.applied_scope_sha256)&&r.scope===scope),true);
    verify(tag+' retains build provenance',rows.every(r=>r.build===process.env.GITHUB_SHA&&/^[a-f0-9]{64}$/.test(r.development_snapshot_sha256)),true);
    return {rows,filename:file.suggestedFilename()};
  };
  const draft=await report();
  verify('actual missing gauge produces partial monitor',draft.monitor.status,'partial');
  verify('independent balance remains formal',draft.balance.formal,true);
  assert(Math.abs(draft.balance.ratio-1)<1e-9);
  assert(Math.abs(draft.balance.downstream-2*expectedUp)<1e-7);
  verify('draft title',/DRAFT/.test(draft.title),true);
  verify('draft repeated page watermark element',draft.watermark,true);
  verify('draft explicitly names missing RG02',/RG02.*(?:missing|not loaded|not matched|unavailable)/i.test(draft.body),true);
  verify('draft explicitly names incomplete review',/unreviewed|review missing|no current review/i.test(draft.body),true);
  verify('source hashes all present',draft.sources.every(s=>s.hash&&draft.body.includes(s.hash))&&draft.body.includes(draft.associationHash),true);
  verify('build captured',draft.body.includes(process.env.GITHUB_SHA),true);
  if(process.env.ICM_DEV_PREVIEW==='1')verify('pinned baseline explicitly distinct from development provenance',draft.body.includes('Pinned baseline revision (not candidate build)')&&draft.body.includes('DEVELOPMENT ONLY; modified local candidate'),true);
  verify('balance values retained in report',draft.body.includes(expectedUp.toLocaleString(undefined,{maximumFractionDigits:3}))||draft.body.includes((2*expectedUp).toLocaleString(undefined,{maximumFractionDigits:3})),true);
  await fs.writeFile(fsPath+'.html',draft.html);
  const draftCsv=await evidenceCsv('monthly','missing-gauge');
  verify('missing gauge CSV explicitly draft each row',/DRAFT/.test(draftCsv.filename)&&draftCsv.rows.every(r=>r.qualification==='DRAFT / UNREVIEWED'&&r.draft_reasons.includes('RG02')),true);
  verify('missing gauge retains independent exact continuity',draftCsv.rows.some(r=>r.row_kind==='volume-balance'&&Math.abs(Number(r.downstream_m3)-2*expectedUp)<1e-7),true);
  const balanceCsv=await evidenceCsv('balance','independent-balance');
  verify('independent balance draft has no rainfall blockers',/DRAFT/.test(balanceCsv.filename)&&balanceCsv.rows.every(r=>!r.draft_reasons.includes('RG02')&&!r.row_kind.includes('gauge')),true);
  // Qualification is capability-sensitive, not a browser-name assumption.
  // When draft page-margin marking is unsupported, direct draft PDF must
  // reject before any popup. The same popup/race checks run later on a
  // genuinely qualified report, where the repeating DRAFT mark is unnecessary.
  const draftPdfSupported=(await page.locator('#surveyMonthlyPdfBtn').textContent())==='Export draft monthly PDF';
  const popupBlocker=async()=>page.evaluate(async()=>{
    const original=window.open;window.open=()=>null;
    try{await window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf();return false;}
    catch(err){return /blocked the monthly PDF window/i.test(err.message);}
    finally{window.open=original;}
  });
  if(draftPdfSupported)verify('popup blocker reported without output',await popupBlocker(),true);
  else{
    const unsupported=await page.evaluate(async()=>{
      const original=window.open;let opened=0;window.open=(...args)=>{opened++;return original.apply(window,args);};
      try{await window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf();return {rejected:false,opened};}
      catch(error){return {rejected:/cannot repeat the required draft marker/i.test(String(error.message)),opened};}
      finally{window.open=original;}
    });
    verify('native unsupported draft PDF explicitly rejected',unsupported.rejected,true);
    verify('native unsupported draft PDF opens no popup',unsupported.opened,0);
  }
  // Simulate a browser lacking page-margin-box CSSOM support; the same
  // user-facing action must offer local draft HTML instead of an unmarked PDF.
  await page.evaluate(()=>{window.__originalCSSSheet=window.CSSStyleSheet;window.CSSStyleSheet=class{constructor(){throw new Error('Unsupported test browser')}};window.__ICM_WORKBENCH__.workflow26.render();});
  const fallbackButton=page.locator('#surveyMonthlyPdfBtn');
  verify('unsupported print browser offers draft HTML',await fallbackButton.textContent(),'Download draft monthly HTML');
  const fallbackDownload=page.waitForEvent('download');await fallbackButton.click();
  const fallbackFile=await fallbackDownload;
  await fallbackFile.saveAs(evidenceDir+'/monthly-draft-html-fallback-'+browserName+'.html');
  verify('fallback filename explicitly draft',/DRAFT/.test(fallbackFile.suggestedFilename()),true);
  verify('downloaded fallback explicitly draft',(await fs.readFile(evidenceDir+'/monthly-draft-html-fallback-'+browserName+'.html','utf8')).includes('DRAFT / UNREVIEWED'),true);
  {
    const fallbackPage=await context.newPage();
    await fallbackPage.setContent(await fs.readFile(evidenceDir+'/monthly-draft-html-fallback-'+browserName+'.html','utf8'));
    verify('fallback retains screen evidence',await fallbackPage.locator('main.report').isVisible(),true);
    verify('fallback warning hidden on screen',await fallbackPage.locator('.monthly-fallback-print-warning').isVisible(),false);
    await fallbackPage.emulateMedia({media:'print'});
    verify('fallback print excludes all engineering evidence',await fallbackPage.locator('main.report').isVisible(),false);
    verify('fallback print shows explicit draft warning',await fallbackPage.locator('.monthly-fallback-print-warning').isVisible(),true);
    if(browserName==='chromium')await fallbackPage.pdf({path:evidenceDir+'/monthly-fallback-print-'+browserName+'.pdf',preferCSSPageSize:true,printBackground:true});
    await fallbackPage.close();
  }
  await page.evaluate(()=>{window.CSSStyleSheet=window.__originalCSSSheet;delete window.__originalCSSSheet;window.__ICM_WORKBENCH__.workflow26.render();});
  if(draft.watermark&&draftPdfSupported&&browserName==='chromium'){
    await page.evaluate(()=>{
      const original=window.open;
      window.open=function(...args){
        window.open=original;
        const popup=original.apply(this,args);
        popup.print=()=>{
          popup.dispatchEvent(new Event('beforeprint'));
          popup.monthlyIssued={armed:popup.document.body.hasAttribute('data-hb-print-issued'),
            receipt:popup.document.getElementById('hbPrintReceipt').textContent,
            watermark:Boolean(popup.document.querySelector('.monthly-draft-watermark'))};
          popup.dispatchEvent(new Event('afterprint'));
        };
        return popup;
      };
    });
    const opened=context.waitForEvent('page');
    await page.evaluate(()=>window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf());
    const popup=await opened;
    const issued=await popup.evaluate(()=>window.monthlyIssued);
    verify('monthly app print armed with draft watermark and frozen scope',Boolean(issued?.armed&&issued.watermark&&/Scope SHA-256 [a-f0-9]{64} · Basis frozen at issue/.test(issued.receipt)),true);
    await popup.emulateMedia({media:'print'});
    verify('unarmed monthly popup withholds evidence at subsequent native print',await popup.locator('#hbPrintWithheld').isVisible(),true);
    await popup.close();
  }
  const racePrint=async(value)=>page.evaluate(async(value)=>{
    // Test the actual late gate with a deliberately deferred font preparation.
    const originalDesign=window.HydraDesign,originalOpen=window.open;let release,opened,entered;
    const atFont=new Promise(resolve=>{entered=resolve;});
    window.HydraDesign={...originalDesign,prepareReportFont:()=>new Promise(resolve=>{release=resolve;entered();})};
    window.open=function(...args){opened=originalOpen.apply(this,args);return opened;};
    try{
      const pending=window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf();
      await Promise.race([atFont,pending]);
      const field=document.getElementById('surveyBalanceTolerance');field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));
      release?.();
      try{await pending;return {rejected:false,closed:!!opened?.closed};}
      catch(error){return {rejected:/changed before printing/i.test(error.message),closed:!!opened?.closed};}
    }finally{window.HydraDesign=originalDesign;window.open=originalOpen;}
  },value);
  if(draftPdfSupported){
    const raced=await racePrint('11');
    verify('late basis change rejects print after font wait',raced.rejected,true);
    verify('late basis change closes blank popup',raced.closed,true);
  } else {
    // Same real basis invalidation, with no unsupported draft print attempted.
    await page.evaluate(()=>{const field=document.getElementById('surveyBalanceTolerance');field.value='11';field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  await page.locator('#surveyAssessmentSettings').evaluate(el=>el.open=true);
  // Real input change from the race already invalidated the prior batch.
  await noPopup('Stale survey');
  verify('stale monthly and balance prevent evidence CSV',await page.locator('#surveyEvidenceCsvBtn').isDisabled(),true);
  // Now load the missing gauge and recalculate the same flow paths.
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  await page.setInputFiles('#fileInput',[{...rain,name:'RG02.R',buffer:Buffer.from(rain.buffer.toString().replace(/ 12(?= |\n)/g,' 10'))}]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===5&&!document.body.classList.contains('operation-busy'),null,{timeout:coldWaitMs});
  await navigate('monthly-review');
  // Hold a genuine worker request before dispatch to verify the active-run gate.
  await page.evaluate(()=>{const original=engine.call.bind(engine);window.__monthlyRunOriginal=original;engine.call=async(name,...args)=>{if(name==='professional_survey_batch_result')await new Promise(resolve=>{window.__monthlyRelease=resolve});return original(name,...args);};});
  const secondRun=run();
  await page.waitForFunction(()=>typeof window.__monthlyRelease==='function'&&document.getElementById('runCompleteSurveyBtn').disabled);
  await noPopup('Running assessment');
  await page.evaluate(()=>{window.__monthlyRelease();engine.call=window.__monthlyRunOriginal;delete window.__monthlyRelease;delete window.__monthlyRunOriginal;});
  await secondRun;
  const unreviewed=await report();verify('complete sources but unreviewed remains draft',/DRAFT/.test(unreviewed.title),true);
  const oneReview=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,m=wb.survey.batch.monitors[0],row=w.weekRows('monitor-week',m.monitor)[0];
    w.applyWeeklyReview('monitor-week',m.monitor,w.weekKey(m.monitor,row),'auto','Reviewed one synthetic week','QA reviewer');
    const q=w.monthlyReportQualification();return {reviewed:q.reviewed,required:q.required,status:q.status};
  });
  verify('one review cannot qualify other weeks',oneReview.status,'draft');
  verify('one review recorded without blanket override',oneReview.reviewed,1);
  const reviewState=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,s=wb.survey;
    const before={monitors:s.batch.monitors.map(m=>({id:m.monitor,status:m.status,weeks:m.weekly?.weeks?.map(r=>({start:r.start,end:r.end,rag:r.rag}))})),gauges:s.batch.network.gauge_weekly,balance:s.balance.rows.map(r=>({rag:r.rag,formal:r.formal_decision_eligible}))};
    // Exercise the real review API, not synthetic assignments to its ledger.
    for(const m of s.batch.monitors)for(const row of w.weekRows('monitor-week',m.monitor))w.applyWeeklyReview('monitor-week',m.monitor,w.weekKey(m.monitor,row),'auto','Reviewed synthetic QA','QA reviewer');
    for(const g of s.batch.network.gauge_summary){
      const rows=w.weekRows('gauge-week',g.gauge);
      for(const row of rows)w.applyWeeklyReview('gauge-week',g.gauge,w.weekKey(g.gauge,row),'auto','Reviewed synthetic rainfall','QA reviewer');
    }
    for(const row of s.balance.rows)w.applyReview('balance',w.balanceRowKey(row),row.rag,row.rag,'Reviewed synthetic continuity','QA reviewer');
    return before;
  });
  console.log('actual review fixture '+JSON.stringify(reviewState));
  console.log('actual final qualification '+JSON.stringify(await page.evaluate(()=>window.__ICM_WORKBENCH__.workflow26.monthlyReportQualification())));
  const reviewed=await report();
  verify('current complete and reviewed can qualify',!/DRAFT/.test(reviewed.title),true);
  const finalCsv=await evidenceCsv('monthly','reviewed');
  verify('reviewed CSV contains 12 supported event outcomes',finalCsv.rows.filter(r=>r.row_kind==='monitor-event-response').length,12);
  verify('reviewed CSV retains audit ledger and exact review hashes',!finalCsv.filename.includes('DRAFT')&&finalCsv.rows.filter(r=>r.row_kind==='review-ledger'&&/^[a-f0-9]{64}$/.test(r.review_scope_sha256)).length>=9,true);
  verify('event response CSV records every network rainfall source',finalCsv.rows.filter(r=>r.row_kind==='monitor-event-response').every(r=>JSON.parse(r.source_provenance_json).filter(s=>s.role==='Rainfall').length===2),true);
  verify('reviewed CSV ledger explicitly records identities',finalCsv.rows.filter(r=>r.row_kind==='review-ledger').every(r=>r.reviewer==='QA reviewer'&&r.reviewed_at),true);
  const nativeVolume=await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.balance.rows[0].downstream_volume_m3);
  verify('reviewed CSV serialized native continuity exact',Number(finalCsv.rows.find(r=>r.row_kind==='volume-balance').downstream_m3),nativeVolume);
  // Hold the actual generation frame at the last bounded batch. The app
  // still uses its real UI Cancel button and atomic download gate.
  await page.locator('#surveyEvidenceCsvBtn').click();
  await page.waitForFunction(()=>!document.getElementById('surveyCsvDownload').disabled);
  let cancelledFile=false;const listener=()=>{cancelledFile=true};page.on('download',listener);
  await page.evaluate(()=>{const original=window.requestAnimationFrame;window.__surveyCsvOriginalFrame=original;window.requestAnimationFrame=cb=>{if(!window.__surveyCsvReleaseFrame&&document.getElementById('surveyCsvStatus')?.textContent.startsWith('Preparing')){window.__surveyCsvReleaseFrame=()=>original.call(window,cb);return 0;}return original.call(window,cb);};});
  await page.locator('#surveyCsvDownload').click();
  await page.waitForFunction(()=>typeof window.__surveyCsvReleaseFrame==='function',null,{polling:100});
  await page.locator('#surveyCsvCancel').click();
  await page.evaluate(()=>{window.requestAnimationFrame=window.__surveyCsvOriginalFrame;window.__surveyCsvReleaseFrame();delete window.__surveyCsvReleaseFrame;delete window.__surveyCsvOriginalFrame;});
  await page.waitForFunction(()=>document.getElementById('surveyCsvStatus').textContent.includes('No file created'),null,{polling:100});
  verify('same-current cancel offers retry',await page.locator('#surveyCsvDownload').isEnabled(),true);
  verify('cancelled survey CSV emits no file',cancelledFile,false);
  page.off('download',listener);await page.locator('#surveyCsvCancel').click();
  verify('reviewed CSV no internal worker paths',finalCsv.rows.every(r=>!/\/data\//.test(r.raw_evidence_json)),true);
  const eventScope=await page.evaluate(()=>window.__ICM_WORKBENCH__.workflow26.monthlyReportQualification().event_response);
  verify('positive fixture has supported event-response outcomes',eventScope.status,'assessed');
  verify('positive fixture retains four full-window network events',eventScope.qualified===4&&eventScope.assessed===12&&eventScope.unavailable===0,true);
  verify('actual native positive rows all have complete support',await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.batch.monitors.every(m=>m.event_response.rows.every(r=>r.response_window_support_complete===true&&r.q_peak_window_support_complete===true&&r.depth_velocity_support_complete===true&&r.min_depth_pass!=null&&r.response_ratio_pass!=null))),true);
  verify('qualified report retains signed review identity',reviewed.body.includes('QA reviewer'),true);
  const future=await page.evaluate(()=>{const original=Date.now;Date.now=()=>original()-86400000;try{const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,m=wb.survey.batch.monitors[0],row=w.weekRows('monitor-week',m.monitor)[0];return {qualification:w.monthlyReportQualification().status,reviewCurrent:w.reviewedWeekState('monitor-week',m.monitor,row).review_current};}finally{Date.now=original;}});
  verify('future-dated review cannot qualify',future.qualification,'draft');
  verify('future-dated review is historical in workspace',future.reviewCurrent,false);
  const legacy=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,s=wb.survey,m=s.batch.monitors[0],row=w.weekRows('monitor-week',m.monitor)[0],key=w.weekKey(m.monitor,row);
    s.reviewLedger.push({kind:'monitor-week',subject:key,event_type:'review_migrated',event_id:'synthetic-unbound-history',calculated_status_at_review:row.rag,reviewed_status:'Green',reviewer:'Legacy reviewer',event_at:new Date().toISOString()});
    w.rebuildReviewSnapshot();
    const state=w.reviewedWeekState('monitor-week',m.monitor,row),qualification=w.monthlyReportQualification().status;
    s.reviewLedger.pop();w.rebuildReviewSnapshot();
    const before=s.reviewLedger.length,balance=s.balance.rows[0];let blankBlocked=false;
    try{w.applyReview('balance',w.balanceRowKey(balance),balance.rag,balance.rag,'Synthetic blank identity','');}catch(error){blankBlocked=/reviewer name or initials/i.test(String(error.message));}
    return {current:state.review_current,historical:state.historical_review,date:state.review.reviewed_at,qualification,restored:w.monthlyReportQualification().status,blankBlocked,unchanged:before===s.reviewLedger.length};
  });
  verify('legacy unbound review remains historical',legacy.historical&&!legacy.current,true);
  verify('legacy migration event time not presented as review date',legacy.date,null);
  verify('legacy unbound override makes report draft',legacy.qualification,'draft');
  verify('restored valid synthetic reviews qualify again',legacy.restored,'qualified');
  verify('blank reviewer generic balance cannot create current override',legacy.blankBlocked&&legacy.unchanged,true);
  await fs.writeFile(evidenceDir+'/monthly-reviewed-'+browserName+'.html',reviewed.html);
  if(browserName==='chromium'&& !/DRAFT/.test(reviewed.title)){
    const opened=context.waitForEvent('page');await page.evaluate(()=>window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf());
    const popup=await opened;await popup.waitForLoadState();await popup.locator('h1').waitFor();
    await popup.emulateMedia({media:'print'});
    verify('unarmed reviewed popup withholds evidence at subsequent native print',await popup.locator('#hbPrintWithheld').isVisible(),true);
    await popup.close();
  }
  if(!draftPdfSupported){
    // Qualified reports can enter the print path even on browsers unable
    // to repeat a DRAFT marker. Prove the popup guard and late race there.
    verify('qualified browser offers PDF after explicit review',await page.locator('#surveyMonthlyPdfBtn').textContent(),'Export monthly PDF');
    verify('qualified popup blocker reported without output',await popupBlocker(),true);
    const raced=await racePrint('12');
    verify('qualified late basis change rejects print after font wait',raced.rejected,true);
    verify('qualified late basis change closes blank popup',raced.closed,true);
    await noPopup('Stale qualified assessment');
  }
  assert.deepEqual(errors,[]);guard.assertClean();
  assert.deepEqual(failures,[],'Monthly export qualification failures');
  console.log('MONTHLY_REPORT_QUALIFICATION_PASS '+browserName);
}catch(error){for(const context of browser.contexts())for(const page of context.pages())if(page.url().startsWith(base))console.error('MONTHLY_FAILURE_STATE',await page.evaluate(()=>({summary:window.__ICM_WORKBENCH__?.stateSummary(),status:document.getElementById('completeSurveyStatus')?.textContent,files:typeof state==='undefined'?[]:[...state.files.values()].map(f=>({name:f.displayName,status:f.status,error:f.error})),qualification:document.getElementById('surveyMonthlyExportQualification')?.textContent})).catch(()=>null));throw error;}finally{await browser.close();}
