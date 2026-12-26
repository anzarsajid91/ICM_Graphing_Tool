import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { browserLaunchOptions, browserContextOptions } from './browser-environment.mjs';
import { installPrivacyGuard } from './privacy-network.mjs';

const base = process.env.ICM_BASE_URL;
const dest = process.env.ICM_EVIDENCE_DIR;
const browser = await chromium.launch(browserLaunchOptions());
const results = {};
try {
  const context = await browser.newContext(browserContextOptions());
  const guard = installPrivacyGuard(context, base, { canaries: ['SYNTHETIC-R1-CHECKPOINT'] });
  const first = await context.newPage(), second = await context.newPage();
  const pageErrors = [];
  for (const page of [first, second]) {
    page.on('pageerror', error => pageErrors.push(error.message));
    await guard.navigate(page, base);
    await page.addScriptTag({ url: new URL('assets/workspace-restore-core.js', base).href });
    await page.evaluate(() => { window.r1Store = HBWorkspaceRestore.createGenerationStore({ name: 'r1-foundation-test' }); });
  }

  const raceCommit = page => page.evaluate(({ name, threshold }) => window.r1Store.commit({
    expectedGeneration: 0, attempt: name,
    configuration: { workspace: { analysis: { observed_threshold: threshold } }, named: {},
      scope: { route: 'file', sections: ['analysis'] }, fingerprints: [] },
  }), page === first ? { name: 'tab-a', threshold: 2 } : { name: 'tab-b', threshold: 3 });
  const race = await Promise.all([raceCommit(first), raceCommit(second)]);
  assert.deepEqual(race.map(result => result.status).sort(), ['committed', 'conflict']);
  assert.equal(race[0].record.generation, 1);
  assert.deepEqual(race[0].record, race[1].record);
  assert.deepEqual(await second.evaluate(() => window.r1Store.read()), race[0].record);
  results.twoTabCAS = race.map(result => ({ status: result.status, record: result.record }));
  console.log('PASS IndexedDB two tabs, same expected generation, one durable writer');

  results.abortedWrite = await first.evaluate(async () => {
    const prior = await window.r1Store.read();
    const original = IDBObjectStore.prototype.put;
    let putReached = false, code;
    IDBObjectStore.prototype.put = function (...args) {
      const request = original.apply(this, args);
      request.addEventListener('success', () => { putReached = true; this.transaction.abort(); });
      return request;
    };
    try {
      await window.r1Store.commit({ expectedGeneration: 1, attempt: 'abort-at-put', configuration: prior.configuration });
    } catch (error) { code = error.code; }
    finally { IDBObjectStore.prototype.put = original; }
    return { putReached, code, exact: JSON.stringify(prior) === JSON.stringify(await window.r1Store.read()) };
  });
  assert.deepEqual(results.abortedWrite, { putReached: true, code: 'storage-aborted', exact: true });
  console.log('PASS transaction aborted after actual IndexedDB put success; prior record byte-identical');

  results.legacy = await first.evaluate(async () => {
    const core = HBWorkspaceRestore;
    const key = 'icm-workbench-named';
    const old = JSON.stringify({ Sample: { schema_version: 1, mappings: { models: [] } } });
    const input = new Map([[key, old]]);
    const storage = { getItem: name => input.get(name) ?? null };
    const legacyStore = core.createGenerationStore({ name: 'r1-foundation-test-legacy' });
    const migrated = await core.migrateLegacyStorage({ store: legacyStore, storage });
    const originalRetained = input.get(key) === old;
    input.set(key, '{"New":{"schema_version":3}}');
    const existing = await core.migrateLegacyStorage({ store: legacyStore, storage });
    const corruptStore = core.createGenerationStore({ name: 'r1-foundation-test-corrupt' });
    input.set(key, '{"synthetic invalid":');
    let corruptCode;
    try { await core.migrateLegacyStorage({ store: corruptStore, storage }); }
    catch (error) { corruptCode = error.code; }
    return { migrated: migrated.status, transformations: migrated.record.configuration.scope.migrated[0].transformations,
      existing: existing.status, oldAuthoritative: JSON.stringify(existing.record) === JSON.stringify(migrated.record),
      corruptCode, corruptUnchanged: input.get(key) === '{"synthetic invalid":', corruptPublished: await corruptStore.read(),
      originalRetained };
  });
  assert.deepEqual(results.legacy, { migrated: 'committed', transformations: ['Schema 1 to 3', 'Legacy mapping alias'],
    existing: 'existing', oldAuthoritative: true, corruptCode: 'recovery-required', corruptUnchanged: true,
    corruptPublished: null, originalRetained: true });
  console.log('PASS legacy migration receipt is single-use and corrupt source bytes stay in place');

  results.worker = await first.evaluate(async () => {
    const core = HBWorkspaceRestore;
    const priorEngine = new BrowserPythonEngine({ detached: true });
    const file = new File([
      'Timestamp,Value\n2026-01-01T00:00:00,100\n2026-01-01T00:05:00,200\n2026-01-01T00:10:00,300\n',
    ], 'SYNTHETIC-R1-CHECKPOINT.csv');
    const nativeFile = new File([
      'Timestamp,Flow (L/s)\n2026-01-01T00:00:00,100\n2026-01-01T00:05:00,200\n2026-01-01T00:10:00,300\n',
    ], 'native.csv');
    const sha = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
    const asset = { id: 'generic', file, hash: await sha(await file.arrayBuffer()), virtualPath: '/data/r1_generic.csv' };
    const native = { id: 'native', file: nativeFile, hash: await sha(await nativeFile.arrayBuffer()), virtualPath: '/data/r1_native.csv' };
    const args = { path: asset.virtualPath, column: 'Value' };
    const nativeArgs = { path: native.virtualPath, column: 'Flow (L/s)' };
    const createEngine = () => new BrowserPythonEngine({ detached: true });
    const stages = [];
    try {
      const mainQueue = JSON.stringify(__ICM_WORKBENCH__.processQueue);
      const mainWorker = engine.worker;
      const liveRegistry = JSON.stringify(window.ICMProjectRegistry.snapshot());
      const liveSurvey = JSON.stringify(__ICM_WORKBENCH__.survey.association);
      const liveDetriment = JSON.stringify(window.ICMDetriment.config());
      await priorEngine.boot();
      await priorEngine.addFile(asset);
      await priorEngine.call('parse_source', { path: asset.virtualPath });
      const declared = await priorEngine.call('set_series_quantity', { ...args, quantity: 'flow', unit: 'L/s' });
      const before = await priorEngine.call('series_data', args);
      const nativeBefore = await window.r1Store.read();
      let completedActualRPC = false;
      const beforeFault = await sha(new TextEncoder().encode(JSON.stringify(nativeBefore)));
      let failedAfterRPC = false;
      let failedEngine;
      try {
        await core.stageSources({
          sources: [asset], createEngine: () => (failedEngine = createEngine()),
          prepare: async ({ engine: stagedEngine }) => {
            await stagedEngine.call('set_series_quantity', { ...args, quantity: 'flow', unit: 'L/s' });
            completedActualRPC = true;
            throw Error('Injected failure after native interpretation');
          },
        });
      } catch (error) { failedAfterRPC = error.message === 'Injected failure after native interpretation'; }
      const afterFault = await sha(new TextEncoder().encode(JSON.stringify(await window.r1Store.read())));
      const after = await priorEngine.call('series_data', args);

      const pool = new Map([asset, native].map(item => [item.id, { ...item, status: 'ready' }]));
      const series = { sha256: asset.hash, column: 'Value' };
      const savedA = { mapping: { observed: series, models: [] }, series_quantity_overrides: [] };
      const stageWorkspace = async saved => {
        const candidate = await stageBrowserWorkspaceSources(saved, { pool });
        stages.push(candidate);
        const { engine: isolated, staged } = candidate;
        const result = {
          values: (await isolated.call('series_data', args)).value,
          metadata: staged.files.get('generic').parsed.metadata.series_metadata.Value,
          nativeValues: (await isolated.call('series_data', nativeArgs)).value,
          nativeMetadata: staged.files.get('native').parsed.metadata.series_metadata['Flow (L/s)'],
          mapping: staged.mapping,
          overrides: [...staged.overlays.seriesQuantityOverrides],
          registry: staged.registry.snapshot(),
          survey: staged.survey,
          weekly: staged.weekly,
          detriment: staged.detriment,
        };
        isolated.terminate();
        stages.pop();
        return result;
      };
      const raw = await stageWorkspace(savedA);
      priorEngine.terminate('Close synthetic warm worker before a cold stage');
      const cold = await stageWorkspace(savedA);
      const savedWorkspace = {
        ...savedA, series_quantity_overrides: [{ series, quantity: 'flow', unit: 'L/s' }],
        survey: { association: { records: [{ monitor: 'FM-SYNTHETIC', rain_gauge: 'RG-SYNTHETIC',
          diameter_mm: 420, upstream: [] }], sheet_name: 'Synthetic survey' },
        association_source: { name: 'synthetic-association.xlsx' }, review_ledger: [], comment_ledger: [] },
        detriment: { level: { a: { reference: { sha256: asset.hash, name: 'time-series, not a report' } },
          scope_confirmed: true } },
      };
      const saved = await stageWorkspace(savedWorkspace);
      return {
        priorValues: before.value, afterValues: after.value, declaredUnit: declared.canonical_unit,
        raw, cold, saved, beforeFault, afterFault, completedActualRPC, failedAfterRPC,
        failedWorkerTerminated: failedEngine.worker === null,
        liveEngineUnchanged: engine.worker === mainWorker,
        liveQueueUnchanged: JSON.stringify(__ICM_WORKBENCH__.processQueue) === mainQueue,
        liveRegistryUnchanged: JSON.stringify(window.ICMProjectRegistry.snapshot()) === liveRegistry,
        liveSurveyUnchanged: JSON.stringify(__ICM_WORKBENCH__.survey.association) === liveSurvey,
        liveDetrimentUnchanged: JSON.stringify(window.ICMDetriment.config()) === liveDetriment,
        inputDetrimentAttestationUntouched: savedWorkspace.detriment.level.scope_confirmed,
      };
    } finally {
      priorEngine.terminate();
      for (const stage of stages) stage.engine.terminate();
    }
  });
  assert.deepEqual(results.worker.priorValues, [0.1, 0.2, 0.3]);
  assert.deepEqual(results.worker.afterValues, results.worker.priorValues);
  assert.equal(results.worker.declaredUnit, 'm³/s');
  assert.deepEqual(results.worker.raw.values, [100, 200, 300]);
  assert.equal(results.worker.raw.metadata.quantity, null);
  assert.deepEqual(results.worker.raw, results.worker.cold);
  assert.deepEqual(results.worker.raw.overrides, []);
  assert.equal(results.worker.raw.mapping.observed, JSON.stringify(['generic', 'Value']));
  assert.deepEqual(results.worker.saved.values, [0.1, 0.2, 0.3]);
  assert.deepEqual(results.worker.saved.overrides, [[JSON.stringify(['generic', 'Value']), 'flow']]);
  assert.deepEqual(results.worker.raw.nativeValues, [0.1, 0.2, 0.3]);
  assert.equal(results.worker.raw.nativeMetadata.canonical_unit, 'm³/s');
  assert.equal(results.worker.beforeFault, results.worker.afterFault);
  for (const key of ['completedActualRPC', 'failedAfterRPC', 'failedWorkerTerminated', 'liveEngineUnchanged', 'liveQueueUnchanged',
    'liveRegistryUnchanged', 'liveSurveyUnchanged', 'liveDetrimentUnchanged', 'inputDetrimentAttestationUntouched'])
    assert.equal(results.worker[key], true, key);
  assert.equal(results.worker.raw.survey.association, null);
  assert.equal(results.worker.saved.survey.association.records[0].diameter_mm, 420);
  assert.equal(results.worker.saved.registry.relationships[0].type, 'rainfall-association');
  assert.deepEqual(results.worker.saved.weekly.reviewLedger, []);
  assert.equal(results.worker.saved.detriment.level.scope_confirmed, false);
  assert.equal(results.worker.saved.detriment.level.a.id, '');
  console.log('PASS detached native worker warm/cold values, native units and post-RPC failure isolation');
  console.log('PASS detached Survey RPC, registry, weekly ledger and Detriment staging preserve live state');

  results.coordinator = await first.evaluate(async () => {
    const store = window.r1Store;
    const { createRestoreCoordinator } = HBWorkspaceRestore;
    const hash = 'a'.repeat(64);
    const config = { workspace: { schema_version: 3 }, named: {}, scope: { route: 'named' }, fingerprints: [hash] };
    let stageCalls = 0, discarded = 0, projection = null, durable = null;
    const stage = async ({ configuration }) => {
      stageCalls++;
      return { configuration, engine: { terminate: () => discarded++ } };
    };
    const lostAck = {
      read: store.read, reconcile: store.reconcile,
      async commit(request) {
        await store.commit(request);
        durable = await store.read();
        throw Error('Injected lost commit acknowledgment');
      },
    };
    const restore = createRestoreCoordinator({ store: lostAck, stage,
      project({ record }) { projection = { generation: record.generation, durableGeneration: durable.generation }; } });
    const result = await restore({ expectedGeneration: 1, configuration: config });
    const displayFault = createRestoreCoordinator({ store, stage, project() { throw Error('Injected display failure'); } });
    const displayResult = await displayFault({ expectedGeneration: 2, configuration: config });
    const abort = new AbortController();
    abort.abort();
    const cancelResult = await restore({ expectedGeneration: 3, configuration: config, signal: abort.signal });
    return { recovered: result.status, displayFailure: displayResult.status, cancelled: cancelResult.status,
      projection, stageCalls, discarded, final: await store.read() };
  });
  assert.equal(results.coordinator.recovered, 'committed');
  assert.equal(results.coordinator.displayFailure, 'display-recovery-required');
  assert.equal(results.coordinator.cancelled, 'cancelled');
  assert.deepEqual(results.coordinator.projection, { generation: 2, durableGeneration: 2 });
  assert.equal(results.coordinator.stageCalls, 2);
  assert.equal(results.coordinator.discarded, 0);
  assert.equal(results.coordinator.final.generation, 3);
  assert.deepEqual(Object.keys(results.coordinator.final.configuration).sort(), ['fingerprints', 'named', 'scope', 'workspace']);
  console.log('PASS lost ACK readback, projection after durable generation, post-commit display failure and pre-stage cancellation');

  let downloads = 0;
  first.on('download', () => { downloads++; });
  const publish = generation => first.evaluate(generation => window.r1Store.publishIfCurrent(generation, () => {
    issueLocalDownload('synthetic-current.csv', 'synthetic fixture', 'text/csv');
  }), generation);
  assert.equal((await publish(2)).status, 'withheld');
  assert.equal(downloads, 0);
  const download = first.waitForEvent('download');
  assert.equal((await publish(3)).status, 'published');
  assert.equal((await download).suggestedFilename(), 'synthetic-current.csv');
  assert.equal(downloads, 1);
  console.log('PASS stale generation publishes zero bytes through the fenced local download fixture');

  await second.reload();
  await second.addScriptTag({ url: new URL('assets/workspace-restore-core.js', base).href });
  const reopened = await second.evaluate(() => HBWorkspaceRestore.createGenerationStore({ name: 'r1-foundation-test' }).read());
  assert.deepEqual(reopened, results.coordinator.final);
  assert.deepEqual(pageErrors, []);
  console.log('PASS browser reload reads exact committed configuration manifest');
  guard.assertClean();
} finally {
  if (dest) {
    await fs.mkdir(dest, { recursive: true });
    await fs.writeFile(dest + '/foundation-browser-results.json', JSON.stringify(results, null, 2) + '\n');
  }
  await browser.close();
}
