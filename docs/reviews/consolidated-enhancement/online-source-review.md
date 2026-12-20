# SEC-81 · Reviewed draft inputs through SIM-80

The maintainer authorised proceeding with the recommended scope in the existing Codex thread after the 13 inputs for d90f46efa581f25bf7a5b1ad9328ea978b112227 were presented. This record applies only to the following bytes. It conveys no alert disposition, production certification or permission to skip protected checks. Review notes below the table from earlier checkpoints are historical.

The lead checked the source delta, build staging, worker channel and local export paths. Separate Sol 6.2 High agents reviewed the eight client inputs and the solver distribution. These were scoped AI reviews, not independent human approval or final release verdicts. The resulting source inventory records file-specific limits. No user data may be sent over a network.

- SC-01 and SC-03. Hydraulic sheets render local text and SVG. Worker messages and local files carry results. Named workspaces, recovery and layout copies can retain project data. Recent route state is distinct from project content. Exports can contain identifiers, source values and coordinates. The revised register discloses local retention.
- SC-02. The builder stages fixed paths, validates the build token and omits offline installation. Only fixed application resources may load. Coordinate conversion checks grid size and digest and restricts messages to the dedicated owner channel. The solver imports fixed engine-specific modules and validates WASM hashes. Attached models cannot select request URLs.
- SC-05. All 34 inventory entries passed byte and hash verification. EPA public-domain solver code, OWA MIT terms, Emscripten MIT option and additional C library, compiler and math notices were reviewed against the packaged files and build recipes. Retain the exact-source link, recipes and notices. No ELK distribution. See [dependency scope](../../browser-dependencies.md). An npm audit alone cannot assess native binaries.
- SC-06. The builder retains neutral build and source identity only. No release verification assertion has been added. The version milestone proposal is separate from this review.


| Input | Affected claims | Proposed SHA-256 |
| --- | --- | --- |
| scripts/build_pages.py | SC-02, SC-06 | `039a2e692b5d2557d270cb3f3c4f1bcb295055a3bd4933acdac67ca03d189719` |
| web/assets/hydraulic-design.js | SC-01, SC-03 | `e7104a021c896d7c68a51155e2c9e51a8627f6cb17c5226be00055f38be8b729` |
| web/assets/workflow-26.js | Source only | `da9fb89fb30cd0729e236e2adfc89b9dcf2891800e5faa7ac37e57b1fb055704` |
| web/index.html | Source only | `e74b9d330a23dd26c0a9dd692cebe3d460b33009c235dcda0aa293a99a958142` |
| web/assets/runtime.release.js | SC-03 | `59124c38e4f282f21f17fd0e2ed86eac27da66010355708a13541a484456b1c5` |
| web/assets/project-home.js | Source only | `0091eb99c165df8842f437c8a03075c8790e0e2caf363be4e7142e14fb4e99bb` |
| web/assets/precision-workbench.js | SC-03 | `9d265fcc6403f03f728d848f152ec24f04d4154712feb6ff41f5123a34657994` |
| web/assets/network-coordinate-worker.js | SC-02, SC-03 | `e7d17bb387a7df8101c8391547bd08e47360d333b0df6da0ed7b807fd7e6a09b` |
| web/assets/network-schematic.js | SC-03 | `4b841083f9fb92367385605a387f1a33f84a4bc998f5853a8187aef24fdf338b` |
| web/assets/simulation-results.js | Source only | `232935043fa811e9c6b260b3476f6766f1ab1764b1ef631559c3446da65f6933` |
| web/assets/swmm-simulation.js | Source only | `a9b012abb9e48baaa05bd2488b02e32aa1058facddf4c5e8c7eda286debfd74b` |
| web/assets/swmm-worker.js | Source only | `9a494a70d1ea4e6c437442aacd3070c4da62b43b726d3dff52bd3e38b031f042` |
| web/vendor/manifest.json | SC-02, SC-05 | `8afec6959d30577aafafb2e6dc30adfee8446d10407a02f59b0c7e8d0681a123` |

HYD-66 adjusts only the precision of local negative head tick labels.

HYD-65 changes locally constructed SVG axes and calculation print CSS. Tick labels use numeric formatting and the existing SVG text helpers. No new resource, URL, permission, input parser or storage. Existing claim review remains mandatory.

DATA-64 renders the source heading and calculation units through local textContent only. Layout and calibration wrapping reuse escaped labels. No changes to storage, requests, unit conversion or decision criteria.

SIM-63 preserves focus on the simulation entry while retaining duplicate-open protection. No change to the approved-origin URL construction, data paths or resource set.

SIM-62 explains unsupported SWMM unit systems and LID sections with fixed local messages after validation fails. No solver, file access or network change.

REPORT-61 permits current source-backed spill publication without unrelated plot mappings. The local HTML keeps its audit and prints that snapshot when expanded. workbench-v2.js validates blank assignments before mutating applied roles. No new request or storage surface.

SPILL-60 binds report freshness before asynchronous preparation, escapes local source labels and discloses excluded hours. No new resource loading.

SPILL-59 prints existing annual and monthly duration evidence and RAG labels using the existing matrix comparison function. Only local report markup and formatting changed. Periods and reasons are escaped, fields selected from fixed keys. No new source request, storage path, external asset or policy permission. Companion workbench-v2.js SHA-256 6ae5246675f2a0ec32184b569bf1ef3915fc82efa80fdfc3328178a616915c07.

SIM-58 displays validated stage input records separately from the solver head. Exact/bracketing records remain local, including at export. No changes to normalized solver bytes or request paths. Current generated swmm-core.js SHA-256 292e5e05ff3934e3a06f9693d9b952cc7ab8e4f524451fea250862197b6c86dd.

SIM-57 validates shared-pattern EPANET demands per pipe. Only locally parsed rates and identifiers enter text and SVG. No new requests or solver binaries. Generated epanet-core.js SHA-256 6bcb24a807248b60abb66b2fb11449bb8f18761ede148b03a9dca4e2d9aa03ed.

SIM-56 accepts only a distinct, bounded, inline model-clock stage series in the direct-flow case. The solver sees synthetic series ID S1. No file, URL or external boundary loading. Text and the SVG writer display the source name and signed results. Earlier generated swmm-core.js SHA-256 8660e12cd58f2bc4eaa2a8887868514246c4917ad31b4ba11b91556ebea0ff6b.

SIM-55 discloses the off-profile inlet and signed branch sample using the local profile renderer. Only text and local indices enter the control. Changing inlet redraws the saved frame locally and invalidates the report attachment. Previous generated swmm-core.js SHA-256 f2152ee0d71c3b43b24690ddbe58fd28cdae68ae82f0588547d937628ced5a93.

SIM-54 adds a native destination selector for supported DWF splits. Only text and local indices enter the control. Changing destination redraws the saved frame locally and invalidates the report attachment. Previous generated swmm-core.js SHA-256 6e87e34f6939eae013eb4fd4f5b33fc21c010c9d9cc743219d8a89f2108a3d3f.

SIM-53 validates explicit inline HOURLY schedules and displays local multipliers using text nodes and the existing SVG writer. No external pattern references or new request path. Generated swmm-core.js SHA-256 926fb8eb2c83813df8247cff52240bfab4a7fb909063580127d9f9649eb1288d.

RESULTS-51 changes option text in the indexed source, playback, proposal and paired-end controls. Local revision, event and simulation labels plus the session source number distinguish collisions. The option value remains the same session ID. Text goes through the native Option constructor. No change to worker loading, network destinations, matching or solver methods. Review the additional simulation-results.js source digest above.

REPORT-48 to REPORT-50 use one explicitly selected in-memory simulation profile in Reports. The mapped route and solver paths share the existing local report preview and download. SVG is encoded as an image in the HTML, with escaped text for captions and imported source metadata. Source hashes and engineering values in user-requested downloads are sensitive. No workspace persistence of the selected frame, new remote destination, worker or dependency. Verify mapped profile invalidation and standalone input changes in both browser suites before approving the proposed source.

NET-45, SIM-46 and REPORT-47 clear obsolete overlap evidence, label saved time coverage and strip inactive diagram controls in static reports. No new requests or remote resources.

NET-44 displays the original source name via textContent in the local inspector when a fingerprint is absent. It reuses the existing file pool and exact source matching. Only historical audit information is shown when the evidence is stale. No new resource access, persistence or change in calculation method.

NET-43 changes new-object positioning, SVG legend bounds and explicit prior-assessment labels. Existing annual print and CSV destinations remain local. The annual report can still include previous filenames and fingerprints for audit, even when results are stale. Review these details before sharing. The synthetic test exercises hostile text in both SVG and local print output.

HYD-39 through HYD-42 change the system curve and pump duty audit records in local HTML, print and embedded sheets. Publication uses the existing table helper with text nodes, preserves the script-free standalone policy, local download and blank print window, and introduces no network, storage or solver changes. Review the handling of engineering inputs and full-precision values in exported files.

HYD-42 reads nonempty numeric pump curve inputs from the displayed SI strings to prevent browser-specific rounding at the comparison boundary. No tolerance, data destination or input acquisition change. Review both the local worker inputs and report attribution.

DATA-34 and REPORT-35 embed the same fixed first-party clock function in standalone HTML as in the browser. It reads the existing chart arrays and writes labels via textContent. Review the script source, local Plotly boot and escaped report payload, including source identifiers. No new network destination or storage. This is a proposal only.

Review Data and Home routing, current versus applied selection display, report payload and local export paths, the online-only shell, and both bounded solver workers. REPORT-15 changes only the on-screen description of the report scope and pending choices. Reconcile the dependency inventory, bundled notices and corresponding-source builds with SC-02 and SC-05. The exact-source review must also check the generated pure solver cores and the manifest's individual vendor hashes. Record the owner decision and rationale under the existing governance process, then rerun protected checks on the final candidate. Inspect GitHub code-scanning alert 48 separately. Its API returned 403, which provides no disposition.

PUB-20 adds monitor names and node or link labels as visible text in local diagram exports. Previously these details appeared in hover titles. Review the additional visible identifiers before sharing a report. Uncheck the monitor option to omit them. This change uses the existing validated location index, SVG text nodes and local export paths. It introduces no URL construction, storage or dependency. SC-03 review remains pending.

SIM-29 adds constant native dry-weather inputs, profile text and local SVG evidence. PRINT-30 registers SVG view boxes on Plotly redraw for standalone print scaling and restores explicit raw-unit assignment guidance. No new resource request, persistence or dependency. Generated swmm-core.js SHA-256 `bc14f0532f64f6feee92b7d305b0db771d86d136cd810884676d786b0a44211b`.

Historical notes follow. SIM-23 and SIM-24 add validated inline surface inputs and explicit series-to-junction names, local status messages and surface quantities in explicit profile exports. Review the generated pure web/assets/swmm-core.js (SHA-256 fbe6acf6afff6e7cb685690caee0dd2b080399ca3b63abce293cc8ce8772284e) alongside the SWMM setup source. The solver, worker, dependency manifest and URL paths are unchanged. Rejected files produce fixed guidance without reflecting filenames or INP records. No external file resolution, new storage or offline facility. No approval implied.

DATA-26 changes local focus restoration in the model checklist. It matches a previously focused option by direct value equality within the local list. No dynamic selector, persistence, permission or network path was introduced. This is a proposed SC-03 review input only.

REPORT-28 changes the HTML report and preview only. The scenario filter now scopes result rows in the embedded comparison audit and current review records alongside the visible table. Local project saves keep the complete reviews. The report continues to identify applied sources, including unselected series, and other report sections have their own settings. The new error text is escaped. No additional input channels, requests, persistence or third-party components. Review both SC-03 sources together with web/assets/workbench-survey.js (SHA-256 bb981abd76f8a5afc1fbbef306f8222a945395289af5628b10811ac03a6b8cec), which uses the captured local result scope for readiness. Chart export requires a matching completed render and current result identity. This assessment grants no approval.

## Historical checkpoints

### Original online-only shell

Historical scope was the three inputs below. Use the current review table above for approval preparation. This document is evidence for review and grants no approval. Recheck all hashes against the intended PR head immediately before any decision. The statement and evidence pointers in security/claims.json require maintainer review, even if a related assertion passed earlier.

| Changed input | SHA-256 | Review requested |
|---|---|---|
| web/assets/workflow-26.js | Source only | `da9fb89fb30cd0729e236e2adfc89b9dcf2891800e5faa7ac37e57b1fb055704` |
| web/index.html | `351b16990c65f3ef389f373d36b56453d3d69ead07f99a5d4b545f919c2ed1a4` | Network-capable source. The only change since c086b9f removes the Home offline controls and explanatory text. |
| scripts/build_pages.py | `039a2e692b5d2557d270cb3f3c4f1bcb295055a3bd4933acdac67ca03d189719` | SC-02 and SC-06 evidence. Drops the offline controls script, version binding for that script and offline staging. Existing integrity manifest production and confidentiality checks stay in place. |
| web/assets/precision-workbench.js | `f5b1b635bb35727a760b579a18052ffd705b9deaa4e32da7e02e4bdec4f93643` | Network-capable source and SC-03 evidence. Report options now use applied models, typed source keys and Option text. No request, upload, persistence or worker transport was added. |

Inspect [offline removal](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/1ca78b74b1bf27dec0590f3d2881f4b82ae52830) and [report scope correction](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/439ea5718988baa3afced9e77a117458c36fac91). The former also removes offline worker and control entries. The site requires a network connection for initial resource downloads. Browser-managed caches and ordinary local workspace storage are separate from installation. The verification status must remain qualified until actual release checks finish.

If accepted, identify this scope explicitly in the maintainer decision. Document rationale in the existing source inventory and record the claim review through the existing governance process. Then run both static verifiers, privacy suite, standard Pages build and exact-build browser workflows. Never derive approval from an old digest. No scope here covers SWMM distribution, ELK, a security alert dismissal, merge or deployment.

Alert 48 still needs a separate authenticated disposition in [GitHub code scanning](https://github.com/anzarsajid91/ICM_Graphing_Tool/security/code-scanning/48). Record the rule, affected revision, status and resolution rationale. A 403 is not clearance.

### SIM-06 additional scope for explicit maintainer review

`web/assets/network-schematic.js` changed from approved SHA-256 `bac77eceb6d896b7d05a283511b5f24da6e72037fb69f0d28e7a5f9714efa82e` at 82883d6 to proposed `fcb8cf125fa0802d2be4f8c5a5143a33c858b8cf5250ca4f132aa6cc6e808c0b`. The diff sets the download control after rendering the current profile and adjusts SVG clipping at source bounds for markers. The existing local export handler, blob image sources, blank local windows, font helpers and coordinate worker path are unchanged. No new data destination, request, persistent storage or input-dependent URL. The EPS test observed 36 requests per engine with zero violations on the development shell. This review record grants no approval. Recheck the actual bytes before any inventory update.

### SIM-14 and DATA-14 pending review

These candidate sources supersede earlier proposals for the same paths. No approvals are implied. Data changes reorganise local controls, with existing resource paths. Network Schematic imports the first-party setup module on explicit request with a validated build token. Local input is handled via File.arrayBuffer. The only worker messages carry local model bytes and results, correlated by run and input identities. The worker imports the shared validator and fixed Emscripten glue. It requests the pinned WASM with same-origin mode, no credentials or referrer and redirect rejection, verifies SHA-256 and instantiates from bytes. Generated glue has no fetch, XMLHttpRequest, importScripts or WebSocket. No extension downloads, telemetry, uploads, installation or caching facility added. SVG uses a local Blob download. Review the exact solver build, notice chain, compiler runtime, memory limits and all changed sources before approval. Re-evaluate any subsequent changes at final HEAD.

```
89d4310895df281c1ed305ac1dcdf5ba60a8dd6a6573c67ab0b6655c8bbcebea  web/index.html
46df93e07d5b884a312c5f293227897ffc0f9d21396d86420150f8da7f039d1b  web/assets/network-schematic.js
05d28a6878ea6b9487f217a5813c1668822434f11069799e031ed3c6871878cd  web/assets/precision-workbench.js
075a9597fcc35ea5972643475c880df0ee51305894c56b2b221f61c93ba17ef8  web/assets/runtime.release.js
ca4cb2de51d1ed7501973bcd101920a976e2a6badf0be1e8c5b013681b2c4412  web/assets/swmm-simulation.js
53a25dedf5efd554920d3751a035db67effa6a617b611a47c592938e027b6193  web/assets/swmm-worker.js
812ef5d6c7da80e7f258c07dea6acd22bc879bfd8f506fa69f77a6e216b736c3  web/assets/swmm-core.js
a493a5d18366861ddb574544526f7cd79019b1f86a1d0e82fd52ecfafe5c296c  web/vendor/manifest.json
```

### HOME-14 and SIM-15 superseding hashes, review pending

The dashboard uses existing navigation and session evidence. No new network path. The shared result index now rejects omitted columns and owns its samples. The export measures local text and sets SVG dimensions without network access. Earlier hashes for these files are superseded.

```
9d0784e9663cb2bde6630d7718e7db3f76da16dcbb1fd0c3d1da0a70b7dfa677  web/assets/project-home.js
f39b0583719053540cc88b4cef6e79f59299e3b301ab3c9c3dd321dfd9801c4c  web/assets/swmm-core.js
94fda8861c5eeedd41eb504e720e4030810c9b4907e03d6aa0cd0356cdbd07f5  web/assets/swmm-simulation.js
```

SIM-16 tightens the saved timestamp test in the pure core. Superseding SHA-256 pending review

f64e8a2b2a1a0bb85bd68f4639d07950a77dd5231496df8f265b2b3d8b34ce6d  web/assets/swmm-core.js

SIM-17 isolates the local route renderer and clarifies the saved-frame controls. Superseding hashes pending review

e03f91899f7ad4d25f187a1850312f65ad1a3d8a4752a694443fba89cd626e49  web/assets/network-schematic.js
f2e3078f1f8ba3b5b1ae11121a11933781d3577037306414230bbf970868e63e  web/assets/swmm-simulation.js

DATA-15 adds fixed in-app routing and focus to the assignment control. Proposed digest pending review

0091eb99c165df8842f437c8a03075c8790e0e2caf363be4e7142e14fb4e99bb  web/assets/project-home.js

### SIM-18 · Additional pending review

Simulation setup offers two fixed engine choices. EPANET uses a separate strict input contract and a dedicated worker instance. The caller and worker verify model identity. Elapsed time and derived outputs remain local. The worker chooses from two literal first-party module and WASM paths. Only the validated build token is in the request, redirects and credentials are disabled for WASM, and exact binary hashes are enforced. See validation/epanet/README.md for source, compiler, notices, output units, resource limits and reproducibility. These new candidate hashes supersede prior entries and do not grant approval.

```
49700a3b9db95773dfea0dcde5f71c65ed9dfc7b3f133192c3bed4f8cb680c7a  web/assets/epanet-core.js
9a494a70d1ea4e6c437442aacd3070c4da62b43b726d3dff52bd3e38b031f042  web/assets/swmm-worker.js
5f5472e21cb9253474aa6ff909ddcf7ee88ea6a628ae26119e07e48ecd16deab  web/assets/swmm-simulation.js
8afec6959d30577aafafb2e6dc30adfee8446d10407a02f59b0c7e8d0681a123  web/vendor/manifest.json
```

SURVEY-68 changes the local weekly balance table presentation. Narrow panels repeat the same seven fixed column titles beside the escaped values. Existing calculation, report, network and persistence paths are unchanged. Review proposal only.

REVIEW-71 changes local review, action and report wording when common support is zero. The workflow-26.js changes use existing local rows and escaped text. No new requests, storage, source identifiers or URL construction. Detriment keyboard handling uses existing local focus targets and escaped asset names. No approval granted.

NET-72 review proposal. The PNG path clones the existing in-page diagram, reads sample styles, adds provenance as SVG text nodes, uses existing first-party font support and creates temporary Blob URLs for a local image and explicit download. Both URLs have cleanup paths. No imported strings form executable content or network destinations. Captures contain project information and must be treated like their sources. Display routes and camera fitting do not update imported asset coordinates. No new dependencies, storage, external services or CSP changes. The Pages interaction suite adds the synthetic capture regression under both existing browsers with unchanged permissions. Requires workflow and SC-03 maintainer review.

SURVEY-73 narrows the historical wording repair to zero-support rows with an obsolete diagnostic recommendation. Other engine advice, in particular missing-source instructions, remains escaped and intact. The added match uses a fixed anchored literal. No new destinations or data channels.

NET-75 adds local editable hit targets and visibly renders up to twelve on-screen mapped readings in the downloaded PNG. The capture uses SVG text nodes and existing local object URLs. The explicit file now shows values formerly confined to tooltips. Treat exported data as confidential. No new runtime requests or storage. The browser workflow also exercises an actual label drag using synthetic local inputs. Source and workflow approval still required.

NET-76 limits the local PNG key to twelve numbered markers on the actual visible geometry, avoids arrows, clarifies direction and neutral compact paths. No new input, destination, persistence or network API. Review still required.

NET-77 uses the on-screen result circle and its colour for node keys, and considers label clearance when placing link keys. These are local SVG presentation changes. Review pending.

NET-78 reserves result marker space during automatic label placement on adding and removing the node layer. No change to source geometry, calculations, local storage or resource access. Awaiting review.

SEC-79 addresses the message handling concern in [PR comment 4827610085](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127#discussion_r4827610085). This dedicated worker has no window or shared-worker message channel. The worker requires a browser-trusted MessageEvent on DedicatedWorkerGlobalScope, rejects foreign nonempty origins, non-null sources and transferred ports before reading coordinates. Empty origins are normal for the dedicated channel. Only the two existing first-party resource paths are used. The grid retains same-origin mode, no credentials, no redirects, no referrer, size and digest checks. No new persistence or data-bearing request. The previous worker approval does not cover this edit. Reassess SC-02 and SC-03 and check alert 48 on the exact revision. No suppression or alert dismissal.

SIM-80 changes only local explanations after an INP rejection. Fixed messages distinguish a declared exporter, vendor section syntax and populated model sections. No file content, names or parser exceptions are interpolated. File limits, native validation, worker loading, URLs and export handling are unchanged. The two public reference inputs were checked outside the distribution. No runtime resource or dependency added.
