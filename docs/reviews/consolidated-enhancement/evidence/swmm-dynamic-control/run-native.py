#!/usr/bin/env python3
"""Run the synthetic DYNWAVE case and emit SWMM's saved output samples."""
import ctypes as c
import csv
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

inp = str(ROOT / 'dynamic-control.inp').encode()
rpt = str(RUN_DIR / 'native.rpt').encode()
out = str(RUN_DIR / 'native.out').encode()
ok(lib.swmm_open(inp, rpt, out))
try:
    assert lib.swmm_getVersion() == 52004
    node = lib.swmm_getIndex(2, b'J1')
    link = lib.swmm_getIndex(3, b'C1')
    assert node >= 0 and link >= 0
    ok(lib.swmm_start(1))
    elapsed = c.c_double()
    while True:
        ok(lib.swmm_step(c.byref(elapsed)))
        if elapsed.value == 0:
            break
    ok(lib.swmm_end())
    warnings = lib.swmm_getWarnings()
    assert warnings == 0, warnings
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
        head = lib.swmm_getSavedValue(304, node, period)
        flow = lib.swmm_getSavedValue(410, link, period)
        rows.append((timestamp, head, flow))
    ok(lib.swmm_report())
finally:
    ok(lib.swmm_close())

with (ROOT / 'native-samples.csv').open('w', newline='') as f:
    w = csv.writer(f, lineterminator='\n')
    w.writerow(['elapsed_s', 'model_clock', 'J1_head_m', 'C1_signed_flow_m3_s'])
    for i, (timestamp, head, flow) in enumerate(rows):
        w.writerow([(i + 1) * REPORT_STEP_S, timestamp.isoformat(sep=' '), f'{head:.12g}', f'{flow:.12g}'])
print(f'SWMM 5.2.4 commit {SWMM_COMMIT}; saved_periods={periods}; warnings={warnings}')
print(f'CSV: {ROOT / "native-samples.csv"}; periods=1..{periods}; model clock=10..{periods * REPORT_STEP_S}s')
print(f'first={rows[0][0].isoformat()} model clock head={rows[0][1]:.12g} m flow={rows[0][2]:.12g} m3/s')
print(f'last={rows[-1][0].isoformat()} model clock head={rows[-1][1]:.12g} m flow={rows[-1][2]:.12g} m3/s')
