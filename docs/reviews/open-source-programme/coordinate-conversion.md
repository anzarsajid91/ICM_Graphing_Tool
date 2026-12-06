# Coordinate conversion discovery

## Verified Hydra Bench baseline

The native ICM import accepts planar metre coordinates, preserves
original imported attributes and converts the northing sign for screen
display. It handles link vertices and authoritative hydraulic fields
separately. The import currently asks the engineer to confirm metres.
It does not declare or transform a coordinate reference system (CRS).
Its current source coordinate bound is 1,000,000 in either direction.
An X/Y pair, an easting/northing label or metres alone does not identify
a geodetic CRS. [Native import](https://github.com/anzarsajid91/ICM_Graphing_Tool/blob/115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4/web/assets/network-schematic-core.js#L410).

Dex's original Markdown has not been shared to this session. Repository
branches, PR/issue searches, workspace Markdown and accessible project
Pages did not yield an attributable copy. The user reports that Dex
saved the file privately. The following is an independent Hydra Bench
assessment, pending comparison with Dex's actual observations and scope.

## Proposed engineering boundary

- Add explicit source CRS, horizontal units and axis-order selection or
  authoritative metadata review. Keep `Unknown / model-local` fully
  supported, with no automatic inference or conversion. Validate
  area of use, plausible extents, finite values and operation limits.
- Convert a **derived geographic view or export**. Preserve original
  X/Y, vertices, typed identities, direction and source fingerprints.
  Apply one transformation to node points and all incident link
  vertices, including bends and monitor positions where actual source
  coordinates are present. A host pipe ID alone does not identify a
  geographic point on that pipe.
- Store the input/output CRS, operation identity, coordinate order,
  original values, transformation resources and accuracy provenance.
  Keep schematic layout, reported conduit length, chainage, levels and
  vertical datum out of this horizontal transformation. Where a vertical
  change is needed, scope and validate it separately.
- Start with a few source pairs that representative users actually
  need. British National Grid is a likely candidate for UK files.
  Assess Irish Transverse Mercator separately where there is such an
  export. RFC 7946 GeoJSON serializes longitude before latitude. Document
  source axis conventions explicitly. Never infer a CRS from the
  client, IP, guessed country or coordinates alone.

## Candidate and reference evidence

Proj4js `2.23.0` is a conditional geometry-only research candidate.
The exact package declares MIT with notices. npm reports 824,490 bytes
unpacked and dependencies `mgrs` and `wkt-parser`; that number is
not its runtime bundle size. Confirm each transitive and optional
GeoTIFF/grid dependency, exact bundled bytes and redistribution terms.
No library or grid is added to the current Hydra Bench release.

For British National Grid, the Ordnance Survey identifies OSTN15 for
horizontal OSGB36–ETRS89 transformation. OSGM15 is separate height
work. A gridless approximation cannot silently substitute for an
OSTN15 operation. A proposed grid must be pinned, licensed and bundled
locally or explicitly selected from a local file, with no hidden
download, basemap, geocoding or query-side location disclosure.

[Proj4js v2.23.0](https://github.com/proj4js/proj4js/releases/tag/v2.23.0) ·
[Pinned licence](https://github.com/proj4js/proj4js/blob/v2.23.0/LICENSE.md) ·
[Exact npm metadata](https://registry.npmjs.org/proj4/2.23.0) ·
[OS transformation authority](https://www.ordnancesurvey.co.uk/geodesy-positioning/coordinate-transformations) ·
[UK geospatial register](https://www.gov.uk/government/publications/uk-geospatial-data-standards-register/national-geospatial-data-standards-register) ·
[RFC 7946](https://www.rfc-editor.org/rfc/rfc7946.html).

## Acceptance before implementation approval

Use published control vectors and an independent PROJ or national
authority comparison for each chosen operation. Include known CRS,
swapped axes, out-of-area points, missing grid, coordinates close to
projection boundaries, and legacy unknown/local-CRS saves. Faults need
explicit messages and no silent fallback. Validate the advertised
precision against authoritative references, not only a round trip.

Reimport a representative ICM network and confirm original conduit
lengths, longitudinal profiles, hydraulic evidence and source
connectivity remain valid. Check actual local geographic export and
axis order. Test offline, browser-local request interception, small
and dense scenarios and source-project revision identity. Estimate
dependency, grid size and memory before adoption. Preserve evidence of
Dex's specific plans if and when the original document is supplied.
