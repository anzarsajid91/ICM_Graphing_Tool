# Independent EPANET v2.2 full-pipe reference

A synthetic 75 L/s steady pressurised flow passes through one inlet pipe
and splits between two unequal parallel barrels. The fixture varies
length, diameter, roughness and local losses. EPANET combines local-loss
coefficients per pipe. Hydra Bench takes separate fitting, entrance and exit
coefficients with the same sums. The independent model has no pumps,
storage, backflow or controls. The case compares friction and local
losses, with zero static head in Hydra Bench.

The upstream toolkit retrieved three node heads and each pipe's solved
discharge using double precision. The splits balance to within 10⁻⁹ m³/s.
EPANET returns zero warning or error codes. EPANET's default viscosity is
1.1 × 10⁻⁵ ft²/s, equivalent to 1.02193344 × 10⁻⁶ m²/s. That same
viscosity was passed to the canonical Hydra Bench browser calculation API.
All Hydra Bench branches were turbulent (Re approximately 201,491–333,727).

| Quantity | EPANET v2.2 | Hydra Bench | Hydra minus EPANET |
| --- | ---: | ---: | ---: |
| Total head loss | 3.353268201 m | 3.333580403 m | −0.5871% |
| Inlet loss | 1.053489852 m | 1.047959144 m | −0.5250% |
| Parallel stage loss | 2.299778349 m | 2.285621259 m | −0.6156% |
| Barrel A flow | 32.343093 L/s | 32.344286 L/s | +0.00369% |
| Barrel B flow | 42.656907 L/s | 42.655714 L/s | −0.00280% |

Both engines apply Darcy–Weisbach. EPANET uses the Swamee–Jain
approximation in this regime and the Hydra solver uses Colebrook–White.
The thresholds of 1% relative error on head losses and branch flows apply
to this fixture only. This reference supports steady, turbulent pipe
screening for this configuration. It establishes no equivalence for
transitional flow, dynamic operation or an InfoWorks ICM simulation.

The pinned EPANET v2.2 source commit is
`4d8d82ddc260fce216af9321fc3d9a4646ac6827` and the archive checksum is
`054a9ee13426fb2d48be7c8b73749921520d9eadfb454da803374c4b4f02d24c`.
The Linux toolkit was built with GCC 14.2.0. The benchmark introduces no
runtime dependency or hydraulic methodology change.

```sh
bash reproduce.sh /path/to/hydra-bench /path/to/venv/bin/python
```

[Input](parallel-series.inp) · [Full results](results.json) ·
[EPANET source](https://github.com/OpenWaterAnalytics/EPANET/tree/4d8d82ddc260fce216af9321fc3d9a4646ac6827) ·
[EPANET friction implementation](https://github.com/OpenWaterAnalytics/EPANET/blob/4d8d82ddc260fce216af9321fc3d9a4646ac6827/src/hydcoeffs.c#L620-L651)
