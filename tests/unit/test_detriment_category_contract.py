"""Synthetic category/provenance regression for HB-U11, exact release baseline."""
import json
import tempfile
import unittest
from pathlib import Path

from icm_workbench.detriment_api import detriment_result, detriment_scenario_batch


class DetrimentCategoryContract(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def report(self, name, header, value, report_kind, value_column):
        path = self.root / name
        path.write_text(f"ID,{header}\nSYNTHETIC-MH,{value}\n", encoding="utf-8")
        return {
            "path": str(path),
            "name": name,
            "report_kind": report_kind,
            "mapping": {"asset_id": "ID", "value": value_column},
            "unit": "m³",
            "flood_measure": "flood_volume",
            "scope": "Synthetic common basis",
        }

    def compare(self, a, b):
        criteria = {"scope_confirmed": True, "threshold": 0}
        return json.loads(detriment_result("flooding", json.dumps(a), json.dumps(b), json.dumps(criteria)))

    def recognized_level(self, declared_kind="level"):
        return [
            self.report("level-A.csv", "Max level", "99", declared_kind, "Max level"),
            self.report("level-B.csv", "Max level", "100", declared_kind, "Max level"),
        ]

    def test_detected_level_without_unit_cannot_be_flood_volume(self):
        a, b = self.recognized_level()
        with self.assertRaises(ValueError):
            self.compare(a, b)

    def test_generic_label_cannot_override_recognized_level_heading(self):
        a, b = self.recognized_level("generic")
        with self.assertRaises(ValueError):
            self.compare(a, b)

    def test_recognized_wrong_category_batch_cannot_publish_result(self):
        baseline = self.report("flood.csv", "Flood volume (m³)", "2", "flooding", "Flood volume (m³)")
        _, wrong = self.recognized_level()
        candidates = [{"label": "Invalid level", "report": wrong}]
        outcome = json.loads(detriment_scenario_batch(
            "flooding", json.dumps(baseline), json.dumps(candidates),
            json.dumps({"scope_confirmed": True, "threshold": 0}),
        ))
        row = outcome["scenarios"][0]
        self.assertIsNone(row["result"])
        self.assertTrue(row["unavailable"])

    def test_recognized_level_cannot_be_reinterpreted_using_unknown_column(self):
        a = self.report("level-custom-A.csv", "Max level,Other result", "99,2", "generic", "Other result")
        b = self.report("level-custom-B.csv", "Max level,Other result", "100,8", "generic", "Other result")
        with self.assertRaises(ValueError):
            self.compare(a, b)

    def test_mixed_noncritical_report_preserves_matching_volume(self):
        a = self.report("mixed-A.csv", "Max level,Flood volume (m³)", "99,2", "level", "Flood volume (m³)")
        b = self.report("mixed-B.csv", "Max level,Flood volume (m³)", "100,8", "level", "Flood volume (m³)")
        self.assertEqual(self.compare(a, b)["rows"][0]["delta"], 6)

    def test_mixed_noncritical_report_cannot_select_level_as_volume(self):
        a = self.report("mixed-A.csv", "Max level,Flood volume (m³)", "99,2", "generic", "Max level")
        b = self.report("mixed-B.csv", "Max level,Flood volume (m³)", "100,8", "generic", "Max level")
        with self.assertRaises(ValueError):
            self.compare(a, b)

    def test_genuinely_generic_volume_mapping_preserves_reviewed_workflow(self):
        a = self.report("generic-A.csv", "Custom measurement", "2", "generic", "Custom measurement")
        b = self.report("generic-B.csv", "Custom measurement", "8", "generic", "Custom measurement")
        row = self.compare(a, b)["rows"][0]
        self.assertEqual((row["a"], row["b"], row["delta"], row["unit"], row["status"]),
                         (2, 8, 6, "m³", "detriment"))

    def test_valid_flood_report_preserves_exact_known_answer(self):
        a = self.report("flood-A.csv", "Flood volume (m³)", "2", "flooding", "Flood volume (m³)")
        b = self.report("flood-B.csv", "Flood volume (m³)", "8", "flooding", "Flood volume (m³)")
        row = self.compare(a, b)["rows"][0]
        self.assertEqual((row["a"], row["b"], row["delta"], row["unit"], row["status"]),
                         (2, 8, 6, "m³", "detriment"))


if __name__ == "__main__":
    unittest.main()
