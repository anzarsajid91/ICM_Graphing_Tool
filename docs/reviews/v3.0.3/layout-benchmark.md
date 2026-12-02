# Synthetic layout comparison

Run `node web/tests/network-layout-benchmark.mjs` locally; five timed iterations after one warm-up, median reported. The 101-node/101-link synthetic reference is projected to 11 points/11 connectors by the current engineering projection. Other graphs are deterministic synthetic binary-branch, branch with return loops, and dense cross-links. Timings below are one Node run in the shared-memory worktree, in milliseconds, not performance guarantees.

| Case (projected points / connectors) | Before | Indexed scoring | Selected quality (obstructions / crossings / overlaps / bends) |
|---|---:|---:|---|
| Reference (11 / 11) | 2.1 | 1.9 | 0 / 0 / 0 / 14 |
| Branch (100 / 99) | 21.8 | 15.6 | 0 / 0 / 0 / 196 |
| Loop (100 / 107) | 26.2 | 19.9 | 0 / 243 / 102 / 246 |
| Dense (60 / 226) | 81.1 | 45.2 | 0 / 362 / 321 / 780 |

The existing SCC balanced and source-membership backbone alternatives were both measured. On the dense case the balanced alternative scored 0 / 375 / 318 / 776; the selected backbone reduced crossings to 362, at the cost of three overlaps and four bends. The comparator prioritizes obstructions, crossings, overlaps, then bends; crossings count strict interior perpendicular intersections and exclude links sharing an endpoint. It does not claim to measure visual legibility or hydraulic correctness. The loop and dense results show substantial remaining congestion.

The change indexes candidate segment and symbol intersections for the same exhaustive scoring convention; it does not change the placement, routes or ordering rule. `network-layout-quality-unit.mjs` checks 30 deterministic synthetic geometries against an independent exhaustive oracle, including long segments, negative coordinates and shared endpoints. Existing layout tests cover deterministic output, components, orthogonal connectors, pinned positions and manual waypoints. Timing varies with hardware and graph shape; there is no timing assertion.

ELK layered offers direction, port constraints, cycle breaking, crossing minimization and orthogonal routing, but is not installed in this worktree. No measured ELK result is available, so this comparison does not assert it is better or worse. Introducing it would require a locally supplied and reviewed dependency, mapping uncertain directions and manual geometry, and equivalent synthetic quality, browser and confidentiality evaluation. The dependency-free SCC alternatives remain in use.
