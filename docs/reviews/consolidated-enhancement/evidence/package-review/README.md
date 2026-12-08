# Unified candidate packaging and assurance checkpoint

This checkpoint supports draft PR #127. The clean evidence branch can
be inspected and replayed without changing the unmerged PR history.

## Candidate recovery

Apply [the candidate patch](packaged-source.patch) on the recovered draft
tree. Extract the [notice and build-input archive](../elk-source-material/worker-notices-and-build-inputs.tar.gz)
into `web/vendor/elkjs-0.12.2`. The archive keeps the upstream notices
byte for byte and excludes the executable. Build the optional standalone
worker using the [cache-reset recipe](../elk-source-material/recovery-recipe.md)
and the archive's included dependency lock. Restore the
worker only under its recorded checksum. The independent clean offline
rebuild reproduced those bytes. The worker executable stays out of this
evidence branch until the maintainer approves the distribution arrangement.

Run `python scripts/verify_vendor.py` to validate all 53 inventory
entries. The manifest includes compiled runtime source-module coordinates
in addition to their GWT descriptors. The audit queried those alongside
the existing pinned browser components and reported no unresolved indexed
advisories. The separate development-compiler audit recorded one upstream
native JVM Guava issue. The existing bounded applicability analysis ties
its absent deserialization path to the worker artifact, and the build
inputs stay development-only.

[Exact protected input inventory](high-risk-inputs.sha256) ·
[Independent technical packaging review](unified-packaging-technical-first-pass.md) ·
[Verified corresponding-source links](elk-public-maven-source-links.json) ·
[Expanded advisory query](elk-sdk-osv-expanded.json) ·
[Development Guava disposition](GUAVA-ADVISORY.md).

## Browser and engineering evidence

The local packaged fixture installed and observed 190 fixed files in both
desktop browsers. Both reopened disconnected, imported the 101-node
network, exported a schematic, checked OSTN15, produced an XLSX while
preserving the original tab's finished spill result, exercised the
optional layout, and removed its own cache. The observed request guard
found zero violations. The full fixture is distinct from the normal
protected build. Minor source-offer wording and advisory metadata
changes after the offline runs require a fresh integrity check when
assembling the protected build.

Both browsers separately exported byte-identical native or preview
schematic SVGs for the reference cyclic fixture. When the worker request
was blocked, the default SVG was byte-identical to the native export.
Both exports retained 106 nominal arrows and all 108 source links.
The two-browser cross-review follow-up dismissed the all-sheet readability
warning without downloading, captured a warning-free visible area covering
48 source links with uncertainty disclosed, and cancelled a delayed worker
by keyboard. Focus, source and the original SVG remained intact.
The typed workbook test exported three correctly formatted source IDs
and withheld all five invalid cases. Event Review and network report
mode regression passed in both browsers through normal report downloads.
The five-mode HTML reports carried each mode's actual accessible image
name and caption. Both browsers showed the import prerequisite when a
network report was attempted empty, retained the selected template while
visiting Network and succeeded on retry.

The reconciled Python suite collected 572 cases. 571 passed. The one
failure is the expected exact-security-claim approval gate on
`SECURITY.md`. The existing JavaScript privacy, topology, engineering
and recovery units passed after restarting tests that needed writable
temporary storage. No test or scanner was suppressed.

Five alternating cold Chromium contexts at 1440 × 1000 measured a median
ready time of 200 ms on the source for deployed v3.1.1 and 208 ms on the
packaged fixture. Median first contentful paint was 100 and 92 ms,
respectively. The candidate loaded one more request and about 14.6 kB.
The optional layout worker and coordinate grid were absent from the
startup requests. These are exploratory local timings. The recurring
protected performance job remains mandatory.

[Packaged offline proof](packaged-offline-browser.json) ·
[Chromium layout results](chromium-layout-results.json) ·
[Firefox layout results](firefox-layout-results.json) ·
[Measured startup](startup-comparison.json).

## Open gates

Review the [proposed source and claim scope](claim-review.md) and the
[secret scan disposition](../../security-review.md). Separate maintainer
approval is needed before the old unmerged PR branch can be replaced.
Security evidence digests and the dependency approval are still tied to
their original protected sources. Exact-head hosted tests and both
independent final verdicts remain mandatory. The live release remains
v3.1.1 and there is no new deployment.
