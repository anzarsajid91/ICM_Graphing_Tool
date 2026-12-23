/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
'use strict';

const gridName = 'OSTN15_NTv2_OSGBtoETRS';
const gridSize = 15240384;
const gridDigest = 'bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2';
const gridUrl = '../vendor/ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz';
let conversion;
const bng = '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids=' + gridName + ' +units=m +no_defs +type=crs';
const etrs89 = '+proj=longlat +ellps=GRS80 +no_defs +type=crs';
const definitions = Object.freeze({
  '27700': bng,
  '4258': etrs89,
  '25829': '+proj=utm +zone=29 +ellps=GRS80 +units=m +no_defs +type=crs',
  '25830': '+proj=utm +zone=30 +ellps=GRS80 +units=m +no_defs +type=crs',
  '25831': '+proj=utm +zone=31 +ellps=GRS80 +units=m +no_defs +type=crs'
});
const zones = Object.freeze({'25829':[-12,-6], '25830':[-6,0], '25831':[0,6]});
const transforms = new Map();
function transform(source,target){
  const key=source+'>'+target;
  if(!transforms.has(key))transforms.set(key,proj4(definitions[source],definitions[target]));
  return transforms.get(key);
}
function supportedGeographic(pair, crs) {
  // Deliberately restricted to the UK/nearby area; this is not a worldwide converter.
  const [longitude,latitude]=pair;
  if (!Number.isFinite(longitude)||!Number.isFinite(latitude)||
      longitude < -12 || longitude > 6 || latitude < 49 || latitude > 62) return false;
  const zone=zones[crs];
  return !zone || (longitude >= zone[0]-1e-9 && longitude <= zone[1]+1e-9);
}
function transformPair(pair, source, target) {
  if (!pair.every(Number.isFinite)) throw new RangeError('Invalid coordinate.');
  const geo=source==='4258'?pair:transform(source,'4258').forward(pair);
  if (!supportedGeographic(geo,source)||!supportedGeographic(geo,target)) throw new RangeError('Outside supported UK area or UTM zone.');
  const result=target==='4258'?geo:transform('4258',target).forward(geo);
  if (!result.every(Number.isFinite)) throw new RangeError('Outside supported grid.');
  return result;
}

async function initialize() {
  importScripts('../vendor/proj4js-2.23.0/proj4.js');
  // This worker is isolated. The library's grid-miss diagnostic logs the input coordinates.
  console.log=()=>{};
  const response = await fetch(gridUrl, {mode:'same-origin', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error'});
  if (!response.ok || !response.body) throw new Error('The coordinate grid is unavailable.');
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader();
  const buffer = new Uint8Array(gridSize);
  let offset = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (offset + value.length > gridSize) throw new Error('Invalid coordinate grid size.');
      buffer.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), byte => byte.toString(16).padStart(2,'0')).join('');
  if (offset !== gridSize || digest !== gridDigest) throw new Error('The coordinate grid could not be verified.');

  proj4.nadgrid(gridName, buffer.buffer);
  return proj4(bng, etrs89);
}

addEventListener('message', async (event) => {
  // Only the dedicated worker's owner may supply coordinates. Dedicated worker
  // messages normally have an empty origin and no source or transferred ports.
  if (typeof DedicatedWorkerGlobalScope === 'undefined' ||
      !(self instanceof DedicatedWorkerGlobalScope) ||
      !(event instanceof MessageEvent) || !event.isTrusted ||
      (event.origin !== '' && event.origin !== self.location.origin) ||
      event.source !== null || event.ports.length !== 0) return;
  const points = event.data?.points;
  if (!(points instanceof Float64Array) || points.length < 2 || points.length > 12000 || points.length % 2) {
    postMessage({error:'Invalid coordinate batch.'});
    return;
  }
  const source=event.data.source, target=event.data.target;
  const multi=source!==undefined || target!==undefined;
  if (multi && (typeof source!=='string'||typeof target!=='string'||!Object.hasOwn(definitions,source)||!Object.hasOwn(definitions,target)||source===target)) {
    postMessage({error:'Select two different supported coordinate systems.'});
    return;
  }
  try {
    conversion ??= initialize();
    const operation = await conversion;
    if(multi){
      const errors=[];
      for(let index=0;index<points.length;index+=2){
        try {
          const result=transformPair([points[index],points[index+1]],source,target);
          points[index]=result[0];points[index+1]=result[1];
          errors.push(null);
        } catch {
          points[index]=NaN;points[index+1]=NaN;
          errors.push('Invalid coordinate or outside supported grid/zone.');
        }
      }
      postMessage({points,errors},[points.buffer]);
      return;
    }
    for (let index = 0; index < points.length; index += 2) {
      const x = points[index], y = points[index+1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Invalid source coordinate.');
      let coordinate;
      try{
        coordinate=operation.forward([x,y]);
      }catch{
        throw new RangeError('Outside supported grid.');
      }
      const [longitude,latitude]=coordinate;
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) throw new RangeError('One or more coordinates are outside the supported OSTN15 grid.');
      points[index] = longitude;
      points[index+1] = latitude;
    }
    postMessage({points}, [points.buffer]);
  } catch (error) {
    postMessage({error:error instanceof RangeError ? 'One or more points fall outside the supported grid for British National Grid. Check the source CRS and verify that the points are covered by OSTN15.' :
      'Coordinate conversion is unavailable. Check the application connection and try again.'});
  }
});
