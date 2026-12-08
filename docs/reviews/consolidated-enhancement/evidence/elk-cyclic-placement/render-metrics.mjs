export function rendered({root, graph, isExport}) {
  const svg=document.querySelector(root);
  const approx=(a,b)=>Math.abs(a-b)<0.005;
  const modelEdges=new Map(graph.edges.map(edge=>[edge.id,edge]));
  const modelNodes=new Map(graph.nodes.map(node=>[node.id,node]));
  const bounding=(item)=>item.getBoundingClientRect().toJSON();
  const center=(item)=>{
    const m=item.getScreenCTM();
    return {x:m.e,y:m.f};
  };
  const parse=(attribute)=>[...(attribute||'').matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map(item=>Number(item[0]));
  const points=(item,attribute)=>{
    const values=parse(item.getAttribute(attribute)),out=[];
    for(let i=0;i<values.length;i+=2){
      const {x,y}=new DOMPoint(values[i],values[i+1]).matrixTransform(item.getScreenCTM());
      out.push({x,y});
    }
    return out;
  };
  const overlap=(a,b,m=0)=>a.left+m<b.right&&a.right-m>b.left&&a.top+m<b.bottom&&a.bottom-m>b.top;
  const lines=(points)=>points.slice(1).map((b,index)=>{
    const a=points[index],left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
    return {a,b,left,right,top,bottom,h:approx(a.y,b.y),v:approx(a.x,b.x),length:Math.hypot(a.x-b.x,a.y-b.y)};
  }).filter(line=>line.length>.005);
  const labelSelector='[data-ns-label], [data-ns-edge-label], [data-ns-reach-count], [data-ns-route-classifications]';
  const canvas=bounding(svg);
  const labels=[...svg.querySelectorAll(labelSelector)].map(label=>{
    const box=bounding(label),font=parseFloat(getComputedStyle(label).fontSize);
    return {id:label.parentElement.dataset.nsNode||label.parentElement.dataset.nsEdge,box,font,text:label.textContent,
      visible:box.width>0&&box.height>0&&getComputedStyle(label).visibility!=='hidden'&&getComputedStyle(label).display!=='none'};
  });
  const measured=labels.filter(label=>label.visible);
  const nodes=[...svg.querySelectorAll('[data-ns-node]')].map(node=>{
    const c=center(node),id=node.dataset.nsNode;
    const footprint=node.querySelector('[data-ns-frame]')||node.querySelector('[data-ns-symbol] circle');
    const matrix=footprint.getScreenCTM();
    const circle=footprint.localName==='circle';
    const rx=Number(circle?footprint.getAttribute('r'):Number(footprint.getAttribute('width'))/2)*Math.abs(matrix.a);
    const ry=Number(circle?footprint.getAttribute('r'):Number(footprint.getAttribute('height'))/2)*Math.abs(matrix.d);
    const box={left:c.x-rx,right:c.x+rx,top:c.y-ry,bottom:c.y+ry,width:rx*2,height:ry*2};
    return {id,model:modelNodes.get(id),c,box};
  });
  const nodeById=new Map(nodes.map(node=>[node.id,node]));
  const edgeGroups=[...svg.querySelectorAll('[data-ns-edge]')];
  const bad={missingPorts:0,misorderedRoutes:0,nonOrthogonalSegments:0,forwardArrowErrors:0,uncertainStyleErrors:0};
  const directions={nominalVisible:0,nominalHidden:0,uncertain:0};
  const allPorts=new Map(nodes.map(node=>[node.id,[]]));
  const expectedContacts=[];
  const geometries=edgeGroups.map(group=>{
    const id=group.dataset.nsEdge,edge=modelEdges.get(id);
    const wire=group.querySelector('[data-ns-wire]');
    const route=points(wire,'d'),spans=lines(route);
    const {from,to,uncertain}=edge;
    const arrow=group.querySelector('[data-ns-direction]');
    const dash=wire.getAttribute('stroke-dasharray');
    if(uncertain){
      directions.uncertain++;
      if(arrow||!dash)bad.uncertainStyleErrors++;
    }else if(arrow){
      directions.nominalVisible++;
      const [tip,a,b]=points(arrow,'points');
      const back={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const main=spans.reduce((best,span)=>best.length>=span.length?best:span);
      if((tip.x-back.x)*(main.b.x-main.a.x)+(tip.y-back.y)*(main.b.y-main.a.y)<0.001)bad.forwardArrowErrors++;
    }else directions.nominalHidden++;
    for(const span of spans)if(!span.h&&!span.v)bad.nonOrthogonalSegments++;
    for(const [owner,opposite,p,q] of [[from,to,route[0],route.at(-1)],[to,from,route.at(-1),route[0]]]){
      const own=nodeById.get(owner),other=nodeById.get(opposite);
      const distance=(position,target)=>Math.hypot(position.x-target.c.x,position.y-target.c.y);
      // Relative distance is used solely as an order check. Port contact is
      // measured separately against the actual frame or manhole ring.
      if(distance(p,other)<distance(p,own)&&distance(q,own)<distance(q,other))bad.misorderedRoutes++;
      const {box,c,model}=own;
      const radius=box.width/2;
      const signed=model.bounds.circle?Math.hypot(p.x-c.x,p.y-c.y)-radius:
        Math.max(Math.abs(p.x-c.x)-box.width/2,Math.abs(p.y-c.y)-box.height/2);
      if(Math.abs(signed)>.08)bad.missingPorts++;
      expectedContacts.push(Math.abs(signed));
      const side=Math.abs(p.x-c.x)/(box.width/2)>=Math.abs(p.y-c.y)/(box.height/2)?(p.x>c.x?'right':'left'):(p.y>c.y?'down':'up');
      allPorts.get(owner).push({p,side,edge:id,target:other.c});
    }
    return {edge,spans};
  });
  const spans=geometries.flatMap(({edge,spans})=>spans.map(span=>({...span,edge})));
  const intersects=(span,box,delta=.4)=>{
    if(span.h)return span.a.y>box.top+delta&&span.a.y<box.bottom-delta&&span.right>box.left+delta&&span.left<box.right-delta;
    if(span.v)return span.a.x>box.left+delta&&span.a.x<box.right-delta&&span.bottom>box.top+delta&&span.top<box.bottom-delta;
    return false;
  };
  const shareNode=(a,b)=>a.from===b.from||a.from===b.to||a.to===b.from||a.to===b.to;
  let crossingOccurrences=0,unrelatedOverlaps=0,connectedOverlaps=0,touchPoints=0;
  const crossingPairs=new Set();
  for(let i=0;i<spans.length;i++)for(let j=i+1;j<spans.length;j++){
    const a=spans[i],b=spans[j];if(a.edge.id===b.edge.id)continue;
    const h=a.h&&b.v?a:a.v&&b.h?b:null,v=h===a?b:h===b?a:null;
    if(h&&v&&!shareNode(a.edge,b.edge)){
      const x=v.a.x,y=h.a.y;
      if(x>h.left+.015&&x<h.right-.015&&y>v.top+.015&&y<v.bottom-.015){
        crossingOccurrences++;crossingPairs.add(JSON.stringify([a.edge.id,b.edge.id].sort()));
      }else if(x>=h.left-.015&&x<=h.right+.015&&y>=v.top-.015&&y<=v.bottom+.015)touchPoints++;
    }
    const sameLane=a.h&&b.h&&approx(a.a.y,b.a.y)&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>.05||
      a.v&&b.v&&approx(a.a.x,b.a.x)&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.05;
    if(sameLane){
      if(shareNode(a.edge,b.edge))connectedOverlaps++;
      else unrelatedOverlaps++;
    }
  }
  const nodeObstructions=spans.reduce((count,span)=>count+nodes.filter(node=>
    node.id!==span.edge.from&&node.id!==span.edge.to&&intersects(span,node.box,.05)).length,0);
  let coincidentPorts=0,portOrderInversions=0;
  for(const group of allPorts.values())for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
    const [a,b]=[group[i],group[j]];
    if(Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y)<.05)coincidentPorts++;
    if(a.side!==b.side)continue;
    const axis=['left','right'].includes(a.side)?'y':'x';
    if((a.p[axis]-b.p[axis])*(a.target[axis]-b.target[axis])<-.1)portOrderInversions++;
  }
  const nodeHits=measured.filter(label=>nodes.some(node=>node.id!==label.id&&overlap(label.box,node.box,.2))).length;
  const labelHits=measured.filter(label=>spans.some(span=>intersects(span,label.box))).length;
  const labelLabelPairs=measured.reduce((count,label,i)=>count+measured.slice(i+1).filter(other=>overlap(label.box,other.box,.6)).length,0);
  const minimumFont=Math.min(...measured.map(label=>label.font));
  const paper={width:Number(svg.getAttribute('width')),height:Number(svg.getAttribute('height'))};
  const symbolMin=Math.min(...nodes.map(node=>node.box.height));
  const clipped=({left,right,top,bottom})=>left<canvas.left-.1||right>canvas.right+.1||top<canvas.top-.1||bottom>canvas.bottom+.1;
  const metadata=isExport?JSON.parse(svg.querySelector('metadata').textContent):null;
  return {
    nodes:nodes.length,links:edgeGroups.length,monitors:svg.querySelectorAll('[data-ns-monitor]').length,
    directions,...bad,coincidentPorts,portOrderInversions,maxPortGap:+Math.max(...expectedContacts).toFixed(3),
    nodeObstructions,crossingOccurrences,crossingPairs:crossingPairs.size,unrelatedOverlaps,connectedOverlaps,touchPoints,
    labels:labels.length,visibleLabels:measured.length,labelHits,nodeHits,labelLabelPairs,
    fitClipped:isExport?null:{symbols:nodes.filter(node=>clipped(node.box)).length,labels:measured.filter(label=>clipped(label.box)).length},
    inNativeReportUnits:isExport?{...paper,minimumFont,estimatedA4FontPx:+(minimumFont*Math.min(1,1000/paper.width,700/paper.height)).toFixed(2)}:null,
    smallestSymbolPx:+symbolMin.toFixed(2),nodeIds:nodes.map(node=>node.id),edgeIds:edgeGroups.map(group=>group.dataset.nsEdge),metadata,
    classificationNotes:[...svg.querySelectorAll('[data-ns-publication-classifications]')].map(text=>text.textContent)
  };
}
