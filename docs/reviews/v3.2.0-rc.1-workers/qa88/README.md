# Hydra Bench v3.2.0-rc.1 · QA-88

[PR 127](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127) · [Exact source f6748739f1198c459389bbf894bdee9d682e1174](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/f6748739f1198c459389bbf894bdee9d682e1174) · [Hosted checks](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50847641411)

This evidence branch preserves the tested head. Do not release it. The local 175-file integrity manifest has SHA-256 6c17980ca120d38c63e5b268010aa727ff0e1d9dc6c5b6e8d475734bf171db72. The head and synthetic merge a4a03acc6b0164db5cecdc99dc2dbd165d37ffca share Git tree 8c8d5fbb275384c6ef00849f3ee0f33703b5c43d. Staged revision tokens identify their respective build.

## Scope and review sequence

Compared with [SEC-87](../README.md) only the label interaction test and tracker changed. The test now waits for the live edit target instead of scrolling an SVG text element during replacement. The original center hit, drag, geometry, persisted offset, privacy and error assertions remain. Production code is identical. Earlier evidence covers unchanged paths. The prior interrupted engineering cross-review on dfacd9c supplies no final approval.

The launcher assigned Sol 6.2 High for engineering and Terra 6.1 Medium for design. Both specialists worked independently before exchanging sealed records. These are AI reviews, separate from owner authorisation. First passes are preserved at 4ec32cd136cc71d750a161927f2c6be9f5ae9e97.

| Review | First pass | Cross-review and verdict |
|---|---|---|
| Technical | [Engineering observations](technical-first.md) | [Engineering decision](technical-final.md) |
| Product | [Design observations](design-first.md) | [Design decision](design-final.md) |

## Reproduce and inspect

Use the staged build with TARGET_SHA and GITHUB_SHA set to its exact source. Run network-edit-label-smoke.mjs and network-detail-levels-smoke.mjs under web/tests with ICM_BROWSER set in turn to chromium and firefox and ICM_BASE_URL set to the staging URL.

| Browser | Before | After | Geometry check | Data worker handoff |
|---|---|---|---|---|
| Chromium | [Before](before-chromium.png) | [After](after-chromium.png) | [Drag](chromium-network-edit-label-smoke.txt) | [Preview and restart](chromium-import-handoff.txt) |
| Firefox | [Before](before-firefox.png) | [After](after-firefox.png) | [Drag](firefox-network-edit-label-smoke.txt) | [Preview and restart](firefox-import-handoff.txt) |

[Independent topology](independent-topology.txt) · [Worker contracts](worker-unit.txt) · [Earlier five-view publications](https://github.com/anzarsajid91/ICM_Graphing_Tool/tree/9061aec637c2026b16a2064820dc47fb9da4dce4/docs/reviews/v3.2.0-rc.1/diagrams)

Preserve the existing detailed-view crowding caveat, the restriction to qualified native solver cases, no ICM equivalence and the absence of offline installation. The authenticated alert discussions for 48 and 49 were marked resolved and outdated by Advanced Security. The individual alert endpoints return 403. [CodeQL](https://github.com/anzarsajid91/ICM_Graphing_Tool/runs/156936651475) found no new alerts on changed code. The status of 25 and 26 on main must be checked after scanning the merged revision. This record does not assert closure of an inaccessible alert.

The two handoff extracts omit redundant worker revision fields after verifying the initial and restarted workers matched the full head above. The secret scanner flagged these public SHA values because of the field names. Scanner rules were not changed.

## Decision and supplemental persistence verification

Both specialists approved f6748739f1198c459389bbf894bdee9d682e1174 in the qualified scope after cross-review. No unresolved disagreement. Their drag test covered live edit state. The lead separately exported B.1 after moving the label, inspected the JSON, opened the actual file via Save / Export / Load in a fresh browser context, and confirmed the same ID, x=8 and y=4 offset, and no bends. Initial same-tab reload did not return to Home, so the test uses a second clean session. Both guarded contexts passed in [Chromium](reopen-chromium.txt) and [Firefox](reopen-firefox.txt).

Release still requires the protected checks, maintainer review and post-merge administrative verification. This is an evidence-only branch. Do not merge it as a separate release.
