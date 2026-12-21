#!/usr/bin/env python3
"""Run the synthetic DYNWAVE case and emit SWMM's saved output samples."""
import ctypes as c
import csv
import sys
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUN_DIR = Path('/dev/shm/swmm-build')
RUN_DIR.mkdir(parents=True, exist_ok=True)
SWMM = Path('/dev/shm/swmm-build/libswmm5.so')
SWMM_COMMIT = '7952ca837988b1c32f791812eccc9fd64547e093'
START = datetime(2000, 1, 1)
SWMM_EPOCH = datetime(1899, 12, 30)
REPORT_STEP_S = 10

lib = c.CDLL(str(SWMM))
lib.swmm_open.argtypes = [c.c_char_p] * 3
lib.swmm_start.argtypes = [c.c_int]
lib.swmm_step.argtypes = [c.POINTER(c.c_double)]
lib.swmm_getIndex.argtypes = [c.c_int, c.c_char_p]
lib.swmm_getIndex.restype = c.c_int
lib.swmm_getValue.argtypes = [c.c_int, c.c_int]
lib.swmm_getValue.restype = c.c_double
lib.swmm_getSavedValue.argtypes = [c.c_int, c.c_int, c.c_int]
lib.swmm_getSavedValue.restype = c.c_double
lib.swmm_getError.argtypes = [c.c_char_p, c.c_int]
lib.swmm_getWarnings.restype = c.c_int


def ok(code):
    if code:
        b = c.create_string_buffer(1024)
        lib.swmm_getError(b, 1023)
        raise RuntimeError(f'SWMM error {code}: {b.value.decode()}')

negative = sys.argv[1:] == ['--nonconvergent']
reverse = negative or sys.argv[1:] == ['--reversal']
branched = sys.argv[1:] == ['--branched']
pervious = sys.argv[1:] == ['--pervious']
rain = pervious or sys.argv[1:] == ['--rain']
if sys.argv[1:] and not (reverse or branched or rain):
    raise ValueError('Use --pervious, --rain, --reversal, --branched or --nonconvergent')
inp = str(ROOT / ('reversal.inp' if reverse else 'dynamic-control.inp')).encode()
if negative:
    inp = str(ROOT / 'nonconvergent.inp').encode()
target = ROOT / ('reversal.csv' if reverse else 'native-samples.csv')
nodes = ['J1', 'J2', 'OUT'] if reverse else ['J1']
links = ['C1', 'C2'] if reverse else ['C1']
if branched:
    inp = str(ROOT / 'branched.inp').encode()
    nodes = ['J1', 'J2', 'OUT', 'EAST']
    links = ['C1', 'C2', 'C3']
    target = ROOT / 'branched.csv'
if rain:
    base = 'pervious' if pervious else 'rain'
    inp = bytes(ROOT / (base + '.inp'))
    nodes = ['J1', 'OUT']
    target = ROOT / (base + '.csv')
rpt = str(RUN_DIR / 'native.rpt').encode()
out = str(RUN_DIR / 'native.out').encode()
ok(lib.swmm_open(inp, rpt, out))
try:
    assert lib.swmm_getVersion() == 52004
    columns = [(304, lib.swmm_getIndex(2, name.encode())) for name in nodes]
    columns.extend((410, lib.swmm_getIndex(3, name.encode())) for name in links)
    if rain:
        columns.extend((code, lib.swmm_getIndex(1, b'S')) for code in (202, 205))
    if pervious:
        columns.append((204, lib.swmm_getIndex(1, b'S')))
    assert all(idx >= 0 for _, idx in columns)
    ok(lib.swmm_start(1))
    elapsed = c.c_double()
    while True:
        ok(lib.swmm_step(c.byref(elapsed)))
        if elapsed.value == 0:
            break
    ok(lib.swmm_end())
    warnings = lib.swmm_getWarnings()
    assert warnings == 0, warnings
    steps = c.c_long.in_dll(lib, 'TotalStepCount').value
    failed = c.c_long.in_dll(lib, 'NonConvergeCount').value
    print('Routing steps', steps, 'nonconvergent', failed)
    assert 0 <= failed <= steps and steps > 0
    assert (failed > 0) == negative
    periods = int(lib.swmm_getValue(6, 0))
    assert periods > 1
    rows = []
    for period in range(1, periods + 1):
        # Current date is saved as decimal days since 1899-12-30. SWMM
        # binary output timestamps carry a +1 ms serialization offset.
        raw_date = lib.swmm_getSavedValue(1, 0, period)
        timestamp = SWMM_EPOCH + timedelta(days=raw_date)
        rounded = SWMM_EPOCH + timedelta(seconds=round((timestamp - SWMM_EPOCH).total_seconds()))
        scheduled = START + timedelta(seconds=period * REPORT_STEP_S)
        assert rounded == scheduled, (period, timestamp, scheduled)
        timestamp = rounded
        rows.append((timestamp, *(lib.swmm_getSavedValue(prop, idx, period) for prop, idx in columns)))
    ok(lib.swmm_report())
finally:
    ok(lib.swmm_close())

if negative:
    print('Known failure reproduced, no reference samples published')
    sys.exit(0)
if rain:
    report = (RUN_DIR / 'native.rpt').read_text().splitlines()
    rainfall, = [float(row.split()[-1]) for row in report if 'Total Precipitation' in row]
    runoff, routing = [float(row.split()[-1]) for row in report if 'Continuity Error (%)' in row]
    assert abs(rainfall - 3) < 0.001 and abs(runoff) < 0.5 and abs(routing) < 1
    assert all(row[4] == (12 if 300 <= (row[0]-START).total_seconds() < 1200 else 0) for row in rows)
    assert max(row[5] for row in rows) > 0
if pervious:
    def depth(label):
        return float(next(line for line in report if label in line).split()[-1])

    assert depth('Evaporation Loss') == 0
    loss = depth('Infiltration Loss')
    routed = depth('Surface Runoff')
    stored = depth('Final Storage')
    assert abs(loss - 1.5) < 0.002
    assert routed > 0 and stored > 0 and abs(routed + stored - 1.5) < 0.002
    assert abs(loss + routed + stored - rainfall) < 0.002
    assert all(abs(row[6] - row[4] / 2) < 1e-5 for row in rows)
    print('Loss, surface runoff, final storage (mm)', loss, routed, stored)
if reverse:
    assert 'Convergence obtained at all time steps.' in (RUN_DIR / 'native.rpt').read_text()
    assert min(row[-1] for row in rows) < 0 < max(row[-1] for row in rows)
with target.open('w', newline='') as f:
    w = csv.writer(f, lineterminator='\n')
    extra = ['S_mm_h', 'S_runoff_m3_s'] if rain else []
    if pervious:
        extra.append('S_infiltration_mm_h')
    w.writerow(['elapsed_s', 'model_clock'] + [n+'_head_m' for n in nodes] + [l+'_signed_flow_m3_s' for l in links] + extra)
    for i, (timestamp, *values) in enumerate(rows):
        w.writerow([(i + 1) * REPORT_STEP_S, timestamp.isoformat(sep=' '), *(f'{v:.12g}' for v in values)])
print(f'SWMM 5.2.4 commit {SWMM_COMMIT}; saved_periods={periods}; warnings={warnings}')
print(target.name, min(row[-1] for row in rows), max(row[-1] for row in rows))
