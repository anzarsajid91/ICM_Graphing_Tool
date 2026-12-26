/* Browser workspace restore entry points and generation-bound persistence. */
(() => {
  'use strict';
  const core = window.HBWorkspaceRestore;
  const validateNetwork = value => window.ICMNetworkCore.validateNetwork(value);
  const MAX_FILE = 16 * 1024 * 1024;
  let store, record, superseded, recovery, phase = 'opening', opening, writeQueue = Promise.resolve();
  let presentation, conflictAnnouncement, pendingRelink, reattaching=false, defaults;
  let inspectionWithheld=false, revocationChannel=null;
  try { revocationChannel=new BroadcastChannel('hydra-workspace-source-change'); } catch {}
  const generation = () => record?.generation ?? 0;
  const clone = value => JSON.parse(JSON.stringify(value));
  const activePhase = () => phase !== 'idle';
  const status = text => { const line = $('workspaceStatus'); if (line) line.textContent = text; };
  const named = () => inspectionWithheld ? {} : (record?.configuration.named || {});
  const matches = ref => [...state.files.values()].some(item => item.status === 'ready' && item.hash === ref.sha256);
  const missing = () => (record?.configuration.workspace.source_references || []).filter(ref => ref.sha256 && !matches(ref));
  function canonical(value) {
    return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ?
      Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])) : item);
  }
  function viewConfiguration() {
    const view = clone(workspaceObject(false));
    delete view.saved_at;
    return view;
  }
  function witnessed(view = viewConfiguration()) {
    return { configuration:canonical(view), epoch:browserWorkspaceEpoch, engine, worker:engine.worker,
      ready:engine.ready, sourceRevision:engine.sourceRevision, registry:window.ICMProjectRegistry,
      sourcePoolRevision:diagnostic.sourcePoolRevision, comparisons:state.comparisons, spills:state.spills,
      storage:state.storage, rating:state.rating, rainEvents:state.rainEventResult, dwf:state.dwfResult, health:state.healthResult,
      weeklyDrafts:canonical(diagnostic.weeklyWorkspaceDraftSnapshot?.()||[]) };
  }
  function sameWitness(before) {
    const current=witnessed();
    return Object.keys(before).every(key=>before[key]===current[key]);
  }
  const restoreError=(code,cause)=>new core.WorkspaceRestoreError(code,null,'Workspace restore failed.',cause);
  function restoreReason(error) {
    if((error instanceof DOMException && error.name==='QuotaExceededError') ||
      (error instanceof core.WorkspaceRestoreError && error.cause instanceof DOMException && error.cause.name==='QuotaExceededError'))
      return 'Browser storage quota prevented the save. Free space and retry.';
    if(error instanceof core.WorkspaceRestoreError && error.code==='invalid-config'){
      const field=String(error.path||'').replace(/^workspace\./,'');
      const row=field.match(/^(mapping\.models|source_references|exclusions|survey\.association\.records|series_quantity_overrides|series_unit_overrides|rainfall_semantics_overrides)(\[\d+\])?/);
      if(field==='analysis.analysis_start'||field==='analysis.analysis_end')
        return 'Analysis period: enter a valid timezone-unqualified model-clock timestamp.';
      if(field.startsWith('analysis.'))return 'Analysis settings contain an invalid value. Check the saved period, units and criteria.';
      if(field.startsWith('rain_events'))return 'Rainfall criteria contain an invalid field or value. Use the supported manual rainfall controls.';
      if(field==='schema_version')return 'Unsupported workspace version. Supported versions are 1, 2 and 3.';
      if(row)return row[0]+': check the saved '+(field.includes('_overrides')?'source interpretation.':'configuration.');
      const section=field.match(/^(mapping|survey|detriment|network_schematic|project_registry|report_options|appearance)(?:\.|$)/)?.[1];
      return section?'Invalid '+section+' configuration. Check the saved section.':'Invalid workspace configuration. Check the file format and saved fields.';
    }
    const messages={
      'busy':'Wait for current workspace work to finish, then retry.',
      'view-blocked':'Reload or recover the current workspace before replacing it.',
      'preview-changed':'The active workspace changed while this preview was open. Review a fresh preview.',
      'file-size':'Workspace configuration file is too large.',
      'file-read':'Workspace configuration could not be read as JSON. Check the file and retry.',
      'named-missing':'Select a saved browser workspace.',
      'source-interpretation':'Source interpretation could not be restored. Check the saved quantity and unit against the source.',
      'registry-stage':'Source assignments could not be prepared. Check the saved project relationships.',
      'survey-stage':'Survey configuration could not be prepared. Check the saved monitor and rainfall associations.',
      'weekly-stage':'Weekly review could not be prepared. Check the saved review configuration.',
      'detriment-stage':'Detriment configuration could not be prepared. Check the saved source assignments.',
      'invalid-source':'An attached source is missing its original file or parser identity. Reattach it and retry.',
      'source-mismatch':'An attached source did not match its original fingerprint. Reattach the exact file and retry.',
      'reattach-mismatch':'The selected file does not match this saved source fingerprint.',
      'reattach-failed':'The saved source could not be made ready. Review the source status and retry.',
      'stage-capacity':'Attached sources exceed the restore staging limit. Reduce the in-session source pool and retry.',
      'storage-aborted':'Browser storage did not save the workspace. Check available space and retry.',
      'storage-unconfirmed':'Browser storage did not confirm the save. Retry only after verifying the workspace status.',
      'storage-unavailable':'Browser workspace storage is unavailable. Check browser storage access and retry.',
      'recovery-required':'The stored workspace could not be verified. Reload to recover it.',
      'cancelled':'Restore cancelled before commit.',
    };
    return (error instanceof core.WorkspaceRestoreError && Object.hasOwn(messages,error.code) ? messages[error.code] : null) ||
      'Workspace preparation failed. Check the saved configuration and attached sources before retrying.';
  }
  function replacementCategories(current, proposed) {
    const categories=[];
    const changes=(label,prior,next,initial)=>{
      const now=canonical(prior);
      if(now!==canonical(initial)&&now!==canonical(next))categories.push(label);
    };
    const baselineSection=(key)=>({...defaults[key],...proposed[key]});
    const rain=workspace=>({criteria_mode:workspace.rain_events?.criteria_mode??'manual',manual:workspace.rain_events?.manual||{}});
    const survey=workspace=>{
      const {review_context:_context,...settings}=workspace.survey||{};
      return settings;
    };
    const network=workspace=>{
      const graph=workspace.network_schematic;
      if(!graph?.nodes?.length&&!graph?.edges?.length)return null;
      return historicalNetwork(graph);
    };
    changes('Review notes',current.review_notes,proposed.review_notes||'',defaults.review_notes);
    changes('Analysis settings',current.analysis,baselineSection('analysis'),defaults.analysis);
    changes('Source assignments',current.mapping,baselineSection('mapping'),defaults.mapping);
    for(const [key,label] of [['exclusions','Exclusions'],['series_quantity_overrides','Source quantities'],
      ['series_unit_overrides','Source units'],['rainfall_semantics_overrides','Rainfall source interpretation'],
      ['verification_reviews','Verification reviews']])
      changes(label,current[key]||[],proposed[key]||[],defaults[key]||[]);
    changes('Rainfall criteria',rain(current),{criteria_mode:rain(proposed).criteria_mode,
      manual:{...rain(defaults).manual,...rain(proposed).manual}},rain(defaults));
    changes('Schematic',network(current),network(proposed),network(defaults));
    changes('Survey and weekly review',survey(current),{...survey(defaults),...survey(proposed)},survey(defaults));
    if(diagnostic.weeklyWorkspaceDraftSnapshot?.().some(([,draft])=>
      Object.values(draft).some(value=>String(value??'').trim())))categories.push('Unsaved weekly review drafts');
    changes('Detriment',current.detriment,baselineSection('detriment'),defaults.detriment);
    const report={...current.report_options,
      include_network:false,include_calculations:false,survey_scope:'full',
      calculation_sheets:defaults.report_options?.calculation_sheets,section_order:defaults.report_options?.section_order,
      ...proposed.report_options};
    changes('Report choices',current.report_options,report,defaults.report_options);
    const appearance={...current.appearance,model_colours:{},...proposed.appearance,
      observed_quantity_colours:{...current.appearance?.observed_quantity_colours,...proposed.appearance?.observed_quantity_colours}};
    changes('Chart appearance',current.appearance,appearance,defaults.appearance);
    return categories;
  }
  const workspaceNotice = document.createElement('section');
  workspaceNotice.id = 'workspaceGenerationNotice';
  workspaceNotice.className = 'workspace-generation-notice';
  const chip = document.createElement('p');
  chip.id = 'workspaceGenerationStatus';
  chip.setAttribute('role','status');
  const actions = document.createElement('div');
  actions.className = 'actions';
  const reattachment = document.createElement('div');
  const conflictHeading = document.createElement('h2');
  conflictHeading.id = 'workspaceGenerationConflict';
  conflictHeading.tabIndex = -1;
  conflictHeading.hidden = true;
  const conflictStatus = document.createElement('p');
  conflictStatus.className = 'hb-sr-only';
  conflictStatus.setAttribute('role','status');
  const publicationStatus = document.createElement('p');
  publicationStatus.id = 'workspacePublicationStatus';
  publicationStatus.setAttribute('role','status');
  workspaceNotice.append(chip, conflictHeading, conflictStatus, actions, reattachment, publicationStatus);
  document.querySelector('main.shell').before(workspaceNotice);

  function button(label, run) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn';
    control.textContent = label;
    control.onclick = run;
    return control;
  }
  function render() {
    if(inspectionWithheld)return;
    if (superseded && !recovery) {
      chip.hidden = true;
      conflictHeading.hidden = false;
      reattachment.replaceChildren();
      if (conflictAnnouncement !== superseded.generation) {
        conflictHeading.textContent = 'This workspace was updated in another tab (generation ' + superseded.generation +
          '). You are viewing generation ' + generation() + ' read-only. ' +
          (superseded.refused==='schematic-autosave'?'Schematic autosave was refused. ':'Workspace saves are withheld. ') +
          'Qualified export is withheld.';
        actions.replaceChildren(
          button('Reload latest', () => location.reload()),
          button('Keep viewing', event => {
            event.currentTarget.remove();
            conflictHeading.focus();
          }),
        );
        conflictAnnouncement = superseded.generation;
        if (document.visibilityState==='visible' && document.hasFocus() &&
          document.activeElement?.closest('main.shell, #workspaceGenerationNotice') &&
          !document.querySelector('dialog[open]')) conflictHeading.focus();
        else conflictStatus.textContent=conflictHeading.textContent;
      }
      return;
    }
    chip.hidden = false;
    conflictHeading.hidden = true;
    conflictStatus.textContent = '';
    actions.replaceChildren();
    reattachment.replaceChildren();
    if (recovery) {
      chip.textContent = recovery;
      actions.append(button('Reload workspace', () => location.reload()));
      return;
    }
    chip.textContent = phase === 'opening' ? 'Checking workspace storage…' : record ?
      'Saved · generation ' + generation() + ' · configuration only, source files not stored' :
      'Session only — not saved';
    const refs = missing();
    const detachedRoles = record?.configuration.workspace.source_references?.some(ref=>ref.sha256&&matches(ref)) &&
      record?.configuration.workspace.mapping &&
      ['observed','rain',...(record.configuration.workspace.mapping.models||[]).map((_,i)=>i)].some(role=>{
        const ref=typeof role==='number'?record.configuration.workspace.mapping.models[role]:record.configuration.workspace.mapping[role];
        const key=resolveWorkspaceSeries(ref,state.files);
        return !!key&&(typeof role==='number'?!state.mapping.models.includes(key):state.mapping[role]!==key);
      });
    if ((detachedRoles||pendingRelink===generation())&&!reattaching)actions.append(button('Relink saved assignments',()=>void restore(
      ()=>record.configuration.workspace,{route:'reattach',name:'Saved configuration · generation '+generation()},document.activeElement)));
    if (!refs.length) return;
    const intro = document.createElement('p');
    intro.textContent = 'Sources from the saved configuration are not attached. Reattach exact files and recalculate affected results.';
    reattachment.append(intro);
    for (const ref of refs) {
      const row = document.createElement('p');
      row.textContent = (ref.display_name || ref.name || 'Source') + ' · SHA-256 ' + ref.sha256 + ' ';
      row.append(button('Reattach', () => chooseExactSource(ref)));
      reattachment.append(row);
    }
  }
  function chooseExactSource(ref) {
    if(reattaching)return;
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden=true;
    document.body.append(input);
    input.addEventListener('cancel',()=>input.remove(),{once:true});
    input.onchange = async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      reattaching=true;
      render();
      try {
        if (await sha256Bytes(await file.arrayBuffer()) !== ref.sha256)
          throw restoreError('reattach-mismatch');
        await importGuard(() => ingestFiles([file]));
        if (matches(ref)) {
          pendingRelink=generation();
          status('Exact source reattached. Use Relink saved assignments to apply the saved roles and interpretations, then recalculate.');
        }else throw restoreError('reattach-failed');

      } catch (error) {
        status(restoreReason(error instanceof core.WorkspaceRestoreError?error:restoreError('reattach-failed',error)));
      }
      finally{reattaching=false;render();}
    };
    input.click();
  }

  function setRecord(next) {
    if(inspectionWithheld)return;
    const previous=record;
    record = next;
    renderNamedWorkspaces();
    render();
    notifyAuthority();
    if(next && previous && removedFingerprintCount(previous.configuration.fingerprints,next)){
      // This is a same-origin wake-up hint, never the source of authority.
      revocationChannel?.postMessage(next.generation);
    }
  }

  function removedFingerprintCount(fingerprints,next){
    const retained=new Set(next.configuration.fingerprints);
    return new Set(fingerprints.filter(hash=>!retained.has(hash))).size;
  }

  function withholdInspection(next,removed){
    const focusReceipt=document.visibilityState==='visible' && document.hasFocus() &&
      document.activeElement?.closest('main.shell, #workspaceGenerationNotice, dialog, #reviewNotes');
    const first=!inspectionWithheld;
    inspectionWithheld=true;
    chip.hidden=true;
    conflictHeading.hidden=false;
    conflictHeading.textContent='Workspace content withheld. Generation '+next.generation+
      ' removed '+removed+' source fingerprint'+(removed===1?'':'s')+' from generation '+generation()+
      '. Viewing, saving and exporting the old workspace are unavailable.';
    actions.replaceChildren(button('Reload latest',()=>location.reload()));
    reattachment.replaceChildren();
    publicationStatus.textContent='';
    if(first){
      try { retireWithheldWorkspace(); }
      finally { document.body.replaceChildren(workspaceNotice); }
      if(focusReceipt)conflictHeading.focus();
      else conflictStatus.textContent=conflictHeading.textContent;
    }
  }

  function conflict(next, refused) {
    if (!next || next.generation <= Math.max(generation(),superseded?.generation??0)) return;
    superseded = {generation:next.generation,refused};
    if(!inspectionWithheld){
      const previouslyAvailable=[...(record?.configuration.fingerprints||[]),
        ...[...state.files.values()].filter(item=>item.status==='ready'&&item.hash).map(item=>item.hash)];
      const removed=removedFingerprintCount(previouslyAvailable,next);
      if(removed){
        withholdInspection(next,removed);
        return;
      }
      render();
    }
    notifyAuthority();
  }
  function recoveryRequired(message) {
    recovery = message;
    render();
    notifyAuthority();
  }
  function notifyAuthority(){
    diagnostic.clearStaleDiagnosticProfile?.();
    window.dispatchEvent(new Event('icm:workspace-authority-changed'));
  }

  function configFor(workspace, scope, namedMap = named()) {
    const fingerprints = [...new Set((workspace.source_references || [])
      .map(ref => ref.sha256).filter(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/i.test(hash)))];
    return { workspace, named:namedMap, scope, fingerprints };
  }
  function historicalNetwork(snapshot) {
    const network=validateNetwork(snapshot);
    for(const node of network.nodes)if(node.applied)node.applied.signature='';
    return network;
  }

  function validated(raw) {
    const result = core.validateCandidate(raw, { validateNetwork });
    // Saved rows remain available for inspection, but matching source names
    // do not requalify calculations after restore.
    if(result.workspace.network_schematic)result.workspace.network_schematic=historicalNetwork(result.workspace.network_schematic);
    return result;
  }

  async function open() {
    render();
    try {
      defaults = viewConfiguration();
      store = core.createGenerationStore();
      const found = await core.migrateLegacyStorage({ store, storage:localStorage, validateNetwork });
      const persisted = found.record || null;
      setRecord(persisted);
      if (!persisted) return;
      const snapshot = persisted.configuration.workspace;
      // A graph autosave or legacy migration can be a partial configuration.
      // Retain the saved geometry without supplying unrelated default inputs.
      if (!snapshot.mapping && !snapshot.analysis) {
        state.networkSchematicWorkspace = snapshot.network_schematic ? historicalNetwork(snapshot.network_schematic) : null;
        window.ICMNetworkSchematic?.restore?.(state.networkSchematicWorkspace,{save:false});
        return;
      }
      const { workspace } = validated(snapshot);
      const staged = await stageBrowserWorkspaceSources(workspace);
      let latest;
      try { latest=await store.read(); }
      catch(error){staged.engine.terminate();throw error;}
      if (!latest || latest.generation !== generation()) {
        staged.engine.terminate();
        if (!latest) throw Error('The saved workspace could not be verified.');
        conflict(latest);
        return;
      }
      await projectBrowserWorkspace(workspace,staged);
      status('Saved configuration loaded. Source files must be reattached and affected calculations rerun.');
    } catch (error) {
      recoveryRequired('Workspace recovery required. ' + restoreReason(error));
    } finally {
      phase = 'idle';
      render();
    }
  }

  function saveConfiguration(makeConfiguration) {
    const write = async () => {
      await opening;
      if (recovery || superseded) throw Error('Browser workspace save is unavailable for this view.');
      if (activePhase()) throw Error('Wait for workspace restore to finish before saving.');
      const expectedGeneration = generation(), attempt = crypto.randomUUID(), configuration=makeConfiguration();
      let result;
      try { result = await store.commit({ expectedGeneration, attempt, configuration }); }
      catch (error) {
        try { result = await store.reconcile(expectedGeneration, attempt); }
        catch (readError) {
          recoveryRequired('Workspace recovery required. The save could not be verified.');
          throw readError;
        }
        if(result.status === 'prior')throw error;
      }
      if (result.status === 'conflict') {
        conflict(result.record,configuration.scope.route);
        throw Error('This workspace was updated in another tab. Reload before saving.');
      }
      setRecord(result.record);
    };
    const result = writeQueue.then(write);
    writeQueue = result.catch(() => {});
    return result;
  }

  async function saveNamed(name) {
    if (!name) throw Error('Enter a workspace name.');
    await saveConfiguration(() => {
      const workspace = validated(clone(workspaceObject())).workspace;
      return configFor(workspace, { route:'named-save', name }, { ...named(), [name]:workspace });
    });
    status('Saved named browser workspace: ' + name + '.');
  }

  async function inspectStorage(){
    await opening;
    let legacy=null, stored;
    try{
      legacy=['icm-workbench-named','hydra-network-schematic-v1'].filter(key=>localStorage.getItem(key)!==null).length;
      for(let i=0;i<localStorage.length;i++)if(localStorage.key(i)?.startsWith('icm-workbench-named-corrupt-'))legacy++;
    }catch{}
    try{stored=await store.read();}
    catch{return {state:'recovery',legacy};}
    if(stored?.generation>generation())conflict(stored);
    const configuration=stored?.configuration, network=configuration?.workspace?.network_schematic;
    return {state:recovery?'recovery':superseded?'superseded':stored?'saved':'session',
      generation:stored?.generation??null, viewing:generation(), legacy,
      named:Object.keys(configuration?.named||{}).length, fingerprints:configuration?.fingerprints.length??0,
      network:network?{nodes:network.nodes.length,links:network.edges.length}:null,
      migrated:configuration?.scope.route==='legacy-storage'};
  }
  async function removeNamedCopies(expectedGeneration){
    await saveConfiguration(()=>{
      if(!record||generation()!==expectedGeneration||!Object.keys(named()).length)
        throw restoreError('view-blocked');
      return configFor(record.configuration.workspace,{route:'named-remove'}, {});
    });
  }

  function saveNetwork(network) {
    if (activePhase() || superseded || recovery) return Promise.resolve();
    return saveConfiguration(() => {
      const current = record?.configuration.workspace || { schema_version:3 };
      return configFor({ ...current, network_schematic:validateNetwork(clone(network)) }, { route:'schematic-autosave' });
    });
  }

  function makeSheet(label) {
    const dialog = document.createElement('dialog');
    dialog.className = 'operation-cancel-sheet';
    const title = document.createElement('h2');
    title.id = 'workspaceRestoreTitle';
    title.textContent = 'Restore workspace';
    dialog.setAttribute('aria-labelledby', title.id);
    const identity = document.createElement('p');
    identity.textContent = label;
    const detail = document.createElement('p');
    detail.setAttribute('role','status');
    detail.tabIndex = -1;
    const controls = document.createElement('div');
    controls.className = 'actions';
    dialog.append(title, identity, detail, controls);
    document.body.append(dialog);
    return { dialog, detail, controls };
  }

  async function restore(raw, scope, trigger) {
    const sheet = makeSheet(scope.name);
    const { dialog, detail, controls } = sheet;
    const cancellation = new AbortController();
    let outcomeReached = false;
    function close() {
      if (phase === 'committing' && !outcomeReached) return;
      if (phase === 'staging') { cancellation.abort(); return; }
      dialog.close();
    }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (superseded && !recovery && document.visibilityState==='visible' && document.hasFocus()) conflictHeading.focus();
      else if (trigger?.isConnected) trigger.focus();
    }, { once:true });
    function show() { if (!dialog.open) dialog.showModal(); }
    function receipt(message) {
      if(inspectionWithheld)return;
      outcomeReached = true;
      detail.textContent = message;
      controls.replaceChildren(button('Close', close));
      show();
      detail.focus();
      status(message);
    }
    let before,beforeRecord,ownsPhase=false;
    try {
      await opening;
      await writeQueue;
      if (activePhase() || engine.active || engine.queue.length || operationDepth)
        throw restoreError('busy');
      if (recovery || superseded) throw restoreError('view-blocked');
      phase = 'preview';ownsPhase=true;
      const prior = await store.read();
      if ((prior?.generation??0)!==generation()) {
        if(prior?.generation>generation())conflict(prior);
        else recoveryRequired('Workspace recovery required. The stored generation could not be verified.');
        throw restoreError('view-blocked');
      }
      beforeRecord = canonical(prior);
      const current = viewConfiguration();
      before = witnessed(current);
      const { workspace, migrations } = validated(await raw());
      const proposal = configFor(workspace, scope);
      const affected = replacementCategories(current,workspace);
      if(affected.length){
        const list=document.createElement('ul');
        for (const text of affected) {
          const row = document.createElement('li');row.textContent=text;list.append(row);
        }
        dialog.insertBefore(list,detail);
      }
      const start = async () => {
        if(!sameWitness(before)){
          phase='idle';
          receipt(restoreReason(restoreError('preview-changed')));
          return;
        }
        phase = 'staging';
        controls.replaceChildren(button('Cancel',close));
        detail.textContent = 'Preparing candidate in a separate worker. The current workspace is still active.'+
          (migrations.length?' Migration: '+migrations.join(', ')+'.':'');
        show();
        detail.focus();
        try {
          const result = await runRestore({ expectedGeneration:generation(), configuration:proposal,
            signal:cancellation.signal, finishing() {
              phase='committing';
              detail.textContent='Finishing — do not close.';
              controls.replaceChildren();
            } });
          if (result.status === 'committed') {
            const rendered = await presentation;
            if (rendered) {
              recoveryRequired('Workspace saved, but display recovery is required.');
              receipt('Workspace saved at generation ' + generation() + '. Display recovery is required.');
            } else {
              outcomeReached=true;
              const refs=workspace.source_references||[];
              const fingerprints=[...new Map(refs.filter(ref=>ref.sha256).map(ref=>[ref.sha256,ref])).values()];
              const matching=fingerprints.filter(matches).length;
              const counts=fingerprints.length?matching+'/'+fingerprints.length+' source fingerprints matched.':'No source fingerprint matches to report.';
              status('Workspace loaded · generation '+generation()+'. '+counts+' Recalculate affected results.'+
                (migrations.length?' Migration: '+migrations.join(', ')+'.':''));
              dialog.close();
            }
          } else if(result.status==='display-recovery-required'){
            record=result.record;
            recoveryRequired('Workspace saved at generation '+generation()+', but display recovery is required.');
            receipt(recovery);
          } else if (result.status === 'conflict') {
            conflict(result.record);
            receipt('Restore not applied. This workspace was updated in another tab.');
          } else {
            const reason=result.status==='cancelled'?restoreReason(restoreError('cancelled')):restoreReason(result.error);
            let unchanged=false;
            try { unchanged=beforeRecord===canonical(await store.read())&&sameWitness(before); } catch {}
            if(!unchanged)recoveryRequired('Workspace recovery required. The previous generation could not be verified.');
            receipt(reason+(unchanged?' Nothing changed.':' Previous workspace could not be verified.'));
          }
        } finally { phase='idle';render(); }
      };
      if(affected.length){
        detail.textContent='Restore will replace or reset the settings listed above. Cancel to keep the current settings.'+
          (migrations.length?' Migration: '+migrations.join(', ')+'.':'');
        const cancel=button('Cancel',close);
        controls.append(cancel,button('Replace workspace',()=>void start()));
        show();
        cancel.focus();
        dialog.addEventListener('close',()=>{if(phase==='preview')phase='idle';},{once:true});
      }else await start();
    } catch(error) {
      if(ownsPhase&&phase==='preview')phase='idle';
      let unchanged=false;
      if(before!==undefined&&beforeRecord!==undefined){
        try{unchanged=beforeRecord===canonical(await store.read())&&sameWitness(before);}catch{}
      }
      receipt('Restore rejected before staging. '+restoreReason(error)+(unchanged?' Nothing changed.':''));
    }
  }

  async function loadFile(file) {
    return restore(async ()=>{
      if(file.size>MAX_FILE)throw restoreError('file-size');
      try{return JSON.parse(await file.text());}
      catch(error){throw restoreError('file-read',error);}
    },{route:'file',name:file.name},$('loadWorkspaceBtn'));
  }

  async function loadNamed(name) {
    return restore(()=>{
      if(!name||!Object.hasOwn(named(),name))throw restoreError('named-missing');
      return named()[name];
    },{route:'named',name},$('loadNamedWorkspaceBtn'));
  }

  function assertPublication(expectedGeneration) {
    if(recovery||superseded||activePhase()||generation()!==expectedGeneration)
      throw Error('Qualified export withheld. Resolve the current workspace status.');
  }

  async function publish(expectedGeneration, issue) {
    await opening;
    assertPublication(expectedGeneration);
    const result=await store.publishIfCurrent(expectedGeneration,()=>{
      assertPublication(expectedGeneration);
      issue();
    });
    if(result.status!=='published'){
      conflict(result.record);
      throw Error('Qualified export withheld. Reload the current workspace generation.');
    }
  }

  async function beginPublication() {
    await opening;
    const ticket=generation();
    await publish(ticket,()=>{});
    publicationStatus.textContent='';
    return ticket;
  }

  function publicationError(error) {
    // The focused conflict heading already carries the complete rejection
    // reason. Avoid announcing the same change through another live region.
    if (!superseded) publicationStatus.textContent=String(error?.message||error);
  }

  opening=Promise.resolve().then(()=>{
    runRestore=core.createRestoreCoordinator({
      store:{ read:()=>store.read(), commit:request=>store.commit(request), reconcile:(...args)=>store.reconcile(...args) },
      async stage({ configuration,signal }){
        const candidate=await stageBrowserWorkspaceSources(configuration.workspace,{signal});
        return { ...candidate,configuration };
      },
      project({ record:committed,staged }){
        setRecord(committed);
        presentation=projectBrowserWorkspace(committed.configuration.workspace,staged).then(()=>null,error=>error);
      },
    });
    return open();
  });
  let runRestore;
  window.HBWorkspaceSession={ loadFile,loadNamed,saveNamed,saveNetwork,named,generation,publish,beginPublication,publicationError,
    inspectStorage,removeNamedCopies,locked:()=>activePhase()||inspectionWithheld,
    currentView:()=>!recovery&&!superseded,inspectionAllowed:()=>!inspectionWithheld,read:async()=>{await opening;return store.read();} };
  window.addEventListener('icm:source-pool-changed',()=>render());
  async function refreshAuthority(hint){
    await opening;
    if(!store||inspectionWithheld)return;
    const notified=Number.isSafeInteger(hint);
    if(!notified){
      if(activePhase())return;
      await writeQueue;
    }
    try{
      const current=await store.read();
      if(current && (notified ? current.generation>=hint : !activePhase()))conflict(current);
    }catch{}
  }
  window.addEventListener('focus',()=>void refreshAuthority());
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')void refreshAuthority();
  });
  revocationChannel?.addEventListener('message',event=>{
    if(Number.isSafeInteger(event.data)&&event.data>generation())void refreshAuthority(event.data);
  });
})();
