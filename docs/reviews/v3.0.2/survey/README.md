# DE-02 survey common-support implementation evidence

The original failure and source evidence are retained in the immutable v3.0.1
review dossier. The new regression first failed on the old implementation:
excluding 120 s only upstream left downstream at 24 m³, and excluding it only
downstream left upstream at 24 m³. The expected shared retained volumes are
12/12 m³ because 0.1 m³/s × 120 s = 12 m³.

The corrected method integrates every required station on the intersection of
its valid instantaneous linear intervals, after that station's exclusions.
Original per-station support and independently integrated legacy signed FSAT
values remain separately recorded. The derived common mask cannot approve a
formal whole-week judgement. Asymmetric retained masks produce a Grey formal
result and retain a diagnostic ratio; identical approved complete retained masks
preserve the existing retained-period screening policy. Requested coverage uses
the original requested seconds. Method identity and browser dependency signatures
advance to `weekly-volume-balance-v3-common-support`; old saved balance reviews
remain historical until reassessment.

## Desktop worker and presentation results

Both runs use synthetic FDV files and an association workbook through the normal
local import and worker paths. No assessment results are injected. The guarded
local candidate identifies itself as build token `local`; these are development
validation records, not final-head or deployed-production approval.

| Case | Common / requested seconds | Shared downstream / upstream m³ | Diagnostic ratio | Formal calculated RAG |
| --- | --- | --- | --- | --- |
| Full | 240 / 240 | 24 / 24 | 1 | Green |
| Upstream-only exclusion | 120 / 240 | 12 / 12 | 1 | Grey |
| Downstream-only exclusion | 120 / 240 | 12 / 12 | 1 | Grey |
| Symmetric approved exclusion | 120 / 240 | 12 / 12 | 1 | Green, retained-period screening |
| Disjoint support | 0 / 240 | Unavailable | Unavailable | Grey |

- [Chromium worker/presentation evidence](evidence-vJcshE/de02-common-support-chromium.json): 104 guarded fixed-resource requests, zero violations.
- [Firefox worker/presentation evidence](evidence-EkEZn1/de02-common-support-firefox.json): 102 guarded fixed-resource requests, zero violations.
- [Chromium diagnostic capture](de02-chromium-aligned-diagnostic.png) and [Firefox diagnostic capture](de02-firefox-aligned-diagnostic.png).

Both runs assert the calculated ratio/RAG and common/requested basis in the
rendered balance panel and report contents. They also reproduce an old saved
signature: the review is retained as historical, not current, and the reported
state falls back to calculated Grey. Tests do not confer field, regulatory or
whole-week validation beyond their stated retained basis.

## Independent kernel and FDV dimensional checks

[kernels.xml](kernels.xml) records 91 passing survey, rainfall and API-boundary
regressions. The focused common-support cases cover multiple tributaries,
incomplete downstream evidence, unequal sampling intervals, signed integration,
large gaps, exclusions and week boundaries. Existing symmetric-exclusion Green
and per-monitor exclusion isolation regressions remain green.

The native FDV display-unit regression additionally found that
`set_series_quantity` created a per-series metadata record without inheriting
FDV's declared `channels` contract. Before the correction, choosing m³/s for a
native L/s channel returned `detected_unit: null` and shadowed the valid canonical
contract. The API now inherits the original channel declaration and conversion
factor provenance before recording a display preference; it never rescales the
already normalized frame. The independent fixture starts with 100 L/s,
200 mm and 0.5 m/s, corresponding to 0.1 m³/s, 0.2 m and 0.5 m/s.

Cycling Flow through m³/s, Ml/d, m³/d and L/s, Depth through m and mm, and Velocity
through supported m/s preserves all canonical arrays, immutable source-channel
metadata and downstream 24/24 m³ balance over 240 s. An attempted native quantity
change is rejected. Unknown FDV units continue to fail import; this work adds no
unit conversion or unknown-native-unit assignment policy. The separate UI
channel-control changes still require their own browser validation against a
build containing this API fix.
