const {readFileSync} = require('node:fs');
const {performance} = require('node:perf_hooks');
const proj4 = require('./package/dist/proj4.js');
const bytes = readFileSync('OSTN15_NTv2_OSGBtoETRS.gsb');
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength);
const before = process.memoryUsage();
const start = performance.now();
const grid = proj4.nadgrid('OSTN15', buffer);
const ms = performance.now()-start;
const beforeCollection = process.memoryUsage();
global.gc();
const after = process.memoryUsage();
console.log(JSON.stringify({
  node:process.version,gridNodes:grid.subgrids.reduce((a,b)=>a+b.count,0),
  parseMs:ms,heapDeltaBeforeCollection:beforeCollection.heapUsed-before.heapUsed,
  heapDeltaAfterCollection:after.heapUsed-before.heapUsed,
  residentDeltaBeforeCollection:beforeCollection.rss-before.rss,
},null,2));
