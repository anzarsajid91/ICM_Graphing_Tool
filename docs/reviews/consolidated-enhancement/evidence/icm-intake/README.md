# SIM-80 · ICM-exported SWMM input checks

These two public inputs identify the exporting software in a file comment. That is a provenance clue, not independent certification of their history. Neither input is a positive simulation control. Do not use them to claim ICM solver equivalence or support for arbitrary SWMM5 exports.

| Public input at pinned revision | Size and SHA-256 | Observations |
| --- | --- | --- |
| [Session 80](https://github.com/SWMMEnablement/1729-SWMM5-Models/blob/3725238554579ec6cd85e732096156e66d78918d/Simon_EPA/Exported_ICM_SWMM_Session80_user4.inp) | 316251 bytes · `ebc5ac1beddced57642516a971923d11a0d63808a3ddbf58c64db4b0b71f3898` | Declares ICM 2021.1.1, CFS, 209 conduits. [Published SWMM report](https://github.com/SWMMEnablement/1729-SWMM5-Models/blob/3725238554579ec6cd85e732096156e66d78918d/Simon_EPA/Exported_ICM_SWMM_Session80_user4.rpt) reports error 205 at line 5019. |
| [Inflow example](https://github.com/mel-meng/hhnote/blob/f2b623b99c956f04278bab104ebbab623f343daf/hydrology/swmm5_inflow/data/inflow_from_icm.inp) | 9721 bytes · `804ce2709c8b18e9d4f62faf011c538347f04b109a9f7f643582473356156192` | Declares ICM 2024.5.0, MGD, inflows and DWF but no conduit records. Several empty optional sections contain only comments. |

Local assessment only. No inputs, model extracts, compiled solver, third-party reports or project screenshots redistributed. The Session 80 repository has a separate MIT licence in Simon_EPA. The inflow repository reports GPL-3.0. Neither is introduced as a dependency or downloaded by Hydra Bench.

## Native check

1. Use the official EPA source revision and archive digest pinned in [build.sh](../../../../../validation/swmm/build.sh). Verify the archive digest before extraction. Build a native library with GCC using `gcc -O2 -shared -fPIC -Isrc/solver/include src/solver/*.c -lm -o libswmm5.so` from the extracted source root.
2. In an isolated development directory, verify the public input digests above, check for external file references and use independent disposable output paths. Check `swmm_getVersion()` equals 52004. For each unchanged input, call `swmm_open(input, report, output)` and then `swmm_close()`. Never advance a failed model.
3. Both native opens returned 200. The first diagnostic in each report was error 205 on the INNOVYZE_SUBCATCHMENTS_CENTROIDS header, at lines 5019 and 231 respectively. The latter section had no records. This agrees with the published first error for Session 80. No numerical samples exist from these runs.

## Browser procedure

In Network Schematic, use Simulation setup with SWMM and a local test datum, then select each file separately. Inspect the validation message, Run and Open controls and any previous profile. Use local browser request interception. The larger input must hit the 64 KiB cap before parsing. The smaller file must be rejected without inferring hydraulic controls from empty sections, echoing private text, changing units or deleting model sections. Before the correction both Chromium and Firefox reported LID, RDII, storage and pump restrictions for this smaller input despite no such records.

The tracked SWMM route smoke uses independently constructed text to reproduce these distinctions. A positive qualification still requires an authorised, demonstrably ICM-exported file within the supported route contract, source settings and independent time-indexed reference results. Compare like quantities, units, sign convention and datum at exact sample times under predeclared tolerances.
