# Dex Verification replay

The loopback fixture started from programme commit
`5c204df78c17ad5315256630c453a595c18ff035`. The quantity-only
patch updates the readiness reason for two declared and different
quantities. It reports the observed and modelled units and keeps
the depth and absolute level reference guidance scoped to that pair.
The canonical calculation, readiness status, confirmed datum rules
and freshness signatures use the existing paths.

- Quantity source patch SHA-256 `2161a063d6e7247ed9b1a3f507b842e23535a6d76266ade65621cc6ec9e9e4f1`
- Patched `web/assets/comparison-readiness-core.js` SHA-256 `e5d28577b5abf59e29ea545dd1229e0e1e8a0650d87189e8a730ea23e513ed61`
- Existing combined Event Review and schematic report patch SHA-256 `64fc404880dd09f2d64bfc83f869ffc5a71f7a709b3294373bd688a65e34a267`
- Combined report runtime SHA-256 `7f80453a6e9b4d43bb2dd5aa7122cf6b99939409867f03894af23d49e733b144`

The baseline and quantity-only source went through the normal
protected builder. The combined browser fixture uses the protected
quantity-only staging output plus the exact report source overlay and
a regenerated staged artifact manifest. The overlay retains its
existing exact source and claim approval requirements. The combined
fixture is local development evidence.

The replay imports four synthetic sources through Data. The
compatible pair has minute-aligned observed values of 1,000 through
6,000 L/s and modelled values of 4, 3, 4, 5, 6 and 9 m³/s. After
unit conversion the sample errors are 3, 1, 1, 1, 1 and 3 m³/s.
The expected full-window bias is 10/6 m³/s and the RMSE is
√(22/6) m³/s across six samples and 300 seconds. The narrowed
00:01–00:04 window has 180 seconds of support and four samples
with bias and RMSE both 1 m³/s. Both opened exports assert the
support caption, the audit metrics and the actual scatter values.

The replay enters both shared bounds in the comparison UI, checks
that the report readiness card goes stale and attempts export.
It recalculates, opens the downloaded narrowed HTML in a separate
offline browser context and checks the results. It clears the
bounds through the existing button, checks the same stale export
guard and recalculates to recover the full-window result. It then
selects flow against depth and depth against absolute level.
The incompatible HTML has no authoritative scatter or comparison
metrics from the previously valid result. The opened exports
are independently watched for HTTP requests.

To run the replay, copy `dex-verification-replay.mjs` under
`web/tests`, serve the staged fixture on loopback, and point
`ICM_BASE_URL` to the fixture. Set `TARGET_SHA` to the fixed
resource version recorded in the stage, set `ICM_EVIDENCE_DIR` to
a writable path and use the repository's Playwright installation.
Use `ICM_BROWSER=firefox` for Firefox. The baseline additionally
uses `DEX_BASELINE=1` to record the pre-fix message. The application
uses the standard unmodified request guard.
