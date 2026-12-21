# Hydra Bench v3.2.0-rc.1 review

This evidence branch records the [PR 127](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127) candidate without changing the tested tree. It is not a release branch. The programme ledger remains [the consolidated tracker](../consolidated-enhancement/tracker.md).

## Identity and boundaries

- Staged source 99dd806890d386d1d64d095c975e7a5149e52230, iteration 85. The local release-integrity.json digest is b4d145aa552fc1cb1b66e5c9aadc4ecad94637028804f9731fd8490aea0bbe7f.
- The [GitHub run](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50735582356) used the synthetic merge 83b3db37a96c6fec202c106e234b61e87e24b7ec with base 115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4. Both source and merge have tree d739d3329859e64efd9ce732c1202d023a319308. Build tokens differ. The run checked its own tested preview manifest. The hosted artifact download was unavailable to the local shell. The captures here are from the local candidate.
- Sole production target through #127. #126 remains internal. Limits include qualified native engines, no ICM solver equivalence, no offline installation and no ELK worker. Production remains v3.1.1 at the base revision pending all gates.
- First-pass records are independent AI reviews. Launcher assignments were GPT-6.2 Sol High for technical engineering and GPT-6.1 Terra Medium for design. Earlier attempts stopped at a usage limit before findings. No human review or institutional approval is implied.

## Actual output samples

[Chromium five views](diagrams/montage.png) · [Firefox five views](diagrams/firefox-montage.png) · [Detailed](diagrams/detailed-publication.png) · [Simplified](diagrams/simplified-publication.png) · [Engineering](diagrams/engineering-publication.png) · [Strategic](diagrams/strategic-publication.png) · [System](diagrams/system-publication.png)

D85-01 addresses the 101-node Detailed export. At page size, source identities can overlap. The SVG flagged congestion. Both browsers displayed the existing warning. Use [a viewport sheet](diagrams/detailed-cso-viewport.png) and [continuation sheets](diagrams/continuation-G-02.png) for individual assets, retaining captions. Use reduced views to communicate the system. Do not interpret layout distances as surveyed geometry.

[SWMM](solver-publications/swmm.pdf) · [EPANET](solver-publications/epanet.pdf) · [Combined report](solver-publications/mixed.pdf) · [Independent numerical checks](solver-publications/independent-numerics.json)

## Assurance

The local preflight passed 578 tests with 126 subtests, 31,799 warnings and 30 privacy tests. All required GitHub checks passed. Production build and deploy correctly skipped. The interaction log recorded 135 successful privacy guard summaries covering 15,364 request observations. These observations do not prove absence of all possible egress. An initial reviewer harness used a local token for SHA-tagged assets. Matching the candidate token resolved those false positives with the same guard.

Against historical 497fde3, Chromium three-run median first graph in milliseconds was 1013 → 1772 for the small FDV, 5930 → 1726 for EDM, 4730 → 1081 for rainfall and 51358 → 3980 for modelled data. Preserve the small-file cost in future comparisons. These timings do not compare directly with live v3.1.1.

[CodeQL](https://github.com/anzarsajid91/ICM_Graphing_Tool/runs/156559356806) reported no new alerts in changed code. The coordinate worker restricts origin, source and transferred ports and passed negative controls. The offline worker is absent. The alert APIs returned 403. Require authenticated dispositions for 48 and 49, protected release authority and fresh post-merge owner verification. Do not infer alert states or deploy from this evidence branch.

## Review sequence and cross-review

[Engineering first pass](technical-first.md) · [Design first pass](design-first.md) · [Design correction](design-addendum.md) · [Engineering verdict](technical-final.md) · [Design verdict](design-final.md)

The first passes and the correction are sealed in a23aa704c182d2c804e5c9ab76fc4c11aa0e626b. SHA-256 for engineering is a1005a0affac2a45b07ed2b1ebc0193076cd5aa388fa61dedfba2d1f6ed46dbe and for design is 9d2c2f75088a7f9554e9fef164010b942c60d78264f60b59ebda26a55fdef0ff. Local scratch references identify the reviewers' runs. Representative outputs have been copied here. The solver report parity checks attributed to the maintainer in the addendum were executed by the independent technical AI reviewer. The designer inspected corroborating evidence separately. No human sign-off is implied.

The reviewers reconciled D85-01 after inspecting the existing warning and scoped output. Both retain the full-sheet limitation. The lead separately reran the negative depth case on 99dd806 after direct review of the versioned matrix. In verification-matrix-smoke.mjs leave the model A depth at i=3 blank, holding flow and other observations constant. Both [Chromium](solver-publications/partial-chromium.png) and [Firefox](solver-publications/partial-firefox.png) retained 120 s flow support, showed only 60 of 120 s paired depth support and withheld depth comparisons. Request observations were 107 and 105 respectively with no violations.

## Next executable action

Verify the owner-visible GitHub dispositions of CodeQL alerts 48 and 49. If either remains actionable, return it for correction, focused regression, fresh independent verdicts and protected checks. Otherwise validate effective protection and authorisation on the unchanged PR head before protected merge. Follow the [owner release record procedure](../../security-release-acknowledgement.md) for the actual merge SHA. Check deployed build identity, integrity, network guards, representative calculations and reports afterward. Do not merge this evidence branch separately.
