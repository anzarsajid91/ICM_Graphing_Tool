const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {chromium,firefox} = require('playwright');

const directory = process.argv[2];
assert.ok(directory, 'Pass the already verified OSTN15 development fixtures');
const grid = readFileSync(join(directory,'OSTN15_NTv2_OSGBtoETRS.gsb')).toString('base64');
const bundle = readFileSync(join(directory,'package/dist/proj4.js'),'utf8');
const sourceScripts=['web/vendor/sheetjs-0.20.3/xlsx.full.min.js','web/assets/workbook-reader.js','web/assets/csv-output.js'];
const readControls=name=>readFileSync(join(directory,name),'utf8').trim().split(/\r?\n/).slice(1)
  .map(line=>line.split(',').map((value,index)=>index?Number(value):value));
const input=readControls('OSTN15_TestInput_OSGBtoETRS.txt');
const expected=readControls('OSTN15_TestOutput_OSGBtoETRS.txt');

async function run(engine) {
  const browser=await engine.launch();
  try {
    const context=await browser.newContext({offline:true,serviceWorkers:'block'});
    const attempted=[];
    await context.route('**/*',async route=>{attempted.push(route.request().url());await route.abort();});
    const page=await context.newPage();
    for(const file of sourceScripts)await page.addScriptTag({content:readFileSync(file,'utf8')});
    await page.addScriptTag({content:bundle});
    const result=await page.evaluate(({grid,input,expected})=>{
      const gridName='OSTN15';
      proj4.nadgrid(gridName,Uint8Array.from(atob(grid),character=>character.charCodeAt(0)).buffer);
      const convert=proj4('+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids=OSTN15 +units=m +no_defs +type=crs',
        '+proj=longlat +ellps=GRS80 +no_defs +type=crs');
      const sheet=XLSX.utils.aoa_to_sheet([
        ['Reference','Y in metres','X in metres'],
        ...input.map(([id,x,y],index)=>[index===0?'00127':id,y,x]),
        ['formula',12000,91000],['missing',null,91492],['uncovered',12000,-950000]],
      );
      sheet.C42.f='91000';
      const workbook=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook,sheet,'Coordinates');
      const bytes=XLSX.write(workbook,{type:'array',bookType:'xlsx'});
      const source=ICMWorkbookReader.read(bytes).Sheets.Coordinates;
      const values=XLSX.utils.sheet_to_json(source,{header:1,raw:true});
      const errors=[];
      const clean=[];
      // The prototype deliberately uses the engineer's explicit column choice and axis order.
      for(const [index,row] of values.slice(1).entries()){
        const [id,y,x]=row;
        const name=XLSX.utils.encode_cell({r:index+1,c:2});
        if(source[name]?.f){errors.push('formula');continue;}
        if(!Number.isFinite(x)||!Number.isFinite(y)){errors.push('missing');continue;}
        let derived;
        // Out-of-area coordinates stay local and are reported by status only.
        const priorLog=console.log;
        try{console.log=()=>{};derived=convert.forward([x,y]);}catch{derived=[];}finally{console.log=priorLog;}
        if(!derived.every(Number.isFinite)||derived.length!==2){errors.push('uncovered');continue;}
        clean.push([id,x,y,...derived]);
      }
      const maxError=Math.max(...clean.map((row,index)=>Math.max(Math.abs(row[3]-expected[index][2]),Math.abs(row[4]-expected[index][1]))));
      const output=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(output,XLSX.utils.aoa_to_sheet([['Reference','Easting m','Northing m','Longitude °','Latitude °'],...clean]),'Converted');
      const saved=ICMWorkbookReader.read(XLSX.write(output,{type:'array',bookType:'xlsx'})).Sheets.Converted;
      return {points:clean.length,maxError,errors,textId:saved.A2.v,textType:saved.A2.t,numericLongitude:saved.D2.t,
        safeIdentifierCsv:ICMSafeCSV.cell('=untrusted'),numericCsv:ICMSafeCSV.cell(-6.3),inputBytes:bytes.byteLength};
    },{grid,input,expected});
    assert.equal(result.points,40);
    assert.ok(result.maxError<=3e-7);
    assert.deepEqual(result.errors,['formula','missing','uncovered']);
    assert.deepEqual([result.textId,result.textType,result.numericLongitude],['00127','s','n']);
    assert.equal(result.safeIdentifierCsv,`"'=untrusted"`);
    assert.equal(result.numericCsv,`"-6.3"`);
    assert.equal(attempted.length,0);
    return {engine:engine.name(),browser:browser.version(),...result,requests:attempted.length};
  }finally {await browser.close();}
}
(async()=>console.log(JSON.stringify([await run(chromium),await run(firefox)],null,2)))()
  .catch(error=>{console.error(error);process.exitCode=1;});
