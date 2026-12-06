# Hydra Bench OSS evaluation: graph and diagram candidates

**Scope/date:** upstream release evidence available on 2026-12-06. Evaluation is for the existing browser-local wastewater network schematic; the native Hydra Bench network model remains authoritative. No application data was sent to any source. No runtime/package dependency was installed and no tracked file was edited.

## Findings and recommendations

| Candidate | Version pinned for this review (release commit) | Licence and package/runtime footprint | Browser-local fit | Recommendation |
|---|---|---|---|---|
| **ELK.js** | `elkjs` 0.12.2, upstream commit `4ef2a1d` | `EPL-2.0 OR GPL-3.0-or-later`. No runtime npm dependencies reported. Bundlephobia reports about **1.4 MB minified / 436.8 KB gzip** for the package. Browser worker file is supplied; optional worker execution needs a fixed same-origin worker URL. | Strong, as a locally served layout engine. Graph/layout work can run in a browser Web Worker; no service or data upload is needed. | **Best targeted adoption candidate** if a new layered/orthogonal automatic layout is wanted. Feed it only the native graph's derived node/edge projection and treat returned coordinates as presentation state. Keep source IDs, hydraulic properties, validation, persistence, routing semantics, and calculations in the native model. Lazy-load the worker from a fixed local path. Confirm attribution and license interpretation for this AGPL-3.0-only app before shipping. |
| **Cytoscape.js** | 3.35.0, commit `72c580c` | MIT. Core package has no dependencies. Published bundle-size estimate: **144.1 KB minified + gzip**; unpacked npm package approx 5.8 MB. Optional layout extensions have their own dependencies/licences and must be evaluated separately. | Strong: plain browser JavaScript; runs in browser or headless; graph elements can stay in memory and Canvas draws interactively. | **Reference now; possible renderer replacement only after a scoped prototype.** It overlaps the graph model and renderer more than ELK, so avoid making Cytoscape the source of truth. Existing code has domain-specific schematic projection and an SVG renderer/export path; replacing that renderer would entail adapting node symbols, asset inspection/editing, saved coordinates/routes, source-aware selections, monitor/hotspot overlays, and SVG publication. If used, construct an ephemeral Cytoscape view from the native model and map events by stable native IDs. |
| **xyflow / React Flow** | `@xyflow/react` 13.0.3, upstream commit `9635a06` | MIT. Package metadata lists `@xyflow/system`, `classcat`, `react-compiler-runtime`, `zustand`; requires React/React DOM >=18 as peers. Bundlephobia: **255.6 KB minified / 86.3 KB gzip** (package plus dependency contribution; excludes the cost of introducing React if absent). | It is an in-browser component and can work fully locally once bundled; no network service is necessary. | **Interaction-pattern reference; do not adopt in the current architecture.** Hydra Bench is a plain JS app, not a React application, with no React runtime/build pipeline in the package manifest. Adoption would add a UI framework and bundle/build changes while still requiring custom domain views, persistence and SVG outputs. React Flow is strongest for authoring node-based workflows/editors, not the high-density, source-derived network-review view already present. Its 13.0 major release also moves away from a UMD bundle, which further argues against dropping it in as a script. |
| **draw.io / diagrams.net** | v32.8.0, upstream commit `87d742c` (released Dec 2, 2026) | Apache-2.0 in the tagged repository `LICENSE`. Not an embeddable npm widget or a small dependency: it's a full browser diagram application with many bundled subsystems. The upstream release wiki reports a ~48 MB WAR at v32.3.0; exact v32.8.0 deployment payload size was not verified. | The editor is plain browser JavaScript and can be self-hosted as static assets with integrations disabled; embedded-editor mode uses an iframe/postMessage boundary. Cloud/file-storage integrations are optional and need to stay disabled for this use. | **External diagramming/reference tool, not a network renderer.** Its application, graph model, storage/import/export, page concepts, shape libraries, and custom mxGraph model would duplicate Hydra Bench's schematic and break semantic linkage unless substantial adapter work were done. Useful for ad hoc conceptual diagrams or product documentation; not for the operational native network. |

### Why ELK.js is the closest fit

ELK.js is a layout algorithm engine, not a renderer or graph data store. Its API takes a graph JSON object and returns positioned nodes/edges; source properties can be omitted from that input. That boundary fits the current separation: Hydra Bench determines the derived network view, and an auto-layout engine may propose coordinates for that view. It also avoids replacing the manual editing, semantic projection, and publication implementation. Layout output should be accepted only as diagram geometry, with fixed and protected asset positions treated as constraints where possible. Preserve source `from`/`to` direction separately from how an edge is drawn.

The package is relatively heavy for the size of the current app. The worker route is important: lazy-load a pinned, locally hosted worker only when layout is requested and retain the current renderer otherwise. Do not load it from a CDN at runtime. ELK's package declares EPL-2.0 with GPL-3.0-or-later as a secondary option; this is not a simple MIT dependency. Preserve its notices and have the repository owner verify the intended license choice and distribution obligations before inclusion. ELK has multiple layout algorithms; the ELK Layered algorithm is a plausible fit for directed sewer topology, but it will not itself infer hydraulic flow direction, resolve ambiguous source connectivity, protect monitor/CSO meaning, or make the schematic engineering-valid.

### Why Cytoscape.js is the strongest renderer reference

Cytoscape offers an interactive canvas, graph-element selection, pan/zoom, styling, and core graph analysis in plain JavaScript. Its footprint is much smaller than ELK's whole bundle and it can be run entirely in the browser. It overlaps more directly with custom graph code than ELK: Hydra Bench already has a projection layer that folds feeder branches, preserves protected network assets, maps display paths back to source IDs, classifies operational routes, and computes routes/coordinates. A Cytoscape integration could take the projected graph as read-only data and supply an alternative view; it should not replace native topology validation or the application's saved workspace format.

Main gap: the app's operational renderer is SVG-based and carries specific export and domain interactions. Cytoscape core's browser renderer is Canvas; migration would need a credible replacement for SVG output (or parallel SVG publication), custom sewer symbols, route/label editing, focus/inspector behavior, and existing detailed/strategic/system modes. Performance claims for thousands of generic graph elements do not establish acceptable behavior for Hydra Bench's 6,000-point input cap, dense geometries, accessibility, or supported export fidelity. A small read-only synthetic prototype would be the right evidence before committing to it.

### xyflow and draw.io are product-category mismatches

React Flow supplies polished node editor interactions and custom React node/edge components. Its primary integration cost here is not its graph code but adopting React and changing how this standalone vanilla-JS app builds and mounts its lazy-loaded schematic. It does not provide a hydraulics-aware network model, topology review, or the current export stack. Keep it as a reference for interaction ideas such as fit-to-view, controls, keyboard selection, and minimaps.

draw.io is a complete diagramming application. Official docs describe a browser editor delivered as prebuilt `app.min.js` / viewer bundles; embedding uses an iframe in embed mode. Its architecture already vendors ELK, mermaid, import/export tools, mxGraph model, and many file backends. This is far broader than the needed layout/render capability and would introduce an independent visual document model. There is little engineering code reuse beyond learning from its navigation and export UX. The tagged v32.8.0 source LICENSE is Apache 2.0; the review found no Atlassian exclusion clause in that tag.

## Repository-side proof and overlap

Checked `/dev/shm/hb-oss` at HEAD `115fcf0c29b1f8d7f7070166e062c28b1d7d8cb4`; `git status --porcelain` was empty. `package.json` is a minimal browser-assurance package with only Playwright 1.55.1 as a dev dependency; there is no React, graph renderer, graph layout package, or application bundler dependency in it.

The current local schematic is already substantial and domain-specific:

- `web/assets/network-schematic-core.js` validates a native network schema, declares five diagram modes (`detailed`, `simplified`, `engineering`, `strategic`, `system`), and enforces a 6,000 node / 6,000 connector native input ceiling.
- `web/assets/network-diagram-core.js` (28,059 bytes) builds derived modes, protects important nodes/links/monitors, folds eligible branches, maps display assets back to native source references, and lays out/routs the projected diagram.
- `web/assets/network-review-core.js` (31,047 bytes) manages graph review metadata and source associations.
- `web/assets/network-schematic.js` (340,203 bytes) creates the SVG scene and manages interaction, node/edge inspection, manual positions and routes, editing, local workspace persistence, and exports. `network-schematic.css` is 32,401 bytes. The implementation uses `createElementNS` for SVG; canvas is used for text measurement and the minimap, not as the primary network renderer.
- `web/assets/network-schematic-loader.js` dynamically loads only the local schematic modules when the workspace opens. The graph modules operate within the existing local-first app and can be extended without handing source data to an external rendering service.

This is practical inspection evidence, not a candidate implementation or performance test. The existing test inventory includes graph renderer, native schematic controls, network controls, and network alternate-route regressions, but I did not execute tests per the evaluation brief. Any candidate dependency should be pinned, bundled/self-hosted as a reviewed fixed resource, added to the applicable SBOM/licence inventory, and checked against the existing privacy request assertions. Do not place source asset values, names, IDs, geometry, or calculated results into remote APIs, URLs, telemetry, or third-party hosted embeds.

## Primary sources

### ELK.js

- [ELK.js releases](https://github.com/kieler/elkjs/releases) — 0.12.2 and commit `4ef2a1d` (25 Nov 2026).
- [ELK.js npm package](https://www.npmjs.com/package/elkjs) — current version, license expression, dependencies and browser package files.
- [ELK.js README / Web Worker API](https://github.com/kieler/elkjs/blob/master/README.md) — browser worker URL and async `layout` API.
- [ELK.js LICENSE.md](https://github.com/kieler/elkjs/blob/master/LICENSE.md) and [package.json](https://github.com/kieler/elkjs/blob/master/package.json) — EPL-2.0 / GPL-3.0-or-later declaration and secondary-license notice.
- [Bundlephobia elkjs](https://bundlephobia.com/package/elkjs) — observed generic minified/gzip bundle estimate; exact tree/configuration and worker split differ by use.

### Cytoscape.js

- [Cytoscape.js v3.35.0 release](https://github.com/cytoscape/cytoscape.js/releases) — release commit `72c580c` (10 Nov 2026).
- [Cytoscape.js v3.35.0 LICENSE](https://github.com/cytoscape/cytoscape.js/blob/v3.35.0/LICENSE) — MIT.
- [Cytoscape.js official docs](https://js.cytoscape.org/) — browser graph API/rendering and layout extension architecture.
- [npm cytoscape](https://www.npmjs.com/package/cytoscape) — package, version and dependency metadata.
- [Bundle size record](https://codomix.com/npm/cytoscape) — 144.1 KB minified/gzip and 5.8 MB unpacked estimates for 3.35.0; secondary size analyzer.

### xyflow / React Flow

- [xyflow releases](https://github.com/xyflow/xyflow/releases) — `@xyflow/react@13.0.3`, commit `9635a06` (23 Nov 2026).
- [@xyflow/react v13.0.3 package.json](https://github.com/xyflow/xyflow/blob/9635a06/packages/react/package.json) — MIT, dependency and peer dependency declarations.
- [xyflow project README](https://github.com/xyflow/xyflow) — supported React/Svelte/Vue libraries and licensing.
- [Bundlephobia @xyflow/react](https://bundlephobia.com/package/%40xyflow%2Freact) — generic v13.0.3 package-plus-dependency contribution estimate.
- [React Flow 13 release notes](https://xyflow.com/blog/react-flow-13-major-release) — React Flow 13 package changes.

### draw.io / diagrams.net

- [draw.io v32.8.0 release](https://github.com/jgraph/drawio/releases) — commit `87d742c`, release date 2 Dec 2026.
- [Tagged draw.io LICENSE](https://github.com/jgraph/drawio/blob/v32.8.0/LICENSE) — Apache License 2.0.
- [draw.io FAQ](https://github.com/jgraph/drawio/wiki/FAQ) — plain browser JavaScript prebuilt app/viewer bundles and iframe embedding.
- [draw.io architecture](https://github.com/jgraph/drawio/wiki/Architecture) — mxGraph-based app, vendored libraries and storage/import/export subsystems.
- [draw.io self-hosting](https://github.com/jgraph/drawio/wiki/Self-Hosting) — static hosting and local/browser storage options.
- [draw.io release/versioning guide](https://github.com/jgraph/drawio/wiki/Releases-and-Versioning) — release assets; WAR about 48 MB for v32.3.0 (not the exact v32.8.0 payload).

### Hydra Bench local source inspected

- [network schematic core](/dev/shm/hb-oss/web/assets/network-schematic-core.js)
- [network diagram core](/dev/shm/hb-oss/web/assets/network-diagram-core.js)
- [network review core](/dev/shm/hb-oss/web/assets/network-review-core.js)
- [network schematic renderer and interaction](/dev/shm/hb-oss/web/assets/network-schematic.js)
- [schematic lazy loader](/dev/shm/hb-oss/web/assets/network-schematic-loader.js)
- [privacy and local-data rule](/dev/shm/hb-oss/AGENTS.md)
