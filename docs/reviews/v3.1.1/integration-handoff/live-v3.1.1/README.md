# Hydra Bench v3.1.1 release verification

**PASS.** Live build verified on 2026-12-05. v3.1.1 serves
`115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4`, the protected merge of
PR #124. The reviewed head was `a2839cbe6c19dc39d234409eb8d7cd83b6c3c7d0`.
Pre-release production was v3.1.0 at
`072c4943f830fe63eeba0ba0c6585a6bd151d208`.
[Live app](https://anzarsajid91.github.io/ICM_Graphing_Tool/) ·
[PR #124](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/124)

| Area | Result | Evidence |
| --- | --- | --- |
| Spill calculation parity | PASS | All eleven hand-calculated fixtures returned byte-equivalent canonical worker payloads before, on the candidate, and live. This includes long uninterrupted spilling, exact counting-block boundaries, overlapping masks, gaps and valid zero. |
| Spill UI and readiness | PASS | Chromium and Firefox on live v3.1.1 returned byte-identical monthly and annual comparison results against live v3.1.0, including duration, coverage, and counting-window timestamps. Guarded workflow includes contextual clock and datum handling, linked evidence, stale state and save/restore. |
| Extended spill volume of inputs | PASS | The live three-year fixture processed 26,305 samples per channel. Each year gave 12 observed and 12 modelled counts, 24 observed and 36 modelled physical hours, and separate Green count and Red duration classifications. |
| Calendar allocation | PASS | Hosted post-release smoke verified October, November and December counts of 9, 30 and 25. Physical durations were 178.38, 720.00 and 601.27 hours. Total count was 64. |
| Network Schematic | PASS | Live guarded Chromium and Firefox passed file actions, selection and tracing, editable JSON reimport, PNG and all five detail levels. The 101-node, 101-link geometry and both monitor bindings matched the v3.1.0 reference exactly. |
| Calculation regression | PASS | 567 Python tests, 122 subtests, JavaScript unit suites and exact-head engineering review. The fix withholds undefined fits for constant observed depth and retains valid errors, supported pairs and true zeros. |
| Release checks and artifact identity | PASS | All 14 provider-bound checks and CodeQL aggregate passed on the reviewed head, along with both specialist verdicts. Protected main deployment and hosted live acceptance passed. Independent manifest comparison matched all 156 HTTP resources. |
| Browser-local confidentiality | PASS for tested journeys | Zero guarded request violations in direct live spill, readiness, schematic and security checks, and zero over 545 requests in hosted broad smoke. |
| Repository alert lists | ACCESS RESTRICTED | GitHub returned 403 for the separate Dependabot, secret-scanning and CodeQL alert list APIs. Supported required scans and merge protections passed. |

A single continuous 60-hour event crossing January and February
had three 12/24 counts, allocated as one and two. Extending it by
15 minutes produced four counts. A separate year-boundary event
counted once in December and zero times in January, with 22.5
physical minutes in December and 7.5 in January. These results
illustrate the separate counting and duration definitions.

Independent AI technical engineering and product design specialists
approved the exact head after cross-review. Bounded usability findings
remain in the dossier. At 1024 px the schematic toolbar is dense.
Dense detailed exports can overlap labels. Some unavailable-fit and
zero-support text could explain the outcome more clearly. Corrected
results withhold unsupported metrics and retain valid error and source
evidence. Firefox needed a longer harness wait on one cold candidate
run. The normal live Firefox release checks then passed.

[Pre-release matched data](../matched-spill/README.md) ·
[Independent technical verdict](../exact-a2839cb/engineering-verdict.md) ·
[Independent design verdict](../exact-a2839cb/design-verdict.txt) ·
[Production deployment](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/47483502633) ·
[Hosted exact live verification](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/47489734498)
