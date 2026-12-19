# Focused review of SWMM and EPANET inputs and publications

The independent first passes reviewed b4001e6621d2db88e9b9a628075e8e71bea2e991, using a local development overlay and public synthetic inputs. Both were AI-assisted. No independent human or final release approval is claimed.

## Technical first pass · Sol 6.2 High requested

The reviewer reproduced the EPANET CSV byte-for-byte, inspected seven rendered SVGs and checked both engine workflows in Chromium and Firefox. Maximum EPANET reference deviations were 0.000632028 m and 3.0056e−12 L/s. Negative tests rejected missing inlet loads, an unshared split and stage coverage beyond the study end. The reviewer relied on existing SWMM native evidence and tested the browser result separately.

SIM-R1 (P2). At 00:25 the declared stage was 0.65 m and the saved head was 0.649771 m. The export showed the latter and identified the series but omitted the input. Preserve the solved value, expose the independent input and check the report at the divergent frame.

## Product design first pass · Terra 6.1 Medium requested

At 1024 × 768, the keyboard inlet switch retained frame 540, changed the route and corresponding pipe rows, and kept the dialog within its 938 px content width. The reviewer inspected the merge and withdrawal SVGs. No blocking layout finding in that sample.

SIM-R2 (minor). The end time wrapped below the start time and the chart needed scrolling. Compare the [initial view](before-1024.png) with the [revised view](after-1024.png). Different vertical positions reflect the new automatic chart reveal.

## Cross-review and correction

Both reviewers endorsed the exact and bracketing input distinction and inspected the revised control arrangement. Neither identified a numerical blocker in the bounded scope. At [00:20](chromium-stage.svg) display the source records either side of the saved time. At [00:25](firefox-stage-knot.svg) display the actual record and head separately. Match using model timestamps including seconds. The route regression checks that the HTML figure contains the exact downloaded SVG. At 1024 px verify that the full chart fits. At 1024, 512 and 390 px check slider focus, aligned endpoints and dialog width. These width checks do not substitute for actual browser zoom testing.

### SIM-63 · Zoom and keyboard return

- [SWMM](swmm-zoom.png) and [EPANET](epanet-zoom.png) show actual synthetic results at the final stored instant. The end of the slider does not extend SWMM support to model end.
- In a fresh 1024 × 800 Chromium window at 200% browser zoom the effective viewport was 512 × 330 CSS pixels. The dialog measured 476 CSS pixels across with no horizontal overflow. The 436-pixel plot and result scrollports kept their own horizontal navigation. Checked keyboard activation, End, both ArrowRight pans, SVG download with datum and Escape. The whole diagram requires scrolling at this zoom.
- Before correction, Escape returned focus to BODY for both engines. Disabling the button during module loading removed its focus before showModal. It now remains focusable with a guarded loading state. The dialog returns focus to Simulation setup. Reproduce using full Playwright Chromium and node web/tests/simulation-zoom-smoke.mjs with ICM_BASE_URL set to the loopback build, TARGET_SHA set to its shell SHA and optionally SIM_EVIDENCE pointing to an existing directory.
- This native zoom control applies to Chromium. Normal desktop Close and Escape paths were also tested in Firefox. No Firefox 200% certification.
