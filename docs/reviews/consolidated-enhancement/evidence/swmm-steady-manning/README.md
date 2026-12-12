# EPA SWMM v5.2.4 steady-flow pilot

The native EPA SWMM engine and Hydra Bench agreed within 0.034 mm on normal
depth and 0.018% on theoretical full-bore flow for one synthetic circular
gravity pipe. This is validation evidence for the case described below.
The open-source programme’s validation-only disposition for EPA SWMM still
applies.

## Case and acceptance

The synthetic pipe has a 0.600 m internal diameter, one barrel, a 100 m
conduit, zero offsets and a 0.500 m drop to a free outfall. The Manning
coefficient is 0.013 s/m^(1/3), with no local losses and a constant dry-weather
inflow of 0.220 m³/s. There is no rain, ponding, surcharge, external tailwater
or network interaction. The SWMM model uses CMS units and STEADY routing for
one hour from 01 January 2000, with 60 s reports and 30 s or 5 s routing
steps. Both inputs describe the same physical case.

Hydra Bench's production calculation API `circular_manning_capacity` was
called in depth mode with the same discharge, section and roughness, an
energy gradient of 0.005 m/m and a kinematic viscosity of 10⁻⁶ m²/s for its
turbulent screening check. The Reynolds number at the returned depth was
929,037. The API also returned the theoretical full-bore Manning discharge
for this pipe. SWMM independently returned `swmm_LINK_DEPTH` after routing
and `swmm_LINK_FULLFLOW` from the configured conduit. The latter is a
capacity property rather than the simulated discharge.

The pilot uses a ±2 mm normal-depth tolerance and a ±0.5% relative
full-bore-flow tolerance as screening limits for this single case.
The script also requires zero SWMM warnings, absolute flow continuity error
at most 0.01%, and a routed flow of 0.220 m³/s within 10⁻⁹ m³/s at every
sample used. The tolerance choices do not establish product-wide
engineering acceptance criteria.

## Results

| Metric | Hydra Bench | EPA SWMM 5.2.4 at both routing steps | SWMM minus Hydra |
| --- | ---: | ---: | ---: |
| Part-full normal depth at 220 L/s | 302.369766 mm | 302.403644 mm | +0.033879 mm |
| Theoretical full-bore Manning flow | 434.171726 L/s | 434.246584 L/s | +0.074858 L/s (+0.0172415%) |

At each routing step from 120 s through the last nonzero API time, SWMM
returned the same depth and flow. There were 116 samples at 30 s and 696
samples at 5 s. The terminal call returns a zero elapsed-time sentinel
after advancing to the simulation end. Its depth and flow also agreed with
the preceding sample. Both runs reported zero warnings and approximately
0.000001% flow continuity error via the native API.

SWMM uses internal customary units, a Manning multiplier of 1.486 and a
CMS conversion factor of 0.02832 m³/ft³. Its slope uses the horizontal
projection of the stated conduit length and is 0.0050000625011719 m/m.
Applying those conventions to the SI full-bore equation predicts the
observed 0.0172415% capacity difference. SWMM's steady-flow area and depth
inversions use circular section lookup/interpolation, while Hydra Bench
solves the analytic circular geometry. The depth residual combines the
geometry implementation and unit/slope conventions.

## Scope

The benchmark isolates circular uniform Manning flow on the lower depth
branch. It establishes no evidence for dynamic wave, backwater, reversal,
pressurised flow, pumps, storage, flooding, near-crown depth branches or
spill statistics. It offers no InfoWorks ICM equivalence or certification.
The API check exercised the calculation used by the browser, with browser
handling outside its scope. The full-bore figure is a separate theoretical
capacity comparison within this one model. Production code, deployed
resources and security approvals were outside the pilot.

## Reproduction

Hydra Bench was evaluated at
`7866c921b5b9256ae3e6cbdc0be4b89bd5767057`. The unchanged EPA SWMM
`v5.2.4` native source is commit
`7952ca837988b1c32f791812eccc9fd64547e093`. The release archive SHA-256
is `2671c29306c6e59d94296a0a3f2173dc4e396a3a08ade18ae35dbe111b9af8b8`.
GCC 14.2.0 built the solver with OpenMP support. The CLI reported 5.2.4
and both library runs checked build number 52004. Use a local Linux
environment with GCC, Git, cURL, ripgrep and Python with the Hydra Bench
application dependencies. The provided Bash script checks the upstream
tag and archive, builds the CLI and shared engine from the original C
sources, runs the synthetic fixture, and generates the full-precision
JSON and SWMM reports.

```sh
bash reproduce.sh /path/to/hydra-bench /path/to/venv/bin/python
```

The companion files are `circular-steady.inp`, `circular-steady-5s.inp`,
`run-case.py`, `reproduce.sh` and `results.json`.

[EPA SWMM release](https://github.com/USEPA/Stormwater-Management-Model/releases/tag/v5.2.4).
[SWMM conduit slope and Manning coefficient](https://github.com/USEPA/Stormwater-Management-Model/blob/7952ca837988b1c32f791812eccc9fd64547e093/src/solver/link.c).
[SWMM flow conversion and link properties](https://github.com/USEPA/Stormwater-Management-Model/blob/7952ca837988b1c32f791812eccc9fd64547e093/src/solver/swmm5.c).
[SWMM steady-flow routing](https://github.com/USEPA/Stormwater-Management-Model/blob/7952ca837988b1c32f791812eccc9fd64547e093/src/solver/flowrout.c).
