"""Bind the offline application cache inventory to the staged release."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from release_integrity import entries


def stage_offline(site: Path, build_token: str) -> None:
    if not re.fullmatch(r"[a-f0-9]{40}|local", build_token):
        raise ValueError("Invalid offline release token")
    worker = site / "offline-worker.js"
    index = site / "index.html"
    original = index.read_text(encoding="utf-8")
    size_markup = '<span id="hbOfflineSize">37 MB</span>'
    if original.count(size_markup) != 1:
        raise ValueError("Offline download size marker is missing or ambiguous")
    size_bytes = sum(p.stat().st_size for p in site.rglob("*")
                     if p.is_file() and p not in {worker, site / ".nojekyll", site / "release-integrity.json"})
    size_mb = max(1, (size_bytes + 999999) // 1000000)
    index.write_text(original.replace(size_markup, f'<span id="hbOfflineSize">{size_mb} MB</span>', 1),
                     encoding="utf-8")
    files = entries(site)
    files.pop(".nojekyll", None)
    files.pop(worker.name)
    if any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./-]*", path) or
           any(part in {"", ".", ".."} for part in path.split("/")) for path in files):
        raise ValueError("Invalid offline release asset path")
    source = worker.read_text(encoding="utf-8")
    cache_key = hashlib.sha256(json.dumps(
        {"sha": build_token, "files": files, "worker": source}, separators=(",", ":")
    ).encode()).hexdigest()
    inventory = json.dumps({"sha": build_token, "key": cache_key, "files": files}, separators=(",", ":"))
    marker = "/* HYDRA_RELEASE */ null"
    if source.count(marker) != 1:
        raise ValueError("Offline worker inventory marker is missing or ambiguous")
    worker.write_text(source.replace(marker, inventory, 1), encoding="utf-8")
