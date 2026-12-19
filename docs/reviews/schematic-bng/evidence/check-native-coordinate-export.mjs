import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import '../../../../web/assets/network-schematic-core.js';

const directory = process.argv[2];
assert.ok(directory, 'Pass the directory with the verified OS and Proj4js fixtures');
const libraryFile = resolve(directory, 'package/dist/proj4.js');
const gridName = 'OSTN15_NTv2_OSGBtoETRS';
const grid = readFileSync(resolve(directory, gridName + '.gsb'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256(readFileSync(libraryFile)), '3c800c9082229fe58fef68ed458b720ec81d9e9a398e71908275aeaecd76b437');
assert.equal(sha256(grid), 'bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2');
const {default: proj4} = await import(libraryFile);
proj4.nadgrid(gridName, grid.buffer.slice(grid.byteOffset, grid.byteOffset + grid.byteLength));
proj4.defs('ETRS89', '+proj=longlat +ellps=GRS80 +no_defs +type=crs');
proj4.defs('BNG', '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids='+gridName+' +units=m +no_defs +type=crs');

function field(source, key) {
  return source?.fields?.find(item => item.name.toLowerCase() === key)?.value;
}
function derivedReport(network, declaredCrs) {
  if (declaredCrs !== 'EPSG:27700') throw new Error('Confirm the imported British National Grid CRS');
  function transform(x, y) {
    const coordinates = [x, y].map(value => {
      const token = String(value ?? '').trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) throw new Error('Invalid source coordinate');
      const number = Number(token);
      if (!Number.isFinite(number)) throw new Error('Invalid source coordinate');
      return number;
    });
    const [longitude, latitude] = proj4('BNG', 'ETRS89', coordinates);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) throw new Error('Outside supported grid');
    return {source: {easting: coordinates[0], northing: coordinates[1]}, derived: {longitude, latitude}};
  }
  const nodes = network.nodes.filter(node => node.sourceAttributes?.table === 'hw_node').map(node => ({
    id: node.id,
    point: transform(field(node.sourceAttributes, 'x'), field(node.sourceAttributes, 'y')),
  }));
  if (!nodes.length) throw new Error('Original native coordinates are unavailable');
  const included = new Set(nodes.map(node => node.id));
  const links = network.edges.filter(edge => edge.icm?.table && edge.sourceAttributes?.table === edge.icm.table && included.has(edge.from) && included.has(edge.to)).map(edge => {
    const coordinates = field(edge.sourceAttributes, 'point_array');
    const packed = coordinates && /^\{([^{}]+)\}$/.exec(coordinates.trim());
    const values = packed ? packed[1].split(',') : [];
    if (coordinates && (!packed || values.length < 4 || values.length % 2)) throw new Error('Invalid original link geometry');
    const vertices = [];
    for (let index = 0; index < values.length; index += 2) vertices.push(transform(values[index], values[index + 1]));
    return {id: edge.id, from: edge.from, to: edge.to, sourceVertices: vertices};
  });
  return {
    format: 'Hydra Bench derived coordinate evidence prototype',
    sourceCrs: declaredCrs,
    derivedCrs: 'EPSG:4258',
    operation: 'OSTN15',
    sourceUnits: 'metres',
    derivedUnits: 'decimal degrees',
    nodes,
    links,
  };
}

const input = readFileSync(resolve(directory, 'OSTN15_TestInput_OSGBtoETRS.txt'), 'utf8').trim().split(/\r?\n/)[1];
const expected = readFileSync(resolve(directory, 'OSTN15_TestOutput_OSGBtoETRS.txt'), 'utf8').trim().split(/\r?\n/)[1];
const [id, easting, northing] = input.split(',');
const [expectedId, latitude, longitude] = expected.split(',');
assert.equal(id, expectedId);
const vertices = Array.from({length: 37}, (_, index) => `${Number(easting) + index},${northing}`);
const csv = [
  '**** hw_node',
  'node_id,node_type,x,y,ground_level',
  `A,Manhole,${easting},${northing},82.5`,
  `B,Outfall,${Number(easting) + 36},${northing},80`,
  '**** hw_conduit',
  'us_node_id,ds_node_id,link_suffix,shape,conduit_length,point_array',
  `A,B,1,CIRC,42,"{${vertices.join(',')}}"`,
].join('\n');
const {network, warnings} = ICMNetworkCore.importNativeContext([{name:'synthetic-grid.csv', text:csv}]);
const original = structuredClone(network);
assert.ok(warnings.some(message => message.includes('32 intermediate vertices')));
assert.equal(network.nodes[0].y, -Number(northing));
assert.throws(() => derivedReport(network, 'model-local'), /Confirm/);
assert.throws(() => derivedReport(network, 'EPSG:4326'), /Confirm/);
const raw = derivedReport(network, 'EPSG:27700');
const data = JSON.parse(JSON.stringify(raw));
const point = data.nodes[0].point;
assert.deepEqual(point.source, {easting:Number(easting), northing:Number(northing)});
assert.ok(Math.abs(point.derived.longitude - Number(longitude)) < 3e-7);
assert.ok(Math.abs(point.derived.latitude - Number(latitude)) < 3e-7);
assert.equal(data.links[0].sourceVertices.length, 37);
assert.deepEqual(data.links[0].sourceVertices[0], point);
assert.deepEqual(data.links[0].sourceVertices.at(-1), data.nodes[1].point);
const damaged = structuredClone(network);
damaged.edges[0].sourceAttributes.fields.find(item => item.name === 'point_array').value = '{1,2,3}';
assert.throws(() => derivedReport(damaged, 'EPSG:27700'), /Invalid original link geometry/);
assert.throws(() => derivedReport(ICMNetworkCore.empty(), 'EPSG:27700'), /unavailable/);
assert.equal(network.edges[0].icm.conduit_length, 42);
assert.equal(network.nodes[0].icm.groundLevelM, 82.5);
assert.deepEqual(network, original);
console.log(JSON.stringify({verifiedControl:id, sourceCrs:data.sourceCrs, derivedCrs:data.derivedCrs, originalVerticesRecovered:37, sourceNetworkUnchanged:true},null,2));
