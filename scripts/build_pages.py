from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
SRC = ROOT / "src"
PACKAGE = SRC / "icm_workbench"
SITE = ROOT / "_site"


def _inject_v2_assets(build_token: str) -> None:
    """Load the reviewed release runtime plus the current UX overlays.

    The original runtime intentionally remains a separately reviewable source file. The
    UX overlays need access to its browser-local state/engine to provide observed-only
    mapping, adaptive visible-range graph retrieval, the redesigned spill workflow and
    cumulative multi-file rainfall review. Classic scripts share the page's global
    lexical environment; ES modules do not.
    """
    index = SITE / "index.html"
    html = index.read_text(encoding="utf-8")
    html = html.replace(
        '<link rel="stylesheet" href="assets/app.css" />',
        '<link rel="stylesheet" href="assets/app.css" />\n  <link rel="stylesheet" href="assets/workbench-v2.css" />\n  <link rel="stylesheet" href="assets/workbench-survey.css" />\n  <link rel="stylesheet" href="assets/workflow-26.css" />\n  <link rel="stylesheet" href="assets/detriment-workspace.css" />\n  <link rel="stylesheet" href="assets/precision-workbench.css" />\n  <link rel="stylesheet" href="assets/spill-matrix.css" />\n  <link rel="stylesheet" href="assets/network-schematic.css" />',
    )
    scripts = (
        "csv-output.js", "design-system.js", "domain-registry.js", "comparison-readiness-core.js", "runtime.js", "comparison-readiness-controls.js",
        "workbench-v2.js", "fastpath-preview.js", "workbench-v2-domfix.js",
        "workbench-v3.js", "workbook-reader.js", "workbench-survey.js",
        "workflow-26.js", "detriment-workspace.js", "network-schematic-loader.js",
        "project-home.js", "method-library.js", "precision-workbench.js", "offline-controls.js",
    )
    html = html.replace('<body>', '<body class="hb-starting">', 1)
    html = html.replace('id="hbStartup" hidden', 'id="hbStartup"', 1)
    html = html.replace('<script src="vendor/plotly-3.1.0/plotly.min.js" charset="utf-8"></script>', '')
    html = html.replace(
        '<link rel="stylesheet" href="assets/app.css" />',
        '<meta name="hb-plotly-src" content="vendor/plotly-3.1.0/plotly.min.js" />\n'
        '  <meta name="hb-xlsx-src" content="vendor/sheetjs-0.20.3/xlsx.full.min.js" />\n'
        '  <link rel="stylesheet" href="assets/app.css" />',
        1,
    )
    html = html.replace(
        '<script type="module" src="assets/runtime.js"></script>',
        '\n  '.join(f'<script defer src="assets/{name}"></script>' for name in scripts),
    )
    required = ["csv-output.js", "design-system.js", "domain-registry.js", "workbench-v2.css", "workbench-v2.js", "fastpath-preview.js", "workbench-v2-domfix.js", "workbench-v3.js", "workbench-survey.css", "workbench-survey.js", "workflow-26.css", "workflow-26.js", "precision-workbench.css", "precision-workbench.js", "detriment-workspace.css", "detriment-workspace.js", "vendor/sheetjs-0.20.3/xlsx.full.min.js"]
    required.extend(["comparison-readiness-core.js", "comparison-readiness-controls.js", "spill-matrix.css", "network-schematic.css", "network-schematic-loader.js", "project-home.js", "method-library.js"])
    if not all(name in html for name in required):
        raise RuntimeError("Could not inject all browser UX assets into Pages index")
    for name in ("hydraulic-design.js", "simulation-results.js", "series-quality.js", "assessment-revision-core.js"):
        if not (SITE / "assets" / name).is_file():
            raise RuntimeError(f"Missing deferred workspace asset {name}")

    # GitHub Pages/CDN may retain same-named static assets across deployments.
    # Version fixed assets linked from the index with the exact release SHA so index,
    # browser runtime, worker and Python package cannot be mixed across releases.
    local_assets = [
        "vendor/plotly-3.1.0/plotly.min.js",
        "vendor/sheetjs-0.20.3/xlsx.full.min.js",
        "assets/app.css",
        "assets/hydrabench-mark.svg",
        "assets/workbench-v2.css",
        "assets/workbench-survey.css",
        "assets/workflow-26.css",
        "assets/detriment-workspace.css",
        "assets/precision-workbench.css",
        "assets/network-schematic.css",
        "assets/spill-matrix.css",
        "assets/workbook-reader.js",
        "assets/csv-output.js",
        "assets/design-system.js",
        "assets/domain-registry.js",
        "assets/comparison-readiness-core.js",
        "assets/runtime.js",
        "assets/comparison-readiness-controls.js",
        "assets/workbench-v2.js",
        "assets/fastpath-preview.js",
        "assets/workbench-v2-domfix.js",
        "assets/workbench-v3.js",
        "assets/workbench-survey.js",
        "assets/workflow-26.js",
        "assets/detriment-workspace.js",
        "assets/project-home.js",
        "assets/method-library.js",
        "assets/precision-workbench.js",
        "assets/network-schematic-loader.js",
        "assets/offline-controls.js",
    ]
    for asset in local_assets:
        html = html.replace(f'"{asset}"', f'"{asset}?v={build_token}"')

    build_meta = f'  <meta name="icm-build-sha" content="{build_token}" />\n'
    html = html.replace('  <meta name="description"', build_meta + '  <meta name="description"', 1)
    index.write_text(html, encoding="utf-8")


def stage_bulk_coordinates(site: Path, build_token: str) -> None:
    """Bind the standalone converter entry and its fixed assets to this build."""
    if not re.fullmatch(r"[a-f0-9]{40}|local", build_token):
        raise ValueError("Invalid coordinate converter release token")
    home = site / "index.html"
    bulk = site / "bulk" / "index.html"
    home_markup = home.read_text(encoding="utf-8")
    bulk_markup = bulk.read_text(encoding="utf-8")
    entry = 'href="bulk/index.html"'
    if home_markup.count(entry) != 1:
        raise ValueError("Coordinate converter entry is missing or ambiguous")
    assets = (
        "bulk.css",
        "bulk.js",
        "../assets/workbook-reader.js",
        "../vendor/sheetjs-0.20.3/xlsx.full.min.js",
    )
    for asset in (*assets, "../assets/network-coordinate-worker.js"):
        if not (bulk.parent / asset).is_file():
            raise ValueError(f"Missing staged coordinate converter resource: {asset}")
    pairs = [
        ('<meta name="icm-build-sha" content="local">',
         f'<meta name="icm-build-sha" content="{build_token}">'),
    ]
    pairs.extend((f'"{asset}?v=local"', f'"{asset}?v={build_token}"') for asset in assets)
    for marker, staged in pairs:
        if bulk_markup.count(marker) != 1:
            raise ValueError(f"Coordinate converter resource marker is missing or ambiguous: {marker}")
        bulk_markup = bulk_markup.replace(marker, staged, 1)
    bulk.write_text(bulk_markup, encoding="utf-8")
    home.write_text(home_markup.replace(entry, f'href="bulk/index.html?v={build_token}"', 1), encoding="utf-8")


def copy_browser_sources(source, destination):
    """Stage browser sources without test runners or host-generated bytecode."""
    shutil.copytree(source, destination,
                    ignore=shutil.ignore_patterns("tests", "__pycache__", "*.pyc"))


def build() -> None:
    from verify_security_claims import verify_claims
    verify_claims(ROOT)
    # Non-negotiable confidentiality rule: no artifact can bypass source review.
    from verify_data_confidentiality import verify as verify_data_confidentiality
    verify_data_confidentiality(ROOT)
    from app_version import release_version
    version = release_version()
    from verify_vendor import verify_vendor
    verify_vendor(ROOT)
    if SITE.exists():
        shutil.rmtree(SITE)
    copy_browser_sources(WEB, SITE)
    shutil.copy2(ROOT / "LICENSE", SITE / "LICENSE.txt")
    from stage_icm_exports import stage_icm_exports
    toolkit_version = stage_icm_exports(ROOT, SITE / "downloads" / "icm")
    from stage_method_library import stage_method_library
    stage_method_library(ROOT, SITE / "assets" / "method-library.json")

    security_root = SITE / 'security'
    security_root.mkdir()
    for source, target in [('security/claims.json','claims.json'),('web/vendor/manifest.json','dependencies.json'),('docs/security-audit.md','security-audit.md'),('SECURITY.md','SECURITY.md')]:
        shutil.copy2(ROOT / source, security_root / target)
    claim_data = (ROOT / 'security/claims.json').read_text().replace('<', '\\u003c')
    assurance = json.loads((ROOT / "security" / "release-assurance.json").read_text(encoding="utf-8"))
    if assurance.get("schema_version") != 1 or not isinstance(assurance.get("records"), list):
        raise ValueError("Invalid release assurance schema.")
    assurance_data = json.dumps(assurance, separators=(",", ":")).replace("<", "\\u003c")
    index = SITE / 'index.html'
    security_metadata = (
        f'<script id="securityClaims" type="application/json">{claim_data}</script>\n'
        f'<script id="releaseAssurance" type="application/json">{assurance_data}</script>\n'
    )
    index.write_text(index.read_text().replace("</head>", security_metadata + "</head>"), encoding="utf-8")

    python_root = SITE / "python"
    python_root.mkdir(parents=True, exist_ok=True)
    shutil.copytree(PACKAGE, python_root / "icm_workbench", ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))

    shutil.copy2(WEB / "assets" / "runtime.release.js", SITE / "assets" / "runtime.js")
    # These source-tree bootstraps are not part of the published runtime.
    (SITE / "assets" / "app.js").unlink()
    (SITE / "assets" / "runtime.release.js").unlink()
    build_token = os.environ.get("GITHUB_SHA", "local")
    _inject_v2_assets(build_token)
    stage_bulk_coordinates(SITE, build_token)
    index = SITE / "index.html"
    html = index.read_text(encoding="utf-8").replace('id="appVersion">v1.000', f'id="appVersion">{version["app_version"]}')
    html = html.replace('  <meta name="icm-build-sha"', f'  <meta name="icm-export-toolkit-version" content="{toolkit_version}" />\n  <meta name="icm-build-sha"')
    html = html.replace('  <meta name="icm-build-sha"', f'  <meta name="hydra-bench-version" content="{version["app_version"]}" />\n  <meta name="icm-build-sha"')
    repository = os.environ.get("GITHUB_REPOSITORY", "anzarsajid91/ICM_Graphing_Tool")
    if re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", repository) and re.fullmatch(r"[a-f0-9]{40}", build_token):
        original_source = 'id="hbBuildSource" href="https://github.com/anzarsajid91/ICM_Graphing_Tool"'
        source = f'id="hbBuildSource" href="https://github.com/{repository}/tree/{build_token}"'
        html = html.replace(original_source, source, 1)
    index.write_text(html, encoding="utf-8")

    manifest = [
        path.relative_to(SRC).as_posix()
        for path in sorted(PACKAGE.rglob("*.py"))
        if "__pycache__" not in path.parts
    ]
    (python_root / "package-manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )

    (SITE / ".nojekyll").touch()
    (SITE / "build.json").write_text(
        json.dumps(
            {
                "build_schema_version": 2,
                **version,
                "commit": os.environ.get("GITHUB_SHA", "local"),
                "runtime": "worker-isolated Python kernel + canonical project registry + current engineering UX",
                "python_module_count": len(manifest),
                "ux_release": "v9-fastpath-preview",
                "architecture_version": 9,
                "execution_model": "fastpath-preview-worker + authoritative-pyodide-worker",
                "engineering_api": "icm_workbench.browser_api+advanced_api",
                "domain_registry": "icm-project-registry-v1",
                "asset_version": build_token,
                "cache_coherence": "sha-versioned-local-assets",
                "live_verification_contract": 2,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    if not manifest:
        raise RuntimeError("No Python modules were discovered for the Pages artifact")
    from stage_offline import stage_offline
    stage_offline(SITE, build_token)
    from release_integrity import write_manifest
    write_manifest(SITE)
    print(f"Built {SITE} with {len(manifest)} Python modules")


if __name__ == "__main__":
    build()
