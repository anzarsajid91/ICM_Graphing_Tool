# Browser dependency package

Normal Pages operation uses same-origin, checked-in Plotly 3.1.0, SheetJS CE
0.20.3 and Pyodide 0.29.4, including NumPy, pandas and their dependency closure.
`web/vendor/manifest.json` records exact versions, upstream URLs, byte counts and
SHA-256 hashes. Every Pages build verifies all listed files and rejects unlisted
or altered vendor content. No build-time download or CDN fallback is used.

SheetJS 0.20.3 was obtained from the publisher's authoritative distribution:
https://docs.sheetjs.com/docs/getting-started/installation/standalone/
It replaces the legacy npm 0.18.5 build. Upstream license notices are retained,
including Python-wheel notices. Vendoring pins reviewed bytes; it does not imply
that future vulnerabilities cannot affect them. Updates must refresh the manifest
and pass the workbook and cumulative browser gates.

Association imports accept XLSX ZIP archives up to 20 MiB, 2,000 entries and
100 MiB declared expanded content. Individual entries, encryption, ZIP64,
truncated directories and suspicious expansion are rejected before parsing.
Worksheet materialisation is bounded to 10,000 rows and 256 columns, with at
most 100 sheets. These limits apply to the small association workbook, not FDV,
CSV or rainfall time series. Errors preserve the last successful association.

Interactive HTML reports embed the packaged Plotly bundle so the downloaded
report does not require a CDN. A genuine bundle failure retains the existing
explicit static-SVG fallback.

The Python/JavaScript/worker architecture and engineering equations are unchanged
by this dependency packaging. The vendored runtime adds approximately 25 MiB to
the release artifact; only required files are loaded by the browser.

### Licence scope

The root AGPLv3 licence covers HydraBench's original software. The copied
browser dependency directories retain their own notices and upstream terms.
The published application includes the vendor tree and its licence files
unchanged. For Pyodide's MPL 2.0-covered source, see the
[Pyodide 0.29.4 upstream source](https://github.com/pyodide/pyodide/tree/0.29.4).
The pinned browser inventory lists the separate Python packages. Inter is
distributed under the SIL Open Font License with its bundled notice.

## Local simulation and coordinates in v3.2

The route tools use first-party JavaScript and WebAssembly in a dedicated worker.
The selected model, datum and output arrays stay on the local worker channel.
The worker checks the engine selection, model fingerprints and the packaged
WASM digest. Unsupported files cannot trigger downloads of model references.
There is no offline installer. Opening the application and loading an engine
for the first time require access to the application origin.

| Engine | Source and distribution | Reproduction |
| --- | --- | --- |
| EPA SWMM 5.2.4 | [Public-domain EPA solver](https://github.com/USEPA/Stormwater-Management-Model/tree/7952ca837988b1c32f791812eccc9fd64547e093) with [runtime notices](../web/vendor/swmm-5.2.4/NOTICES.txt) | [SWMM build](../validation/swmm/build.sh) |
| OWA EPANET 2.2 | [MIT solver](https://github.com/OpenWaterAnalytics/EPANET/tree/4d8d82ddc260fce216af9321fc3d9a4646ac6827) with [runtime notices](../web/vendor/epanet-2.2/NOTICES.txt) | [EPANET build](../validation/epanet/build.sh) |

Both builds use [Emscripten 4.0.9](../validation/solver-sdk.sh) under its MIT option.
Preserve the full bundled notices for the runtime, C library and compiler support.
The [package check](../validation/swmm/package-candidate.py) compares generated
assets and the inventory. Retain the build sources, modifications and licence
notices with the corresponding release revision. Package-manager scans alone
do not cover vulnerabilities in these compiled components.

The optional British National Grid workflow uses the fixed local Proj4js
distribution and the official OSTN15 grid. The worker bounds decompression
and checks the exact grid size and digest. No tiles or geocoding services are
used. Explicitly confirm the source CRS, axis order and units before conversion.
