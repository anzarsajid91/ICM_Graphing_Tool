/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(function (root) {
  'use strict';

  const VERIFIED = 'Verified';
  const CONFIRMED = 'Engineer confirmed';
  const REVIEW = 'Review required';
  const INCOMPATIBLE = 'Incompatible';
  const NOT_APPLICABLE = 'Not applicable';
  const INSUFFICIENT = 'Insufficient evidence';
  const dimensions = ['clock', 'datum'];
  const quantities = ['flow', 'level', 'depth', 'velocity', 'rainfall'];
  const unknown = ['', 'unknown', 'unspecified', 'unresolved', 'none', 'n/a'];
  const text = value => typeof value === 'string' ? value.trim() : '';
  const word = value => text(value).toLowerCase();
  const declared = value => unknown.includes(word(value)) ? '' : text(value);
  const datumName = value => ['ad', 'above datum'].includes(word(value)) ? '' : declared(value);
  const fingerprint = value => /^[\da-f]{64}$/i.test(text(value)) ? word(value) : '';
  const fault = value => value === true || Number.isFinite(value) && value > 0;
  const check = (status, reason, details = {}) => ({status, reason, ...details});
  const accepted = ({status}) => [VERIFIED, CONFIRMED, NOT_APPLICABLE].includes(status);

  function stableJson(value) {
    return JSON.stringify(value, (_key, entry) => (
      entry && typeof entry === 'object' && !Array.isArray(entry)
        ? Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]))
        : entry
    ));
  }

  function sourceScope(source) {
    if (!fingerprint(source?.fingerprint) || !text(source?.column)) return null;
    return {
      fingerprint:fingerprint(source.fingerprint), column:source.column, quantity:word(source.quantity),
      unit:declared(source.unit), canonicalUnit:declared(source.canonicalUnit), unitFactor:source.unitFactor ?? null,
      datum:word(source.datum), datumConflict:fault(source.datumConflict), clock:text(source.clock),
      clockBasis:text(source.clockBasis), timestampConvention:word(source.timestampConvention),
      timestampAmbiguous:fault(source.timestampAmbiguous), timestampConflict:fault(source.timestampConflict),
      timestampInvalid:fault(source.timestampInvalid), interpretation:source.interpretation ?? null, transform:source.transform ?? null,
    };
  }

  function scopeKey(input = {}) {
    const observed = sourceScope(input.observed);
    const model = sourceScope(input.model);
    const offsetMinutes = input.offsetMinutes ?? 0;
    if (!observed || !model || !Number.isFinite(offsetMinutes)) return null;
    return stableJson({
      observed, model, offsetMinutes, interpolation:text(input.interpolation),
      transform:input.transform ?? null, ...(input.purpose==='event-clock'?{purpose:input.purpose}:{}), schemaVersion:1,
    });
  }

  function validStoredScope(scope) {
    if (typeof scope !== 'string' || scope.length > 65536) return false;
    try {
      const input = JSON.parse(scope);
      return input?.schemaVersion === 1 && scopeKey(input) === scope;
    } catch {
      return false;
    }
  }

  function restoreConfirmations(records) {
    const merged = new Map();
    for (const record of Array.isArray(records) ? records : []) {
      if (record?.schemaVersion !== 1 || !validStoredScope(record.scope)) continue;
      if (!Array.isArray(record.dimensions) || !record.dimensions.length ||
          record.dimensions.some(dimension => !dimensions.includes(dimension))) continue;
      const previous = merged.get(record.scope) || [];
      merged.set(record.scope, dimensions.filter(dimension =>
        previous.includes(dimension) || record.dimensions.includes(dimension)));
    }
    return Array.from(merged, ([scope, confirmed]) => ({schemaVersion:1, scope, dimensions:confirmed}));
  }

  function clockName(source) {
    const explicit = declared(source.clock);
    const scoped = text(source.clockBasis).match(/^model clock\/project:(.+)$/i)?.[1];
    const name = explicit || declared(scoped);
    return /^(?:model clock|project clock|engineer.confirmed|timezone.aware)(?:$|\/)/i.test(name) ? '' : name;
  }

  function clockCheck(observed, model, offsetMinutes, confirmed, eventClock=false) {
    const sources = [observed, model];
    if (sources.some(source => fault(source.timestampConflict))) {
      return check(INCOMPATIBLE, 'Resolve conflicting or duplicate timestamps in the selected sources.');
    }
    if (sources.some(source => /timezone|utc|dst|offset/i.test(text(source.clockBasis)) &&
        !/^model clock\/project:/i.test(text(source.clockBasis)))) {
      return check(INCOMPATIBLE, 'Resolve timezone or offset timestamps on a documented project clock before comparing.');
    }
    if (sources.some(source => fault(source.timestampAmbiguous))) {
      return check(REVIEW, 'Resolve ambiguous timestamp declarations in the source before comparing.');
    }
    if (sources.some(source => fault(source.timestampInvalid))) {
      return check(INSUFFICIENT, 'Review invalid timestamps in the source before comparing.');
    }
    const conventions = sources.map(source => word(source.timestampConvention));
    if (!eventClock && conventions.some(convention => declared(convention) && convention !== 'instantaneous')) {
      return check(INCOMPATIBLE, 'The paired method requires instantaneous observations and model samples.');
    }
    if (!eventClock && conventions.some(convention => !declared(convention))) {
      return check(INSUFFICIENT, 'Establish how both sources label their timestamps before comparing.');
    }
    const [observedClock, modelClock] = sources.map(clockName);
    if (observedClock && modelClock && observedClock !== modelClock) {
      return check(INCOMPATIBLE, 'The selected sources declare different project clocks. Resolve their time basis before comparing.');
    }
    if (!Number.isFinite(offsetMinutes)) {
      return check(INCOMPATIBLE, 'Enter a finite model time offset.');
    }
    if (observedClock && modelClock && offsetMinutes === 0) {
      return check(VERIFIED, eventClock?'The hydraulic record and rainfall evidence declare the same project clock.':'Both sources declare the same project clock and use instantaneous timestamps.');
    }
    if (confirmed) return check(CONFIRMED, 'The engineer confirmed this source pair and its applied model time offset.');
    const reason = offsetMinutes
      ? 'Review the common project clock and confirm the applied model time offset for this pair.'
      : 'The source records do not establish a shared clock. Check how each source records time, including any daylight-saving changes. Confirm only if the clocks align. Matching timestamps alone cannot establish this.';
    return check(REVIEW, reason, {confirmable:true});
  }

  function quantityWithUnit(source, quantity) {
    const name = quantity === 'level' ? 'absolute level' : quantity;
    return name + ' (' + (declared(source.unit) || 'unit unresolved') + ')';
  }

  function quantityCheck(observed, model) {
    const a = word(observed.quantity);
    const b = word(model.quantity);
    if (declared(a) && declared(b) && a !== b) {
      const depthAgainstLevel = [a, b].includes('depth') && [a, b].includes('level');
      const guidance = depthAgainstLevel
        ? 'Depth and absolute level have different physical references. Select like-for-like quantities.'
        : 'Select like-for-like quantities.';
      return check(INCOMPATIBLE, `Observed ${quantityWithUnit(observed, a)} is incompatible with modelled ${quantityWithUnit(model, b)}. ${guidance}`);
    }
    if (!quantities.includes(a) || !quantities.includes(b)) {
      return check(INSUFFICIENT, 'Assign a supported engineering quantity to both sources.');
    }
    return check(VERIFIED, 'The selected sources use the same hydraulic quantity.');
  }

  function unitDefinition(quantity, spelling) {
    const symbol = word(spelling).replace(/³/g, '3').replace(/\s+/g, '');
    if (quantity === 'depth' || quantity === 'level') {
      if (['m','mad','m_ad','maod'].includes(symbol)) return {canonical:'m',factor:1};
      if (['mm','millimetre','millimetres','millimeter','millimeters'].includes(symbol)) return {canonical:'m',factor:.001};
    }
    if (quantity === 'flow') {
      if (['m3/s','m3s','cumec','cumecs'].includes(symbol)) return {canonical:'m³/s',factor:1};
      if (['l/s','ls','lps'].includes(symbol)) return {canonical:'m³/s',factor:.001};
      if (['ml/d','mld','megalitre/d','megalitres/d','megaliter/d','megaliters/d'].includes(symbol)) {
        return {canonical:'m³/s',factor:1000/86400};
      }
      if (['m3/d','m3d'].includes(symbol)) return {canonical:'m³/s',factor:1/86400};
    }
    if (quantity === 'velocity' && ['m/s','ms','mps'].includes(symbol)) return {canonical:'m/s',factor:1};
    if (quantity === 'rainfall' && ['mm','mm/h','mmh'].includes(symbol)) {
      return {canonical:symbol === 'mm' ? 'mm' : 'mm/h',factor:1};
    }
    return null;
  }

  function unitsCheck(observed, model, quantity) {
    if (quantity.status !== VERIFIED) return check(INSUFFICIENT, 'Establish the hydraulic quantity before checking its units.');
    const sources = [observed, model], q = word(observed.quantity);
    if (sources.some(source => !declared(source.unit))) return check(INSUFFICIENT, 'Declare or assign an engineering unit for each source.');
    const definitions = sources.map(source => unitDefinition(q, source.unit));
    if (definitions.some(definition => !definition) || definitions[0].canonical !== definitions[1].canonical) {
      return check(INCOMPATIBLE, 'The selected engineering units cannot be interpreted on the same calculation basis.');
    }
    for (const [index, source] of sources.entries()) {
      const definition = definitions[index];
      if (declared(source.canonicalUnit)) {
        const canonical = unitDefinition(q, source.canonicalUnit);
        if (!canonical || canonical.factor !== 1 || canonical.canonical !== definition.canonical) {
          return check(INCOMPATIBLE, 'The source unit conflicts with its calculation unit.');
        }
      }
      if (source.unitFactor != null && (!Number.isFinite(source.unitFactor) ||
          Math.abs(source.unitFactor-definition.factor) > Number.EPSILON*Math.max(1,definition.factor)*8)) {
        return check(INCOMPATIBLE, 'The source scale conflicts with its declared engineering unit.');
      }
    }
    const canonicalUnit = definitions[0].canonical;
    const converted = definitions.some(definition => definition.factor !== 1);
    return check(VERIFIED, converted ? 'The selected units convert to the same calculation unit.'
      : 'Both sources use the same calculation unit.', {canonicalUnit, converted});
  }

  function datumCheck(observed, model, quantity, confirmed) {
    if (quantity.status !== VERIFIED) return check(INSUFFICIENT, 'Establish the compared quantity before reviewing its datum.');
    if (word(observed.quantity) !== 'level') {
      return check(NOT_APPLICABLE, 'A common absolute vertical datum is only required for level comparisons.');
    }
    if ([observed, model].some(source => fault(source.datumConflict))) {
      return check(INCOMPATIBLE, 'A selected level source contains conflicting vertical datum declarations. Resolve its source metadata.');
    }
    const observedDatum = datumName(observed.datum), modelDatum = datumName(model.datum);
    if (observedDatum && modelDatum) {
      return word(observedDatum) === word(modelDatum)
        ? check(VERIFIED, 'Both absolute level sources declare the same vertical datum.')
        : check(INCOMPATIBLE, 'The absolute level sources declare different vertical datums. Convert them to a common datum.');
    }
    if (confirmed) return check(CONFIRMED, 'The engineer confirmed the common vertical datum for this pair.');
    return check(REVIEW, 'Confirm the common absolute level datum for this pair using source records.', {confirmable:true});
  }

  function extentTime(value) {
    const stamp = text(value);
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(stamp)) return NaN;
    const milliseconds = Date.parse(stamp.replace(' ', 'T') + 'Z');
    return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().startsWith(stamp.slice(0, 10))
      ? milliseconds : NaN;
  }

  function disjointExtents(observed, model, offsetMinutes) {
    const shift = offsetMinutes * 60000;
    const starts = [extentTime(observed.start), extentTime(model.start) + shift];
    const ends = [extentTime(observed.end), extentTime(model.end) + shift];
    return [...starts, ...ends].every(Number.isFinite) && Math.max(...starts) >= Math.min(...ends);
  }

  function supportCheck(coverage, disjoint) {
    if (disjoint) return check(INSUFFICIENT, 'The sources have no shared period of positive duration at the applied time offset.');
    if (!coverage) return check(INSUFFICIENT, 'Calculate the comparison to establish paired support.');
    if (coverage.comparison_method !== 'joint-support-v2' || coverage.comparable_quantities !== true) {
      return check(INSUFFICIENT, 'Current joint support for comparable quantities is unavailable.');
    }
    const {
      requested_seconds:requested, excluded_seconds:excluded, eligible_seconds:eligible,
      common_support_seconds:common, supported_pairs:pairs, full_requested_support:full,
    } = coverage;
    const tolerance = 1e-6;
    if (![requested, excluded, eligible, common].every(value => Number.isFinite(value) && value >= 0) ||
        excluded > requested || Math.abs(requested - excluded - eligible) > tolerance ||
        common > eligible + tolerance || !Number.isInteger(pairs) || pairs < 2 || common <= 0 || eligible <= 0) {
      return check(INSUFFICIENT, 'Paired results require consistent coverage, positive common duration, and at least two supported pairs.');
    }
    const details = {supportsMetrics:true, requested, excluded, eligible, common, pairs};
    if (full === true && excluded === 0 && Math.abs(common - requested) <= tolerance) {
      return check(VERIFIED, 'The sources have joint valid support throughout the full requested period.', details);
    }
    return check(REVIEW, excluded > 0
      ? 'Exclusions mask part of the requested period. Review support before relying on the paired diagnostics.'
      : 'The sources support only part of the requested period. Review coverage before relying on the paired diagnostics.', details);
  }

  function thresholdCheck(thresholds, observed, model, datum) {
    if (thresholds == null || Array.isArray(thresholds) && !thresholds.length) {
      return check(NOT_APPLICABLE, 'No comparison thresholds are configured.');
    }
    if (!Array.isArray(thresholds)) return check(INSUFFICIENT, 'Review the configured thresholds.');
    const results = thresholds.map(threshold => {
      const source = threshold?.source === 'observed' ? observed : threshold?.source === 'model' ? model : null;
      if (!source || !Number.isFinite(threshold.value)) return check(INSUFFICIENT, 'Provide a finite threshold for its selected source.');
      const sameFingerprint = fingerprint(threshold.fingerprint) && fingerprint(threshold.fingerprint) === fingerprint(source.fingerprint);
      const sameColumn = text(threshold.column) && threshold.column === source.column;
      if (threshold.fingerprint != null && !sameFingerprint || threshold.column != null && !sameColumn) {
        return check(INCOMPATIBLE, 'A threshold was assigned to a different source series.');
      }
      const q = word(source.quantity);
      if (!declared(threshold.quantity) || !declared(threshold.unit) || !declared(source.unit)) {
        return check(INSUFFICIENT, 'Establish the quantity and unit of each configured threshold.');
      }
      const thresholdUnit = unitDefinition(q, threshold.unit), sourceUnit = unitDefinition(q, source.unit);
      if (word(threshold.quantity) !== q || !thresholdUnit || thresholdUnit.canonical !== sourceUnit?.canonical) {
        return check(INCOMPATIBLE, 'A threshold quantity or unit is incompatible with its selected source.');
      }
      if (q === 'level') {
        const a = datumName(threshold.datum), b = datumName(source.datum);
        const otherDatum = datumName(source === observed ? model.datum : observed.datum);
        if (a && (b || otherDatum) && word(a) !== word(b || otherDatum)) {
          return check(INCOMPATIBLE, 'An absolute level threshold uses a different vertical datum from its selected source.');
        }
        if (!a || !b) {
          if (datum.status === CONFIRMED && threshold.sourceDatumConfirmed === true && sameFingerprint && sameColumn) {
            return check(CONFIRMED, 'The threshold uses its exact source series and the engineer-confirmed datum.');
          }
          return check(REVIEW, 'Establish the absolute level threshold datum against its selected source.');
        }
      }
      return check(VERIFIED, 'The threshold is compatible with its selected source.');
    });
    return [INCOMPATIBLE, INSUFFICIENT, REVIEW, CONFIRMED].map(status => results.find(result => result.status === status))
      .find(Boolean) || check(VERIFIED, 'The configured thresholds are compatible with their selected sources.');
  }

  function evaluate(input = {}, records = []) {
    const scope = scopeKey(input);
    const confirmed = new Set(scope ? restoreConfirmations(records).find(record => record.scope === scope)?.dimensions : []);
    const observed = input.observed || {}, model = input.model || {};
    const eventClock=input.purpose==='event-clock';
    const clock = clockCheck(observed, model, input.offsetMinutes ?? 0, confirmed.has('clock'),eventClock);
    if(eventClock){
      const status=scope?clock.status:INSUFFICIENT;
      const reason=scope?clock.reason:'Reattach the exact rainfall and hydraulic sources before using event windows.';
      const confirmable=scope&&clock.confirmable?['clock']:[];
      return {status,reason,checks:{clock},scope,canCalculate:Boolean(scope&&accepted(clock)),
        canUseMetrics:false,emptySupport:false,canConfirm:confirmable.length>0,confirmable};
    }
    const quantity = quantityCheck(observed, model);
    const datum = datumCheck(observed, model, quantity, confirmed.has('datum'));
    const disjoint = accepted(clock) && disjointExtents(observed, model, input.offsetMinutes ?? 0);
    const checks = {
      clock, quantity, units:unitsCheck(observed, model, quantity), datum,
      support:supportCheck(input.coverage, disjoint), thresholds:thresholdCheck(input.thresholds, observed, model, datum),
    };
    const prerequisites = [checks.clock, checks.quantity, checks.units, checks.datum];
    const validBasis = Boolean(scope && prerequisites.every(accepted));
    const canCalculate = validBasis && !disjoint;
    const canUseMetrics = Boolean(canCalculate && checks.support.supportsMetrics);
    const confirmable = scope && prerequisites.every(item => accepted(item) || item.confirmable)
      ? dimensions.filter(dimension => checks[dimension].confirmable) : [];
    const obstruction = prerequisites.find(item => item.status === INCOMPATIBLE)
      || prerequisites.find(item => item.status === INSUFFICIENT)
      || prerequisites.find(item => item.status === REVIEW)
      || (!scope && check(INSUFFICIENT, 'Select both source series with verified source fingerprints.'))
      || [checks.support, checks.thresholds].find(item => !accepted(item));
    const status = obstruction ? obstruction.status : confirmed.size ? CONFIRMED : VERIFIED;
    const reason = obstruction?.reason || (status === CONFIRMED
      ? 'The paired basis includes an engineer confirmation for these exact sources and settings.'
      : 'The source basis and full requested paired support are verified.');
    return {status, reason, checks, scope, canCalculate, canUseMetrics, emptySupport:validBasis && disjoint,
      canConfirm:confirmable.length > 0, confirmable};
  }

  function recordConfirmation(input, requested) {
    const readiness = evaluate(input);
    if (!Array.isArray(requested) || !requested.length ||
        requested.some(dimension => !readiness.confirmable.includes(dimension))) return null;
    return {schemaVersion:1, scope:readiness.scope, dimensions:dimensions.filter(dimension => requested.includes(dimension))};
  }

  // Physical review is intentionally separate from numerical readiness:
  // matching timestamps, quantity and units do not prove a common site.
  // Records are engineer declarations, not independently verified identity.
  function physicalScope(input={},kind='site') {
    const observed=sourceScope(input.observed),model=sourceScope(input.model);
    if(!observed||!model||!['site','trigger'].includes(kind))return null;
    const quantity=quantityCheck(observed,model);
    if(quantity.status!==VERIFIED||unitsCheck(observed,model,quantity).status!==VERIFIED)return null;
    const basis={schemaVersion:1,kind,observed,model};
    if(kind==='trigger'){
      if(!Array.isArray(input.thresholds)||input.thresholds.length!==2)return null;
      const entries=[];
      for(const role of ['observed','model']){
        const source=role==='observed'?observed:model;
        const matches=input.thresholds.filter(t=>t?.source===role);
        if(matches.length!==1)return null;
        const t=matches[0],definition=unitDefinition(source.quantity,t.unit);
        const sourceDefinition=unitDefinition(source.quantity,source.unit);
        if(fingerprint(t.fingerprint)!==source.fingerprint||t.column!==source.column||
           word(t.quantity)!==source.quantity||!Number.isFinite(t.value)||!definition||
           definition.canonical!==sourceDefinition?.canonical)return null;
        const datum=word(t.datum),knownDatum=datumName(source.datum);
        if(datumName(datum)&&knownDatum&&datum!==knownDatum)return null;
        entries.push({source:role,fingerprint:source.fingerprint,column:source.column,
          quantity:source.quantity,unit:definition.canonical,value:t.value*definition.factor,datum});
      }
      basis.thresholds=entries;
    }
    return stableJson(basis);
  }

  function currentReviewTime(value){
    if(typeof value!=='string')return false;
    const stamp=Date.parse(value);
    return Number.isFinite(stamp)&&stamp<=Date.now()&&new Date(stamp).toISOString()===value;
  }

  function restorePhysicalReviews(records){
    const valid=new Map();
    for(const record of Array.isArray(records)?records:[]){
      if(record?.schemaVersion!==1||!['site','trigger'].includes(record.kind)||
        typeof record.scope!=='string'||record.scope.length>65536||!currentReviewTime(record.reviewed_at))continue;
      try{
        const basis=JSON.parse(record.scope);
        if(basis.kind!==record.kind||physicalScope(basis,record.kind)!==record.scope)continue;
      }catch{continue;}
      const prior=valid.get(record.scope);
      if(!prior||record.reviewed_at>prior.reviewed_at)
        valid.set(record.scope,{schemaVersion:1,kind:record.kind,scope:record.scope,reviewed_at:record.reviewed_at});
    }
    return [...valid.values()];
  }

  function physicalBasis(input={},records=[],includeTrigger=false){
    const reviews=restorePhysicalReviews(records),siteScope=physicalScope(input,'site');
    const siteRecord=reviews.find(r=>r.scope===siteScope);
    const site=!siteScope?check(INSUFFICIENT,'Resolve exact observed/modelled source quantities, units and identities before declaring a shared physical site.'):
      siteRecord?check(CONFIRMED,'Engineer-declared same physical site for these exact source roles and interpretations.',{review:siteRecord}):
      check(REVIEW,'Same physical measurement site is not established by filenames, matching timestamps or units. Confirm only against source records.',{confirmable:true});
    let trigger=check(NOT_APPLICABLE,'Physical overflow-trigger equivalence is not required for this calculation.');
    if(includeTrigger){
      const triggerScope=physicalScope(input,'trigger'),triggerRecord=reviews.find(r=>r.scope===triggerScope);
      trigger=!triggerScope?check(INSUFFICIENT,'Assign both exact hydraulic threshold sources and compatible threshold units before reviewing physical trigger equivalence.'):
        triggerRecord?check(CONFIRMED,'Engineer-declared equivalent physical overflow trigger for these exact selected thresholds.',{review:triggerRecord}):
        check(REVIEW,'Both thresholds can be calculated independently. Confirm that the selected thresholds represent the same physical overflow trigger before comparing their results.',{confirmable:true});
    }
    const qualified=accepted(site)&&accepted(trigger);
    return {qualified,site,trigger,canConfirm:!qualified&&[site,trigger].every(item=>accepted(item)||item.confirmable),
      reasons:[site,trigger].filter(item=>!accepted(item)).map(item=>item.reason)};
  }

  function recordPhysicalReview(input,includeTrigger=false,reviewedAt=new Date().toISOString()){
    if(!currentReviewTime(reviewedAt))return [];
    const required=includeTrigger?['site','trigger']:['site'];
    const scopes=required.map(kind=>physicalScope(input,kind));
    if(scopes.some(scope=>!scope))return [];
    return required.map((kind,i)=>({schemaVersion:1,kind,scope:scopes[i],reviewed_at:reviewedAt}));
  }

  root.ICMComparisonReadiness = Object.freeze({evaluate, scopeKey, recordConfirmation, restoreConfirmations,
    physicalBasis,recordPhysicalReview,restorePhysicalReviews});
})(globalThis);
