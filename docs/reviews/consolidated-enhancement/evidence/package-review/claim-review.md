# Proposed exact-source review for the unified Hydra Bench candidate

This is a maintainer review packet for the draft PR #127 workstream. The
proposed material has never been released. Existing approvals remain tied
to the previously reviewed files. Candidate fixture identity and exact
files are listed alongside this note.

## Source change rationale

- The project Home opens a first-party converter in a separate tab with
  no opener. The standalone page requires explicit CRS and axes, restricts
  its resource policy and passes typed coordinates to an existing local
  worker. The stock grid and projection implementation retain their #126
  exact digests. Workbook errors, dates and formula results are withheld.
- The schematic uses an optional standard Web Worker at one fixed
  versioned path. The adapter sends opaque handles, nominal relationships
  and display dimensions via the browser's structured clone. It preserves
  the authoritative network and publishes existing schematic lineage.
  Missing optional resources preserve the default layout.
- The offline worker is installed by explicit user action and fetches the
  fixed staged inventory on the first-party origin. It verifies digests
  before populating a deployment-path cache. Application data are never
  admitted to that cache. The existing test observer checks browser
  requests and separately captures the installation reads at HTTP level.
- Reports insert selected event evidence and mode labels with the
  existing local download and escaping paths. The About panel links to
  fixed local licence and corresponding-source information. No new
  data-bearing destination is introduced.
- Existing source detection is extended to common service worker and
  cache download APIs. Existing confidentiality assertions remain alive
  in the protected workflow. The additional synthetic browser tests
  exercise working copies, public controls, actual downloaded reports
  and explicit fallback cases.

## Security claim semantics to review

| Claim | Proposed statement or change | Evidence and limitation |
| --- | --- | --- |
| SC-01 | Keep the existing local-processing and no-data-egress requirement. | The candidate applies it to workbook conversion, worker layout and offline installation. No change to its universal policy strength. |
| SC-02 | Initial loading and explicit offline preparation need connectivity. A prepared, retained copy can reopen at the same address in the same browser without a connection. Application resources use the hosting origin. | Two desktop browsers reopened after all fixed files were installed and exercised local analysis. Browser quota, eviction, first load, explicit reference links and ordinary hosting connection metadata remain in scope. |
| SC-03 | Add versioned Cache Storage for fixed public application files. Keep existing project save and retention disclosures. Bulk workbook data and results live in the converter tab. | Tests inspect the exact cache inventory before and after project imports/exports and verify removal leaves unrelated local storage intact. Named workspaces, existing local recovery, browser data policy and explicit downloads continue to have their existing lifecycles. |
| SC-04 | Describe page/request observation and a separate HTTP boundary check for installation reads. | The browser event interface does not report every installation fetch. Actual loopback tests observe them directly and enforce same-origin fixed requests. Source scanning remains a change detector. Protected repository settings remain a separate gate. |
| SC-05 | Record SheetJS workbook use, the existing local coordinate dependencies, and the separately licensed optional ELK worker and compiled-component inventory. | The exact releases, checksums and source offer are inventoried. Advisory coverage is bounded to indexed packages and executed checks. |
| SC-06 | Preserve exact build identity, fresh owner record and the separation between specialist agent and independent human review. | Candidate fixture checks are not represented as the exact protected PR or production checks. All configured gates remain required. |
| SC-07 | Preserve desktop test scope and the existing limits. Add cache retirement and hosting/browser restrictions to the operational documentation. | The old release remains coherent until tabs close. The retirement worker must be served at the same path through a reviewed rollback when support is withdrawn. |
| SC-08 | Retain the existing responsible private reporting path. | The evidence file changes to cover fixed offline resources. Disclosure direction and privacy policy stay intact. |

## Maintainer decisions

1. Review the proposed exact-source approval entries and the semantic
   claim evidence changes described above. The frozen SHA-256 inventory
   identifies the source/material inputs. Any change requires fresh
   checking of the affected record before updating the approval.
2. Review the optional worker's separate-program distribution with
   EPL-2.0 and EPL-1.0 components, the fixed same-origin worker bytes,
   local licence and notice texts, and immutable corresponding-source
   references. The worker is replaceable and has its own standard
   structured-clone contract. No elkjs API script is linked into Hydra
   Bench's application realm. The proposed packaging does not assert
   that a browser worker boundary alone settles licence classification.
3. Separately decide the unmerged PR branch update described in the
   secret scan disposition. The scanner configuration stays unchanged.
4. Authorize a final protected release only after the exact committed
   candidate passes the hosted checks and both specialists reassess it.
   The authenticated release acknowledgement still applies after merge.

The full Python run exercised 572 tests. The 571 passing cases include the
engineering regressions. The single failure is
`SecurityContractTests.test_claim_evidence_matches` at the as-yet
unapproved `SECURITY.md` evidence digest. This is a live protected gate
and has been left fail-closed.
