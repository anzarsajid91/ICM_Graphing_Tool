# Dex assurance handoff

For Workstream D in the consolidated release. Reconcile these findings against the current candidate and record evidence at its exact revision. This is an evidence addendum, not a replacement goal or release approval.

- **HA-VF-001-RPT (P2, confirmed on v3.1.1):** Event Review shows the selected storm, but the opened report omits it. Export selected storm identity and time window, common support as a numerator and denominator, missing vs manually excluded time, peak flows, signed lag or an explicit tied-peak state, and matched-support volumes. Keep event results distinct from full-period scatter. Reuse the isolated candidate fix and retest on the integrated head.
- **HA-VF-001-QTY (live scoped pass, P3 wording):** Flow vs depth was rejected and the old comparison did not appear as current in the exported report. Name the actual incompatible quantities and units in the error. Keep depth-vs-level datum guidance for that distinct case.
- **Shared analysis window (browser replay pending):** Generate a full comparison, narrow its bounds without rerunning, and verify the report no longer presents the old result as current. Re-run, open the export and verify its support and metrics match the narrowed window; clear the bounds and verify recovery. The exact-release calculation matched an independent reference; browser invalidation has not yet been verified.
- **Network schematic:** Retest empty-state import guidance, trace and direction, PNG readability and large-network panning. Pin and unpin assets, rebuild from the original graph, and verify branches, loops, parallel routes, outfalls and source-pipe lineage remain intact.
- **Coordinate conversion:** Verify each supported route against independent controls. Require source CRS and axis confirmation, preserve row order and IDs, flag invalid rows and check copy/export. No base maps or coordinate uploads.
- **Spills:** Exact-release synthetic checks covered month crossing and incomplete volume. Populated live import through opened export remains unverified.

Keep the current unified release goal and existing protected review gates.