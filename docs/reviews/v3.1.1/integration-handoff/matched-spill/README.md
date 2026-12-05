# Spill counts before release and on the corrected candidate

Live v3.1.0 at `072c4943f830fe63eeba0ba0c6585a6bd151d208`
and candidate `a2839cbe6c19dc39d234409eb8d7cd83b6c3c7d0` were
tested with identical deterministic synthetic files.

Both desktop browsers matched annual and monthly count, physical
duration, count timestamp attribution, requested/valid support and
counting-window results byte for byte. The crossing at 23:37:30 to
00:07:30 gives one December count and zero January counts, with 0.375
and 0.125 h of physical duration respectively. Valid zero and
unavailable coverage remain separately represented. The screenshots use
the same 1280 px viewport. The baseline completion notice is hidden
after success, so the matched harness synchronizes on the actual
completion text, while the candidate acceptance suite still exercises
its displayed state.

The independent technical reviewer hand-derived and ran 11 additional
cases against the real browser workers. They compare identical full
payloads. One uninterrupted 60 h discharge straddling January and
February had three regulatory counts and two calendar duration entries
of 6 h and 54 h. Adding 15 minutes triggered a fourth count. Six
physical events with a dry reset led to five regulatory counts and
16.25 physical hours. Exact thresholds, valid dry zero, gaps, unioned
exclusions and completely excluded data all matched their hand outcomes.
The canonical spill-engine resource SHA-256 matched across builds.

From the repository checkout with its Playwright prerequisites
installed, run the saved comparison script. For post-deployment
verification set `HB_POST_RELEASE_SHA` to the actual 40-character
merged SHA and `HB_SPILL_BEFORE_EVIDENCE` to the saved independent JSON.
The script requires the live revision, resource manifest, fixture
bytes, known expected values and complete canonical payload to agree.
`HB_SPILL_EVIDENCE_DIR` selects the output directory. Dedicated
browser UI and protected Pages checks also run after deployment.
