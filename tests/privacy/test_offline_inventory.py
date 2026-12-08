import hashlib
import json
import sys
from pathlib import Path
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from stage_offline import stage_offline


class OfflineInventoryTests(unittest.TestCase):
    def test_size_disclosure_matches_cached_resource_set(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory)
            index = site / "index.html"
            index.write_text('<span id="hbOfflineSize">37 MB</span>', encoding="utf-8")
            worker = site / "offline-worker.js"
            worker.write_text("const release = /* HYDRA_RELEASE */ null;", encoding="utf-8")
            (site / "fixed-resource.bin").write_bytes(b"x" * 1_000_001)
            (site / ".nojekyll").touch()

            stage_offline(site, "local")

            self.assertIn('id="hbOfflineSize">2 MB', index.read_text(encoding="utf-8"))
            manifest = json.loads(worker.read_text(encoding="utf-8").split(" = ", 1)[1].rstrip(";"))
            self.assertEqual(set(manifest["files"]), {"index.html", "fixed-resource.bin"})
            self.assertEqual(manifest["files"]["index.html"], hashlib.sha256(index.read_bytes()).hexdigest())

    def test_staging_fails_if_size_disclosure_missing(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory)
            (site / "index.html").write_text("<p>Missing size disclosure</p>", encoding="utf-8")
            (site / "offline-worker.js").write_text("const release = /* HYDRA_RELEASE */ null;", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "size marker"):
                stage_offline(site, "local")
