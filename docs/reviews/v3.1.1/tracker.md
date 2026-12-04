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

**Next action** Reconstruct on the recovered branch, commit and push a
working checkpoint, and rerun synthetic browser and engineering checks.
