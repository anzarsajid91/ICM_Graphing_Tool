# SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
# SPDX-License-Identifier: AGPL-3.0-only
from copy import deepcopy

import pytest

from icm_workbench.analysis.verification_revisions import compare_verification_revisions, verification_snapshot_summary


def evidence(peak, volume, timing):
    return {"peak": {"value": peak, "unit": "%", "status": "Outside tolerance"},
            "volume": {"value": volume, "unit": "%", "status": "Meets"},
            "timing": {"value": timing, "unit": "min", "status": "Meets"}}


def stamp(row, quantity="flow"):
    def source(prefix, role):
        return {"role":role,"source":{"fingerprint":row[prefix+"_sha256"],"column":row[prefix+"_column"],
                "quantity":quantity,"unit":"m³/s" if quantity=="flow" else "m","canonicalUnit":"m³/s" if quantity=="flow" else "m",
                "interpretation":{"asset":"SYNTHETIC-MONITOR","quantity":None,"unit":None}}}
    row["site_attestation"]={"kind":"same-site-and-quantity","reviewed_at":"2025-01-02T00:00:00Z",
        "basis":{"quantity":quantity,"observed":source("observed","observed"),"modelled":source("model","modelled")}}
    return row


def snapshot(checks):
    packet = {"schema": "hydra-verification-snapshot-v1", "quantity": "flow", "method": "project-event-screens-v1",
            "rainfall_basis": "survey", "label": "Synthetic reviewed snapshot", "maximum_gap_seconds": 60, "model_offset_minutes": 0,
            "criteria": {"minimum_coverage_percent": 90, "peak_offset_minutes": 10, "flow_peak_floor_m3_s": .001,
                         "flow_volume_floor_m3": 1, "flow_peak_error_percent": 10, "flow_volume_error_percent": 5},
            "rows": [{"observed_sha256": "1" * 64, "observed_column": "flow", "model_sha256": "2" * 64, "model_column": "flow",
                      "start": "2025-01-01T00:00:00", "end": "2025-01-01T00:02:00", "rainfall_provenance": "3" * 64,
                      "complete_support": True, "checks": checks,"evidence": {"status": "complete", "requested_seconds": 120,
                       "common_support_seconds": 120, "excluded_seconds": 0, "observed_peak": 2, "observed_volume_m3": 180}}]}
    stamp(packet["rows"][0])
    return packet


def test_absolute_change_preserves_signed_before_and_after_and_independent_outcomes():
    baseline = snapshot(evidence(12, -2, .5))
    new = snapshot(evidence(-9, 4, -.5))
    new["rows"][0]["model_sha256"] = "4" * 64
    stamp(new["rows"][0])
    result = compare_verification_revisions(baseline, new)["rows"][0]
    assert result["baseline_row"] == result["candidate_row"] == 0
    assert result["checks"]["peak"] == {"status": "Improved", "baseline": 12, "candidate": -9,
                                        "change_in_error_magnitude": -3, "unit": "%", "reason": None}
    assert result["checks"]["volume"]["status"] == "Deteriorated"
    assert result["checks"]["timing"]["status"] == "Unchanged"


def test_changed_basis_missing_duplicate_or_partial_baselines_are_incomparable():
    baseline = snapshot(evidence(12, -2, .5))
    for key, changed in [("observed_sha256", "4" * 64), ("rainfall_provenance", "5" * 64),
                         ("end", "2025-01-01T00:03:00"), ("complete_support", False)]:
        candidate = deepcopy(baseline)
        candidate["rows"][0][key] = changed
        checks = compare_verification_revisions(baseline, candidate)["rows"][0]["checks"]
        assert {entry["status"] for entry in checks.values()} == {"Not comparable"}
    candidate = deepcopy(baseline)
    candidate["criteria"]["peak_offset_minutes"] = 1
    assert "same project basis" in compare_verification_revisions(baseline, candidate)["rows"][0]["checks"]["timing"]["reason"]
    candidate = deepcopy(baseline)
    candidate["rows"][0]["evidence"]["observed_peak"] = 2.5
    assert "observed peak" in compare_verification_revisions(baseline, candidate)["rows"][0]["checks"]["peak"]["reason"]
    candidate = deepcopy(baseline)
    candidate["rows"][0]["evidence"]["common_support_seconds"] = 60
    assert "complete event" in compare_verification_revisions(baseline, candidate)["rows"][0]["checks"]["peak"]["reason"]
    candidate = deepcopy(baseline)
    baseline["rows"].append(deepcopy(baseline["rows"][0]))
    assert "More than one baseline" in compare_verification_revisions(baseline, candidate)["rows"][0]["checks"]["timing"]["reason"]


def test_withheld_or_unit_mismatch_do_not_obscure_comparable_metrics():
    candidate = snapshot(evidence(6, 1, 0))
    baseline = snapshot(evidence(10, 0, 1))
    candidate["rows"][0]["checks"]["timing"]["status"] = "Withheld"
    candidate["rows"][0]["checks"]["volume"]["unit"] = "m³"
    decisions = compare_verification_revisions(baseline, candidate)["rows"][0]["checks"]
    assert decisions["peak"]["status"] == "Improved"
    assert decisions["volume"]["status"] == decisions["timing"]["status"] == "Not comparable"
    candidate["rows"][0]["start"] += "Z"
    with pytest.raises(ValueError, match="project-clock period"):
        compare_verification_revisions(baseline, candidate)

def test_legacy_snapshot_import_and_raw_values_not_comparable():
    baseline = snapshot(evidence(12, -2, .5))
    candidate = snapshot(evidence(-9, 4, -.5))
    baseline["rows"][0].pop("site_attestation")
    summary=verification_snapshot_summary(baseline)
    assert summary["review_qualification"]=="draft" and summary["unreviewed_comparisons"]==1
    assert verification_snapshot_summary(candidate)["review_qualification"]=="reviewed"
    row=compare_verification_revisions(baseline,candidate)["rows"][0]["checks"]["peak"]
    assert row["status"]=="Not comparable" and row["baseline"]==12 and row["candidate"]==-9
    assert row["baseline_unit"]==row["candidate_unit"]=="%" and row["change_in_error_magnitude"] is None


@pytest.mark.parametrize("field,value", [("fingerprint","9"*64),("quantity","depth"),("column","wrong channel"),("canonicalUnit","mm"),("unit","unknown")])
def test_mismatched_site_source_review_is_not_comparable(field,value):
    baseline=snapshot(evidence(12,-2,.5));candidate=snapshot(evidence(-9,4,-.5))
    candidate["rows"][0]["site_attestation"]["basis"]["modelled"]["source"][field]=value
    result=compare_verification_revisions(baseline,candidate)["rows"][0]["checks"]["peak"]
    assert result["status"]=="Not comparable" and result["candidate"]==-9


def test_future_and_changed_measured_site_review_not_comparable():
    baseline=snapshot(evidence(12,-2,.5));candidate=snapshot(evidence(-9,4,-.5))
    candidate["rows"][0]["site_attestation"]["reviewed_at"]="2099-01-01T00:00:00Z"
    assert compare_verification_revisions(baseline,candidate)["rows"][0]["checks"]["peak"]["status"]=="Not comparable"
    stamp(candidate["rows"][0])
    candidate["rows"][0]["site_attestation"]["basis"]["observed"]["source"]["interpretation"]["asset"]="OTHER-SYNTHETIC-MONITOR"
    assert "observed source interpretation" in compare_verification_revisions(baseline,candidate)["rows"][0]["checks"]["peak"]["reason"]


def test_incompatible_check_units_preserve_individual_raw_values():
    baseline=snapshot(evidence(12,-2,.5));candidate=snapshot(evidence(-9,4,-.5))
    candidate["rows"][0]["checks"]["peak"]["unit"]="m"
    check=compare_verification_revisions(baseline,candidate)["rows"][0]["checks"]["peak"]
    assert check["status"]=="Not comparable"
    assert (check["baseline"],check["candidate"],check["baseline_unit"],check["candidate_unit"],check["change_in_error_magnitude"])==(12,-9,"%","m",None)
