"""Release numbers: v1.000 at inception, one increment per merged main PR.

Numbered milestones start semantic release lines.
Historical PRs are recorded explicitly because early merges had no PR marker.
Later merge/squash commits must retain GitHub's PR number in the subject.
No network lookup is made by the app or the build.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
V2_RELEASE_PR = 108
V21_RELEASE_PR = 111
V22_RELEASE_PR = 117
V3_RELEASE_PR = 119
V31_RELEASE_PR = 123
V32_RELEASE_PR = 127
SEMVER_MILESTONES = {
    V2_RELEASE_PR: (2, 0), V21_RELEASE_PR: (2, 1), V22_RELEASE_PR: (2, 2),
    V3_RELEASE_PR: (3, 0), V31_RELEASE_PR: (3, 1), V32_RELEASE_PR: (3, 2),
}


def git(*args: str) -> str:
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()


def format_version(iteration: int) -> str:
    major, minor = divmod(iteration, 1000)
    return f"v{1 + major}.{minor:03d}"


def release_version() -> dict:
    ledger = json.loads((ROOT / "release-history.json").read_text())
    baseline = ledger["baseline_commit"]
    # Fail closed on a shallow checkout rather than silently publishing an old number.
    git("merge-base", "--is-ancestor", baseline, "HEAD")
    known = {entry["number"] for entry in ledger["merged_prs"]}
    history = git("log", "--first-parent", "--reverse", "--format=%s", f"{baseline}..HEAD")
    preview = os.environ.get("GITHUB_EVENT_NAME") == "pull_request"
    ref = os.environ.get("GITHUB_REF", "")
    preview_ref = re.fullmatch(r"refs/pull/(\d+)/merge", ref) if preview else None
    preview_number = int(preview_ref.group(1)) if preview_ref else None
    semantic_line = None
    semantic_patch = 0
    for subject in history.splitlines():
        match = re.search(r"^Merge (?:pull request|PR) #(\d+)\b|\(#(\d+)\)$", subject)
        if match:
            number = int(match.group(1) or match.group(2))
            if number in known or number == preview_number:
                continue
            known.add(number)
            if number in SEMVER_MILESTONES:
                semantic_line = SEMVER_MILESTONES[number]
                semantic_patch = 0
            elif semantic_line is not None:
                semantic_patch += 1
    if preview:
        # A PR is the next release only after merging; preview is clearly labelled.
        iteration = len(known) + 1
    else:
        iteration = len(known)
    preview_milestone = next((line for number, line in SEMVER_MILESTONES.items()
                              if preview_number == number), None)
    if preview_milestone:
        major, minor = preview_milestone
        label = f"v{major}.{minor}.0-rc.1"
    elif semantic_line is not None:
        major, minor = semantic_line
        label = f"v{major}.{minor}.{semantic_patch + int(preview)}" + ("-preview" if preview else "")
    else:
        label = format_version(iteration) + ("-preview" if preview else "")
    return {"app_version": label,
            "release_iteration": iteration, "version_policy": "one-per-merged-main-pr"}
