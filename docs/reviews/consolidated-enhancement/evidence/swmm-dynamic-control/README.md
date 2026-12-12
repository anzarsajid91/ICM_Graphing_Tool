# EPA SWMM 5.2.4 DYNWAVE time-series reference

This synthetic case supplies an independent native reference for time-indexed
node hydraulic head and signed link flow. It uses a 100 m, 0.5 m circular
conduit from J1 (invert 1 m) to a free outfall at elevation 0 m, with a
time-varying inflow hydrograph. SWMM runs DYNWAVE routing with a maximum 5 s
routing step and writes results every 10 s. The conduit is oriented J1 to OUT;
`swmm_LINK_FLOW` is retained with its native sign.

## Predeclared comparison tolerances

For comparison with the browser solver on this identical synthetic model:

- report time: exact whole second after rounding SWMM's binary output timestamp
  (the engine offsets report time before serialization);
- J1 head: absolute difference at most 0.00001 m;
- C1 signed flow: absolute difference at most 0.000001 m³/s.

These are fixture-level parity thresholds, not general engineering acceptance
criteria. SWMM period 1 is at 00:00:10; the 359 saved periods span 10 through
3590 s. SWMM does not save the initial time-zero state or the terminal 3600 s
state in this run. The timestamp column is model clock time, not UTC.

## Native output

`native-samples.csv` contains all saved periods, with columns `elapsed_s`,
`model_clock`, `J1_head_m`, and `C1_signed_flow_m3_s`. Node head is obtained via
`swmm_getSavedValue(304, J1, period)` and signed conduit flow via
`swmm_getSavedValue(410, C1, period)`, after `swmm_end`. Saved model time comes
from `swmm_getSavedValue(1, 0, period)`, converted from decimal days since
1899-12-30 and rounded to the nearest second. Each rounded timestamp is checked
against the expected 10 s report schedule before writing the CSV.

Run output: SWMM version 5.2.4 / build 52004; 359 saved periods; zero warnings.
The first saved sample is head 1.02451550961 m and flow +0.000940871075727 m³/s
at 10 s. The last is head 1.05593860149 m and flow +0.00999999977648 m³/s at
3590 s. Flow stays positive in this case; the column is still signed and the
model does not exercise reversal.

## Reproduction

The original USEPA source is pinned at commit
`7952ca837988b1c32f791812eccc9fd64547e093` (SWMM v5.2.4). In the validation
workspace it was checked out at `/dev/shm/swmm`. The compiled shared library was
built with GCC 14.2.0 using the upstream solver C sources:

```sh
TMPDIR=/dev/shm gcc -O2 -fopenmp -fPIC -shared \
  -I /dev/shm/swmm/src/solver/include \
  /dev/shm/swmm/src/solver/*.c -lm \
  -o /dev/shm/swmm-build/libswmm5.so
python docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/run-native.py
```

`run-native.py` opens the input through the SWMM C API, runs the model, reads
the saved output series, checks warnings and report timestamps, and regenerates
`native-samples.csv`. Temporary source, library, report and binary output files
are kept outside the checked-in evidence directory. No imported engineering
data is used.
