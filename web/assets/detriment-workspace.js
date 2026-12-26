/* Dedicated report workspace. Report tables never become hydraulic time series. */
(()=>{'use strict';
const $=id=>document.getElementById(id);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const forced=new WeakMap(),configs={},results={};
let kind='flooding',generation=0,busy=false,selected=null,poolSignature='',drawerReturnFocus=null;
const assessmentJobs=workspaceJobSlot();
const htmlExportJobs=[workspaceJobSlot(),workspaceJobSlot()];
const RESULT_PAGE_SIZE=75;
let resultPage=0;
const titles={flooding:'Flooding detriment',level:'Level detriment',spill:'Spill detriment'};
const isReport=item=>item?.status==='ready'&&item.parsed?.metadata?.source_kind==='detriment_report';
const reports=()=>[...state.files.values()].filter(isReport);
function detectReport(text){
  const lines=String(text).split(/\r?\n/).slice(0,100);
  // Native time series keep their existing import path, even if an ID is present.
  if(lines.some(l=>/TYPE\s*=\s*HYD/i.test(l)||l.split(/[,;\t]/).some(c=>/^(?:time|date|datetime|timestamp|pdatetime|seconds|elapsedseconds|simulationseconds)$/.test(c.trim().replace(/[\[(].*?[\])]/g,'').replace(/[^a-z0-9]/gi,'').toLowerCase()))))return null;
  return lines.some(l=>/(?:node\s*id|cso\s*id|asset\s*id|object\s*id|\bID\b)/i.test(l)&&/(?:flood|level|ground|spill|exceedance|duration|elevation)/i.test(l))?'auto':null;
}
function reportKind(file,buffer){return forced.get(file)||(buffer&&/\.csv$/i.test(file.name)?detectReport(new TextDecoder().decode(buffer.slice(0,32768))):null);}
const csvCell=value=>'"'+(typeof value==='string'&&/^[\s]*[=+\-@\t\r\n]/.test(value)?"'":'')+String(value??'').replaceAll('"','""')+'"';
function exportQualification(result,scopeRows,exportRows,selection={},currentView=false){
  const unresolved=(scopeRows||[]).filter(incompleteEvidence).length,absent=selection.absent||[];
  const reasons=[];
  if(!result||!exportRows.length)return {status:'BLOCKED',reasons:['No current rows in this export view.'],unresolved,absent:absent.length,
    applied_count:scopeRows.length,exported_count:exportRows.length,scope:currentView?'Filtered view of applied scope':'Full applied scope'};
  if(unresolved)reasons.push(unresolved+' unresolved asset'+(unresolved===1?'':'s')+' in applied scope.');
  if(absent.length)reasons.push(absent.length+' requested ID'+(absent.length===1?' is':'s are')+' absent from both reports in applied scope.');
  // A sticky scope checkbox alone is not signed source-specific qualification.
  // Native numerical results remain accessible, including legacy calculations.
  if(result.qualification?.reviewed!==true)reasons.push('Matching dated source-specific scope attestation not yet verified.');
  return {status:reasons.length?'DRAFT / UNREVIEWED':'QUALIFIED',reasons,unresolved,absent:absent.length,
    applied_count:scopeRows.length,exported_count:exportRows.length,scope:currentView?'Filtered view of applied scope':'Full applied scope'};
}
function reportBuildBasis(){return {build_revision:globalThis.document?.querySelector?.('meta[name="icm-build-sha"]')?.content||'local',candidate_provenance:globalThis.document?.querySelector?.('meta[name="hb-development-preview"]')?.content||null};}
function csv(result,rows){
  const qualification=result.export_qualification||exportQualification(result,result.rows||rows,rows,result.asset_selection||{},false);
  if(qualification.status==='BLOCKED')throw new Error(qualification.reasons[0]);
  const fields=['asset_id','status','a','b','delta','unit','ground_a','ground_b','freeboard_a','freeboard_b','freeboard_change','duration_a_hours','duration_b_hours','duration_delta_hours','critical_a','critical_b','flags','scenario_a','scenario_b','source_a_sha256','source_b_sha256','threshold','freeboard_required','scope','period_start','period_end','template','counting_mode','method','ground_source_sha256','source_a_mapping','source_b_mapping','evidence_a','evidence_b','scenario_a_configuration','scenario_b_configuration','ground_configuration','detail_a_configuration','detail_b_configuration','date_convention','boundary_policy','asset_selection_ids','asset_selection_absent_ids','asset_selection_column','asset_selection_duplicates_removed','count_status','duration_status','count_tolerance','duration_tolerance_hours','spill_combination_policy','qualification_status','qualification_reasons','qualification_scope','applied_scope_count','exported_count','applied_scope_unresolved_count','applied_scope_absent_count','source_scope_reviewed_at','source_scope_attestation','build_revision','candidate_provenance'];
  const common={...reportBuildBasis(),qualification_status:qualification.status,qualification_reasons:qualification.reasons.join(' '),qualification_scope:qualification.scope,
    applied_scope_count:qualification.applied_count,exported_count:qualification.exported_count,applied_scope_unresolved_count:qualification.unresolved,
    applied_scope_absent_count:qualification.absent,source_scope_reviewed_at:result.qualification?.reviewed_at,count_tolerance:result.count_tolerance,duration_tolerance_hours:result.duration_tolerance_hours,spill_combination_policy:result.spill_combination_policy,scenario_a:result.scenario_a.name,scenario_b:result.scenario_b.name,source_a_sha256:result.scenario_a.sha256,source_b_sha256:result.scenario_b.sha256,threshold:result.criteria.threshold,freeboard_required:result.criteria.freeboard_required,scope:result.scenario_a.scope,period_start:result.scenario_a.period_start,period_end:result.scenario_a.period_end,template:result.scenario_a.template,counting_mode:result.counting_mode,method:result.method,ground_source_sha256:result.ground_source?.sha256,source_a_mapping:JSON.stringify(result.scenario_a.mapping),source_b_mapping:JSON.stringify(result.scenario_b.mapping),scenario_a_configuration:JSON.stringify(result.scenario_a),scenario_b_configuration:JSON.stringify(result.scenario_b),ground_configuration:JSON.stringify(result.ground_source),detail_a_configuration:JSON.stringify(result.detail_source_a),detail_b_configuration:JSON.stringify(result.detail_source_b),date_convention:result.date_convention,boundary_policy:result.boundary_policy};
  // Record the full attestation and ID list once per export. Per-row date and source hashes remain available without multiplying large audit metadata.
  const selection={source_scope_attestation:JSON.stringify(result.qualification?.attestation||null),asset_selection_ids:JSON.stringify(result.asset_selection?.ids||[]),asset_selection_absent_ids:JSON.stringify(result.asset_selection?.absent||[]),asset_selection_column:result.asset_selection?.column||'auto',asset_selection_duplicates_removed:result.asset_selection?.duplicates_removed||0};
  return [fields.map(csvCell).join(','),...rows.map((row,index)=>{
    const values={...common,...row,flags:row.flags.join('; '),evidence_a:JSON.stringify(row.evidence_a),evidence_b:JSON.stringify(row.evidence_b),...(index===0?selection:{})};
    return fields.map(f=>csvCell(values[f])).join(',');
  })].join('\r\n');
}
function incompleteEvidence(row){
  return ['unmatched','unavailable'].includes(row.status)||row.flags.includes('freeboard_unavailable')||
    row.count_status==='unavailable'||row.duration_status==='unavailable';
}
function filterRows(rows,filter,search){return rows.filter(r=>(filter==='all'||(filter==='unresolved'?incompleteEvidence(r):r.status===filter||r.flags.includes(filter)))&&r.asset_id.toLowerCase().includes(String(search).toLowerCase()));}
// Clipboard IDs remain strings. Never infer numbers, prefixes or fuzzy matches.
const idHeading=value=>/^(?:id|identifier|nodeid|manholeid|linkid|assetid|objectid|csoid|usnodeid|dsnodeid)$/.test(String(value).toLowerCase().replace(/[^a-z0-9]/g,''));
function clipboardCells(text,delimiter){
  const rows=[];let row=[],cell='',quoted=false,atStart=true;
  const pushCell=()=>{row.push(cell.trim());cell='';atStart=true;};
  const pushRow=()=>{pushCell();if(row.some(Boolean))rows.push(row);row=[];};
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"'&&(quoted||atStart)){
      if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;
    }else if(!quoted&&ch==='\n')pushRow();
    else if(!quoted&&(delimiter?ch===delimiter:/[,;\t]/.test(ch)))pushCell();
    else {cell+=ch;if(!/\s/.test(ch))atStart=false;}
  }
  if(quoted)throw Error('A quoted ID is unfinished. Close the quote before applying.');
  pushRow();return rows;
}
function clipboardDelimiter(text){
  const counts={'\t':0,';':0,',':0};let quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"'){if(quoted&&text[i+1]==='"')i++;else quoted=!quoted;}
    else if(!quoted&&ch==='\n')break;
    else if(!quoted&&Object.hasOwn(counts,ch))counts[ch]++;
  }
  return Object.keys(counts).reduce((best,key)=>counts[key]>counts[best]?key:best,',');
}
function parseIdList(text,column='auto',knownIds=[]){
  const raw=String(text??'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!raw)return {ids:[],duplicates:0,columns:[],error:null,mode:'list'};
  try{
    // Inspect potential grid headings before treating delimiters as an ID list.
    const delimiter=clipboardDelimiter(raw);
    const grid=clipboardCells(raw,delimiter),head=grid[0]||[],candidates=head.map((v,i)=>idHeading(v)?i:-1).filter(i=>i>=0);
    const gridLike=(candidates.length>0&&grid.length>1&&head.length>1)||(delimiter==='\t'&&grid.length>1&&head.length>1);
    const columns=gridLike||/^\d+$/.test(column)?Array.from({length:grid.reduce((n,r)=>Math.max(n,r.length),0)},(_,i)=>({value:String(i),label:'Column '+(i+1)+(candidates.length?' · '+(head[i]||'unnamed'):'' )})):[];
    let values,mode='list';
    if(column!=='list'&&(gridLike||/^\d+$/.test(column))){
      const index=column==='auto'?(candidates.length===1?candidates[0]:null):Number(column);
      if(index===null||!Number.isInteger(index)||index<0||index>=columns.length)return {ids:[],duplicates:0,columns,error:'Choose the ID column, or select All cells if this is an ID list.',mode:'grid'};
      const body=candidates.length?grid.slice(1):grid;
      if(body.some(row=>index>=row.length))return {ids:[],duplicates:0,columns,error:'Some grid rows are missing the selected ID column. Check the pasted grid.',mode:'grid'};
      values=body.map(row=>row[index]);mode='grid';
    }else{
      values=clipboardCells(raw,null).flat();
      if(!/[\r\n]/.test(String(text))&&!/[\n,;\t]/.test(raw)&&!knownIds.includes(raw)&&/\s/.test(raw)){
        // A single horizontal list may use spaces; quoted IDs keep their spaces.
        const tokens=raw.match(/"(?:""|[^"])*"|'[^']*'|[^\s]+/g)||[];
        values=tokens.map(v=>v.replace(/^"|"$/g,'').replaceAll('""','"').replace(/^'|'$/g,''));
      }
      if(column!=='list'&&values.length>1&&idHeading(values[0]))values.shift();
    }
    const ids=[],seen=new Set();let duplicates=0;
    for(let value of values){value=String(value).trim();if(value.startsWith("'")&&value.endsWith("'")&&value.length>1)value=value.slice(1,-1);if(!value)continue;if(seen.has(value)){duplicates++;continue;}seen.add(value);ids.push(value);}
    if(!ids.length)return {ids,duplicates,columns,error:'No IDs found in the selected column or list.',mode};
    return {ids,duplicates,columns,error:null,mode};
  }catch(error){return {ids:[],duplicates:0,columns:[],error:error.message,mode:'list'};}
}
function selectIdRows(rows,ids){if(!ids.length)return rows.slice();const lookup=new Map(rows.map(row=>[row.asset_id,row]));return ids.map(id=>lookup.get(id)).filter(Boolean);}
function idMatchSummary(rows,ids){const known=new Set(rows.map(r=>r.asset_id));return {requested:ids.length,found:ids.filter(id=>known.has(id)).length,absent:ids.filter(id=>!known.has(id))};}
function summariseRows(rows){
  const comparable=rows.filter(r=>r.delta!=null);
  return {assets:rows.length,matched:rows.filter(r=>r.matched).length,detriment:rows.filter(r=>r.status==='detriment').length,risk:rows.filter(r=>r.status==='risk').length,improved:rows.filter(r=>r.status==='improvement').length,unresolved:rows.filter(incompleteEvidence).length,max_increase:comparable.length?comparable.reduce((n,r)=>Math.max(n,r.delta),0):null};
}
function sectionData(row,minimum){return {ground_a:row.ground_a??null,ground_b:row.ground_b??null,water_a:row.a??null,water_b:row.b??null,minimum_a:row.ground_a!=null&&minimum!=null?row.ground_a-Number(minimum):null,minimum_b:row.ground_b!=null&&minimum!=null?row.ground_b-Number(minimum):null};}
function timelineData(events){return events.filter(e=>e.start&&e.end).map(e=>({start:e.start,end:e.end,duration_hours:e.duration_hours}));}
function pairedData(rows){return [{name:'A · baseline',x:rows.map(r=>r.asset_id),y:rows.map(r=>r.a),type:'bar',marker:{color:'#788f9c'}},{name:'B · proposed',x:rows.map(r=>r.asset_id),y:rows.map(r=>r.b),type:'bar',marker:{color:'#167983'}}];}
function sourceReference(item){return {sha256:item.hash,name:item.displayName,...(item.duplicateReview?{duplicate_review:item.duplicateReview}:{})};}
function relinkSource(reference,list){
  if(!reference?.sha256)return null;
  const matches=list.filter(x=>x.hash===reference.sha256),named=matches.filter(x=>x.displayName===reference.name);
  if(reference.duplicate_review){
    const item=named.length===1?named[0]:null,review=item?.duplicateReview,prior=reference.duplicate_review;
    return review&&review.sha256===reference.sha256&&review.display_name===prior.display_name&&review.reason===prior.reason&&
      review.duplicate_of?.sha256===prior.duplicate_of?.sha256&&review.duplicate_of?.display_name===prior.duplicate_of?.display_name?item:null;
  }
  // Legacy unique canonical rename remains supported. A reviewed alias is
  // never a transparent substitute for a different source's saved identity.
  if(named.length)return named.length===1&&!named[0].duplicateReview?named[0]:null;
  return matches.length===1&&!matches[0].duplicateReview?matches[0]:null;
}
function reportOnlyWorkspace(w){return Boolean(w.detriment&&!w.mapping?.observed&&!(w.mapping?.models||[]).length&&!w.mapping?.rain&&Object.values(w.detriment).some(c=>c?.a?.reference||c?.b?.reference));}
function defaults(){return {a:{id:'',mapping:{},unit:'auto',duration_unit:'auto',flood_measure:'auto'},b:{id:'',mapping:{},unit:'auto',duration_unit:'auto',flood_measure:'auto'},ground:{id:'',mapping:{},unit:'auto'},detail_a:{id:'',mapping:{},duration_unit:'auto'},detail_b:{id:'',mapping:{},duration_unit:'auto'},threshold:'',freeboard_required:'',datum:'',scope:'',scope_confirmed:false,elevation_confirmed:false,scope_attestation:null,period_start:'',period_end:'',template:'',counting_mode:'summary',new_flooding_policy:'tolerance',count_tolerance:'0',duration_tolerance_hours:'0',spill_combination_policy:'legacy',policy_schema_version:2,filter:'detriment',search:'',sort:'severity',asset_ids_text:'',asset_ids_column:'auto',asset_ids:[],asset_ids_source:'',asset_ids_active_column:'auto',asset_ids_duplicates:0};}
function config(){return configs[kind]||(configs[kind]=defaults());}
function label(text,content){return '<label class="dt-field"><span>'+escape(text)+'</span>'+content+'</label>';}
function selectInput(key,options,value){return '<select data-key="'+escape(key)+'">'+options.map(([v,t,disabled])=>'<option value="'+escape(v)+'"'+(String(value??'')===v?' selected':'')+(disabled?' disabled':'')+'>'+escape(t)+'</option>').join('')+'</select>';}
function input(key,value,type='text',extra=''){return '<input data-key="'+escape(key)+'" type="'+type+'" value="'+escape(value)+'" '+extra+'>';}
function idSelectorHtml(){return '<section class="dt-id-selector"><h3>Manhole / link IDs</h3><label class="dt-field" for="dtAssetIds"><span>Paste the assets to assess · optional</span><textarea id="dtAssetIds" rows="4" spellcheck="false" aria-describedby="dtIdsHelp dtIdsPreview" placeholder="00123&#10;MH-12&#10;MH-12.1">'+escape(config().asset_ids_text)+'</textarea></label><p class="dt-muted" id="dtIdsHelp">Paste a list or copied ICM grid. Accepts lines, commas, semicolons or tabs; a single horizontal list can use spaces. Put IDs containing spaces on separate lines or in quotes. Matching uses the complete, case-sensitive report ID.</p><div id="dtIdColumn"></div><p id="dtIdsPreview" class="dt-muted" role="status"></p><div class="dt-id-actions"><button id="dtApplyIds" type="button">Apply list</button><button id="dtClearIds" type="button">Clear</button></div></section>';}
function idDraft(){return parseIdList(config().asset_ids_text,config().asset_ids_column,results[kind]?.rows.map(r=>r.asset_id)||[]);}
function renderIdPreview(){
  if(!$('dtIdsPreview'))return;const c=config(),p=idDraft(),column=$('dtIdColumn');
  column.innerHTML=p.columns.length?'<label class="dt-field" for="dtIdsColumn"><span>ID column</span><select id="dtIdsColumn">'+[['auto','Automatic'],['list','All cells · ID list'],...p.columns.map(x=>[x.value,x.label])].map(([v,t])=>'<option value="'+escape(v)+'"'+(c.asset_ids_column===v?' selected':'')+'>'+escape(t)+'</option>').join('')+'</select></label>':'';
  $('dtIdsColumn')?.addEventListener('change',e=>{c.asset_ids_column=e.target.value;renderIdPreview();});
  const pending=c.asset_ids_text!==c.asset_ids_source||c.asset_ids_column!==c.asset_ids_active_column;
  $('dtIdsPreview').textContent=p.error?p.error:p.ids.length?p.ids.length+' unique IDs'+(p.duplicates?' · '+p.duplicates+(p.duplicates===1?' duplicate removed':' duplicates removed'):'')+' · '+p.ids.slice(0,5).join(', ')+(p.ids.length>5?'…':'')+(pending?' · Apply to update results.':''):c.asset_ids.length?'Blank draft: Apply or Clear to remove the current list.':'No list applied: assess all report assets.';
  $('dtApplyIds').disabled=Boolean(p.error);$('dtIdsPreview').classList.toggle('dt-id-error',Boolean(p.error));
}
function applyIdList(){
  const c=config(),p=idDraft();if(p.error){renderIdPreview();return;}
  if(p.ids.length&&!c.asset_ids.length){c.filter_before_ids=c.filter;c.sort_before_ids=c.sort;}
  c.asset_ids=p.ids;c.asset_ids_source=c.asset_ids_text;c.asset_ids_active_column=c.asset_ids_column;c.asset_ids_duplicates=p.duplicates;
  if(p.ids.length){c.filter='all';c.search='';c.sort='list';}else restoreListFilters(c);
  selected=null;resultPage=0;renderIdPreview();renderResults();
}
function restoreListFilters(c){c.filter=c.filter_before_ids||'detriment';c.sort=c.sort_before_ids||'severity';delete c.filter_before_ids;delete c.sort_before_ids;}
function clearIdList(){const c=config();c.asset_ids_text='';c.asset_ids_source='';c.asset_ids_column='auto';c.asset_ids_active_column='auto';c.asset_ids_duplicates=0;c.asset_ids=[];c.search='';restoreListFilters(c);selected=null;resultPage=0;$('dtAssetIds').value='';renderIdPreview();renderResults();}
function bindIdSelector(){
  $('dtAssetIds').addEventListener('input',e=>{config().asset_ids_text=e.target.value;renderIdPreview();});
  $('dtApplyIds').onclick=applyIdList;$('dtClearIds').onclick=clearIdList;renderIdPreview();
}
// Eligibility is emitted from the native parser's actual headings, including
// mixed and generic report roles. The native calculation repeats the check.
function sourceRole(category,slot,basis){
  return slot==='ground'?'ground':slot.startsWith('detail')?'spill_detail':category==='spill'?(basis.counting_mode==='summary'?'spill_summary':'spill_detail'):category;
}
function roleReason(item,role){
  const roles=item?.parsed?.metadata?.category_roles;
  // Older saved metadata can be missing; never use it as an alternative to
  // the authoritative kernel validation when calculating.
  return Array.isArray(roles)&&!roles.includes(role)?'Not suitable for '+role.replaceAll('_',' ')+' assessment':'';
}
function sourceOptions(slot,basis,category=kind){
  const role=sourceRole(category,slot,basis);
  return [['','Select report…'],...reports().map(item=>{
    const reason=roleReason(item,role);
    return [item.id,sourceDisplayLabel(item)+(item.duplicateReview?' · declared distinct context':'')+(reason?' · '+reason:''),Boolean(reason)];
  })];
}
function resetScopeConfirmations(c){
  c.scope_confirmed=false;c.elevation_confirmed=false;c.scope_attestation=null;
}
function clearScopeControls(){
  resetScopeConfirmations(config());
  for(const key of ['scope_confirmed','elevation_confirmed']){
    const checkbox=$('dtForm')?.querySelector('[data-key="'+key+'"]');
    if(checkbox)checkbox.checked=false;
  }
}
function sourceCard(slot,title,role){
  const c=config()[slot],item=state.files.get(c.id),columns=item?.parsed?.columns||[],m=c.mapping;
  let fields=role==='ground'?['asset_id','ground']:role==='detail'?['asset_id','duration','start','end','attribute']:kind==='spill'?['asset_id',...(config().counting_mode==='summary'?['count']:[]),'duration','start','end','attribute']:['asset_id','value',...(kind==='level'?['ground']:[]),'critical_simulation','attribute'];
  const warning=(item?.parsed?.metadata?.warnings||[]).map(w=>'<p class="dt-import-warning">'+escape(w)+'</p>').join('');
  const sourceContext=item?.parsed?.metadata?.source_context||{};
  const verifiedContext=Object.entries(sourceContext).map(([key,value])=>escape(key.replaceAll('_',' '))+': '+escape(value?.value||'')).join(' · ');
  const names={asset_id:'Asset ID',value:kind==='level'?'Maximum water-level elevation':'Flood volume',ground:'Ground level (optional in A/B)',count:'Spill count',duration:'Actual total duration',start:'Exceedance start',end:'Exceedance end',attribute:'Attribute (if exported)',critical_simulation:'Critical simulation'};
  return '<section class="dt-source"><h3>'+escape(title)+'</h3>'+warning+label('Report in data sources',selectInput(slot+'.id',sourceOptions(slot,config()),c.id)+(roleReason(item,sourceRole(kind,slot,config()))?'<p class="dt-field-error" role="alert">'+escape(roleReason(item,sourceRole(kind,slot,config())))+'. Choose a matching report.</p>':''))+(item?'<details class="dt-mapping" open><summary>Column mapping & units</summary><div class="dt-fields">'+fields.map(f=>label(names[f],selectInput(slot+'.mapping.'+f,[['','Not mapped'],...columns.map(x=>[x,x])],m[f]))).join('')+(role==='ground'?label('Ground unit',selectInput(slot+'.unit',[['auto','From heading'],['m','m'],['mm','mm']],c.unit)):role!=='detail'&&kind!=='spill'?label('Value unit',selectInput(slot+'.unit',kind==='flooding'?[['auto','From heading'],['m³','m³'],['L','L'],['Ml','Ml']]:[['auto','From heading'],['m','m'],['mm','mm']],c.unit)):'')+(kind==='flooding'&&role==='scenario'?label('Flooding measure',selectInput(slot+'.flood_measure',[['auto','From report heading'],['flood_volume','Flood volume'],['flood_lost_volume','Flood + lost volume']],c.flood_measure||'auto')):'')+((kind==='spill'&&role!=='ground')?label('Duration unit',selectInput(slot+'.duration_unit',[['auto','From heading'],['h','hours'],['min','minutes'],['s','seconds']],c.duration_unit)):'')+(kind==='level'&&role==='scenario'?label('Ground unit',selectInput(slot+'.ground_unit',[['auto','From heading'],['m','m'],['mm','mm']],c.ground_unit||'auto')):'')+(m.attribute?label('Attribute value to assess',input(slot+'.attribute_value',c.attribute_value||'')):'')+ '</div></details>'+(verifiedContext?'<p class="dt-muted"><strong>Source-verified context:</strong> '+verifiedContext+'.</p>':'<p class="dt-muted">Scope/datum not independently verified from the source preamble; common context remains engineer-declared.</p>')+'<details><summary>Source preview · '+item.parsed.rows+' rows</summary><div class="dt-scroll"><table><thead><tr>'+columns.map(x=>'<th>'+escape(x)+'</th>').join('')+'</tr></thead><tbody>'+(item.parsed.preview_rows||[]).map(r=>'<tr>'+columns.map(x=>'<td>'+escape(r[x])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details>':'<p class="dt-muted">Upload or paste a report in Data / Time Series → Data Sources.</p>')+'</section>';
}
function readKey(key){return key.split('.').reduce((v,k)=>v?.[k],config());}
function setKey(key,value){const parts=key.split('.');let c=config();for(const p of parts.slice(0,-1))c=c[p];c[parts.at(-1)]=value;}
function invalidate(message='Inputs changed. Recalculate to refresh the evidence.'){generation++;results[kind]=null;selected=null;if($('dtStatus'))$('dtStatus').textContent=message;renderResults();}
function bindForm(){
  $('dtForm').querySelectorAll('[data-key]').forEach(el=>el.addEventListener(el.type==='checkbox'?'change':el.tagName==='SELECT'?'change':'input',()=>{
    const key=el.dataset.key,value=el.type==='checkbox'?el.checked:el.value,previous=readKey(key);setKey(key,value);el.removeAttribute('aria-invalid');
    if(previous!==value&&(/^(a|b|ground|detail_a|detail_b)\./.test(key)||['scope','datum','period_start','period_end','template','counting_mode'].includes(key)))clearScopeControls();
    const error=$('dtError-'+key.replaceAll('.','-'));
    if(error){el.setAttribute('aria-describedby',(el.getAttribute('aria-describedby')||'').split(' ').filter(id=>id!==error.id).join(' '));error.remove();}
    if(key.endsWith('.id')){const slot=key.split('.')[0],item=state.files.get(value),meta=item?.parsed?.metadata,mappingKind=slot==='ground'?'ground':slot.startsWith('detail')?'spill':kind;config()[slot].mapping={...(meta?.mapping_by_kind?.[mappingKind]||meta?.mapping_suggestions||{})};config()[slot].reference=item?sourceReference(item):null;if(kind==='level'&&!config().datum&&meta?.datum)config().datum=meta.datum.toUpperCase();}
    if(['scope_confirmed','elevation_confirmed'].includes(key)&&previous!==value){
      const c=config();c.scope_attestation=null;
      if(c.scope_confirmed&&(kind!=='level'||c.elevation_confirmed)){
        try{c.scope_attestation=scopeAttestation(kind,c.counting_mode,sourceConfig('a'),sourceConfig('b'),kind==='level'?sourceConfig('ground'):null,kind==='spill'?sourceConfig('detail_a'):null,kind==='spill'?sourceConfig('detail_b'):null);}
        catch{} // Invalid source selections remain unqualified; calculation validates them.
      }
    }
    invalidate();if(key.endsWith('.id')||key==='counting_mode'||key.endsWith('.mapping.attribute'))renderForm();
  }));
}
function renderForm(){
  const openSections=[...$('dtForm').querySelectorAll('details[data-dt-disclosure][open]')].map(el=>el.dataset.dtDisclosure);
  const c=config();$('dtForm').innerHTML='<div class="dt-sources">'+sourceCard('a','Scenario A · baseline','scenario')+sourceCard('b','Scenario B · proposed','scenario')+'</div><section class="dt-criteria"><h3>Assessment criteria</h3><div class="dt-fields">'+label('Common assessment scope · optional',input('scope',c.scope,'text','aria-describedby="dtScopeHelp dtStatus" placeholder="e.g. 30-year, same storms and climate allowance"'))+(kind!=='spill'?label('Increase tolerance ('+(kind==='level'?'m':'m³')+')',input('threshold',c.threshold,'number','min="0" step="any" placeholder="Enter tolerance"')):'')+(kind==='level'?label('Minimum freeboard (m) · optional',input('freeboard_required',c.freeboard_required,'number','min="0" step="any" placeholder="Leave blank to assess levels only"'))+label('Common vertical datum',input('datum',c.datum,'text','placeholder="e.g. AOD"')):'')+(kind==='flooding'?label('New flooding policy',selectInput('new_flooding_policy',[['tolerance','Apply configured volume tolerance (legacy)'],['any_new_flooding','Any new flooding is detriment']],c.new_flooding_policy)):'')+(kind==='spill'?label('Period start (inclusive)',input('period_start',c.period_start,'date'))+label('Period end (exclusive)',input('period_end',c.period_end,'date'))+label('Same statistics-template settings',input('template',c.template,'text','placeholder="threshold, integral, counting method, exclusions"'))+label('Counting basis',selectInput('counting_mode',[['summary','Authoritative summary Spill count'],['block-rows','Exported spill-block rows'],['physical-events','Exported physical-event rows']],c.counting_mode))+label('Count increase tolerance',input('count_tolerance',c.count_tolerance,'number','min="0" step="any"'))+label('Duration increase tolerance (h)',input('duration_tolerance_hours',c.duration_tolerance_hours,'number','min="0" step="any"'))+label('Overall spill policy',selectInput('spill_combination_policy',[['legacy','Legacy · count primary, mixed duration = risk'],['either_criterion','Detriment if either criterion breaches'],['count_primary','Count criterion controls overall status']],c.spill_combination_policy)):'')+'</div><p id="dtScopeHelp" class="dt-muted">Optional for calculation; required for a qualified export. Record the shared return period, storm set and climate allowance, or the assessment period for spills.</p><label class="dt-check"><input data-key="scope_confirmed" type="checkbox"'+(c.scope_confirmed?' checked':'')+'> I confirm matching scope, periods, model basis and completed ICM runs.</label>'+(kind==='level'?'<label class="dt-check"><input data-key="elevation_confirmed" type="checkbox"'+(c.elevation_confirmed?' checked':'')+'> These are maximum water-level elevations in the declared datum.</label><details data-dt-disclosure="ground"><summary>Separate common ground-level table (optional)</summary>'+sourceCard('ground','Ground levels · shared basis','ground')+'</details>':'')+(kind==='spill'?'<p class="dt-muted">Detail rows are counted only under your explicit exported-row basis. They are never inferred as UK 12/24 spills. Actual exceedance durations are retained separately from block counts. Detail dates use ISO or day/month/year model clock; rows crossing or outside the selected period are blocked pending period-specific boundary attribution.</p><details data-dt-disclosure="spill-detail"><summary>Optional exceedance detail for evidence</summary><div class="dt-sources">'+sourceCard('detail_a','Scenario A detail','detail')+sourceCard('detail_b','Scenario B detail','detail')+'</div></details>':'<p class="dt-muted">Change = B − A. A change exactly equal to tolerance does not exceed it.'+(kind==='level'?' Freeboard = ground − maximum water level; a breach is strictly below the minimum.':' New flooding follows the explicitly selected policy.')+'</p>')+'</section>';
  $('dtForm').querySelectorAll('details[data-dt-disclosure]').forEach(el=>{el.open=openSections.includes(el.dataset.dtDisclosure);});
  $('dtForm').insertAdjacentHTML('afterbegin',idSelectorHtml());bindForm();bindIdSelector();
}
function number(v,signed=false){return v==null?'—':(signed&&v>0?'+':'')+new Intl.NumberFormat('en-GB',{maximumFractionDigits:6}).format(v);}
const badge=r=>'<span class="dt-badge dt-'+r.status+'">'+escape(r.status)+'</span>';
function scopedRows(){return selectIdRows(results[kind]?.rows||[],config().asset_ids);}
function visibleRows(){const c=config(),r=results[kind];if(!r)return [];const rank={detriment:0,risk:1,unavailable:2,unmatched:2,improvement:3,unchanged:4};const rows=filterRows(scopedRows(),c.filter,c.search);return c.sort==='list'?rows:rows.sort((a,b)=>c.sort==='asset'?a.asset_id.localeCompare(b.asset_id):c.sort==='delta'?(b.delta??-Infinity)-(a.delta??-Infinity):(rank[a.status]-rank[b.status]||(b.delta??-Infinity)-(a.delta??-Infinity)||a.asset_id.localeCompare(b.asset_id)));}
function idSelectionEvidence(){const c=config();return {ids:c.asset_ids.slice(),column:c.asset_ids_active_column,duplicates_removed:c.asset_ids_duplicates,...idMatchSummary(results[kind]?.rows||[],c.asset_ids)};}
function exportViewSignature(){return JSON.stringify({filter:config().filter,search:config().search,sort:config().sort,selection:idSelectionEvidence(),selected});}
function currentExportQualification(currentView=false){
  const result=results[kind],scope=result?scopedRows():[],rows=currentView?visibleRows():scope;
  return exportQualification(result,scope,rows,idSelectionEvidence(),currentView);
}
function renderExportActions(){
  if(!$('dtExportCsv'))return;
  for(const [currentView,csvId,htmlId] of [[false,'dtExportCsv','dtExportHtml'],[true,'dtExportViewCsv','dtExportViewHtml']]){
    const q=currentExportQualification(currentView),blocked=q.status==='BLOCKED',draft=q.status==='DRAFT / UNREVIEWED';
    for(const [id,format] of [[csvId,'CSV'],[htmlId,'HTML']]){
      const button=$(id);if(!button)continue;
      button.disabled=blocked;
      button.textContent=(draft?'Draft ':'')+(currentView?'Filtered ':'Assessment ')+format;
      button.title=q.scope+(q.reasons.length?' · '+q.reasons.join(' '):' · qualified current evidence');
    }
  }
}
async function exportCsv(currentView=false){
  const authority=workspaceViewAuthority({transport:false});
  const r=results[kind],q=currentExportQualification(currentView);
  if(!r||q.status==='BLOCKED'){if($('dtStatus'))$('dtStatus').textContent=q.reasons[0];return;}
  const rows=currentView?visibleRows():scopedRows(),suffix=q.status==='DRAFT / UNREVIEWED'?'-DRAFT':'';
  const view=exportViewSignature(),exportKind=kind;
  const current=()=>authority.current()&&!window.HBWorkspaceSession?.locked()&&kind===exportKind&&results[kind]===r&&exportViewSignature()===view;
  try{
    const workspaceGeneration=await beginWorkspacePublication();
    if(!current())return;
    await publishWorkspaceBlob(workspaceGeneration,'icm-'+exportKind+'-detriment'+(currentView?'-current-view':'-full')+suffix+'.csv',
    csv({...r,asset_selection:idSelectionEvidence(),export_qualification:q},rows),'text/csv',()=>{
      if(!current())throw Error('Assessment or view changed before download.');
    });
  }catch(error){if(current())$('dtStatus').textContent=assessmentErrorMessage(error);}
}
function renderResults(){
  if(!$('dtResults'))return;const r=results[kind],c=config();renderExportActions();
  if(!r){resultPage=0;$('dtResults').innerHTML='<div class="dt-empty"><span class="dt-empty-mark">Δ</span><h3>Compare your ICM report evidence</h3><p>Select baseline A and proposed B, verify the mapped columns and assessment criteria, then calculate.</p><button type="button" id="dtGoData">Open data sources</button></div>';$('dtGoData').onclick=()=>window.__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true);$('dtDrawer').hidden=true;return;}
  const rows=visibleRows(),active=c.asset_ids.length>0,selection=idMatchSummary(r.rows,c.asset_ids),s=active?summariseRows(rows):r.summary;
  if(active&&selected&&!rows.some(row=>row.asset_id===selected))selected=null;
  const viewStatus=active?(rows.length?(s.unresolved?'partial':'complete'):'unavailable'):r.status;
  const qualification=currentExportQualification(false);
  $('dtStatus').textContent='Assessment calculated · '+qualification.status+' · '+s.detriment+' detriment · '+s.unresolved+' unresolved.'+(qualification.reasons.length?' '+qualification.reasons.join(' '):'')+(kind==='spill'?' '+(active?rows:r.rows).filter(row=>row.count_status==='detriment'||row.duration_status==='detriment').length+' assets breach at least one criterion. Incomplete evidence can overlap an adverse result.':'')+(active?' Applied list: '+selection.requested+' requested, '+rows.length+' shown.':'')+' Full exports ignore the current table filter; current-view exports reproduce it.';
  const selectionHtml=active?'<section class="dt-selection-status" aria-label="Applied asset selection"><strong>'+selection.requested+' requested · '+selection.found+' found · '+selection.absent.length+' absent from both reports</strong><p>Tables, charts and current-view exports use the applied list and current view filters. Full exports use the entire applied assessment scope. '+c.asset_ids_duplicates+(c.asset_ids_duplicates===1?' duplicate removed.':' duplicates removed.')+'</p>'+(selection.absent.length?'<details><summary>IDs absent from both reports</summary><p>'+escape(selection.absent.join(', '))+'</p></details>':'')+'</section>':'';
  $('dtResults').innerHTML='<div class="dt-comparison"><strong>'+escape(r.scenario_a.name)+' <span>→</span> '+escape(r.scenario_b.name)+'</strong><span>'+escape(r.scenario_a.scope)+' · '+s.matched+'/'+s.assets+' matched · '+escape(viewStatus)+' evidence</span></div>'+selectionHtml+'<div class="dt-metrics">'+[['Matched assets',s.matched,''],['Detriment',s.detriment,'danger'],['Maximum increase',number(s.max_increase,true)+'<small class="dt-metric-unit">'+escape(kind==='spill'?r.count_unit||'spills':kind==='level'?'m':'m³')+'</small>',''],['Risk / unresolved',s.risk+' / '+s.unresolved,'warning']].map(([t,v,color])=>'<div class="dt-metric '+color+'"><span>'+t+'</span><strong>'+v+'</strong></div>').join('')+'</div><section class="dt-chart-panel"><h3>'+(kind==='spill'?(r.count_unit==='spills'?'Spill count change':'Exported row count change'):'Change by asset')+'</h3><p class="dt-muted">'+(kind==='spill'?'Actual duration change is shown separately below.':'Positive values show an increase from baseline A. Dashed line marks the tolerance.')+' Largest 20 comparable changes by absolute magnitude shown.'+(active?' From the applied list and current view filters.':' Across the assessed population before table filters.')+'</p><div id="dtChart"></div>'+((kind==='level'||kind==='spill')?'<h3>Scenario A / B · '+(kind==='level'?'maximum level':'spill count')+'</h3><div id="dtPairedChart"></div>':'')+(kind==='spill'?'<h3>Actual duration change (hours)</h3><div id="dtDurationChart"></div>':'')+'</section><section class="dt-table-panel"><div class="dt-table-tools">'+label('Show',selectInput('filter',[['detriment','Detriment only'],['all',active?'All selected assets':'All assets'],['risk','Risk / within tolerance'],...(kind==='flooding'?[['new_flooding','New flooding']]:kind==='level'?[['new_freeboard_breach','New freeboard breach'],['existing_breach_worsening','Existing breach worsening']]:[['spill_count_detriment','Increased spill count'],['duration_increase','Increased duration']]),['improvement','Improved'],['unresolved','Unresolved']],c.filter))+label('Find asset',input('search',c.search,'search','placeholder="Manhole or CSO ID"'))+label('Sort',selectInput('sort',[...(active?[['list','Pasted list order']]:[]),['severity','Severity'],['delta','Largest increase'],['asset','Asset ID']],c.sort))+'</div><div class="dt-actions"><button type="button" id="dtResultsPrev" aria-controls="dtTable">Previous assets</button> <button type="button" id="dtResultsNext" aria-controls="dtTable">Next assets</button></div><p id="dtResultsRange" class="dt-muted" role="status"></p><div class="dt-scroll"><table id="dtTable"><thead><tr><th>Asset</th><th>Status</th><th>A ('+escape(r.rows[0]?.unit||'')+')</th><th>B ('+escape(r.rows[0]?.unit||'')+')</th><th>Δ B − A</th>'+(kind==='level'?'<th>Freeboard A / B (m)</th>':kind==='spill'?'<th>Duration A / B (h)</th><th>Δ duration (h)</th>':'')+'<th>Assessment flags</th><th>Evidence</th></tr></thead><tbody></tbody></table></div></section>';
  $('dtResults').querySelectorAll('[data-key]').forEach(el=>el.addEventListener(el.tagName==='SELECT'?'change':'input',()=>{
    const key=el.dataset.key,caret=el.selectionStart;
    setKey(key,el.value);
    resultPage=0;
    renderResults();
    const control=$('dtResults').querySelector('[data-key="'+key+'"]');
    control.focus({preventScroll:true});
    if(key==='search')control.setSelectionRange(caret,caret);
  }));
  const previous=$('dtResultsPrev'),next=$('dtResultsNext');
  previous.onclick=()=>{
    resultPage--;
    renderResultPage(rows);
    if(previous.disabled)next.focus();
  };
  next.onclick=()=>{
    resultPage++;
    renderResultPage(rows);
    if(next.disabled)previous.focus();
  };
  $('dtTable').tBodies[0].onclick=event=>{
    const button=event.target.closest('button[data-asset]');
    if(!button)return;
    drawerReturnFocus=button;
    selected=button.dataset.asset;
    renderDrawer();
    $('dtDrawer')?.focus({preventScroll:true});
  };
  renderResultPage(rows);
  drawCharts(active?{...r,rows}:r);renderDrawer();
}
function resultRowHtml(row){
  const criteriaCells=kind==='level'
    ? '<td>'+number(row.freeboard_a)+' / '+number(row.freeboard_b)+'</td>'
    : kind==='spill'
      ? '<td>'+number(row.duration_a_hours)+' / '+number(row.duration_b_hours)+'</td><td>'+number(row.duration_delta_hours,true)+'</td>'
      : '';
  return '<tr><td><strong>'+escape(row.asset_id)+'</strong></td><td>'+badge(row)+'</td><td>'+number(row.a)+
    '</td><td>'+number(row.b)+'</td><td class="dt-delta">'+number(row.delta,true)+' '+escape(row.unit)+'</td>'+criteriaCells+
    '<td>'+spillCriteriaText(row)+escape(row.flags.map(flag=>flag.replaceAll('_',' ')).join(' · '))+
    '</td><td><button type="button" data-asset="'+escape(row.asset_id)+'" aria-label="Inspect '+escape(row.asset_id)+'">Inspect</button></td></tr>';
}
function renderResultPage(rows){
  const pageCount=Math.ceil(rows.length/RESULT_PAGE_SIZE);
  resultPage=Math.max(0,Math.min(resultPage,pageCount-1));
  const start=resultPage*RESULT_PAGE_SIZE,end=Math.min(rows.length,start+RESULT_PAGE_SIZE);
  $('dtTable').tBodies[0].innerHTML=rows.slice(start,end).map(resultRowHtml).join('');
  const previous=$('dtResultsPrev'),next=$('dtResultsNext');
  previous.parentElement.hidden=pageCount<2;
  previous.disabled=resultPage===0;
  next.disabled=resultPage+1>=pageCount;
  $('dtResultsRange').textContent=rows.length
    ? 'Showing '+(start+1)+'–'+end+' of '+rows.length+' assets'
    : 'No assets match this filter.';
}
function chartFigures(r){
  const kind=r.kind,figures=[];
  function figure(id,data,layout,options){figures.push({id,data,layout,options});}
  const chartRows=r.rows.filter(x=>x.delta!==null).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||b.delta-a.delta).slice(0,20).reverse();
  const colors={detriment:'#bc3d4a',risk:'#b9771c',improvement:'#168277',unchanged:'#82939d',unavailable:'#82939d',unmatched:'#82939d'};
  function plot(id,field,unit){
    const data=r.rows.filter(x=>x[field]!=null).sort((a,b)=>Math.abs(b[field])-Math.abs(a[field])||b[field]-a[field]).slice(0,20).reverse();
    figure(id,[{type:'bar',orientation:'h',y:data.map(x=>x.asset_id),x:data.map(x=>x[field]),marker:{color:data.map(x=>colors[x.status])},hovertemplate:'%{y}: %{x} '+unit+'<extra></extra>'}],{height:Math.max(240,data.length*24+80),margin:{l:85,r:25,t:10,b:45},...(window.HydraDesign?.chartLayout()||{}),paper_bgcolor:'#fcfcfc',plot_bgcolor:'#fcfcfc',font:{family:window.HydraDesign?.family||'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',color:'#202221',size:12},xaxis:{title:{text:'B − A ('+unit+')'},zeroline:true,zerolinewidth:2,zerolinecolor:'#526975',gridcolor:'#e4e5e3'},yaxis:{type:'category',automargin:true},showlegend:false,shapes:kind!=='spill'?[{type:'line',xref:'x',yref:'paper',x0:Number(r.criteria.threshold),x1:Number(r.criteria.threshold),y0:0,y1:1,line:{color:'#b9771c',dash:'dash',width:1.5}}]:[]},{responsive:true,displaylogo:false,modeBarButtonsToRemove:['select2d','lasso2d']});
  }
  plot('dtChart','delta',kind==='spill'?r.count_unit||'spills':kind==='level'?'m':'m³');if(kind==='spill')plot('dtDurationChart','duration_delta_hours','h');
  if(kind==='level'||kind==='spill'){const values=chartRows.flatMap(x=>[x.a,x.b]).filter(x=>x!=null);figure('dtPairedChart',pairedData(chartRows),{barmode:'group',height:300,margin:{l:65,r:20,t:15,b:70},...(window.HydraDesign?.chartLayout()||{}),paper_bgcolor:'#fcfcfc',plot_bgcolor:'#fcfcfc',font:{family:window.HydraDesign?.family||'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',size:11},xaxis:{type:'category'},yaxis:{title:{text:kind==='level'?'Maximum level (m '+escape(r.scenario_a.datum)+')':(r.count_unit==='spills'?'Spill count':r.count_unit)},...(kind==='level'&&values.length?{range:[Math.min(...values)-.1,Math.max(...values)+.1]}:{})},legend:{orientation:'h'}},{responsive:true,displaylogo:false});}
  return figures;
}
function displayFigures(figures){
  if(!window.Plotly)return;
  for(const {id,data,layout,options} of figures){
    const target=$(id);
    if(target)Plotly.react(target,data,layout,options);
  }
}
function drawCharts(result){displayFigures(chartFigures(result));}
function spillCriteriaText(row){
  return row.count_status?'Count: '+escape(row.count_status)+' · duration: '+escape(row.duration_status)+'<br>':'';
}
function rawEvidence(raw){return raw?'<dl class="dt-evidence">'+Object.entries(raw).map(([k,v])=>'<dt>'+escape(k)+'</dt><dd>'+escape(v)+'</dd>').join('')+'</dl>':'<p>Asset absent from this report.</p>';}
function renderDrawer(){
  const row=results[kind]?.rows.find(x=>x.asset_id===selected),drawer=$('dtDrawer');drawer.hidden=!row;if(!row){resizeAssessmentCharts();return;}
  drawer.innerHTML='<button class="dt-close" id="dtClose" type="button" aria-label="Close asset evidence">×</button><small>ASSET EVIDENCE</small><h2>'+escape(row.asset_id)+'</h2>'+badge(row)+'<p>'+spillCriteriaText(row)+escape(row.flags.map(x=>x.replaceAll('_',' ')).join(' · '))+'</p><p><strong>Δ '+number(row.delta,true)+' '+escape(row.unit)+'</strong></p>'+(kind==='level'?'<p>Ground A / B: '+number(row.ground_a)+' / '+number(row.ground_b)+' m<br>Freeboard A / B: '+number(row.freeboard_a)+' / '+number(row.freeboard_b)+' m</p>':'')+(kind==='level'?'<h3>A / B elevation section</h3><div id="dtSectionChart"></div>':kind==='spill'?'<h3>Exceedance timeline · model clock</h3><div id="dtTimelineChart"></div><p class="dt-muted">Bars show exported start/end spans. Actual exceedance duration is retained independently; a spill-block span can include non-spilling intervals.</p>':'')+'<h3>Scenario A · raw report</h3>'+rawEvidence(row.evidence_a)+'<h3>Scenario B · raw report</h3>'+rawEvidence(row.evidence_b)+(kind==='spill'?['a','b'].map(s=>'<h3>Scenario '+s.toUpperCase()+' · exceedance details</h3>'+((row['details_'+s]||[]).length?'<div class="dt-scroll"><table><thead><tr><th>Start</th><th>End</th><th>Actual duration (h)</th></tr></thead><tbody>'+row['details_'+s].map(e=>'<tr><td>'+escape(e.start)+'</td><td>'+escape(e.end)+'</td><td>'+number(e.duration_hours)+'</td></tr>').join('')+'</tbody></table></div>':'<p class="dt-muted">No detail report linked.</p>')).join(''):'')+'<p class="dt-muted">Display values use up to six decimal places. CSV retains calculated numeric precision and raw source evidence.</p>';
  drawEvidenceCharts(row);resizeAssessmentCharts();
  $('dtClose').onclick=()=>{const id=selected;selected=null;drawer.hidden=true;resizeAssessmentCharts();const target=drawerReturnFocus?.isConnected?drawerReturnFocus:$('dtResults')?.querySelector('[data-asset="'+CSS.escape(id||'')+'"]');(target||$('dtResults')?.querySelector('[data-key="filter"]'))?.focus({preventScroll:true});drawerReturnFocus=null;};
  drawer.onkeydown=event=>{
    if(event.key==='Escape'){event.preventDefault();$('dtClose')?.click();return;}
    if(event.key!=='Tab'||getComputedStyle(drawer).position!=='fixed')return;
    const controls=[drawer,...drawer.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el=>el.getClientRects().length);
    const index=controls.indexOf(document.activeElement);
    if((event.shiftKey&&index===0)||(!event.shiftKey&&index===controls.length-1)){event.preventDefault();$('dtClose')?.click();}
  };
}
function resizeAssessmentCharts(){if(!window.Plotly)return;requestAnimationFrame(()=>{for(const id of ['dtChart','dtPairedChart','dtDurationChart']){const el=$(id);if(el?.data)Promise.resolve(Plotly.Plots.resize(el)).catch(()=>{});}});}
function drawEvidenceCharts(row){displayFigures(assetFigures(results[kind],row));}
function assetFigures(r,row){
  const kind=r.kind,figures=[],layout={height:330,margin:{l:65,r:20,t:15,b:110},font:{family:window.HydraDesign?.family||'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',size:11},legend:{orientation:'v',x:0,y:-.3,font:{size:10}},...(window.HydraDesign?.chartLayout()||{}),paper_bgcolor:'#fcfcfc',plot_bgcolor:'#fcfcfc'};
  function figure(id,data,layout,options){figures.push({id,data,layout,options});}
  if(kind==='level'){
    const d=sectionData(row,r.criteria.freeboard_required),values=Object.values(d).filter(x=>x!=null),traces=[['Ground',[d.ground_a,d.ground_b],'#8d7756','solid'],['Water level',[d.water_a,d.water_b],'#167983','solid'],['Minimum freeboard envelope',[d.minimum_a,d.minimum_b],'#bc3d4a','dash']].filter(([_n,ys])=>ys.some(x=>x!=null)).map(([name,y,color,dash])=>({name,x:['A','B'],y,type:'scatter',mode:'lines+markers',line:{color,dash},connectgaps:false}));
    figure('dtSectionChart',traces,{...layout,xaxis:{type:'category'},yaxis:{title:{text:'Elevation (m '+r.scenario_a.datum+')'},...(values.length?{range:[Math.min(...values)-.1,Math.max(...values)+.1]}:{})}},{responsive:true,displaylogo:false});
  }
  if(kind==='spill'){
    const clock=value=>Date.parse(value.replace(' ','T')+'Z'),traces=['a','b'].map(side=>{const events=timelineData(row['details_'+side]||[]);return {name:'Scenario '+side.toUpperCase(),type:'bar',orientation:'h',y:events.map(()=>side==='a'?'A · baseline':'B · proposed'),base:events.map(e=>clock(e.start)),x:events.map(e=>clock(e.end)-clock(e.start)),customdata:events.map(e=>[e.start,e.end,e.duration_hours]),marker:{color:side==='a'?'#788f9c':'#167983'},hovertemplate:'%{customdata[0]} → %{customdata[1]}<br>Actual duration: %{customdata[2]} h<extra>%{fullData.name}</extra>'};});
    figure('dtTimelineChart',traces,{...layout,height:270,margin:{l:90,r:12,t:15,b:75},showlegend:false,barmode:'overlay',xaxis:{type:'date',nticks:4,tickformat:'%b\n%Y',tickangle:0,automargin:true,title:{text:'Exported event span',standoff:15}},yaxis:{type:'category',automargin:true}},{responsive:true,displaylogo:false});
  }
  return figures;
}
function sourceConfig(slot,basis=config(),id=basis[slot].id,category=kind,strict=true){const c=basis[slot],item=state.files.get(id);if(!isReport(item)){if(strict&&(slot==='a'||slot==='b'))throw Error('Select both reports from Data Sources.');return null;}const reason=roleReason(item,sourceRole(category,slot,basis));if(strict&&reason)throw Error(reason+'. Choose a matching report.');return {...c,id,reference:sourceReference(item),path:item.virtualPath,name:item.displayName,sha256:item.hash,...(item.duplicateReview?{duplicate_review:item.duplicateReview}:{}),report_kind:item.parsed.metadata.report_kind,source_context:item.parsed.metadata.source_context||{},datum:basis.datum,scope:basis.scope.trim(),period_start:basis.period_start,period_end:basis.period_end,template:basis.template.trim()};}
function scopeSourceBasis(source){
  if(!source)return null;
  return {sha256:source.sha256,report_kind:source.report_kind,mapping:{...(source.mapping||{})},
    unit:source.unit||'auto',duration_unit:source.duration_unit||'auto',ground_unit:source.ground_unit||'auto',
    flood_measure:source.flood_measure||source.measure||'auto',scope:(source.scope||'').trim(),datum:source.datum||'',
    period_start:source.period_start||'',period_end:source.period_end||'',template:(source.template||'').trim(),
    source_context:source.source_context||{},attribute_value:(source.attribute_value||'').trim(),...(source.duplicate_review?{duplicate_review:source.duplicate_review}:{})};
}
function scopeAttestation(category,mode,a,b,ground,detailA,detailB,reviewedAt=new Date().toISOString()){
  if(!a?.scope?.trim()||!b?.scope?.trim()||[a,b,ground,detailA,detailB].some(source=>source&&(!/^[0-9a-f]{64}$/.test(source.sha256||'')||!Object.keys(source.mapping||{}).length)))return null;
  return {kind:'detriment-source-scope-v1',reviewed_at:reviewedAt,basis:{category,counting_mode:mode,
     scenario_a:scopeSourceBasis(a),scenario_b:scopeSourceBasis(b),ground:scopeSourceBasis(ground),detail_a:scopeSourceBasis(detailA),detail_b:scopeSourceBasis(detailB)}};
}
function assessmentCriteria(category,c,includeReview=true){return {policy_schema_version:2,...(includeReview&&c.scope_attestation?{scope_attestation:c.scope_attestation}:{}),scope_confirmed:c.scope_confirmed,elevation_confirmed:c.elevation_confirmed,threshold:category==='spill'?0:c.threshold,freeboard_required:c.freeboard_required===''?null:c.freeboard_required,counting_mode:c.counting_mode,new_flooding_policy:c.new_flooding_policy,count_tolerance:c.count_tolerance,duration_tolerance_hours:c.duration_tolerance_hours,spill_combination_policy:c.spill_combination_policy};}
function batchContext(category){
  const c=configs[category]??defaults();
  return {baseline:state.files.get(c.a.id)?.displayName||'',proposalTemplate:state.files.get(c.b.id)?.displayName||'',
    mapping:Object.entries(c.b.mapping||{}).filter(([,column])=>column),scope:c.scope,initialProposal:c.b.id,initialDetail:c.detail_b.id,
    reports:sourceOptions('b',c,category).filter(option=>option[0]&&option[0]!==c.a.id),
    detailReports:sourceOptions('detail_b',c,category).filter(option=>option[0]&&option[0]!==c.a.id)};
}
function batchArguments(category,drafts,attestations=[]){
  const c=configs[category]??defaults();
  const baseline=sourceConfig('a',c,c.a.id,category);
  if(!c.scope_confirmed||!c.scope.trim())throw Error('Configure and confirm a common assessment scope first.');
  if(!isReport(state.files.get(c.b.id))||!c.b.mapping.asset_id)throw Error('Configure the reviewed Proposed B report mapping first.');
  if(category==='level'&&!c.elevation_confirmed)throw Error('Confirm water-level elevations and the common vertical datum.');
  const candidates=drafts.map(({label,id,detail},index)=>{
    const report=sourceConfig('b',c,id,category,false);
    // Keep independent valid proposals. The native role/mapping gate evaluates
    // each one, even for a forced or restored incompatible selection.
    const detailReport=category==='spill'&&detail?sourceConfig('detail_b',c,detail,category,false):null;
    return {label,report,detail:detailReport,detail_requested:Boolean(category==='spill'&&detail),...(attestations[index]?{scope_attestation:attestations[index]}:{})};
  });
  return {kind:category,baseline_json:JSON.stringify(baseline),candidates_json:JSON.stringify(candidates),
    criteria_json:JSON.stringify(assessmentCriteria(category,c,false)),ground_json:JSON.stringify(category==='level'?sourceConfig('ground',c,c.ground.id,category):null),
    detail_a_json:JSON.stringify(category==='spill'?sourceConfig('detail_a',c,c.detail_a.id,category):null)};
}
async function calculateBatch(args){await ensureEngineBoot();return engine.call('detriment_scenario_batch',args,'advanced_bridge');}
function setupError(key,message){
  const field=$('dtForm').querySelector('[data-key="'+key+'"]');
  if(field){
    const id='dtError-'+key.replaceAll('.','-');let error=$(id);
    if(!error){error=document.createElement('span');error.id=id;error.className='dt-field-error';error.setAttribute('role','alert');if(field.type==='checkbox')field.parentElement.after(error);else field.parentElement.append(error);}
    error.textContent=message;field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',[...new Set([...(field.getAttribute('aria-describedby')||'').split(' ').filter(Boolean),id])].join(' '));
    field.focus({preventScroll:true});error.scrollIntoView({block:'center',inline:'nearest'});
  }
  throw Error(message);
}
function assessmentErrorMessage(error){
  const message=String(error?.message||error),validation=message.match(/(?:^|\n)(?:[\w.]+\.)?ValueError:\s*([^\n]+)\s*$/);
  if(validation)return validation[1].trim();
  return message.includes('Traceback (most recent call last)')?'The assessment could not be completed. Check the report mappings and assessment criteria, then retry.':message;
}
async function calculate(){
  if(busy||window.HBWorkspaceSession?.locked())return;
  const c=config(),runKind=kind,runGeneration=++generation,job=assessmentJobs.start();
  const current=()=>job.current()&&!window.HBWorkspaceSession?.locked()&&runGeneration===generation&&runKind===kind;
  busy=true;results[runKind]=null;renderResults();$('runDetrimentBtn').disabled=true;$('dtStatus').textContent='Comparing authoritative report values…';
  try{
    if(!c.scope_confirmed)setupError('scope_confirmed','Confirm matching assessment scope and completed ICM runs.');
    if(kind==='level'&&!c.elevation_confirmed)setupError('elevation_confirmed','Confirm water-level elevations and the common vertical datum.');
    const a=sourceConfig('a'),b=sourceConfig('b');if(a.path===b.path)throw Error('Select separate baseline and proposed reports.');
    const criteria=assessmentCriteria(kind,c);
    const result=await job.worker.call('detriment_result',{kind,scenario_a_json:JSON.stringify(a),scenario_b_json:JSON.stringify(b),criteria_json:JSON.stringify(criteria),ground_json:JSON.stringify(kind==='level'?sourceConfig('ground'):null),detail_a_json:JSON.stringify(kind==='spill'?sourceConfig('detail_a'):null),detail_b_json:JSON.stringify(kind==='spill'?sourceConfig('detail_b'):null)},'advanced_bridge');
    if(!current())return;
    let chartError=null;
    try{await loadVendorScript('Plotly');}catch(error){chartError=error;}
    if(!current())return;
    results[kind]=result;selected=null;resultPage=0;renderIdPreview();renderResults();
    if(chartError)$('dtStatus').textContent+=' '+assessmentErrorMessage(chartError);
  }catch(err){if(current()){results[kind]=null;renderResults();$('dtStatus').textContent=assessmentErrorMessage(err);}}
  finally{if(job.finish()){busy=false;finishNativeRunControl($('runDetrimentBtn'));}}
}
async function exportHtml(currentView=false){
  const r=results[kind],qualification=currentExportQualification(currentView);
  if(!r||qualification.status==='BLOCKED'){if($('dtStatus'))$('dtStatus').textContent=qualification.reasons[0];return;}
  const draft=qualification.status==='DRAFT / UNREVIEWED';
  const rows=currentView?visibleRows():scopedRows(),exportKind=kind,exportGeneration=generation,exportView=exportViewSignature(),selection=idSelectionEvidence();
  const {filter,search}=config();
  const selectedRow=currentView&&!$('dtDrawer').hidden?rows.find(row=>row.asset_id===selected):null;
  const charts=chartFigures({...r,rows});
  if(selectedRow)charts.push(...assetFigures(r,selectedRow));
  const evidence={...reportBuildBasis(),qualification,source_scope_review:r.qualification,provenance:r.provenance,criteria:r.criteria,scenario_a:r.scenario_a,scenario_b:r.scenario_b,ground_source:r.ground_source,detail_source_a:r.detail_source_a,detail_source_b:r.detail_source_b,date_convention:r.date_convention,boundary_policy:r.boundary_policy,counting_mode:r.counting_mode,asset_selection:selection};
  const job=htmlExportJobs[Number(currentView)].start(workspaceViewAuthority({transport:false}));
  const current=()=>job.current()&&!window.HBWorkspaceSession?.locked()&&exportGeneration===generation&&exportKind===kind&&results[kind]===r&&exportView===exportViewSignature();
  const button=$(currentView?'dtExportViewHtml':'dtExportHtml');button.disabled=true;
  try{
    const workspaceGeneration=await beginWorkspacePublication();
    if(!current())return;
    await loadVendorScript('Plotly');
    if(!current())return;
    const figures=[];
    const chartNames={dtChart:'Change by asset',dtPairedChart:'Scenario A / B',dtDurationChart:'Actual duration change',
      dtSectionChart:'Selected asset · elevation section',dtTimelineChart:'Selected asset · exported event spans'};
    const host=document.createElement('div');
    host.style.cssText='position:fixed;left:-12000px;width:1100px;';
    document.body.append(host);
    try{
      for(const {id,data,layout} of charts){
        const plotted=data[0]?.x?.length||data[0]?.y?.length;
        if(!plotted&&!data.some(trace=>trace.x?.length||trace.y?.length))continue;
        const title=chartNames[id],assetFigure=id==='dtSectionChart'||id==='dtTimelineChart';
        const caption=assetFigure?selectedRow.asset_id:
          'Largest '+plotted+' comparable changes from '+rows.length+' exported rows (maximum 20). Rows without a comparable value for this figure remain in the table.';
        await Plotly.newPlot(host,data,{...layout,autosize:false,width:1100},{staticPlot:true,displaylogo:false});
        if(!current())return;
        const src=await Plotly.toImage(host,{format:'png',width:1100,height:layout.height,scale:1.5});
        if(!current())return;
        figures.push('<figure><h3>'+escape(title)+'</h3><img alt="'+escape(title)+'" src="'+src+'"><figcaption>'+escape(caption)+'</figcaption></figure>');
        Plotly.purge(host);
      }
    }finally{Plotly.purge(host);host.remove();}
    if(!current())return;
    const unit=r.rows[0]?.unit||'',level=exportKind==='level',spill=exportKind==='spill',exportStatus=(currentView||selection.ids.length)?(rows.length?(summariseRows(rows).unresolved?'partial':'complete'):'unavailable'):r.status;
    const draftStyle=draft?'@page{size:A4 landscape;margin:16mm 12mm 12mm;@top-right{content:"DRAFT / UNREVIEWED";font:700 11pt system-ui;color:#873b24;vertical-align:middle}}':'';
    const body='<style>'+draftStyle+'.dt-report img{width:100%;height:auto}.dt-report figure{margin:20px 0;break-inside:avoid}.dt-report pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:10px}.dt-report table{font-variant-numeric:tabular-nums}.dt-report .dt-detriment{color:#a02d3e}.dt-report .dt-risk{color:#8c5e17}.dt-report .dt-improvement{color:#0c7266}</style><article class="dt-report">'+
      (draft?'<div class="note"><strong>DRAFT / UNREVIEWED — not a qualified engineering deliverable.</strong><p>'+escape(qualification.scope)+'. '+escape(qualification.reasons.join(' '))+'</p><small>For a printed draft, use a browser supporting repeated page marks.</small></div>':'<div class="note">Qualified current '+escape(qualification.scope)+'.</div>')+
      '<h2>'+escape(r.scenario_a.name)+' → '+escape(r.scenario_b.name)+'</h2><p>'+escape(r.method)+'</p><p>Scope: '+escape(r.scenario_a.scope)+'. Evidence status: '+escape(exportStatus)+'.</p>'+
      '<p>'+(currentView?'Current-view export: '+rows.length+'/'+r.rows.length+' assets · '+escape(filter)+' · search '+escape(search||'(none)')+'.':'Full assessment export: '+rows.length+' assets in the applied assessment scope; transient table filter/search are ignored.')+'</p>'+
      (spill?'<p>Counting basis: '+escape(r.counting_mode)+' ('+escape(r.count_unit)+'). Actual duration is independent of the exported start/end span. Detail rows are not automatically UK 12/24 counts.</p>':'')+
      (selection.ids.length?'<h2>Applied manhole / link IDs</h2><p>'+selection.requested+' requested · '+selection.found+' found · '+selection.absent.length+' absent from both reports · '+selection.duplicates_removed+(selection.duplicates_removed===1?' duplicate removed.</p>':' duplicates removed.</p>')+'<p>Requested IDs: '+escape(selection.ids.join(', '))+'</p>'+(selection.absent.length?'<p>Absent IDs: '+escape(selection.absent.join(', '))+'</p>':''):'')+figures.join('')+'<h2>Assessment results</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Asset</th><th>Status</th><th>A ('+escape(unit)+')</th><th>B ('+escape(unit)+')</th><th>Δ B − A</th>'+
      (level?'<th>Ground A / B (m)</th><th>Freeboard A / B (m)</th>':spill?'<th>Actual duration A / B (h)</th><th>Δ duration (h)</th>':'')+'<th>Flags</th></tr></thead><tbody>'+
      rows.map(x=>'<tr><td>'+escape(x.asset_id)+'</td><td class="dt-'+escape(x.status)+'">'+escape(x.status)+'</td><td>'+number(x.a)+'</td><td>'+number(x.b)+'</td><td>'+number(x.delta,true)+' '+escape(x.unit)+'</td>'+
        (level?'<td>'+number(x.ground_a)+' / '+number(x.ground_b)+'</td><td>'+number(x.freeboard_a)+' / '+number(x.freeboard_b)+'</td>':spill?'<td>'+number(x.duration_a_hours)+' / '+number(x.duration_b_hours)+'</td><td>'+number(x.duration_delta_hours,true)+'</td>':'')+
        '<td>'+spillCriteriaText(x)+escape(x.flags.join('; '))+'</td></tr>').join('')+'</tbody></table></div><h2>Assessment criteria and source provenance</h2><pre>'+escape(JSON.stringify(evidence,null,2))+'</pre><h2>Asset evidence · full calculation precision</h2><pre>'+escape(JSON.stringify(rows,null,2))+'</pre></article>';
    await window.HydraDesign.prepareReportFont();
    if(!current())return;
    let report=reportShell((draft?'DRAFT / UNREVIEWED — ':'')+'Hydra Bench · '+titles[exportKind],'Baseline A compared with proposed B · '+r.scenario_a.scope,body,true);
    // Independent body-level repeating mark survives Chromium print when
    // margin-box CSS is removed. Other print engines must be qualified.
    if(draft)report=report.replace('</head>','<style>.hb-draft-repeat{display:none}@media print{.hb-draft-repeat{display:block;position:fixed;z-index:10000;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-25deg);color:#873b24;opacity:.26;font:800 27pt system-ui;white-space:nowrap;pointer-events:none}}</style></head>')
      .replace('</body>','<div class="hb-draft-repeat" aria-hidden="true">DRAFT / UNREVIEWED</div></body>');
    await publishWorkspaceBlob(workspaceGeneration,'icm-'+exportKind+'-detriment'+(currentView?'-current-view':'-full')+(draft?'-DRAFT':'')+'.html',report,'text/html',()=>{
      if(!current())throw Error('Assessment or view changed before download.');
    });
  }catch(error){if(current())$('dtStatus').textContent='Report export failed: '+assessmentErrorMessage(error);}
  finally{const owned=current();if(job.finish()&&owned)renderExportActions();}
}
function refresh(){const list=reports(),signature=list.map(x=>x.id+':'+x.hash).sort().join('|');if(signature===poolSignature)return;poolSignature=signature;generation++;for(const k of Object.keys(configs)){results[k]=null;for(const slot of ['a','b','ground','detail_a','detail_b']){const c=configs[k][slot];if(!state.files.has(c.id)){const hadSource=Boolean(c.id),match=relinkSource(c.reference,list);c.id=match?.id||'';if(match)c.reference=sourceReference(match);if(hadSource&&!match)resetScopeConfirmations(configs[k]);}else if(c.id&&c.reference?.sha256!==state.files.get(c.id)?.hash){resetScopeConfirmations(configs[k]);}}}if($('dtForm')){renderForm();renderResults();$('dtStatus').textContent='Report sources changed. Verify selection and recalculate.';}}
function persist(){return JSON.parse(JSON.stringify(configs,(_key,value)=>value));}
function stageWorkspace(saved,files){
  const list=[...files.values()].filter(isReport);
  return Object.fromEntries(['flooding','level','spill'].map(category=>{
    const config=Object.assign(defaults(),structuredClone(saved?.[category]||{}));
    resetScopeConfirmations(config);
    for(const slot of ['a','b','ground','detail_a','detail_b']){
      const entry=config[slot],match=relinkSource(entry.reference,list);
      entry.id=match?.id||'';
      if(match)entry.reference=sourceReference(match);
      entry.mapping=entry.mapping||{};
    }
    return [category,config];
  }));
}
function installPersistence(){
  const originalSave=workspaceObject;workspaceObject=function(...args){const w=originalSave(...args);w.detriment=persist();for(const c of Object.values(w.detriment))for(const slot of ['a','b','ground','detail_a','detail_b']){delete c[slot].id;}return w;};
}

function installWorkspace(staged){
  generation++;
  assessmentJobs.clear();busy=false;finishNativeRunControl($('runDetrimentBtn'));
  for(const category of ['flooding','level','spill']){
    configs[category]=staged[category];
    results[category]=null;
  }
  if($('dtForm')){renderForm();renderResults();$('dtStatus').textContent='Configuration restored. Recalculate to create current evidence.';}
}

function mount(){
  const panel=document.createElement('section');panel.id='tab-detriment';panel.className='tab-panel';panel.hidden=true;
  panel.innerHTML='<div class="panel dt-workspace"><div class="dt-top"><div><small>Scenario comparison</small><h2 id="dtTitle">Flooding detriment</h2></div><div class="dt-actions"><button id="dtExportCsv" type="button" disabled title="All assessed assets in the applied ID scope">Assessment CSV</button><button id="dtExportHtml" type="button" disabled title="All assessed assets in the applied ID scope">Assessment HTML</button><button id="dtExportViewCsv" type="button" disabled title="Only rows matching the table filters and search">Filtered CSV</button><button id="dtExportViewHtml" type="button" disabled title="Only rows matching the table filters and search">Filtered HTML</button><button id="runDetrimentBtn" type="button" class="primary">Calculate detriment</button></div></div><p id="dtStatus" class="dt-status" role="status">Upload ICM reports in Data Sources to begin.</p><div class="dt-layout"><aside id="dtForm" aria-label="Comparison setup"></aside><div id="dtResults"></div><aside id="dtDrawer" class="dt-drawer" hidden tabindex="0" aria-label="Asset evidence"></aside></div></div>';
  document.querySelector('main.shell').appendChild(panel);
  const upload=document.createElement('details');upload.id='dtReportUpload';upload.className='dt-upload';upload.innerHTML='<summary>ICM assessment reports · upload or paste</summary><p>Worst-case flooding/level reports, ground levels, or exceedance summary/detail. Reports share the source pool and remain separate from time-series mappings.</p><div class="dt-upload-controls">'+label('Report type','<select id="dtReportType"><option value="auto">Detect report type</option><option value="flooding">Flooding worst case</option><option value="level">Level worst case</option><option value="ground">Ground levels</option><option value="spill_summary">Spill / exceedance summary</option><option value="spill_detail">Exceedance detail</option><option value="generic">Other report (map columns)</option></select>')+'<button id="dtUploadBtn" type="button">Add report files</button><input id="dtFileInput" type="file" multiple accept=".csv,.tsv,.txt" hidden></div><div class="dt-paste">'+label('Pasted report name','<input id="dtPasteName" placeholder="e.g. Baseline flooding">')+label('Paste copied grid with headings','<textarea id="dtPasteGrid" rows="4" placeholder="Copy the ICM or spreadsheet report including its header row"></textarea>')+'<button id="dtPasteBtn" type="button">Add pasted report</button><span id="dtUploadStatus" role="status"></span></div>';
  document.querySelector('.source-panel').appendChild(upload);
  async function addFiles(files){try{for(const f of files)forced.set(f,$('dtReportType').value);$('dtUploadStatus').textContent='Importing reports…';await importGuard(()=>ingestFiles(files));$('dtUploadStatus').textContent='Review source status and mapping previews before assessment.';}catch(err){$('dtUploadStatus').textContent=String(err?.message||err);}}
  $('dtUploadBtn').onclick=()=>$('dtFileInput').click();$('dtFileInput').onchange=async e=>{await addFiles([...e.target.files]);e.target.value='';};
  $('dtPasteBtn').onclick=async()=>{const name=$('dtPasteName').value.trim(),text=$('dtPasteGrid').value;if(!name||!text.trim()){$('dtUploadStatus').textContent='Enter a report name and paste a grid with headings.';return;}await addFiles([new File([text],name.replace(/\.(csv|tsv|txt)$/i,'')+'.csv',{type:'text/csv'})]);};
  $('runDetrimentBtn').onclick=calculate;
  const saveCsv=currentView=>()=>void exportCsv(currentView);
  $('dtExportCsv').onclick=saveCsv(false);
  $('dtExportViewCsv').onclick=saveCsv(true);
  $('dtExportHtml').onclick=()=>exportHtml(false);$('dtExportViewHtml').onclick=()=>exportHtml(true);
  renderForm();renderResults();installPersistence();refresh();
}
// Compact, authoritative calculator evidence for local diagram publications.
// Do not copy virtual paths or duplicate an attestation for each rendered asset.
function publicationSourceBasis(result,scopeRows=result?.rows||[],selection={ids:[],requested:0,found:0,absent:[]}){
  if(!result)return null;
  const source=record=>{
    if(!record)return null;
    const keys=['name','sha256','report_kind','mapping','unit','duration_unit','ground_unit','flood_measure',
      'flood_measure_resolved','flood_measure_basis','datum','scope','period_start','period_end','template','source_context','attribute_value','duplicate_review'];
    return Object.fromEntries(keys.filter(key=>Object.hasOwn(record,key)).map(key=>[key,record[key]]));
  };
  const roles={baseline:source(result.scenario_a),proposed:source(result.scenario_b),ground:source(result.ground_source),
    baseline_detail:source(result.detail_source_a),proposed_detail:source(result.detail_source_b)};
  const {scope_attestation,...criteria}=result.criteria||{};
  const qualification=exportQualification(result,scopeRows,scopeRows,selection,false);
  return {schema:'hydra-detriment-publication-basis-v1',category:result.kind,method:result.method,
    sources:roles,criteria,canonical_units:[...new Set(scopeRows.map(row=>row.unit).filter(Boolean))],
    duration_unit:scopeRows.some(row=>row.duration_delta_hours!=null)?'h':null,
    freeboard_unit:scopeRows.some(row=>row.freeboard_b!=null||row.freeboard_a!=null)?'m':null,
    applied_scope:{mode:selection.ids?.length?'explicit_ids':'full_assessment',ids:selection.ids||[],
      requested:selection.requested||0,found:selection.found||0,absent:selection.absent||[],assessed:scopeRows.length},
    qualification,
    // The calculator verified the bytes/configuration; its scope attestation
    // is the engineer's declaration, not independent model-run authentication.
    review:result.qualification||null,
    source_identity:'Recorded SHA-256 of local imported report bytes; no independent model-run authentication.'};
}
const schematicEvidenceCache=new WeakMap();
function schematicEvidence(page){
  const result=results[page];
  if(!result)return null;
  const ids=configs[page]?.asset_ids||[],selectionKey=JSON.stringify(ids);
  const previous=schematicEvidenceCache.get(result);
  if(previous?.selectionKey===selectionKey)return previous.view;
  const sources=[result.scenario_a,result.scenario_b];
  if(sources.some(source=>!source.sha256))return null;
  // Source signature identifies the explicitly confirmed physical association.
  // Applied ID selection changes the decision surface, not the source identity.
  const signature=JSON.stringify(sources.map(({sha256,mapping,scope,period_start,period_end,template,datum})=>
    [sha256,mapping,scope,period_start,period_end,template,datum]));
  const scopeRows=selectIdRows(result.rows,ids),selection=idMatchSummary(result.rows,ids);
  const qualification=exportQualification(result,scopeRows,scopeRows,selection,false);
  const scope=ids.length?selection.found+' of '+selection.requested+' applied IDs found':scopeRows.length+' assets · full assessment';
  const caption=sources.map(source=>source.name).join(' → ')+' · '+scope+' · '+qualification.status+
    (qualification.reasons.length?' — '+qualification.reasons.join(' '):'');
  const basis=publicationSourceBasis(result,scopeRows,{...selection,ids:ids.slice()});
  const view={signature,caption,qualification,selection,basis,allIds:new Set(result.rows.map(row=>row.asset_id)),
    rows:new Map(scopeRows.map(row=>[row.asset_id,row]))};
  schematicEvidenceCache.set(result,{selectionKey,view});
  return view;
}
function openSchematicEvidence(page,id){
  if(!schematicEvidence(page)?.rows.has(id))return;
  window.__ICM_PRECISION_WORKBENCH__.navigate('detriment',page,true);
  const rows=visibleRows(),index=rows.findIndex(row=>row.asset_id===id);
  if(index>=0){
    resultPage=Math.floor(index/RESULT_PAGE_SIZE);
    renderResultPage(rows);
  }
  selected=id;
  drawerReturnFocus=null;
  renderDrawer();
  $('dtDrawer')?.focus();
}
function assessmentPairs(){
  return Object.entries(results).filter(([page,result])=>result&&result.scenario_a.sha256&&result.scenario_b.sha256)
    .map(([page,result])=>({result,assetIds:configs[page]?.asset_ids||[]}));
}
window.ICMDetriment={stageWorkspace,installWorkspace,scopeAttestation,exportQualification,publicationSourceBasis,schematicEvidence,openSchematicEvidence,assessmentPairs,escape,csvCell,csv,sectionData,timelineData,pairedData,relinkSource,reportOnlyWorkspace,filterRows,parseIdList,selectIdRows,idMatchSummary,summariseRows,idSelectionEvidence,visibleRows,scopedRows,isReport,detectReport,reportKind,assessmentErrorMessage,refresh,batchContext,batchArguments,calculateBatch,currentCategory:()=>kind,result:()=>results[kind],config:()=>config(),routes:{label:'Detriment Assessment',icon:'verify',pages:Object.fromEntries(Object.entries(titles).map(([k,t])=>[k,{label:t,title:t,description:'Compare baseline A with proposed B using ICM report evidence, explicit criteria and auditable asset-level results.',tab:'detriment',root:()=>$('tab-detriment')}]))}};
window.addEventListener('icm:source-pool-changed',refresh);
window.addEventListener('icm:route-changed',e=>{if(e.detail.workspace==='detriment'&&Object.hasOwn(titles,e.detail.page)){if(kind!==e.detail.page){kind=e.detail.page;generation++;selected=null;resultPage=0;if($('dtStatus'))$('dtStatus').textContent='Review the selected report sources and assessment basis.';}renderForm();renderResults();$('dtTitle').textContent=titles[kind];}});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
