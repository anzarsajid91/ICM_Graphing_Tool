# PR 127 · SEC-87 worker evidence before QA-88

Review target [dfacd9ccc8b449b43b966ea43fbaa73807038048](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/dfacd9ccc8b449b43b966ea43fbaa73807038048) identifies v3.2.0-rc.1, iteration 85. The PR test merge 8275071ba6102a43612797fd8c91132eb217d8dc and that source both have tree 0c24748506452d5b6724a34668646de0f35a7733. The local release-integrity.json SHA-256 is 375154ab679f1432e6e836d997ec35c3f27645589aac4e385ab02c8b6cc5c24a. Build tokens differ between PR merge and branch builds.

This separate evidence record preserves the tested SHA. Do not merge it as a product release. Use [the tracker](../consolidated-enhancement/tracker.md) for continuity and [the pre-worker dossier](https://github.com/anzarsajid91/ICM_Graphing_Tool/blob/9061aec637c2026b16a2064820dc47fb9da4dce4/docs/reviews/v3.2.0-rc.1/README.md) for unaffected workflows and the existing full-sheet density limitation.

## Safety and scope

The maintainer approved the two reviewed files of 731b6f8. SEC-87 binds their digests. The workers accept a trusted message in a dedicated worker with empty or same origin, null source and no transferred ports. No parser, network destination, persistence, hydraulic equation, dependency or production permission changed. Both original handlers failed the synthetic channel tests. Both revised handlers passed. This does not establish exploitability of the previous behavior. The release scope retains the qualified native solver cases, ICM result imports, browser-local processing and no offline installer or ELK worker.

[Security assurance](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50799422342) passed with installation of pinned tools, three dependency audits and both software inventories. In the separate proposal the failed source check had skipped that installation. [CodeQL](https://github.com/anzarsajid91/ICM_Graphing_Tool/runs/156769951540) reports no new alerts in changed code. Recheck findings 25 and 26 on main after its next scan. Advanced Security marked PR discussions for 48 and 49 resolved and outdated. An inaccessible alert detail is not a clearance assertion.

## Workflow evidence

[Import](evidence/import-chromium.png) · [Analysis](evidence/analysis-chromium.png) · [Chromium result](evidence/output-chromium.png) · [Firefox result](evidence/output-firefox.png) · [Recovery](evidence/recovery-chromium.png)

The launcher requested GPT-6.2 Sol High for the technical pass and GPT-6.1 Terra Medium for design. Both are AI reviews. Scratch paths in the records identify the specific browser runs on the staged build. No independent human review is claimed.
