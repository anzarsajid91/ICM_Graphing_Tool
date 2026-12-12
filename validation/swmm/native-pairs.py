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


def execute(folder, model, mapping, field, contract, negative):
    start, interval, span, endpoints = contract
    node_ids = {a['id']: a[field] for a in mapping if a['kind'] == 'node'}
    path = folder / 'input.inp'
    path.write_bytes(model.encode('ascii'))
    check(lib.swmm_open(bytes(path), bytes(folder / 'model.rpt'), bytes(folder / 'model.out')))
    try:
        columns = []
        for item in mapping:
            node = item['kind'] == 'node'
            index = lib.swmm_getIndex(2 if node else 3, item[field].encode('ascii'))
            assert index >= 0
            if not node:
                for prop, original in zip((401, 402), endpoints[item['id']], strict=True):
                    expected = lib.swmm_getIndex(2, node_ids[original].encode('ascii'))
                    assert expected >= 0 and lib.swmm_getValue(prop, index) == expected
            columns.append((304 if node else 410, index))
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
            return steps, [], []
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
        return steps, times, samples
    finally:
        check(lib.swmm_close())


negative_hash = '84e3ae9e58f86a0c20d50fc10d3d384e8b0f15c9a4a198ab8d4b5a86533b3f02'
assert sum(case['sourceHash'] == negative_hash for case in cases) == 1
for case in cases:
    negative = case['sourceHash'] == negative_hash
    for text, key in [('text', 'sourceHash'), ('normalized', 'solverHash')]:
        assert hashlib.sha256(case[text].encode('ascii')).hexdigest() == case[key]
    contract = source_contract(case['text'])
    with TemporaryDirectory() as tmp:
        steps, times, original = execute(Path(tmp), case['text'], case['mapping'], 'id', contract, negative)
        n, stamps, converted = execute(Path(tmp), case['normalized'], case['mapping'], 'solverId', contract, negative)
    assert (steps, times) == (n, stamps)
    if negative:
        print('EXPECTED REJECTION original and normalized: 1 failed step of', steps)
        continue
    if case['sourceHash'] == '4128c22fc3f98c55e7781604b92027667836b134bce7d909e324c09b239f1f1b':
        pos = next(i for i, asset in enumerate(case['mapping'])
                   if asset['kind'] == 'link' and asset['id'] == 'C1')
        assert contract[-1]['C1'] == ['J1', 'J2']
        assert len(times) == 720 and steps == 7201
        assert original[pos].index(min(original[pos])) == 294
        assert abs(original[pos][294] + 0.003538619726896286) < 1e-8
    errors = {'node': 0, 'link': 0}
    for item, actual, ref in zip(case['mapping'], converted, original, strict=True):
        kind = item['kind']
        errors[kind] = max(errors[kind], max(abs(x-y) for x, y in zip(actual, ref, strict=True)))
    assert errors['node'] <= 1e-5 and errors['link'] <= 1e-6
    print(case['sourceHash'][:12], case['solverHash'][:12], steps, len(times)*len(original), errors)
