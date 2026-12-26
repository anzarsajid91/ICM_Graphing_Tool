import assert from 'node:assert/strict';
import '../assets/workspace-restore-core.js';
import '../assets/network-schematic-core.js';

const { validateCandidate, readRainManual, copyConfiguration, createGenerationStore } = globalThis.HBWorkspaceRestore;
const hash = 'a'.repeat(64);
const valid = {
  schema_version: 3,
  mapping: { observed: { sha256: hash, column: 'Value' }, models: [], rain: null },
  analysis: { max_gap_seconds: 900, observed_threshold: 0, analysis_start: '2026-01-01T00:00',
    analysis_end: '2026-01-01T01:00' },
  rain_events: { criteria_mode: 'wapug', manual: { rainMinIntensity: 0, rainDryGap: '15', rainTotalDepth: '' } },
  exclusions: [{ start: '2026-01-01T00:00', end: '2026-01-01T00:10', scope: 'global' }],
  series_quantity_overrides: [],
};
const original = JSON.stringify(valid);
const candidate = validateCandidate(valid);
assert.equal(JSON.stringify(valid), original);
assert.deepEqual(candidate.workspace.rain_events.manual, { rainMinIntensity: '0', rainTotalDepth: '', rainDryGap: '15' });
assert.equal(candidate.workspace.analysis.observed_threshold, 0);
assert.ok(!Object.hasOwn(candidate.workspace, 'survey'));
assert.deepEqual(candidate.workspace.series_quantity_overrides, []);
console.log('PASS schema valid zero, explicit empty, absent section and input immutability');

const legacy = validateCandidate({ schema_version: 1, mappings: { models: [] },
  source_references: { first: { name: 'legacy' } }, time_basis_confirmed: true });
assert.equal(legacy.sourceVersion, 1);
assert.equal(legacy.workspace.schema_version, 3);
assert.deepEqual(legacy.migrations, ['Schema 1 to 3', 'Legacy mapping alias', 'Legacy source-reference map']);
assert.deepEqual(legacy.workspace.source_references, [{ name: 'legacy' }]);
assert.ok(!Object.hasOwn(legacy.workspace, 'time_basis_confirmed'));
console.log('PASS legacy migration receipt preserves unresolved legacy reference');

const badInputs = [
  [{ ...valid, exclusions: { one: valid.exclusions[0] } }, 'workspace.exclusions'],
  [{ ...valid, mapping: { models: {} } }, 'mapping.models'],
  [{ ...valid, rain_events: { manual: { gapInput: 1800 } } }, 'rain_events.manual.gapInput'],
  [{ ...valid, rain_events: { manual: { obsThreshold: 8 } } }, 'rain_events.manual.obsThreshold'],
  [{ ...valid, analysis: { analysis_start: '2026-01-01T00:00Z' } }, 'analysis.analysis_start'],
  [{ ...valid, analysis: { analysis_start: '2026-02-30T00:00' } }, 'analysis.analysis_start'],
  [{ ...valid, analysis: { analysis_start: '2026-01-01T01:00', analysis_end: '2026-01-01T00:00' } }, 'analysis'],
  [{ ...valid, detriment: { flooding: { a: null } } }, 'detriment.flooding.a'],
  [{ ...valid, survey: { review_ledger: {} } }, 'survey.review_ledger'],
  [{ ...valid, network_schematic: { schema: 2, nodes: [], edges: [] } }, 'network_schematic'],
  [{ ...valid, series_quantity_overrides: [{ series: valid.mapping.observed, quantity: 'not-a-quantity' }] }, 'series_quantity_overrides[0]'],
];
for (const [value, path] of badInputs)
  assert.throws(() => validateCandidate(value), error => error.code === 'invalid-config' && error.path === path, path);
for (const value of [-1, 'raw', true, null, '1e309'])
  assert.throws(() => readRainManual({ rainDryGap: value }), error => error.path === 'rain_events.manual.rainDryGap');
console.log('PASS malformed nested mapping, bounds, exclusion, rain, interpretation, wrapper and network inputs reject');

assert.throws(() => copyConfiguration({ bytes: new Blob(['synthetic']) }), /without source bytes/);
assert.throws(() => copyConfiguration({ bytes: new Uint8Array([42]) }), /without source bytes/);
let getterCalled = false;
assert.throws(() => copyConfiguration({ get malicious() { getterCalled = true; return 1; } }), /JSON values/);
assert.equal(getterCalled, false);
assert.throws(() => createGenerationStore({ indexedDB: null }), err => err.code === 'storage-unavailable');
const specialName = copyConfiguration(JSON.parse('{"__proto__":{"name":"literal"}}'));
assert.ok(Object.hasOwn(specialName, '__proto__'));
assert.equal(Object.getPrototypeOf(specialName), Object.prototype);
console.log('PASS configuration shape excludes raw bytes and accessors, preserves literal keys, and rejects unavailable storage');

const { createRestoreCoordinator } = globalThis.HBWorkspaceRestore;
const starting = { generation: 2, attempt: 'prior' };
const newer = { generation: 4, attempt: 'newer-tab' };
let discarded = 0, projected = 0, wrote = 0;
const worker = { terminate: () => discarded++ };
const reportStale = createRestoreCoordinator({
  store: {
    read: async () => starting,
    commit: async () => { wrote++; throw Error('lost acknowledgment'); },
    reconcile: async () => ({ status: 'conflict', record: newer }),
  },
  stage: async () => ({ configuration: {}, engine: worker }),
  project: () => projected++,
});
assert.deepEqual(await reportStale({ expectedGeneration: 2, configuration: {} }),
  { status: 'conflict', record: newer });
assert.deepEqual({ discarded, projected, wrote }, { discarded: 1, projected: 0, wrote: 1 });

const midStage = new AbortController();
const cancel = createRestoreCoordinator({
  store: { read: async () => starting, commit: async () => { wrote++; } },
  stage: async () => { midStage.abort(); return { configuration: {}, engine: worker }; },
  project: () => projected++,
});
assert.deepEqual(await cancel({ expectedGeneration: 2, configuration: {}, signal: midStage.signal }),
  { status: 'cancelled' });
assert.deepEqual({ discarded, projected, wrote }, { discarded: 2, projected: 0, wrote: 1 });
console.log('PASS late acknowledgment cannot roll back a newer generation, and a cancelled stage never commits');
