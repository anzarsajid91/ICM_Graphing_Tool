# Network Schematic · NET-70 to NET-72

Synthetic fixture from web/tests/network-route-fixture.mjs. The browser used the approved main shell with candidate assets on loopback. These are actual development outputs. Production identity and release validation remain separate.

| Engineer task | Before | After |
| --- | --- | --- |
| Import and confirm units | [Only 121 px of the plan](before/import.png) | [1366 × 768](after/after-1366.png) · [1024 × 768](after/after-1024.png) |
| Find B, inspect CSO, trace downstream | [Overlapping parallel links](before/trace.png) | [B.1 and B.2, pump, weir and downstream E](after/simulation-trace-chromium.png) |
| Check 00127 to E via B.1 | [Source long section](before/plot.png) | [Actual profile](after/simulation-profile-chromium.png). B.1 runs from 100 to 220 m. C.1 has no length or downstream invert. Total chainage to E is unknown. |
| Export displayed results at 00:15 | [Wrong annual scope](before/export.png) | [Baseline](after/simulation-publication-chromium.png) · [Capacity proposal](after/simulation-proposal-chromium.png) |

The fixture intentionally includes an unmatched column. Only one pipe carries matched flow. Its recorded values are −400 and −900 L/s, hence −0.4 and −0.9 m³/s. Nominal arrows do not establish the sign convention for flow. Cropped viewport exports explicitly identify the scope. The 00:07 missing sample is tested independently.

Run web/tests/network-simulation-publication-smoke.mjs with Node and the Pages interaction environment. The test checks the indexed series, profile, downloaded PNG colours, timestamp, displayed layer, units, coverage and absence of unrelated annual text. Run network-detail-levels-smoke.mjs for post-import control hit tests. Use the existing 101-node publication review for all five levels. Automatic label collision search is bounded to 180 routes. Larger networks retain existing label behaviour. Coincident links with explicit bends retain their source geometry. Editing suppresses display-only offsets.

## NET-75 follow-up

The PNG now prints signed readings and units. The proposal minus baseline is −0.9 − (−0.4) = −0.5 m³/s. Grey indicates an unmapped link, and a dashed missing sample is not zero. The capture lists up to 12 readings with preference for a selected mapped asset. The synthetic network uses nominal arrows. The long section is a source geometry check, not a level result inferred from the flow series.

The [Chromium](after/network-edit-label-smoke-chromium.log) and [Firefox](after/network-edit-label-smoke-firefox.log) drag traces record the same link path and +8,+4 displacement during and after dragging the centre of B.1. Synthetic parallel offsets apply outside Edit. The saved link retained no bends.
