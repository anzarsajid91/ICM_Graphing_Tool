# Standalone bulk coordinates feasibility

The verified Network Schematic workflow in PR #126 keeps all imported
source positions and works within the native ICM importer’s existing
absolute coordinate limit of 1,000,000 m. The standalone candidate
would be a local utility, independent of project geometry and that
importer. It does not require a basemap or another library.

The existing pinned XLSX reader validated an Excel-compatible synthetic
workbook with generic headings and northing before easting. The proof
applied an explicit column assignment and OSTN15 conversion. Chromium
and Firefox each matched all 40 official BNG-to-ETRS89 controls, including
the six northings above the ICM importer limit. Worst absolute axis
difference was 6.6521068 × 10⁻⁸ degrees on both browsers. Both were
offline with zero network requests. A typed XLSX re-export preserved
leading-zero reference `00127` as a text cell and geographic coordinates
as numeric cells. A cached formula in the coordinate column, a missing
coordinate and an out-of-coverage row were rejected. The existing safe
CSV encoder retained negative numeric coordinates and escaped a
formula-like untrusted identifier.

The prototype demonstrates fit for the pinned library and local CRS
engine. It is an engineering feasibility check and has no product UI.
Before implementing, integrate the shared worker rather than retaining
the generated test-only implementation, batch inputs, reject formula
cells in both configured coordinate columns, and make axis order and
units explicit for each route. In a production forward tool, require
eastings then northings in metres for input and distinguish the output
longitude-first column names. For reverse conversion, independent
control vectors already exist and must be exercised through the same
normal file/preview/review path. Never infer CRS from plausible ranges,
spreadsheet formatting or a column title. Keep unresolved rows visible,
export only engineer-reviewed rows with statuses and provenance, and
never invent values or substitute another operation.

Use the existing validated workbook envelope and worksheet limits as
the first implementation boundary. Any relaxation requires an actual
measured workload and security review. Include UTF-8 and Excel
interoperability with numeric precision, selectable sheet and headings,
quoting, preserved leading zeros, formula rejection, partial failures,
empty data, cancellation, repeated jobs and large-input protections.
An XLSX output gives typed identifiers without relying on Excel’s CSV
type inference. A CSV option should explain importing identifiers as
text when users need their leading zeros.

[Browser results](evidence/bulk-workbook.json) ·
[Reproduction](evidence/check-bulk-workbook.cjs) ·
[Independently qualified operation](../schematic-bng/coordinate-operation.md).
