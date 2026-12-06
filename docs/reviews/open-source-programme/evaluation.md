# Hydra Bench open-source evaluation

The evaluated production release is v3.1.1 at
`115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4`. Its existing measured
release baseline includes guarded Chromium and Firefox spill and
schematic journeys, exact deployed-resource verification and 11
independent matching spill cases. The offline baseline was taken
against the actual public version in fresh desktop contexts.
[Prior release verification](https://github.com/anzarsajid91/ICM_Graphing_Tool/blob/6c32c01/docs/reviews/v3.1.1/integration-handoff/live-v3.1.1/README.md).
[Offline observation](offline-baseline.json).

## Method and decisions

Scores are ordinal assessments from 1 (poor fit) to 5 (strong fit)
for the specific opportunity named in each row. Estimated weight
is `5E + 5U + 3A + 3P + 2M + 2R` out of 100, in table order.
High effort/risk scores mean lower implementation effort and risk.
Scores reflect present evidence for Hydra Bench, with engineering
and usability each weighted 25%, architecture and performance each
15%, maintenance and effort each 10%. They are suitability scores,
not measured speed comparisons.

An adoption requires separate affirmative gates for local-only
execution and data handling, first-party runtime resources, exact
licence and redistribution obligations, and preservation of canonical
engineering and supported workflows. Every shipped component must
pass browser verification. **Conditional** means one or more gates
still need proof. **Reference** means a usage outside the production
artifact. **Fail** means the evaluated integration conflicts with a
mandatory requirement or a suitable production form is unavailable.
Desktop browser fit below refers to evergreen Chromium and Firefox
feasibility. Except the specific isolated ELK probe, upstream project
inspection did not benchmark candidates in Hydra Bench. All exact
pins and licence sources are provided by the separate research records.

| Repository and reviewed pin | E/U/A/P/M/R | Score | Gate and class | Opportunity and practical disposition |
| --- | --- | ---: | --- | --- |
| ELK.js 0.12.2 | 4/4/4/2/4/3 | 72 | Conditional · B | Schematic orthogonal geometry worker only. Native source projection and manual routes stay authoritative. Measured substantial cyclic crossing reduction, but dense crossings regressed and compute was slower. EPL-2.0 or GPL-3.0-or-later choice and source obligations require verified packaging. Defer production. |
| Cytoscape.js 3.35.0 | 3/4/2/3/4/1 | 60 | Conditional · C | MIT Canvas graph candidate with well-established desktop support. A second renderer adds domain symbol, SVG, accessibility and source interaction parity work. Retain native SVG. Optional future read-only investigation view. |
| xyflow / React Flow 13.0.3 | 2/4/1/2/4/1 | 49 | Fail for current integration · C | MIT. Reference editor navigation and selection, with React/React DOM and its additional dependencies excluded from this static application. Existing domain editor covers core interactions. |
| Draw.io 32.8.0 | 2/4/1/1/4/1 | 46 | Reference · C | Apache-2.0 desktop-web design reference for SVG pagination, legends and diagram scope. Full editor and integrated file/backend features add an independent document model and substantial distribution footprint. No embedded app. |
| Apache ECharts 6.1.0 | 3/4/3/3/4/2 | 65 | Conditional · C | Apache-2.0. Synchronized views and active-data visuals are references for Flow Survey and Verification. Its separate drawing stack/subsetting still requires visual and export parity against Plotly and testing of render paths and extensions. |
| Grafana 13.2.0 | 2/4/1/1/4/1 | 46 | Fail for integration · C | AGPL-3.0-only default with exceptions. Home and Reports may reference status hierarchy. Server, plugins and network data connectors conflict with browser-local operation. |
| uPlot 1.6.32 | 3/4/4/4/3/3 | 71 | Conditional · B | MIT. Candidate for local long-series preview in Data and Flow Survey. Plotly remains chart/report authority. Measure precision, gaps, extrema, rescaling, keyboard use and profile/export handoffs; no dependency approved. |
| shadcn/ui CLI 4.24.1 | 2/4/1/2/4/2 | 51 | Reference · C | MIT CLI, component-level terms and dependencies separately pinned if reused. Native focus and action styling can borrow design principles without React/Tailwind migration. |
| Tabulator 6.7.1 | 3/4/3/3/4/2 | 65 | Conditional · B | MIT. Targeted large asset or evidence-table research. Existing spill matrices and accessible tables retain units, context and canonical exports. Benchmark virtualization only if measured row counts justify it. |
| Lucide 1.88.0 | 1/4/5/5/4/5 | 73 | Conditional · B | ISC with legacy MIT icon-specific notices. Only a missing, pinned individual icon would justify addition. Existing text, SVG and navigation cover the immediate gap. No remote font or icon loader. |
| EPA SWMM 5.2.4 | 5/2/2/3/5/2 | 64 | Validation only · D | EPA public-domain core with separate optional-component review. Use tagged native engine independently for aligned wastewater cases. Method and timestep differences cannot be treated as equivalent results or ICM certification. |
| EPA SWMM–EPANET UI MTP7r0 | 2/3/1/1/1/1 | 35 | Fail for reuse · C | Archived native PyQt/QGIS workspace. No verified overall UI software licence in pinned tree. Historical workflow reference without code/assets. |
| OWA EPANET UI distribution 1.0.5 | 2/3/1/1/3/1 | 39 | Reference · C | MIT source at pinned commit. Desktop Pascal and pressurised water-domain focus. References for report/asset UX and constrained future pressure cases, preserving the distinction in hydraulic methods. |
| Giswater plugin 4.18.0 | 3/3/1/1/3/1 | 44 | Fail for integration · C | GPL-3.0-or-later plugin with separate bundled terms. QGIS/PostGIS and native tools. Use inspection, source inventory and topology validation concepts only. |
| Leaflet 1.9.4 | 2/3/3/4/4/2 | 58 | Conditional · B | BSD-2-Clause. Flow Survey monitor geography only if a known CRS and local vectors provide a defined benefit. Tile requests and browser IP-derived map defaults excluded. Native engineering sketch stays independent of geographic coordinates. |
| DuckDB-WASM 1.32.0 | 3/3/2/3/4/1 | 55 | Conditional · B | MIT exact npm package with engine 1.4.3 and separate Apache Arrow terms. WASM/worker footprint and runtime extension loading need fixed first-party isolation and proof. Evaluate local indexing only if current import/query workloads miss measured budgets. |

There is no unconditional class A adoption in this evaluation.
The selected shared improvements use native browser APIs and
the existing design system. No candidate package is added to runtime
dependencies or the shipped SBOM. For potential adoption retain exact
distribution files and notices, check transitive licensing and security,
and document the chosen AGPL-compatible distribution before shipping.
Research versions, package evidence and upstream links are in
[graph research](independent/graph-research.md),
[engineering review](independent/engineering-first-pass.md) and
[product design review](independent/design-first-pass.md).

## Engineering and design priorities

| Priority | Workspace | Next bounded outcome and acceptance |
| --- | --- | --- |
| P1 | Home and IT Security | Use a native, opt-in offline copy of fixed app assets. Clear setup/ready/failure status. Verify navigation, lazy worker calculation, exports, cache identity and request restrictions after disconnecting. Status cards use existing focus and navigation semantics. |
| P1 prototype | Network Schematic | Evaluate ELK exclusively on layout geometry after the native hydraulic projection. Reject any candidate with a crossing score regression, endpoint/port error, loss of fit or readability, changed source identity, or unsupported rendering result. Expand to real browser export and dense memory evidence before revisiting adoption. |
| P2 | Data and Time Series | Compare Plotly and a small preview renderer only at a demonstrated density bottleneck. Measure extrema/gaps and precise cursor behaviour after resampling, scope and import are retained. Keep source unit evidence and original values. |
| P2 | Spills | Preserve count and duration matrices, exact coverage and 12/24 attribution. Improve result explanations and display density with native tables and the existing linked view before adding table packages. Reuse the hand-derived parity cases. |
| P2 | Flow Survey and Verification | Evaluate linked cursors and synced time windows using the current plot system. Preserve common support, gap, rainfall and unit validity. Compare a renderer only if linked interactions and export fidelity remain usable. |
| P2 research | Hydraulic Calculations | Build independent native SWMM benchmarks for appropriately aligned gravity, reversible tailwater, pumping/storage and threshold cases. For the pressurised domain use suitable engine-specific evidence. Preserve existing equations and applicability statements. |
| P2 | Detriment | Improve independent category presentation and preserved source-asset evidence. Verify partial and missing support, units, report provenance and thresholds. |
| P2 | Reports | Improve print pagination and useful scoping using the existing browser-local exporters. Compare actual SVG/PDF at report scale, including dense label readability and plain-text evidence. |
| P2 | Shared UI | Use native disclosure, keyboard focus and shared styling. Verify desktop widths and 200% zoom on affected controls. Preserve the identity, acknowledgement and independently reviewed evidence requirements. |

## Prototype interpretation

The engineering expert’s independent Node probe used identical synthetic
topologies and the existing quality rubric. On the 100-node cycle,
crossings dropped from 243 to 10 while median geometry time rose from
19.0 to 48.1 ms. On the 60-node dense fixture, crossings rose from
362 to 400 and median time rose from 46.8 to 160.7 ms. This rejects
unconditional replacement. A gated geometry-only experiment remains
a bounded research option with native fallback, first-party worker
packaging, labelled source traceability and real browser and export
quality evidence. No conclusion about browser memory was inferred
from Node timings. [Protocol and six fixtures](independent/engineering-first-pass.md).

The independently frozen findings were exchanged after each first
pass. Both reviewers support native dashboard styling and deferral of
a runtime graph dependency. The technical review required cache
coherence and a fail-closed fixed asset boundary. The design review
required accurate initial setup versus update status and a clear
workspace-save reminder. No final release verdict has been given.
[Technical cross-review](independent/engineering-cross-review.md).
[Product design cross-review](independent/design-cross-review.md).
