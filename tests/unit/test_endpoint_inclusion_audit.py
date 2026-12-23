"""Keep point-sample inclusion separate from interval/calendar allocation.

These known answers use synthetic fixed model-clock timestamps, not local
wall-clock conversion nor a new engineering policy.
"""
import json
import math

import pandas as pd
import pytest

from icm_workbench.analysis.alignment import pair_series, time_coverage
from icm_workbench.analysis.spills import spill_assessment
from icm_workbench.analysis.network_spills import schematic_spill_assessment
from icm_workbench.analysis.survey_context import survey_volume_balance
from icm_workbench.browser_api import series_data, _model_clock_timestamp


def test_native_sample_bounds_and_gap_support(tmp_path):
    path = tmp_path / "endpoint.csv"
    path.write_text(
        "Timestamp,Depth (m),Hydra Bench fixed model clock\n"
        "2026-03-29T00:00:00,1,synthetic-clock\n"
        "2026-03-29T01:30:00,9,synthetic-clock\n"
        "2026-03-29T01:45:00,2,synthetic-clock\n"
        "2026-03-29T02:00:00,8,synthetic-clock\n"
    )

    def get(start, end, exclusive=False):
        return json.loads(series_data(
            str(path), column="Depth (m)", start=start, end=end,
            end_exclusive=exclusive, max_gap_seconds=900.0,
        ))["statistics"]

    inclusive = get("2026-03-29T01:30:00", "2026-03-29T02:00:00")
    assert inclusive["valid_count"] == 3
    assert inclusive["maximum"] == 9
    assert inclusive["mean"] == pytest.approx(19 / 3)
    assert inclusive["valid_support_seconds"] == 1800

    left = get("2026-03-29T01:30:00", "2026-03-29T01:45:00", True)
    right = get("2026-03-29T01:45:00", "2026-03-29T02:00:00", True)
    assert (left["valid_count"], right["valid_count"]) == (1, 1)
    assert (left["maximum"], right["maximum"]) == (9, 2)
    assert left["valid_support_seconds"] + right["valid_support_seconds"] == 1800

    single = get("2026-03-29T02:00:00", "2026-03-29T02:00:00")
    assert single["valid_count"] == 1
    assert single["maximum"] == 8
    assert single["valid_support_seconds"] == 0
    assert single["coverage_fraction"] is None

    gap = get("2026-03-29T00:00:00", "2026-03-29T01:30:00")
    assert gap["valid_count"] == 2
    assert gap["maximum"] == 9
    assert gap["valid_support_seconds"] == 0

    # DST is not silently converted or shifted by the native model-clock path.
    assert _model_clock_timestamp("2026-03-29T01:30:00") == pd.Timestamp("2026-03-29T01:30:00")
    with pytest.raises(ValueError, match="Timezone-aware bounds"):
        _model_clock_timestamp("2026-03-29T01:30:00+01:00")


def test_verification_pairs_both_recorded_bounds_and_does_not_invent_coverage():
    obs = pd.DataFrame({"timestamp": pd.date_range("2026-01-01", periods=3, freq="15min"),
                        "depth": [5.0, 0.2, 9.0]})
    model = obs.copy()
    model["depth"] += [0.1, 0.2, 0.3]
    start, end = obs.timestamp.iloc[0], obs.timestamp.iloc[-1]
    pair = pair_series(obs, model, "depth", "depth", start=start, end=end)
    assert pair.timestamp.tolist() == obs.timestamp.tolist()
    assert math.sqrt(((pair.obs - pair.sim) ** 2).mean()) == pytest.approx(math.sqrt(.14 / 3))
    assert time_coverage(obs, "depth", start, end)["valid_seconds"] == 1800


def test_cross_year_spill_counts_and_duration_are_disjoint():
    frame = pd.DataFrame({"timestamp": pd.to_datetime([
        "2025-12-31 23:45", "2026-01-01 00:00", "2026-01-01 00:15"]),
        "depth": [1.0, 1.0, 1.0]})
    rows = spill_assessment(frame, "depth", .5)["yearly_summary"].to_dict("records")
    assert [(r["year"],r["spill_count"],r["duration_hours"]) for r in rows] == [
        (2025, 1, .25), (2026, 0, .25)]
    assert sum(r["valid_hours"] for r in rows) == .5


def test_survey_week_boundary_retained_period_volume_no_duplicate():
    def frame(q):
        return pd.DataFrame({"timestamp": pd.to_datetime([
            "2026-01-11 23:45", "2026-01-12 00:00", "2026-01-12 00:15"]),
            "flow": [q] * 3})
    associations = [{"monitor":"D","upstream":["U1","U2"]},
                    {"monitor":"U1","upstream":[]},{"monitor":"U2","upstream":[]}]
    rows = survey_volume_balance({"D":frame(.2),"U1":frame(.1),"U2":frame(.1)},associations)["rows"]
    assert len(rows) == 2
    assert [r["common_valid_seconds"] for r in rows] == [900, 900]
    assert [r["downstream_volume_m3"] for r in rows] == [180, 180]
    assert [r["upstream_sum_m3"] for r in rows] == [180,180]
    assert sum(r["downstream_volume_m3"] for r in rows) == 360
    # The legacy half-open sample-only comparator is unavailable in this
    # synthetic single-native-sample weekly slice. The formal retained-period
    # interval evidence is complete and explicitly scoped, not whole-week coverage.
    assert all(r["legacy_fsat_status"] == "NA" for r in rows)
    assert all(r["decision_basis"] == "complete-approved-retained-period" for r in rows)


def test_network_annual_raw_extrema_exclude_next_year_but_include_partial_source_end():
    frame = pd.DataFrame({"timestamp": pd.to_datetime([
        "2025-12-31 23:45", "2026-01-01 00:00", "2026-01-01 00:15",
        "2026-01-01 00:30", "2026-12-31 23:45", "2027-01-01 00:00"]),
        "depth": [0, .1, .2, 1.4, .3, 99.]})
    complete = schematic_spill_assessment(frame, "depth", .5, years=[2026])["rows"][0]
    assert complete["value_min"] == pytest.approx(.1)
    assert complete["value_max"] == pytest.approx(1.4)
    assert complete["valid_hours"] == pytest.approx(.75)
    # A partial source window ends at its recorded final native sample.
    partial = schematic_spill_assessment(frame.iloc[:4], "depth", .5, years=[2026])["rows"][0]
    assert partial["partial_year"]
    assert partial["value_max"] == pytest.approx(1.4)
    assert partial["valid_hours"] == pytest.approx(.5)
