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

## Integrated build and first-pass review

- `ff650e70955d71aa570c91e839cbe8d4afe07565` built successfully.
  564 Python tests and 111 subtests passed, with 28 Python privacy tests,
  the fixed-resource source/claims gates and staged secret scan also passing.
- Guarded Chromium ran the populated matrix at five widths and tested actual
  CSV, PNG and print PDF exports, restore, linked keyboard investigation,
  conflicting clock/report withholding and 26,305 samples per source over
  three years. 107 requests, zero confidentiality violations.
- Verification Matrix/calibration passed in Chromium with 108 requests
  and zero confidentiality violations. Recheck affected workflows at final head.
- Production comparison fixture passed under the guarded browser at 103
  requests and zero violations. The Dec/Jan canonical count was one/zero,
  with physical durations 0.375/0.125 hours in both builds.
- [First-pass design and synthetic exports](https://github.com/anzarsajid91/ICM_Graphing_Tool/tree/evidence/v3.1.1/docs/reviews/v3.1.1/first-pass)
  record the independent product-design changes request for the clipped
  Annual column at 1024 px. This implementation adds a width-aware scroll
  cue and clarifies zero-denominator wording. Reassessment pending.
- The report prerequisite browser check exposed a consumer using the old
  freshness signature. Report readiness, discharge investigation and
  revision evidence now call the scoped spill signature. Rerun these
  browsers. The model selector also clears a threshold when its previous
  quantity or reference cannot safely carry forward.

## Engineering and usability corrections

- Exact design reassessment at `5f16109` confirmed the 1024 px
  overflow cue, complete wider matrix, clarified zero pairs and readable
  PNG/PDF. A subsequent independent observed-only run failed. Root cause
  was a null stored source reference entering the shared mapping helper.
- Exact independent engineering reproduction verified the contradictory
  datum guard at `ff650e7` with 106 fixed requests and zero violations.
  Additional findings rejected mismatched rainfall project clocks,
  timezone text masked as naive time, sub-second spill-period mismatch,
  and unsafe threshold reuse when replacing an absolute-level source.
- Corrections distinguish event rainfall clocks from hydraulic pair units,
  retain measured support with paired metrics withheld, recognise explicit
  timezone suffixes, reject unequal spill period bounds at full precision
  and support blank source selection. Exact browser validation pending.
- Both specialist first passes are recorded as AI-assisted. No final
  verdict is recorded. Test delegation reached its usage limit during
  this checkpoint. The focused case and root-cause probe are preserved.

## Guarded engineering correction tests

- `de3d1b4763cd67078bcfabbd6ce8308a6dcf8b0a` passed 565 Python
  tests and 122 subtests. Source and security claim gates, 28 privacy
  tests, network guard units and staged secret detection passed.
- Chromium passed report prerequisites (112 fixed requests), Event Review
  (106), multi-event Verification and calibration (108), and the
  independent review rainfall and timezone reproduction (107). Each
  observed zero confidentiality violations. The event worker was withheld
  when the rainfall source named a different project clock.
- Two additional regressions identified on `de3d1b4` have corrective
  changes: calculation status remained hidden when the legacy section
  closed, and the support-only overview substituted zero interval-supported
  samples for one coincident sample. The new status stays visible and
  the overview retains the raw count and duration support while withholding
  the unsupported RMSE and other paired statistics.
- Proposed release remains v3.1.1. Draft PR #124 is not a deployed build.

## Paired withholding and scenario review

- Chromium Verification overview passed on `e418e763` with 110
  guarded requests and zero violations. It retained one coincident
  sample and zero interval support with the unsupported error withheld.
- Chromium and Firefox focused runs reached the separate scenario level
  checks. Both reproduced failure to clear the previous model threshold.
  The independent design review reproduced this failure. Threshold reset
  now uses exact selected scenario identity. Repeat its real UI test.
- Independent design at `e418e763` confirmed the 1024 scroll cue and
  the contextual withheld reason. It requested a direct reason next to
  the matrices and clearer exclusion wording. Both corrections are
  implemented. Configuration remains manually collapsible with its
  current summary and stays open for engineers performing repeated runs.

## Selector lifecycle root cause and replay

- A browser event probe on `3b2137c` showed change events reaching
  the document while the app held an older selector element. Readiness
  said Not applicable although a real pair was present. The new local
  wiring resolves the attached scenario selector on each refresh and
  delegates changes from its containing configuration.
- Provisional guarded Chromium replay of the correction detected the
  AOD-to-NAVD88 reference change, cleared the prior threshold and
  displayed Incompatible. It retained independent spill counts and
  withheld the 400 ms mismatched period in the matrix and HTML report.
  107 fixed requests, zero violations. Rebuild and repeat against the
  committed candidate before release.
- Independent `3b2137c` engineering replays confirmed the sub-second
  exclusion/support boundary and a one-minute exact offset across the
  DST date. An alternate offset did not inherit the clock confirmation.
  Inquiry and scenario comparisons each passed 107 fixed requests,
  and assessment revision passed 111, all with zero violations.
- Design confirmed the visible withholding reason and 1024 px cue.
  Both specialist verdicts require re-evaluation after the selector fix.

## Exact scenario correction and stale evidence

- `391f73e7c5edd6bb9e47f295e2b2d2b0282fd6d9` passed the full
  focused synthetic workflow on Chromium (107 fixed requests) and
  Firefox (177). Chromium included 26,305 samples per series. All had
  zero confidentiality violations.
- Independent design approved the reviewed scope at `391f73e`,
  including AOD-to-NAVD88 threshold reset, a visible Incompatible
  state, keyboard evidence and export/restore. Its prior first-pass
  blockers were resolved. Approval must be bound to the final head.
- The independent engineering probe confirmed current spill evidence
  and applied masks survived source-scoped confirmation. It found that
  a genuine input and change event could leave the prior drawer
  visible after a threshold edit, despite its underlying signature
  becoming stale. Delegated live input checks resolve that lifecycle.
  A provisional guarded replay showed the stale banner, closed drawer
  and unchanged applied exclusion audit. Exact replay pending.

## Exclusion edits and unrelated assessment inputs

- Exact `5c49ee9550e048a15a21be2734f3ccca786883b1` passed focused
  Chromium and Firefox, including immediate stale handling on threshold
  edits. Engineering independently observed the open drawer close
  before blur and the case completed with 213 guarded requests and
  zero violations. Design approved the tested threshold interaction.
- Engineering then reproduced an open stale drawer after clicking
  Remove on an applied exclusion in Firefox. The editor now emits a
  payload-free local change notification for programmatic mutations
  including Remove and Undo. Shared graph threshold edits and route
  entry also refresh applicable evidence.
- Data and verification freshness now compare only mapped source
  identities, interpretations, clock and datum readiness, the
  actual time window, gap, offsets and applicable exclusions.
  Unrelated storage and rainfall settings do not invalidate paired
  hydraulic results. Event replay validates the source selected in
  its saved context and independently qualifies the rainfall clock.
- Authenticated alert inventory endpoints for Dependabot, CodeQL
  and secret scanning returned HTTP 403. Required CI, CodeQL and
  confidentiality checks remain release gates. Owner administrative
  reads confirmed the active main ruleset has an empty bypass list,
  the Pages release environment accepts only main and admin bypass
  is disabled. Production main remains `072c4943`.

## Combined release handoff

- The maintainer handoff at the top of PR #124 adds the Network
  Schematic toolbar to the same release. Its exact four-file patch
  passed the recorded SHA-256 and apply checks against `13e2507`.
- Engineering review reproduced a code-path defect after deletion
  of the only asset. The local adjustment moves empty-toolbar
  refresh into the canvas render. Source review found no new network
  destination or changed topology. Local schematic tests and static
  gates are recorded in the [separate evidence branch](https://github.com/anzarsajid91/ICM_Graphing_Tool/tree/evidence/v3.1.1/docs/reviews/v3.1.1/integration-handoff).
- The Pages run for `13e2507` stopped when legacy browser selectors
  expected hidden annual tables and exclusions. Test-only updates
  exercise visible annual matrix cells and open the relevant
  disclosures. Their numerical, privacy and keyboard assertions are
  retained. Guarded Chromium rainfall, common support and
  accessibility flows passed on the signed predecessor artifact.
- The exact revised `web/assets/network-schematic.js` has SHA-256
  `735cc6567f31d6efc4e12dc1f4a86af7d8dd7ff82e10a4ec61a7ed7b827828e2`.
  Maintainer approval for its two evidence-record digest updates
  is pending under the explicit handoff policy. The feature patch
  remains local until that authorization and the precommit checks.

## Broad comparison regression checkpoint

The guarded broad suite advanced through the old annual table wait.
It then exposed legacy calibration assumptions. The synthetic demo
now explicitly reviews its metre depths and the source-specific clock.
An isolated Chromium run first withheld the result without units,
then measured 600 of 840 supported seconds, unit m and RMSE
0.054902511 m after review. The generic fixtures retain their raw
time-series traces while withholding the unsupported paired statistics
and scatter. The matching positive and negative Chromium fixtures
each passed with 106 guarded requests and zero violations. The broad
suite requires its full protected run after these test-only changes.

**Next action** Continue the scoped browser regression replay, then
apply the authorised source evidence records, run the exact combined
browser and security checks, bind the two independent reviews to
the combined revision and release through PR #124.

### Maintainer-approved integration checkpoint

The maintainer explicitly approved the two exact source evidence digests
in the release conversation. The reviewed schematic integration is
`2ae4e48`, and the separate Depth Agreement correction is `4483eeb`.
The source confidentiality and security-claims gates passed after each
evidence update. Existing local file, export, worker and renderer
destinations remain fixed.

Next action is to build the exact combined candidate and run guarded
Chromium and Firefox tests. Independent engineering and design reviews
must assess actual candidate output, cross-review findings and bind their
final verdicts to the exact PR head. Mandatory PR checks, protected merge,
owner acknowledgement and exact live verification are pending.

The reconstruction and scoped engineering evidence are in the
[evidence branch checkpoint](https://github.com/anzarsajid91/ICM_Graphing_Tool/blob/af1efb7/docs/reviews/v3.1.1/integration-handoff/status.md).

Independent exact-head browser review reproduced a pre-existing
verification edge case: six identical 100 mm observed depths converted
to 0.1 m and a rounded mean created a false nonzero variance. The
canonical calculation now checks for actual sample variation before
using variance-dependent statistics. Both observed-flat and
modelled-flat cases are covered with hand-checked RMSE, and the
authoritative worker uses the same variation test to explain unavailable
metrics. Spill counts, durations and other valid metric equations are
unchanged. Both explicitly approved JavaScript hashes are unchanged.
