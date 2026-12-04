# Independent hydraulic engineering first pass

**Disposition** Changes requested. The independent reviewer tested
`ff650e70955d71aa570c91e839cbe8d4afe07565` and `5f16109a7b52cf61d34d60a45ae052f70371797d`
in desktop Chromium 140.0.7339.186. These are AI-assisted specialist
findings for those revisions. They do not approve a successor build.

| Finding | Hand-checkable expectation and exact observation |
| --- | --- |
| Contradictory vertical datum | Level in metres AOD and a conflicting file NAVD88 declaration blocked the hydraulic pair. A clean AOD header remained traceable. 106 fixed requests, zero privacy violations. |
| Rainfall project clock | Two flow series named Hydraulic-clock. A 19-sample gauge named Different-rain-clock still generated three Verification comparisons. The first showed 100% coverage and evaluated peak, volume and timing. Expected incompatible event clock and no authoritative rows. 107 fixed requests, zero privacy violations. |
| Explicit timezone spellings | Four CSV channels used uppercase Z, lowercase z, named UTC and a short offset. Lowercase z, UTC and short offset imported as unspecified local clock despite offset-bearing stored timestamps. Expected all four to need clock resolution. |
| Sub-second assessment support | Each depth record covered 120 s with a 0.4 s offset between its endpoints. Common support was only 119.6 s. The independent monthly report reported Matching and the assessment showed Green after both endpoints were truncated. Expected retained independent counts with paired deviation withheld. 107 fixed requests, zero privacy violations. |
| Threshold provenance | Replacing a model level source on AOD with a NAVD88 source left the AOD threshold present and usable as a NAVD88 number. Expected re-entry for the new exact scenario. |
| Physical discharge evidence | A current independently calculated spill snapshot used the new scoped signature. The inquiry still compared it to the old general analysis signature, removing valid source evidence. Expected the inquiry, reports and revisions to consume the same scoped freshness invariant. |

For the common-exclusion reference, five 15-minute samples of depth
were 0, 2, 2, 0 and 0 metres. Linear interpolation at a one-metre
threshold starts discharge at 00:07:30 and ends it at 00:37:30. The
common exclusion 00:20–00:25 removes five minutes of discharge. Both
sources yield 25 minutes of physical duration, 55 valid minutes, five
excluded minutes, zero unknown time and one provisional 12/24 count.
An appropriate clock confirmation changes comparison eligibility
without recalculating either result or discarding applied exclusions.

The reported correction candidates are tracked in the feature branch.
Reassess actual exports and interface states on the candidate revision.
