# Comparison Readiness and Spill Assessment Matrix

Production v3.1.0 and protected main were verified at 072c494. PR #123
and its separate release record are complete. The next increment on
feature/comparison-readiness-spill-matrix projects v3.1.1. Open
Dependabot PR #118 is a separate change.

## Continuity checkpoint

The executor reset on 4 December before the initial implementation
entered Git. The RAM worktree and its captures were lost. Branch and
reflog inspection confirmed that no candidate commit or draft PR
survived. Two synthetic engineering repro scripts survived in /tmp.
The persistent overlay had no free space for another worktree.
A fresh shared clone in RAM preserves existing repo history and user
files. Push meaningful checkpoints instead of relying on RAM.

Earlier provisional runs passed 105 guarded requests in Chromium and
175 in Firefox for the cross-year comparison. Chromium also passed
a three-year, 26,305-sample-per-channel assessment. Earlier runs are
historical investigation only. Renewed source and artifact require
fresh exact verification.

| Item | Outstanding acceptance |
| --- | --- |
| Shared readiness | Source-pair scope, timestamps, normalized units/datum, authoritativeness, matched support, report provenance and safe legacy restore |
| Spill matrix | Actual populated annual and monthly count/duration, contextual evidence, local exports, keyboard and varied desktop widths |
| HB311-E1 | Preserve applied exclusions across readiness changes and close stale evidence before exposing updated settings |
| HB311-E2 | Block contradictory AOD header and file datum, keep generic AD as unresolved, preserve measurements |
| HB311-E3 | Use the same readiness and canonical period-support gates in reports, with unavailable months distinct from zero |
| Independent design | Retest compact text, accessible mode labels and focus on exact output |
| Release | Complete regressions, exact dual-expert cross-review and protected CI, then owner-authorized merge, deployment and live verification |

Requested model allocation follows repository configuration on each
exact reassessment. Maintain at most three active specialists. The
restoration delegations inherit the prior task history. Exact runtime
allocation telemetry is unavailable.

## 4 December recovery and integration

- Public `build.json` directly returned v3.1.0 with commit
  `072c4943f830fe63eeba0ba0c6585a6bd151d208`.
- Restoration checkpoint `09cb379047b001714dbc220f8e6e5412f70aa433`
  is on GitHub as [draft PR #124](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/124).
  The checkpoint preceded final source-evidence digest review. That gate
  flagged the expected changed files. An exact fixed-resource diff review
  and explicit rationale refresh followed, with no changes to gate code.
- Local post-review gates passed on the integration working tree.
  This includes 28 Python privacy checks and the network-guard unit
  contract. Repeat on the exact release revision after further edits.
- Core specialist passed 8 JavaScript and 54 targeted Python cases.
  Canonical matrix checks covered ±5%/10% boundaries, zero denominators,
  exclusion masks and an unshifted 24-hour model-clock span across DST.
- The integration update scopes spill freshness separately from general
  comparison, connects multi-event Verification and calibration, and
  preserves a legacy-workspace migration path. Browser results pending.
- Independent reviews requested with Sol High for engineering and Terra
  Medium for product design. Managed model telemetry is unavailable.
  No approval is recorded for the integration checkpoint.

**Next action** Run the populated Chromium and Firefox matrix and
Verification browser checks against the new integration artifact.
Reproduce datum conflict and scoped exclusions, record independent
first-pass findings, then correct failures before exact-head review.
