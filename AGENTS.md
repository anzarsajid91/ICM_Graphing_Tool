# Highest-priority repository rule: engineering data stays local

Read and obey [SECURITY.md](SECURITY.md) before any change. This rule applies to
every contributor, coding agent, commit, pull request and release, on every branch.

**MUST NOT transmit imported engineering data or information derived from it out
of the browser over a network. No exceptions for debugging, analytics, AI,
performance, convenience, support or deadlines.** Protected information includes
file contents, filenames, paths, asset/client identifiers, timestamps, values,
units, thresholds, mappings, exclusions, comments, fingerprints, calculation
inputs, results, graphs, reports and error messages containing that information.

Only fixed application-resource downloads are permitted. They must not carry
protected information in their URL, query, fragment, headers, body or referrer.
Browser workers and local browser storage are permitted. Explicit local file
exports, local printing and explicit copy-to-clipboard are permitted; remote
uploads, cloud export and automatic sharing are not.

Before committing:

1. Review data handling and every affected network-capable code path.
2. Run `python scripts/verify_data_confidentiality.py`.
3. Run `python -m unittest discover -s tests/privacy -v` and
   `node web/tests/privacy-network-unit.mjs`.
4. Keep confidentiality checks enabled in builds and CI. Never silence a failure,
   add `continue-on-error`, auto-rebaseline an approval, or claim an unrun test.
5. A changed approved network-capable file requires a fresh source review and an
   explicit rationale in `security/network-source-approvals.json`. An approval is
   permission for fixed resource downloads only, never permission to upload data.

If a proposed feature conflicts with the rule, redesign it to run locally or stop
that feature. Do not weaken the rule or its checks to complete the change.
Use synthetic data only in committed fixtures, CI evidence and shared debugging.

## Supported interface and validation scope

Hydra Bench is a desktop browser engineering workbench. Validate desktop Chromium
and Firefox, desktop window sizes and browser zoom/keyboard accessibility. Do not
run iPhone, iOS WebKit or mobile-device appropriateness checks as release gates.
Retain every engineering, data-confidentiality and desktop regression gate.

Release browser tests must retain the request assertions in
`web/tests/privacy-network.mjs`. Passing CI is evidence for tested code and flows,
not a universal security guarantee. Maintainer-controlled GitHub required checks
and protected branches are additionally needed to prevent bypassing merge checks.

## Maintainer review and security transparency

All changes, including AI repairs, use PRs and identical checks. Read
`docs/security-governance.md`. No direct production push or unreviewed automatic
merge is permitted. Networking, dependencies, storage, security controls/claims,
workflows and deployment are high risk. Never fabricate independent review. The owner authorised single-maintainer governance on 2026-10-18; security/control changes require documented impact review and owner-authorised release. Do not
blindly refresh approval hashes. Changes to claim evidence require semantic
review; a matching digest alone does not establish truth. Record tests actually
executed and leave missing settings/approvals explicitly Not Enforced.

## Dual-expert release review

Follow the [Dual-Expert Review Framework](docs/dual-expert-review.md) for every
release candidate. Convene an independent wastewater hydraulic modelling review
and an independent engineering-product design review. Preserve their first-pass
records, cross-review, disposition of findings and final-head verdicts in the
[release review history](docs/reviews/README.md). Both reviewers must approve
the final candidate before the maintainer authorises a protected release.

## Codex delegation and resumption

Use [project configuration](.codex/config.toml) and the
[custom agent definitions](.codex/agents) for the assigned model and reasoning
effort. When a managed launcher controls models separately, request the same
assignments explicitly. Record the actual allocation when exposed and flag
any mismatch or unavailable runtime metadata. Keep at most three active
subagents and one delegation level. Coordinate work by finding and file
ownership. Reuse exact-app evidence across documentation-only changes, then
bind each independent release disposition to the current candidate after
testing the affected behavior. Retain the mandatory full protected checks.

Before resuming, reconcile Git HEAD and local changes, the draft PR, production
identity and the release tracker. Continue from the first outstanding check.
At each meaningful checkpoint record the revision, results, blockers and exact
next action in the active versioned tracker.
