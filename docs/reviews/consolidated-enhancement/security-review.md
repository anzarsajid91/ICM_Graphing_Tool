# Unified release security review

## Secret detection disposition, December 8

The existing all-reachable-history test reproduced three
`generic-api-key` matches at the draft head `5c204df7`. The three
matches represent the public exact SHA-256 checksum for the upstream
ELK browser API JavaScript. That identity was verified against the
downloaded pinned upstream resource and against each historical matching
line. No authentication credential was found in those matches.

| Commit | Evidence path below `evidence/elk-cyclic-placement` | Line |
| --- | --- | ---: |
| `1ee21ee34e1c831efa82dd63242604a70fa3a9bd` | `compare.mjs` | 23 |
| `9f3c9a6b22d90e88ac526ca0f3855efc1c6aaaf2` | `control-pilot.json` | 8 |
| `9f3c9a6b22d90e88ac526ca0f3855efc1c6aaaf2` | `control-pilot.json` | 44 |

Automatic approval review rejected creating a persistent scanner exception
because it would weaken the gate. The scanner configuration, rules and
workflow remain unchanged. The clean local replay separates the digest and
the field name while retaining every checksum and reproducing the same
application tree. The only tree differences from `5c204df7` are the two
evidence representations and the exact Dex handoff. Gitleaks 8.24.3 passed
the same `--all` scan in a fresh clone of
`dbc5980cdd32e15d41df9649f243147b7bbc2f0c` with 921 reachable commits.
This recovery awaits separate maintainer approval to replace only the
unmerged development branch. The hosted scan remains red until GitHub
confirms the current draft after the authorized operation.

## Candidate review still required

Treat the offline worker, bulk converter, report and optional layout
worker as explicit high-risk change reviews under the existing governance.
The exact source inventory and evidence claims require maintainer review.
The ELK worker's independent distribution boundary, corresponding
source and runtime inventories require their own documented acceptance.

[Draft PR #127](https://github.com/anzarsajid91/ICM_Graphing_Tool/pull/127) ·
[Worker distribution analysis](evidence/elk-cyclic-placement/worker-boundary.md)
