# Independently checked horizontal coordinate operation

The existing ICM native importer accepts X/Y in metres, capped at
1,000,000 in each direction. It maps northing to a screen Y sign and
preserves original source attributes. These behaviors do not establish
a geographic CRS. The eventual workflow must support unknown/model-local
geometry and must not apply geodetic conversion until the user confirms
or supplies source CRS and axis order.

## Validated numerical candidate

- Projected `EPSG:27700` OSGB36 / British National Grid eastings and
  northings in metres, and `EPSG:4258` ETRS89 geographic coordinates
  with application input and output axis order explicitly stated.
- Mandatory OS official `OSTN15_NTv2_OSGBtoETRS.gsb`, 15,240,384
  bytes, SHA-256
  `bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2`.
  The OS guide links to the BSD-2-Clause terms for the transformation
  data and requires the Ordnance Survey copyright and database rights notice.
  The guide itself has separate reproduction terms.
- Exact Proj4js 2.23.0 published MIT distribution, npm SHA-512
  verified against registry metadata. Bundled browser distribution
  `dist/proj4.js` is 135,971 bytes, SHA-256
  `3c800c9082229fe58fef68ed458b720ec81d9e9a398e71908275aeaecd76b437`.
  The embedded dependency archive identities and licence notices are
  identified below. Publication and the manifest update remain pending.
- A geographic result is a derived record. Source coordinates,
  connector vertices, source CRS and identity remain preserved.
  Longitudinal profile chainage, conduit lengths, ground levels,
  vertical datum, source topology and trace semantics retain their
  authoritative engineering inputs.
- Only these directions have been validated. Missing grid,
  unsupported declared CRS, out-of-area and invalid results must fail closed.
  Valid-looking swapped axes or local metre coordinates cannot be
  differentiated numerically from British National Grid. Explicit user
  confirmation of both CRS and axis convention is a validation dependency.
  No silent Helmert fallback. RFC 7946 GeoJSON uses WGS84 longitude
  and latitude, so ETRS89 cannot be written as RFC 7946 without a
  separately reviewed operation and precision statement.
- Browser packaging must load only pinned application-origin
  resources. No basemaps, geocoding, tracking, URLs containing
  input coordinates, or site data returned to an external processor.
  The final browser tests must intercept requests, exercise offline
  local operation and verify supported coordinate format and labels.

To reproduce, download the official NTv2 archive and extract the four
`OSTN15_Test` input/output files and the OSGB-to-ETRS grid to a temporary
development directory. Extract `package/dist/proj4.js` from the exact
npm archive to that directory, verify the digests above, and run
`node reproduce-ostn15.cjs` from that directory. The prototype compares
the output to the official vectors in both directions. The test
error limits, 0.025 m and 0.0000003°, are fixture acceptance limits
and should not be represented as engineering survey guarantees.

[OS transformation and vectors](https://www.ordnancesurvey.co.uk/geodesy-positioning/coordinate-transformations/resources) ·
[OS official description and EPSG codes](https://docs.os.uk/more-than-maps/a-guide-to-coordinate-systems-in-great-britain/datum-ellipsoid-and-projection-information) ·
[Proj4js pinned release](https://github.com/proj4js/proj4js/releases/tag/v2.23.0) ·
[Licensed Pinned package](https://registry.npmjs.org/proj4/2.23.0).

## Offline browser controls

From the same development-only fixture directory, run
`NODE_PATH=/absolute/path/to/node_modules node /path/to/reproduce-ostn15-browser.cjs`
with the repository Playwright version and its Chromium and Firefox builds.
The harness reads the local bundle and grid, disables browser networking,
blocks service workers and aborts any attempted request. Both browser
engines passed all eighty published controls with zero requests and
rejected the three invalid inputs. This isolates the numerical operation
from the application integration, which requires a separate check.
[Browser results](evidence/ostn15-browser-controls.json).

## Optional compressed grid

Deterministic `gzip -n -9` reduces the development artifact from 15,240,384
to 6,650,509 bytes (56.4% smaller). The compressed SHA-256 is
`cf4d4efcad15b74c1f3755edeb23cf05344ae4a1bdc80dd135b6483daef57cea`.
With the same Playwright setup, run `check-compressed-grid.cjs` from the
directory containing the resulting `ostn15.gsb.gz`. An intercepted
synthetic secure document enables Web Crypto. The harness then disables
networking, bounds decompressed output to the official byte length, and
compares the bytes to the pinned official checksum. Both Chromium 140
and Firefox 141 rejected truncated input and excess output. The single
unpack measurements (102 ms and 56 ms) illustrate the cost on this
executor and exclude transfer, base64 setup, hashing and grid
registration. No application resource was changed or selected for
production.
[Browser packaging results](evidence/ostn15-compressed-grid.json).

## Native ICM coordinate adapter proof

The native ICM import stores Y with an inverted sign for display. Packed
link geometry above 32 interior vertices falls back to a straight display
link while the original packed text stays in the imported attributes. An
isolated adapter check converted an OS control point and recovered all 37
vertices of a synthetic ICM link from those original attributes. It left the
typed endpoint IDs, source geometry, conduit length and ground level unchanged.
Unknown/local and unsupported CRS declarations, missing source content and
damaged packed geometry were rejected.

This is a test of the original-fields approach. The prototype JSON is
separate from project and interchange formats. It labels the source
eastings/northings and ETRS89 longitude/latitude explicitly. No CRS can
be inferred from display extents, the native metre fields alone or the
destination operation. A runtime workflow would also need to bind the
user's CRS declaration to the source revision and keep export scope and
skipped locally created objects visible to the user.

Run `node check-native-coordinate-export.mjs /path/to/development-fixtures`
with the same official inputs and pinned Proj4js distribution.
[Adapter result](evidence/native-coordinate-export.json).


## Distribution and dependency evidence

The published minified Proj4js 2.23.0 dist was checked against its npm archive
and upstream commit `3277d2debb3f856158efd054e8fda988c17a018d`. The lockfile
pins `mgrs@1.0.0` and `wkt-parser@1.9.0`. The readable browser dist contains
the MGRS and WKT implementations. Both dependency archives match the
lockfile SHA-512 values. Their MIT notices are `package/license.md` and
`package/LICENSE.md` respectively. The 2012 MGRS notice must be retained
separately from the 2014 Proj4js/WKT notices. These permissive terms and the
grid's BSD-2-Clause terms allow bundling in an AGPL application with full
notices preserved. The transformation grid notice is:

> © Copyright and database rights Ordnance Survey Limited 2016. All rights reserved.

The readable distribution accepts a caller-supplied GeoTIFF object through
an optional interface. This is not a required library on the tested NTv2
path, which supplies exactly the pinned ArrayBuffer. A source scan of the
readable dist found no fetch, XHR, beacon, service worker, Worker
constructor or eval/Function calls. Exact-version public GitHub advisory
queries on 2026-12-06 returned no entries for the three bundled packages.
This is point-in-time inventory evidence. The complete browser resource
review and existing supply-chain gates remain required on a candidate.

If integrated, register all shipped assets, source and notices in the
first-party vendor manifest, account for every bundled component in
dependency and SBOM records, and update the fixed application resource
inventory and protected privacy checks. Fresh source and dependency
digests require semantic review and the applicable maintainer approval.
No manifest, claim, source approval or application binary changed here.

[Upstream lockfile](https://github.com/proj4js/proj4js/blob/3277d2debb3f856158efd054e8fda988c17a018d/package-lock.json) ·
[MGRS archive](https://registry.npmjs.org/mgrs/-/mgrs-1.0.0.tgz) ·
[WKT parser archive](https://registry.npmjs.org/wkt-parser/-/wkt-parser-1.9.0.tgz) ·
[BSD 2-Clause](https://opensource.org/license/BSD-2-Clause).

## Worker feasibility and memory

The pinned parser expands 952,501 shift records into JS arrays. A
single isolated Node 24 measurement with the 15.24 MB input resident
found roughly 228 MB additional heap before forced collection and 68 MB
after it. That measurement is evidence of parser allocation cost on
the executor. Browser worker heap was not instrumented.

A disposable same-origin worker ran in Chromium and Firefox. Each
browser loaded only the fixed test document, worker script and pinned
conversion library from loopback. The server was then shut down and
the browser context made offline before passing an in-memory grid or
points. The transferred buffer was detached from the sender. Worker
initialization took about 374 ms in Chromium and 277 ms in Firefox
on this executor while the main document continued drawing frames.
The two 6,000-point passes each reused the already initialized grid.
The official 40 inverse vectors matched the prior control runs. Both
browsers rejected an altered grid and a request beyond the benchmark
batch limit. The batch size is a test condition, not a limit on the
number of source vertices eligible for a future export.

The result supports lazy loading on explicit use, transfer of verified
buffers and worker cleanup. Whole-network conversion should send
bounded batches so a large number of source vertices does not require
a single allocation. Review actual product resource requests,
cancellation, error recovery and geometry coverage on an integrated
candidate.
[Worker test results](evidence/ostn15-worker-results.json) ·
[Node memory sample](evidence/ostn15-node-memory.json).
