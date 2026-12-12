// SPDX-License-Identifier: AGPL-3.0-only
import {identify,origin} from './contract.mjs';

// Two exact controls only. Walking against a source link changes the drawing
// order, never the direction convention of the engine or its signed results.
export async function inspectEps(bytes){
  const model=await identify(bytes);
  const rows=new TextDecoder().decode(bytes).split('[PIPES]')[1].split('[')[0].trim().split(/\r?\n/);
  let current='R';
  const pipes=model.assets.filter(a=>a.kind==='link').map(asset=>{
    const row=rows.find(line=>line.split(/\s+/)[0]===asset.id);
    const [,from,to,length,diameter]=row.split(/\s+/);
    if(asset.from!==from||asset.to!==to||![from,to].includes(current))throw Error('Route mismatch');
    const start=current;
    current=from===start?to:from;
    return {id:asset.id,from:start,to:current,sourceFrom:from,sourceTo:to,
      icm:{shape:'CIRC',conduit_length:Number(length),conduit_width:Number(diameter),conduit_height:Number(diameter)}};
  });
  return {...model,eps:true,first:origin,step:3600000,routes:[{destination:current,pipes}]};
}
