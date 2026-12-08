# Native-only unified release candidate

The maintainer directed that the current ELK worker must be excluded from
production distribution and offline caching. ELK is a licensing blocker
for the experimental feature. Reconsider it only if the exact worker has
a verified compatible dependency chain or qualified open-source licensing
counsel clears the actual distribution. The reproducible research recipe,
prototype source and before-and-after benchmarks remain in the repository
as evidence. No worker binary is added to the recovery branch.
[Preserved prototype](../elk-cyclic-placement/README.md) ·
[Reproduction](../elk-cyclic-placement/source-build.md)

The native renderer retains the exact native projection and layout core
from `dbc5980`. The unified workbench retains source-aware topology,
coordinate conversion, report scope captions and page-size guidance.
The candidate excludes the experimental layout action, its worker adapter,
ELK notices and source-offer link. The approved vendor manifest is
byte-identical to the clean head. It verifies 28 pinned files, including
the existing OSTN15 resources and their notices. The staged inventory and
SBOM contain zero ELK components.
[Native dependency inventory](browser-dependencies.json) ·
[SBOM](browser-sbom.json)

## Verification

The exact native replay applied from `dbc5980` in a fresh worktree and
all recorded input hashes matched. The staged local artifact inventory
contains 167 files. Its SHA-256 is
`4d01a6bff8c92d493fa7c7d57e4babdc445d4f16113a49f495af6cbe15816c33`.
[Replay](native-first-party.patch) · [Exact inputs](source-inputs.sha256) ·
[Local artifact files and checksums](local-release-assets.sha256)

| Check | Outcome |
| --- | --- |
| Topology and privacy units | Eight suites passed. Includes canonical source links, direction uncertainty, projection levels, routing quality and dense-network invariants. |
| Native diagrams in Chromium 140 and Firefox 141 | The five representation levels, HTML report captions, source geometry save/restore, publication and alternate-route selection passed in both. Chromium and Firefox exports retained source lineage and uncertainty conventions. |
| Reopen and remove offline copy | Both browsers installed and reopened from 165 fixed resources, matching the staged allowlist. No ELK files in the release or installed cache. Reopening, local source imports and exports, and scoped cache removal passed. |
| Offline native SVG | Both browsers exported the cyclic fixture with 100 source nodes, 108 source links and 106 nominal arrows. Unconfirmed connections stayed dotted and the canonical network snapshot remained unchanged. |
| Offline engineering workflows | Both browsers preserved OSTN15 TP01 within the checked tolerance, exported the standalone workbook with reference `001`, and independently returned one 15-minute spill per source for the synthetic pair. |
| Network privacy | The offline browser guards observed 156 and 151 requests in Chromium and Firefox respectively with zero violations. A separate HTTP observer confirmed exactly 165 fixed installation requests per engine. Native browser publication and route tests also reported zero violations. |
| Protected static checks | Dependency bytes passed. The unchanged source gate still requires seven exact first-party approvals. Thirty of 31 privacy tests passed. The error is the pending claim evidence approval for `SECURITY.md`. |

[Chromium offline results](chromium-offline-results.json) ·
[Firefox offline results](firefox-offline-results.json) ·
[Native publication SVG](native-engineering.svg) ·
[Native publication image](native-engineering.png)

The alternate-route test initially received an unset expected build
identity in the local runner. It passed in both engines after setting
`GITHUB_SHA=local`. The test and build gates retain their original
identity requirements. These results apply to the staged local artifact.
A protected build and the same checks at the exact integrated PR head
are outstanding.

## Next release gate

Review the revised first-party source and policy-claim packet. The old
ELK-enabled packet is historical. The dependency inventory already
matches the previously approved bytes. After the maintainer's approval,
apply the native-only replay and exact approval entries to PR #127.
Complete the CodeQL #48 disposition with authorized access, the
protected CI matrix and both independent reviews at the exact integrated
head. The ELK exclusion is not merge or release approval.

[Native source review](source-review.md) · [Proposed security claims](claim-text-for-review.md)
