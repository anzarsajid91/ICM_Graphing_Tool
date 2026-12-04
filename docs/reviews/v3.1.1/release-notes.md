# Hydra Bench v3.1.1

Candidate release notes. See the [tracker](tracker.md) for the production
state and open release gates.

## Comparison Readiness

Open Comparison readiness alongside a Data assignment, Spill configuration
or Verification pairing. Select the relevant scenario. The disclosure
explains the source quantity, units, clock, datum, common support and
threshold status where applicable.

A source-specific decision can be saved with the workspace. Confirmation
requires reviewed source evidence. Matching timestamps and matching units
alone are insufficient for clock or datum verification. A decision for
another imported file, series, interpretation or time shift is inapplicable.
Previously saved blanket flags do not attest to a source pair.

Tabular CSV exports may include a **Hydra Bench fixed model clock** column
to declare the shared clock identifier, and **Hydra Bench vertical datum**
for absolute levels. Use a reviewed identifier consistently. The columns
are metadata. Conflicting declarations block comparison. Offsets and
timezone-aware imports require an explicitly resolved input convention.
No automatic time shift or datum conversion is applied.

## Spill Assessment

Choose Depth or Level records, enter thresholds on the displayed analysis
unit and reference, review the period and select **Calculate spills**.
An observed or modelled assessment can run independently. Spill calculations
use model-clock timestamps. The Data comparison time offset applies to
paired Data metrics.

The two tables show 12/24 counts and physical duration separately. Each
annual cell uses the canonical annual result. Select a period to inspect
thresholds, support, exclusions, physical intervals, counting attribution and
plots. Display options change presentation without rerunning the calculation.

Green defaults to an absolute difference up to 5% and amber up to 10%.
These are configurable engineering review criteria. When observed is zero,
percentage deviation is undefined. Equal zero results are green. A nonzero
modelled result against zero observed is red. Colour applies only when
comparison readiness and period evidence permit it.

CSV records canonical values and audit context for spreadsheet use. PNG
and Print / PDF create local report-ready matrix output. Workspace restore
retains inputs, scoped confirmations and matrix preferences. Recalculate the
assessment after reattaching its source files.

The paired alignment, 12/24 count, physical duration and storage
calculation engines retain their established methods. Data handling,
analysis, exports and workspace files stay browser-local.
