/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
'use strict';

const gridName = 'OSTN15_NTv2_OSGBtoETRS';
const gridSize = 15240384;
const gridDigest = 'bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2';
const gridUrl = '../vendor/ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz';
let conversion;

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
  const bng = '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids=' + gridName + ' +units=m +no_defs +type=crs';
  const etrs89 = '+proj=longlat +ellps=GRS80 +no_defs +type=crs';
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
  try {
    conversion ??= initialize();
    const operation = await conversion;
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
