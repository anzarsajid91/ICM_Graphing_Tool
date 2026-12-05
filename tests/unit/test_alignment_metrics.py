import pytest
import pandas as pd
from icm_workbench.analysis.alignment import pair_series
from icm_workbench.analysis.metrics import calibration_metrics

def test_alignment_does_not_bridge_long_gap():
    obs=pd.DataFrame({"timestamp":pd.to_datetime(["2026-01-01 00:00","2026-01-01 00:05","2026-01-01 00:10"]),"o":[0,5,10]});mod=pd.DataFrame({"timestamp":pd.to_datetime(["2026-01-01 00:00","2026-01-01 00:10"]),"m":[0,10]});paired=pair_series(obs,mod,"o","m",max_gap_seconds=300);assert list(paired.timestamp)==[pd.Timestamp("2026-01-01 00:00"),pd.Timestamp("2026-01-01 00:10")]

def test_constant_observation_has_undefined_nse_not_perfect_score():
    paired=pd.DataFrame({"timestamp":pd.date_range("2026-01-01",periods=3,freq="min"),"obs":[1,1,1],"sim":[1,1,1]});result=calibration_metrics(paired);assert result["nse"] is None;assert result["correlation"] is None


def test_calibration_metrics_reports_explicit_linear_regression():
    import pandas as pd
    from icm_workbench.analysis.metrics import calibration_metrics
    paired=pd.DataFrame({"obs":[1.0,2.0,3.0,4.0],"sim":[3.0,5.0,7.0,9.0]})
    m=calibration_metrics(paired)
    assert m["regression_slope"] == pytest.approx(2.0)
    assert m["regression_intercept"] == pytest.approx(1.0)
    assert m["regression_r2"] == pytest.approx(1.0)
    assert m["correlation"] == pytest.approx(1.0)
    assert m["r2_correlation"] == pytest.approx(1.0)


@pytest.mark.parametrize("constant_source", ["obs", "sim"])
def test_repeated_decimal_depth_has_no_false_variance(constant_source):
    varying_source = "sim" if constant_source == "obs" else "obs"
    metrics = calibration_metrics(pd.DataFrame({
        constant_source: [0.1] * 6,
        varying_source: [0.0, 0.2, 0.3, 0.4, 0.5, 0.6],
    }))

    assert metrics["pairs"] == 6
    assert metrics["rmse"] == pytest.approx((0.56 / 6) ** 0.5)
    for statistic in ("correlation", "r2_correlation", "regression_r2", "kge_2009"):
        assert metrics[statistic] is None
    if constant_source == "obs":
        for statistic in ("regression_slope", "regression_intercept", "nse"):
            assert metrics[statistic] is None
    else:
        assert metrics["regression_slope"] == pytest.approx(0)
        assert metrics["regression_intercept"] == pytest.approx(0.1)
        assert metrics["nse"] is not None
