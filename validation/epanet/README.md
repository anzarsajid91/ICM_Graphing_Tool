# EPANET 2.2 extended-period worker qualification

From the repository root run `validation/epanet/build.sh`, then `node validation/epanet/browser.mjs` with the repository's Playwright dependency and Chromium and Firefox installed. Linux x86-64, Python 3, Node 24, Emscripten 4.0.9. The build retrieves pinned public archives during development and checks the hashes before extraction. Production does not include these files. Never point this validation server at project data.

Use the [native reference](../../docs/reviews/consolidated-enhancement/evidence/epanet-eps/README.md) and repeat reference.py with --reverse and --tank separately after the library path to generate all three comparison CSVs. The independent hydraulic check is in that script. The browser uses only the three exact synthetic INPs, with matching hashes enforced before starting a worker and again in the worker. The neutral project clock epoch, datum and expected typed identities belong to those controls only. Node head is an absolute hydraulic head in m, not pressure, ground or pipe level. Flow is in L/s relative to verified source endpoints. No interpolation or extrapolation is used.

One disposable dedicated worker per attempt, 32 MiB fixed WASM linear memory, 4 KiB input bound, 15 s timeout, in-memory filesystem, mandatory success codes, three or five exact hydraulic timestamps, no external file resolution. The memory setting does not bound total browser memory. Cancellation terminates the worker. The server holds the fixed WASM response to test cancellation during resource acquisition. Browser interception and the loopback origin independently check requested paths. Production CSP changes are not authorised by this test.

## Source and licensing review

* OpenWaterAnalytics EPANET 4d8d82ddc260fce216af9321fc3d9a4646ac6827, engine 20200. The archive grants MIT terms. Preserve its copyright, permission, disclaimer and referenced AUTHORS. The pinned compiler warns about logical-not precedence in input3.c line 813. No solver source was patched. These demand cases do not qualify all demand categories.
* See [notice inputs](review/notice-review.txt) and [linked archive members](review/linked-members.txt). Apply the [SDK distribution review](../swmm/README.md#sim-03-distribution-review-inputs) to these exact members, including Emscripten MIT, Node notices, musl and embedded math notices, compiler-rt with LLVM exceptions and the allocator declaration. The shared SDK preparation omits browser URL readers and lazy files. The worker provides the bytes. No socket imports were present in the reviewed WASM.
* MIT terms permit inclusion with the stated notices under the existing AGPLv3 project. Keep the full source, reproducible build scripts and toolchain changes available with any future distribution. No production redistribution, approval, SBOM inclusion or permission to change CSP follows from the development review. Require actual production package, licence, notice, source, CSP, asset integrity, confidentiality and independent reviews before publication.

## Results

Two fresh SDK extractions produced identical glue (55,785 bytes) and WASM (154,553 bytes). See expected.sha256. The second compared both inventories. The shared setup rebuilt the pinned SWMM files without changing hashes or linked-member and notice evidence.

Chromium 140.0.7339.186 and Firefox 141.0 matched all 15 scalar results per orientation, maximum absolute error zero against the double-precision native CSV in each case. Each engine/case recorded 14 fixed loopback GETs including the interrupted request, with zero unexpected requests. Invalid file rejection, cancellation, clean retry, repeated execution, owned input, off-grid lookup and nine malformed reply mutations per control passed. The combined fixture pilot now connects this worker to the existing plot independently of the CSV test. No general INP, production execution, pump, transient or ICM equivalence claims.

The tank control additionally checks signed discharge, head, stored volume and the source link status on five exact hydraulic events. The worker reads EN_TANKVOLUME and EN_STATUS separately from heads and flows. Reply validation uses the known cylindrical geometry, 5 L/s demand and timed isolation schedule for this input only. Sampling returns null between events. Test mutations include a valid binary status at the wrong time and a 0.01 m³ intermediate volume drift small enough to pass the geometry tolerance, but inconsistent with the interval flow. See the [tank evidence](../../docs/reviews/consolidated-enhancement/evidence/epanet-eps/README.md#sim-09--timed-isolation-and-storage).

## SIM-18 · Application route qualification

The application path is distinct from the three exact worker controls above. Network Schematic → Simulation setup → EPANET 2.2 accepts a local series route, including arbitrary supported IDs, and a user-declared head datum. Run simulation and open the long section. Step the elapsed-time slider using the arrow keys. Download SVG records the current sample, datum, engine, run, model hash, chainage, nominal pipe endpoints, signed flows and node heads. Pipe elevations and calendar times are unknown. No pressure transient calculation is performed. The existing schematic remains unchanged.

Supported input follows [route-series.inp](../../docs/reviews/consolidated-enhancement/evidence/epanet-eps/route-series.inp). ASCII up to 4 KiB, one reservoir, 1–12 open pipes with zero minor loss, one terminal demand, optional intermediate withdrawals and one shared inline pattern including the final scheduled multiplier, LPS, H-W, hourly hydraulic and pattern steps over one to six hours. Other sections, branched systems, pumps, tanks, controls and external files are rejected on this path. A tank and control are still qualified only in the isolated worker. The route validator is intentionally strict. Parsing does not establish solver acceptance.

The 32 MiB worker with a 30 s timeout receives an owned input copy. It rejects warnings, wrong engine, direction, timestep or units and verifies identity independently. A fixed same-origin WASM download must match the pinned digest. The signed result index uses elapsed milliseconds from hydraulic start, never a synthetic project date. Results require demand balance within 1e-6 L/s, nonnegative junction pressure head, descending head and accumulated head within 0.01 m of a separate series calculation using the pinned engine's SI conversion. Very small flows can fail the demand residual even without a toolkit warning. Rejected runs do not supply profiles or exports. The independent native comparison retains the conventional 10.67 coefficient on its specified three-pipe fixture. The runtime uses EPANET 2.2 hydcoeffs.c and types.h constants (4.727, 0.3048 m/ft and 28.317 L/s per ft³/s). Rounding early would bias the 12 km first-pipe control by over 0.01 m.

From repository root, run the pinned build above, then use the following checks with a scratch directory and the local test server environment as in the SWMM route instructions. No project data is required.

```sh
set -eu
tmp=$(mktemp -d)
tar -xzf validation/epanet/toolchain/epanet.tar.gz -C "$tmp" --strip-components=1
cc -O2 -fPIC -shared -I "$tmp/include" "$tmp"/src/*.c "$tmp"/src/util/*.c -o "$tmp/libepanet.so" -lm
python validation/epanet/route-native.py "$tmp/libepanet.so" > "$tmp/result.csv"
cmp "$tmp/result.csv" docs/reviews/consolidated-enhancement/evidence/epanet-eps/route-series.csv
node validation/epanet/route-contract.mjs
python validation/swmm/package-candidate.py --check
node web/tests/epanet-route-smoke.mjs
```

Candidate packaging shares the pinned compiler and notice checks with SWMM. The emitted JS removes only the same two blank-line spaces. The delivered WASM is byte-identical. The browser inventory includes OWA EPANET 2.2 and the MIT licence, authors and compiler/runtime notices in web/vendor/epanet-2.2/NOTICES.txt. Redistribution and protected release remain subject to the repository review process.

For the additional [withdrawals control](../../docs/reviews/consolidated-enhancement/evidence/epanet-eps/route-withdrawals.inp), run `python validation/epanet/route-native.py /path/to/libepanet.so --withdrawals`. Three positive base demands of 2, 3 and 10 L/s require base pipe flows of +15, −13 and +10 L/s in source orientation. Multiply each by 1, 2, 0.5 and 1.5 over the four saved frames. The native harness independently computes each loss using the downstream demand for that pipe. Do not apply the reservoir flow throughout the line. The existing elevation, pressure, status and head checks remain mandatory. No branching, pressure-dependent delivery, independent patterns or transient analysis.
