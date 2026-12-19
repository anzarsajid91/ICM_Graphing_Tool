# Standalone coordinate workbook prototype

This prototype uses the existing fixed OSTN15 worker, audited grid and
pinned workbook reader. It adds a separate local workbook workflow for
explicit British National Grid easting and northing column selection,
source CRS affirmation, row-level errors, paginated review and typed
XLSX export.

The synthetic source used official Ordnance Survey coordinates. Chromium
and Firefox each converted 40 official BNG controls to ETRS89, including
six controls beyond the native ICM import coordinate ceiling. Maximum
axis error was 6.6521068 × 10⁻⁸ degrees. Both verified missing, formula
and out-of-grid row states, a leading-zero ID as a string, and numeric
coordinate output. Both also reviewed a 9,999-row workbook with a
formula reference excluded, 100-row pages, cancellation and retry,
repeat conversion and bulk selection. The browser test recorded only
fixed same-origin resource GET requests. These cases used a loopback
test site and public or synthetic inputs.

Apply the prototype patch in a separate checkout of 7866c92 for research
only. Its three source files are under web/bulk. Serve that development
web directory from loopback, and set HB_BULK_BASE_URL to the page URL
ending in /bulk/. Use the repository Playwright and installed Chromium
and Firefox. Run bulk-check.cjs with the official OSTN15 controls
directory as its first argument, and run bulk-workflow-check.cjs. Tests
create no external output and the optional screenshots are synthetic.

Independent design review reproduced an overstatement of review and
awkward scrolling at narrow desktop widths. The corrected prototype makes
the bulk action select converted rows for inclusion in the export,
labels the output as converted, and states that the workbook and
results live in tab memory until replacement or reload. It distinguishes
the standalone workbook workflow from ICM import. At a 640 × 450 CSS
viewport, both engines verified keyboard scroll in the named results
region. This is equivalent to the content area of a desktop at 200%,
rather than a measurement using the browser's actual zoom feature.
[Chromium zoom-equivalent view](bulk-zoom-chromium.png) ·
[Firefox zoom-equivalent view](bulk-zoom-firefox.png).

The standalone prototype still needs production integration, readable
source refactoring, source and privacy review, full accessibility
verification, and protected approval. Preserve the native network
import limit. Never infer CRS or axis order from numeric plausibility.
No new route, dependency or publication is authorized by this proof.

[Prototype patch](prototype.patch) · [Chromium](bulk-chromium.png) ·
[Firefox](bulk-firefox.png).
