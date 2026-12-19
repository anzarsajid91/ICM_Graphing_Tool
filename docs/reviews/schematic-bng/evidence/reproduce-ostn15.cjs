const assert = require('node:assert/strict');
const fs = require('node:fs');
const proj4 = require('./package/dist/proj4.js');
const source = 'HYDRA-ETRS89';
const grid = 'OSTN15_NTv2_OSGBtoETRS';
const target = 'HYDRA-BRITISH-NATIONAL-GRID';
const controls = name => Object.fromEntries(fs.readFileSync(name, 'utf8').trim().split(/\r?\n/).slice(1).map(line => {
  const [point, first, second] = line.split(',');
  return [point, [Number(first), Number(second)]];
}));
const bytes = fs.readFileSync(grid+'.gsb');
proj4.nadgrid(grid, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength));
proj4.defs(source,'+proj=longlat +ellps=GRS80 +no_defs +type=crs');
proj4.defs(target,'+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids='+grid+' +units=m +no_defs +type=crs');
const forwardIn = controls('OSTN15_TestInput_ETRStoOSGB.txt');
const forwardOut = controls('OSTN15_TestOutput_ETRStoOSGB.txt');
const inverseIn = controls('OSTN15_TestInput_OSGBtoETRS.txt');
const inverseOut = controls('OSTN15_TestOutput_OSGBtoETRS.txt');
assert.deepEqual(Object.keys(forwardIn),Object.keys(forwardOut));
assert.deepEqual(Object.keys(inverseIn),Object.keys(inverseOut));
const maxError = {
  forwardMetres: 0, forwardPoint: null, inverseDegrees: 0, inversePoint: null,
};
for(const [point, [latitude,longitude]] of Object.entries(forwardIn)){
  const actual = proj4(source,target,[longitude,latitude]);
  const expected = forwardOut[point];
  const error = Math.hypot(actual[0]-expected[0],actual[1]-expected[1]);
  assert.ok(Number.isFinite(error));
  if(error>maxError.forwardMetres) Object.assign(maxError,{forwardMetres:error,forwardPoint:point});
}
for(const [point,coordinate] of Object.entries(inverseIn)){
  const actual = proj4(target,source,coordinate);
  const [latitude,longitude] = inverseOut[point];
  const error = Math.max(Math.abs(actual[0]-longitude),Math.abs(actual[1]-latitude));
  assert.ok(Number.isFinite(error));
  if(error>maxError.inverseDegrees) Object.assign(maxError,{inverseDegrees:error,inversePoint:point});
}
const invalid=([[53,-2],[170,12],[null,53]]).map(pair=>{
  try { return {pair,result:proj4(source,target,pair)}; }
  catch(error) { return {pair,error:error.message}; }
});
const report={package:proj4.version,reference:'Ordnance Survey OSTN15 NTv2 reference vectors',forwardPoints:Object.keys(forwardIn).length,
inversePoints:Object.keys(inverseIn).length,maxError,invalid};
fs.writeFileSync('results.json', JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
assert.ok(maxError.forwardMetres<=.025,'Forward control tolerance 25 mm');
assert.ok(maxError.inverseDegrees<=3e-7,'Inverse control tolerance 0.0000003 degrees');
