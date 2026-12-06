import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../../../../web/assets/network-schematic-core.js';
import '../../../../web/assets/network-review-core.js';
import '../../../../web/assets/network-diagram-core.js';

const {ICMNetworkCore: core, ICMNetworkDiagram: diagram} = globalThis;
const modes = ['simplified', 'engineering', 'strategic', 'system'];
function reachable(edges, start) {
  const next = new Map();
  for (const {from, to, direction} of edges) {
    if (direction === 'unknown') continue;
    if (!next.has(from)) next.set(from, []);
    next.get(from).push(to);
  }
  const seen = new Set([start]);
  const queue = [start];
  for (const node of queue) {
    for (const child of next.get(node) || []) {
      if (seen.has(child)) continue;
      seen.add(child);
      queue.push(child);
    }
  }
  return seen;
}

let seed = 4629301;
function sample(limit) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(seed / 2 ** 32 * limit);
}
function fixture() {
  const net = core.empty();
  net.nodes = Array.from({length: 30}, (_, index) => ({
    id: 'n' + index, name: 'n' + index, type: ['cso', 'tank', 'outfall'][index] || 'manhole',
    x: index * 3, y: index % 4, bindings: [],
  }));
  const connect = (from, to, direction = 'nominal') => {
    net.edges.push({id: 'e' + net.edges.length, from: 'n' + from, to: 'n' + to, direction});
  };
  for (let start of [0, 13]) {
    for (let index = start; index < start + 10; index++) {
      connect(index, index + 1, sample(8) === 0 ? 'unknown' : 'nominal');
    }
    for (let extra = 0; extra < 12; extra++) {
      const a = sample(11), b = sample(11);
      if (a !== b) connect(start + a, start + b);
    }
  }
  for (const [from, to] of [[24, 25], [25, 26], [26, 3], [27, 3], [3, 2]]) connect(from, to);
  net.overviewPins = [{kind: 'node', id: 'n18'}, {kind: 'edge', id: 'e4'}];
  return net;
}
const totals = {fixtures: 0, projections: 0, retainedPairs: 0, orderedLinks: 0, feederLinks: 0};
function check(source) {
  totals.fixtures++;
  const original = structuredClone(source);
  const indexed = new Map(source.edges.map(edge => [edge.id, edge]));
  for (const mode of modes) {
    const result = diagram.project(source, mode);
    totals.projections++;
    const owned = [...result.edges, ...result.groups].flatMap(item => item.sourceEdges).sort();
    assert.deepEqual(owned, [...indexed.keys()].sort());
    for (const reach of result.edges) {
      reach.sourceEdges.forEach((id, i) => {
        const edge = indexed.get(id);
        assert.deepEqual([edge.from, edge.to], reach.sourceNodes.slice(i, i + 2));
        if (edge.direction === 'unknown') assert.equal(reach.direction, 'unknown');
        totals.orderedLinks++;
      });
    }
    for (const group of result.groups) {
      const links = group.sourceEdges.map(id => indexed.get(id));
      for (const node of group.sourceNodes) {
        assert.ok(reachable(links, node).has(group.outlet || group.id));
      }
      totals.feederLinks += links.length;
    }
    for (const {id} of result.nodes) {
      const before = reachable(source.edges, id);
      const after = reachable(result.edges, id);
      for (const {id: target} of result.nodes) {
        assert.equal(after.has(target), before.has(target), `${mode} ${id} → ${target}`);
        totals.retainedPairs++;
      }
    }
  }
  assert.deepEqual(source, original);
}
const reference = new URL('../../v3.0.1/evidence/branched-network.csv', import.meta.url);
check(core.importNativeContext([{name: 'reference.csv', text: readFileSync(reference, 'utf8')}]).network);
for (let index = 0; index < 64; index++) check(fixture());
console.log(JSON.stringify(totals, null, 2));
