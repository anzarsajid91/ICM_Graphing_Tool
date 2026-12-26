from datetime import datetime
import pandas as pd
import pytest
from icm_workbench.analysis.spills import (
    spill_assessment,
    monthly_spill_durations,
    apply_12_24_counting,
    yearly_spill_summary,
)
from icm_workbench.domain import ExclusionPeriod


def test_exclusion_splits_physical_spill_and_removes_duration():
    ts=pd.date_range("2026-01-01 00:00",periods=11,freq="min");df=pd.DataFrame({"timestamp":ts,"level":[0,0,2,2,2,2,2,2,2,0,0]});exc=ExclusionPeriod(datetime(2026,1,1,0,4),datetime(2026,1,1,0,6),"EDM data invalid");result=spill_assessment(df,"level",1.0,max_gap_seconds=120,exclusions=[exc]);assert len(result["events"])==2;assert result["excluded_seconds"]==pytest.approx(120.0);assert result["total_spill_duration_hours"]<7/60;assert result["exclusion_audit"][0]["reason"]=="EDM data invalid"


def test_missing_gap_makes_count_status_partial_not_zero_certainty():
    df=pd.DataFrame({"timestamp":pd.to_datetime(["2026-01-01 00:00","2026-01-01 00:01","2026-01-01 00:10"]),"level":[0,2,0]});result=spill_assessment(df,"level",1.0,max_gap_seconds=120);assert result["count_status"]=="partial/unknown-gap";assert result["unknown_seconds"]>0


def test_month_boundary_duration_is_split():
    out=monthly_spill_durations([{"start":pd.Timestamp("2026-01-31 23:30"),"end":pd.Timestamp("2026-02-01 00:30")}]);assert out[(out.year==2026)&(out.month==1)].duration_hours.iloc[0]==pytest.approx(0.5);assert out[(out.year==2026)&(out.month==2)].duration_hours.iloc[0]==pytest.approx(0.5)


def test_repeat_discharges_inside_count_window_keep_physical_events():
    events=[{"start":pd.Timestamp("2026-01-01 00:00"),"end":pd.Timestamp("2026-01-01 01:00")},{"start":pd.Timestamp("2026-01-01 02:00"),"end":pd.Timestamp("2026-01-01 03:00")}];counting=apply_12_24_counting(events);assert len(counting)==2;assert counting.duration_min.sum()==120


def test_screening_sums_later_zero_increment_discharge_volume():
    from icm_workbench.analysis.screening import spill_block_volumes
    events=[{"start":pd.Timestamp("2026-01-01 00:00"),"end":pd.Timestamp("2026-01-01 01:00")},{"start":pd.Timestamp("2026-01-01 02:00"),"end":pd.Timestamp("2026-01-01 03:00")}];flow=pd.DataFrame({"timestamp":pd.date_range("2026-01-01 00:00","2026-01-01 03:00",freq="h"),"q":[1.0,1.0,1.0,1.0]});blocks=spill_block_volumes(events,flow,"q",max_gap_seconds=3700);assert len(blocks)==1;assert blocks.iloc[0].physical_discharges==2;assert blocks.iloc[0].volume_m3==pytest.approx(7200.0)


def test_vectorised_detector_interpolates_crossings_at_half_interval():
    df=pd.DataFrame({"timestamp":pd.to_datetime(["2026-01-01 00:00","2026-01-01 00:10","2026-01-01 00:20"]),"level":[0.0,2.0,0.0]})
    result=spill_assessment(df,"level",1.0,max_gap_seconds=900)
    assert len(result["events"])==1
    event=result["events"][0]
    assert pd.Timestamp(event["start"])==pd.Timestamp("2026-01-01 00:05")
    assert pd.Timestamp(event["end"])==pd.Timestamp("2026-01-01 00:15")
    assert result["total_spill_duration_hours"]==pytest.approx(1/6)
    assert result["method"]=="instantaneous-linear-threshold-v2-vectorised"


def test_yearly_summary_includes_zero_spill_years():
    counts=pd.DataFrame([{"year":2024,"month":2,"spill_count":3},{"year":2026,"month":1,"spill_count":1}])
    durations=pd.DataFrame([{"year":2024,"month":2,"duration_hours":5.5},{"year":2026,"month":1,"duration_hours":2.0}])
    out=yearly_spill_summary(counts,durations,pd.Timestamp("2024-01-01"),pd.Timestamp("2026-12-31"))
    assert list(out.year)==[2024,2025,2026]
    assert list(out.spill_count)==[3,0,1]
    assert list(out.duration_hours)==pytest.approx([5.5,0.0,2.0])


def test_large_vectorised_series_preserves_event_counting_semantics():
    # Large enough to guard against accidentally reintroducing per-row DataFrame.iloc
    # logic without making CI depend on a strict wall-clock performance threshold.
    n=200_000
    ts=pd.date_range("2026-01-01",periods=n,freq="min")
    values=pd.Series(0.0,index=range(n))
    values.iloc[10_000:10_061]=2.0
    values.iloc[100_000:100_031]=2.0
    result=spill_assessment(pd.DataFrame({"timestamp":ts,"level":values}),"level",1.0,max_gap_seconds=120)
    assert len(result["events"])==2
    assert result["total_spill_count"]==2
    assert result["count_status"]=="definitive"


def test_monthly_summary_keeps_zero_unknown_and_boundary_duration_distinct():
    ts = pd.date_range('2026-01-31 23:00', '2026-02-01 01:00', freq='15min')
    frame = pd.DataFrame({'timestamp': ts, 'level': 2.0})
    result = spill_assessment(frame, 'level', 1, max_gap_seconds=900,
                              start='2026-01-01', end='2026-03-01')
    rows = result['monthly_summary']
    assert list(rows.month) == [1, 2]
    assert list(rows.duration_hours) == pytest.approx([1, 1])
    assert rows.duration_hours.sum() == pytest.approx(result['total_spill_duration_hours'])
    assert rows.spill_count.sum() == result['total_spill_count']
    assert list(rows.valid_hours) == pytest.approx([1, 1])
    assert all(rows.unknown_hours > 0)
    assert all(rows.count_status == 'partial/unknown-gap')


def test_monthly_summary_includes_dry_and_unavailable_months():
    frame = pd.DataFrame({'timestamp': pd.date_range('2026-01-01', '2026-02-01', freq='h'), 'level': 0.0})
    result = spill_assessment(frame, 'level', 1, max_gap_seconds=3600, end='2026-03-01')
    jan, feb = result['monthly_summary'].to_dict('records')
    assert jan['spill_count'] == 0 and jan['duration_hours'] == 0
    assert jan['count_status'] == 'definitive'
    assert pd.isna(feb['spill_count']) and pd.isna(feb['duration_hours'])
    assert feb['count_status'] == 'unavailable'
    assert feb['unknown_hours'] == 28*24


def test_spill_recorded_samples_separate_from_interval_support():
    # Duplicate timestamps use the same last-record semantics as the spill
    # kernel. Count the recorded samples before masking, inclusive both ends;
    # excluded, nonfinite and boundary records are not valid interval hours.
    t=pd.to_datetime(["2026-01-01 00:00","2026-01-01 00:15","2026-01-01 00:15","2026-01-01 00:30","2026-01-01 00:45","2026-01-01 01:00"])
    df=pd.DataFrame({"timestamp":t,"level":[0,0,2,float("nan"),2,0]})
    exc=ExclusionPeriod(datetime(2026,1,1,0,0),datetime(2026,1,1,0,15),"masked")
    result=spill_assessment(df,"level",1,start=t[0],end=t[-1],max_gap_seconds=900,exclusions=[exc])
    assert result["recorded_sample_count"]==5
    assert result["finite_sample_count"]==4
    assert result["recorded_sample_basis"]=="distinct recorded timestamps, inclusive applied bounds, before exclusions"
    assert result["valid_seconds"]==pytest.approx(900)
    assert result["unknown_seconds"]==pytest.approx(1800)
    assert result["excluded_seconds"]==pytest.approx(900)
    assert result["count_status"]=="partial/unknown-gap"
