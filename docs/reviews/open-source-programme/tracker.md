# Open-source enhancement programme tracker

Production and branch baseline on 2026-12-06: Hydra Bench v3.1.1,
`115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4`, protected PR #124.
Branch `research/open-source-enhancement`. Main and the public build agree.
Existing open maintenance PRs include #125 (Playwright), #107 (older Home
and verification correction), and separately owned dependency bump branches.
This programme leaves these branches intact.

## Verified baseline and programme stages

| ID | Requirement | Evidence and status |
| --- | --- | --- |
| OSS-01 | Release, repository and workspace baseline | Live v3.1.1 verified. Existing release regression and canonical 12/24 evidence retained. Current source and asset integrity documented in the v3.1.1 dossier. |
| OSS-02 | All 16 upstream candidates | Three non-overlapping research tasks underway. Engineering and product design assessments use separate contexts, preserving first-pass evidence before cross-review. |
| OSS-03 | Licensing and architectural gates | The active Pyodide, NumPy, pandas, Plotly, workbook and font resources are bundled. Runtime candidate admission remains independent of weighted score. No new dependency installed in this checkout. |
| OSS-04 | Offline baseline | Live guarded Chromium and Firefox could both open Home. Neither could open the lazily loaded network from Home after disconnection. Chromium could not reload offline. Firefox could reload the cached shell, with network schematic still unavailable. Zero registered service workers. See `offline-baseline.json`. |
| OSS-05 | Targeted prototypes | Offline prototype serves a fixed, integrity-checked allowlist from a development-only fixture outside the checkout. Graph candidate review tests ELK separately from native topology reduction. No production security evidence updated at this checkpoint. |
| OSS-06 | Selective integration and affected workflows | Pending browser and negative cache tests, independent review and exact-source approval if selecting the new service worker. |
| OSS-07 | Protected release and live verification | Pending. Production remains the reviewed v3.1.1 baseline. |

## Current priorities

1. Verify offline preparation, reload, lazy workspace loading, worker/WASM,
   import, analysis and export with synthetic data in Chromium and Firefox.
2. Preserve upstream versions, licence sources, package sizes and independent
   comparative results. Analyse each native alternative before promoting a
   library to a production dependency.
3. Reconcile both specialists' initial findings and carry only justified
   changes to the application candidate. A service worker is network-capable
   code and requires exact maintainer source and claim review.
4. Keep the same authoritative engineering engines, source topology,
   first-party deployment and protected Pages process.

No new production version or dependency is approved at this checkpoint.
