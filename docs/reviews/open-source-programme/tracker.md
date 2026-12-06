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

## Durable development checkpoint

The 16-candidate first-pass and cross-review evaluation was committed in
`d0395a2`; native dashboard actions were implemented in `6922d4e`.
The dashboard's existing synthetic import and navigation journey passed
guarded Chromium and Firefox (143 and 133 fixed requests).
ELK remains a research-only geometry option after the independent dense
crossing and timing regression; no OSS dependency was added.

The unapproved application changes are recorded as a nonexecuted text
patch `pending-offline-implementation.patch` against
`6922d4e1079ff94720f9e94e3421d4e1b0acfd85`. They are deliberately
outside the commit's executable tree. Apply the saved patch to a clean
checkout only after checking the base and `git apply --check`.
Nothing in the security approval or claim evidence register was changed.
The existing guard correctly flags the pending three network-capable
sources. Claim-bound build, policy, scanner and new staging evidence
must be reviewed along with them before the combined release build.

The Pages-style development fixture passed guarded Chromium and Firefox
on fully disconnected relaunch. Both imported the synthetic 101-node
network, switched projection, exported a PNG, booted the canonical
worker and calculated one spill of 0.25 hours per channel. The fixed
inventory contained 155 resources only, before and after data workflows.
Scoped removal preserved unrelated browser storage. Guarded browser
observations were 145 and 142 requests with zero violations.

During interrupted update testing a corrupt synthetic release was
rejected, with the previous controlled tab still coherent. The
subsequent browser update observer timed out waiting for its terminal
event. An independent Node handler simulation passed the two-release
coherence logic. Complete the actual two-release browser lifecycle
check and exact specialist reassessment before advancing to protected
approval and deployment. The environment halted both follow-up
specialist contexts at their model usage limit before final reassessment.

## Additional user steering and test recovery

The user asked to consider Dex's findings and its planned coordinate
conversion. They reported that Dex saved a private Markdown file.
No copy was identifiable in the accessible repository and workspace
records. The independently researched [coordinate discovery](coordinate-conversion.md)
is recorded without attributing it to Dex. It adds a bounded future
geographic transformation assessment without editing schematic or
hydraulic source semantics.

The interrupted two-release browser test was corrected to observe the
actual waiting worker registration state. Both Chromium and Firefox
then passed corrupt update rejection, continued coherent use of the
old release by existing tabs, failure of a wrong-version request,
offline relaunch on the new verified release, cleanup after activation
and a failed fresh install with a retry affordance. No application
source changed between the recovered test and the saved pending patch.
[Recorded result](prototype/two-release-activation.json).

Next: obtain explicit maintainer review for the exact pending source
and claim evidence fingerprints in `prototype/pending-security-sha256.txt`.
Then apply the saved patch at its recorded base, update reviewed records,
build normally with both gates enabled, obtain the unavailable final
expert reassessments, and complete protected CI and production verification.
