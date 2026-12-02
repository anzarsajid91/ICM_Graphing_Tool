# Detriment corrective evidence

The Detriment source reviewed here is in commit `4dcd65b`. The UI file SHA-256 is `e3566c25fcf46489fdc84787fbc33eca4670038866681e394c41cbb8a9483555` and the Python file SHA-256 is `e1e9ac28bb216374253f09ff22fa5ab8ed302f4cbdae046d5170ce10aba002c3`. These are implementation checks using a development build labelled v3.0.2-preview with resource token `local`. Candidate approval requires the two independent exact-head reviews and the protected release checks.

| Finding | Engineering outcome | Reproduction |
| --- | --- | --- |
| DE-03 | With matching scopes and zero tolerances under the either-criterion policy, COUNT has a +3 count detriment and unavailable duration. DURATION has a +2.25 h duration detriment and unavailable count. COMPLETE has both. The summary reports three adverse and two incomplete assets. The unresolved filter retains COUNT and DURATION. | Import the two A-TECH spill CSVs from the v3.0.1 technical dossier. Select summary, identical periods and template, then calculate. |
| DE-15 | The current-view HTML chart and table both contain only A-CROSS-ID-001 at +7 m³. The +1 and zero-change assets are absent. Spill figures use their own comparable subsets of the two filtered rows, preserving independent duration and count coverage. | Follow the guarded UI steps in `web/tests/detriment-decision-export-smoke.mjs`. Inspect the embedded PNG outside the report. |
| DE-13 | At 1024 px, Assessment CSV, Assessment HTML, Filtered CSV and Filtered HTML have visible scope/format labels. All remain keyboard accessible. Full and filtered selections are exercised with and without an applied ID list. | Use `web/tests/detriment-smoke.mjs` and the scoped-export regression. |

## Executed checks

- `PYTHONPATH=src python -m pytest tests/unit/test_detriment*.py` passed 78 tests. The original count-only breach returned Unavailable before the change. The new cases cover all policies, exact tolerances, missing values and confirmed single-statistic summary mappings.
- `node web/tests/detriment-unit.mjs` passed the shared scope, typed register, selection, status, source and CSV protections.
- The preserved 8313 preview used the two file hashes above. The original desktop regressions and native reference export pass are recorded in [Chromium](hb-dt-reg-chromium.log), [Firefox](hb-dt-reg-firefox.log) and [reference checks](hb-dt-reg-reference.log).
- The focused 8312 run reproduced the expected cohort and partial criteria in both browsers with zero page errors and zero guard violations (106 Chromium and 101 Firefox requests). That preview preceded the additional single-column import change. A separate Firefox run against 8313 timed out at source readiness while several browser suites shared the environment. This is recorded independently of the successfully completed regressions.

The actual filtered chart contains one labelled red bar ending at +7 m³, with its 5 m³ tolerance line and signed volume axis. The 1024 px Firefox capture shows four legible export controls and the overlapping adverse/incomplete assessment totals. The corresponding images are [Chromium chart](chromium-filtered-change.png), [Firefox chart](firefox-filtered-change.png), [Chromium workspace](chromium-independent-criteria.png) and [Firefox workspace](firefox-independent-criteria.png). The dataset and exports are synthetic.
