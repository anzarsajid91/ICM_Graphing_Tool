# Local SWMM qualification harness

Run from this directory on Linux x86-64 using Node, Python 3, Playwright and the desktop Chromium and Firefox binaries. The two archives are public build inputs fetched by the development script only. It checks both SHA-256 values before extraction. Use a disposable environment with space for the SDK.

```sh
bash build.sh
node contract.mjs
node browser.mjs
```

The pinned EPA solver and Emscripten 4.0.9 build use the original solver C sources, without OpenMP. The script removes browser resource readers and URL-backed lazy file methods from the disposable SDK, disables dynamic JS execution and checks generated glue for network API references. Two clean builds matched expected.sha256. The compiler warned about unsupported float_control pragmas in mathexpr.c. Generated artifacts are ignored and excluded from Pages. Licence, source distribution, notices, dependency review, resource limits and production CSP review remain mandatory before any packaging.

The harness serves only its test document and five fixed resources on loopback. The dedicated worker reads the fixed same-origin WASM with credentials omitted, redirects rejected and no referrer. INP bytes cross a worker message channel only. The test checks intercepted requests and the server's request set, since Firefox routing can omit worker module loads. The harness has a separate restrictive CSP. This test does not certify production.

Use the [native reference](../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/README.md) to regenerate the control. Both engines matched all 359 scheduled samples at 10–3590 s. Maximum differences against the 12-digit CSV were 4.99e-12 m head and 5.00e-14 m³/s flow. At 00:40:00 the synthetic J1 head was 1.066672206 m and C1 flow was +0.0146643184 m³/s. Routing continuity error was −0.353157%, with zero engine warnings. No inference about convergence in other models follows.

Only the synthetic single-conduit, two-conduit reversal, embedded rainfall, mixed infiltration and dual-outfall DYNWAVE controls are qualified. The module accepts a limited set of sections. It is a test adapter, unsuitable for untrusted production inputs. No EPANET, ICM equivalence, general reversal benchmark, complete file resolver or in-app profile acceptance is claimed. The model clock is encoded on a neutral time axis, with no inferred time zone. No interpolation. The exact-time index checks period count against the schedule with a possible absent terminal sample. The independent fixture test checks the actual last saved sample.

## Profile experiment on a disposable loopback site

Use a separate copy of an already built development site. Do not stage this experiment in a release directory. The Pages build has no pilot hook. Copy input-contract.mjs, session.mjs, worker.mjs, profile-pilot.mjs and the artifacts directory into a pilot directory at that site's root. Build validation/epanet/build.sh as well. Copy validation/epanet/{profile,contract,worker}.mjs into a sibling epanet directory and epanet.wasm and epanet.mjs into epanet/artifacts. In the site copy of assets/network-schematic.js insert the following immediately after the mounted=true line wiring the container events.

```js
import('../pilot/profile-pilot.mjs').then(pilot=>pilot.install({drawProfile,longSection:R.longSection,settings:defaultProfileView}));
```

Serve on 127.0.0.1. From the repository root set ICM_BASE_URL to that local site and TARGET_SHA to the original site's asset token. Run `node validation/swmm/profile-check.mjs`. This checks both engines in Chromium and Firefox and refreshes the representative screenshots, SVG downloads and rendered SVGs in each native reference folder.

The profile pilot accepts five SWMM and three EPANET synthetic controls by exact SHA-256. Geometry comes from each INP. SWMM depth offsets apply to node inverts. EPANET station order is distinct from declared link endpoints, and no pipe elevations are assumed. The shared longSection and drawProfile code supplies the plot. Intermediate screens do not change the engineer's network. No implicit inference of ground level from maximum depth. Only node heads are marked. The fixture view has no pan or zoom and removes the clipping boundary on its full-extent copy to keep both endpoint dots visible. Reassess clipping separately in zoomable views.

## SIM-03 distribution review inputs

The build now emits a linker map, extracts the contributing archive members and fails if the [reviewed list](review/linked-members.txt) or the [notice review inputs](review/notice-review.txt) change. The map-enabled build remained byte-identical to expected.sha256. The normalized list omits temporary paths and compiler offsets. Its 147 unique members cover four static archives. They do not describe all JavaScript, inlined headers or compiler-generated code.

| Component | Evidence and proposed treatment |
|---|---|
| SWMM 5.2.4 | The pinned US EPA README declares the solver source public domain. Retain authorship, source pin, method limitations and build instructions. No EPA endorsement. |
| Emscripten 4.0.9, stubs, MEMFS | Select the MIT option for Emscripten. Keep the emitted licence header and include the complete terms, including Joyent/Node portions. The build modifies SDK resource loading and removes lazy file APIs. |
| libc | musl 1.2.5 plus Emscripten system code. Preserve the musl copyright file, embedded Sun/Arm and other applicable per-file permissions. The source-name scan supplements the licence file and needs manual review for architecture overrides and headers. |
| compiler-rt | Preserve the supplied Apache-2.0 text with LLVM exceptions and included notices. The exact SDK licence file is captured. |
| dlmalloc and sbrk | Record Doug Lea's public-domain dedication and include the Emscripten wrapper notices. |

The evidence supports further AGPL-3.0-only distribution review. It does not grant runtime approval. Before serving any solver, review the complete glue/runtime provenance and corresponding source, bundle the required notices with the actual distribution, extend the browser inventory and SBOM, and approve the exact resources. Keep the pinned source archives reproducible without any browser download of build tools. Never publish the raw map or SDK cache.

The test worker uses a fixed relative WASM resource, omits credentials and referrers, rejects redirects and uses a dedicated worker with owned model bytes. The current production source scanner treats .js as JavaScript. Do not introduce an unreviewed .mjs runtime. Ensure all production modules are covered by source and dependency review, the versioned Pages loader, the existing request guard and the integrity manifest. Review memory caps, cancellation and malformed inputs before widening the pilot.

## SIM-04 input boundary

The qualification parser accepts only a linear, single-outfall DYNWAVE route, circular single barrels, depth offsets, a free or inline stage boundary, inline flow inputs, explicit report flags and matching midnight model/report starts. Each undated series starts at zero and covers the full model interval. All other sections, unsupported columns and external inputs must fail before solver allocation. This intentionally excludes many valid SWMM files. The visual pilot still accepts only its two exact synthetic inputs.

The pilot bounds input to 1 MiB, 512 characters per line, 2,000 typed assets, 86,400 reporting periods, 500,000 asset-periods, one million conservative routing link-steps and one million wet steps. These are preflight budgets for synthetic validation. Use the pinned 0.5 s minimum adaptive step and reserve one extra step. Reject excess returned counters. The parent also terminates a worker after 30 seconds. These checks do not establish production resource capacity or replace the solver's own validity checks.

## SIM-04 diagnostic adapter

The diagnostic shim adds two read-only exports to the pinned engine. The previous build pins correctly rejected the new binaries. Comparing the two WASM modules showed 16 unchanged imports and two additional exports (25 total). The new development hashes in expected.sha256 are confined to the validation build. A second clean extraction and build verified them, and the linked archive member list and notice evidence remained identical. This does not change production dependencies, application approvals, or the release security claims.

The profile accepts only the two positive control digests. Text decoding preserves a BOM for rejection by the ASCII contract, keeping inspected bytes consistent with native input. Before allocating the solver, the limited profile rejects adverse or too-small falls (below SWMM's 0.001 ft minimum converted to metres) and drops at least as large as the source length. Broader support requires independent validation of effective slopes, internal reversal and reporting direction.

## SIM-12 · exact source binding

Both the caller and the SWMM worker hash owned input bytes and validate the synthetic source before running. Correlation uses the full SHA-256, active run, engine, datum, exact saved times and typed asset metadata. The UI cannot select the negative control. An explicitly permitted diagnostic run must contain a failed step. A known file with modified line endings has a different digest and must be reviewed separately. No runtime path contains the fingerprint.

The shared isolated profile pilot shows the first 12 hexadecimal characters and includes the full digest in the SVG description for both engines. This is derived project information and belongs only in the local output. Do not publish project exports. Only the synthetic controls appear in this repository. A short prefix assists visual identification and must never authorise a model or replace the full digest.

## SIM-13 · bounded source preparation

Before execution, require the original synthetic INP and solver copy to return identical saved timestamp indices, report counts, warning counts, routing steps and convergence status with pinned SWMM 5.2.4. For each mapped node and link compare all saved heads to 1e-5 m and signed flows to 1e-6 m³/s. Require no warnings or failed steps, preserve typed IDs and offsets and keep the fixture worker restricted. Exercise varied hydraulic dimensions, positive inflows and same-spelling node/link IDs. Formatting-only changes must change the input hash while retaining the solver hash. Geometry and inflow edits must affect the solver hash.

Run `python native-pairs.py /absolute/path/to/libswmm5.so` using the pinned 5.2.4 native build, then `node browser.mjs`. Optimized Python is rejected. The harness generates synthetic inputs locally. No arbitrary file is accepted by the native comparison command. Preserve its separate diagnostic case. The single-route subset accepts 1–12 circular gravity links, one upstream CMS inflow, a free outfall, 64 KiB source maximum, a midnight start, up to six hours and 361 inline records. These are development resource bounds, not limits of SWMM. Only allowlisted validated fields are emitted using fresh typed node and link names. Title, comments and optional coordinates stay out of the solver copy. The original file and its original typed identity remain authoritative.

Seven convergent pairs matched all 20,116 scalar values exactly, including the maximum link count, a shared node and link ID, reordered links, nonzero offsets and February 29 with a six-hour window. The one-hour examples have 359 frames. The six-hour example has 1,440 frames including the end sample. The test compares each clock to the independent source schedule and checks both native endpoint indices per link. A six-hour model with offsets 0.15/0.18 m returned one failed step out of 21,601 despite a rounded 0.00% summary. Both source and normalized variants must be rejected. The separate 0.00/0.18 m case converged. No failing model was cleared.

## SIM-14 · application route candidate

The earlier allowlist belongs to the isolated test adapter. The application validates a restricted route instead. In Network Schematic choose **Simulation setup**, choose a local INP, enter the vertical datum, run, then open the long section. The current network is untouched. Only the supplied INP defines the geometry. The saved-frame slider never interpolates. The table and download report signed flows from nominal source to destination, actual node heads, model clock, run and source identity. No internal water surface is assumed.

This is a bounded subset of SWMM 5.2.4. See the input rules in canonical.mjs and session.mjs. Only standalone circular routes with either upstream and optional intermediate inline flows or the SIM-23 rainfall configuration and one free outfall qualify for those loading types. DWF also supports the bounded splits and merges below. External files, unsupported options, other catchments, more complex branches or controlled systems and other solver families do not qualify through this entry. A dedicated disposable worker receives an owned byte copy, verifies source and normalized identities, solves against normalized IDs and maps back to typed source IDs. A 30-second timeout terminates the worker. Warnings, failed steps or absolute routing continuity error at least 1% withhold the profile. This is a conservative application screen, not evidence that a model is calibrated or a universal standard.

From the repository root run `python validation/swmm/package-candidate.py --check` on the committed application. Rebuild with the pinned toolchain above before using --write. Packaging verifies the pinned output and removes two spaces on the generated JS blank line 7. Check mode reconstructs the upstream bytes to verify both hashes. WASM is unchanged. No compiler or build tools ship. The pinned worker imports first-party code and requests only the fixed binary with a build version. All model-dependent inputs remain in memory. See web/vendor/swmm-5.2.4/NOTICES.txt. Exact-source licence and security review remains required.

For a served build set ICM_BASE_URL to its loopback URL and TARGET_SHA to the build SHA. Run `node web/tests/swmm-route-smoke.mjs`. Optional SIM_EVIDENCE points to an existing output directory for synthetic downloads and screenshots. The 00:40 values apply only to dynamic-control.inp. The distinct Dex original was unavailable.

### SIM-23 · Inline rain in the application

Use the two original [surface controls](../../docs/network-schematic.md#local-simulation-and-rainfall-profiles). The canonical adapter admits only the reviewed surface rows with explicit intensity samples every five minutes from 00:00 to 01:00 in the range 0–12 mm/h. Direct inflows cannot be combined with this case. External references, generalized land-use parameters, nonzero evaporation, RDII, DWF and hot starts remain unsupported. Whole-run absolute runoff continuity error must be below 0.5% alongside the existing routing and convergence checks. This is a conservative application limit. The evidence covers two synthetic storms on one conduit. No general ICM equivalence follows.

With the pinned source and diagnostics library, run python validation/swmm/native-pairs.py followed by the library path. Verify the native rainfall and infiltration series to 1e-5 mm/h, head to 1e-5 m and flow and runoff to 1e-6 m³/s. Run the contract and application smoke tests above. The browser test steps every saved frame against the reference CSVs with rounding allowances of 0.00051 mm/h, 0.00000051 m and 0.0000000051 m³/s. Screen and SVG checks at 00:15 additionally require matching run and source identity.

### Constant dry-weather loads

Run the native pairs and browser route checks above. [Fixed input and SVG evidence](../../docs/reviews/consolidated-enhancement/evidence/swmm-dwf/) use two conduits with reversed input row order and a shared node/link ID. Keep native `[DWF]` entries throughout normalization. 0.012 and 0.003 m³/s for 3,600 s give 54 m³ of dry-weather input and no external inflow. Require both native reports to match within 0.5 m³ (printed precision). Use existing 1e-5 m head and 1e-6 m³/s signed flow tolerances. Source and normalized native runs matched all 1,795 values exactly, with 359 saved times, no unconverged steps and −0.95230% routing error. At 00:25 heads in route order were 0.492112, 0.284331 and 0.067736 m. Signed pipe flows were +0.01199841 and +0.01499771 m³/s.

Only positive FLOW rates at junctions are accepted. The minimum avoids the engine's small-flow cutoff. Reject duplicate assignments, unsupported patterns, mixed loading, external data and unsupported constituents. No general ICM equivalence follows.

### Hourly DWF qualification

Use the existing native-pairs command with pinned 5.2.4. Three six-hour cases use a 12 L/s base with hourly multipliers 0.5, 1.5, 1, 0.75, 1.25 and 1. The side junction either receives constant 3 L/s, shares that pattern or reverses the first and second and the fourth and fifth factors. All schedules explicitly supply the other 18 hours. Each inflow integrates to its base times six hours, giving 324 m³ combined, with zero external inflow. Check the native report within 0.5 m³ (printed precision) and each junction’s midpoint NODE_LATFLOW within 0.000001 m³/s. Compare all original and normalized heads and signed pipe flows independently of the inlet checks. See [native observations](../../docs/reviews/consolidated-enhancement/evidence/swmm-hourly/native.txt). Browser midpoint checks cover the constant side case. Unsupported weekly, monthly, weekend and compound patterns remain blocked. No inference of a civil time zone or daylight-saving adjustment.

### Two free destinations

The six-hour split control adds a second free outfall to the shared hourly DWF case. No second solution or proportioning by pipe area. Compare both profiles at 01:30 against pinned native original bytes. Shared pipe 0.017999968 m³/s, west-3 0.002874324 m³/s and east-2 0.018125603 m³/s. Outlet heads 0.085714459 m and 0.074947618 m respectively. Use absolute tolerances 0.000001 m³/s and 0.00001 m. The simultaneous branch discharges need not sum to upstream flow due to the lateral load and storage. Verify both complete paths during normalization, reject off-path loads and check every outfall type before emitting FREE.

### Two inlets to one free outfall

The [merge](../../docs/reviews/consolidated-enhancement/evidence/swmm-hourly/merge.inp) moves the constant 3 L/s input to a separate upstream node. Check 01:30 against pinned native original bytes at the split-control tolerances. At NORTH and 00127, heads are 0.502976298 m and 0.509006143 m. Incoming link flows are 0.003000028 and 0.017999968 m³/s. The shared east-2 flow is 0.020999966 m³/s for both routes. Forward traversal must account for all links exactly once in the union of the two paths with a common tail. Reject missing upstream loads, splits, isolated nodes, parallel substitutes for a second inlet and multiple merges.

### Inline time-varying outfall on one route

Only a single direct FLOW route may use a distinct inline stage series. The saved outfall head is not overwritten with the prescribed stage. The existing reversal.inp at 00:20 has a ramp midpoint of 0.375 m. Check the model head within 0.00001 m and signed C2 discharge against −0.03756210953 m³/s within 0.000001 m³/s. [Native observations](../../docs/reviews/consolidated-enhancement/evidence/swmm-stage/native.txt) list steps/warnings/unconverged/count then frame, J1/J2/OUT heads (m) and C1/C2 signed flows (m³/s). Frame 359 is the last available, not a basis for extrapolating to 01:00. Final row shows original/normalized digest prefixes, steps, value count and maximum absolute differences.
