(() => {
  'use strict';

  const survey = {
    association: null,
    associationSource: null,
    batch: null,
    batchSignature: null,
    balance: null,
    balanceSignature: null,
    generation: 0,
    balanceRunGeneration: 0,
    completeRunGeneration: 0,
    pendingBalanceSignature: null,
    pendingCompleteSignature: null,
    rainConfirmations: {},
  };
  window.__ICM_WORKBENCH__.survey = survey;
  const balanceJobs=workspaceJobSlot(), completeJobs=workspaceJobSlot(), balancePublications=workspaceJobSlot();

  const token = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const basename = value => String(value || '').split(/[\\/]/).pop() || '';
  const stem = value => basename(value).replace(/\.fdv(?:\.txt)?$/i, '').replace(/\.r(?:\.txt)?$/i, '').replace(/\.xlsx$/i, '');
  const isAssociationFile = file => /^fm_rg_assoc(?:\.[^.]+)?\.xlsx$/i.test(file && file.name || '') || /^fm_rg_assoc\.xlsx$/i.test(file && file.name || '');
  const ragClass = value => 'rag-' + String(value || 'Grey').toLowerCase();
  const boolMark = value => value === true ? 'Pass' : value === false ? 'Fail' : '—';
  const ragRank = { Grey:0, Green:1, Amber:2, Red:3 };

  function monitorRagMap(result) {
    const map = new Map();
    const apply = (name, rag) => {
      if (!name || !(rag in ragRank)) return;
      const current = map.get(name) || 'Grey';
      if (ragRank[rag] > ragRank[current]) map.set(name, rag);
    };
    for (const row of result && result.rows || []) {
      apply(String(row.downstream_monitor || ''), String(row.rag || 'Grey'));
      for (const evidence of row.qa_evidence || []) apply(String(evidence.monitor || ''), String(evidence.rag || 'Grey'));
    }
    return map;
  }

  function surveySchematicHtml(result, options={}) {
    const records = survey.association && survey.association.records || [];
    if (!records.length && !options.monitors?.length) return '<div class="v2-empty">Load FDV files and fm_rg_assoc.xlsx to generate the monitor schematic.</div>';
    const nodes = new Map();
    for (const record of records) {
      nodes.set(record.monitor, {...record, upstream:[...(record.upstream || [])]});
      for (const upstream of record.upstream || []) if (!nodes.has(upstream)) nodes.set(upstream, {monitor:upstream, upstream:[], inferred:true});
    }
    for(const name of options.monitors||[])if(!nodes.has(name))nodes.set(name,{monitor:name,upstream:[]});
    const levels = new Map([...nodes.keys()].map(name => [name, 0]));
    for (let pass=0; pass<nodes.size+2; pass+=1) {
      let changed=false;
      for (const record of records) {
        const upstream=record.upstream||[];
        const next=upstream.length?Math.max(...upstream.map(name=>levels.get(name)||0))+1:0;
        if (next>(levels.get(record.monitor)||0)) { levels.set(record.monitor,next); changed=true; }
      }
      if(!changed)break;
    }
    const maxLevel=Math.max(0,...levels.values());
    const groups=new Map();
    for(const [name,level] of levels){if(!groups.has(level))groups.set(level,[]);groups.get(level).push(name);}
    for(const names of groups.values())names.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const maxRows=Math.max(1,...[...groups.values()].map(x=>x.length));
    const height=Math.max(210,maxRows*102+70), width=1000;
    const positions=new Map();
    for(const [level,names] of groups){
      const x=maxLevel?90+(820*level/maxLevel):500;
      names.forEach((name,index)=>positions.set(name,{x,y:70+(height-120)*(index+1)/(names.length+1)}));
    }
    const status=options.status||monitorRagMap(result);
    const colours={
      Green:{fill:'#e8f5e9',stroke:'#2e7d32',dot:'#2e7d32'},
      Amber:{fill:'#fff8e1',stroke:'#c28b00',dot:'#c28b00'},
      Red:{fill:'#ffebee',stroke:'#c62828',dot:'#c62828'},
      Grey:{fill:'#f1f4f6',stroke:'#82909b',dot:'#82909b'},
    };
    const edges=[];
    for(const record of records){
      const target=positions.get(record.monitor); if(!target)continue;
      for(const upstream of record.upstream||[]){
        const source=positions.get(upstream); if(!source)continue;
        const x1=source.x+76,x2=target.x-76,mid=(x1+x2)/2;
        edges.push('<path class="schematic-pipe-outer" d="M '+x1+' '+source.y+' C '+mid+' '+source.y+', '+mid+' '+target.y+', '+x2+' '+target.y+'"></path>'+
          '<path class="schematic-pipe-inner" d="M '+x1+' '+source.y+' C '+mid+' '+source.y+', '+mid+' '+target.y+', '+x2+' '+target.y+'" marker-end="url(#flowArrow)"></path>');
      }
    }
    const nodeSvg=[];
    for(const [name,node] of nodes){
      const p=positions.get(name),rag=status.get(name)||'Grey',colour=colours[rag]||colours.Grey;
      const meta=[];
      if(node.rain_gauge)meta.push(node.rain_gauge);
      if(node.diameter_mm!=null)meta.push(fmt(node.diameter_mm,0)+' mm');
      nodeSvg.push('<g class="schematic-monitor" '+(options.interactive?'role="button" tabindex="0" data-survey-node="'+esc(name)+'" aria-label="Review '+esc(name)+' · '+esc(rag)+'" ':'')+'transform="translate('+(p.x-74)+' '+(p.y-30)+')">'+
        '<title>'+esc(name)+' · '+esc(rag)+' · '+esc(meta.join(' · ')||'association node')+'</title>'+
        '<rect width="148" height="60" rx="13" fill="'+colour.fill+'" stroke="'+colour.stroke+'" stroke-width="2"></rect>'+
        '<circle cx="18" cy="19" r="7" fill="'+colour.dot+'"></circle>'+
        '<text x="31" y="23" class="schematic-monitor-name">'+esc(name)+'</text>'+
        (options.interactive?'<text x="136" y="23" text-anchor="end" class="schematic-monitor-meta">'+esc(rag)+'</text>':'')+
        '<text x="18" y="44" class="schematic-monitor-meta">'+esc(meta.join(' · ')||'flow monitor')+'</text></g>');
    }
    return '<div class="survey-schematic"><div class="survey-schematic-head"><div><strong>Association schematic</strong><span>Connectivity from fm_rg_assoc.xlsx; layout is schematic, not geographic.</span></div>'+
      '<div class="schematic-legend"><span class="rag-green">Green</span><span class="rag-amber">Amber</span><span class="rag-red">Red</span><span class="rag-grey">Not assessed</span></div></div>'+
      '<svg viewBox="0 0 '+width+' '+height+'" role="'+(options.interactive?'group':'img')+'" aria-label="Flow monitor association schematic"><defs><marker id="flowArrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#66879d"></path></marker></defs>'+
      edges.join('')+nodeSvg.join('')+'</svg><div class="schematic-note">'+esc(options.note||'Node colour shows the worst available RAG evidence over the current assessed period; Grey means no current result.')+'</div></div>';
  }
  window.__ICM_WORKBENCH__.surveySchematicHtml=surveySchematicHtml;

  function renderSurveySchematic(result=survey.balance) {
    const target=document.getElementById('surveyNetworkSchematic');
    if(target)target.innerHTML=surveySchematicHtml(result);
  }

  function simplifyNavigation() {
    // The Precision Workbench owns all user-facing navigation. Keep the legacy
    // tab strip intact only as an internal compatibility surface for existing
    // panel switching; do not rename, reorder, remove, or relocate routes here.
    // This avoids two independent navigation systems mutating the same DOM.
    const nav = document.querySelector('nav.tabs');
    if (!nav) return;
    const workflow = {
      graph: {
        label: 'Data / Time Series',
        description: 'Map source channels and review observed, modelled and rainfall time series before moving into engineering diagnostics.',
        tools: ['Source mapping', 'Time-series graph', 'Threshold overlays', 'Graph statistics'],
      },
      spills: {
        label: 'Spills',
        description: 'Assess observed/EDM and model spill behaviour with explicit validity, exclusions and reporting periods.',
        tools: ['12/24 counting', 'Duration / volume', 'Exclusions', 'Storage Assessment'],
      },
      'data-health': {
        label: 'Flow Survey · FDV Check',
        description: 'Assess flow-survey completeness, response and network context using the survey association workbook where supplied.',
        tools: ['fm_rg_assoc', 'Data health', 'FSAT event response', 'Flow continuity / volume balance'],
      },
      'rain-events': {
        label: 'Flow Survey · Rainfall Check',
        description: 'Review rainfall quality and identify wet-weather events and their hydraulic response.',
        tools: ['Gauge assessment', 'WAPUG / manual events', 'Event bands', 'Hydraulic response'],
      },
      compare: {
        label: 'Plots',
        description: 'Compare observed and modelled hydraulics over a controlled period and investigate where the model differs.',
        tools: ['Pairs & calibration metrics', 'Residuals', 'Cumulative / exceedance', 'Depth & rating diagnostics'],
      },
      storage: {
        label: 'Spills · Storage Assessment',
        description: 'Review support-aware storage screening and modelled spill-volume evidence.',
        tools: ['Level threshold', 'Overflow volume', 'Ranked blocks', 'Monthly outputs'],
      },
      workspace: {
        label: 'Reports',
        description: 'Produce reproducible engineering outputs and preserve workspace/provenance context.',
        tools: ['Report Generation', 'Workspace persistence', 'Source provenance', 'Audit appendix'],
      },
    };
    let guide = document.getElementById('workflowGuide');
    if (!guide) {
      guide = document.createElement('section');
      guide.id = 'workflowGuide';
      guide.className = 'workflow-guide';
      guide.setAttribute('aria-live', 'polite');
      nav.insertAdjacentElement('afterend', guide);
    }
    const renderWorkflow = name => {
      const item = workflow[name] || workflow.graph;
      guide.dataset.tab = name || 'graph';
      guide.innerHTML =
        '<div class="workflow-guide-head"><strong id="workflowGuideTitle">Workflow</strong><span class="workflow-current">' + esc(item.label) + '</span></div>' +
        '<div class="workflow-guide-body"><p>' + esc(item.description) + '</p><div class="workflow-tools" aria-label="' + esc(item.label) + ' tools">' +
        item.tools.map(tool => '<span>' + esc(tool) + '</span>').join('') + '</div></div>';
    };
    renderWorkflow(nav.querySelector('.tab.active')?.dataset.tab || 'graph');
    nav.addEventListener('click', event => {
      const button = event.target.closest('.tab[data-tab]');
      if (button) renderWorkflow(button.dataset.tab);
    });
  }

  function installSharedAnalysisControls() {
    const mapping = document.querySelector('.mapping-panel');
    const start = document.getElementById('analysisStart');
    const end = document.getElementById('analysisEnd');
    if (!mapping || !start || !end || document.getElementById('sharedAnalysisPanel')) return;
    const panel = document.createElement('section');
    panel.id = 'sharedAnalysisPanel';
    panel.className = 'panel shared-analysis-panel';
    panel.innerHTML =
      '<div class="panel-head"><div><h2>3. Analysis period</h2><p>One shared period for Survey, Verification and derived engineering calculations. Leave blank to use the full available source domain.</p></div></div>' +
      '<div id="sharedAnalysisInputs" class="mapping-grid compact-wide"></div>' +
      '<div id="sharedAnalysisActions" class="actions left"></div>';
    mapping.insertAdjacentElement('afterend', panel);
    const grid = document.getElementById('sharedAnalysisInputs');
    grid.appendChild(start.closest('label'));
    grid.appendChild(end.closest('label'));
    const actions = document.getElementById('sharedAnalysisActions');
    for (const id of ['useZoomPeriodBtn', 'clearPeriodBtn']) {
      const button = document.getElementById(id);
      if (button) actions.appendChild(button);
    }
  }

  function installSurveyPanels() {
    const panel = document.querySelector('#tab-data-health .panel');
    const head = panel && panel.querySelector('.panel-head');
    if (!panel || !head || document.getElementById('surveyAssociationPanel')) return;

    const association = document.createElement('div');
    association.id = 'surveyAssociationPanel';
    association.className = 'subpanel survey-config-panel';
    association.innerHTML =
      '<div class="subhead"><div><h3>Survey configuration — fm_rg_assoc.xlsx</h3>' +
      '<p>The association workbook is authoritative for monitor → rain gauge, pipe diameter and upstream-flow relationships. Conflicts inferred from FDV/source metadata are shown but do not override the workbook.</p></div>' +
      '<div class="actions"><button class="btn" id="chooseAssocBtn" type="button">Load fm_rg_assoc.xlsx</button>' +
      '<input id="assocFileInput" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></div></div>' +
      '<div id="surveyAssociationStatus" class="pool-summary">No association workbook loaded. You can load it directly or include it in the selected survey folder.</div>' +
      '<div id="surveyAssociationSummary"></div><div id="surveyAssociationTable"></div>';
    head.insertAdjacentElement('afterend', association);

    const full = document.createElement('div');
    full.id = 'completeSurveyPanel';
    full.className = 'subpanel';
    full.innerHTML =
      '<div class="subhead"><div><h3>Complete survey assessment</h3>' +
      '<p>Runs the mapped network rainfall qualification and FSAT-derived weekly monitor assessment across the survey, then applies the workbook diameter to Event Response criteria.</p></div>' +
      '<button class="btn" id="runCompleteSurveyBtn" type="button">Run complete survey assessment</button></div>' +
      '<div class="survey-control-grid">' +
      '<label>Volume-balance amber tolerance (%)<input id="surveyBalanceTolerance" type="number" min="0" max="50" step="1" value="10"></label>' +
      '<div class="survey-control-note">Analysis start/end and maximum gap use the shared workbench controls. Exclusions remain scoped: Observed / EDM applies to survey hydraulics; Rainfall applies to .R data. Antecedent source data remains available to Event Response diagnostics.</div></div>' +
      '<div id="completeSurveyStatus" class="pool-summary">Load survey files and fm_rg_assoc.xlsx to begin.</div>' +
      '<div id="completeSurveySummary"></div><div id="completeSurveyMonitors"></div>' +
      '<h3>FSAT event response</h3><div id="surveyEventResponse"></div>';
    association.insertAdjacentElement('afterend', full);

    const balance = document.createElement('div');
    balance.id = 'surveyBalancePanel';
    balance.className = 'subpanel';
    balance.innerHTML =
      '<div class="subhead"><div><h3>Flow continuity / volume-balance diagnostic</h3>' +
      '<p>Preserves the carried-forward FSAT weekly W-SUN OK/Not OK result and adds support-aware RAG screening. This is a diagnostic, not a closed-system mass balance: lateral/unmonitored inflows, storage and timing effects remain possible.</p></div>' +
      '<button class="btn" id="runSurveyBalanceBtn" type="button">Recalculate volume balance</button></div>' +
      '<div id="surveyNetworkSchematic"></div><div id="surveyBalanceSummary"></div><div id="surveyBalanceTable"></div>';
    full.insertAdjacentElement('afterend', balance);

    document.getElementById('chooseAssocBtn').addEventListener('click', () => document.getElementById('assocFileInput').click());
    document.getElementById('assocFileInput').addEventListener('change', event => {
      const file = event.target.files && event.target.files[0];
      if (file) guarded('surveyAssociationStatus', () => loadAssociationWorkbook(file));
    });
    document.getElementById('runCompleteSurveyBtn').addEventListener('click', event => {
      event.preventDefault();
      guarded('completeSurveyStatus', runCompleteSurvey);
    });
    document.getElementById('runSurveyBalanceBtn').addEventListener('click', event => {
      event.preventDefault();
      guarded('surveyBalanceSummary', runSurveyBalance);
    });
  }

  function scoreHeader(row) {
    const cells = (row || []).map(token);
    let score = 0;
    if (cells.some(x => ['fm', 'fdv', 'fdvname', 'monitor', 'monitorname', 'flowmonitor'].includes(x))) score += 3;
    if (cells.some(x => x === 'rg' || x === 'rgused' || x.includes('raingauge'))) score += 3;
    if (cells.some(x => x.includes('diameter'))) score += 2;
    if (cells.some(x => x.includes('upstream'))) score += 2;
    return score;
  }

  function extractAssociationMatrix(workbook) {
    let best = null;
    for (const sheetName of workbook.SheetNames || []) {
      const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: false });
      for (let i = 0; i < Math.min(matrix.length, 12); i += 1) {
        const score = scoreHeader(matrix[i]);
        if (!best || score > best.score) best = { sheetName, matrix, headerIndex: i, score };
      }
    }
    if (!best || !best.matrix.length) throw new Error('The workbook contains no readable worksheet rows.');
    if (best.score < 2) {
      const first = best.matrix.findIndex(row => (row || []).filter(x => String(x || '').trim()).length >= 2);
      best.headerIndex = Math.max(0, first);
    }
    return {
      sheetName: best.sheetName,
      headers: best.matrix[best.headerIndex] || [],
      rows: best.matrix.slice(best.headerIndex + 1).filter(row => (row || []).some(x => String(x || '').trim())),
    };
  }

  function inferredSurveyMetadata(files=state.files) {
    const out = {};
    for (const item of files.values()) {
      if (item.status !== 'ready' || String(item.parsed && item.parsed.format || '') !== 'fdv_ascii') continue;
      const metadata = item.parsed.metadata || {};
      const monitor = String(metadata.monitor || stem(item.displayName)).trim();
      if (!monitor) continue;
      const constants = metadata.constants || {};
      let diameter = null;
      let rainGauge = null;
      for (const [key, value] of Object.entries(constants)) {
        const k = token(key);
        if (diameter == null && k.includes('diameter') && k.includes('mm')) {
          const n = Number(String(value).replace(/,/g, ''));
          if (Number.isFinite(n)) diameter = n;
        }
        if (!rainGauge && (k === 'rgused' || k.includes('raingauge'))) rainGauge = String(value || '').trim();
      }
      out[monitor] = { diameter_mm: diameter, rain_gauge: rainGauge || null };
    }
    return out;
  }

  async function loadAssociationWorkbook(file) {
    const status = document.getElementById('surveyAssociationStatus');
    status.textContent = 'Reading ' + file.name + '…';
    await loadVendorScript('XLSX');
    const workbook = window.ICMWorkbookReader.read(await file.arrayBuffer());
    const table = extractAssociationMatrix(workbook);
    await ensureEngineBoot();
    const result = await engine.call('survey_association_result', {
      headers_json: JSON.stringify(table.headers),
      rows_json: JSON.stringify(table.rows),
      inferred_json: JSON.stringify(inferredSurveyMetadata()),
    }, 'advanced_bridge');
    result.sheet_name = table.sheetName;
    survey.association = result;
    window.ICMProjectRegistry?.setRelationships(result.records || [], file.name, result.issues || []);
    survey.associationSource = {
      name: file.name,
      size: file.size,
      last_modified: file.lastModified,
      sha256: await sha256(file),
      sheet: table.sheetName,
    };
    // Preserve previously calculated survey evidence when association topology
    // changes. The dependency signature makes it stale immediately; retaining
    // the result lets the user review what changed and restoring an identical
    // authoritative workbook can restore dependency equivalence.
    renderAssociation();
    invalidateSurveyResults('Association workbook changed.');
  }

  function associationArguments(association,files) {
    const headers = ['monitor', 'rain gauge', 'diameter', 'upstream'];
    const rows = association.records.map(record => [
      record.monitor,
      record.rain_gauge || '',
      record.diameter_mm == null ? '' : record.diameter_mm,
      (record.upstream || []).join(', '),
    ]);
    return {headers_json:JSON.stringify(headers),rows_json:JSON.stringify(rows),
      inferred_json:JSON.stringify(inferredSurveyMetadata(files))};
  }

  async function refreshAssociationConflicts() {
    if (!survey.association || !(survey.association.records || []).length) return;
    const args=associationArguments(survey.association,state.files);
    await ensureEngineBoot();
    const refreshed=await engine.call('survey_association_result',args,'advanced_bridge');
    refreshed.sheet_name = survey.association.sheet_name || survey.associationSource?.sheet || null;
    survey.association = refreshed;
    window.ICMProjectRegistry?.setRelationships(refreshed.records || [], survey.associationSource?.name || 'fm_rg_assoc.xlsx', refreshed.issues || []);
    renderAssociation();
  }

  window.__ICM_WORKBENCH__.stageSurveyWorkspace = async (saved,worker,files,registry)=>{
    const clean=saved?structuredClone(saved):{};
    const source=clean.association_source||null;
    let association=clean.association||null;
    if(association?.records?.length){
      const sheet=association.sheet_name||source?.sheet||null;
      association=await worker.call('survey_association_result',associationArguments(association,files),'advanced_bridge');
      association.sheet_name=sheet;
    }
    if(association)registry.setRelationships(association.records||[],source?.name||'fm_rg_assoc.xlsx',association.issues||[]);
    return {association,associationSource:source,rainConfirmations:clean.rain_confirmations||{},
      balanceTolerance:clean.balance_tolerance_percent??10,populationAbove50k:clean.population_above_50k!==false,
      applyFaultCutoff:Boolean(clean.apply_fault_cutoff)};
  };

  function fdvItems() {
    return [...state.files.values()].filter(item =>
      item.status === 'ready' && String(item.parsed && item.parsed.format || '') === 'fdv_ascii'
    );
  }

  function rainfallItems() {
    return [...state.files.values()].filter(item => {
      if (item.status !== 'ready') return false;
      const format = String(item.parsed && item.parsed.format || '').toLowerCase();
      return format === 'rainfall_r_ascii' || /\.r(?:\.txt)?$/i.test(item.file && item.file.name || '');
    });
  }

  window.__ICM_WORKBENCH__.surveyInputCounts=()=>({monitors:fdvItems().length,gauges:rainfallItems().length});

  function monitorIdentity(item) {
    const metadata = item.parsed && item.parsed.metadata || {};
    return token(metadata.monitor || stem(item.displayName));
  }

  function rainIdentity(item) {
    return token(stem(item.displayName || item.file && item.file.name));
  }

  function matchMonitor(monitor) {
    const key = token(monitor);
    const exact = fdvItems().filter(item => monitorIdentity(item) === key);
    if (exact.length === 1) return { item: exact[0], status: 'matched' };
    if (exact.length > 1) return { item: null, status: 'conflict', matches: exact };
    return { item: null, status: 'missing', matches: [] };
  }

  function exactSourceSha(item) {
    return typeof item?.hash==='string'&&/^[a-f0-9]{64}$/i.test(item.hash)?item.hash.toLowerCase():null;
  }

  function rainSourceFingerprint(item) {
    // A previous name/path-only confirmation is historical, not evidence of
    // an exact source. Do not silently migrate it to a different set of bytes.
    return exactSourceSha(item)||'';
  }

  // Hashes establish byte identity, not a physical gauge context. Bind a
  // heuristic review to the actual named source and any explicit declaration.
  // Date is preserved in provenance; an equivalent deliberate reattachment
  // can be reviewed without treating a changed name/reason as the old mapping.
  function surveyDistinctReview(item) {
    const review=item?.duplicateReview;
    if(!review)return null;
    return {
      kind:review.kind||null,sha256:review.sha256||null,
      display_name:review.display_name||null,reason:review.reason||null,
      duplicate_of:{sha256:review.duplicate_of?.sha256||null,display_name:review.duplicate_of?.display_name||null},
      reviewed_at:review.reviewed_at||null,
    };
  }
  function sameSurveyDistinctReview(prior,current) {
    if(!prior||!current)return !prior&&!current;
    return prior.kind==='distinct-source-declaration-v1'&&current.kind===prior.kind&&
      prior.sha256===current.sha256&&prior.display_name===current.display_name&&
      Boolean(prior.reason)&&prior.reason===current.reason&&
      prior.duplicate_of?.sha256===current.duplicate_of?.sha256&&
      prior.duplicate_of?.display_name===current.duplicate_of?.display_name;
  }
  function rainMappingMatches(saved,item) {
    const fingerprint=rainSourceFingerprint(item);
    return Boolean(fingerprint&&saved?.kind==='survey-rain-mapping-v2'&&
      saved.source_fingerprint===fingerprint&&saved.display_name===item.displayName&&
      sameSurveyDistinctReview(saved.duplicate_review,surveyDistinctReview(item)));
  }

  function matchRain(gauge) {
    const key = token(gauge);
    if (!key) return { item: null, status: 'missing', matches: [] };
    const exact = rainfallItems().filter(item => rainIdentity(item) === key);
    if (exact.length === 1) return { item: exact[0], status: 'exact', confidence: 'exact-name' };
    if (exact.length > 1) return { item: null, status: 'conflict', matches: exact };
    const relaxed = rainfallItems().filter(item => {
      const value = rainIdentity(item);
      return value.endsWith(key) || key.endsWith(value);
    });
    if (relaxed.length === 1) {
      const item = relaxed[0];
      const saved = survey.rainConfirmations?.[key];
      if (rainMappingMatches(saved,item)) {
        return { item, status: 'confirmed', confidence: 'engineer-confirmed-heuristic' };
      }
      return { item, status: 'candidate', confidence: 'heuristic-name', matches: relaxed };
    }
    return { item: null, status: relaxed.length > 1 ? 'conflict' : 'missing', matches: relaxed };
  }

  function quantityColumn(item, quantity) {
    const columns = item.parsed && item.parsed.columns || [];
    const metadata = item.parsed && item.parsed.metadata || {};
    const channels = metadata.channels || {};
    for (const col of columns) {
      if (channels[col] && String(channels[col].quantity) === quantity) return col;
    }
    return columns.find(col => token(col) === token(quantity)) || null;
  }

  function monitorType(name) {
    const upper = String(name || '').trim().toUpperCase();
    const match = upper.match(/^(FM|SM|DM|RM)/);
    return match ? match[1] : 'FM';
  }

  function monitorSourceSpecs() {
    const rows = survey.association && survey.association.records || [];
    return rows.map(record => {
      const match = matchMonitor(record.monitor);
      const item = match.item;
      return {
        monitor: record.monitor,
        path: item && item.virtualPath || null,
        depth_col: item && quantityColumn(item, 'depth') || null,
        velocity_col: item && quantityColumn(item, 'velocity') || null,
        flow_col: item && quantityColumn(item, 'flow') || null,
        monitor_type: monitorType(record.monitor),
        match_status: match.status,
        display_name: item && item.displayName || null,
      };
    });
  }

  function rainSourceSpecs() {
    const records = survey.association?.records || [];
    const specs = [];
    const seen = new Set();
    for (const record of records) {
      const gauge = String(record.rain_gauge || '').trim();
      if (!gauge) continue;
      const match = matchRain(gauge);
      if (!match.item || !['exact','confirmed'].includes(match.status)) continue;
      const identity = token(gauge);
      if (seen.has(identity)) continue;
      seen.add(identity);
      const column=(match.item.parsed && match.item.parsed.columns || [])[0] || 'rainfall';
      specs.push({
        name: gauge,
        gauge,
        path: match.item.virtualPath,
        column,
        rainfall_semantics: rainfallSemanticsFor(match.item,column) || match.item?.parsed?.metadata?.rainfall_semantics || 'unresolved',
        display_name: match.item.displayName,
        match_status: match.status,
        source_fingerprint: rainSourceFingerprint(match.item),
        network_member: true,
      });
    }
    return specs;
  }

  function associationConflictText(record) {
    const conflicts = (survey.association && survey.association.conflicts || []).filter(x => token(x.monitor) === token(record.monitor));
    return conflicts.length ? conflicts.map(x => x.field + ': workbook ' + x.workbook + ' overrides inferred ' + x.inferred).join('; ') : '—';
  }

  function renderAssociation() {
    const status = document.getElementById('surveyAssociationStatus');
    const summary = document.getElementById('surveyAssociationSummary');
    const table = document.getElementById('surveyAssociationTable');
    if (!status || !summary || !table) return;
    const association = survey.association;
    if (!association) {
      status.textContent = 'No association workbook loaded. You can load it directly or include it in the selected survey folder.';
      summary.innerHTML = '';
      table.innerHTML = '';
      renderSurveySchematic(null);
      return;
    }
    const records = association.records || [];
    const monitorMatches = records.filter(x => matchMonitor(x.monitor).status === 'matched').length;
    const rainMatches = records.filter(x => x.rain_gauge && ['exact','confirmed'].includes(matchRain(x.rain_gauge).status)).length;
    const issueCount = (association.issues || []).length + (association.conflicts || []).length;
    status.innerHTML = '<strong>' + esc(survey.associationSource && survey.associationSource.name || 'fm_rg_assoc.xlsx') + '</strong> · sheet ' + esc(association.sheet_name || survey.associationSource && survey.associationSource.sheet || '—') + ' · workbook values are authoritative.';
    summary.innerHTML =
      '<div class="summary-box survey-summary-box">' +
      '<div><strong>' + records.length + '</strong><span>workbook monitors</span></div>' +
      '<div><strong>' + monitorMatches + '/' + records.length + '</strong><span>FDV matches</span></div>' +
      '<div><strong>' + rainMatches + '/' + records.filter(x => x.rain_gauge).length + '</strong><span>rain-gauge matches</span></div>' +
      '<div><strong>' + issueCount + '</strong><span>conflicts / warnings</span></div></div>';
    const sourceContext=item=>{
      const r=surveyDistinctReview(item);
      return r?'<br><small>Engineer-declared distinct context: '+esc(r.reason||'Unspecified')+'</small>':'';
    };
    const rows = records.map(record => {
      const fm = matchMonitor(record.monitor);
      const rg = record.rain_gauge ? matchRain(record.rain_gauge) : { status: 'missing' };
      return '<tr><td><strong>' + esc(record.monitor) + '</strong></td><td>' + esc(record.rain_gauge || '—') + '</td>' +
        '<td>' + (record.diameter_mm == null ? '—' : fmt(record.diameter_mm, 0) + ' mm') + '</td>' +
        '<td>' + esc((record.upstream || []).join(', ') || '—') + '</td>' +
        '<td><span class="source-match ' + esc(fm.status) + '">' + esc(fm.status) + '</span>' + (fm.item ? '<br><small>' + esc(fm.item.displayName) + '</small>'+sourceContext(fm.item) : '') + '</td>' +
        '<td><span class="source-match ' + esc(rg.status) + '">' + esc(rg.status) + '</span>' +
        (rg.item ? '<br><small>' + esc(rg.item.displayName) + '</small>'+sourceContext(rg.item) : '') +
        (rg.status === 'candidate' ? (survey.rainConfirmations?.[token(record.rain_gauge)]?'<br><small>Prior review does not match this exact source context. Confirm only if the gauge relationship is correct.</small>':'')+'<br><button type="button" class="btn quiet confirm-rain-match" data-gauge="' + esc(record.rain_gauge) + '">Confirm mapping</button>' : '') +
        '</td>' +
        '<td class="survey-conflict">' + esc(associationConflictText(record)) + '</td></tr>';
    }).join('');
    table.innerHTML = '<div class="survey-table-wrap"><table class="data-table survey-table"><thead><tr><th>Monitor</th><th>Rain gauge</th><th>Pipe diameter</th><th>Upstream trace</th><th>FDV source</th><th>RG source</th><th>Workbook precedence / conflicts</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    table.querySelectorAll('.confirm-rain-match').forEach(button => button.addEventListener('click', () => {
      const gauge = button.dataset.gauge || '';
      const match = matchRain(gauge);
      if (!match.item || match.status !== 'candidate') return;
      if(!rainSourceFingerprint(match.item)){status.textContent='This rainfall source has no exact fingerprint. Reattach it before confirming the mapping.';return;}
      survey.rainConfirmations[token(gauge)] = {
        kind:'survey-rain-mapping-v2',
        gauge,
        source_fingerprint: rainSourceFingerprint(match.item),
        duplicate_review:surveyDistinctReview(match.item),
        display_name: match.item.displayName || match.item.file?.name || null,
        confirmed_at: new Date().toISOString(),
      };
      invalidateSurveyResults('Rainfall source mapping confirmation changed.');
      renderAssociation();
    }));
    renderSurveySchematic(survey.balance);
  }

  function hydraulicScope(scope) {
    return scope==='observed'||scope==='both'||scope.startsWith('survey:monitor:');
  }
  function rainScope(scope) {
    return scope==='rainfall'||scope.startsWith('survey:gauge:');
  }
  function balanceScope(scope) {
    return scope==='observed'||scope==='both'||(scope.startsWith('survey:monitor:')&&(/:(?:all|flow)$/.test(scope)));
  }

  function currentControls(strict=true,kind='complete') {
    // The volume-balance engine consumes hydraulic flow exclusions only.
    // An unfinished or invalid rainfall/depth-only edit must not prevent a
    // separate valid continuity calculation, nor stale already valid evidence.
    if(typeof syncExclusionsFromEditor==='function')syncExclusionsFromEditor();
    const applicable=kind==='balance'?balanceScope:scope=>hydraulicScope(scope)||rainScope(scope);
    const draft=(state.exclusions||[]).filter(item=>applicable(String(item.scope||'both')));
    const rows=[];
    for(const item of draft){
      const scope=String(item.scope||'both'),reason=String(item.reason||'').trim();
      if(!item.start&&!item.end&&!reason)continue;
      const start=modelClock(item.start),end=modelClock(item.end);
      if(!start||!end||!reason||end<=start){
        if(strict&&item.enabled!==false)throw new Error(end&&start&&end<=start?'Exclusion end must be after start.':'Every applied survey exclusion requires start, end and a reason.');
        continue;
      }
      rows.push({...item,id:item.id,start,end,reason,source:'user',scope,enabled:item.enabled!==false,
        time_basis:'model clock/unspecified',target:null});
    }
    const controls={
      start: modelClock(document.getElementById('analysisStart')?.value) || null,
      end: modelClock(document.getElementById('analysisEnd')?.value) || null,
      hydraulic_exclusions_json: JSON.stringify(rows.filter(item=>hydraulicScope(item.scope))),
      rainfall_exclusions_json: JSON.stringify(kind==='balance'?[]:rows.filter(item=>rainScope(item.scope))),
      max_gap_seconds: Number(document.getElementById('gapInput')?.value || 900),
      amber_tolerance_percent: Number(document.getElementById('surveyBalanceTolerance')?.value || 10),
    };
    // Include only this calculation's raw edit scope, even if not yet valid.
    if(!strict)controls.exclusion_edit_state=draft.map(item=>({
      enabled:item.enabled!==false,start:modelClock(item.start)||'',end:modelClock(item.end)||'',
      scope:item.scope||'both',reason:String(item.reason||''),
    }));
    return controls;
  }
  function fingerprintedSources(specs) {
    const ready=new Map([...state.files.values()].filter(item=>item.status==='ready').map(item=>[item.virtualPath,item]));
    return specs.map(spec=>{const item=ready.get(spec.path);return {...spec,source_sha256:exactSourceSha(item),duplicate_review:surveyDistinctReview(item)};});
  }
  function surveyDependencySignature(kind='complete') {
    const complete=kind==='complete',controls=currentControls(false,kind);
    const association=(survey.association?.records||[]).map(row=>({
      monitor:row.monitor||null,rain_gauge:row.rain_gauge||null,diameter_mm:row.diameter_mm??null,upstream:row.upstream||[]
    }));
    const rainFactor=Number(document.getElementById('rainFactor')?.value||1);
    // Bind the inputs actually passed to each native calculation, rather
    // than a global analysis signature containing unrelated chart, rainfall,
    // spill and model mapping state. The recorded source SHA is explicit.
    return JSON.stringify({
      kind,timestamp_record_policy:'stable-original-last-retained-v1',volume_balance_method:'weekly-volume-balance-v3-common-support',
      ...(complete?{event_scope_method:'network-wapug-explicit-v2;dwf-full-window-v2;response-window-v4;native-channel-grid-v2;hydraulic-gap-v1'}:{}),
      analysis:complete?JSON.stringify({analysis:{rain_factor:rainFactor}}):null,
      association,
      association_source:survey.associationSource?{name:survey.associationSource.name||null,sha256:survey.associationSource.sha256||null,sheet:survey.associationSource.sheet||null}:null,
      monitor_sources:fingerprintedSources(monitorSourceSpecs()),
      rain_sources:complete?fingerprintedSources(rainSourceSpecs()):[],
      rain_confirmations:complete?(survey.rainConfirmations||{}):{},
      controls,
      population_above_50k:complete?(document.getElementById('surveyPopulation')?document.getElementById('surveyPopulation').value==='over50':true):null,
      apply_fault_cutoff:complete?Boolean(document.getElementById('surveyApplyFaultCutoff')?.checked):null,
    });
  }
  function surveyFresh(kind){
    if(kind==='balance')return Boolean(survey.balance&&survey.balanceSignature===surveyDependencySignature('balance'));
    return Boolean(survey.batch&&survey.batchSignature===surveyDependencySignature('complete'));
  }
  window.__ICM_WORKBENCH__.surveyDependencySignature=surveyDependencySignature;
  window.__ICM_WORKBENCH__.surveyFresh=surveyFresh;
  window.__ICM_WORKBENCH__.surveyMonitorSources=monitorSourceSpecs;
  window.__ICM_WORKBENCH__.surveyRainSources=rainSourceSpecs;

  function invalidateSurveyResults(reason) {
    // Preserve the previous evidence for review, but invalidate its dependency
    // signature immediately. Stale results are never exported as current.
    survey.generation += 1;
    if(survey.pendingBalanceSignature!==null&&survey.pendingBalanceSignature!==surveyDependencySignature('balance')){
      survey.balanceRunGeneration++;survey.pendingBalanceSignature=null;
    }
    if(survey.pendingCompleteSignature!==null&&survey.pendingCompleteSignature!==surveyDependencySignature('complete')){
      survey.completeRunGeneration++;survey.pendingCompleteSignature=null;
    }
    const status = document.getElementById('completeSurveyStatus');
    if (status && survey.batch) status.textContent = reason + (surveyFresh('complete') ? ' Survey assessment inputs are unchanged; existing results remain current.' : ' Previous complete-survey results are stale; re-run before relying on or exporting them.');
    const summary = document.getElementById('surveyBalanceSummary');
    if (summary && survey.balance && !surveyFresh('balance')) summary.insertAdjacentHTML('afterbegin','<div class="privacy-note"><strong>Stale:</strong> ' + esc(reason) + ' Recalculate volume balance before relying on the previous result.</div>');
    renderReportPreflight();
  }

  async function runSurveyBalance() {
    if (!survey.association || !(survey.association.records || []).length) throw new Error('Load fm_rg_assoc.xlsx first.');
    const button = document.getElementById('runSurveyBalanceBtn');
    if(button.disabled)return;
    const idleLabel=button.textContent,job=balanceJobs.start(),publication=balancePublications.start();
    let current=job.current;
    button.disabled = true;
    button.textContent = 'Calculating…';
    try {
      const controls = currentControls(true,'balance');
      const signature=surveyDependencySignature('balance'),generation=++survey.balanceRunGeneration;survey.generation++;survey.pendingBalanceSignature=signature;
      current=()=>job.current()&&generation===survey.balanceRunGeneration&&signature===surveyDependencySignature('balance');
      const result = await job.worker.call('survey_volume_balance_result', {
        association_json: JSON.stringify(survey.association.records),
        monitor_sources_json: JSON.stringify(monitorSourceSpecs()),
        exclusions_json: controls.hydraulic_exclusions_json,
        max_gap_seconds: controls.max_gap_seconds,
        start: controls.start,
        end: controls.end,
        amber_tolerance_percent: controls.amber_tolerance_percent,
      }, 'advanced_bridge');
      if(!current()||!publication.current())return;
      survey.balance = result;
      survey.balanceSignature=signature;
      renderVolumeBalance(result);
      renderReportPreflight();
      return result;
    } catch(error){
      if(current()&&publication.current())throw error;
    } finally {
      publication.finish();
      if(job.finish()){
        survey.pendingBalanceSignature=null;
        finishNativeRunControl(button);
        button.textContent = idleLabel;
      }
    }
  }

  async function runCompleteSurvey() {
    if (!survey.association || !(survey.association.records || []).length) throw new Error('Load fm_rg_assoc.xlsx first.');
    const button = document.getElementById('runCompleteSurveyBtn');
    if(button.disabled)return;
    const idleLabel=button.textContent,job=completeJobs.start(),publication=balancePublications.start();
    let current=job.current;
    button.disabled = true;
    button.textContent = 'Assessing complete survey…';
    const status = document.getElementById('completeSurveyStatus');
    const preparing='Running network rainfall qualification, weekly monitor assessment, Event Response and flow-continuity diagnostics…';
    status.textContent = preparing;
    const started=performance.now();
    try {
      const controls = currentControls();
      const signature=surveyDependencySignature('complete'),generation=++survey.completeRunGeneration;survey.generation++;survey.pendingCompleteSignature=signature;
      current=()=>job.current()&&generation===survey.completeRunGeneration&&signature===surveyDependencySignature('complete');
      const result = await job.worker.call('professional_survey_batch_result', {
        association_json: JSON.stringify(survey.association.records),
        monitor_sources_json: JSON.stringify(monitorSourceSpecs()),
        rain_sources_json: JSON.stringify(rainSourceSpecs()),
        population_above_50k: document.getElementById('surveyPopulation') ? document.getElementById('surveyPopulation').value === 'over50' : true,
        apply_fault_cutoff: Boolean(document.getElementById('surveyApplyFaultCutoff') && document.getElementById('surveyApplyFaultCutoff').checked),
        rain_factor: Number(document.getElementById('rainFactor') && document.getElementById('rainFactor').value || 1),
        exclusions_json: controls.hydraulic_exclusions_json,
        hydraulic_exclusions_json: controls.hydraulic_exclusions_json,
        rainfall_exclusions_json: controls.rainfall_exclusions_json,
        max_gap_seconds: controls.max_gap_seconds,
        start: controls.start,
        end: controls.end,
        amber_tolerance_percent: controls.amber_tolerance_percent,
      }, 'advanced_bridge');
      if(!current())return;
      survey.batch = result;
      survey.batchSignature=signature;
      if(publication.current()){
        survey.balance = result.volume_balance || null;
        survey.balanceSignature=survey.balance?surveyDependencySignature('balance'):null;
        renderVolumeBalance(survey.balance);
      }
      renderCompleteSurvey(result);
      renderReportPreflight();
      const elapsed=(performance.now()-started)/1000;
      status.innerHTML='<strong>Complete survey assessment calculated.</strong> Workbook mappings were authoritative · '+fmt(elapsed,1)+' s.';
      return result;
    } catch(error){
      if(current())throw error;
    } finally {
      publication.finish();
      const superseded=job.owns()&&!current();
      if(job.finish()){
        survey.pendingCompleteSignature=null;
        finishNativeRunControl(button);
        button.textContent = idleLabel;
        if(superseded&&status.textContent===preparing)status.textContent='Inputs changed. Run the assessment again for the current inputs.';
      }
    }
  }

  function countRag(weeks) {
    const out = { Green: 0, Amber: 0, Red: 0 };
    for (const row of weeks || []) if (out[row.rag] != null) out[row.rag] += 1;
    return out;
  }

  function renderCompleteSurvey(result) {
    const status = document.getElementById('completeSurveyStatus');
    const summary = document.getElementById('completeSurveySummary');
    const monitorTable = document.getElementById('completeSurveyMonitors');
    const eventTable = document.getElementById('surveyEventResponse');
    if (!result) {
      if (status) status.textContent = 'Assessment not calculated.';
      return;
    }
    const monitors = result.monitors || [];
    const complete = monitors.filter(x => x.status === 'complete').length;
    const unavailable = monitors.filter(x => x.status !== 'complete').length;
    const networkEvents = result.network && result.network.qualified_wapug_events || [];
    status.innerHTML = '<strong>Complete survey assessment calculated.</strong> Workbook mappings were used as authoritative survey context.';
    summary.innerHTML =
      '<div class="summary-box survey-summary-box"><div><strong>' + monitors.length + '</strong><span>survey monitors</span></div>' +
      '<div><strong>' + complete + '</strong><span>FDV / rainfall processed</span></div>' +
      '<div><strong>' + unavailable + '</strong><span>partial / unavailable</span></div>' +
      '<div><strong>' + networkEvents.length + '</strong><span>network-qualified WAPUG events</span></div></div>';

    const monitorRows = monitors.map(monitor => {
      const rag = countRag(monitor.weekly && monitor.weekly.weeks);
      const events = monitor.event_response && monitor.event_response.rows || [];
      const minPass = events.filter(x => x.min_depth_pass === true).length;
      const minFail = events.filter(x => x.min_depth_pass === false).length;
      const ratioPass = events.filter(x => x.response_ratio_pass === true).length;
      const ratioFail = events.filter(x => x.response_ratio_pass === false).length;
      return '<tr><td><strong>' + esc(monitor.monitor) + '</strong></td><td>' + esc(monitor.status || '—') + '</td><td>' + esc(monitor.rain_gauge || '—') + '</td>' +
        '<td>' + (monitor.diameter_mm == null ? '—' : fmt(monitor.diameter_mm, 0) + ' mm') + '</td>' +
        '<td><span class="rag-pill rag-green">G ' + rag.Green + '</span> <span class="rag-pill rag-amber">A ' + rag.Amber + '</span> <span class="rag-pill rag-red">R ' + rag.Red + '</span></td>' +
        '<td>' + events.length + '</td><td>' + minPass + ' / ' + minFail + '</td><td>' + ratioPass + ' / ' + ratioFail + '</td>' +
        '<td>' + esc(monitor.reason || '—') + '</td></tr>';
    }).join('');
    monitorTable.innerHTML = '<div class="survey-table-wrap"><table class="data-table survey-table"><thead><tr><th>Monitor</th><th>Status</th><th>Mapped RG</th><th>Diameter</th><th>Weekly RAG</th><th>Events</th><th>Min D pass/fail</th><th>R pass/fail</th><th>Notes</th></tr></thead><tbody>' + monitorRows + '</tbody></table></div>';

    const eventRows = [];
    for (const monitor of monitors) {
      for (const row of monitor.event_response && monitor.event_response.rows || []) {
        eventRows.push('<tr><td><strong>' + esc(monitor.monitor) + '</strong></td><td>' + esc(row.event || '—') + '</td><td>' + esc(row.event_start || '—') + '</td>' +
          '<td>' + esc(row.rain_peak_time?(row.depth_velocity_support_complete===true?'':'Diagnostic only: ')+(row.depth_velocity_response||'—'):'Not assessed — mapped rain peak unavailable') + '</td><td>' + (row.min_depth_at_peak_flow_m == null ? '—' : fmt(row.min_depth_at_peak_flow_m, 3)) + '</td>' +
          '<td>' + (row.min_depth_threshold_m == null ? '—' : fmt(row.min_depth_threshold_m, 3)) + '</td><td>' + (row.min_depth_pass==null?(row.observed_min_depth_pass!=null?'Diagnostic only (observed '+(row.observed_min_depth_pass?'pass':'fail')+')':row.diameter_mm!=null&&row.diameter_mm<300?'Not applicable':'Not assessed / not applicable'):boolMark(row.min_depth_pass)) + '</td>' +
          '<td>' + (row.response_ratio == null ? '—' : fmt(row.response_ratio, 2)) + '</td><td>' + (row.response_ratio_threshold == null ? '—' : fmt(row.response_ratio_threshold, 1)) + '</td>' +
          '<td>' + (row.response_ratio_pass==null?(row.observed_response_ratio_pass!=null?'Diagnostic only (observed '+(row.observed_response_ratio_pass?'pass':'fail')+')':row.diameter_mm!=null&&row.diameter_mm<300?'Not applicable':'Not assessed / not applicable'):boolMark(row.response_ratio_pass)) + '</td><td>' + esc((row.comments || []).join(' ')) + '</td></tr>');
      }
    }
    eventTable.innerHTML = eventRows.length ?
      '<div class="survey-table-wrap tall"><table class="data-table survey-table"><thead><tr><th>Monitor</th><th>Event</th><th>Start</th><th>D/V response</th><th>Observed depth @ Qpeak (m)</th><th>Threshold (m)</th><th>Min D</th><th>Observed response ratio R</th><th>R threshold</th><th>R</th><th>Comments</th></tr></thead><tbody>' + eventRows.join('') + '</tbody></table></div>' :
      '<div class="pool-summary">No qualified Event Response rows were generated.</div>';
  }

  function balanceRecommendation(row) {
    return row.common_valid_seconds === 0 && /^Common valid intervals support a diagnostic only\b/i.test(row.recommendation || '') ? 'No common valid support; no continuity diagnostic is available. Review source data and exclusions.' : (row.recommendation || '—');
  }

  function balanceSupportSuffix(row) {
    return row.common_valid_seconds === 0 ? 'No continuity diagnostic available; formal RAG withheld.' : (row.formal_decision_eligible ? 'Retained-period screening.' : 'Diagnostic only; formal RAG withheld.');
  }

  function renderVolumeBalance(result) {
    const summary = document.getElementById('surveyBalanceSummary');
    const table = document.getElementById('surveyBalanceTable');
    if (!summary || !table) return;
    renderSurveySchematic(result);
    if (!result) {
      summary.innerHTML = '<div class="pool-summary">Volume balance not calculated.</div>';
      table.innerHTML = '';
      return;
    }
    const rag = result.summary || {};
    summary.innerHTML =
      '<div class="summary-box survey-summary-box"><div><strong>' + (rag.Green || 0) + '</strong><span>Green</span></div>' +
      '<div><strong>' + (rag.Amber || 0) + '</strong><span>Amber</span></div>' +
      '<div><strong>' + (rag.Red || 0) + '</strong><span>Red</span></div>' +
      '<div><strong>' + (rag.Grey || 0) + '</strong><span>Grey / incomplete</span></div></div>' +
      '<div class="privacy-note"><strong>Method:</strong> ' + esc(result.criteria && result.criteria.legacy_method || 'FSAT weekly volume parity') + '. Enhanced RAG uses actual-timestep valid support, global analysis bounds and exclusions.</div>';
    const headings = ['Week ending', 'Network path', 'Volume evidence', 'Ratio / legacy',
      'RAG / coverage', 'Likely source / first check', 'Recommendation'];
    const headers = headings.map(label => '<th role="columnheader" scope="col">' + label + '</th>').join('');
    const cell = (index, name) => '<td role="cell" class="' + name + '"><span class="balance-label" aria-hidden="true">' + headings[index] + '</span>';
    const rows = (result.rows || []).map(row => {
      const downstream = row.downstream_monitor || '—';
      const upstream = (row.upstream_monitors || []).join(', ') || '—';
      const downstreamVolume = row.downstream_volume_m3 == null ? '—' : fmt(row.downstream_volume_m3, 1) + ' m³';
      const upstreamVolume = row.upstream_sum_m3 == null ? '—' : fmt(row.upstream_sum_m3, 1) + ' m³';
      const coverage = row.requested_coverage_fraction == null ? '—' : fmt(row.requested_coverage_fraction * 100, 1) + '%';
      const basis = row.common_valid_seconds == null ? 'Recalculate for common-support evidence.' : fmt(row.common_valid_seconds, 0) + ' / ' + fmt(row.requested_seconds, 0) + ' requested s; ' + fmt(row.eligible_retained_seconds, 0) + ' eligible retained s. ' + balanceSupportSuffix(row);
      const qa = (row.qa_evidence || []).map(x => x.monitor + ' ' + x.rag).join('; ') || '—';
      return '<tr role="row">' +
        cell(0, 'balance-week') + esc(row.week_ending || '—') + '</td>' +
        cell(1, 'balance-path') + '<strong>' + esc(downstream) + '</strong><span>Upstream: ' + esc(upstream) + '</span></td>' +
        cell(2, 'balance-volumes') + '<span><strong>Downstream</strong> ' + esc(downstreamVolume) + '</span><span><strong>Upstream</strong> ' + esc(upstreamVolume) + '</span><small>' + (row.common_valid_seconds > 0 ? 'Same common valid intervals. ' : '') + esc(basis) + '</small></td>' +
        cell(3, 'balance-status') + '<strong>' + (row.balance_ratio == null ? '—' : fmt(row.balance_ratio, 3)) + '</strong><span>FSAT: ' + esc(row.legacy_fsat_status || 'NA') + '</span></td>' +
        cell(4, 'balance-rag') + '<span class="rag-pill ' + ragClass(row.rag) + '">' + esc(row.rag || 'Grey') + '</span><span>' + esc(coverage) + ' requested support</span></td>' +
        cell(5, 'likely-source') + '<strong>' + esc(row.likely_source || '—') + '</strong><span>QA: ' + esc(qa) + '</span></td>' +
        cell(6, 'recommendation-cell') + esc(balanceRecommendation(row)) + '</td>' +
      '</tr>';
    }).join('');
    table.innerHTML = '<div class="survey-table-wrap tall balance-table-wrap"><table role="table" class="data-table survey-table balance-table">' +
      '<thead role="rowgroup"><tr role="row">' + headers + '</tr></thead><tbody role="rowgroup">' + rows + '</tbody></table></div>';
  }

  function surveyReportHtml(scope='full') {
    const balanceOnly=scope==='balance';
    if(balanceOnly&&!surveyFresh('balance'))return '';
    if(!survey.association&&!survey.batch&&!survey.balance)return '';
    let html=balanceOnly?'<h2>Independent volume-balance scope</h2><div class="note">Selected scope: flow continuity only. Complete and professional survey (including rainfall, monitor QA and Event Response) are not included. This report does not qualify those assessments.</div>':'<h2>Complete flow-survey context</h2>';
    const week=value=>{
      const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})/);
      return match?match[3]+'/'+match[2]+'/'+match[1]:String(value||'—');
    };
    const number=(value,digits)=>value==null?'—':fmt(value,digits);
    const balance=balanceOnly?survey.balance:survey.balance||survey.batch?.volume_balance;
    if(balance?.rows?.length){
      html+='<style>.survey-report-balance-table{table-layout:fixed;width:100%;min-width:0}.survey-report-balance-table th,.survey-report-balance-table td{overflow-wrap:normal;word-break:normal}.survey-report-balance-table :is(th,td):nth-child(4),.survey-report-balance-table :is(th,td):nth-child(5),.survey-report-balance-table td:nth-child(6){white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}.survey-report-balance-table th small{display:block;white-space:normal}.survey-report-balance-table td:last-child{overflow-wrap:break-word}.survey-report-diagnostics{table-layout:fixed;min-width:0}.survey-report-diagnostics td{overflow-wrap:break-word}@media print{.survey-report-balance-table th,.survey-report-balance-table td{font-size:10px;padding:5px 6px}.survey-report-balance-table td small{font-size:9px}}</style>';
      html+='<h3>Flow continuity / volume balance</h3><div class="note">'+esc(balance.caveat||'')+'</div>';
      const widths=balanceOnly?[12,9,11,11,11,7,10,29]:[11,9,10,11,11,6,7,9,26];
      const columns='<colgroup>'+widths.map(width=>'<col style="width:'+width+'%">').join('')+'</colgroup>';
      const rows=balance.rows.map(row=>{
        const support=row.common_valid_seconds==null?'Common support unavailable.':
          'Common support '+fmt(row.common_valid_seconds,0)+' / '+fmt(row.requested_seconds,0)+' requested s; '+fmt(row.eligible_retained_seconds,0)+' eligible retained s. '+balanceSupportSuffix(row);
        return '<tr><td>'+esc(week(row.week_ending))+'</td><td>'+esc(row.downstream_monitor)+'</td><td>'+esc((row.upstream_monitors||[]).join(', '))+'</td><td>'+
          number(row.downstream_volume_m3,1)+'</td><td>'+number(row.upstream_sum_m3,1)+'</td><td>'+number(row.balance_ratio,3)+'</td>'+
          (balanceOnly?'':'<td>'+esc(row.legacy_fsat_status||'NA')+'</td>')+'<td>'+esc(row.rag||'Grey')+'</td><td>'+esc(row.rag_reason||'')+'<small>'+esc(support)+'</small></td></tr>';
      }).join('');
      html+='<div class="table-wrap"><table class="survey-report-balance-table">'+columns+'<thead><tr><th>Week ending</th><th>Downstream</th><th>Upstream</th><th>Downstream<small>m³</small></th><th>Upstream<small>m³</small></th><th>Ratio</th>'+
        (balanceOnly?'':'<th>Legacy</th>')+'<th>Calculated RAG</th><th>Common-support basis</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
      if(!balanceOnly){
        const diagnostics=balance.rows.map(row=>'<tr><td>'+esc(week(row.week_ending))+'</td><td>'+esc((row.upstream_monitors||[]).join(' + ')+' → '+row.downstream_monitor)+'</td><td>'+esc(row.likely_source||'—')+'</td><td>'+esc((row.qa_evidence||[]).map(x=>x.monitor+' '+x.rag).join('; ')||'—')+'</td><td>'+esc(balanceRecommendation(row))+'</td></tr>').join('');
        html+='<h3>Balance diagnostics and recommendations</h3><div class="table-wrap"><table class="survey-report-diagnostics"><colgroup><col style="width:12%"><col style="width:19%"><col style="width:19%"><col style="width:20%"><col style="width:30%"></colgroup><thead><tr><th>Week ending</th><th>Network path</th><th>First check</th><th>QA evidence</th><th>Recommendation</th></tr></thead><tbody>'+diagnostics+'</tbody></table></div>';
      }
    }
    const reviewHtml=window.__ICM_WORKBENCH__.workflow26ReportHtml?.(scope)||'';
    html+=reviewHtml;
    if(survey.association){
      html+='<h3>Applied association workbook</h3><div class="note"><strong>Association precedence.</strong> The association workbook is authoritative over inferred FDV/source metadata. Source: '+esc(survey.associationSource?.name||'workspace snapshot')+'.</div>';
      const rows=(survey.association.records||[]).map(row=>'<tr><td>'+esc(row.monitor)+'</td>'+(balanceOnly?'':'<td>'+esc(row.rain_gauge||'—')+'</td>')+'<td>'+number(row.diameter_mm,0)+'</td><td>'+esc((row.upstream||[]).join(', ')||'—')+'</td></tr>').join('');
      html+='<div class="table-wrap"><table><thead><tr><th>Monitor</th>'+(balanceOnly?'':'<th>Rain gauge</th>')+'<th>Diameter mm</th><th>Upstream trace</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
    }
    return html;
  }

  function addCollapseControl(container, header, label='section') {
    if(!container||!header||container.dataset.collapsible==='true')return;
    const body=document.createElement('div');
    body.className='tool-collapse-body';
    const movable=[...container.children].filter(child=>child!==header);
    if(!movable.length)return;
    header.insertAdjacentElement('afterend',body);
    for(const child of movable)body.appendChild(child);
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='btn quiet tool-collapse-toggle';
    toggle.textContent='Collapse';
    toggle.setAttribute('aria-expanded','true');
    header.appendChild(toggle);
    toggle.addEventListener('click',event=>{
      event.preventDefault();
      event.stopPropagation();
      const collapsed=container.classList.toggle('tool-collapsed');
      toggle.textContent=collapsed?'Expand':'Collapse';
      toggle.setAttribute('aria-expanded',String(!collapsed));
      toggle.setAttribute('aria-label',(collapsed?'Expand ':'Collapse ')+label);
      setTimeout(()=>window.dispatchEvent(new Event('resize')),0);
    });
    container.dataset.collapsible='true';
  }

  function installCollapsibleTools() {
    for(const panel of document.querySelectorAll('.tab-panel > .panel, .embedded-workflow > .panel')){
      const head=panel.querySelector(':scope > .panel-head');
      if(!head)continue;
      // The primary graph is already the work surface; do not wrap it in another collapsible card.
      if(panel.closest('#tab-graph'))continue;
      // Keep injected sub-tools independent rather than hiding them with the main workflow.
      const directSubpanels=[...panel.children].filter(x=>x.classList?.contains('subpanel')||x.classList?.contains('embedded-workflow'));
      if(directSubpanels.length){
        const main=document.createElement('div');
        main.className='tool-main-section';
        const movable=[...panel.children].filter(x=>x!==head&&!directSubpanels.includes(x));
        if(movable.length){
          head.insertAdjacentElement('afterend',main);
          for(const child of movable)main.appendChild(child);
          addCollapseControl(main,(()=>{const h=document.createElement('div');h.className='subhead tool-main-head';h.innerHTML='<div><h3>Main workflow</h3></div>';main.prepend(h);return h;})(),'main workflow');
        }
      }else{
        addCollapseControl(panel,head,(head.querySelector('h2')?.textContent||'workflow').trim());
      }
    }
    for(const subpanel of document.querySelectorAll('.tab-panel .subpanel:not(details), .embedded-workflow .subpanel:not(details)')){
      const head=subpanel.querySelector(':scope > .subhead');
      if(head)addCollapseControl(subpanel,head,(head.querySelector('h3')?.textContent||'tool').trim());
    }
  }
  window.__ICM_WORKBENCH__.addSectionCollapse=addCollapseControl;

  function wireIngestion() {
    const coreIngest = ingestFiles;
    ingestFiles = async function(files) {
      const list = [...files].filter(Boolean);
      const associations = list.filter(isAssociationFile);
      for (const file of associations) await loadAssociationWorkbook(file);
      const dataFiles = list.filter(file => !isAssociationFile(file));
      if (dataFiles.length) await coreIngest(dataFiles);
      if (survey.association) await refreshAssociationConflicts();
      renderAssociation();
    };
  }

  function wireInvalidation() {
    window.addEventListener('icm:source-pool-changed', () => {
      if (survey.association) {
        renderAssociation();
        if (survey.batch || survey.balance) invalidateSurveyResults('Source pool changed.');
      }
    });
    document.addEventListener('change', event => {
      const id = event.target && event.target.id || '';
      if (['analysisStart', 'analysisEnd', 'gapInput', 'surveyPopulation', 'surveyApplyFaultCutoff', 'rainFactor', 'surveyBalanceTolerance'].includes(id)) {
        if (survey.batch || survey.balance) invalidateSurveyResults('Survey analysis controls changed.');
      }
    }, true);
    const exclusions = document.getElementById('exclusionRows');
    if (exclusions) {
      const exclusionSignature = () => JSON.stringify((state.exclusions || []).map(item => ({
        enabled: item.enabled !== false,
        start: modelClock(item.start) || '',
        end: modelClock(item.end) || '',
        scope: item.scope || 'both',
        reason: String(item.reason || ''),
      })));
      let lastExclusionSignature = exclusionSignature();
      const invalidateForExclusionStateChange = () => {
        const next = exclusionSignature();
        if (next === lastExclusionSignature) return;
        lastExclusionSignature = next;
        if (survey.batch || survey.balance) invalidateSurveyResults('Exclusion periods changed.');
      };
      new MutationObserver(invalidateForExclusionStateChange)
        .observe(exclusions, { childList: true, subtree: true, attributes: true });
      document.addEventListener('change', event => {
        if (event.target && event.target.closest && event.target.closest('#exclusionRows')) {
          invalidateForExclusionStateChange();
        }
      });
    }
  }

  function wireWorkspacePersistence() {
    const coreWorkspaceObject = workspaceObject;
    workspaceObject = function(...args) {
      const value = coreWorkspaceObject(...args);
      value.survey = {
        association: survey.association,
        association_source: survey.associationSource,
        balance_tolerance_percent: Number(document.getElementById('surveyBalanceTolerance') && document.getElementById('surveyBalanceTolerance').value || 10),
        population_above_50k: document.getElementById('surveyPopulation') ? document.getElementById('surveyPopulation').value === 'over50' : true,
        apply_fault_cutoff: Boolean(document.getElementById('surveyApplyFaultCutoff') && document.getElementById('surveyApplyFaultCutoff').checked),
        rain_confirmations: JSON.parse(JSON.stringify(survey.rainConfirmations || {})),
      };
      return value;
    };

  }

  window.__ICM_WORKBENCH__.installSurveyWorkspace=staged=>{
    Object.assign(survey,{association:staged.association,associationSource:staged.associationSource,
      rainConfirmations:staged.rainConfirmations,batch:null,balance:null,associationError:null});
    if(document.getElementById('surveyBalanceTolerance'))document.getElementById('surveyBalanceTolerance').value=staged.balanceTolerance;
    if(document.getElementById('surveyPopulation'))document.getElementById('surveyPopulation').value=staged.populationAbove50k?'over50':'under50';
    if(document.getElementById('surveyApplyFaultCutoff'))document.getElementById('surveyApplyFaultCutoff').checked=staged.applyFaultCutoff;
    invalidateSurveyResults('Workspace restored. Recalculate from the reattached sources.');
    renderAssociation();
    renderReportPreflight();
  };

  function resultReadiness(payload,defaultReason='Dependencies match the current analytical state.') {
    const found=new Map(),seen=new Set();
    const seconds=value=>Number(value.toFixed(3))+' s';
    const children=new Set(['result','results','observed','model','modelled','screening','yearly_summary','monthly_summary','rows','monitors','volume_balance','network','monitor']);
    function walk(value,depth=0,source=''){
      if(!value||typeof value!=='object'||depth>6||seen.has(value))return;
      seen.add(value);
      if(Array.isArray(value)){for(const item of value)walk(item,depth+1,source);return;}
      const identity=value.model?.display_name||source;
      const status=String([value.calculation_status,value.status,value.count_status].filter(Boolean).join(' ')).toLowerCase();
      let state;
      if(value.error||/error|failed|failure/.test(status))state='error';
      else if(/blocked|unavailable|withheld|no[- ]?valid|insufficient/.test(status))state='blocked';
      else if(/partial|provisional|incomplete|unknown/.test(status)||value.formal_decision_eligible===false)state='partial';
      if(state&&!found.has(state)){
        const coverage=value.coverage;
        let reason=value.error||value.reason||value.rag_reason||value.message;
        if(coverage&&Number.isFinite(coverage.common_support_seconds)&&Number.isFinite(coverage.requested_seconds))
          reason='Joint time support '+seconds(coverage.common_support_seconds)+' of '+seconds(coverage.requested_seconds)+' requested; '+seconds(coverage.excluded_seconds||0)+' excluded.';
        else if(Number.isFinite(value.valid_seconds)&&Number.isFinite(value.analysis_seconds))
          reason='Supported '+seconds(value.valid_seconds)+' of '+seconds(value.analysis_seconds)+' requested; '+seconds(value.unknown_seconds||0)+' unknown and '+seconds(value.excluded_seconds||0)+' excluded.';
        else if(Number.isFinite(value.common_valid_seconds)&&Number.isFinite(value.requested_seconds))
          reason='Stations share '+seconds(value.common_valid_seconds)+' of '+seconds(value.requested_seconds)+' requested. '+(value.rag_reason||'Review the aligned station evidence.');
        found.set(state,(identity?identity+' · ':'')+String(reason||('Calculated assessment status: '+(status||'incomplete evidence')+'.')));
      }
      for(const key of children)if(value[key])walk(value[key],depth+1,
        key==='observed'?'Observed':key==='model'||key==='modelled'?'Modelled':identity);
    }
    walk(payload);
    for(const [state,label] of [['error','Error'],['blocked','Blocked'],['partial','Partial']]){
      if(found.has(state))return {state,label,reason:found.get(state)};
    }
    return {state:'current',label:'Current',reason:defaultReason};
  }

  function readinessState(snapshot,currentSignature=comparisonInputSignature) {
    if (!snapshot) return { state:'not-run',label:'Not run',reason:'This analysis has not been calculated for the current workspace.' };
    if (snapshot.signature && typeof currentSignature === 'function' && snapshot.signature !== currentSignature()) {
      return { state:'stale',label:'Stale',reason:'One or more analytical dependencies changed; recalculate before export.' };
    }
    return resultReadiness(snapshot.results||snapshot);
  }

  function freshSurveyReadiness(result,fresh,kind) {
    if(!result)return {state:'not-run',label:'Not run',reason:kind+' has not been calculated.'};
    if(!fresh)return {state:'stale',label:'Stale',reason:kind+' dependencies changed; recalculate before export.'};
    return resultReadiness(result,kind+' dependencies match the current workspace.');
  }

  function reportPhysicalComparisonBasis(scope){
    const selected=scope||reportComparisonScope();
    const observed=mappingObject(state.mapping.observed);
    return (selected?.results||[]).map(entry=>({
      model:workspaceSeries(sourceKey(entry.model.id,entry.model.col)),
      basis:comparisonPhysicalBasis(observed,entry.model)
    }));
  }
  function applyPhysicalReadiness(readiness,entries){
    if(!entries.length||!['current','partial'].includes(readiness.state))return readiness;
    const reasons=entries.flatMap(item=>item.basis.reasons.map(reason=>(item.model?.display_name||item.label||'Selected pair')+' · '+reason));
    if(reasons.length)return {state:'partial',label:readiness.state==='current'?'Unreviewed':readiness.label,
      reason:[readiness.state==='partial'?readiness.reason:null,...new Set(reasons)].filter(Boolean).join(' ')};
    const reviews=entries.flatMap(item=>[item.basis.site.review,item.basis.trigger.review].filter(Boolean));
    return {...readiness,reason:readiness.reason+(reviews.length?' Engineer-declared physical basis · '+[...new Set(reviews.map(record=>new Date(record.reviewed_at).toLocaleDateString('en-GB')))].join(', ')+'.':'')};
  }
  function currentSpillPhysicalBasis(){
    if(!state.spillSnapshot?.results?.observed||!state.spillSnapshot?.results?.model||
        state.spillSnapshot.signature!==spillInputSignature())return null;
    const observed=mappingObject(findSeriesFromWorkspace(thresholdWorkspaceSeries('observed')));
    const model=mappingObject($('spillModelSelect')?.value);
    return {label:'Spill pair',basis:comparisonPhysicalBasis(observed,model,{purpose:'spill',offsetMinutes:0,
      thresholds:spillReadinessThresholds(observed,model)})};
  }
  function reportReadinessRows(options,scope) {
    // Use the same canonical source keys for live preflight and the export.
    // An explicitly captured null audit must remain null while plots render.
    const balanceOnly=options.survey_scope==='balance';
    const comparisonInputs=options.include_comparison?(scope||reportComparisonScope()).audit:state.comparisonSnapshot;
    let comparison=comparisonInputs&&!comparisonInputs.results?.length?
      {state:'not-run',label:'No scenario',reason:'Select a mapped model scenario in Report options to include its diagnostics.'}:
      readinessState(comparisonInputs);
    if(options.include_comparison&&comparisonInputs)comparison=applyPhysicalReadiness(comparison,reportPhysicalComparisonBasis(scope));
    let spill = readinessState(state.spillSnapshot,spillInputSignature);
    const spillPhysical=currentSpillPhysicalBasis();
    if(spillPhysical)spill=applyPhysicalReadiness(spill,[spillPhysical]);
    const professional = freshSurveyReadiness(
      window.__ICM_WORKBENCH__.lastProfessionalSurvey,
      Boolean(window.__ICM_WORKBENCH__.professionalSurveyFresh?.()),
      'Professional survey'
    );
    const complete = freshSurveyReadiness(survey.batch,surveyFresh('complete'),'Complete survey');
    const balance = freshSurveyReadiness(survey.balance,surveyFresh('balance'),'Volume balance');
    const storage = !state.storage
      ?{state:'not-run',label:'Not run',reason:'Storage Assessment has not been calculated.'}
      :(state.storageSignature&&typeof storageInputSignature==='function'&&state.storageSignature!==storageInputSignature()
        ?{state:'stale',label:'Stale',reason:'Storage dependencies changed; recalculate before export.'}
        :resultReadiness(state.storage,'Storage dependencies match the current workspace.'));
    const rating = !state.rating
      ?{state:'not-run',label:'Not run',reason:'Rating / fitted relationship has not been calculated.'}
      :(state.rating.signature&&typeof ratingInputSignature==='function'&&state.rating.signature!==ratingInputSignature()
        ?{state:'stale',label:'Stale',reason:'Rating inputs changed; recalculate before export.'}
        :resultReadiness(state.rating.result||state.rating,'Rating dependencies match the current workspace.'));
    const association = survey.association
      ?{state:'current',label:'Current',reason:'Association workbook context is loaded and participates in survey dependency signatures.'}
      :{state:'not-run',label:'Not run',reason:'No association workbook is loaded; association-dependent survey workflows are blocked until one is supplied.'};
    return [
      ['comparison','Comparison',comparison,options.include_comparison,'graphs','overview'],
      ['spill','Spill / EDM',spill,options.include_spills_storage,'spills','assessment'],
      ['storage','Storage Assessment',storage,options.include_spills_storage,'spills','storage'],
      ['professional-survey','Professional survey',professional,options.include_survey&&!balanceOnly,'survey','fdv-check'],
      ['complete-survey','Complete survey',complete,options.include_survey&&!balanceOnly,'survey','monthly-review'],
      ['volume-balance','Volume balance',balance,options.include_survey,'survey','volume-balance'],
      ['rating','Rating / fitted relationship',rating,options.include_comparison,'graphs','rating'],
      ['survey-association','Survey association',association,options.include_survey,'survey','fdv-check'],
    ];
  }

  function renderReportPreflight(){
    const root=document.getElementById('reportReadinessGrid');
    if(!root)return;
    const options=reportOptions(),rows=reportReadinessRows(options);
    root.innerHTML = rows.map(([key, label, status, included, workspace, page]) =>
      '<div class="report-readiness-item" data-result="' + esc(key) + '" title="' + esc(status.reason||'') + '">' +
      '<span>' + esc(label) + '</span>' +
      '<strong class="report-readiness-state" data-state="' + esc(status.state) + '">' + esc(status.label) + '</strong>' +
      '<small class="report-readiness-reason">' + esc(status.reason||'') + (included?'':' · Omitted from this report.') + '</small>' +
      (['partial','blocked','stale','error'].includes(status.state)?'<button class="btn quiet" type="button" data-review-workspace="'+workspace+'" data-review-page="'+page+'">Review '+esc(label)+'</button>':'') +
      '</div>'
    ).join('');
  }

  function wireReportPreflight() {
    const root=document.getElementById('reportReadinessGrid');
    root?.addEventListener('click',event=>{
      const action=event.target.closest('[data-review-workspace]');
      if(action)window.__ICM_PRECISION_WORKBENCH__?.navigate(action.dataset.reviewWorkspace,action.dataset.reviewPage,true);
    });
    window.addEventListener('icm:route-changed',event=>{
      if(event.detail.page==='report-generation')renderReportPreflight();
    });
    document.addEventListener('change',event=>{
      if(event.target.closest('#pwReportOptions'))renderReportPreflight();
    });
    window.__ICM_WORKBENCH__.reportEvidenceQualification=(options,scope)=>{
      const items=reportReadinessRows(options,scope).filter(row=>row[3]);
      const reasons=items.filter(([,label,status])=>['partial','blocked','stale','error'].includes(status.state))
        .map(([,label,status])=>label+' · '+status.label+': '+status.reason);
      // Unrun optional diagnostics do not invalidate independently current
      // evidence; a selected family without any calculated result is draft.
      for(const keys of [['comparison','rating'],['spill','storage']]){
        const group=items.filter(([key])=>keys.includes(key));
        if(group.length&&group.every(([,label,status])=>status.state==='not-run'))
          reasons.push(group.map(([,label])=>label).join(' / ')+' selected without calculated evidence.');
      }
      let surveyQualification=null;
      if(options.include_survey){
        surveyQualification=window.__ICM_WORKBENCH__.surveyReportQualification?.(options.survey_scope||'full');
        if(!surveyQualification||surveyQualification.status!=='qualified')
          reasons.push(...(surveyQualification?.reasons||['Survey review qualification is unavailable.']));
      }
      return {status:reasons.length?'DRAFT / UNREVIEWED':'CURRENT EVIDENCE',reasons:[...new Set(reasons)],survey:surveyQualification,
        physical_bases:{comparison:options.include_comparison?reportPhysicalComparisonBasis(scope):[],spill:options.include_spills_storage?currentSpillPhysicalBasis():null},
        readiness:items.map(([key,label,status])=>({key,label,...status}))};
    };
    window.__ICM_WORKBENCH__.reportReadinessSummary=(options,scope)=>{
      const items=reportReadinessRows(options,scope).filter(row=>row[3]);
      return items.length?'<h2>Evidence readiness</h2><dl>'+items.map(([,label,status])=>
        '<dt>'+esc(label)+' · '+esc(status.label)+'</dt><dd>'+esc(status.reason)+'</dd>').join('')+'</dl>':'';
    };
    document.addEventListener('click', event => {
      if (event.target && event.target.closest && event.target.closest('.tab[data-tab="workspace"]')) {
        renderReportPreflight();
      }
    }, true);
    renderReportPreflight();
  }

  function wireSurveyReport() {
    window.__ICM_WORKBENCH__.reportSurveyContents=(scope='full')=>survey.association||survey.batch||survey.balance?surveyReportHtml(scope):'';
    window.__ICM_WORKBENCH__.reportBalanceAudit=()=>{
      const balance=survey.balance;if(!balance||!surveyFresh('balance'))return null;
      const rows=(balance.rows||[]).map(row=>{
        const {qa_evidence,likely_source,recommendation,...raw}=row;
        return raw;
      });
      return {method:balance.method,period:balance.period,caveat:balance.caveat,rows};
    };
  }

  simplifyNavigation();
  installSharedAnalysisControls();
  installSurveyPanels();
  installCollapsibleTools();
  wireIngestion();
  wireInvalidation();
  wireWorkspacePersistence();
  wireSurveyReport();
  wireReportPreflight();
  renderAssociation();
})();
