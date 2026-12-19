import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

assert.ok(process.env.HB_ELK_BUNDLE,'Set the pinned ELK bundle path');
const {default: Elk}=await import(pathToFileURL(resolve(process.env.HB_ELK_BUNDLE)).href);

const elk=new Elk({algorithms:['layered']});
const nominal=(edge)=>!edge.uncertain;
const close=(a,b)=>Math.abs(a-b)<1e-6;
const round=value=>Math.round(value*1e5)/1e5;
export function synthetic(count,kind){
  const rows=['**** hw_node','node_id,node_type,x,y'];
  const pairs=[];
  for(let i=0;i<count;i++){
    rows.push(['N'+i,i===0?'Outfall':i===8?'Pumping Station':'Manhole',i%12*80,Math.floor(i/12)*50].join(','));
    if(i)pairs.push([i,Math.floor((i-1)/2),'']);
  }
  if(kind==='cyclic'){
    for(let i=12;i<count;i+=12)pairs.push([Math.floor((i-1)/2),i,'']);
    pairs.push([12,5,'Unconfirmed']);
  }
  if(kind==='dense')for(let i=3;i<count;i++)for(let distance=2;distance<=6;distance+=2)
    if(i>=distance)pairs.push([i,i-distance,'']);
  rows.push('**** hw_conduit','us_node_id,ds_node_id,link_suffix,flow_direction');
  for(const [index,[a,b,confidence]] of pairs.entries())rows.push(['N'+a,'N'+b,index+1,confidence].join(','));
  return rows.join('\n')+'\n';
}

export async function candidate(spec,policy,execute=input=>elk.layout(input)){
  const nodeToHandle=new Map(spec.nodes.map((node,index)=>[node.id,'n'+index]));
  const handlesToNode=new Map(spec.nodes.map((node,index)=>['n'+index,node]));
  const links=spec.edges.filter(nominal);
  const incidence=new Map(spec.nodes.map(node=>[node.id,[]]));
  for(const [index,edge] of links.entries()){
    incidence.get(edge.from).push({id:'o'+index,side:'EAST'});
    incidence.get(edge.to).push({id:'i'+index,side:'WEST'});
  }
  const explicit=policy!=='padded';
  const options={
    'elk.algorithm':'layered','elk.direction':'RIGHT','elk.edgeRouting':'ORTHOGONAL',
    'elk.randomSeed':'1',
    ...(explicit?{'elk.layered.spacing.nodeNodeBetweenLayers':'92','elk.spacing.nodeNode':'47',
      'elk.layered.spacing.edgeNodeBetweenLayers':'15','elk.layered.spacing.edgeEdgeBetweenLayers':'9',
      'elk.spacing.edgeNode':'15','elk.spacing.edgeEdge':'9'}:{})
  };
  const input={
    id:'root',layoutOptions:options,
    children:spec.nodes.map(node=>{
      const {x,y}=node.bounds;
      const base={id:nodeToHandle.get(node.id),width:2*x+(explicit?0:12),height:2*y+(explicit?0:34)};
      if(explicit){
        base.layoutOptions={'elk.portConstraints':'FIXED_SIDE'};
        base.ports=incidence.get(node.id).map(({id,side})=>({id,width:0,height:0,layoutOptions:{'elk.port.side':side}}));
      }
      return base;
    }),
    edges:links.map((edge,index)=>({
      id:'e'+index,sources:[explicit?'o'+index:nodeToHandle.get(edge.from)],
      targets:[explicit?'i'+index:nodeToHandle.get(edge.to)]
    }))
  };
  const started=performance.now();
  const result=await execute(structuredClone(input));
  const elapsed=performance.now()-started;
  assert.equal(new Set(result.children.map(node=>node.id)).size,spec.nodes.length);
  assert.equal(new Set(result.edges.map(edge=>edge.id)).size,links.length);
  const outputNodes=new Map(result.children.map(node=>[node.id,node]));
  const positions=result.children.map(node=>{
    const original=handlesToNode.get(node.id);
    assert(original);
    return [original.id,{x:round(node.x+node.width/2),y:round(node.y+node.height/2+(explicit?0:11))}];
  });
  const positionById=new Map(positions);
  function snapCircle(point,other,nodeId){
    const specNode=handlesToNode.get(nodeToHandle.get(nodeId));
    const center=positionById.get(nodeId),radius=specNode.bounds.x;
    if(!specNode.bounds.circle)return;
    const axis=close(point.y,other.y)?'x':'y',offsetAxis=axis==='x'?'y':'x';
    const offset=point[offsetAxis]-center[offsetAxis];
    assert.ok(Math.abs(offset)<=radius+1e-6);
    point[axis]=round(center[axis]+Math.sign(point[axis]-center[axis])*Math.sqrt(Math.max(0,radius**2-offset**2)));
  }
  const routes=result.edges.map(edge=>{
    const index=Number(edge.id.slice(1));
    const original=links[index];
    assert.deepEqual(edge.sources,input.edges[index].sources);
    assert.deepEqual(edge.targets,input.edges[index].targets);
    assert.equal(edge.sections.length,1);
    const {startPoint,bendPoints=[],endPoint}=edge.sections[0];
    const points=[startPoint,...bendPoints,endPoint].map(({x,y})=>({x:round(x),y:round(y)}));
    for(const pt of points)assert.ok(Number.isFinite(pt.x)&&Number.isFinite(pt.y));
    if(explicit){
      for(const [index,endpoint,id] of [[0,points[0],original.from],[-1,points.at(-1),original.to]]){
        const handle=(index===0?'o':'i')+edge.id.slice(1);
        const node=outputNodes.get(nodeToHandle.get(id));
        const port=node.ports.find(port=>port.id===handle);
        assert(port);
        assert.ok(close(round(node.x+port.x),endpoint.x)&&close(round(node.y+port.y),endpoint.y),
          JSON.stringify({id,index,port,endpoint,nodeX:node.x,nodeY:node.y}));
      }
      snapCircle(points[0],points[1],original.from);
      snapCircle(points.at(-1),points.at(-2),original.to);
    }
    for(const [index,pt] of points.slice(1).entries())assert.ok(close(pt.x,points[index].x)||close(pt.y,points[index].y));
    return [original.id,points];
  });
  return {positions,routes,elapsed:Math.round(elapsed*10)/10,handles:{nodes:input.children.length,nominalEdges:input.edges.length}};
}
