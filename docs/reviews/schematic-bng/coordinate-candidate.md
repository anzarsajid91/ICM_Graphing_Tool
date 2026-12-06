# Local coordinate export candidate

Base feature checkpoint `82deaa2`. Apply
[evidence/coordinate-candidate.patch](evidence/coordinate-candidate.patch)
only in a development branch after verifying SHA-256
`76dc620d44b1dc28335089231009f2111a623137a7ff2d9a4713f774373de483`.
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
string memory. This cap needs candidate-scale timing and memory tests.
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
| `web/assets/network-schematic.js` | `51765511be86e738e511909bf61c65e7e4ccfa9fc700fb159348e0e249ed7af0` |
| `web/assets/network-coordinate-worker.js` | `e368b53ffa7e3be60334908a9b9919f58db061453e4064e45301dccac0d49e2a` |

Next run cancellation, restored-workspace, out-of-grid, missing/tampered
grid and dense geometries through the integrated UI. Complete the
artifact manifest, licence notices, advisory inventory, exact source
approval, engineering and design reviews and production checks before
any merge. Dex's handoff has not arrived. No change was made to the
schematic algorithms or the separately tracked Verification report.
