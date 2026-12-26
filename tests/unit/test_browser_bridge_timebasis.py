from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
if str(WEB) not in sys.path:
    sys.path.insert(0, str(WEB))

import python_bridge  # noqa: E402


def test_timezone_stamped_exclusion_requires_explicit_conversion():
    with pytest.raises(ValueError, match="Timezone-aware bounds"):
        python_bridge._exclusions(
            json.dumps(
                [{"start": "2026-01-01T00:08:00Z",
                  "end": "2026-01-01T00:10:00Z",
                  "reason": "EDM quality exclusion"}]
            )
        )

def test_analysis_bound_with_offset_requires_explicit_conversion():
    with pytest.raises(ValueError, match="Timezone-aware bounds"):
        python_bridge._model_clock_timestamp("2026-06-14T13:45:00+05:30")


def _install_series(path="/tmp/adaptive.csv"):
    python_bridge.clear_cache()
    ts = pd.date_range("2026-01-01", periods=1000, freq="min")
    values = [0.0] * 1000
    values[500] = 100.0
    values[650] = None
    python_bridge._CACHE[path] = SimpleNamespace(
        frame=pd.DataFrame({"timestamp": ts, "level": values})
    )
    return path


def test_series_data_visible_window_returns_native_timestep_when_below_cap():
    path = _install_series()
    payload = json.loads(
        python_bridge.series_data(
            path,
            "level",
            max_points=5000,
            start="2026-01-01T03:20:00",
            end="2026-01-01T03:30:00",
        )
    )
    assert payload["raw_count"] == 11
    assert payload["display_count"] == 11
    assert payload["native_resolution"] is True
    assert payload["timestamp"][0].startswith("2026-01-01T03:20:00")
    assert payload["timestamp"][-1].startswith("2026-01-01T03:30:00")


def test_display_downsampling_preserves_short_peak_and_missing_gap():
    path = _install_series()
    payload = json.loads(python_bridge.series_data(path, "level", max_points=80))
    assert payload["raw_count"] == 1000
    assert payload["display_count"] <= 80
    assert 100.0 in payload["value"]
    assert None in payload["value"]
    assert payload["native_resolution"] is False


def test_native_export_pages_preserve_full_cohort_without_display_samples():
    python_bridge.clear_cache()
    path = '/tmp/native-export-synthetic.csv'
    n = 32003
    ts = pd.date_range('2026-01-01', periods=n, freq='min')
    values = [float(i % 10) for i in range(n)]
    values[10] = None
    values[123] = -1.25
    values[-1] = 999.125
    frame = pd.DataFrame({'timestamp': ts, 'depth': values})
    # A duplicate retains the last recorded native value.
    frame = pd.concat([frame, pd.DataFrame({'timestamp':[ts[5]], 'depth':[4.125]})],ignore_index=True)
    python_bridge._CACHE[path] = SimpleNamespace(frame=frame, metadata={'model_clock':'model clock','quantity':'depth','canonical_unit':'m'})
    exc = [{'start':ts[9].isoformat(),'end':ts[12].isoformat(),'reason':'quality exception','id':'EX1'}]
    opts = dict(path=path,column='depth',start=ts[0].isoformat(),end=ts[-1].isoformat(),exclusions_json=json.dumps(exc))
    metadata = json.loads(python_bridge.series_export_page(**opts,limit=0))
    assert metadata['count'] == n and metadata['rows'] == []
    assert metadata['canonical_unit'] == 'm' and metadata['quantity'] == 'depth'
    rows = []
    offset = 0
    while offset is not None:
        packet = json.loads(python_bridge.series_export_page(**opts,offset=offset,limit=4096))
        assert packet['count'] == n
        assert len(packet['rows']) <= 4096
        rows.extend(packet['rows'])
        offset = packet['next_offset']
    assert len(rows) == n
    assert [r['source_index'] for r in rows] == list(range(n))
    assert rows[0]['timestamp'] == ts[0].isoformat()
    assert rows[-1]['timestamp'] == ts[-1].isoformat() and rows[-1]['value'] == 999.125
    assert rows[5]['value'] == 4.125
    assert rows[123]['value'] == -1.25
    assert rows[10]['value'] is None and rows[10]['missing'] and rows[10]['excluded']
    assert rows[9]['exclusion_reasons'] == ['quality exception']
    assert not rows[12]['excluded']
    assert rows[0]['value'] == 0 and not rows[0]['missing']
    assert not any(r['timestamp'] is None for r in rows)
    with pytest.raises(ValueError,match='column'):
        python_bridge.series_export_page(path,'not-a-column')
    with pytest.raises(ValueError,match='limit'):
        python_bridge.series_export_page(path,'depth',limit=5001)
    with pytest.raises(ValueError,match='offset'):
        python_bridge.series_export_page(path,'depth',offset=n+1)
    with pytest.raises(ValueError,match='Timezone-aware'):
        python_bridge.series_export_page(path,'depth',start='2026-01-01T00:00:00Z')


def test_real_csv_duplicate_policy_preserves_last_input_record_across_methods(tmp_path):
    from icm_workbench.analysis.integration import integrate_series
    python_bridge.clear_cache()
    t = pd.date_range('2026-01-01', periods=32003, freq='min')
    observed = pd.DataFrame({"Timestamp":t,"Depth (m)":0.0,"Flow (m3/s)":0.0})
    model = observed.copy()
    model.loc[5, ["Depth (m)","Flow (m3/s)"]] = 2.0
    observed = pd.concat([observed, model.iloc[[5]]], ignore_index=True)
    observed_path, model_path = tmp_path/'duplicate.csv', tmp_path/'reference.csv'
    observed.to_csv(observed_path,index=False)
    model.to_csv(model_path,index=False)
    parsed = json.loads(python_bridge.parse_source(str(observed_path)))
    depth, flow = parsed["columns"]
    parsed_model = json.loads(python_bridge.parse_source(str(model_path)))
    model_depth = parsed_model["columns"][0]
    assert parsed['audit']['duplicate_timestamps'] == 1
    start,end=t[0].isoformat(),t[10].isoformat()
    source=python_bridge._load(str(observed_path)).frame
    same_time=source.loc[source.timestamp==t[5],depth].tolist()
    assert same_time==[0.0,2.0]
    graph=json.loads(python_bridge.series_data(str(observed_path),depth,start=start,end=end,max_gap_seconds=60))
    assert graph['statistics']['maximum']==2
    assert graph['statistics']['mean']==pytest.approx(2/11)
    assert graph['statistics']['valid_support_seconds']==600
    point=json.loads(python_bridge.series_point(str(observed_path),depth,start=start,end=end,index=5))
    assert point['value']==2
    page=json.loads(python_bridge.series_export_page(str(observed_path),depth,start=start,end=end))
    assert page['rows'][5]['value']==graph['value'][5]==2
    comparison=json.loads(python_bridge.compare_series(str(observed_path),depth,str(model_path),model_depth,start=start,end=end,max_gap_seconds=60))
    assert comparison['metrics']['rmse']==pytest.approx(0)
    spill=json.loads(python_bridge.spill_result(str(observed_path),depth,1,start=start,end=end,max_gap_seconds=60))
    assert spill['total_spill_count']==1
    assert spill['total_spill_duration_hours']==pytest.approx(1/60)
    valid=integrate_series(source,flow,t[0],t[10],max_gap_seconds=60)
    assert valid['valid_seconds']==600
    assert valid['integral']==pytest.approx(120)


def test_duplicate_decision_audit_actual_csv_conflict_and_retained_values(tmp_path):
    path=tmp_path/'duplicate-audit.csv'
    path.write_text('Timestamp,Depth (m)\n2026-01-01T00:00:00,99\n2026-01-01T00:01:00,2\n2026-01-01T00:02:00,8\n2026-01-01T00:00:00,1\n2026-01-01T00:01:00,2\n2026-01-01T00:02:00,\n2026-01-01T00:03:00,3\n')
    result=json.loads(python_bridge.duplicate_timestamp_audit(str(path),'Depth (m)',group_limit=2))
    assert result['parsed_rows']==7 and result['retained_timestamps']==4
    assert result['groups_total']==3 and result['extra_records']==3
    assert result['conflict_groups']==2 and result['identical_groups']==1
    assert result['engineer_attested_groups']==0 and result['qualification']=='Unreviewed source conflicts; dependent qualification withheld'
    assert result['groups'][0]['retained_value']==1
    assert result['groups'][0]['conflict'] is True
    assert result['groups'][1]['conflict'] is False
    assert result['next_group_offset']==2
    last=json.loads(python_bridge.duplicate_timestamp_audit(str(path),'Depth (m)',group_offset=2,record_timestamp='2026-01-01T00:02:00',record_limit=1))
    assert last['groups'][0]['retained_value'] is None
    assert last['records']==[{'ordinal':0,'value':8.0,'retained':False}]
    assert last['next_record_offset']==1
    final=json.loads(python_bridge.duplicate_timestamp_audit(str(path),'Depth (m)',record_timestamp='2026-01-01T00:02:00',record_offset=1))
    assert final['records']==[{'ordinal':1,'value':None,'retained':True}]
    assert final['next_record_offset'] is None
