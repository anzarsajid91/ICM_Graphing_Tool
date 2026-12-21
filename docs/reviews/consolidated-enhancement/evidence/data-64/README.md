# Data, Spills and Reports at high zoom

Use the four synthetic year-edge CSVs in web/tests/comparison-readiness-spill-smoke.mjs. Apply all three model scenarios against the observed millimetre channel. The matching fixed clock permits calculation, the unspecified clock needs review and the conflicting clock blocks comparison. In Spills select the matching model and enter both thresholds as 0.5 m. Open Reports after calculation.

These captures use the local development shell, a fresh Chromium profile with default zoom 200%, a 1024 × 800 window and a measured 512 × 330 CSS viewport. Each pair centres the same control or table in the viewport. No live or confidential data was used.

| Task | Before at 583204e | Revised working assets |
| --- | --- | --- |
| Check source units before assignment | [Observed](roles-before.png) | [Column and calculation unit](roles-after.png) |
| Investigate withheld statistics | [Calibration](stats-before.png) | [Review action](stats-after.png) and [horizontal scroll](stats-scrolled.png) |
| Inspect year-edge cells | [Count](spills-before.png) | [Count](spills-after.png) |
| Reach the export action | [Reports](reports-before.png) | [Reports](reports-after.png) |

At this viewport, the previous fixed-height reading area lost more than a third of its height to the pinned header. The header now scrolls away on short screens. The calibration table retains horizontal scrolling for full precision. The model name and review action remain together. Long names wrap over several lines. The Reports native multiselect wraps long option captions where supported and permits horizontal scrolling otherwise. [Chromium scenario picker](scenarios.png). These captures cover placement of the export action, not all report selections or final-build approval.


## Reinspection

The independent Terra design pass confirmed the improved role layout and the visible review action. It also identified truncation of the observed channel unit. The follow-up shows the original column and calculation unit below the picker on narrow screens. In this case the heading says Depth (mm) and calculations use metres. FDV files use all represented hydraulic channels. These are read-only hints.

The first table view exposed a negative zero in the fitted intercept for the same synthetic series expressed in different units. The calibration table now marks nonzero residuals below half the last displayed decimal place with ≈0 and renders exact zero as 0. No stored values or statistics changed. [First metric columns](first.png) and [last metric columns](last.png) show the scenario remaining in view.

The extended browser checks use the actual Review comparison basis button and verify keyboard focus. With a calculated level fit, they reject blank assignments without losing the fit, then require a changed mapping to clear the fit. The earlier suspicion that the legacy click listener cleared the fit was not reproduced. The active interface stops that event in capture phase. The test uses a 512 × 330 CSS viewport for reflow in both engines. Native 200% browser zoom screenshots are from Chromium only.
