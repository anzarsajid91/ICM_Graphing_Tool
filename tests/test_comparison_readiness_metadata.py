"""CSV fixture checks for the declared comparison basis."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from icm_workbench.parsers.csv import _detect_time_basis, parse_tabular_csv


def parse_csv(text):
    with TemporaryDirectory() as directory:
        path = Path(directory) / "monitor.csv"
        path.write_text(text, encoding="utf-8")
        return parse_tabular_csv(path)


class ComparisonReadinessMetadataTests(unittest.TestCase):
    def test_explicit_zone_spellings_do_not_become_naive_model_clock(self):
        for suffix in ("z", "+01", "-0100", "+01:00", " UTC", " GMT", " BST", " Europe/London"):
            with self.subTest(suffix=suffix):
                self.assertEqual(_detect_time_basis(["2026-10-25 01:10:00" + suffix]),
                                 "timezone-aware/unresolved")
        for timestamp in ("2026-10-25", "2026-10-25 01:10:00", "25/10/2026 01:10 PM"):
            with self.subTest(timestamp=timestamp):
                self.assertEqual(_detect_time_basis([timestamp]), "model clock/unspecified")

    def test_explicit_metadata_is_not_a_data_series(self):
        parsed = parse_csv(
            "Timestamp,Level (m),Depth (mm),Hydra Bench fixed model clock,Hydra Bench vertical datum\n"
            "2026-01-01 00:00,12.3,150,001,Project datum 7\n"
            "2026-01-01 00:10,12.5,160,001,Project datum 7\n"
        )
        self.assertEqual(parsed.metadata["project_clock"], "001")
        self.assertEqual(parsed.metadata["vertical_datum"], "Project datum 7")
        self.assertEqual(parsed.metadata["series_metadata"]["Level (m)"]["vertical_datum"], "Project datum 7")
        self.assertNotIn("vertical_datum", parsed.metadata["series_metadata"]["Depth (mm)"])
        self.assertEqual(parsed.metadata["columns"], ["Level (m)", "Depth (mm)"])
        self.assertAlmostEqual(parsed.frame["Depth (mm)"].iloc[0], 0.15)

    def test_inconsistent_file_declarations_need_review(self):
        parsed = parse_csv(
            "Timestamp,Level (m),Hydra Bench fixed model clock,Hydra Bench vertical datum\n"
            "2026-01-01 00:00,12.3,Clock A,AOD\n"
            "2026-01-01 00:10,12.5,Clock B,NAVD88\n"
        )
        self.assertTrue(parsed.metadata["timestamp_ambiguous"])
        self.assertTrue(parsed.metadata["vertical_datum_conflict"])
        self.assertNotIn("project_clock", parsed.metadata)
        self.assertNotIn("vertical_datum", parsed.metadata)
        self.assertTrue(parsed.metadata["series_metadata"]["Level (m)"]["vertical_datum_conflict"])

    def test_aod_header_retains_evidence_and_conflict(self):
        parsed = parse_csv(
            "Timestamp,Level (m AOD),Hydra Bench vertical datum\n"
            "2026-01-01 00:00,12.3,NAVD88\n"
            "2026-01-01 00:10,12.5,NAVD88\n"
        )
        level = parsed.metadata["series_metadata"]["Level (m AOD)"]
        self.assertEqual(level["vertical_datum"], "AOD")
        self.assertTrue(level["vertical_datum_conflict"])

    def test_generic_above_datum_does_not_name_a_datum(self):
        parsed = parse_csv(
            "Timestamp,Level (m AD)\n"
            "2026-01-01 00:00,12.3\n"
            "2026-01-01 00:10,12.5\n"
        )
        level = parsed.metadata["series_metadata"]["Level (m AD)"]
        self.assertEqual(level["canonical_unit"], "m")
        self.assertNotIn("vertical_datum", level)

    def test_named_clock_does_not_reconcile_offsets_or_duplicate_instants(self):
        parsed = parse_csv(
            "Timestamp,Depth (m),Hydra Bench fixed model clock\n"
            "2026-10-25T01:30:00+01:00,0.20,Project fixed clock\n"
            "2026-10-25T00:30:00Z,0.25,Project fixed clock\n"
            "2026-10-25T01:30:00+00:00,0.30,Project fixed clock\n"
        )
        self.assertEqual(parsed.metadata["project_clock"], "Project fixed clock")
        self.assertTrue(parsed.metadata["time_resolution_required"])
        self.assertEqual(parsed.audit["duplicate_timestamps"], 1)
