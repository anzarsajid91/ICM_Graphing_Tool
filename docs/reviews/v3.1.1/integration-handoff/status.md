# PR #124 combined release checkpoint

The maintainer handoff extends this protected release to Comparison
Readiness, Spill Assessment matrices, and Network Schematic toolbar UX.
Production still reports v3.1.0 at
`072c4943f830fe63eeba0ba0c6585a6bd151d208`. The preceding feature
head is `13e25072391e830d19ec14c488e9fca7b0cbd34a`.

The exact handoff diff has SHA-256
`1f1144899315ecaf42e43e4b92fe10eabce5cc94bd279c218fd2ef3b131a8ff4`.
It applied cleanly. Independent technical review found that deleting the
last asset skipped the control-rendering path. The local correction
refreshes file actions, empty-state messaging and search availability
in the common canvas render. The strengthened regression exercises
manual creation, delete and Undo, selection and trace availability,
canonical JSON and PNG bytes and assigned evidence filters.

The reviewed JavaScript bytes now have SHA-256
`735cc6567f31d6efc4e12dc1f4a86af7d8dd7ff82e10a4ec61a7ed7b827828e2`.
Maintainer approval is pending for the corresponding two tracked
evidence records. Source inspection found that both import buttons use
the same browser file chooser. Both JSON actions use the existing
snapshot serializer and local Blob download. PNG continues to render
locally. The existing optional font request uses a fixed same-origin
resource, omitted credentials and no referrer. The patch changes
neither request destinations nor storage policy, licence, dependencies,
topology, projection rules or engineering methods. Existing
confidentiality and security claim gates block the unfinished
candidate at that digest.

Nine local network unit suites passed. Static syntax and whitespace
checks passed. The predecessor's Event Review, Verification overview
and report prerequisites passed under the Chromium network guard
with respectively 106, 110 and 112 fixed requests and zero violations.
The real PNG, PDF and numeric evidence from 13e2507 is predecessor
evidence. It does not convey approval of the combined candidate.

The predecessor release workflow 47312135234 completed verification,
security, Firefox shell and baseline performance, but reported
browser-smoke and browser-interactions failures. Github administrative
annotations gave exit code 1. The retained job-log download was
unavailable from this execution environment. Local reproduction is
in progress and must be reconciled with the exact combined run.

## Resume

Reconcile PR #124 HEAD, the feature tracker, the uncommitted four-file
schematic diff and the maintainer response. If the worktree was reset,
verify and reapply the exact handoff patch, then move the
`hasNetwork` control-state update from `render()` into
`renderCanvas()` and restore the regression coverage. Reassess the
exact JS digest before changing either evidence record. Then complete
precommit confidentiality gates, push a separate schematic commit,
run the complete exact browser checks, finalize independent reviews
and follow the protected release workflow. No production change has
been made during this checkpoint.

## Browser test repair and matched precursor benchmark

The GitHub connector recovered the predecessor job logs. The broad
smoke waited for an annual table now inside the independent-evidence
disclosure. The interactions job tried to click Add period while the
advanced exclusion disclosure was closed. The updated tests exercise
the visible annual matrix and open the disclosures for the detailed
and exclusion tests. The test-only checkpoint is
`54f4a290c3faf14e1e73d8d5846f83297e173355` on PR #124.

Guarded Chromium rainfall/spatial suitability, survey common support,
and accessibility passed on the predecessor application with 110,
107 and 109 requests respectively and zero confidentiality violations.
Firefox data-process acceptance passed with 104 requests and zero
violations, including keyboard operation for independent monthly
detail, physical spill records, Remove and Undo.

A matched loopback Chromium 140 benchmark compared actual production
v3.1.0 with the 13e2507 Comparison/Spill precursor. Five alternating
cold contexts gave median shell readiness of 511.0 and 611.8 ms.
The small samples varied and overlapped. One three-year trial per
build imported two 999,639-byte CSVs with 26,305 samples per channel.
Import to authoritative readiness took 28.79 and 30.52 s, and spill
calculation took 3.65 and 2.38 s. Main-thread JavaScript heap was 18.55
and 19.19 MB. This memory measure excludes worker and process memory.
Counts were 12 in each year for each source. The modelled and observed
durations remained 36 h and 24 h. The benchmark is exploratory with
single large trials and shares a runner with other browser work. It
does not establish an exact combined-candidate performance limit.

The reviewed schematic working file still awaits the explicit
maintainer evidence-digest approval listed above. No production
deployment was initiated.
