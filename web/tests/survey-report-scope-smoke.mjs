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
              (0.2 + 0.02 * Math.sin((2 * Math.PI * i) / 288)).toFixed(6) +
              " " +
              (0.5 + 0.02 * Math.cos((2 * Math.PI * i) / 288)).toFixed(6),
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
          i % 288 >= 96 && i % 288 < 120 ? "12" : "0",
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

  await page.locator('button[data-workspace="reports"]').click();
  await page.getByRole('tab',{name:'Report generation',exact:true}).click();
  const builder=page.locator('#pwReportBuilderSurface');
  await builder.getByLabel('Report template',{exact:true}).selectOption('survey');
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  const preview=builder.getByRole('dialog',{name:'Assessment report preview'}),frame=preview.frameLocator('iframe');
  await frame.getByRole('heading',{name:'Complete flow-survey context',exact:true}).waitFor({timeout:120000});
  const title=await frame.locator('title').textContent();
  const body=await frame.locator('body').innerText();
  verify('current partial survey includes actual valid independent balance',/120,960/.test(body),true);
  verify('current partial survey preview explicitly DRAFT',/DRAFT \/ UNREVIEWED/.test(title),true);
  const pending=page.waitForEvent('download');await preview.getByRole('button',{name:'Download preview',exact:true}).click();
  const file=await pending,html=await fs.readFile(await file.path(),'utf8');
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await fs.writeFile(root+'/actual-partial-survey.html',html);
  console.log('Actual report filename '+file.suggestedFilename());
  verify('partial survey download filename draft',/DRAFT/i.test(file.suggestedFilename()),true);
  verify('partial survey actual downloaded title draft',/<title>[^<]*DRAFT/i.test(html),true);
  verify('partial survey actual downloaded report contains independent volume',/120,960/.test(html),true);
  // Actual HTML print, including no-margin-box simulation, with local PDF evidence.
  if(browserName==='chromium')for(const margin of [true,false]){
    const printPage=await context.newPage();
    let markup=html;
    if(!margin)markup=markup.replace(/@top-right\{[^}]*\}/g,'');
    await printPage.setContent(markup);await printPage.emulateMedia({media:'print'});
    await printPage.evaluate(()=>document.fonts.ready);
    await printPage.pdf({path:root+'/single-report-'+(margin?'normal':'simulated-no-margin')+'.pdf',preferCSSPageSize:true,printBackground:true});
    await printPage.close();
  }
  else console.log('PDF rendering requires Chromium; HTML qualification checked separately.');
  // Actual review captured after preview opens, on the same still-current
  // native calculation: qualification-only change must invalidate the packet.
  await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__,w=wb.workflow26;for(const r of wb.survey.balance.rows)w.applyReview('balance',w.balanceRowKey(r),r.rag,r.rag,'Synthetic continuity checked','Synthetic reviewer');});
  const staleReview=page.waitForEvent('download',{timeout:3500}).catch(()=>null);
  await preview.getByRole('button',{name:'Download preview',exact:true}).click();
  verify('changed review blocks captured download',Boolean(await staleReview),false);
  verify('inline preview status explains stale qualification',/changed/i.test(await preview.getByRole('status').textContent()),true);
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  await preview.waitFor();
  await page.evaluate(()=>{const rain=document.getElementById('rainFactor');rain.value='1.2';rain.dispatchEvent(new Event('change',{bubbles:true}));});
  const fresh=await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__;return {complete:wb.surveyFresh('complete'),balance:wb.surveyFresh('balance')}});
  verify('complete becomes stale',fresh.complete,false);
  verify('independent balance remains current',fresh.balance,true);
  const stale=page.waitForEvent('download',{timeout:3500}).catch(()=>null);
  await preview.getByRole('button',{name:'Download preview',exact:true}).click();
  verify('captured stale full report must not download',Boolean(await stale),false);
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  await page.waitForFunction(()=>/stale/i.test(document.getElementById('workspaceStatus').textContent));
  verify('full requested stale survey blocked',await preview.isVisible(),false);
  await builder.getByLabel('Flow-survey report scope',{exact:true}).selectOption('balance');
  await builder.getByLabel('Full-period time series',{exact:true}).uncheck();
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  await frame.getByRole('heading',{name:'Independent volume-balance scope',exact:true}).waitFor({timeout:120000});
  const balanceBody=await frame.locator('body').innerText(),balanceTitle=await frame.locator('title').textContent();
  console.log(JSON.stringify({balanceTitle,qualification:await frame.locator('.note').first().innerText()}));
  verify('selected independent scope retains 120960 both sides',/120,960/.test(balanceBody),true);
  verify('stale complete section explicitly excluded',/Complete and professional survey.*not included/.test(balanceBody)&&!(await frame.getByRole('heading',{name:'Complete flow-survey context',exact:true}).count()),true);
  verify('no stale monitor / rainfall review table in balance only',await frame.getByRole('heading',{name:'Weekly engineer review',exact:true}).count(),0);
  verify('current matching dated reviewed independent balance not marked draft',/DRAFT/.test(balanceTitle),false);
  verify('current reviewed identity shown',balanceBody.includes('Synthetic reviewer'),true);
  const numericStyle=await frame.locator('.survey-report-balance-table tbody tr').first().locator('td').nth(3).evaluate(el=>getComputedStyle(el).whiteSpace);
  verify('continuity numerical cells cannot wrap',numericStyle,'nowrap');
  const audit=await frame.locator('details.audit-snapshot pre').textContent(),data=JSON.parse(audit);
  verify('audit uses explicit balance scope',data.report_options.survey_scope,'balance');
  verify('audit excludes stale complete signature',Object.hasOwn(data.survey_basis,'complete_signature'),false);
  verify('audit retains exact raw upstream m³',Math.round(data.survey_basis.independent_balance.rows[0].upstream_sum_m3),120960);
  verify('audit omits unrelated monthly QA evidence',Object.hasOwn(data.survey_basis.independent_balance.rows[0],'qa_evidence'),false);
  // A further irrelevant rain-only edit must not invalidate explicit balance-only.
  await page.evaluate(()=>{const rain=document.getElementById('rainFactor');rain.value='1.3';rain.dispatchEvent(new Event('change',{bubbles:true}));});
  const balancePending=page.waitForEvent('download');await preview.getByRole('button',{name:'Download preview',exact:true}).click();
  const balanceFile=await balancePending;
  verify('independent balance scope filename explicit',/volume-balance/.test(balanceFile.suggestedFilename()),true);
  const reviewedHtml=await fs.readFile(await balanceFile.path(),'utf8');
  await fs.writeFile(root+'/actual-independent-reviewed-balance.html',reviewedHtml);
  if(browserName==='chromium'){
    const printPage=await context.newPage();await printPage.setContent(reviewedHtml);await printPage.emulateMedia({media:'print'});await printPage.evaluate(()=>document.fonts.ready);
    await printPage.pdf({path:root+'/independent-reviewed-balance.pdf',preferCSSPageSize:true,printBackground:true});
    verify('reviewed local print document does not contain draft watermark',await printPage.locator('.hb-draft-repeat').count(),0);
    await printPage.close();
  }
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  // Change a legitimate flow-affecting setting: even independent balance blocks.
  await page.evaluate(()=>{const el=document.getElementById('surveyBalanceTolerance');el.value='15';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  await page.waitForFunction(()=>/stale/i.test(document.getElementById('workspaceStatus').textContent));
  verify('stale independent result blocks new report',await preview.isVisible(),false);
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[],'Single report overall draft / scoped current preview qualification');

}finally{await browser.close();}
