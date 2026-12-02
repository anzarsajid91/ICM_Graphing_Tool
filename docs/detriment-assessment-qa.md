# Detriment Assessment QA

This release adds report comparison through Data Sources, with Flooding, Level and Spill assessment tabs. Scenario A is baseline and B is proposed. Report tables are isolated from hydraulic series and Data Health; existing storage calculations are unchanged by the feature.

## Engineering acceptance

- Flood volume 2→8 m³ at tolerance 5 produces +6 m³ detriment. Equality is within tolerance; new flooding remains a separate flag.
- Level 99.35→99.65 m with ground 100 and minimum freeboard 0.5 produces a +0.30 m rise and new freeboard breach (0.65→0.35 m). Existing breaches improving remain risk evidence.
- Spill count 12→15 and actual duration 18→22 h produce independent +3 spills/+4 h. Reduced count with longer duration is mixed risk.
- Missing assets never become zero. Invalid numeric evidence remains unresolved. Duplicate summary IDs, incompatible dimensions/datums and known conflicting spill statistics are rejected.
- Detail rows use ISO or day/month/year in a common model clock. Start/end are required, and rows outside or crossing the declared period are blocked pending period-specific attribution. An exact end at the exclusive period boundary is valid.
- Optional ground and detail sources retain fingerprints, mappings, units and datum in exports. Workspace restore/reupload relinks unique fingerprints even after renaming; results require recalculation.

## Independent review

A fresh whole-branch reviewer found six Important issues, all addressed with observed failing regression tests before fixes: physical dimensions, inline ground datum, spill statistics semantics, detail period boundaries, export provenance and approved visuals/filters. A filename-dependent relinking finding was also addressed. No Critical finding remained. No second author-only review substituted for that independent pass.

## Validation

- Python: 198 tests and 9 subtests pass.
- Browser unit regressions: runtime, report/graph, spill evidence, rainfall, registry, FastPath and new detriment tests pass.
- FastPath/Python reference-data equivalence passes.
- Real-world EDM/Flow Survey reference workflows pass all 17 acceptance checks, with 9 monitors and immutable raw sources.
- Pages package stages all 42 Python modules and versioned new assets.
- Rendered acceptance remains a required CI gate: all three report workflows, mapping/paste, named filters, paired/section/timeline plots, CSV/HTML, stale results, restore/rename/removal and responsive containment. Existing Chromium workflow, Firefox shell and baseline-performance jobs remain enabled.
- Post-deployment verification runs both the existing full smoke and new detriment smoke against the exact deployed main revision.

Native user ICM exports are now supplied and covered by [the reference validation contract](icm-buddy-reference-validation.md): worst-case Level (41 rows), worst-case Volume (18 rows), and statistical spill detail (124 rows). Explicit mapping and engineering confirmations remain required for unfamiliar exports. Physical event rows are not automatically converted to UK12/24 counts.

## Hydra Bench ID selection and About

Each detriment tab stores an independent draft and applied list. Apply accepts
newline, comma, semicolon, tab or unambiguous horizontal space lists, and quoted
IDs containing separators. Copied grids detect ID headings; ambiguous columns
require an explicit selection. IDs remain strings with exact, case-sensitive
matching. Duplicates are removed; requested, found and absent IDs are reported.
Missing-scenario rows retain their original unresolved evidence.

The applied selection scopes the table, charts, summary figures, selected-asset
evidence and CSV/HTML exports. Editing a draft alone does not change results.
Clear restores the prior table filter and sort. Saved workspaces preserve every
tab's list. No matches produce an empty view; the full population is never used
as a fallback. Existing calculations remain authoritative and unmodified.

Local checks cover parser edge cases, all three tabs, filtered chart arrays and
exports, absent IDs, draft/Apply/Clear, persistence and source removal. Native
reference browser acceptance and the existing shell acceptance also pass. About
sits above the file list and contains six workspace summaries, working workspace
links, and Built by Anzar Sajid. Desktop and mobile views were inspected.

### Incomplete spill summaries and filtered exports

For comparable summaries, Hydra Bench assesses paired count and paired actual duration independently. A blank or invalid cell leaves its criterion unavailable. A duration-only export requires the user to identify it as a spill summary and map actual total duration. Exceedance detail retains its explicit counting-mode requirements.

| Combined policy | One supported criterion with the other unavailable |
| --- | --- |
| Either criterion | A strict breach of its own tolerance establishes detriment. A known increase up to and including tolerance remains a criterion-level risk, with the overall decision unresolved. |
| Count primary | A supported count decides the overall status. Duration-only evidence stays visible with its own status and leaves the overall status unavailable. |
| Legacy | A known positive count change establishes detriment under the original sign rule. Other incomplete comparisons leave the overall status unavailable. |

Incomplete evidence and adverse results may concern the same asset. The unresolved filter includes that asset even when its overall status is detriment. CSV and HTML retain both criteria and their supporting values.

Assessment CSV and HTML cover the assessment's applied asset-ID scope. Filtered CSV and HTML cover the rows displayed after ID selection, status filter and search. Each exported overview figure ranks up to twenty comparable changes within that export scope. A row with an unavailable count can still appear in the actual-duration figure and the asset table. A selected-asset figure appears only when its asset belongs to the filtered export.

Run `PYTHONPATH=src python -m pytest tests/unit/test_detriment*.py`, `node web/tests/detriment-unit.mjs` and `web/tests/detriment-decision-export-smoke.mjs` using the standard Playwright preview configuration in both supported desktop browsers.
