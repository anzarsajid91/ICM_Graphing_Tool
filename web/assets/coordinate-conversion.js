/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(()=>{'use strict';
const systems=Object.freeze({
  '27700':'British National Grid (EPSG:27700)',
  '4258':'ETRS89 geographic (EPSG:4258)',
  '25829':'ETRS89 / UTM 29N (EPSG:25829)',
  '25830':'ETRS89 / UTM 30N (EPSG:25830)',
  '25831':'ETRS89 / UTM 31N (EPSG:25831)'
});
function el(tag,text='',className=''){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(className)node.className=className;
  return node;
}
function axis(crs){return crs==='4258'?'Longitude, latitude (decimal degrees)':'Easting, northing (metres)'}
function option(select,value,name){const item=el('option',name);item.value=value;select.append(item)}
function field(container,caption,node,id){
  const label=el('label',caption);label.htmlFor=id;node.id=id;label.append(node);container.append(label);return node;
}
function mount(){
  const root=document.getElementById('tab-coordinate-conversion');if(!root||root.dataset.mounted)return;
  root.dataset.mounted='true';
  const panel=el('article','','panel'),form=el('form');
  const fields=el('div','','mapping-grid');
  function select(caption,id,value){
    const node=field(fields,caption,el('select'),id);
    for(const [key,name] of Object.entries(systems))option(node,key,name);
    node.value=value;return node;
  }
  const source=select('Source coordinate system','coordinateSource','27700');
  const target=select('Destination coordinate system','coordinateTarget','4258');
  const mode=field(fields,'Input method',el('select'),'coordinateMode');
  option(mode,'paste','Paste coordinate pairs');option(mode,'workbook','Excel workbook (.xlsx)');
  const hint=el('p');hint.id='coordinateAxis';
  const note=el('p','UK and nearby area only (49–62° N, 12° W–6° E); UTM results must also be inside their selected zone. British National Grid requires verified OSTN15 coverage in both directions. No approximate datum or height transformations.','muted');
  const paste=el('div');
  const input=field(paste,'Coordinates',el('textarea'),'coordinatePairs');
  input.rows=5;input.maxLength=500000;input.setAttribute('aria-describedby',hint.id);
  const workbook=el('div');workbook.hidden=true;
  const file=field(workbook,'Excel workbook (.xlsx, maximum 20 MB)',el('input'),'coordinateWorkbook');
  file.type='file';file.accept='.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const labels=el('div','','mapping-grid');workbook.append(labels);
  const sheet=field(labels,'Worksheet',el('select'),'coordinateSheet');
  const xCol=field(labels,'X column',el('select'),'coordinateXColumn');
  const yCol=field(labels,'Y column',el('select'),'coordinateYColumn');
  const refCol=field(labels,'Reference column (optional)',el('select'),'coordinateReferenceColumn');
  workbook.append(el('p','The first worksheet row is treated as headings. Select the coordinate columns explicitly. Formula results, dates and spreadsheet errors are not valid coordinates.','muted'));
  const actions=el('div','','actions');
  const convert=el('button','Convert coordinates','btn primary');convert.type='submit';actions.append(convert);
  const exportCsv=el('button','Download results CSV','btn');exportCsv.type='button';exportCsv.disabled=true;actions.append(exportCsv);
  const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const result=el('div');result.hidden=true;
  const scroll=el('div','','table-wrap');
  const table=el('table','','data-table');table.setAttribute('aria-label','Coordinate conversion results');
  const head=el('thead'),body=el('tbody');table.append(head,body);scroll.append(table);
  const paging=el('div','','actions');const prev=el('button','Previous page','btn'),next=el('button','Next page','btn'),pageInfo=el('span');
  prev.type=next.type='button';paging.append(prev,pageInfo,next);result.append(paging,scroll);
  const info=el('details');info.append(el('summary','Method and limits'),el('p','Paste two decimal numbers separated by a comma, tab or space (up to 6,000 rows), or use a workbook with a maximum of 100 sheets, 10,000 rows and 256 columns per sheet. Coordinates and workbook contents remain in this browser; only fixed bundled resources are loaded. Imported network geometry and your original workbook are not changed. Displayed decimal precision is not a statement of positional accuracy; check source data and grid coverage. CSV references and source sheet names are preserved as prefixed audit text to prevent spreadsheet formula interpretation.'));
  form.append(fields,hint,note,paste,workbook,actions,status,result,info);panel.append(form);root.replaceChildren(panel);
  let worker=null,busy=false,csvContent=null,book=null,fileGeneration=0,workbookLoading=false,results=[],page=0;
  const PAGE_SIZE=100;
  const csvCell=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
  exportCsv.addEventListener('click',()=>{
    if(csvContent!==null)downloadBlob('hydra-coordinate-conversion.csv',csvContent,'text/csv;charset=utf-8');
  });
  function mappingsReady(){return book&&sheet.value&&xCol.value!==''&&yCol.value!==''&&xCol.value!==yCol.value&&(refCol.value===''||![xCol.value,yCol.value].includes(refCol.value))}
  function setDisabled(){
    convert.disabled=busy||source.value===target.value||(mode.value==='workbook'&&(!mappingsReady()||workbookLoading));
  }
  function refresh(){
    if(worker){worker.terminate();worker=null;}
    busy=false;results=[];page=0;result.hidden=true;body.replaceChildren();status.textContent='';csvContent=null;exportCsv.disabled=true;
    hint.textContent=mode.value==='paste'?'Enter '+axis(source.value)+', one pair per line.':'Select columns in '+axis(source.value)+'.';
    paste.hidden=mode.value!=='paste';workbook.hidden=mode.value!=='workbook';
    input.placeholder=source.value==='4258'?'-6.29977752, 49.92226394':source.value==='27700'?'91492.146, 11318.804':'500000, 5761038';
    setDisabled();
    if(source.value===target.value)status.textContent='Select different source and destination systems.';
    else if(mode.value==='workbook'&&!mappingsReady())status.textContent=workbookLoading?'Opening workbook locally…':'Choose a workbook and different X and Y columns.';
  }
  function resetColumns(){
    for(const select of [xCol,yCol,refCol]){
      select.replaceChildren();option(select,'',select===refCol?'None':'Choose a column');select.disabled=true;
    }
  }
  function columns(){
    resetColumns();
    const ws=book?.Sheets[sheet.value];
    if(ws?.['!ref']){
      const range=XLSX.utils.decode_range(ws['!ref']);
      for(const select of [xCol,yCol,refCol]){
        for(let c=0;c<=range.e.c;c++){
          const cell=ws[XLSX.utils.encode_cell({r:0,c})];
          option(select,String(c),XLSX.utils.encode_col(c)+' — '+(cell?.w??cell?.v??'(blank heading)'));
        }
        select.disabled=false;
      }
    }
    if(mode.value==='workbook')refresh();
  }
  sheet.disabled=true;resetColumns();
  mode.addEventListener('change',()=>{
    refresh();
    if(mode.value==='workbook')void loadVendorScript('XLSX').catch(()=>{if(mode.value==='workbook')status.textContent='The local workbook reader could not load.';});
  });
  file.addEventListener('change',async()=>{
    const generation=++fileGeneration;
    book=null;sheet.replaceChildren();sheet.disabled=true;resetColumns();
    workbookLoading=!!file.files.length;refresh();
    if(!workbookLoading)return;
    const chosen=file.files[0];
    try{
      if(!/\.xlsx$/i.test(chosen.name)||chosen.size>20*1024*1024)throw Error('Invalid workbook.');
      await loadVendorScript('XLSX');
      const bytes=await chosen.arrayBuffer();
      if(generation!==fileGeneration)return;
      book=window.ICMWorkbookReader.read(bytes,{cellDates:true});
      workbookLoading=false;
      for(const [index,name] of book.SheetNames.entries())option(sheet,name,name+(book.Workbook?.Sheets?.[index]?.Hidden?' (hidden)':''));
      sheet.disabled=false;columns();
    }catch{
      if(generation!==fileGeneration)return;
      workbookLoading=false;book=null;refresh();status.textContent='Could not open workbook. Choose a valid XLSX within the stated limits.';
    }
  });
  sheet.addEventListener('change',columns);
  for(const node of [xCol,yCol,refCol,source,target])node.addEventListener('change',refresh);
  input.addEventListener('input',refresh);
  const number=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  function pastedRows(){
    const lines=input.value.trim().split(/\r?\n/).filter(line=>line.trim());
    if(!lines.length||lines.length>6000)return null;
    return lines.map((line,index)=>{
      const trimmed=line.trim(),cells=trimmed.includes(',')?trimmed.split(',').map(cell=>cell.trim()):trimmed.includes('\t')?trimmed.split('\t').map(cell=>cell.trim()):trimmed.split(/ +/);
      const pair=cells.length===2&&cells.every(cell=>number.test(cell)&&Number.isFinite(Number(cell)))?cells.map(Number):null;
      return {row:index+1,sheet:'',ref:'',pair,original:line,error:pair?null:'Enter two decimal numbers.'};
    });
  }
  const isFormula=cell=>cell&&['f','F','D'].some(key=>Object.hasOwn(cell,key));
  function workbookRows(){
    if(!mappingsReady())return null;
    const ws=book.Sheets[sheet.value],range=ws['!ref']&&XLSX.utils.decode_range(ws['!ref']);
    if(!range)return [];
    const rows=[];
    for(let r=1;r<=range.e.r;r++){
      const cell=c=>ws[XLSX.utils.encode_cell({r,c:Number(c)})];
      const x=cell(xCol.value),y=cell(yCol.value),reference=refCol.value===''?null:cell(refCol.value);
      if(!x&&!y&&!reference)continue;
      let error=null;
      if(isFormula(x)||isFormula(y))error='Formula in coordinate cell.';
      else if(isFormula(reference))error='Formula in reference cell.';
      else if(x?.t==='e'||y?.t==='e')error='Spreadsheet error in coordinate cell.';
      else if(reference?.t==='e')error='Spreadsheet error in reference cell.';
      else if(x?.t==='d'||y?.t==='d')error='Date or time in coordinate cell.';
      else if(x?.t!=='n'||y?.t!=='n'||!Number.isFinite(x.v)||!Number.isFinite(y.v))error='Both coordinates must be numeric.';
      rows.push({row:r+1,sheet:sheet.value,ref:String(reference?.w??reference?.v??''),pair:error?null:[x.v,y.v],
        original:[x?.w??x?.v??'',y?.w??y?.v??''].join(', '),error});
    }
    return rows;
  }
  function draw(){
    const pages=Math.ceil(results.length/PAGE_SIZE);page=Math.max(0,Math.min(page,pages-1));
    prev.disabled=page<=0;next.disabled=page>=pages-1;paging.hidden=pages<=1;
    pageInfo.textContent='Page '+(page+1)+' of '+pages;
    const fragment=document.createDocumentFragment();
    for(const item of results.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
      const tr=el('tr');
      for(const value of [item.row,item.ref,item.pair?item.pair.join(', '):item.original,item.output?.join(', ')||'—',item.error||'Converted'])tr.append(el('td',String(value)));
      fragment.append(tr);
    }
    body.replaceChildren(fragment);
  }
  prev.addEventListener('click',()=>{page--;draw()});next.addEventListener('click',()=>{page++;draw()});
  function publish(rows,sourceCode,targetCode){
    const header=el('tr');for(const value of ['Row','Reference','Input '+axis(sourceCode),'Output '+axis(targetCode),'Status'])header.append(el('th',value));
    head.replaceChildren(header);results=rows;page=0;draw();result.hidden=false;
    const csvRows=[['Row','Source sheet','Reference text','Source CRS','Source axes','Original input','Source X','Source Y','Destination CRS','Destination axes','Output X','Output Y','Status']];
    for(const item of rows)csvRows.push([item.row,item.sheet?'Sheet: '+item.sheet:'',item.ref?'Reference: '+item.ref:'',systems[sourceCode],axis(sourceCode),
      'Input: '+item.original,...(item.pair||['','']),systems[targetCode],axis(targetCode),...(item.output||['','']),item.error||'Converted']);
    csvContent=csvRows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';exportCsv.disabled=false;
    status.textContent=rows.filter(item=>!item.error).length+' of '+rows.length+' coordinate pairs converted.';
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();if(busy||convert.disabled)return;
    const rows=mode.value==='paste'?pastedRows():workbookRows();
    if(!rows?.length){status.textContent=mode.value==='paste'?'Enter between one and 6,000 coordinate pairs.':'No data rows found.';return;}
    const sourceCode=source.value,targetCode=target.value,validRows=rows.filter(item=>!item.error);
    csvContent=null;exportCsv.disabled=true;result.hidden=true;body.replaceChildren();
    if(!validRows.length){publish(rows,sourceCode,targetCode);return;}
    const rev=document.querySelector('meta[name="icm-build-sha"]')?.content||'';
    if(!/^(?:local|[a-f0-9]{40})$/.test(rev)){status.textContent='Application version unavailable. Reload and try again.';return;}
    let current;
    try{current=new Worker('assets/network-coordinate-worker.js?v='+rev);}
    catch{status.textContent='The local coordinate worker could not start.';return;}
    worker=current;busy=true;setDisabled();status.textContent='Loading verified conversion resources…';
    let offset=0,batch=[];
    function finish(){
      current.terminate();if(worker!==current)return false;
      worker=null;busy=false;setDisabled();return true;
    }
    function send(){
      batch=validRows.slice(offset,offset+6000);
      const points=new Float64Array(batch.flatMap(item=>item.pair));
      current.postMessage({source:sourceCode,target:targetCode,points},[points.buffer]);
    }
    current.onerror=()=>{if(finish())status.textContent='Local coordinate conversion is unavailable.';};
    current.onmessage=({data})=>{
      if(worker!==current)return;
      if(data.error||!(data.points instanceof Float64Array)||!Array.isArray(data.errors)||data.points.length!==batch.length*2||data.errors.length!==batch.length){
        if(finish())status.textContent=data.error||'Invalid conversion response.';return;
      }
      const precision=targetCode==='4258'?8:3;
      batch.forEach((item,i)=>{
        item.error=data.errors[i]||null;
        if(!item.error)item.output=[data.points[2*i],data.points[2*i+1]].map(value=>value.toFixed(precision));
      });
      offset+=batch.length;
      if(offset<validRows.length){status.textContent='Converting locally: '+offset+' of '+validRows.length+' valid input rows processed.';send();}
      else if(finish())publish(rows,sourceCode,targetCode);
    };
    send();
  });
  refresh();
}
window.HydraCoordinateConversion=Object.freeze({mount});
})();
