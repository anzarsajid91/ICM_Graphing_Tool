# Report and offline integration checkpoints

The two isolated candidates depend on PR #126 implementation head
`7866c921b5b9256ae3e6cbdc0be4b89bd5767057`. These recorded patches
preserve the candidate bytes for independent review and resumption.
The security registers for these workstreams remain unchanged.

## HA-VF-001-RPT

The live v3.1.1 reproduction extracted selected event 00:01–00:04,
240/252 m³ observed/modelled and +1 minute peak lag in the workspace.
The normal HTML report omitted all of them. It reported separate
whole-window diagnostics after the full comparison ran.

The isolated fix keeps the canonical event calculation and carries
the validated review snapshot to the normal HTML exporter. It checks
instances of the selected event, original source readiness, rainfall
clock, mapped scenario, period, applied exclusion/gap basis and any
change during asynchronous report generation. The selected event
section is scoped to opted-in comparison evidence and the included
model scenario. Whole-window diagnostics remain separate. The local
audit includes the raw event metrics and exact source/basis metadata.

The synthetic baseline red check reached the downloaded HTML and
detected the missing event section. The corrected loopback workflow
passed in Chromium and Firefox with 108 and 106 observed requests,
respectively, and zero request-guard violations. The test exercised
the source window, observed and modelled volume, +1 minute peak lag,
separate whole-window support and omission after stale/mismatched
selection. Twelve canonical numerical tests passed. The standard
protected builder correctly rejects the new source evidence until
explicit review. The loopback test was an instrumented development
fixture from the #126 baseline, with no Pages publication.

[Replayable patch](evidence/HA-VF-001-RPT.patch) SHA-256
`0023faa29cc4b316afd331562e3fa7c2849fc3421a7953ca7b21d96c6be822bf`.

| File | Candidate SHA-256 |
| --- | --- |
| `web/assets/precision-workbench.js` | `ecda7180cc998982b3906e90116deca5a9871df9b85d4fdb31303d92af4e1d41` |
| `web/assets/runtime.release.js` | `1838fcfadddfd96062939abb5ff80067f39da5e3bde382c859db2083a46bb8b7` |

The design review identified a discoverability gap and the engineering
review identified a preflight issue with invalid exclusion bounds. The
updated builder shares its inclusion decision with the exporter. It
shows the event window and scenario, or the corrective action. A
recoverable invalid exclusion shows guidance and the normal exporter
continues to reject malformed input. The revised exact checkpoint
passed guarded Chromium (108 requests) and Firefox (106 requests)
with zero violations. The independent engineering calculation retained
90 s of joint support, 30 s of exclusions, +1 minute lag and 165/217.5 m³
on a partial fixture. The same depth-only event correctly lacked
volume metrics. The 31 selected event/API numerical tests passed.

Next: record exact-source and claim review authorization and run the
normal protected build after integration. Broader report audits and
final candidate reviews stay open.

## Schematic mode evidence in HTML reports

The standard Reports workspace generated a Strategic Asset Diagram from
the 101-node fixture and captioned it “Simplified overview”. The SVG’s
accessible image name was generic. The renderer now passes the selected
mode’s existing label to the report. The caption and accessible name use
the same label. Node and link counts, geometry, calculations, scope and
network direction are sourced through the existing paths.

The generated HTML downloads covered all five modes in Chromium and
Firefox with 35 and 36 guarded requests and zero violations, respectively.
The captions correctly identified Detailed (101 nodes/101 links),
Simplified (11/11), Engineering (11/11), Strategic (8/8) and System (6/6).
On the prior fixture the Strategic caption read “8 points · 8 reaches and
links · Simplified overview · Nominal connectivity”. Both browsers also
passed the existing partial support, stale comparison and spill-readiness
report test on the combined fixture with 113 and 111 guarded requests. The combined Event Review regression passed in Chromium (109 guarded requests) and Firefox (107). The first concurrent Firefox attempt timed out waiting for six synthetic imports, before report calculations. An isolated retry with diagnostic logging passed. Retest exact protected Firefox import reliability at final head.

The [combined Event Review and schematic mode patch](evidence/network-event-report-combined.patch)
replays from the reviewed #126 source. SHA-256
`64fc404880dd09f2d64bfc83f869ffc5a71f7a709b3294373bd688a65e34a267`.
The runtime digest `7f80453a6e9b4d43bb2dd5aa7122cf6b99939409867f03894af23d49e733b144`
includes both report changes. The standalone Event Review digest above
remains recorded for its own checkpoint. The schematic source digest
`382ad3994542c99fdff0292565408de51755ef4f8a4be20612dacd0bac5c10b1`
may change further when the qualified layout work is integrated. No new
source approval is recorded for either combined digest.

## Offline integration

The restored prototype patch
`54bfca6d1b539cdfc5d2cf5509c5fe7701e663890976968083b0ed03e01a69c8`
and its earlier two-release lifecycle evidence remain at
[`e61cf9f`](https://github.com/anzarsajid91/ICM_Graphing_Tool/tree/e61cf9f/docs/reviews/open-source-programme).
The newer replay resolved one stylesheet context change, preserved
the existing exact #126 approval records and updated the download
size estimate for the OSTN15 resources. The integrated overlay
contained roughly 36 MB of static resources. In the loopback fixture,
both browsers cached 162 fixed resources and verified offline
reopening, the 101-node schematic and PNG, OSTN15 TP01 conversion
without source changes, 1 spill/0.25 hours for each source, and
cache-only removal with unrelated local storage preserved. The newer
patch computes the displayed download estimate from staged asset bytes.
Two staging tests passed. The restaged loopback fixture contained 36,274,790 bytes across 162 fixed files and displayed 37 MB. Both browsers passed the install, reopen, network export, coordinate and spill checks. The normal protected build still requires approval. [Exact replay results](evidence/offline-size-replay.json).

[Replayable patch](evidence/offline-integration.patch) SHA-256
`61afc88d1d404aba900f950322702296d6eaede2411f981f6c9da0224abaccbf`.
[Browser results](evidence/offline-integration-browser.json) ·
[Exact pending source files](evidence/offline-integration-source-sha256.txt).

The unmodified approval inventory rejects the offline worker, controls
and HTML. The candidate also changes claim-bound build and protection
evidence and a workflow. Those steps require documented high-risk
review and separate maintainer authorization.

The technical review reproduced a failed install leaving 161 cached
files with no active worker. The correction waits for writes to settle
and removes only the failed candidate’s distinct cache. The cache key
now includes the worker source and build identity as well as fixed
asset hashes. Source-gate tests also cover common cache download APIs
and navigation preload. Browser request observation alone misses
service-worker installation downloads. A local instrumented HTTP
server identified all 162 fixed installation requests with no
unexpected methods, paths, queries or bodies in Chromium and Firefox.

Rollback to a pre-offline artifact with a missing worker maintained the
withdrawn version in installed browsers. The same-path retirement
template was exercised in both engines. An open prior tab stayed coherent.
After it closed, retirement removed only the Hydra Bench cache and
reopened the approved build. It preserved another same-origin cache.
The rollback still requires a reviewed protected release with the
worker endpoint present. The test server and retirement template do not
participate in production directly.
[Recovery evidence](evidence/offline-recovery-browser.json).

The proposed protected offline test now starts its own loopback HTTP
observer from the staged manifest. Both browsers passed the usual network,
coordinate and spill workflow. Each independently observed 162 successful
fixed installation reads in addition to the browser event guard. The
offline recovery fixture uses a separate unscoped observer page to avoid
keeping the retired service worker alive.

The unified local overlay combined the approved #126 assets, the result
of Home action replay, offline reopening and the revised report. The
existing Event Review browser test ran after explicit offline preparation
and disabling network access. Chromium and Firefox passed report window,
metrics, scenario, invalid-input and freshness cases. They observed zero
privacy guard violations. This evidence demonstrates interaction in a
test fixture while the normal unified build still requires source approval.
[Combined disconnected report check](evidence/unified-offline-report.json).

Next: review SC-02 connectivity wording, SC-03 origin-scoped application
cache and SC-04 request-observation limits. Obtain exact source and claim
approval before assembling and reviewing the normal unified build.

## Combined offline and bulk converter

The staged standalone converter has a fixed versioned Home link and
first-party resources, a restricted page CSP and a version-bound OSTN15
worker. It validates explicit BNG axis assignments and exports a fresh
XLSX workbook locally. Displayed reference IDs retain leading zeroes
including numeric cells formatted as identifiers. Source coordinates
and network geometry remain separate from the conversion output.
The converter and its import results live within the opened tab.

The [combined patch](evidence/offline-bulk-combined.patch) SHA-256 is
`4074ee881b22f83e43160bfc5b8ad060c9a92b44323fdba9726cd09b1f4d6b48`.
It supersedes the offline-only replay when testing an integrated candidate.
The local test fixture uses the actual staged version-markers and offline
inventory procedures. It installed 165 files in both browsers, with all
165 installation requests observed at the local HTTP boundary. Each
browser reopened Home offline, used the link, converted TP01 from a workbook
and checked the downloaded XLSX's numeric output and text ID `001`. The same
test also checked schematic export, source-coordinate preservation,
canonical spill results and scoped cache removal. The application guard
observed 186 and 182 requests with zero violations. [Combined proof](evidence/offline-bulk-browser.json).

The independent standalone reruns passed all 40 Ordnance Survey control
points in both browsers, with maximum axis error 6.652107 × 10⁻⁸ degrees.
The 9,999-row workflow, cancel/retry, XLSX formula rejection, formatted
reference IDs, worker startup failure handling and keyboard scrolling
at a 640 × 450 CSS viewport also passed. Browser zoom was approximated
with a smaller viewport. Only the forward EPSG:27700 → EPSG:4258 route
is exposed.

The protected builder still requires exact source approval and reviewed
claim evidence. The synthetic stage is separate from deployment.
