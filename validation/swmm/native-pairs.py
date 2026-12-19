"""Compare only fixed synthetic source inputs and their canonical solver copies."""
import ctypes as c
import hashlib
from datetime import datetime, timedelta
import json
import math
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

if not __debug__:
    raise RuntimeError('Native qualification requires Python assertions enabled')

here = Path(__file__).resolve().parent
cases = json.loads(subprocess.check_output(['node', 'canonical-check.mjs'], cwd=here))
lib = c.CDLL(str(Path(sys.argv[1]).resolve()))
lib.swmm_getSavedValue.restype = c.c_double
lib.swmm_getValue.restype = c.c_double
lib.swmm_getMassBalErr.argtypes = [c.POINTER(c.c_float)] * 3
if lib.swmm_getVersion() != 52004:
    raise RuntimeError('Requires pinned SWMM 5.2.4')


def check(code):
    if code:
        raise RuntimeError(f'Native SWMM error {code}')


def source_contract(text):
    sections = {}
    for line in text.splitlines():
        fields = line.split(';')[0].split()
        if not fields:
            continue
        if fields[0].startswith('['):
            rows = sections[fields[0]] = []
        else:
            rows.append(fields)
    options = dict(sections['[OPTIONS]'])

    def clock(key):
        return datetime.strptime(options[key+'_DATE']+' '+options[key+'_TIME'], '%m/%d/%Y %H:%M:%S')

    hours, minutes, seconds = map(int, options['REPORT_STEP'].split(':'))
    interval = timedelta(hours=hours, minutes=minutes, seconds=seconds)
    start = clock('START')
    span = clock('END') - start
    assert start == clock('REPORT_START') and 0 < span.total_seconds() <= 21600
    assert span % interval == timedelta(0)
    endpoints = {row[0]: row[1:3] for row in sections['[CONDUITS]']}
    return start, interval, span, endpoints


series_types = {
    'node': (2, 304, 1e-5),
    'link': (3, 410, 1e-6),
    'rainfall': (1, 202, 1e-5),
    'runoff': (1, 205, 1e-6),
    'infiltration': (1, 204, 1e-5),
}


def execute(folder, model, mapping, field, contract, negative, rain, lateral, side_rates):
    start, interval, span, endpoints = contract
    node_ids = {a['id']: a[field] for a in mapping if a['kind'] == 'node'}
    path = folder / 'input.inp'
    path.write_bytes(model.encode('ascii'))
    check(lib.swmm_open(bytes(path), bytes(folder / 'model.rpt'), bytes(folder / 'model.out')))
    try:
        columns = []
        for item in mapping:
            kind = item['kind']
            object_type, property_code, _ = series_types[kind]
            index = lib.swmm_getIndex(object_type, item[field].encode('ascii'))
            assert index >= 0
            if kind == 'link':
                for prop, original in zip((401, 402), endpoints[item['id']], strict=True):
                    expected = lib.swmm_getIndex(2, node_ids[original].encode('ascii'))
                    assert expected >= 0 and lib.swmm_getValue(prop, index) == expected
            columns.append((property_code, index))
        check(lib.swmm_start(1))
        elapsed = c.c_double()
        for _ in range(int(span.total_seconds()) * 2 + 2):
            check(lib.swmm_step(c.byref(elapsed)))
            if not elapsed.value:
                break
        else:
            raise RuntimeError('Step budget exceeded')
        check(lib.swmm_end())
        assert lib.swmm_getWarnings() == 0
        steps = c.c_long.in_dll(lib, 'TotalStepCount').value
        failed = c.c_long.in_dll(lib, 'NonConvergeCount').value
        if negative:
            # This exact offset combination failed once even though the
            # printed convergence percentage was rounded to zero.
            assert (failed, steps) == (1, 21601), (failed, steps)
            return steps, [], [], None
        assert failed == 0, (failed, steps)
        count = int(lib.swmm_getValue(6, 0))
        # The six-hour reference saves the terminal frame. One-hour cases stop one frame short.
        assert count == span // interval - int(span == timedelta(hours=1)), count
        times = [lib.swmm_getSavedValue(1, 0, i) for i in range(1, count + 1)]
        assert all(math.isfinite(t) for t in times) and len(set(times)) == count
        for i, raw in enumerate(times, 1):
            saved = datetime(1899, 12, 30) + timedelta(days=raw)
            assert abs((saved - (start + i * interval)).total_seconds()) <= 0.002
        samples = [[lib.swmm_getSavedValue(prop, idx, i) for i in range(1, count + 1)]
                   for prop, idx in columns]
        assert all(math.isfinite(v) for row in samples for v in row)
        runoff, routing, quality = c.c_float(), c.c_float(), c.c_float()
        check(lib.swmm_getMassBalErr(c.byref(runoff), c.byref(routing), c.byref(quality)))
        if rain or lateral or '[DWF]' in model:
            check(lib.swmm_report())
        if '[DWF]' in model:
            report = (folder / 'model.rpt').read_text().split('Flow Routing Continuity', 1)[1]
            assert '10^6 ltr' in report.splitlines()[0]
            hourly = '[PATTERNS]' in model
            if hourly:
                # Independent control: each hour's applied lateral inflow, not routed link flow.
                inlet = lib.swmm_getIndex(2, node_ids['00127'].encode('ascii'))
                side = lib.swmm_getIndex(2, node_ids['NORTH' if 'NORTH' in node_ids else 'B.02'].encode('ascii'))
                assert inlet >= 0 and side >= 0 and steps == 21601
                for hour, rate in enumerate([.006, .018, .012, .009, .015, .012]):
                    frame = 180 + 360 * hour
                    assert abs(lib.swmm_getSavedValue(306, inlet, frame) - rate) <= 1e-6
                    assert abs(lib.swmm_getSavedValue(306, side, frame) - side_rates[hour]) <= 1e-6
            else:
                assert steps == 3600
            for label, volume in [('Dry Weather Inflow', 324 if hourly else 54), ('External Inflow', 0)]:
                value, = [float(row.split()[-1])*1000 for row in report.splitlines() if label in row]
                assert abs(value - volume) <= 0.5
            assert abs(routing.value) < 1
            print('  hourly DWF 00:25' if hourly else '  constant DWF 00:25', field, routing.value, {item['id'] + ':' + item['kind']: col[149]
                  for item, col in zip(mapping, samples, strict=True)})
        if lateral:
            assert abs(routing.value) < 1 and steps == 3600
            print('  00:25', field, {item['id'] + ':' + item['kind']: col[149]
                  for item, col in zip(mapping, samples, strict=True)})
        return steps, times, samples, (runoff.value, routing.value)
    finally:
        check(lib.swmm_close())



def check_lateral_volume(folder):
    # Report rounds millions of litres to three decimals, equivalent to 1 m³.
    report = (folder / 'model.rpt').read_text().split('Flow Routing Continuity', 1)[1]
    assert '10^6 ltr' in report.splitlines()[0]
    total, = [float(row.split()[-1])*1000 for row in report.splitlines() if 'External Inflow' in row]
    upstream = 600 * 0.016 + 1200 * 0.012 + 600 * 0.011 + 1200 * 0.010
    side = 3600 * 0.011
    assert abs(total - upstream - side) <= 0.5


def rain_balance(folder, mixed):
    report = (folder / 'model.rpt').read_text().split('Flow Routing Continuity', 1)[0].splitlines()

    def depth(label):
        values = [float(line.split()[-1]) for line in report if label in line]
        assert len(values) == 1, (label, values)
        return values[0]

    precipitation = depth('Total Precipitation')
    evaporation = depth('Evaporation Loss')
    infiltration = depth('Infiltration Loss')
    runoff = depth('Surface Runoff')
    storage = depth('Final Storage')
    assert abs(precipitation - 3) < 0.001 and evaporation == 0
    assert abs(infiltration - (1.5 if mixed else 0)) < 0.002
    assert runoff > 0 and storage > 0 and abs(infiltration + runoff + storage - precipitation) < 0.002
    return precipitation, evaporation, infiltration, runoff, storage


negative_hash = '84e3ae9e58f86a0c20d50fc10d3d384e8b0f15c9a4a198ab8d4b5a86533b3f02'
assert sum(case['sourceHash'] == negative_hash for case in cases) == 1
for case in cases:
    negative = case['sourceHash'] == negative_hash
    for text, key in [('text', 'sourceHash'), ('normalized', 'solverHash')]:
        assert hashlib.sha256(case[text].encode('ascii')).hexdigest() == case[key]
    contract = source_contract(case['text'])
    rain = '[RAINGAGES]' in case['text']
    mixed = '[EVAPORATION]' in case['text']
    lateral = 'B.02 FLOW LATERAL' in case['text']
    # Fix the expected lateral sequence from the original fixture, even on normalized runs.
    side_rates = [.003] * 6
    if 'B.02 FLOW 0.003 Day_A' in case['text']:
        side_rates = [.0015, .0045, .003, .00225, .00375, .003]
    elif 'B.02 FLOW 0.003 Side_B' in case['text']:
        side_rates = [.0045, .0015, .003, .00375, .00225, .003]
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        steps, times, original, balance = execute(folder, case['text'], case['mapping'], 'id', contract, negative, rain, lateral, side_rates)
        if lateral:
            check_lateral_volume(folder)
        source_depths = rain_balance(folder, mixed) if rain else None
        n, stamps, converted, normalized_balance = execute(
            folder, case['normalized'], case['mapping'], 'solverId', contract, negative, rain, lateral, side_rates)
        if lateral:
            check_lateral_volume(folder)
        if rain:
            assert rain_balance(folder, mixed) == source_depths
    assert (steps, times) == (n, stamps)
    if negative:
        print('EXPECTED REJECTION original and normalized: 1 failed step of', steps)
        continue
    if 'TIMESERIES STAGE NO' in case['text']:
        assert len(times) == 359 and steps == 3600
        traces = {(asset['kind'], asset['id']): col
                  for asset, col in zip(case['mapping'], original, strict=True)}
        assert contract[-1]['C2'] == ['J2', 'OUT']
        # Midpoint of the 00:15 to 00:25 stage ramp, well above critical depth.
        assert abs(traces['node', 'OUT'][119] - (0.1 + 0.65) / 2) <= 1e-5
        assert abs(traces['link', 'C2'][119] + 0.03756210953) <= 1e-6
        assert traces['link', 'C2'][-1] > 0
    if case['sourceHash'] == '4128c22fc3f98c55e7781604b92027667836b134bce7d909e324c09b239f1f1b':
        pos = next(i for i, asset in enumerate(case['mapping'])
                   if asset['kind'] == 'link' and asset['id'] == 'C1')
        assert contract[-1]['C1'] == ['J1', 'J2']
        assert len(times) == 720 and steps == 7201
        assert original[pos].index(min(original[pos])) == 294
        assert abs(original[pos][294] + 0.003538619726896286) < 1e-8
    assert all(abs(actual - ref) <= 1e-5 for actual, ref in zip(normalized_balance, balance, strict=True))
    errors = {}
    for item, actual, ref in zip(case['mapping'], converted, original, strict=True):
        kind = item['kind']
        errors[kind] = max(errors.get(kind, 0), max(abs(x-y) for x, y in zip(actual, ref, strict=True)))
    assert all(error <= series_types[kind][2] for kind, error in errors.items())
    print(case['sourceHash'][:12], case['solverHash'][:12], steps, len(times)*len(original), errors)
    if rain:
        assert steps == 3600 and abs(balance[0]) < 0.5 and abs(balance[1]) < 1
        surfaces = {item['kind']: samples for item, samples in zip(case['mapping'], original, strict=True)
                    if item['kind'] not in ('node', 'link')}
        assert set(surfaces) == ({'rainfall', 'runoff', 'infiltration'} if mixed else {'rainfall', 'runoff'})
        interval = contract[1].total_seconds()
        rates = surfaces['rainfall']
        assert all(rate == (12 if 300 <= i * interval < 1200 else 0) for i, rate in enumerate(rates, 1))
        assert min(surfaces['runoff']) >= 0 and max(surfaces['runoff']) > 0
        if mixed:
            assert all(abs(loss - rate / 2) < 1e-5 for loss, rate in zip(surfaces['infiltration'], rates, strict=True))
        frame = int(900 / interval) - 1
        values = {f"{item['kind']} {item['id']}": samples[frame]
                  for item, samples in zip(case['mapping'], original, strict=True)}
        print('  00:15', values, 'runoff and routing continuity (%)', balance)
        print('  Precipitation, evaporation, infiltration, runoff and storage (mm)', source_depths)
