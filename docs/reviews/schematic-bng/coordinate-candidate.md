# Local coordinate export candidate

Replay from a feature checkpoint containing the schematic source classification correction. Apply
[evidence/coordinate-candidate.patch](evidence/coordinate-candidate.patch)
only in a development branch after verifying SHA-256
`98e69f79ffbdbe5b70083bc7877b874addd81db3dbc51167154884db4a4ff713`.
The patch documents the historical loopback candidate. Draft PR #126 also
contains the integrated dependencies, approved evidence and source.

The candidate reads the original validated ICM X/Y attribute values
and packed link coordinates for native imported assets only. It
requires an affirmative EPSG:27700 declaration each time. It downloads
a separate, explicitly labelled EPSG:4258 JSON file with original and
converted coordinates and typed link endpoints. Manual assets and
schematic positions are excluded. The screen camera, source data,
hydraulics, topology and chainage are untouched.

The candidate bounds each worker batch to 6,000 coordinates and caps
one JSON export at 100,000 positions to limit temporary object and
string memory. The dense browser scenario below exercises the cap. Browser heap at
this limit remains unmeasured.
The worker reads the fixed, first-party pinned library and compressed
OSTN15 archive only when conversion is requested. It verifies the
original grid byte length and SHA-256 before registration, uses the
grid as mandatory, terminates on close and offers no fallback route.

For the loopback-only fixture, apply the patch in a separate clone.
Overlay the two touched JS files onto a clean v3.1.1 **browser test
fixture**, and place the exact assets from
[the coordinate study](coordinate-operation.md) at
`vendor/proj4js-2.23.0/proj4.js` and
`vendor/ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz`. This is an
instrumented fixture, not a production build. Launch a loopback static
server on port 8890, then run
`node evidence/check-coordinate-candidate.cjs /path/to/official-fixtures`
with the repository Playwright installation.
[Browser results](evidence/coordinate-candidate-browser.json).

The loopback logs showed both browsers requested only GET paths for
the coordinate worker, vendor JS and compressed grid after activation.
Firefox's Playwright interception did not surface the worker's
`importScripts` request. The loopback server verified that the fixed
vendor URL returned 200. The maintainer approved both exact source hashes below and the vendor
manifest on 2026-12-07 for PR #126.

| Candidate file | SHA-256 |
| --- | --- |
| `web/assets/network-schematic.js` | `f2264dc1431446841d7637d71d8b16e5a08d61a4a9bfb6b30207c8e511a0d5da` |
| `web/assets/network-coordinate-worker.js` | `9dae2262cbdd37b81d906ecf336ef3cb7c2ba139045bae9f50174670b139d52f` |

The recovery test exposed focus loss on Escape and a generic error for
points outside the grid. The corrected dialog restores focus to the
visible menu control. The worker gives an actionable area error and
suppresses the third-party conversion diagnostic containing the
coordinates. Cancel during an intercepted grid request, missing and
corrupt grids, retry and a byte-equivalent coordinate export after
restoring a saved network all passed in Chromium and Firefox. A
restored fixture with an out-of-grid point produced no download.

A synthetic native CSV with 1,600 nodes, 1,599 links and exactly
100,000 coordinate positions exported about 10.47 MB of JSON. A
single run took 1.12 s in Chromium and 1.19 s in Firefox from the
convert click to reading the local download. Both rejected 100,001
positions before a coordinate worker request or download. The source
state remained unchanged at the permitted limit and no unauthorized
requests were observed. This is one representative executor run.
[Dense browser results](evidence/coordinate-candidate-dense.json).

The independent Terra design review exercised the real loopback workflow
in Chromium and Firefox at 1280 × 800. It found that the explanatory
paragraph was not part of the accessible dialog description, the
preflight hid the included/excluded link counts, and the out-of-grid
message did not indicate the corrective action. The candidate now
presents the linked description and scope before confirmation and
directs engineers to check source CRS and OSTN15 coverage. Both
browser recovery tests passed the revised UI. A screen-reader session
and final exact-revision approval are pending.

The local packaging candidate adds six pinned vendor files and records
the bundled MIT notices and the OSTN15 BSD-2-Clause notice. The candidate
vendor verifier passed all 28 pinned files. Its CycloneDX SBOM identifies
Proj4js, MGRS and WKT Parser by npm purl, and OSTN15 as data. The full
OSV check reported zero unresolved advisories, with two previously
reviewed SheetJS matches retained. The replay tool takes the already
pinned development archive files and verifies each output against the
local manifest before writing. Apply the [packaging patch](evidence/coordinate-packaging.patch)
in the candidate clone and run
`python evidence/stage-coordinate-vendor.py /path/to/geodesy-fixtures /path/to/candidate`.
[Dependency audit](evidence/coordinate-packaging-audit.json).

Exact-source approval covers the two source files above and vendor
manifest SHA-256
`09bd4ee30ffa0951b6fea96c1c9c1cbc1aaf08f84105cad4a69251cfaa7f22e4`.
The existing confidentiality and claims verifiers rejected the
new bytes before approval. After maintainer authorization, the source
register records a specific review and the claim register binds SC-02,
SC-03 and SC-05 to the relevant exact evidence. Both unchanged verifiers
pass. The authorization is limited to these source and vendor digests. Engineering and design reassessment and protected
production checks are required before any merge. Dex's handoff has not arrived. The combined candidate displays each recorded source classification and keeps independent direction evidence. The separately tracked Verification report remains unchanged.
