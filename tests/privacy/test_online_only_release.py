"""Keep the standard Pages release online-only without losing local tools."""
import tempfile
import unittest
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import build_pages

class OnlineOnlyReleaseTests(unittest.TestCase):
    def test_staged_shell_has_no_offline_app_and_retains_local_converter(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory) / 'site'
            build_pages.copy_browser_sources(ROOT / 'web', site)
            self.assertFalse((site / 'offline-worker.js').exists(),
                             'Pages must not ship the offline app worker')
            self.assertFalse((site / 'assets/offline-controls.js').exists())
            html = (site / 'index.html').read_text(encoding='utf-8')
            self.assertNotIn('hbOfflineAccess', html)
            self.assertNotIn('Prepare offline copy', html)
            builder = (ROOT / 'scripts/build_pages.py').read_text(encoding='utf-8')
            self.assertNotIn('stage_offline', builder)
            self.assertNotIn('offline-controls.js', builder)
            build_pages.stage_bulk_coordinates(site, 'a' * 40)
            self.assertIn('bulk/index.html?v=' + 'a' * 40,
                          (site / 'index.html').read_text(encoding='utf-8'))
            self.assertTrue((site / 'assets/network-coordinate-worker.js').is_file())
