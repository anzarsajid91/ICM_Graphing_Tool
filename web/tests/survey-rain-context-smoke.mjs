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
    name: "Other.R",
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
      ["FM03", "RG01", 600, "FM01, FM02"],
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
    await navigate('monthly-review');
    await page.evaluate(()=>{const panel=document.getElementById('completeSurveyPanel');if(panel.classList.contains('tool-collapsed'))panel.querySelector('.tool-collapse-toggle').click();});
    const generation=await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.generation);
    await page.locator('#runCompleteSurveyBtn').click();
    await page.waitForFunction(g=>{const wb=window.__ICM_WORKBENCH__;return wb.survey.generation>g&&wb.surveyFresh('complete')&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled},generation,{timeout:240000});
  };
  const data=()=>page.locator('.pw-primary-nav [data-workspace="data"]').click();
  const findId=name=>page.evaluate(n=>[...state.files.values()].find(x=>x.displayName===n)?.id,name);
  const addAlias=async(name,reason)=>{
    await data();
    await page.setInputFiles('#fileInput',[{...rain,name}]);
    await page.waitForFunction(n=>[...state.files.values()].some(x=>x.displayName===n&&x.status==='duplicate'),name,{timeout:120000});
    const id=await findId(name),row=page.locator('[data-source-id="'+id+'"]');
    if(!await row.isVisible())await page.locator('#sourcePoolToggle').click();
    await row.getByText('Review duplicate',{exact:true}).click();
    await row.getByLabel('Distinct source context',{exact:true}).fill(reason);
    await row.getByRole('button',{name:'Declare distinct source',exact:true}).click();
    await page.waitForFunction(id=>state.files.get(id)?.status==='ready',id,{timeout:120000});
    console.log('DECLARED_ALIAS',name,id);return id;
  };
  const remove=async id=>{
    await data();
    const row=page.locator('[data-source-id="'+id+'"]');
    if(!await row.isVisible())await page.locator('#sourcePoolToggle').click();
    await row.locator('[data-source-remove]').click();
    await page.waitForFunction(id=>!state.files.has(id),id);
  };
  const view=async()=>{await navigate('fdv-check');
    const settings=page.locator('#surveyAssessmentSettings');
    if(!await settings.evaluate(el=>el.open))await settings.locator('summary').click();
    const panel=page.locator('#surveyAssociationPanel');
    if(await panel.evaluate(el=>el.classList.contains('tool-collapsed')))await panel.locator('.tool-collapse-toggle').click();
  };
  const read=()=>page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__,s=wb.survey;
    return {rain:wb.surveyRainSources(),signature:JSON.parse(wb.surveyDependencySignature('complete')),
      confirmation:s.rainConfirmations.rg01??null,complete:wb.surveyFresh('complete'),balance:wb.surveyFresh('balance'),
      table:document.getElementById('surveyAssociationTable')?.innerText??'',qualification:wb.workflow26.monthlyReportQualification().status};
  });
  const confirm=async()=>{await view();const btn=page.locator('.confirm-rain-match[data-gauge="RG01"]').first();
    if(await btn.count())await btn.click();};
  const alias=await addAlias('South-RG01.R','Synthetic south-site context; not interchangeable with north.');
  await confirm();console.log('CONFIRMED_FIRST_MAPPING');
  const before=await read();
  verify('confirmed alias is selected',before.rain[0]?.display_name,'South-RG01.R');
  verify('confirmation binds declared context',before.confirmation?.duplicate_review?.reason,'Synthetic south-site context; not interchangeable with north.');
  verify('rain signature exposes declared context',before.signature.rain_sources[0]?.duplicate_review?.reason,'Synthetic south-site context; not interchangeable with north.');
  await run();console.log('COMPLETE_RAN');
  const complete=await read();
  verify('actual complete survey current after reviewed mapping',complete.complete,true);
  verify('actual hydraulic balance current',complete.balance,true);
  await remove(alias);
  const none=await read();
  verify('missing rainfall mapping withheld',none.rain.length,0);
  verify('removed alias stales complete',none.complete,false);
  verify('removed alias preserves independent balance',none.balance,true);
  const other=await addAlias('North-RG01.R','Synthetic north-site context; independent of south.');
  await view();
  const replay=await read();
  verify('different declared context does not inherit rain mapping',replay.rain.length,0);
  verify('candidate shown for changed source context',/candidate/.test(replay.table),true);
  verify('prior complete stale despite byte-identical rain',replay.complete,false);
  verify('independent balance stays current',replay.balance,true);
  await noPopup('Different same-byte rain context');
  await confirm();
  const reviewed=await read();
  verify('direct explicit confirmation selects new gauge context',reviewed.rain[0]?.display_name,'North-RG01.R');
  verify('new confirmation carries new distinct declaration',reviewed.confirmation?.duplicate_review?.reason,'Synthetic north-site context; independent of south.');
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  await fs.writeFile(root+'/survey-rain-context.json',JSON.stringify({before,complete,none,replay,reviewed},null,2));
  await page.screenshot({path:root+'/survey-rain-context.png'});
  assert.deepEqual(errors,[]);guard.assertClean();
  assert.deepEqual(failures,[],'Distinct Flow Survey rainfall mapping contract');
  console.log('SURVEY_RAIN_CONTEXT_PASS '+browserName);

}finally{await browser.close();}
