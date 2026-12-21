# Hydra Bench v3.2.0 production release · 21 December 2026

[Published application](https://anzarsajid91.github.io/ICM_Graphing_Tool/) · [PR 127](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127) · [Main revision](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/6cec2f8e1421788e8f56526d05530179302c43fa) · [Review dossier](README.md)

One protected merge carried the engineering checkpoint from PR 126 into production. GitHub marked both merged. Production moved from v3.1.1 iteration 84 to v3.2.0 iteration 85. This evidence branch is for audit only.

## Acceptance

- All 14 required contexts passed for f6748739f1198c459389bbf894bdee9d682e1174. Independent technical and product AI reviews approved the candidate after cross-review. Their scope and limitations are in the dossier. No human specialist sign-off is implied.
- The reviewed candidate and merge share tree 8c8d5fbb275384c6ef00849f3ee0f33703b5c43d. Protection and Pages environment restrictions were rechecked. [Owner-authorised release record](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127#issuecomment-7925221204).
- [All eight Pages jobs passed](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50889408663). [CodeQL](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50889408903), [confidentiality](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50889408679), [secret detection](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50889409098) and [security assurance](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50889408867) passed on main. Individual alert records 25, 26, 48 and 49 were inaccessible to the integration. No assertion of closure.
- Live build.json and both browser sessions identified 6cec2f8e1421788e8f56526d05530179302c43fa. Published release-integrity.json and the local main build had matching SHA-256 4192bfd662990e5150b542d8a5f3862d4f8578dffdd2656dc880ce089cabc04e.

## Additional local and live checks

In separate fresh Chromium and Firefox contexts, use Network Schematic → Simulation setup with the public fixtures below under docs/reviews/consolidated-enhancement/evidence. Select the indicated engine, set a synthetic datum, run, open the long section, choose the frame, download SVG and inspect the clock and value. Choose Use in report, then advance one frame. The previous report selection must clear.

| Model | Zero-based frame | Required SVG text | Local / published |
|---|---:|---|---|
| SWMM dynamic control, swmm-dynamic-control/dynamic-control.inp | 239 | 00:40:00 model clock and 1.066672 | Pass in both browsers |
| EPANET extended period, epanet-eps/route-series.inp | 1 | 01:00:00 elapsed and -20.00000000 reverse | Pass in both browsers |

The report selection cleared in each case. The privacy observer in web/tests/privacy-network.mjs counted 39 requests per Chromium case and 38 per Firefox case, with zero violations across 154 live observations and 154 local observations. These are targeted export and freshness checks. They do not establish solver equivalence with ICM or guarantee absence of all vulnerabilities.

## Operational limits

- Use scoped publication or simplified views for dense networks. The complete 101-node detailed sheet can crowd labels. Native layout remains in use. ELK distribution remains excluded on licensing grounds.
- Only qualified local coordinate and solver routes are supported. Explicit local saves and downloads remain available. No offline installation or reopening.
- The historical FastPath comparison against 497fde3 showed faster median processing on three large CSVs and slower small FDV processing (1.852 s versus 1.013 s). This comparison does not quantify a change from v3.1.1.

## Production verdict

[Live Pages Verification](https://github.com/anzarsajid91/ICM_Graphing_Tool/actions/runs/50901528063/job/157122974172) passed on the merged revision. The automated run verified published resource integrity and exercised the deployed application, including Detriment reference calculations, PNG/CSV/HTML exports, workspace interactions, keyboard access and IT Security build identity. See the [integrated tracker](../../consolidated-enhancement/tracker.md) for workspace-specific evidence and decisions across Home, Data and Time Series, Spills, Network Schematic, Flow Survey, Verification, Hydraulic Calculations, Detriment Assessment, Reports and About / IT Security.

**Released and verified.** No additional deployment is required. Follow up historical alert state with authenticated security access if administrative confirmation is needed.
