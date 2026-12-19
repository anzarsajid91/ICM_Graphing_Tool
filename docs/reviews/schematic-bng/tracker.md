# Network schematic and British National Grid release tracker

Baseline: protected main/live v3.1.1, `115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4`.
Branch: `feature/schematic-bng`. [Draft PR #126](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/126).
The user requested one protected release with two tracks. Prior OSS design
and offline research, exact pending sources and the guarded two-browser
update evidence are preserved separately at `e61cf9f`. They are not
included in this release decision.
[Previous programme](https://github.com/anzarsajid91/ICM_Graphing_Tool/tree/e61cf9f/docs/reviews/open-source-programme).

| ID | Work | State |
| --- | --- | --- |
| DEX-00 | Compare Dex's notes to current main and pending work | Waiting for the queued Markdown. No shared asset located yet. |
| DEX-01 | Reviewed topology-preserving schematic simplification | Preserves concurrent pumped/overflow qualifiers and unknown direction. The baseline silently dropped overflow. Projection, reachability and actual four-view SVG checks passed. Combined presentation is in the local review patch. Broader Dex triage and exact independent approvals remain open. |
| DEX-02 | First-party British National Grid conversion | Local development assessment passed 40 authoritative vectors per direction for EPSG:27700 and EPSG:4258 using OSTN15. No WGS84, Irish grid, vertical or guessed-CRS route validated or selected. Chromium and Firefox each repeated all 80 controls offline with zero requests. Approved source, pinned first-party grid and browser library integrated in the draft. Final independent and protected gates pending. |
| HA-VF-001-RPT | Event Review evidence missing from HTML | Reproduced on the live release. Explicitly deferred as a separate P2 unless it affects these two tracks. No report code changed. |
| DEX-03 | Design references, security, exact reviews and release | Prior candidate evaluation retained as reference. No new framework or map/tiles allowed. Exact candidate source and vendor approval received. Final expert dispositions and protected checks pending. |

## Latest evidence

The HA-VF-001-RPT fixture has a single selected rainfall event from
00:01 to 00:04. Independent trapezoids give observed/modelled event
volumes of 240/252 m³ and a model peak one minute after the observed
peak. Live UI displayed those values. The normal Verification HTML
export omitted the event window, peak lag and event volumes, both
before and after the whole-window comparison. That comparison had
300 seconds of support and exported only its separate diagnostics.
The browser guard observed 108 requests and zero violations.
[Field audit](evidence/HA-VF-001-RPT.json) · [Live UI](evidence/HA-VF-001-RPT-live-event.png).

For the geodesy check, the official NTv2 OSGB-to-ETRS grid was evaluated
with Proj4js 2.23.0 in an isolated Node process, using official OS
input and expected-output files. This was a control-vector comparison,
not a round-trip-only test. The forty directed forward tests had a
maximum 0.007803 m difference. The forty inverse tests had a maximum
coordinate difference of 6.653e-8 degrees. These are errors against the
published control file at its precision, not a site survey accuracy
claim. Incompatible axis order, outside-grid data and null input were
also exercised. Fail closed for requests outside exactly qualified
operations.
[Coordinate study](coordinate-operation.md) · [Numeric results](evidence/ostn15-control-vectors.json).

Chromium 140 and Firefox 141 reproduced the same tolerances with networking
disabled and service workers blocked. The browser harness injected local
test assets directly into a blank page. Application import, CSP, loading
and deployment remain to be checked on the integrated candidate.
[Browser results](evidence/ostn15-browser-controls.json).

Baseline projection evidence now includes an independent breadth-first
traversal of the source and four simplified views across 65 networks.
All 179,507 retained-node comparisons matched. Each of 12,015 reach
links followed its original ordered endpoints. The 365 feeder links
retained complete ownership, and each grouped node reached its declared
outlet. This tests graph relationships rather than rendered readability.
[Projection checker](evidence/check-projection-reachability.mjs) ·
[Results](evidence/projection-reachability.json).

A local compressed OSTN15 grid was assessed independently of app startup.
Both browsers verified the raw checksum with no external requests and
rejected incomplete data and excess output. No runtime assets changed.
[Packaging evidence](coordinate-operation.md#optional-compressed-grid).

The development-only native ICM adapter proved that source coordinates
and 37 packed link vertices can be converted without touching rendered
coordinates, the typed network, conduit length or ground level. Original
coordinate fields must take precedence over display Y and diagram bends.
[Adapter evidence](coordinate-operation.md#native-icm-coordinate-adapter-proof).

The package audit reconciled the two bundled MIT dependencies against
exact upstream archive digests and identified the official BSD grid notice.
Exact public advisory queries returned zero entries at the checkpoint.
Release integration and maintainer approval are pending.
[Dependency review](coordinate-operation.md#distribution-and-dependency-evidence).

The existing guarded browser publication scenario passed on live v3.1.1
at exact baseline SHA. It produced actual SVG, PNG and PDF output for all
five views with all 101 original links traceable and both monitor markers
present. The simplified view followed the source path and engineering
used a layered diagram. The strategic view grouped feeders while the
system view attached feeder badges to the receiving assets. The full
detailed publication was visibly dense at a common report width. A
single reference layout provides no evidence about design quality on
complex layouts outside this fixture. Initial concern that the geographic
simplified view simply draws chords was not reproduced with this fixture.
[View comparison](evidence/live-reference-publications.png) ·
[Metrics](evidence/live-reference-publications.json).

An isolated worker demonstrated deterministic offline conversion of
two consecutive 6,000-point batches in Chromium and Firefox while
the page continued drawing. The grid's measured allocation reinforces
lazy worker initialization and bounded transfers. Rejected grid
integrity and batch limit tests passed. No resource or runtime switch
changed in the application.
[Worker evidence](coordinate-operation.md#worker-feasibility-and-memory).

A local Network Schematic candidate now connects the validated
BNG → ETRS89 operation to the normal import and export controls. It
requires explicit CRS confirmation, starts a worker on demand, and
downloads a separate local JSON record. Chromium and Firefox verified
the normal two-node import and download, all 37 original vertices,
the OS TP01 control result and byte-equivalent source state before and
after export. The test observed only the fixed first-party resource
requests. The approved branch's source and 28 privacy tests pass. The
candidate is intentionally rejected by the unmodified protected
source gate on its two new exact-source digests.
[Candidate and reproduction](coordinate-candidate.md).

The local candidate recovery pass reproduced then fixed modal keyboard
focus loss and the generic area error. Both browsers passed cancellation
during grid loading, missing and damaged grid rejection, successful
retry, save and restore, and rejection of an out-of-grid coordinate.
The corrected worker suppresses the vendor console diagnostic carrying
input coordinates. Candidate hashes and test results have been updated.

The 1,600-node dense test exported 100,000 coordinates in both browsers
in about 1.1–1.2 seconds from conversion click through reading the
local output. Both rejected the next position without loading the
worker or making a partial download. Browser peak heap was not
instrumented.
[Dense fixture and results](evidence/coordinate-candidate-dense.json).

Independent Terra design review found discoverability and accessibility
gaps in the preflight. The corrected candidate associates the source and
destination explanation with the modal, presents included/excluded
counts and explains the area error. Both desktop recovery tests pass.
The independent Sol High engineering review is active and separately
confirmed the 40 official inverse controls. It also demonstrated that
plausible swapped or local metre coordinates can fall within the grid,
so explicit source-CRS and axis confirmation remains essential.

The local candidate packaging has been replayed with six pinned vendor
files and licence notices. The vendor verifier and expanded OSV audit
passed. The protected source and claims gates correctly reject the
new source and vendor manifest digests pending maintainer approval.
[Packaging and gate evidence](coordinate-candidate.md).

The schematic baseline used precedence to style a dual-classified
pumped overflow as pumped alone in all four reduced views. The derived
graph now retains every recognized qualifier per ordered source link.
Connector captions, source rows and SVG metadata carry both
classifications, while unknown direction retains its uncertainty
styling. Both browsers verified all four views and unchanged source
edges. The independent traversal still matched 179,507 retained pairs.
The combined publication suite passed in Chromium and Firefox, with 44
and 35 requests respectively and zero privacy violations. Both browsers
passed the coordinate recovery suite against the same local candidate.
[Combined publication evidence](evidence/combined-publications.json).
[Classification browser results](evidence/schematic-classifications.json).

Independent Sol High engineering and Terra design reviewers both
found that the initial classification correction reserved the
information for accessible text and metadata. The engineering reviewer
also verified equivalent order, ownership and direction across 128
classification/direction/mode cases. The revised presentation uses
collision-checked visible labels, and a source-linked note in the
publication legend when the label cannot fit. The selected link ID
is combined with the classification to prevent overlapping text.
Chromium and Firefox verified all four reduced views, source inspector
fields, SVG text, PNG and print output. First-pass reviews remain
separate from exact revised-candidate approval.
[Chromium raster export](evidence/mixed-classification-publication.png) ·
[Firefox print layout](evidence/mixed-classification-print.png).

The independent Terra follow-up verified the revised presentation
digest and the two physical outputs. It accepted the visible
classification for this fixture. The publication fallback requires
both labels and legend enabled. A crowded variant outside this
fixture and final released-head approval remain open. The existing
five-mode publication guard and coordinate recovery scenario reran
on this revised local source in both browsers. Candidate browser
evidence remains distinct from GitHub check results on the draft head.

The independent technical reassessment approved the earlier fix for
an entire-view export and reproduced a viewport export gap. A retained
wire with an off-crop label suppressed the source-linked legend note.
The latest local patch removes clipped classification text before
testing its visibility and retains wires independently. Both browsers
verified a visible cropped wire, retained source reach and readable
source-linked classification note with labels and legend enabled.
[Viewport regression](evidence/schematic-classifications.json).

On 2026-12-07 the maintainer explicitly approved the two candidate source
digests and vendor manifest for draft PR #126. The approved sources and six
vendor files have been replayed byte-for-byte in the draft. Both unchanged
source and claim gates pass, along with all 28 privacy unit tests. The
protected publication test now covers the cropped-mode correction and the
official TP01 coordinate result in the existing Chromium/Firefox job.
[Exact evidence](coordinate-candidate.md).

Next: ingest Dex's actual Markdown or obtain a shareable attachment. Triage
each issue against current main, preserve reproducible checks and agree
the smallest source geometry and UI changes. Preserve unknown model-local
coordinates, original coordinates and engineering chainage. Reconcile the saved coordinate candidate with the handoff, complete independent
expert acceptance, dependency/security review and protected checks. Do not include the separate report gap,
offline implementation or design-system replacement by default.
