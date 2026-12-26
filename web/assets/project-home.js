/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(() => {
"use strict";
const storeKey="icm-pw-recent-pages-v1";
const toolkitJobs=[
  ["network-geometry","Network geometry","Export nodes, selected links and source geometry for Network Schematic."],
  ["simulation-series","Simulation series","Export exact recorded samples for Network Schematic and Data / time series."],
  ["formula-a-catchments","Formula A catchments","Export selected subcatchment fields for reviewed catchment mapping."],
  ["spill-storage-continuation","Spill, storage and continuation flow","Export storage levels and flows from selected links for engineering review."],
  ["monitoring-results","Monitoring results","Export modelled levels, flows and velocities for survey and verification comparisons."],
  ["detriment-results","Detriment results","Export selected water level, flooding and overflow evidence for detriment review."]
];
const guides=[
  ["survey","fdv-check","Flow survey","Import monitor flow, depth and velocity plus rainfall and gauge associations.",
   "Review each monitor and gauge week, then check continuity in Volume balance.","Record ratings and decisions in Monthly review."],
  ["verification","overview","Model verification","Map observed and modelled series and confirm units and comparison time basis.",
   "Review comparable coverage and agreement, then examine rainfall response in Event Review.","Record a decision for each reviewed scenario."],
  ["network","schematic","Network investigation","Load a saved schematic or native ICM node and link CSVs with confirmed units.",
   "Use Overview or trace connectivity. Open a route long section and review missing geometry.","Save reviewed routes and notes with the network."],
  ["spills","assessment","Spill and storage assessment","Prepare eligible observed or modelled series, thresholds, time basis and any exclusions.",
   "Review physical spill periods and 12/24 counts. Use Storage assessment to screen retained volumes.","Confirm coverage before comparing scenarios."],
  ["detriment","flooding","Detriment assessment","Import comparable baseline and proposed ICM reports and identify the relevant asset IDs.",
   "Review flooding, level, freeboard and spills against their separate criteria.","Inspect the underlying changes before recording a decision."],
  ["hydraulics","capacity","Hydraulic calculations","Prepare pipe geometry, roughness, gradients, pump curve points or confirmed catchment allowances.",
   "Choose Pipe capacity, System curve, Pump duty or Formula A and check its assumptions.","Export the calculation sheet for review."]
];
function node(tag,text){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  return el;
}
function button(label,handler){
  const el=node("button",label);
  el.type="button";el.onclick=handler;return el;
}
function exportToolkit(){
  const panel=node("section");panel.className="panel";panel.id="hbIcmExportToolkit";
  panel.append(node("h2","ICM Export Toolkit"));
  const version=document.querySelector('meta[name="icm-export-toolkit-version"]')?.content;
  if(!/^\d+\.\d+\.\d+$/.test(version||"")) {
    panel.append(node("p","Toolkit downloads are unavailable in this build."));return panel;
  }
  function download(name,extension,label){
    const link=node("a",label),filename=name+"-v"+version+extension;
    link.href="downloads/icm/"+filename+"?v="+encodeURIComponent(buildToken);link.download=filename;return link;
  }
  panel.append(node("p","Scripts v"+version+" for the InfoWorks ICM desktop UI. Syntax and mocked contracts checked. ICM runtime validation pending."));
  const list=node("dl");
  for(const [file,title,description] of toolkitJobs) {
    const name=node("dt");name.append(download(file,".rb","Download "+title+" Ruby script"));
    list.append(name,node("dd",description));
  }
  panel.append(list,download("icm-export-guide",".md","Download the run guide and manual CSV instructions"));
  return panel;
}
function mount(navigate,routes){
  const home=document.getElementById("tab-home");
  const dashboard=node("section"),items=node("div"),recent=node("section"),workflows=node("section");
  dashboard.className="panel";
  dashboard.id="hbProjectDashboard";
  dashboard.setAttribute("aria-labelledby","hbProjectDashboardHeading");
  const heading=node("h2","Project dashboard");heading.id="hbProjectDashboardHeading";
  items.className="hb-project-status";
  const actions=node("ul");actions.className="hb-project-actions";
  const assignments=node("details"),assigned=node("ul");
  assignments.id="hbAppliedSeries";
  assignments.append(node("summary","Applied series"),assigned);
  const assessmentSummary=node("p");assessmentSummary.id="hbAssessmentSummary";assessmentSummary.setAttribute("aria-live","polite");
  dashboard.append(heading,assessmentSummary,actions,items,assignments);
  recent.id="hbRecentWork";recent.className="panel";recent.setAttribute("aria-labelledby","hbRecentHeading");
  const recentHeading=node("h2","Resume work");recentHeading.id="hbRecentHeading";
  const recentList=node("div");
  recent.append(recentHeading,node("p","Recent pages reopen in this tab. Network and event reviews resume only while their evidence is available."),recentList);
  workflows.className="panel";workflows.id="hbGuidedWorkflows";
  workflows.append(node("h2","Guided workflows"));
  for(const [workspace,page,title,requires,output,next] of guides){
    const details=node("details");
    const guide=node("dl");
    for(const [term,text] of [["Prepare",requires],["Review",output],["Next action",next]])
      guide.append(node("dt",term),node("dd",text));
    details.append(node("summary",title),guide,button("Open "+title,()=>navigate(workspace,page,true)));
    workflows.append(details);
  }
  const panels=node("div");panels.className="hb-project-home";
  const old=home.querySelector(".hb-home-workflows");
  const welcome=home.querySelector(".hb-welcome");
  const reportLink=old.querySelector('a[href="#/reports/report-generation"]');
  const reportCard=node("article");
  reportCard.append(reportLink,node("p","Review and export results"));
  panels.append(welcome,dashboard,recent,workflows,exportToolkit());
  old.replaceWith(panels);

  function routeValid(value){
    return value&&typeof value.workspace==="string"&&typeof value.page==="string"&&value.workspace!=="home"&&
      Object.hasOwn(routes,value.workspace)&&Object.hasOwn(routes[value.workspace].pages,value.page);
  }
  let records=[];
  const resumeContexts=new Map();
  const key=route=>route.workspace+"/"+route.page;
  function resumeAdapter(route){
    if(key(route)==="network/schematic")return window.ICMNetworkSchematic?.resumeReview;
    if(key(route)==="graphs/events")return window.__ICM_WORKBENCH__?.resumeVerificationEvent;
    return null;
  }
  try{
    const saved=JSON.parse(sessionStorage.getItem(storeKey)||"[]");
    if(Array.isArray(saved))records=saved.filter(routeValid).slice(0,6).map(({workspace,page})=>({workspace,page}));
  }catch{}
  function persist(){
    try{sessionStorage.setItem(storeKey,JSON.stringify(records));}catch{}
  }
  function renderRecent(){
    recentList.replaceChildren();
    if(!records.length){recentList.append(node("p","Open a workspace to add it here."));return;}
    const list=node("ul");
    for(const route of records){
      const item=node("li"),workspace=routes[route.workspace];
      item.append(button(workspace.label+" · "+workspace.pages[route.page].label,
        ()=>{
          const context=resumeContexts.get(key(route));
          navigate(route.workspace,route.page,true);
          if(context)resumeAdapter(route)?.restore(context);
        }));
      list.append(item);
    }
    const clear=button("Clear recent pages",()=>{
      records=[];resumeContexts.clear();persist();renderRecent();
      recentHeading.tabIndex=-1;recentHeading.focus();
    });
    clear.className="btn quiet";
    list.querySelectorAll("button").forEach((el,index)=>{el.className=index?"btn":"btn primary";});
    recentList.append(list,clear);
  }
  function renderStatus(){
    const wb=window.__ICM_WORKBENCH__,summary=wb.stateSummary(),registry=window.ICMProjectRegistry;
    const monitoredAssets=[...(registry?.assets?.values()||[])].filter(asset=>asset.kind==="flow-monitor");
    const schematic=state.networkSchematicWorkspace;
    const reports=registry?.assessments?.has("verification:comparison")?wb.readVerificationEvidence?.():null;
    const survey=wb.survey;
    const surveyCurrent=Boolean(survey?.batch&&wb.surveyFresh?.("complete"));
    const spillCurrent=Boolean(state.spillSnapshot&&state.spillSnapshot.signature===spillInputSignature());
    const storageCurrent=Boolean(state.storage&&state.storageSignature&&state.storageSignature===storageInputSignature());
    const detrimentViews=["flooding","level","spill"].map(kind=>window.ICMDetriment?.schematicEvidence?.(kind)).filter(Boolean);
    const detrimentCount=detrimentViews.length;
    // Use the same current, scoped engineering qualification as Reports,
    // independently of whichever scenarios/templates are selected there.
    const snapshot=state.comparisonSnapshot;
    const readiness=wb.reportEvidenceQualification?.(
      {include_comparison:true,include_spills_storage:true,include_survey:false},
      {audit:snapshot,results:state.comparisons.filter(entry=>entry.result)}
    )?.readiness||[];
    const classify=(present,fresh,record)=>{
      if(!present)return {state:"not-run",label:"Not run"};
      if(!fresh)return {state:"stale",label:"Stale · recalculate"};
      if(record?.state==="current"){
        const reviewed=record.reason?.match(/Engineer-declared physical basis · ([^.]+)\./)?.[1];
        return {state:"current",label:"Current evidence",reason:reviewed?"Physical basis reviewed "+reviewed:null};
      }
      if(record?.label==="Unreviewed")return {state:"unreviewed",label:"Unreviewed physical basis",reason:record.reason};
      if(record?.state==="partial")return {state:"partial",label:"Partial evidence",reason:record.reason};
      if(record?.state==="blocked"||record?.state==="error")return {state:"partial",label:record.label,reason:record.reason};
      return {state:"partial",label:"Calculated · qualification unavailable"};
    };
    const keyed=key=>readiness.find(row=>row.key===key);
    const verificationStatus=classify(Boolean(snapshot||reports),Boolean(snapshot&&snapshot.signature===comparisonInputSignature()),keyed("comparison"));
    const spillStatus=classify(Boolean(state.spillSnapshot),spillCurrent,keyed("spill"));
    const storageStatus=classify(Boolean(state.storage),storageCurrent,keyed("storage"));
    const monthly=survey?.batch?wb.workflow26?.monthlyReportQualification?.():null;
    const surveyStatus=!survey?.batch?{state:"not-run",label:"Not run"}:!surveyCurrent?{state:"stale",label:"Stale · recalculate"}:
      monthly?.status==="qualified"?{state:"current",label:"Current evidence"}:
      monthly?.status==="draft"?{state:"unreviewed",label:"Unreviewed monthly assessment",reason:monthly.reasons?.[0]}:
      {state:"partial",label:"Calculated · review required",reason:monthly?.reasons?.[0]};
    const detrimentDrafts=detrimentViews.filter(view=>view.qualification?.status!=="QUALIFIED").length;
    const detrimentStatus=!detrimentCount?{state:"not-run",label:"Not run"}:
      detrimentDrafts?{state:"unreviewed",label:detrimentCount+" calculated · "+detrimentDrafts+" draft/unreviewed"}:
      {state:"current",label:detrimentCount+" current scoped assessments"};
    const statuses=[verificationStatus,spillStatus,storageStatus,surveyStatus,detrimentStatus];
    const count=key=>statuses.filter(status=>status.state===key).length;
    assessmentSummary.textContent="Assessment status ("+statuses.length+" assessments) · "+[
      [count("current"),"current"],[count("unreviewed"),"unreviewed"],[count("stale"),"stale"],
      [count("partial"),"partial / blocked"],[count("not-run"),"not run"]
    ].map(([n,label])=>n+" "+label).join(" · ");
    // Keep the visible order and keyboard order together when returning to a project.
    const active=Boolean(summary.files||schematic?.nodes?.length||reports||survey?.batch||state.spillSnapshot||state.storage||detrimentCount);
    if(active&&panels.firstElementChild!==recent)panels.prepend(recent,dashboard);
    if(!active&&panels.firstElementChild!==welcome)panels.prepend(welcome,dashboard);
    const values=[
      ["Imported sources",summary.readyFiles+" ready of "+summary.files,"data","time-series"],
      ["Flow survey",monitoredAssets.length+" monitors · "+surveyStatus.label+(survey?.balance&&wb.surveyFresh?.("balance")?" · Volume balance current":""),"survey","fdv-check",surveyStatus],
      ["Network",schematic?.nodes?.length?schematic.nodes.length+" points · "+schematic.edges.length+" links":"Open schematic to check","network","schematic"],
      ["Verification",verificationStatus.label,"verification","overview",verificationStatus],
      ["Spills",spillStatus.label,"spills","assessment",spillStatus],
      ["Storage",storageStatus.label,"spills","storage",storageStatus],
      ["Detriment",detrimentStatus.label,"detriment","flooding",detrimentStatus]
    ];
    items.replaceChildren();
    for(const [label,value,workspace,page,status] of values){
      const item=node("article");
      const open=button(label,()=>navigate(workspace,page,true));
      open.setAttribute("aria-label","Open workspace for "+label);
      const text=node("p",value);if(status)text.dataset.evidenceState=status.state;
      item.append(open,text);
      if(status?.reason){const reason=node("small",status.reason);item.append(reason);}
      items.append(item);
    }
    items.append(reportCard);
    assigned.replaceChildren();
    const roles=[["Observed",state.mapping.observed],
      ...state.mapping.models.map((key,index)=>["Model "+(index+1),key]),
      ["Rainfall",state.mapping.rain]];
    for(const [role,key] of roles){
      if(!key)continue;
      const mapped=mappingObject(key);
      const entry=node("li");
      entry.append(node("strong",role),node("span",mapped?seriesLabel(mapped.item,mapped.col):"Source unavailable"));
      assigned.append(entry);
    }
    assignments.hidden=!assigned.childElementCount;
    assignments.querySelector("summary").textContent="Applied series · "+(summary.observedMapped?"1":"0")+" observed · "+
      summary.modelCount+" modelled · "+(summary.rainfallMapped?"1":"0")+" rainfall";
    actions.replaceChildren();
    if(summary.readyFiles&&!document.getElementById("pendingAssignmentNotice").hidden){
      const pending=node("li","Series selections are pending. ");
      pending.append(button("Review assignments in Data / time series",()=>{
        navigate("data","time-series",true);
        // Follow the route's saved scroll position with the requested section.
        requestAnimationFrame(()=>{
          const target=document.getElementById("observedSelect");
          target.focus({preventScroll:true});
          target.scrollIntoView({block:"center"});
        });
      }));
      actions.append(pending);
    }
    if(!summary.readyFiles)actions.append(node("li","Import sources to start a data-based assessment."));
    if(summary.readyFiles<summary.files)actions.append(node("li","Review source readiness in Data / time series."));
    if(summary.modelCount&&!summary.observedMapped)actions.append(node("li","Assign an observed series to run model verification."));
    if(reports?.freshness==="stale")actions.append(node("li","Refresh comparison evidence after the input changes."));
    if(survey?.batch&&!surveyCurrent)actions.append(node("li","Rerun the Flow Survey assessment for the current inputs."));
    if(state.spillSnapshot&&!spillCurrent)actions.append(node("li","Recalculate spills for the current inputs."));
    if(state.storage&&!storageCurrent)actions.append(node("li","Recalculate storage for the current inputs."));
    actions.hidden=!actions.childNodes.length;
  }
  for(const event of ["icm:source-pool-changed","icm:assessment-published","icm:comparison-mapping-changed"])
    window.addEventListener(event,()=>{if(!home.hidden)renderStatus();});
  window.addEventListener("icm:assessment-context-restored",()=>resumeContexts.clear());
  window.addEventListener("icm:source-pool-changed",({detail})=>{
    if(detail.reason==="clear")resumeContexts.clear();
  });
  window.addEventListener("icm:route-leaving",({detail})=>{
    if(!routeValid(detail))return;
    const context=resumeAdapter(detail)?.capture();
    if(context)resumeContexts.set(key(detail),context);
    else resumeContexts.delete(key(detail));
  });
  window.addEventListener("icm:route-changed",({detail})=>{
    if(detail.workspace==="home"){renderRecent();renderStatus();return;}
    if(!routeValid(detail))return;
    records=[{workspace:detail.workspace,page:detail.page},...records.filter(route=>
      route.workspace!==detail.workspace||route.page!==detail.page)].slice(0,6);
    const recentKeys=new Set(records.map(key));
    for(const route of resumeContexts.keys())if(!recentKeys.has(route))resumeContexts.delete(route);
    persist();
  });
}
window.HydraProjectHome={mount};
})();
