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
  const rain = {
    name: "RG01.R",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601050000 2601120000 5\n*CEND\n" +
        Array.from({ length: count }, (_, i) =>
          i >= 2 * 288 && i % 288 >= 96 && i % 288 < 120 ? "12" : "0",
        ).join(" ") +
        "\n",
    ),
  };
  await page.setInputFiles("#fileInput", [
    fdv("FM01", 1),
    fdv("FM02", 1),
    fdv("FM03", 2),
    rain,
    {...rain,name:'RG02.R',buffer:Buffer.from(rain.buffer.toString().replace(/ 12(?= |\n)/g,' 10'))},
  ]);
  await page.waitForFunction(
    () =>
      state.files.size === 5 &&
      [...state.files.values()].every((file) => file.status === "ready") &&
      !document.body.classList.contains("operation-busy"),
    null,
    { timeout: 240000 },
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
    await page.waitForFunction(g=>{const wb=window.__ICM_WORKBENCH__;return wb.survey.generation>g&&wb.surveyFresh('complete')&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled},generation,{timeout:240000});
  };
  await run();
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  const actual=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,s=wb.survey;
    for(const m of s.batch.monitors)for(const row of w.weekRows('monitor-week',m.monitor))w.applyWeeklyReview('monitor-week',m.monitor,w.weekKey(m.monitor,row),'auto','Reviewed synthetic QA','Synthetic reviewer');
    for(const g of s.batch.network.gauge_summary)for(const row of w.weekRows('gauge-week',g.gauge))w.applyWeeklyReview('gauge-week',g.gauge,w.weekKey(g.gauge,row),'auto','Reviewed synthetic rainfall','Synthetic reviewer');
    for(const row of s.balance.rows)w.applyReview('balance',w.balanceRowKey(row),row.rag,row.rag,'Reviewed synthetic continuity','Synthetic reviewer');
    const html=w.monthlyReportHtml(),doc=new DOMParser().parseFromString(html,'text/html');
    return {network:s.batch.network.qualified_wapug_events,monitors:s.batch.monitors.map(m=>({id:m.monitor,status:m.status,response:m.event_response})),
      balance:s.balance.rows,qualification:w.monthlyReportQualification(),html,title:doc.title};
  });
  await fs.writeFile(root+'/actual-event-response.json',JSON.stringify({...actual,html:undefined},null,2));
  await fs.writeFile(root+'/actual-monthly.html',actual.html);
  const unavailable=actual.monitors.flatMap(m=>(m.response?.rows||[]).filter(row=>row.min_depth_pass==null||row.response_ratio_pass==null));
  console.log(JSON.stringify({qualifiedEvents:actual.network.length,unavailableResponse:unavailable.length,first:unavailable[0],qualification:actual.qualification.status,reasons:actual.qualification.reasons,reviewed:actual.qualification.reviewed,required:actual.qualification.required,title:actual.title}));
  verify('actual network WAPUG qualified events exist',actual.network.length>0,true);
  verify('actual response has unsupported applicable derived criteria',unavailable.length>0,true);
  verify('actual independent balance 120960 retained',Math.round(actual.balance[0].upstream_sum_m3),120960);
  verify('all current weekly/gauge/balance reviews recorded',actual.qualification.reviewed,actual.qualification.required);
  verify('full survey explicitly draft when applicable event-response evidence unavailable',actual.qualification.status,'draft');
  verify('qualification identifies WAPUG/Event Response scope reason',actual.qualification.reasons.some(reason=>/event response|WAPUG/i.test(reason)),true);
  verify('actual emitted monthly report explicitly DRAFT',/DRAFT/.test(actual.title),true);
  const event=actual.qualification.event_response;
  verify('last event unavailable for exactly three monitors',event.unavailable,3);
  verify('four prior events assessed for three monitors',event.assessed,12);
  verify('root-cause flow horizon group counts three',event.groups.find(group=>group.code==='flow-window-incomplete')?.count,3);
  verify('root-cause D/V horizon group counts three',event.groups.find(group=>group.code==='dv-window-incomplete')?.count,3);
  verify('last event raw values retained with formal peak criteria withheld',actual.monitors.every(m=>{
    const r=m.response.rows.at(-1);
    return r.response_window_support_complete===false&&r.q_peak_window_support_complete===false&&r.depth_velocity_support_complete===false&&
      r.q_dwf_support_complete===true&&Number.isFinite(r.q_peak_m3s)&&Number.isFinite(r.response_ratio)&&Number.isFinite(r.min_depth_at_peak_flow_m)&&
      r.observed_min_depth_pass!=null&&r.observed_response_ratio_pass!=null&&r.min_depth_pass===null&&r.response_ratio_pass===null;
  }),true);
  verify('first four outcomes complete applicable source support',actual.monitors.every(m=>m.response.rows.slice(0,-1).every(r=>
    r.response_window_support_complete===true&&r.min_depth_pass!=null&&r.response_ratio_pass!=null)),true);
  verify('reviewed independent balance qualification remains valid',await page.evaluate(()=>window.__ICM_WORKBENCH__.surveyReportQualification('balance').status),'qualified');
  const monitorSurface=page.locator('#completeSurveyMonitors');
  await navigate('fdv-check');
  // The raw assessment rows are a disclosure below the matrix. Expand the
  // actual control rather than asserting text hidden by the chosen layout.
  await page.evaluate(()=>{const panel=document.getElementById('completeSurveyPanel');if(panel?.classList.contains('tool-collapsed'))panel.querySelector('.tool-collapse-toggle')?.click();});
  const disclosure=page.getByText('All monitor assessment rows',{exact:true});
  if(!await disclosure.evaluate(el=>el.parentElement.open))await disclosure.click();
  await monitorSurface.waitFor({state:'visible'});
  const monitorText=await monitorSurface.innerText();console.log('Visible monitor assessment rows '+monitorText);
  verify('monitor summary distinguishes four assessed and one unavailable',/4 assessed · 1 unavailable/.test(monitorText)&&!/5 reviewed/.test(monitorText),true);
  verify('review column names weekly scope',/Weekly reviewed/.test(monitorText),true);
  verify('source processing summary not misleading fully assessed',!/fully assessed/.test(await page.locator('#completeSurveySummary').textContent()),true);
  // A real populated row action must be usable from the initial scroll
  // position at desktop widths, not a clipped sliver beyond the table edge.
  for(const width of [1440,1100,1024,768]){
    await page.setViewportSize({width,height:1000});
    await monitorSurface.scrollIntoViewIfNeeded();
    const layout=await monitorSurface.evaluate(el=>{
      const wrap=el.querySelector('.survey-table-wrap'),table=el.querySelector('.w26-monitor-table');
      wrap.scrollLeft=0;
      const region=wrap.getBoundingClientRect();
      const buttons=[...table.querySelectorAll('[data-w26-monitor]')];
      const boxes=buttons.map(button=>{const b=button.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width};});
      return {buttons:boxes.length,columns:table.tHead.rows[0].cells.length,
        full:boxes.every(b=>b.width>50&&b.left>=region.left-1&&b.right<=Math.min(region.right,innerWidth)+1),
        region:{left:region.left,right:region.right},boxes,allValues:table.textContent.includes('4 assessed')&&table.textContent.includes('Weekly reviewed')};
    });
    console.log('Monitor review viewport '+width+' '+JSON.stringify(layout));
    verify('all review actions fully visible '+width,layout.buttons===3&&layout.full&&layout.allValues,true);
  }
  await page.setViewportSize({width:1440,height:1000});
  await monitorSurface.scrollIntoViewIfNeeded();
  await page.screenshot({path:root+'/visible-event-response-monitor-summary.png',animations:'disabled'});
  const monitorAction=monitorSurface.locator('[data-w26-monitor="FM01"]');
  await monitorAction.focus();await monitorAction.press('Enter');
  await page.locator('#surveyMonitorDetail h4').filter({hasText:'FM01 · weekly review'}).waitFor({state:'visible'});
  verify('keyboard review opens correct monitor',await page.locator('#surveyMonitorDetail h4').innerText(),'FM01 · weekly review');
  await page.locator('#surveyMonitorDetail [data-week-close="monitor"]').click();


  await navigate('monthly-review');
  const button=page.locator('#surveyMonthlyPdfBtn');
  verify('actual monthly export action explicitly draft',/draft/i.test(await button.textContent()),true);
  if(browserName==='chromium'){
    const opened=context.waitForEvent('page');await button.click();const popup=await opened;await popup.waitForLoadState();
    await popup.locator('.monthly-draft-watermark').waitFor();
    await popup.emulateMedia({media:'print'});await popup.pdf({path:root+'/event-response-draft.pdf',preferCSSPageSize:true,printBackground:true});await popup.close();
  }
  await page.locator('button[data-workspace="reports"]').click();
  const builder=page.locator('#pwReportBuilderSurface');
  await builder.getByLabel('Report template',{exact:true}).selectOption('survey');
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  const preview=builder.getByRole('dialog',{name:'Assessment report preview'}),frame=preview.frameLocator('iframe');
  await frame.getByRole('heading',{name:'Event Response scope',exact:true}).waitFor({timeout:120000});
  verify('actual full report draft title despite all weekly reviews',/DRAFT/.test(await frame.locator('head title').textContent()),true);
  verify('full report displays root cause grouped unavailable count',/3 unavailable monitor-event/.test(await frame.locator('body').innerText()),true);
  verify('full report raw observed outcomes explicitly diagnostic',/Diagnostic only \(observed (?:pass|fail)\)/.test(await frame.locator('body').textContent()),true);
  verify('full report preserves calculated Event Response details',await frame.locator('details').filter({hasText:'calculated Event Response evidence'}).count(),3);
  const reportPending=page.waitForEvent('download');await preview.getByRole('button',{name:'Download preview',exact:true}).click();const report=await reportPending;await report.saveAs(root+'/actual-full-survey-DRAFT.html');
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await builder.getByLabel('Flow-survey report scope',{exact:true}).selectOption('balance');
  await builder.getByLabel('Full-period time series',{exact:true}).uncheck();
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  await frame.getByRole('heading',{name:'Independent volume-balance scope',exact:true}).waitFor({timeout:120000});
  verify('explicit independent reviewed balance report not draft',!/DRAFT/.test(await frame.locator('head title').textContent()),true);
  verify('explicit independent reviewed balance retains 120960',/120,960/.test(await frame.locator('body').innerText()),true);
  verify('independent report excludes unqualified event evidence',await frame.getByRole('heading',{name:'Event Response scope',exact:true}).count(),0);
  const independentPending=page.waitForEvent('download');await preview.getByRole('button',{name:'Download preview',exact:true}).click();const independent=await independentPending;await independent.saveAs(root+'/actual-independent-balance.html');
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[],'Full survey Event Response 18h scope qualification');
}finally{await browser.close();}
