# Data / Time series workflow checkpoint

PR #127 remains a draft at `5c204df78c17ad5315256630c453a595c18ff035`.
The local integrated package started from `dbc5980cdd32e15d41df9649f243147b7bbc2f0c`.
Production remains v3.1.1 at `115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4`.

The Source pool keeps file import, validation, diagnostics and source removal.
The former Import Review role staging table used the same role selectors as
**Assign & interpret series**. The former automatically open source-unit
table and selected-series controls updated the same source-channel record.
The assignment step is now the only place to select roles. It shows selected
channel interpretation first and offers a closed **Interpret unassigned
channels** disclosure for other channels, including unclassified rainfall.
Selected FDV channels are expanded by typed source key and excluded from
the disclosure. The new pending indicator distinguishes a changed picker
from the applied mapping. Optional rainfall event settings open on demand.

The existing Comparison Readiness component remains authoritative for
paired statistics. The earlier global checkbox was removed by the shared
readiness work. A matching named project clock with zero offset verifies
automatically when valid timestamps support the pair. An unclear clock
requires review of source records and a confirmation scoped to the exact
pair, interpretations and applied offset. Differently declared clocks and
other known timing conflicts block paired metrics. Unit conversion, support,
quantity, datum and exclusion checks remain in effect. A blocked scenario
row now explains the reason and opens the existing comparison review for
that scenario. It expands collapsed Data setup and moves focus to the
shared review. Unsupported paired metrics show the support reason.

## Local evidence

- Synthetic before-and-after views captured at 1440 px. The captured setup
  surface measured 1,960 px high before and 1,421 px after at the same
  viewport, a reduction of 539 px. The same fixture used observed flow,
  model flow/depth and a 26-channel unassigned source. The unassigned
  editor's Next and Previous controls moved between 25 and one channel.
  The after state was also captured at 390 px.
  [Before](before-1440.png) · [After](after-1440.png) · [390 px](after-390.png)
- Twelve readiness, runtime, rainfall and privacy unit tests passed.
  Chromium and Firefox exercised the integrated interpretation workflow,
  including unchanged canonical FDV/CSV values, independent display units,
  role reassignment and JSON workspace restore.
- The calibration and spill smoke passed in Chromium and Firefox, including
  empty-statistics withholding, zero RMSE, R² and NSE of 1 on the compatible
  synthetic pair, blocked conflicting clocks and statistics refreshed after
  confirmation of the unknown-clock pair. The tests reopened collapsed
  setup through the affected scenario, checked focus and verified the
  independent year-crossing spill counts and durations. The request guard
  observed 108 Chromium and 106 Firefox requests with zero violations.
- The populated Verification workflow passed in both browsers, checked
  responsive assignment controls at 1440, 1024, 768 and 390 px, and exercised
  event review, stale comparison and an insufficient shared-support fixture.
  An earlier Firefox run timed out waiting for imports and passed on rerun.
  Both browsers passed the prerequisite report journey, including 180 s
  of 240 s common support. Chromium also passed the Data process-control smoke.
- GPT-6.2 Sol High performed an independent focused technical source review
  and found the collapsed setup focus issue. GPT-6.1 Terra Medium inspected
  the populated layout and found an unclear staged-versus-applied model count.
  Both findings were corrected and covered by browser assertions. These
  scoped assessments do not constitute exact-PR-head release approval.

The staged local artifact manifest for the latest comparison smoke is
`edd505eb3d05b5c9ff8e90d8b3ac5de74bd93a4394955aaadfc2c51469f64723`.
Preserve the existing packaged replay first. Then apply the supplemental
patch, verify its input hashes and rerun the affected tests on the exact
protected revision. [Packaged replay](../package-review/packaged-source.patch) ·
[Supplemental patch](time-series-workflow.patch) · [Input hashes](source-inputs.sha256)

## Open release checks

The hosted secret jobs still fail against draft history. The unchanged
static gates on the combined local candidate reported missing approval
for seven network-capable sources, the dependency inventory and the
changed security claim evidence. The supplemental patch changes the
previously listed HTML, runtime and shell digests. The exact source,
claim and ELK licensing decisions, CodeQL disposition, protected checks,
independent exact-revision approvals and deployment verification remain open.
