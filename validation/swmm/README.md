# Local SWMM qualification harness

Run from this directory on Linux x86-64 using Node, Python 3, Playwright and the desktop Chromium and Firefox binaries. The two archives are public build inputs fetched by the development script only. It checks both SHA-256 values before extraction. Use a disposable environment with space for the SDK.

```sh
bash build.sh
node contract.mjs
node browser.mjs
```

The pinned EPA solver and Emscripten 4.0.9 build use the original solver C sources, without OpenMP. The script removes browser resource readers and URL-backed lazy file methods from the disposable SDK, disables dynamic JS execution and checks generated glue for network API references. Two clean builds matched expected.sha256. The compiler warned about unsupported float_control pragmas in mathexpr.c. Generated artifacts are ignored and excluded from Pages. Licence, source distribution, notices, dependency review, resource limits and production CSP review remain mandatory before any packaging.

The harness serves only its test document and four fixed resources on loopback. The dedicated worker reads the fixed same-origin WASM with credentials omitted, redirects rejected and no referrer. INP bytes cross a worker message channel only. The test checks intercepted requests and the server's request set, since Firefox routing can omit worker module loads. The harness has a separate restrictive CSP. This test does not certify production.

Use the [native reference](../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/README.md) to regenerate the control. Both engines matched all 359 scheduled samples at 10–3590 s. Maximum differences against the 12-digit CSV were 4.99e-12 m head and 5.00e-14 m³/s flow. At 00:40:00 the synthetic J1 head was 1.066672206 m and C1 flow was +0.0146643184 m³/s. Routing continuity error was −0.353157%, with zero engine warnings. No inference about convergence in other models follows.

Only the synthetic single-conduit and two-conduit reversal DYNWAVE controls are qualified. The module accepts a limited set of sections. It is a test adapter, unsuitable for untrusted production inputs. No EPANET, ICM equivalence, general reversal benchmark, complete file resolver or in-app profile acceptance is claimed. The model clock is encoded on a neutral time axis, with no inferred time zone. No interpolation. The exact-time index checks period count against the schedule with a possible absent terminal sample. The independent fixture test checks the actual last saved sample.

## Profile experiment on a disposable loopback site

Use a separate copy of an already built development site. Do not stage this experiment in a release directory. The Pages build has no pilot hook. Copy session.mjs, worker.mjs, profile-pilot.mjs and the artifacts directory into a pilot directory at that site's root. In its copy of assets/network-schematic.js insert the following immediately after the mounted=true line wiring the container events.

```js
import('../pilot/profile-pilot.mjs').then(pilot=>pilot.install({drawProfile,longSection:R.longSection,settings:defaultProfileView}));
```

Serve on 127.0.0.1. From the repository root set ICM_BASE_URL to that local site and TARGET_SHA to the original site's asset token. Run `node validation/swmm/profile-check.mjs`. This refreshes the two browser captures and both SVG downloads, and renders the downloaded documents into PNGs in the native reference folder.

The profile pilot accepts two synthetic controls by exact SHA-256. Geometry comes from that INP, including depth offsets applied to node inverts. The shared longSection and drawProfile code supplies the plot. Intermediate screens do not change the engineer's network. No implicit inference of ground level from maximum depth. Only node heads are marked. The fixture view has no pan or zoom and removes the clipping boundary on its full-extent copy to keep both endpoint dots visible. Reassess clipping separately in zoomable views.
