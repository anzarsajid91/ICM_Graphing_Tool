# Independent hydraulic engineering first pass

2026-12-21 UTC · PR #127 · `v3.2.0-rc.1` · `dfacd9ccc8b449b43b966ea43fbaa73807038048` · Reviewer A, separate AI engineering review context. The repository requests `gpt-6.2-sol` with high reasoning effort. The runtime exposes no independently verifiable resolved model or effort. This record precedes exchange with the product-design reviewer.

## Identity and scope

Git HEAD, loopback `http://127.0.0.1:8987/`, the served `build.json` and fixed asset tokens agree. `python scripts/release_integrity.py _site` verified 175 staged files and both staged workers' SHA-256 values match the source and reviewed registers. Exact browser observations use Chromium 140.0.7339.186 and Firefox 141.0. This reassessment carries the earlier independent engineering record at `99dd806890d386d1d64d095c975e7a5149e52230`, which also identified the production baseline `115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4` (`v3.1.1`). I have not rechecked deployment or authenticated settings in this pass. [Earlier engineering evidence](../v3.2.0-rc.1/technical-first.md)

SEC-87 is the only runtime delta from the reviewed candidate. Both checks run before reading `event.data`. They require a dedicated worker scope, a trusted `MessageEvent`, either an empty origin or the worker's own origin, a null source and zero ports. The existing browser owners use `Worker.postMessage` with structured payloads and, on file import, transfer ordinary `ArrayBuffer`s. An `ArrayBuffer` transfer does not create a `MessagePort`. The authoritative receiver's queue, operation dispatch, data validation, and data/result types are identical. Preview remains an optional display path, while Python owns the engineering result. Neither guard changes source schema, conversion, time support, tolerance, engineering formula, session format or report payload. The change to Pages adds the negative and positive channel test to verification without replacing an existing check. [Source change and rationale](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/dfacd9ccc8b449b43b966ea43fbaa73807038048)

The two workers retain fixed first-party resource loading from the pinned release. FastPath loads its parser core and replies through the worker. Python fetches the fixed staged manifest and package modules and writes user data to the browser-local filesystem; progress, results and errors go through the worker `postMessage`. The logical confidentiality claim evidence still applies to these workers. Browser request observations cover the exercised workflows, and hosting controls and CodeQL dispositions remain distinct checks. [Confidentiality contract](../../../SECURITY.md) · [SEC-87 tracker](../consolidated-enhancement/tracker.md#sec-87--integrate-approved-data-worker-checks)

## Independent expectations and direct scope

- For the CSV's `125, 250, 375 L/s` and the FDV's same flow plus `250, 500, 750 mm` depth and `0.75, 1.5, 2.25 m/s` velocity, expect exactly `0.125, 0.250, 0.375 m³/s`, `0.250, 0.500, 0.750 m`, and the original velocities at three one-minute samples. Expect the preview to render before authoritative readiness, every source to reconcile its metadata and units, and the source fingerprint and results to persist through a worker restart. The test selects genuine browser `File` objects through the actual import input. The recovery control uses the application's worker restart API with populated files.
- For Event Review's four samples from 00:01 to 00:04, the one-minute trapezoids from `[2, 1, 1.5, 1]` and `[1, 2.2, 1, 1]` m³/s give `240` and `252 m³` over `180 s`. A model peak one minute after the observed peak gives `+1 min`. At `60 mm/h` for three supported minutes the rain total is `3 mm`, as checked in the earlier numerical review. Expect the downloaded HTML to carry the reviewed source/scenario and evidence, distinguish the `300 s` full-window diagnostic, withhold stale or out-of-scope report evidence, and flag an ambiguous peak lag.
- For independent FDV and CSV role and unit control, expect `100 L/s = 0.1 m³/s`, `200 mm = 0.2 m`, `0.5 m/s = 0.5 m/s`, and distinct channel override keys before and after applying an assignment. Expect a local workspace JSON round trip to restore both source-channel sets with numerical parity.

## Workspace matrix and review boundaries

| Workspace | Evidence and interpretation |
| --- | --- |
| Home / project | Earlier direct review covered populated source registration, route navigation and project reopen. The imported-source registry is exercised through the current Data/Time Series normal entry point. |
| Data / Time Series and rainfall | Current direct import exercises both actual workers and numerical units. Event Review uses native R rainfall and five CSVs. Same-source trust and browser-local transfer are supported by the source and observed guarded requests. Broader file formats and clock conventions carry the earlier FDV audit evidence. |
| Spills / storage | Earlier direct populated readiness and annual spill source restore. Changes to worker eligibility were rechecked through real imports and applied mapping at the exact head. The thresholds, accumulation and storage methods were outside the runtime delta. |
| Network Schematic and results | Earlier 101-node graph and canonical traversal, five scoped layout modes, editable and publication exports, imported results and native solver routes. Current source comparison verifies the network and simulation code are unchanged. The current channel change is limited to the shared import/analysis workers. |
| Flow Survey | Earlier browser-local populated comparison established `24 m³` over `240 s`, `12 m³` over `120 s` asymmetric support and no volume diagnostic for disjoint support. Current worker smoke rechecks the transport and authoritative computation dependency. |
| Verification | Exact browser input, full and limited common-support diagnostics and event report, including tied peaks, duplicate/non-overlapping evidence and scenario freshness. |
| Hydraulic Calculations | Earlier populated curve, worksheet and report evidence, including an independent Darcy-Weisbach and static-head tolerance check. Exact diff excludes the hydraulic calculation and UI code. |
| Detriment | Earlier reference and 1,001-asset pagination/export controls. Exact diff excludes method, parser and presentation changes. |
| Reports | Exact current event and comparison report assertions and workspace export/reopen. The earlier separate native SWMM/EPANET report scope and printed source/units/sign/datum/valid-time checks carry forward. |
| About / IT Security | Earlier browser navigation, wording and confidentiality observations. Exact current source and claim evidence rechecked. Authenticated GitHub settings and production checks are separate. |

Earlier review limitations remain relevant for full-network Detailed label density, private material, unexercised dataset sizes, human or assistive technology, and wider solver or datum conditions. Restricted native SWMM and EPANET controls apply to their documented input families. ICM use remains review of supported exported results. [Engine and input scope](../../network-schematic.md#local-simulation-and-rainfall-profiles) · [Prior exact-head disposition](../v3.2.0-rc.1/technical-final.md)

## Source tests passed

`python scripts/verify_data_confidentiality.py` checked 20 approved network-capable sources and 34 pinned browser dependency files. `python -m unittest discover -s tests/privacy -v` passed 30 tests. `node web/tests/privacy-network-unit.mjs` passed request contracts. `node web/tests/data-worker-channel-unit.mjs` passed for both workers. `node web/tests/fastpath-equivalence.mjs` passed on the repository FM7413 and synthetic CSO controls. `python scripts/verify_security_claims.py` matched claim structure and evidence digests. Shared-memory scratch was used because the local sandbox could not create its `/tmp` filesystem marker on the full overlay. The checked source and request assertions were the exact repository versions.

## Exact-head browser results

Each entry used the repository request guard with the exact candidate token and records zero observed violations. Both browsers also checked page errors where the harness observes them.

| Journey | Chromium fixed requests | Firefox fixed requests | Observed outcome |
| --- | ---: | ---: | --- |
| `import-handoff.mjs` | 180 | 176 | Both actual versioned workers handled the two selected synthetic files. Both sources matched the expected units and values in preview and the authoritative reply. The first source painted before Python validation. SHA-256 fingerprints matched an independent digest. Worker restart restored source access and the analytical result. |
| `verification-event-review-smoke.mjs` | 108 | 106 | Actual six-file intake and analysis produced expected peaks, `240/252 m³`, `+1 min` and exact `180 s` of common support. Downloaded report carried scenario, source names and support, and distinguished the `300 s` full window. It withheld an incompatible or stale review. |
| `per-series-units-smoke.mjs` | 106 | 104 | Both imported formats produced the expected SI graph values. Unit overrides remained per channel, draft mapping stayed separate from the applied assignments, and the local JSON export restored six overrides and both source-channel value sets. |
| `fastpath-gap-hover-smoke.mjs` | 30 | 31 | Supplementary synthetic renderer control preserved explicit missing samples, extrema, zoom behavior, unrelated samples, hover subscribers and canonical handoff under an alternate browser timezone. |

The first Firefox supplemental probe encountered an invalid URL in my initial Playwright worker-event observer. The corrected harness captured versioned worker-resource URLs from actual context requests and completed on Firefox. The repository guard and application stayed intact. The supplemental harness, per-browser logs and local outputs are under `/dev/shm/tech87/` and are temporary. The three other suites are repository tests. Both revision variables were set for the version-aware guard. [Repository browser suites](../../../web/tests/) · [Prior workspace and tolerance evidence](../v3.2.0-rc.1/technical-first.md)

## First-pass disposition

**Approve the engineering review of `dfacd9ccc8b449b43b966ea43fbaa73807038048` within the documented restricted release scope.** I found no release-blocking engineering defect in the worker guards or the exercised workflows. Final engineering disposition follows the prescribed exchange. Protected checks, authenticated security and owner dispositions, and production verification remain release gates.
