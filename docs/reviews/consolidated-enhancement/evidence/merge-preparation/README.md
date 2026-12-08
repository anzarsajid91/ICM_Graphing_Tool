# PR #126 and #127 merge preparation

## Revision and disposition

- PR #126 is frozen at `7866c921b5b9256ae3e6cbdc0be4b89bd5767057`.
  GitHub shows all required jobs successful for this head. The draft
  remains an internal schematic and OSTN15 checkpoint under the unified
  release decision. The exact commit is an ancestor of both the hosted
  #127 head and the clean replay base, verified with
  `git merge-base --is-ancestor`. No separate production merge is needed.
- PR #127 remains a draft at `5c204df78c17ad5315256630c453a595c18ff035`.
  Two hosted secret jobs report failure. The unchanged Gitleaks 8.24.3
  scanner passed the same full-history command in a fresh clone of
  `1668aa583b54aa9008812af7e621ede21a886eef`, examining 927 commits.
  This local result supports the recovery proposal. The protected hosted
  checks still have to run against the new candidate.
- The current integrated application replay is the packaged source plus
  the Time Series patch. A fresh recovery worktree replayed both packages
  and matched all twelve recorded updated source and test file digests.
- The integrated privacy unit suite completed 31 tests with 30 passing.
  The sole error is the unchanged `test_claim_evidence_matches` gate
  on revised `SECURITY.md` awaiting a maintainer semantic decision.
  The static source gate verifies all 53 pinned dependency files and
  still reports seven source reviews and one dependency approval missing.
  The live main branch exposes a ruleset requiring pull requests, status
  checks and CodeQL protection, with deletion and non-fast-forward
  restrictions.

## Required actions

1. A maintainer must separately authorize the guarded replacement of
   the draft #127 branch on the exact old head `5c204df7` with the
   already reviewed clean-history replay base `dbc5980`. Preserve the
   published evidence and scanner. Recheck the old head immediately
   before the operation. A new ordinary commit on `5c204df7` retains
   the affected ancestors.
2. A maintainer must review the exact source rows, offline claim changes
   and optional worker’s licence/corresponding-source boundary. Apply
   only approved revisions to the source and claim ledgers. Record the
   dedicated-worker CodeQL #48 disposition through normal review.
3. Integrate the reviewed package, run the complete protected checks on
   the final head, and obtain independent Technical and UI/UX exact-head
   verdicts. Release through #127 only, following maintainer merge
   authorization and authenticated production acknowledgement. Then verify
   live build identity and smoke tests.

[Exact source review inputs](source-review.md) ·
[Secret scan evidence](../../security-review.md) ·
[Time Series replay and browser evidence](../time-series-workflow/README.md) ·
[PR #126](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/126) ·
[PR #127](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127)
