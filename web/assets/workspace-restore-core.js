/* Configuration-only workspace restore primitives. Kept separate from live presentation. */
(function (root) {
  'use strict';

  const STORE = 'workspace';
  const CURRENT = 'current';
  const HASH = /^[a-f0-9]{64}$/i;
  const CONFIG_LIMIT = 16 * 1024 * 1024;
  const STORAGE_RESPONSE_MS = 15000;
  const RAIN_FIELDS = Object.freeze([
    'rainMinIntensity', 'rainIntensityDuration', 'rainEventDuration', 'rainTotalDepth', 'rainDryGap',
  ]);
  const DETRIMENT_SLOTS = ['a', 'b', 'ground', 'detail_a', 'detail_b'];
  const QUANTITIES = new Set(['depth', 'flow', 'level', 'rainfall', 'velocity']);

  class WorkspaceRestoreError extends Error {
    constructor(code, path, message, cause) {
      super(path ? path + ': ' + message : message, { cause });
      this.name = 'WorkspaceRestoreError';
      this.code = code;
      this.path = path;
    }
  }

  const invalid = (path, message) => { throw new WorkspaceRestoreError('invalid-config', path, message); };
  const own = (value, key) => Object.hasOwn(value, key);
  function isRecord(value) {
    return value !== null && typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  }

  // Use the JSON configuration contract rather than IndexedDB's wider structured-clone
  // contract. File, Blob, buffers, sparse arrays, accessors and nonfinite values fail closed.
  function copyConfiguration(value) {
    let remaining = CONFIG_LIMIT;
    function visit(item, depth) {
      if (--remaining < 0 || depth > 48) invalid('workspace', 'Configuration exceeds the restore limit.');
      if (item === null || typeof item === 'boolean' || Number.isFinite(item)) return item;
      if (typeof item === 'string') {
        remaining -= item.length;
        if (remaining < 0) invalid('workspace', 'Configuration exceeds the restore limit.');
        return item;
      }
      if (Array.isArray(item)) {
        if (item.length > remaining) invalid('workspace', 'Configuration exceeds the restore limit.');
        const result = [];
        for (let i = 0; i < item.length; i++) {
          const descriptor = Object.getOwnPropertyDescriptor(item, String(i));
          if (!descriptor || !own(descriptor, 'value')) invalid('workspace', 'Configuration arrays must contain JSON values.');
          result.push(visit(descriptor.value, depth + 1));
        }
        return result;
      }
      if (!isRecord(item)) invalid('workspace', 'Expected configuration data without source bytes.');
      const entries = [];
      for (const key of Object.keys(item)) {
        remaining -= key.length;
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !own(descriptor, 'value')) invalid('workspace', 'Configuration fields must contain JSON values.');
        entries.push([key, visit(descriptor.value, depth + 1)]);
      }
      return Object.fromEntries(entries);
    }
    return visit(value, 0);
  }

  function field(value, key, path, predicate, expected) {
    if (own(value, key) && !predicate(value[key])) invalid(path + '.' + key, expected);
  }
  const list = Array.isArray;
  const nonnegative = value => Number.isFinite(value) && value >= 0;
  const nullableString = value => value === null || typeof value === 'string';
  function reference(value, path, legacy) {
    if (!isRecord(value)) invalid(path, 'Expected a source reference.');
    field(value, 'sha256', path, hash => typeof hash === 'string' && HASH.test(hash), 'Expected a SHA-256 fingerprint.');
    if (!legacy && !own(value, 'sha256')) invalid(path, 'Source fingerprint is required.');
    field(value, 'column', path, col => typeof col === 'string' && col.length > 0, 'Expected a column name.');
    for (const key of ['name', 'display_name', 'file_name', 'quantity', 'unit', 'reference'])
      field(value, key, path, nullableString, 'Expected text or null.');
  }
  function modelClock(value, path) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/.test(value))
      invalid(path, 'Expected a timezone-unqualified model-clock timestamp.');
    const text = value.replace(' ', 'T');
    const seconds = text.length === 16 ? text + ':00' : text.slice(0, 19);
    const date = new Date(seconds + 'Z');
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 19) !== seconds)
      invalid(path, 'Invalid model-clock date or time.');
    return seconds + '.' + (text.split('.')[1] || '').padEnd(9, '0');
  }
  function bounds(value, startKey, endKey, path, required) {
    const read = key => {
      if (!required && (!own(value, key) || value[key] === null || value[key] === '')) return null;
      return modelClock(value[key], path + '.' + key);
    };
    const start = read(startKey), end = read(endKey);
    if (start && end && start >= end) invalid(path, 'End must follow start.');
  }

  function readRainManual(manual, path = 'rain_events.manual') {
    if (!isRecord(manual)) invalid(path, 'Expected the five manual rainfall criteria as an object.');
    for (const key of Object.keys(manual)) {
      if (!RAIN_FIELDS.includes(key)) invalid(path + '.' + key, 'Unknown rainfall control.');
    }
    const fields = {};
    for (const key of RAIN_FIELDS) {
      if (!own(manual, key)) continue;
      const value = manual[key];
      // The existing serializer writes number-input strings. Preserve blank as
      // explicit unset and zero as a numeric criterion.
      if (value === '') { fields[key] = ''; continue; }
      const number = typeof value === 'string' && /^\d*\.?\d+(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : value;
      if (!nonnegative(number)) invalid(path + '.' + key, 'Expected a finite non-negative criterion.');
      fields[key] = String(number);
    }
    return fields;
  }

  function validateCandidate(input, { validateNetwork } = {}) {
    const workspace = copyConfiguration(input);
    if (!isRecord(workspace)) invalid('workspace', 'Expected a JSON object.');
    const version = workspace.schema_version ?? 1;
    const numericVersion = typeof version === 'string' && /^[123]$/.test(version) ? Number(version) : version;
    if (![1, 2, 3].includes(numericVersion)) invalid('schema_version', 'Supported versions are 1, 2 and 3.');
    const legacy = numericVersion < 3, migrations = [];
    if (legacy) migrations.push('Schema ' + numericVersion + ' to 3');
    if (legacy && !own(workspace, 'mapping') && own(workspace, 'mappings')) {
      workspace.mapping = workspace.mappings;
      delete workspace.mappings;
      migrations.push('Legacy mapping alias');
    }
    if (legacy && isRecord(workspace.source_references)) {
      workspace.source_references = Object.values(workspace.source_references);
      migrations.push('Legacy source-reference map');
    }
    for (const key of ['mapping', 'analysis', 'appearance', 'rain_events', 'report_options', 'survey', 'detriment'])
      field(workspace, key, 'workspace', isRecord, 'Expected an object.');
    for (const key of ['project_registry', 'navigation', 'network_schematic', 'spill_matrix'])
      field(workspace, key, 'workspace', item => item === null || isRecord(item), 'Expected an object or null.');
    for (const key of ['source_references', 'exclusions', 'exclusion_history', 'series_quantity_overrides',
      'series_unit_overrides', 'rainfall_semantics_overrides', 'model_styles', 'verification_reviews',
      'comparison_physical_reviews', 'comparison_readiness_confirmations', 'source_identity_notices'])
      field(workspace, key, 'workspace', list, 'Expected a list.');

    const ref = (value, path) => reference(value, path, legacy);
    const optionalRef = (object, key, path) => {
      if (own(object, key) && object[key] !== null) ref(object[key], path + '.' + key);
    };
    const mapping = workspace.mapping;
    if (mapping) {
      field(mapping, 'models', 'mapping', list, 'Expected a list of model source references.');
      for (const key of ['observed', 'rain']) optionalRef(mapping, key, 'mapping');
      mapping.models?.forEach((row, i) => ref(row, 'mapping.models[' + i + ']'));
    }
    workspace.source_references?.forEach((row, i) => ref(row, 'source_references[' + i + ']'));
    workspace.exclusions?.forEach((row, i) => {
      const path = 'exclusions[' + i + ']';
      if (!isRecord(row)) invalid(path, 'Expected an exclusion row.');
      bounds(row, 'start', 'end', path, true);
      optionalRef(row, 'target', path);
    });
    if (workspace.analysis) {
      const analysis = workspace.analysis;
      bounds(analysis, 'analysis_start', 'analysis_end', 'analysis', false);
      for (const key of ['max_gap_seconds', 'target_count', 'rain_factor', 'dwf_dry_day_mm', 'dwf_baseline_days', 'dwf_adp_hours'])
        field(analysis, key, 'analysis', nonnegative, 'Expected a finite non-negative number.');
      for (const key of ['observed_threshold', 'model_threshold', 'storage_threshold', 'time_offset_minutes'])
        field(analysis, key, 'analysis', val => val === null || Number.isFinite(val), 'Expected a finite number or null.');
      for (const key of ['observed_threshold_series', 'model_threshold_series', 'storage_level', 'storage_flow', 'dwf_flow'])
        optionalRef(analysis, key, 'analysis');
    }
    for (const [key, kind, rule] of [
      ['series_quantity_overrides', 'quantity', value => QUANTITIES.has(value)],
      ['series_unit_overrides', 'unit', value => typeof value === 'string' && value.trim() !== ''],
      ['rainfall_semantics_overrides', 'semantics', value => value === 'intensity' || value === 'incremental_depth'],
    ]) {
      workspace[key]?.forEach((row, i) => {
        const path = key + '[' + i + ']';
        if (!isRecord(row) || !rule(row[kind])) invalid(path, 'Invalid saved source interpretation.');
        ref(row.series, path + '.series');
      });
    }
    if (workspace.rain_events) {
      const rain = workspace.rain_events;
      if (rain.criteria_mode === '') {
        rain.criteria_mode = 'manual';
        migrations.push('Empty rainfall criteria mode read as manual');
      }
      field(rain, 'criteria_mode', 'rain_events', mode => ['manual', 'wapug-under50', 'wapug'].includes(mode), 'Unknown rainfall criteria mode.');
      field(rain, 'events', 'rain_events', list, 'Expected a list.');
      if (own(rain, 'manual')) rain.manual = readRainManual(rain.manual);
    }
    if (workspace.survey) {
      for (const key of ['review_ledger', 'comment_ledger'])
        field(workspace.survey, key, 'survey', list, 'Expected a ledger list.');
      for (const key of ['rain_confirmations', 'engineer_reviews', 'monitor_comments', 'review_context'])
        field(workspace.survey, key, 'survey', isRecord, 'Expected an object.');
      field(workspace.survey, 'association', 'survey', value => value === null || isRecord(value), 'Expected an association or null.');
      const association = workspace.survey.association;
      if (association) {
        field(association, 'records', 'survey.association', list, 'Expected association rows.');
        association.records?.forEach((row, i) => {
          const path = 'survey.association.records[' + i + ']';
          if (!isRecord(row) || typeof row.monitor !== 'string' || !row.monitor.trim())
            invalid(path, 'Expected a named monitor association.');
          field(row, 'upstream', path, links => list(links) && links.every(link => typeof link === 'string'), 'Expected a list of upstream monitors.');
          field(row, 'diameter_mm', path, val => val === null || nonnegative(val), 'Expected a finite non-negative diameter or null.');
        });
      }
    }
    if (workspace.detriment) {
      for (const section of ['flooding', 'level', 'spill']) {
        field(workspace.detriment, section, 'detriment', isRecord, 'Expected a configuration object.');
        const config = workspace.detriment[section];
        if (!config) continue;
        for (const slot of DETRIMENT_SLOTS) {
          field(config, slot, 'detriment.' + section, isRecord, 'Expected a source slot object.');
          if (config[slot]) field(config[slot], 'mapping', 'detriment.' + section + '.' + slot, isRecord, 'Expected a mapping object.');
        }
      }
    }
    if (workspace.network_schematic) {
      if (!validateNetwork) invalid('network_schematic', 'The schematic validator is unavailable.');
      // It validates independently of whether the schematic route has mounted.
      validateNetwork(copyConfiguration(workspace.network_schematic));
    }
    delete workspace.time_basis_confirmed;
    delete workspace.level_datum_confirmed;
    workspace.schema_version = 3;
    return { workspace, migrations, sourceVersion: numericVersion };
  }

  async function stageSources({ sources, createEngine, prepare, signal, requiresWorker = true, maxSourceBytes = 128 * 1024 * 1024 }) {
    const descriptors = [];
    const paths = new Set(), ids = new Set();
    let remaining = maxSourceBytes;
    const checkCancellation = () => {
      if (signal?.aborted) throw new WorkspaceRestoreError('cancelled', null, 'Workspace restore was cancelled before commit.');
    };
    checkCancellation();
    for (const item of sources) {
      const { id, file, hash, virtualPath, reportKind } = item;
      if (!id || ids.has(id) || paths.has(virtualPath) || !/^\/data\/[a-zA-Z0-9._-]+$/.test(virtualPath) ||
          !(file instanceof Blob) || typeof hash !== 'string' || !HASH.test(hash))
        throw new WorkspaceRestoreError('invalid-source', null, 'A source is missing its original in-session bytes or parser identity.');
      remaining -= file.size;
      if (remaining < 0)
        throw new WorkspaceRestoreError('stage-capacity', null, 'The original sources exceed the detached restore staging limit.');
      ids.add(id);
      paths.add(virtualPath);
      descriptors.push({ id, file, hash: hash.toLowerCase(), virtualPath, reportKind });
    }
    const engine = createEngine();
    const interrupt = () => engine.terminate('Detached workspace staging cancelled.');
    signal?.addEventListener('abort', interrupt, { once: true });
    const parsedSources = new Map();
    let keep = false;
    try {
      checkCancellation();
      if (requiresWorker || descriptors.length) await engine.boot();
      for (const source of descriptors) {
        checkCancellation();
        const bytes = new Uint8Array(await source.file.arrayBuffer());
        const digest = await root.crypto.subtle.digest('SHA-256', bytes);
        const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== source.hash)
          throw new WorkspaceRestoreError('source-mismatch', null, 'An in-session source does not match its original fingerprint.');
        checkCancellation();
        await engine.addFile(source, bytes);
        checkCancellation();
        const args = { path: source.virtualPath };
        const parsed = source.reportKind ?
          await engine.call('parse_detriment_report', { ...args, report_kind: source.reportKind }, 'advanced_bridge') :
          await engine.call('parse_source', args);
        parsedSources.set(source.id, { ...source, parsed });
      }
      checkCancellation();
      const staged = await prepare({ engine, parsedSources, checkCancellation });
      checkCancellation();
      keep = true;
      return { engine, parsedSources, staged };
    } catch (error) {
      checkCancellation();
      throw error;
    } finally {
      signal?.removeEventListener('abort', interrupt);
      if (!keep) engine.terminate('Detached workspace staging abandoned.');
    }
  }

  function configurationShape(payload) {
    return isRecord(payload) && isRecord(payload.scope) && isRecord(payload.workspace) &&
      isRecord(payload.named) && Array.isArray(payload.fingerprints) &&
      payload.fingerprints.every(hash => typeof hash === 'string' && HASH.test(hash));
  }
  function checkedRecord(record) {
    if (!isRecord(record) || record.schema !== 1 || !Number.isSafeInteger(record.generation) ||
        record.generation < 1 || typeof record.attempt !== 'string' || !configurationShape(record.configuration))
      throw new WorkspaceRestoreError('recovery-required', null, 'Stored workspace generation could not be verified.');
    return record;
  }

  function createGenerationStore({ indexedDB = root.indexedDB, name = 'hydra-workspace-generations' } = {}) {
    if (!indexedDB) throw new WorkspaceRestoreError('storage-unavailable', null, 'Browser workspace storage is unavailable.');
    let connection;
    function open() {
      if (!connection) {
        connection = new Promise((resolve, reject) => {
          let blocked = false;
          const request = indexedDB.open(name, 1);
          request.onupgradeneeded = () => request.result.createObjectStore(STORE);
          request.onblocked = () => {
            blocked = true;
            reject(new WorkspaceRestoreError('storage-unavailable', null, 'Browser workspace storage is blocked by another tab.'));
          };
          request.onerror = () => reject(new WorkspaceRestoreError('storage-unavailable', null, 'Browser workspace storage could not be opened.', request.error));
          request.onsuccess = () => {
            const db = request.result;
            if (blocked) { db.close(); return; }
            db.onversionchange = () => { db.close(); connection = null; };
            db.onclose = () => { connection = null; };
            resolve(db);
          };
        }).catch(error => { connection = null; throw error; });
      }
      return connection;
    }

    async function transaction(mode, useRecord) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = mode === 'readwrite' ? db.transaction(STORE, mode, { durability: 'strict' }) : db.transaction(STORE);
        const store = tx.objectStore(STORE);
        let result, failure, expired=false;
        const deadline=setTimeout(()=>{
          expired=true;
          // A write may already be durable. Let the caller reconcile the
          // authoritative generation and attempt rather than assuming rollback.
          reject(new WorkspaceRestoreError('storage-unconfirmed',null,'Workspace storage did not confirm the transaction.'));
        },STORAGE_RESPONSE_MS);
        tx.oncomplete=()=>{clearTimeout(deadline);resolve(result);};
        tx.onabort=()=>{
          clearTimeout(deadline);
          reject(failure||new WorkspaceRestoreError('storage-aborted',null,'The workspace storage transaction did not commit.',tx.error));
        };
        const request = store.get(CURRENT);
        request.onsuccess = () => {
          if(expired){tx.abort();return;}
          try {
            const prior = request.result === undefined ? null : checkedRecord(request.result);
            result = useRecord(prior, store);
          } catch (error) { failure = error; tx.abort(); }
        };
      });
    }
    function read() { return transaction('readonly', prior => prior); }

    function commit({ expectedGeneration, attempt, configuration }) {
      if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0 || expectedGeneration >= Number.MAX_SAFE_INTEGER)
        throw new TypeError('Invalid expected workspace generation.');
      if (typeof attempt !== 'string' || !attempt || attempt.length > 128) throw new TypeError('Invalid workspace commit attempt.');
      const payload = copyConfiguration(configuration);
      if (!configurationShape(payload))
        invalid('configuration', 'Expected workspace, named configurations, selected scope and source fingerprints.');
      return transaction('readwrite', (prior, store) => {
        const actual = prior?.generation ?? 0;
        if (actual !== expectedGeneration) return { status: 'conflict', record: prior };
        const record = { schema: 1, generation: actual + 1, attempt, configuration: payload };
        store.put(record, CURRENT);
        return { status: 'committed', record };
      });
    }
    async function reconcile(expectedGeneration, attempt) {
      const record = await read();
      const generation = record?.generation ?? 0;
      if (generation === expectedGeneration + 1 && record.attempt === attempt)
        return { status: 'committed', record };
      if (generation === expectedGeneration) return { status: 'prior', record };
      if (generation > expectedGeneration) return { status: 'conflict', record };
      throw new WorkspaceRestoreError('recovery-required', null, 'Stored workspace generation moved backwards.');
    }
    // Run only final synchronous publication under the same store scope as
    // commits. Compute bytes beforehand; an asynchronous callback cannot be
    // fenced by the IndexedDB transaction.
    function publishIfCurrent(expectedGeneration, publish) {
      return transaction('readonly', record => {
        if ((record?.generation ?? 0) !== expectedGeneration) return { status: 'withheld', record };
        publish();
        return { status: 'published', record };
      });
    }
    async function close() {
      if (connection) (await connection).close();
      connection = null;
    }
    return Object.freeze({ read, commit, reconcile, publishIfCurrent, close });
  }

  async function migrateLegacyStorage({ store, storage, validateNetwork }) {
    const existing = await store.read();
    if (existing) return { status: 'existing', record: existing };
    const namedKey = 'icm-workbench-named';
    const schematicKey = 'hydra-network-schematic-v1';
    const parse = key => {
      const raw = storage.getItem(key);
      if (raw === null) return { present: false };
      try { return { present: true, value: JSON.parse(raw) }; }
      catch (cause) {
        throw new WorkspaceRestoreError('recovery-required', key, 'Legacy configuration is unreadable. Its original bytes were retained.', cause);
      }
    };
    const named = parse(namedKey), schematic = parse(schematicKey);
    if (!named.present && !schematic.present) return { status: 'absent' };
    const migrated = [];
    let configuration;
    try {
      if (named.present && !isRecord(named.value)) invalid(namedKey, 'Expected a named workspace map.');
      const entries = Object.entries(named.value || {}).map(([name, value]) => {
        const candidate = validateCandidate(value, { validateNetwork });
        migrated.push({ name, transformations: candidate.migrations });
        return [name, candidate.workspace];
      });
      const state = { schema_version: 3 };
      if (schematic.present) {
        if (!isRecord(schematic.value) || !validateNetwork) invalid(schematicKey, 'Expected a valid schematic.');
        state.network_schematic = validateNetwork(copyConfiguration(schematic.value));
      }
      configuration = { workspace: state, named: Object.fromEntries(entries), fingerprints: [],
        scope: { route: 'legacy-storage', named: named.present, schematic: schematic.present, migrated } };
    } catch (cause) {
      throw new WorkspaceRestoreError('recovery-required', cause.path || null,
        'Legacy configuration cannot be imported. Its original bytes were retained.', cause);
    }
    const attempt = root.crypto.randomUUID();
    try { return await store.commit({ expectedGeneration: 0, attempt, configuration }); }
    catch (error) {
      const result = await store.reconcile(0, attempt);
      if (result.status === 'prior') throw error;
      return result;
    }
  }

  function createRestoreCoordinator({ store, stage, project }) {
    let active = false;
    return async function restore({ expectedGeneration, configuration, signal, finishing = () => {} }) {
      if (active) return { status: 'busy' };
      active = true;
      let staged;
      const discard = () => staged?.engine.terminate('Detached workspace candidate discarded.');
      try {
        const attempt = root.crypto.randomUUID();
        const prior = await store.read();
        if ((prior?.generation ?? 0) !== expectedGeneration) return { status: 'conflict', record: prior };
        if (signal?.aborted) return { status: 'cancelled' };
        staged = await stage({ configuration, prior, signal });
        if (signal?.aborted) {
          discard();
          return { status: 'cancelled' };
        }
        // This callback is synchronous. The app's cancel control is withdrawn
        // before opening the transaction, but no worker call runs in it.
        finishing();
        let result;
        try {
          result = await store.commit({ expectedGeneration, attempt, configuration: staged.configuration });
        } catch (error) {
          try { result = await store.reconcile(expectedGeneration, attempt); }
          catch (recoveryError) {
            discard();
            return { status: 'recovery-required', error: recoveryError };
          }
          if (result.status === 'prior') {
            discard();
            return { status: 'commit-failed', error, record: result.record };
          }
        }
        if (result.status === 'conflict') {
          discard();
          return result;
        }
        let authoritative;
        try { authoritative = await store.reconcile(expectedGeneration, attempt); }
        catch (error) {
          discard();
          return { status: 'recovery-required', error };
        }
        if (authoritative.status !== 'committed') {
          discard();
          return authoritative.status === 'conflict' ? authoritative :
            { status: 'recovery-required', record: authoritative.record };
        }
        try {
          // At this point the projection owns the staged worker, including
          // when it needs to recover presentation after a rendering exception.
          project({ record: authoritative.record, staged });
        } catch (error) {
          return { status: 'display-recovery-required', record: authoritative.record, error };
        }
        return authoritative;
      } catch (error) {
        discard();
        return { status: error?.code === 'cancelled' ? 'cancelled' : 'failed', error };
      } finally {
        active = false;
      }
    };
  }

  root.HBWorkspaceRestore = Object.freeze({
    WorkspaceRestoreError, copyConfiguration, validateCandidate, readRainManual, createGenerationStore, stageSources, migrateLegacyStorage, createRestoreCoordinator,
  });
})(globalThis);
