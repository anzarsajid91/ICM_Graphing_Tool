import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1280,height:900}});
  const guard=installPrivacyGuard(context,base,{canaries:['Synthetic-public-workbook']});
  const home=await context.newPage();
  await guard.navigate(home,base);
  const popup=context.waitForEvent('page');
  await home.getByRole('link',{name:/Convert coordinate workbook.*opens in new tab/}).click();
  const converter=await popup;
  await converter.waitForFunction(()=>globalThis.ICMWorkbookReader&&globalThis.XLSX);
  const workbook=await converter.evaluate(()=>{
    const east=91492.146,north=11318.804;
    const sheet=XLSX.utils.aoa_to_sheet([
      ['Reference','Easting','Northing'],
      ['001',east,north],
      [7,east,north],
      ['Débit α',east,north],
      ['Date',east,46000],
      ['Error',east,7],
      ['Array anchor',east,north],
      ['Cached array follower',east,north],
      ['Reference formula',east,north],
    ]);
    sheet.A3.z='00000';
    sheet.C5.z='yyyy-mm-dd';
    sheet.C6={t:'e',v:7};
    sheet.C7={t:'n',v:north,f:'11318.804',F:'C7:C8'};
    sheet.C8={t:'n',v:north,F:'C7:C8'};
    sheet.A9={t:'n',v:3,f:'1+2'};
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,sheet,'Synthetic');
    const bytes=new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'}));
    const reread=ICMWorkbookReader.read(bytes,{cellDates:true}).Sheets.Synthetic;
    if(reread.C5.t!=='d'||reread.C6.t!=='e'||reread.C8.f||!reread.C8.F)
      throw new Error('Workbook fixture did not retain invalid source cell types');
    return [...bytes];
  });
  await converter.setInputFiles('#file',{name:'Synthetic-public-workbook.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(workbook)});
  await converter.selectOption('#reference','0');
  await converter.selectOption('#east','1');
  await converter.selectOption('#north','2');
  await converter.locator('#confirm').check();
  await converter.locator('#convert').click();
  await converter.locator('#status').getByText(/3 converted, 5 with errors/).waitFor();
  const rows=converter.locator('#rows tr');
  assert.deepEqual(await rows.locator('td:last-child').allTextContents(),[
    'Converted','Converted','Converted','Date or time in coordinate cell.','Spreadsheet error in coordinate cell.',
    'Formula in coordinate cell.','Formula in coordinate cell.','Formula in reference cell.',
  ]);
  assert.equal(await rows.locator('input:disabled').count(),5);
  await converter.locator('#select-all').click();
  assert.equal(await rows.locator('input:checked').count(),3);
  const download=converter.waitForEvent('download');
  await converter.locator('#export').click();
  const data=await readFile(await (await download).path());
  const exported=await converter.evaluate(bytes=>{
    const result=XLSX.read(new Uint8Array(bytes),{type:'array'});
    return XLSX.utils.sheet_to_json(result.Sheets.Converted,{header:1}).slice(1);
  },[...data]);
  assert.deepEqual(exported.map(row=>row[2]),['001','00007','Débit α']);
  for(const row of exported){
    assert.deepEqual(row.slice(3,5),[91492.146,11318.804]);
    assert.ok(Math.abs(row[5]+6.29977752)<3e-7&&Math.abs(row[6]-49.92226394)<3e-7);
  }
  assert.equal(new URL(home.url()).pathname,new URL(base).pathname);
  guard.assertClean();
  console.log(JSON.stringify({engine,browser:browser.version(),valid:3,rejected:5,exactIds:true,numericalTP01:true,newTab:true}));
}finally{
  await browser.close();
}
