# Selective ELK placement for Network Schematic

Independent engineering geometry observation for Hydra Bench `7866c921b5b9256ae3e6cbdc0be4b89bd5767057`, 7 December 2026.

The cyclic fixture supports an isolated product integration candidate. Use ELK to propose node positions for a bounded, sparse, connected Engineering schematic with confirmed cycles. Widen the candidate horizontally, then use Hydra Bench’s native router and renderer. Keep native geometry when the abstracted graph or its rendered result falls outside the demonstrated envelope. The dense fixture and the prior padded-port adapter rule out a general replacement.

## What was exercised

The loopback test server served the existing exact-head site. The benchmark verified the build metadata and the SHA-256 bytes of the schematic renderer, core, review, diagram and CSS files against the exact checkout. Playwright imported three synthetic CSVs through the normal Engineering schematic UI, took Fit canvas screenshots and downloaded each actual whole-view SVG. Chromium 140.0.7339.186 and Firefox 141.0 both ran the comparison at 1440×1000 CSS pixels. The reference also imported both canonical monitor locations through the UI.

For each layout, Hydra Bench projected the imported source itself. The experiment replaced the returned geometry for the exact projected graph in memory. Every SVG continued through the original renderer and publication path. Tests checked each reach’s ordered member path from source endpoints through successive source records, exact browser SVG reach identity, exact ordered member metadata and classifications, unique accounting for every source node and link, monitor count, source snapshot equality, finite orthogonal route geometry, nominal arrow direction, uncertainty styling, and actual frame or circle contact. Checked-in source, release assets and protection files stayed untouched.

The padded experiment reproduced the earlier geometry mapping with a node-box clearance allowance. The explicit-port experiment used physical dimensions, fixed East/West ELK sides, circular port snapping and native geometry for uncertain routes. The placement-only experiment held the ELK positions as test-only native routing constraints and used native routes on all links. The widened experiment multiplied ELK x-coordinates by 1.75 before the same native routing step to make horizontal segments long enough at Fit. ELK received only temporary handles, box dimensions and confirmed adjacency. The widened experiment never used ELK route geometry. The value 1.75 is an observed trial, and its generalization needs testing in the integration candidate.

Crossings count strict intersections between orthogonal segments on reaches without a shared endpoint. Overlaps count positive-length co-linear segments and are also recorded for reaches that do share an endpoint. Port placement uses the authored SVG geometry rather than stroke-inclusive rectangles, which differ between Chromium and Firefox. The ordering proxy counts same-side port inversions relative to the destination-axis order, alongside explicit reach member order assertions. Label intersections use live SVG text boxes. Native clearance obstructions include margin for potential labels and are distinct from intersections with the physical symbol. Whole-sheet font size estimates fit the SVG into a 1000×700 CSS pixel print area. Both cyclic publications still need zoom, a larger sheet, or regional export for legible reading.

## Three-fixture results

| Synthetic source and projection | Layout | Clearance obstructions | Published crossings | Unrelated overlaps | Missed published ports | Published labels hit by route | Estimated smallest A4 text |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reference 101/101 to 14/14 with two monitors | Native | 0 | 0 | 0 | 0 | 0 | 7.83 px |
| | ELK padded | 0 | 0 | 0 | 28 | 2 | 12.00 px |
| | ELK explicit ports | 0 | 0 | 0 | 0 | 0 | 10.54 px |
| | ELK positions, native routes | 0 | 0 | 0 | 0 | 0 | 10.54 px |
| Cyclic 100/108 to 99/107 | Native | 1 | 254 | 159 | 0 | 1 | 1.62 px |
| | ELK padded | 0 | 5 | 0 | 212 | 0 | 2.53 px |
| | ELK explicit ports | 6 | 18 | 0 | 0 | 9 | 2.94 px |
| | ELK positions, native routes | 0 | 9 | 0 | 0 | 0 | 2.92 px |
| | Widened ELK positions, native routes | 0 | 12 | 0 | 0 | 0 | 2.92 px |
| Dense 60/226 to 60/226 | Native | 0 | 339 | 376 | 0 | 0 | 2.22 px |
| | ELK padded | 0 | 399 | 0 | 452 | 0 | 4.78 px |
| | ELK explicit ports | 34 | 399 | 0 | 0 | 23 | 3.46 px |
| | ELK positions, native routes | 2 | 636 | 29 | 0 | 1 | 3.46 px |

The native reference had no published port-order inversions and 25 displayed labels. The explicit-port ELK reference had one inversion. The placement-only reference retained 22 labels in Chromium and 24 in Firefox. Both candidate layouts retained the two monitor marks. The native renderer’s label suppression responds to actual available space. Compactness alone does not justify switching an already readable reference diagram.

The plain cyclic hybrid retained 29 of 106 nominal arrows at Fit, compared with 83 in native, and suppressed the sole published reach-count annotation. Widening restored all 106 Fit arrows and the annotation, retained all 99 node names, kept the uncertain link dashed and arrowless, and reduced shared-endpoint overlaps from 18 to 1. No missed or coincident ports, order inversions, incorrect arrows, physical symbol strikes, clipping, or text overlaps were observed. At Fit, both browsers retained 24 visible labels, up from 5. Three Fit labels hit wires in each browser, matching native Chromium and one fewer than native Firefox. The published result was byte-identical across both browsers for native and widened cases.

| Actual whole-view cyclic SVG | SHA-256 |
| --- | --- |
| Native | `45de420fdf3c6dd5bff7f8f3a38761cb937a45cc15c1e18b4baa1f04ee6933d1` |
| Widened placement and native routing | `3d2f28a5c2f78f542416702e6cdb29712c4dc2e38d38eff21ce077db7fcb49ac` |

The widened cyclic report-fit PNG made the effect visible: the native output stacked many long vertical routes through a narrow left-hand region. The candidate exposes the tributary hierarchy and avoids nearly all of those intersections, although the lower cyclic cluster still requires zoom. The dense result illustrates why removal of shared lanes alone cannot justify a candidate that increases crossings.

## Browser worker and release boundary

The npm v0.12.2 tarball matched recorded npm SHA-512 `YC42gyUwsOeKWB/EVTr1abEnNhDEoz+qeLshCBufNW0qrJPcxk+/s1lih4Sbke4BOgjficJGvJ2D9jL/QTC/ew==`. The original Node probe bytes and the archive's bundled JS match exactly. The extracted metadata declares `EPL-2.0 OR GPL-3.0-or-later`; Hydra Bench diagram source declares `AGPL-3.0-only`. The archive includes the EPL-2.0 license and Exhibit A template mentioning the secondary licence. The distribution must also be traced to the actual source declarations and third-party notices. EPL §§3.1–3.3 set source availability, permitted distribution terms and retained notice conditions. The selected wrapper and generated worker need a separately documented distribution decision preserving notices and corresponding source. This experiment did not make that decision for the maintainer. [Pinned release](https://github.com/kieler/elkjs/releases/tag/0.12.2) · [EPL-2.0](https://www.eclipse.org/legal/epl-2.0/)

| Exact npm artifact | SHA-256 |
| --- | --- |
| `lib/elk.bundled.js` | `f17e0d78eb2b7262907c4503376399f75a4c6e78cfbc6ad677c94a3def5cd54c` |
| `lib/elk-api.js` | `ccca46175c05bbd280b5de6c9853103711e52c666a101f145b717e345363e24d` |
| `lib/elk-worker.min.js` | `217396b27499391bf3a44890a9c54946ce9e1449fec5c2e195ad1df7f8aa7443` |

The actual browser API started the worker from a fixed same-origin loopback path. After startup, each layout request ran with the context network disabled. Geometry agreed with the pinned Node bundle exactly and repeated deterministically before the unchanged renderer exported the same SHA-256. Browser guard results were 36 Chromium requests and 37 Firefox requests with zero violations, including the two fixed research downloads. The source scan found the API’s explicit worker constructor and worker messaging and no direct references to fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource or importScripts in those two exact files. These are bounded observations from the exercised wrapper and fixture. Cold offline application installation, normal production CSP, release request inventory, governance, build confidentiality approval and distribution are separate integration checks. Warm browser-worker timing for this case was 163 ms Chromium and 239 ms Firefox, measured around a layout round trip after worker startup and before native rerouting. Native layout medians in that worker run were 18.5 and 32 ms. The UI can display native geometry immediately while any optional local candidate computes.

## Product integration criteria

- Calculate eligibility after the native Engineering projection. Build the directed graph with only links for which `C.directionInfo(link).uncertain` is false. Use existing `R.index` and `R.strongComponents` to detect multi-node SCCs and confirmed self-loops. Scope the first candidate to sparse connected horizontal standard Engineering diagrams comparable to the 99-node/107-link fixture. That fixture has eight SCCs of two nodes, maximum nominal incidence degree four, and one uncertain link. Additional SCC sizes, self-loops, disconnected components, dense networks and vertical layouts need their own fixtures before eligibility. Existing native quality scoring is limited to 180 points per component. Use that bound at most, with a sparse edge budget close to the exercised diagram.
- Keep the native layout active by default. Native handles manually pinned positions, manual waypoints, hidden or traced scope, user-controlled expansions and other specialized or stale states. Match current projection, mode, orientation and revision before applying an asynchronous result. Keep direction flags, source coordinates, route semantics, ordered provenance, reach membership, node labels and monitors in the native model. Accept unique finite node positions from the worker and route the entire candidate once through native logic. Candidate positions may live in derived cache under a revision key rather than be persisted as source or user-authored pins.
- Preflight native versus candidate obstruction, crossings, overlaps and bends. Require lower crossings with no clearance or symbol regressions and no new coincident, misordered or detached ports. Verify Fit and whole-view SVG labels, arrows, uncertainty, route annotations, monitors and selection identity. Treat crossings without junctions, any source or direction mismatch, loss of annotation/arrow availability, increased rendered label collisions or failed quality checks as fallback conditions. A lower crossing score alone did not catch the padded and plain-placement failures.
- Before shipping a selector, add held-out sparse cycles, varied SCC sizes and shared endpoints, parallel opposite-direction links, uncertainty, dense and disconnected fallbacks, manual edits, viewport size and zoom, locally exported reports, and late worker responses. Keep eligibility and renderer parity gates observable. This experiment exercises one successful cyclic family and two rejection examples, with no held-out generalization claim.

## Local reproduction

In a non-production development environment, set:
`HB_ELK_SOURCE` to the frozen 7866c92 source checkout,
`HB_ELK_SITE` to its assembled Pages directory,
`HB_ELK_WORK` to the writable evidence directory, and
`HB_ELK_BUNDLE` to the verified upstream browser bundle file
(prior benchmark named it `hb-oss-engineering-elk.cjs`).
For the browser-worker mode, place the pinned API/worker at
`$HB_ELK_WORK/vendor-review/package/lib`. Use the repository’s pinned
Playwright and installed Chromium/Firefox builds. Use the machine’s
writable temporary directory if required.

```bash
node compare.mjs
HB_ELK_RUN=cyclic-refinement HB_ELK_CASE=cyclic-100 \
  HB_ELK_PROFILES=native,positions,positions-spread node compare.mjs
HB_ELK_BROWSER_WORKER=1 HB_ELK_RUN=cyclic-worker HB_ELK_CASE=cyclic-100 \
  HB_ELK_PROFILES=native,positions-spread node compare.mjs
```

[Native SVG](cyclic-100-native.svg) ·
[Candidate SVG](cyclic-100-positions-spread.svg) ·
[Native report-fit PNG](cyclic-100-native-report-fit.png) ·
[Candidate report-fit PNG](cyclic-100-positions-spread-report-fit.png) ·
[Chromium metrics](chromium-metrics.json) · [Firefox metrics](firefox-metrics.json).

## Integrated real-control pilot

An isolated application candidate adds a keyboard-operable **Preview
cyclic layout** action for one bounded family of connected, sparse
diagrams with two-node cycles. Native projection and routing remain
authoritative. The optional worker receives synthetic handles, adjacency
and symbol footprints locally. Output validation checks handles, geometry,
ports, crossings and rendered labels before showing the preview. The
action left the canonical network snapshot and browser save byte-equivalent
and restored the default geometry on a second activation.

The [matched browser proof](control-pilot.json) records identical
source digests in Chromium and Firefox. Both exported the same SVG SHA-256
and demonstrated 254 → 12 published crossings, with 106 arrows retained
at Fit and in the export. There were zero observed request violations in
36 and 37 requests. The [isolated source patch](control-pilot.patch)
replays from the programme base and has SHA-256
`430fbdee9296c291f44c43d1f5037ac9462a7d63790944cd8041ebab829a5de8`.
The patch is evidence only. It includes no dependency files or approval
updates. A corresponding-source/licence check and exact combined
engineering and design reviews remain required.

npm’s package signature and attestation bound the released package to
wrapper commit `4ef2a1def157aab8a5ba6ae0807f888c982f8f7d`.
The wrapper API was reproduced byte-for-byte from that source. The
published Java worker’s exact origin and transitive source notices still
need evidence. The matching Eclipse ELK Java tag is
`cd287dc28adc79628ebaaee93d4e47b9e54f4622`. Checking a pinned rebuild removes
the uncertain mutable snapshot from the proposed development workflow.
[Java release source](https://github.com/eclipse-elk/elk/releases/tag/v0.12.2)

The later worker-only pilot uses the pinned source-built worker and the
browser's structured-clone messages. It does not load the elkjs API script.
Both browsers repeated 254 → 12 crossings, 106 nominal arrows and the same
report SVG. The application guard measured 35 and 36 requests with no
violations. Two independent clean builds reproduced the exact worker hash;
43 upstream tests passed. Optional-worker co-distribution is still subject
to maintainer licence review. Local production source approval has not been
changed. [Source build](source-build.md) · [Worker boundary](worker-boundary.md) ·
[Guava applicability](guava-applicability.md) · [Browser proof](worker-only-browser.json) ·
[Replay patch](worker-only.patch).
