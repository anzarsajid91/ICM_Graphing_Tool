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

## SIM-02 reversing control

Before executing the second case, require exact scheduled seconds, absolute head error ≤1e-5 m for each node and signed flow error ≤1e-6 m³/s for both conduits. Require forward and reverse samples on the outlet pipe during the rise and fall of the imposed boundary stage. Keep the same input endpoints throughout. Require zero solver warnings. The downstream conduit deliberately precedes the upstream one in the input. The nominal profile must cover 180 m and preserve the 0.05 m invert drop at the junction.

Run `python run-native.py --reversal` from this directory. The earlier exploratory case (5 s routing, 1.5 m peak stage) gave zero warnings but 1.80% nonconverging steps and was excluded. The stored control has a different pipe size, inflow and boundary condition. It tests flow reversal without that instability. It is not a claim that reducing the step alone corrects the previous case.

With 1 s routing, 0.9 m pipes and peak stage 0.65 m, the native report explicitly confirms convergence at all steps. Both browser runs matched 359 saved instants for J1, J2 and OUT head and both signed flows. The largest absolute differences were 5.0e-13 m and 4.6e-13 m³/s against the printed CSV. Routing continuity error was +0.373%. C1 had 38 negative samples, C2 had 65. At 00:20:00 the upstream flow was +0.01440401 m³/s while the outlet flow was −0.03756211 m³/s. The arrows in the route description always indicate input order. No intermediate water level is inferred.

[Rendered profile](chromium-reverse-export.png) · [Firefox view](firefox-reverse.png) · [Source CSV](reversal.csv)

## Step counter and title regression

The test-only wrapper reads TotalStepCount and NonConvergeCount from the pinned engine after swmm_end. The native reference reads those same symbols using ctypes, independently of the browser implementation. The unmodified reference outputs remained byte-identical. Neither an absence of warnings nor the sentence in the native report establishes a zero failure count.

| Control | Steps | Failed | Browser and native |
|---|---:|---:|---|
| dynamic-control.inp | 721 | 0 | Match |
| reversal.inp | 3600 | 0 | Match |
| nonconvergent.inp | 721 | 13 | Match, reject profile |

Run `python run-native.py --nonconvergent` to reproduce the negative control. The title intentionally quotes the optimistic report sentence. Reading the report with a substring search would produce a false positive. The negative control is for automated diagnostic verification only. The UI accepts neither it nor arbitrary models.

## SIM-05 two discharge destinations

Predeclared acceptance uses the same whole-second time index and absolute tolerances (1e-5 m head, 1e-6 m³/s signed flow) on every saved sample for all four nodes and three conduits. Require zero engine warnings and failed steps. The two paths must be explicitly chosen from the same source J1 through J2 to OUT (C1,C2, 180 m) or EAST (C1,C3, 235 m). Neither profile may include its sibling pipe or substitute its downstream boundary. Changing source must invalidate both the route and the pending export.

Run `python run-native.py --branched` against the pinned native library, then run the three checks in validation/swmm. The native run had 3,600 converged steps and zero warnings. In each browser 359 frames gave 2,513 scalar comparisons, with maximum absolute errors below 5e-13 m and 5e-13 m³/s against the CSV. At 00:20 C1 carried +0.01249144 m³/s while C2 carried −0.04533194 m³/s and C3 +0.00495623 m³/s. These are signed saved link results, not an instantaneous junction balance. Boundary heads differ (OUT 0.375 m, EAST 0.096216 m). The branch screenshots and exported SVGs show this same instant. Routing continuity error was +0.083% over the run. Only the named synthetic model is qualified here. Confluences, multiple upstream roots, cyclic networks and unsupported boundary types remain outside this validation adapter.

## SIM-10 · embedded rainfall

One 1 ha fully impervious test surface draining to J1, 12 mm/h for three five-minute intervals starting 00:05. Explicit zero entries cover all remaining intervals. Expected rainfall = 0.003 m × 10,000 m² = 30 m³. Require native precipitation depth within 0.001 mm of 3 mm, absolute runoff continuity error below 0.5%, routing below 1%, zero warnings and zero unconverged steps. Compare all available native head, link and runoff samples at 1e-5 m and 1e-6 m³/s, saved rainfall rate at 1e-5 mm/h. Compare the source total separately from saved output samples. No interpretation of gaps as dry time.

Run `python run-native.py --rain` then validation/swmm/{contract,browser,profile-check}.mjs using the documented local servers. Native SWMM 5.2.4 recorded 3.000 mm precipitation, 2.643 mm runoff and 0.357 mm final storage (rounded depths). Runoff continuity error 0.000% and routing error −0.709% are different measures. All 3,600 routing steps converged and no warnings were emitted. 359 output instants, no fabricated final sample. This fully impervious case does not qualify infiltration.

Chromium and Firefox each matched 1,795 values against rain.csv. Maximum absolute differences were 4.94e-12 m for head, 5.00e-14 m³/s for flow and runoff (rounded up) and zero for rain rate. At 00:10 the rate is 12 mm/h and runoff is 0.00719776 m³/s. At 00:20 the rate is zero, runoff is 0.02454982 m³/s and C1 flow is 0.02387883 m³/s. See the [Firefox export](firefox-rain-export.png). These are distinct saved quantities. Ten malformed controls include missing wet and dry samples, unsupported intensity interpretation, external file and incorrect outlet.

## SIM-11 · mixed surface with infiltration

Predeclared checks against pinned native SWMM 5.2.4. Use the same storm and outlet as SIM-10, now with 0.5 ha pervious and 0.5 ha impervious. Explicit constant zero evaporation, Horton initial and final capacities 15 mm/h, no run-on or surface transfer. The 12 mm/h storm is supply-limited on pervious ground. Expected infiltration 0.003 m × 5,000 m² = 15 m³, equivalent to 1.5 mm over the whole hectare. During steady rainfall expect 6 mm/h catchment-average infiltration. Expect 1.5 mm runoff plus residual storage. Tolerances 0.002 mm on rounded depth balances, 1e-5 mm/h on rates, 1e-5 m on head and 1e-6 m³/s on flow. Require zero engine warnings, zero failed steps, absolute runoff error below 0.5% and routing error below 1%. Do not infer integrated losses from sampled intensities at transition times.

Run `python run-native.py --pervious` and the SWMM contract, browser and profile checks. At 00:10 native and both browser engines report 12 mm/h rain, 6 mm/h catchment-average infiltration and 0.00628156 m³/s runoff. The 6 mm/h is an area-weighted rate, not a soil parameter. At 00:20 rain and infiltration are both zero and runoff remains 0.01512448 m³/s. [Rendered mixed-surface SVG](chromium-pervious-export.png).

Native reported 3.000 mm rain, zero evaporation, 1.500 mm infiltration, 1.422 mm surface runoff and 0.078 mm final storage over the whole hectare. Rounded volumes are 30, 0, 15, 14.22 and 0.78 m³ respectively. Runoff and routing continuity errors were 0.000% and −0.368%. All 3,600 routing steps converged with zero warnings. Compared all 2,154 scalar values per browser across 359 saved instants. Absolute errors below 5e-12 m head and 5e-14 m³/s flow, zero for both rates. This case only tests constant capacity in excess of rain supply. Variable infiltration and ponding are outside the fixture contract.
