# Pending owner decision for the online-only shell

Scope is the exact three inputs below. This document is evidence for review and grants no approval. Recheck all hashes against the intended PR head immediately before any decision. The statement and evidence pointers in security/claims.json require maintainer review, even if a related assertion passed earlier.

| Changed input | SHA-256 | Review requested |
|---|---|---|
| web/index.html | `351b16990c65f3ef389f373d36b56453d3d69ead07f99a5d4b545f919c2ed1a4` | Network-capable source. The only change since c086b9f removes the Home offline controls and explanatory text. |
| scripts/build_pages.py | `039a2e692b5d2557d270cb3f3c4f1bcb295055a3bd4933acdac67ca03d189719` | SC-02 and SC-06 evidence. Drops the offline controls script, version binding for that script and offline staging. Existing integrity manifest production and confidentiality checks stay in place. |
| web/assets/precision-workbench.js | `f5b1b635bb35727a760b579a18052ffd705b9deaa4e32da7e02e4bdec4f93643` | Network-capable source and SC-03 evidence. Report options now use applied models, typed source keys and Option text. No request, upload, persistence or worker transport was added. |

Inspect [offline removal](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/1ca78b74b1bf27dec0590f3d2881f4b82ae52830) and [report scope correction](https://github.com/anzarsajid91/ICM_Graphing_Tool/commit/439ea5718988baa3afced9e77a117458c36fac91). The former also removes offline worker and control entries. The site requires a network connection for initial resource downloads. Browser-managed caches and ordinary local workspace storage are separate from installation. The verification status must remain qualified until actual release checks finish.

If accepted, identify this scope explicitly in the maintainer decision. Document rationale in the existing source inventory and record the claim review through the existing governance process. Then run both static verifiers, privacy suite, standard Pages build and exact-build browser workflows. Never derive approval from an old digest. No scope here covers SWMM distribution, ELK, a security alert dismissal, merge or deployment.

Alert 48 still needs a separate authenticated disposition in [GitHub code scanning](https://github.com/anzarsajid91/ICM_Graphing_Tool/security/code-scanning/48). Record the rule, affected revision, status and resolution rationale. A 403 is not clearance.
