/* Canonical browser-side project/domain registry.
 *
 * Imported files are classified once into sources, engineering series, assets
 * and relationships. Existing selectors remain for backwards-compatible
 * workflows, but they are now projections of this registry rather than each
 * tool rediscovering file/column meaning independently.
 */
(function(global){
  const AUXILIARY=new Set([
    'second','seconds','elapsedsecond','elapsedseconds','simulationsecond',
    'simulationseconds','timeindex','timestep','timesteps','row','rowid','index'
  ]);
  const norm=value=>String(value??'').trim();
  const token=value=>norm(value).toLowerCase().replace(/[^a-z0-9]+/g,'');
  const stem=name=>norm(name).split(/[\\/]/).pop().replace(/\.(?:fdv|r|csv|hyd|txt|xlsx)$/i,'').replace(/\.(?:fdv|r)$/i,'');
  const key=(sourceId,column)=>JSON.stringify([sourceId,column]);

  function quantityFor(parsed,column){
    const metadata=parsed?.metadata||{};
    const detail=metadata.channels?.[column]||metadata.series_metadata?.[column]||{};
    const direct=detail.quantity||metadata.quantity_by_column?.[column];
    if(direct)return String(direct).toLowerCase();
    const t=token(column);
    if(t.includes('rain'))return 'rainfall';
    if(t.includes('velocity')||t==='vel')return 'velocity';
    if(t.includes('flow')||t==='q'||t.includes('discharge'))return 'flow';
    if(t.includes('depth'))return 'depth';
    if(t.includes('level')||t.includes('stage'))return 'level';
    return metadata.quantity?String(metadata.quantity).toLowerCase():null;
  }
  function unitFor(parsed,column){
    const metadata=parsed?.metadata||{};
    const detail=metadata.channels?.[column]||metadata.series_metadata?.[column]||{};
    return detail.canonical_unit||metadata.canonical_unit||detail.original_unit||metadata.original_unit||null;
  }
  function roleFor(name,parsed,quantities){
    const n=norm(name).toLowerCase();
    const format=String(parsed?.format||'').toLowerCase();
    if(quantities.includes('rainfall')||format.includes('rainfall')||/\.(r|r\.txt)$/i.test(name))return 'rainfall';
    if(/model|simulat|scenario|icm[_ -]?result/i.test(n))return 'model';
    if(format==='fdv_ascii'||/observ|monitor|telemetry|survey|edm|flowmeter|\bfm\d*/i.test(n))return 'observed';
    return 'unclassified';
  }
  function assetKind(role,parsed){
    if(role==='rainfall')return 'rain-gauge';
    if(role==='observed'&&String(parsed?.format||'')==='fdv_ascii')return 'flow-monitor';
    if(role==='model')return 'model-result';
    return 'source';
  }

  class ProjectRegistry{
    constructor({detached=false}={}){
      this.detached=detached;
      this.sources=new Map();
      this.series=new Map();
      this.assets=new Map();
      this.relationships=[];
      this.associationSource=null;
      this.assessments=new Map();
      this.derivedRecords=new Map();
      this.derivedReferences=new Map();
      this.sourceQualityReviews=new Map();
      this.version=1;
    }
    registerSource(item){
      if(!item?.id||!item?.parsed)return null;
      this.removeSource(item.id);
      const columns=(item.parsed.columns||[]).map(String).filter(col=>!AUXILIARY.has(token(col)));
      const quantities=[...new Set(columns.map(col=>quantityFor(item.parsed,col)).filter(Boolean))];
      const role=roleFor(item.displayName||item.file?.name||'',item.parsed,quantities);
      const metadata=item.parsed.metadata||{};
      const assetId=norm(metadata.monitor)||stem(item.displayName||item.file?.name||item.id)||item.id;
      const source={
        id:item.id,
        name:item.displayName||item.file?.name||item.id,
        path:item.virtualPath,
        fingerprint:item.hash||null,
        format:item.parsed.format||'unknown',
        role,
        assetId,
        assetKind:assetKind(role,item.parsed),
        quantities,
        rows:Number(item.parsed.rows||0),
        start:item.parsed.start||null,
        end:item.parsed.end||null,
        seriesKeys:[],
      };
      this.sources.set(source.id,source);
      const asset=this.assets.get(assetId)||{id:assetId,kind:source.assetKind,sourceIds:[],seriesKeys:[],metadata:{}};
      if(!asset.sourceIds.includes(source.id))asset.sourceIds.push(source.id);
      asset.kind=asset.kind==='source'?source.assetKind:asset.kind;
      if(metadata.monitor)asset.metadata.monitor=metadata.monitor;
      this.assets.set(assetId,asset);
      for(const column of columns){
        const seriesKey=key(source.id,column);
        const series={
          key:seriesKey,
          sourceId:source.id,
          assetId,
          role,
          column,
          quantity:quantityFor(item.parsed,column),
          unit:unitFor(item.parsed,column),
          label:`${source.name} — ${column}`,
        };
        this.series.set(seriesKey,series);
        source.seriesKeys.push(seriesKey);
        asset.seriesKeys.push(seriesKey);
      }
      this.render();
      return source;
    }
    removeSource(sourceId){
      const existing=this.sources.get(sourceId);
      if(!existing)return;
      for(const seriesKey of existing.seriesKeys||[])this.series.delete(seriesKey);
      const asset=this.assets.get(existing.assetId);
      if(asset){
        asset.sourceIds=asset.sourceIds.filter(id=>id!==sourceId);
        asset.seriesKeys=asset.seriesKeys.filter(k=>this.series.has(k));
        if(!asset.sourceIds.length&&!asset.seriesKeys.length)this.assets.delete(existing.assetId);
      }
      this.sources.delete(sourceId);
      this.render();
    }
    clearSources(){
      this.assessments.clear();
      this.sources.clear();
      this.series.clear();
      this.assets.clear();
      this.relationships=[];
      this.associationSource=null;
      this.derivedRecords.clear();
      this.derivedReferences.clear();
      this.sourceQualityReviews.clear();
      this.notifyDerived();
    }
    notifyDerived(){
      if(this.detached)return;
      this.render();
      global.dispatchEvent?.(new global.CustomEvent('icm:derived-series-changed'));
    }
    retainDerived(fingerprint,name,record){
      if(!/^[a-f0-9]{64}$/.test(fingerprint)||typeof name!=='string'||!name||name.length>256||record?.schema!=='hydra-derived-series-v1'){
        throw new Error('Provide a validated derived series and a name within 256 characters.');
      }
      const existing=this.derivedRecords.get(fingerprint);
      if(existing)return existing.ref;
      if(this.derivedReferences.size>=40&&!this.derivedReferences.has(fingerprint)){
        throw new Error('Remove a derived series reference before adding another to the project.');
      }
      const result=record.result,rows=result.rows;
      const retained=[...this.derivedRecords.values()].reduce((total,entry)=>total+entry.ref.periods,0);
      if(this.derivedRecords.size>=20||retained+rows.length>100000){
        throw new Error('Keep at most 20 derived series and 100,000 total intervals in a session. Export or remove a series first.');
      }
      const ref={fingerprint,name:this.derivedReferences.get(fingerprint)?.name||name,quantity:result.quantity,unit:result.unit,
        periods:rows.length,start:rows[0][0],end:rows.at(-1)[1]};
      this.derivedRecords.set(fingerprint,{ref,record});
      this.derivedReferences.set(fingerprint,ref);this.notifyDerived();return ref;
    }
    derivedSeries(fingerprint){return this.derivedRecords.get(fingerprint)?.record||null;}
    removeDerived(fingerprint){
      this.derivedRecords.delete(fingerprint);this.derivedReferences.delete(fingerprint);this.notifyDerived();
    }
    listDerived(){
      return [...this.derivedReferences.values()].map(ref=>({...ref,available:this.derivedRecords.has(ref.fingerprint)}));
    }
    restoreDerived(references){
      this.derivedReferences=new Map([...this.derivedRecords].map(([key,value])=>[key,value.ref]));
      if(Array.isArray(references))for(const ref of references.slice(0,40)){
        if(this.derivedReferences.size>=40)break;
        if(!ref||typeof ref.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(ref.fingerprint)||this.derivedReferences.has(ref.fingerprint)||
           typeof ref.name!=='string'||!ref.name||ref.name.length>256||!['flow','rainfall','depth','level','velocity','status'].includes(ref.quantity)||
           typeof ref.unit!=='string'||ref.unit.length>128||!Number.isInteger(ref.periods)||ref.periods<1||ref.periods>25000||
           ![ref.start,ref.end].every(value=>typeof value==='string'&&value.length<=40))continue;
        const {fingerprint,name,quantity,unit,periods,start,end}=ref;
        this.derivedReferences.set(fingerprint,{fingerprint,name,quantity,unit,periods,start,end});
      }
      this.notifyDerived();
    }
    readSourceReview(key){
      const stored=this.sourceQualityReviews.get(key);
      return stored?{...stored}:null;
    }
    saveSourceReview(key,record){
      if(typeof key!=='string'||!(/^[a-f0-9]{64}:/.test(key))||key.length>2048||!record||
         !['','accepted','rejected'].includes(record.decision)||typeof record.note!=='string'||record.note.length>500||
         record.exclusionId!==null&&(typeof record.exclusionId!=='string'||record.exclusionId.length>128))return false;
      const {decision,note,exclusionId}=record;
      if(!decision&&!note&&!exclusionId){this.sourceQualityReviews.delete(key);return true;}
      if(this.sourceQualityReviews.size>=1000&&!this.sourceQualityReviews.has(key))return false;
      this.sourceQualityReviews.set(key,{decision,note,exclusionId});return true;
    }
    restoreSourceReviews(entries){
      this.sourceQualityReviews.clear();
      if(Array.isArray(entries))for(const record of entries.slice(0,1000))this.saveSourceReview(record?.key,record);
    }
    setRelationships(records=[],source='fm_rg_assoc.xlsx',issues=[]){
      this.relationships=[];
      this.associationSource=source||'fm_rg_assoc.xlsx';
      const ambiguousMonitors=new Set((issues||[])
        .filter(issue=>String(issue?.severity||'').toLowerCase()==='error'&&issue?.monitor)
        .map(issue=>norm(issue.monitor)));
      for(const [id,asset] of [...this.assets.entries()]){
        if(asset.metadata){delete asset.metadata.rainGauge;delete asset.metadata.diameterMm;}
        if(!(asset.sourceIds||[]).length)this.assets.delete(id);
      }
      for(const record of records||[]){
        const downstream=norm(record.monitor);
        if(!downstream)continue;
        const asset=this.assets.get(downstream)||{id:downstream,kind:'flow-monitor',sourceIds:[],seriesKeys:[],metadata:{}};
        asset.kind='flow-monitor';
        const ambiguous=ambiguousMonitors.has(downstream);
        asset.metadata={
          ...asset.metadata,
          rainGauge:record.rain_gauge||null,
          diameterMm:ambiguous?null:(record.diameter_mm??null),
          diameterSource:this.associationSource,
          associationStatus:ambiguous?'ambiguous':'valid',
        };
        this.assets.set(downstream,asset);
        for(const upstream of record.upstream||[]){
          const up=norm(upstream);
          if(!up)continue;
          if(!this.assets.has(up))this.assets.set(up,{id:up,kind:'flow-monitor',sourceIds:[],seriesKeys:[],metadata:{}});
          this.relationships.push({type:'upstream-flow',from:up,to:downstream,source:this.associationSource});
        }
        if(record.rain_gauge){
          const gauge=norm(record.rain_gauge);
          if(!this.assets.has(gauge))this.assets.set(gauge,{id:gauge,kind:'rain-gauge',sourceIds:[],seriesKeys:[],metadata:{}});
          this.relationships.push({type:'rainfall-association',from:gauge,to:downstream,source:this.associationSource});
        }
      }
      this.render();
    }
    publishAssessment(id, evidence){
      const asset=this.assets.get(evidence.asset.id);
      if(!asset||asset.kind!==evidence.asset.kind)return false;
      const dependencies=evidence.seriesKeys.map(seriesKey=>{
        const series=this.series.get(seriesKey);
        const source=series&&this.sources.get(series.sourceId);
        return source?.fingerprint?{
          seriesKey,sourceId:source.id,fingerprint:source.fingerprint,
          quantity:series.quantity,unit:series.unit,
        }:null;
      });
      if(!dependencies.length||dependencies.includes(null))return false;
      const {seriesKeys, ...assessment}=evidence;
      this.assessments.set(id,JSON.parse(JSON.stringify({...assessment,dependencies})));
      global.dispatchEvent?.(new global.CustomEvent('icm:assessment-published',{detail:{id}}));
      return true;
    }
    removeAssessment(id){
      this.assessments.delete(id);
    }
    readAssessment(id, currentSignature){
      const assessment=this.assessments.get(id);
      if(!assessment)return null;
      const asset=this.assets.get(assessment.asset.id);
      const dependenciesCurrent=assessment.dependencies.every(({seriesKey,sourceId,fingerprint,quantity,unit})=>{
        const series=this.series.get(seriesKey);
        return series?.sourceId===sourceId&&series.quantity===quantity&&series.unit===unit&&
          this.sources.get(sourceId)?.fingerprint===fingerprint;
      });
      const freshness=typeof currentSignature==='string'&&currentSignature===assessment.signature&&
        asset?.kind===assessment.asset.kind&&dependenciesCurrent?'current':'stale';
      return JSON.parse(JSON.stringify({...assessment,freshness}));
    }
    listSeries(filter={}){
      let rows=[...this.series.values()];
      if(filter.role)rows=rows.filter(x=>x.role===filter.role);
      if(filter.quantity)rows=rows.filter(x=>x.quantity===filter.quantity);
      if(filter.assetId)rows=rows.filter(x=>x.assetId===filter.assetId);
      return rows;
    }
    getSeries(seriesKey){return this.series.get(seriesKey)||null;}
    source(sourceId){return this.sources.get(sourceId)||null;}
    stageWorkspace(files, saved){
      const candidate=new ProjectRegistry({detached:true});
      for(const item of files.values()){
        if(item.status==='ready'&&item.parsed?.metadata?.source_kind!=='detriment_report')candidate.registerSource(item);
      }
      candidate.restoreDerived(saved?.derived);
      candidate.restoreSourceReviews(saved?.source_quality_reviews);
      return candidate;
    }
    snapshot(){
      return {
        schema:'icm-project-registry-v1',
        sources:[...this.sources.values()].map(x=>({...x})),
        series:[...this.series.values()].map(x=>({...x})),
        assets:[...this.assets.values()].map(x=>({...x,sourceIds:[...x.sourceIds],seriesKeys:[...x.seriesKeys]})),
        relationships:this.relationships.map(x=>({...x})),
        associationSource:this.associationSource,
        derived:[...this.derivedReferences.values()].map(ref=>({...ref})),
        source_quality_reviews:[...this.sourceQualityReviews].map(([key,review])=>({key,...review})),
      };
    }
    mount(){
      if(document.getElementById('domainRegistryPanel'))return;
      const mapping=document.querySelector('.mapping-panel');
      if(!mapping)return;
      const panel=document.createElement('details');
      panel.id='domainRegistryPanel';
      panel.className='panel domain-registry-panel';
      panel.innerHTML='<summary><strong>Project data registry</strong><span id="domainRegistrySummary">No classified project data yet.</span></summary><div class="domain-registry-body"><p>Sources are classified once into engineering assets and quantities, then reused by graphing, verification, survey, rainfall, spill and reporting workflows.</p><div id="domainRegistryMetrics" class="summary-box"></div><div class="table-wrap"><table class="data-table compact"><thead><tr><th>Asset</th><th>Role</th><th>Source</th><th>Quantities</th><th>Relationships</th></tr></thead><tbody id="domainRegistryBody"></tbody></table></div></div>';
      mapping.insertAdjacentElement('afterend',panel);
      this.render();
    }
    render(){
      if(this.detached)return;
      const summary=document.getElementById('domainRegistrySummary');
      const metrics=document.getElementById('domainRegistryMetrics');
      const body=document.getElementById('domainRegistryBody');
      if(!summary||!metrics||!body)return;
      summary.textContent=`${this.assets.size} asset${this.assets.size===1?'':'s'} · ${this.sources.size} source${this.sources.size===1?'':'s'} · ${this.series.size} engineering series`;
      const roles=[...this.sources.values()].reduce((acc,x)=>(acc[x.role]=(acc[x.role]||0)+1,acc),{});
      metrics.innerHTML=[
        ['Assets',this.assets.size],
        ['Engineering series',this.series.size],
        ['Observed sources',roles.observed||0],
        ['Model sources',roles.model||0],
        ['Rainfall sources',roles.rainfall||0],
        ['Derived interval records',this.derivedRecords.size],
        ['Relationships',this.relationships.length],
      ].map(([label,value])=>`<div><strong>${value}</strong><span>${label}</span></div>`).join('');
      const escape=s=>String(s??'').replace(/[&<>'"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[ch]));
      body.innerHTML=[...this.assets.values()].sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true})).map(asset=>{
        const sourceNames=asset.sourceIds.map(id=>this.sources.get(id)?.name).filter(Boolean);
        const quantities=[...new Set(asset.seriesKeys.map(k=>this.series.get(k)?.quantity).filter(Boolean))];
        const rel=this.relationships.filter(x=>x.from===asset.id||x.to===asset.id);
        const relText=rel.slice(0,3).map(x=>x.type==='upstream-flow'?`${x.from} → ${x.to}`:`${x.from} ↔ ${x.to}`).join(', ');
        const role=asset.sourceIds.map(id=>this.sources.get(id)?.role).find(Boolean)||asset.kind;
        return `<tr><td><strong>${escape(asset.id)}</strong><br><small>${escape(asset.kind)}</small></td><td>${escape(role)}</td><td>${escape(sourceNames.join(', ')||'association only')}</td><td>${escape(quantities.join(', ')||'—')}</td><td>${escape(relText||'—')}</td></tr>`;
      }).join('');
    }
  }

  global.ICMProjectRegistry=new ProjectRegistry();
})(window);
