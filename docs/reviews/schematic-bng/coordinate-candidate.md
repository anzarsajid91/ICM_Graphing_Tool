# Local coordinate export candidate

Base feature checkpoint `82deaa2`. Apply
[evidence/coordinate-candidate.patch](evidence/coordinate-candidate.patch)
only in a development branch after verifying SHA-256
`7198beba17acd2c2d353683ee7bcfa21ab776fad80a46f2dbe1203bf7c12765b`.
The feature branch records the patch as review evidence; its production
source and protection records have not changed.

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
vendor URL returned 200. Neither source hash below has approval.

| Candidate file | SHA-256 |
| --- | --- |
| `web/assets/network-schematic.js` | `d1768f89a6a258890abe54d2460029e9aef9c92a3a5096cc9c44f5ca2ad21ac2` |
| `web/assets/network-coordinate-worker.js` | `75dd23db7173fb1779e4b503e50f3d02a70bcf9f7e75153a6a70d4b9c2a87fb7` |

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

Complete the
artifact manifest, licence notices, advisory inventory, exact source
approval, engineering and design reviews and production checks before
any merge. Dex's handoff has not arrived. No change was made to the
schematic algorithms or the separately tracked Verification report.
