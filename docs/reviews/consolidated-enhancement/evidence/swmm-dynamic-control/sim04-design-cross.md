# SIM04 design cross-review (scoped; not release approval)

Cross-reviewed `/dev/shm/sim04-engineering.md` and the updated working-tree pilot based on HEAD 385de7d8a526f5bc161d61fa61677c18afb68c3c. Retested both exact synthetic controls in Chromium and Firefox at 800×700; inspected the earlier rendered screenshots and SVG evidence. This is a design assessment, not independent hydraulic verification.

The engineering first pass appropriately limits its evidence to the two exact controls and identifies reasons not to widen the accepted input subset. I agree that “all steps converged” required direct support: the revised worker reads the bridge's `TotalStepCount` and `NonConvergeCount`, and the UI withholds the profile if the latter is nonzero. Both browsers displayed 359 saved frames, 721 converged steps for dynamic-control and 3,600 for reversal, zero warnings, and rounded continuity errors of −0.353% and +0.373%, respectively. Frames and routing steps are different quantities; the displayed three-decimal continuity errors are rounded, not exact values. I did not independently validate native counter semantics, rebuild provenance, a real nonconverging case, or the engineering first pass's proposed work-limit, geometry and BOM remedies. Those remain engineering qualification matters.

The three design first-pass concerns have materially improved in the tested flow:

- The fixture names, unchanged-file requirement and reference directory appear before selection, and the file input references the guidance with `aria-describedby`. A rejected file gives a recovery instruction; selecting either supported file afterwards worked.
- Opening a profile moves focus to the slider. Its `aria-valuetext` changed from the model clock and frame 1 of 359 to the next clock and frame 2 after ArrowRight in both browsers. Actual screen-reader speech remains untested.
- The plot keeps a 780 px minimum width inside a 710 px scroll area at 800×700. In both browsers Tab reached the scroll area and ArrowRight moved it. This preserves plot text size but requires horizontal scrolling; in Chromium's screenshot the right edge and exaggeration value were initially cut off and the scrollbar was not visually apparent. Provide an obvious scroll affordance or hint and an accessible name for the scroll area, then verify at desktop zoom and with assistive technology. The complete plot remains available in the previously inspected SVG exports; those evidence exports predate this retest.

No production, release, screen-reader or broader model-acceptance verdict is implied.
