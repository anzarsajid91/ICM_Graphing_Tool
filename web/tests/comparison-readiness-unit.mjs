/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
import assert from 'node:assert/strict';
import test from 'node:test';
import '../assets/comparison-readiness-core.js';

const {evaluate, recordConfirmation, restoreConfirmations, scopeKey} = globalThis.ICMComparisonReadiness;
const coverage = {
  comparison_method: 'joint-support-v2',
  comparable_quantities: true,
  requested_seconds: 600,
  excluded_seconds: 0,
  eligible_seconds: 600,
  common_support_seconds: 600,
  supported_pairs: 3,
  full_requested_support: true,
};
const observation = {
  fingerprint: 'a'.repeat(64),
  column: 'Observed A',
  quantity: 'depth',
  unit: 'm',
  canonicalUnit: 'm',
  unitFactor: 1,
  clock: 'Project clock 01',
  clockBasis: 'model clock/unspecified',
  timestampConvention: 'instantaneous',
  start: '2026-10-25T00:00:00',
  end: '2026-10-25T00:10:00',
};
const simulation = {...observation, fingerprint: 'b'.repeat(64), column: 'Baseline A'};
function pair(observed = {}, model = {}, options = {}) {
  return {observed: {...observation, ...observed}, model: {...simulation, ...model}, coverage, ...options};
}

test('same explicit fixed model clock and full support are verified', () => {
  const ready = evaluate(pair());
  assert.equal(ready.status, 'Verified');
  assert.equal(ready.checks.clock.status, 'Verified');
  assert.equal(ready.checks.datum.status, 'Not applicable');
  assert.equal(ready.canCalculate, true);
  assert.equal(ready.canUseMetrics, true);
  assert.equal(ready.canConfirm, false);
});

test('matching timestamps and legacy booleans do not prove a common clock', () => {
  const input = pair({clock: null}, {clock: null});
  const ready = evaluate({...input, commonClockConfirmed: true}, [{clock: true}]);
  assert.equal(ready.checks.clock.status, 'Review required');
  assert.equal(ready.canCalculate, false);
  assert.deepEqual(ready.confirmable, ['clock']);
  assert.match(ready.checks.clock.reason, /daylight-saving/);
});

test('records apply only to exact source interpretations and transformation scope', () => {
  const input = pair({clock: null, interpretation: {unit: null, quantity: 'depth'}}, {clock: null});
  const record = recordConfirmation(input, ['clock']);
  assert.deepEqual(restoreConfirmations([true, record, record]), [record]);
  assert.equal(evaluate(input, [record]).checks.clock.status, 'Engineer confirmed');
  assert.equal(evaluate({...input, unrelatedAsset: '4'}, [record]).checks.clock.status, 'Engineer confirmed');
  assert.equal(evaluate({...input, maxGapSeconds: 600, period: ['2026-10-25']}, [record]).checks.clock.status, 'Engineer confirmed');
  for (const altered of [
    {...input, model: {...input.model, fingerprint: 'c'.repeat(64)}},
    {...input, model: {...input.model, column: 'Baseline B'}},
    {...input, model: {...input.model, transform: {mode: 'resampled'}}},
    {...input, observed: {...input.observed, interpretation: {unit: 'm', quantity: 'depth'}}},
    {...input, offsetMinutes: 10},
  ]) {
    assert.notEqual(scopeKey(input), scopeKey(altered));
    assert.equal(evaluate(altered, [record]).checks.clock.status, 'Review required');
  }
});

test('known conflicts cannot be confirmed and explicit offsets need review', () => {
  for (const changed of [
    {clock: 'Different project'},
    {clockBasis: 'timezone-aware/unresolved'},
    {timestampConflict: 1},
    {timestampConvention: 'interval ending'},
  ]) {
    const input = pair({}, changed);
    assert.equal(evaluate(input).checks.clock.status, 'Incompatible');
    assert.equal(recordConfirmation(input, ['clock']), null);
  }
  const ambiguous = pair({}, {timestampAmbiguous: true});
  assert.equal(evaluate(ambiguous).checks.clock.status, 'Review required');
  assert.equal(recordConfirmation(ambiguous, ['clock']), null);
  const shift = pair({}, {}, {offsetMinutes: 5});
  assert.equal(evaluate(shift).checks.clock.status, 'Review required');
  const record = recordConfirmation(shift, ['clock']);
  assert.equal(evaluate(shift, [record]).checks.clock.status, 'Engineer confirmed');
});

test('depth in metres and millimetres is compatible only with the correct conversion', () => {
  const compatible = evaluate(pair({}, {unit: 'mm', unitFactor: .001}));
  assert.equal(compatible.checks.units.status, 'Verified');
  assert.equal(compatible.checks.units.converted, true);
  assert.equal(evaluate(pair({}, {unit: 'mm'})).checks.units.status, 'Incompatible');
  assert.equal(evaluate(pair({}, {quantity: 'level', datum: 'AOD'})).checks.quantity.status, 'Incompatible');
});

test('levels require a common named datum or an exact scoped confirmation', () => {
  const missing = pair({quantity: 'level', datum: 'AD'}, {quantity: 'level', datum: 'AOD'});
  const same = pair({quantity: 'level', datum: ' aod '}, {quantity: 'level', datum: 'AOD'});
  const different = pair({quantity: 'level', datum: 'NAVD88'}, {quantity: 'level', datum: 'AOD'});
  const conflictingMetadata = {...same, model: {...same.model, datumConflict: true}};
  assert.equal(evaluate(missing).checks.datum.status, 'Review required');
  assert.equal(evaluate(same).checks.datum.status, 'Verified');
  assert.equal(evaluate(different).checks.datum.status, 'Incompatible');
  assert.equal(evaluate(conflictingMetadata).checks.datum.status, 'Incompatible');
  assert.equal(recordConfirmation(conflictingMetadata, ['datum']), null);
  const record = recordConfirmation(missing, ['datum']);
  assert.equal(evaluate(missing, [record]).checks.datum.status, 'Engineer confirmed');
  assert.equal(evaluate(different, [record]).checks.datum.status, 'Incompatible');
});

test('unsupported and disjoint periods gate metrics without inventing a result', () => {
  const unsupported = evaluate(pair({}, {}, {coverage: {...coverage, supported_pairs: 1}}));
  assert.equal(unsupported.checks.support.status, 'Insufficient evidence');
  assert.equal(unsupported.canUseMetrics, false);
  const masked = evaluate(pair({}, {}, {
    coverage: {...coverage, excluded_seconds: 150, eligible_seconds: 450, common_support_seconds: 300, full_requested_support: false},
  }));
  assert.equal(masked.checks.support.status, 'Review required');
  assert.equal(masked.checks.support.common, 300);
  const disjoint = evaluate(pair({}, {
    start: '2026-10-25T00:10:00',
    end: '2026-10-25T00:20:00',
  }));
  assert.equal(disjoint.emptySupport, true);
  assert.equal(disjoint.canCalculate, false);
  assert.equal(disjoint.canUseMetrics, false);
});

test('absolute level threshold follows its exact source and requires consistent datum', () => {
  const input = pair({quantity: 'level'}, {quantity: 'level', datum: 'AOD'});
  const record = recordConfirmation(input, ['datum']);
  const threshold = {
    source: 'observed', value: 0,
    quantity: 'level', unit: 'm',
    fingerprint: input.observed.fingerprint,
    column: input.observed.column, sourceDatumConfirmed: true,
  };
  assert.equal(evaluate({...input, thresholds: [threshold]}).checks.thresholds.status, 'Review required');
  assert.equal(evaluate({...input, thresholds: [threshold]}, [record]).checks.thresholds.status, 'Engineer confirmed');
  assert.equal(evaluate({...input, thresholds: [{...threshold, datum: 'NAVD88'}]}, [record]).checks.thresholds.status, 'Incompatible');
  assert.equal(evaluate({...input, thresholds: [{...threshold, column: 'another asset'}]}, [record]).checks.thresholds.status, 'Incompatible');
});

test('event rainfall clock is independently scoped and cannot override a declared conflict', () => {
  const eventClock = pair({}, {quantity:'rainfall',unit:'mm/h',canonicalUnit:'mm/h',timestampConvention:'interval-end'},
    {purpose:'event-clock',transform:{scenario:'first'}});
  assert.equal(evaluate(eventClock).status,'Verified');
  const conflict={...eventClock,model:{...eventClock.model,clock:'Separate rainfall clock'}};
  assert.equal(evaluate(conflict).status,'Incompatible');
  assert.equal(recordConfirmation(conflict,['clock']),null);
  const unnamed={...eventClock,model:{...eventClock.model,clock:null}};
  const confirmation=recordConfirmation(unnamed,['clock']);
  assert.equal(evaluate(unnamed,[confirmation]).status,'Engineer confirmed');
  assert.equal(evaluate({...unnamed,transform:{scenario:'second'}},[confirmation]).status,'Review required');
  assert.notEqual(scopeKey(unnamed),scopeKey({...unnamed,purpose:undefined}));
});

test('quantity mismatch names the units and scopes vertical reference advice', () => {
  const mismatch=evaluate(pair({quantity:'flow',unit:'L/s'},{quantity:'depth',unit:'m'}));
  assert.equal(mismatch.canUseMetrics,false);
  assert.equal(mismatch.checks.quantity.status,'Incompatible');
  assert.match(mismatch.checks.quantity.reason,/Observed flow \(L\/s\).*modelled depth \(m\)/);
  assert.doesNotMatch(mismatch.checks.quantity.reason,/absolute level/);
  const vertical=evaluate(pair({quantity:'level'},{quantity:'depth'}));
  assert.match(vertical.checks.quantity.reason,/different physical references/);
});
