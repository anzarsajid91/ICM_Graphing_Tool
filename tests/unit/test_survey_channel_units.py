"""FDV presentation units must never alter canonical engineering inputs."""
import json

import pytest

from icm_workbench import advanced_api, browser_api


def test_fdv_each_channel_display_unit_preserves_downstream_survey_values(tmp_path):
    path=tmp_path/'FM01.fdv'
    path.write_text('**IDENTIFIER: 1,FM01\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,L/s,mm,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 1\n*CEND\n'+'100 200 0.5\n'*5)
    browser_api.clear_cache()
    source={'path':str(path),'flow_col':'flow','depth_col':'depth','velocity_col':'velocity'}
    metadata_before=json.loads(browser_api.parse_source(str(path)))['metadata']['channels']
    original,contracts=advanced_api._survey_hydraulic_bundle(source)
    assert original.flow.tolist()==pytest.approx([.1]*5)
    assert original.depth.tolist()==pytest.approx([.2]*5)
    assert original.velocity.tolist()==pytest.approx([.5]*5)
    for quantity,unit,detected in [('flow','m³/s','L/s'),('flow','Ml/d','L/s'),('flow','m³/d','L/s'),('flow','L/s','L/s'),('depth','m','mm'),('depth','mm','mm'),('velocity','m/s','m/s')]:
        changed=json.loads(browser_api.set_series_quantity(str(path),quantity,quantity,unit=unit))
        assert changed['detected_unit']==detected
        assert changed['display_unit']==unit
        assert changed['canonical_unit']=={'flow':'m³/s','depth':'m','velocity':'m/s'}[quantity]
        assert changed['conversion_factor']==pytest.approx({'flow':.001,'depth':.001,'velocity':1}[quantity])
        hydraulic,contracts=advanced_api._survey_hydraulic_bundle(source)
        assert hydraulic.equals(original)
        assert contracts[quantity]['unit_status']=='resolved'
        assert contracts[quantity]['scale_to_canonical']==1
        assert contracts[quantity]['original_unit']==detected
    assert json.loads(browser_api.parse_source(str(path)))['metadata']['channels']==metadata_before
    with pytest.raises(ValueError, match='declared quantity'):
        browser_api.set_series_quantity(str(path),'flow','depth',unit='mm')
    after,_=advanced_api._survey_hydraulic_bundle(source)
    assert after.equals(original)
    association=[{'monitor':'FM02','upstream':['FM01']}]
    result=json.loads(advanced_api.survey_volume_balance_result(association_json=json.dumps(association),monitor_sources_json=json.dumps([dict(source,monitor='FM01'),dict(source,monitor='FM02')]),start='2026-01-05',end='2026-01-05T00:04:00'))
    row=result['rows'][0]
    assert row['downstream_volume_m3']==pytest.approx(24)
    assert row['upstream_sum_m3']==pytest.approx(24)
    assert row['balance_ratio']==pytest.approx(1)


def test_survey_mixed_source_grid_keeps_actual_channel_timestamps(tmp_path):
    """An external depth cadence must never relocate primary flow/velocity samples."""
    import pandas as pd
    flow=tmp_path/'primary.fdv'
    flow.write_text('**IDENTIFIER: 1,FM01\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,m3/s,m,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 5\n*CEND\n0.1 0.2 0.3\n0.2 0.3 0.4\n0.3 0.4 0.5\n')
    depth=tmp_path/'depth.fdv'
    depth.write_text('**IDENTIFIER: 1,DM01\n**FIELD: 1,DEPTH\n**UNITS: 1,m\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050002 10\n*CEND\n0.22\n0.42\n')
    browser_api.clear_cache()
    source={'path':str(flow),'flow_col':'flow','depth_col':'depth','velocity_col':'velocity','depth_path':str(depth)}
    hydraulic,contracts=advanced_api._survey_hydraulic_bundle(source)
    actual_flow=hydraulic.loc[hydraulic.flow.notna(),['timestamp','flow']]
    assert list(actual_flow.timestamp)==list(pd.to_datetime(['2026-01-05 00:00','2026-01-05 00:05','2026-01-05 00:10']))
    assert actual_flow.flow.tolist()==pytest.approx([.1,.2,.3])
    actual_depth=hydraulic.loc[hydraulic.depth.notna(),['timestamp','depth']]
    assert list(actual_depth.timestamp)==list(pd.to_datetime(['2026-01-05 00:02','2026-01-05 00:12']))
    assert actual_depth.depth.tolist()==pytest.approx([.22,.42])
    assert hydraulic.loc[hydraulic.velocity.notna(),'velocity'].tolist()==pytest.approx([.3,.4,.5])


def test_survey_mixed_grid_batch_event_and_independent_flow_support(tmp_path):
    """Separate 5- and 10-minute sources retain true cadence, not union-grid NaNs."""
    import pandas as pd
    import math
    flow_path=tmp_path/'primary.fdv'
    depth_path=tmp_path/'external-depth.fdv'
    flow_dates=pd.date_range('2026-01-01',periods=3*288+1,freq='5min')
    depth_dates=pd.date_range('2026-01-01 00:02',periods=3*144+1,freq='10min')
    t0=pd.Timestamp('2026-01-03')
    peak=t0+pd.Timedelta(minutes=20)
    flow_values=[1. if t==peak else .1 for t in flow_dates]
    velocity_values=[.5+.12*math.cos(2*math.pi*i/288)+(.2 if t0<=t<t0+pd.Timedelta(hours=2) else 0.) for i,t in enumerate(flow_dates)]
    depth_values=[.35 if t==peak+pd.Timedelta(minutes=2) else .2+.025*math.sin(2*math.pi*i/144) for i,t in enumerate(depth_dates)]
    flow_path.write_text('**IDENTIFIER: 1,FM01\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,m3/s,m,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601010000 5\n*CEND\n'+'\n'.join(f'{q:.6f} 0.20 {v:.6f}' for q,v in zip(flow_values,velocity_values))+'\n')
    depth_path.write_text('**IDENTIFIER: 1,DM01\n**FIELD: 1,DEPTH\n**UNITS: 1,m\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601010002 10\n*CEND\n'+'\n'.join(f'{d:.6f}' for d in depth_values)+'\n')
    rain_sources=[]
    for gauge,intensity in [('RG01',12),('RG02',10)]:
        path=tmp_path/(gauge+'.R')
        values=[str(intensity if t0<=t<t0+pd.Timedelta(hours=2) else 0) for t in flow_dates[:-1]]
        path.write_text('**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601010000 2601040000 5\n*CEND\n'+' '.join(values)+'\n')
        rain_sources.append(dict(gauge=gauge,name=gauge,path=str(path),column='rainfall'))
    browser_api.clear_cache()
    source=dict(path=str(flow_path),flow_col='flow',depth_col='depth',velocity_col='velocity',depth_path=str(depth_path))
    results=json.loads(advanced_api.professional_survey_batch_result(
        association_json=json.dumps([dict(monitor='FM01',rain_gauge='RG01',diameter_mm=600,upstream=[]),
            dict(monitor='FM02',rain_gauge='RG02',diameter_mm=600,upstream=['FM01'])]),
        monitor_sources_json=json.dumps([dict(source,monitor='FM01'),dict(source,monitor='FM02')]),
        rain_sources_json=json.dumps(rain_sources),start='2026-01-01',end='2026-01-04'))
    assert len(results['network']['qualified_wapug_events'])==1
    for monitor in results['monitors']:
        event=monitor['event_response']['rows'][0]
        assert event['q_peak_m3s']==pytest.approx(1.)
        assert event['q_peak_time']=='2026-01-03T00:20:00'
        assert event['response_window_support_complete'] is True
        assert event['depth_at_peak_sample_time']=='2026-01-03T00:22:00'
        assert event['depth_at_peak_offset_seconds']==120.
        assert event['min_depth_at_peak_flow_m']==pytest.approx(.35)
        assert event['min_depth_pass'] is True
        assert event['response_ratio']==pytest.approx(9.)
        assert event['response_ratio_pass'] is True
    # 72h x 0.1 m3/s plus triangular pulse area 0.9 x 300s = 26190 m3.
    rows=results['volume_balance']['rows']
    assert sum(r['downstream_volume_m3'] for r in rows)==pytest.approx(26190.)
    assert sum(r['upstream_sum_m3'] for r in rows)==pytest.approx(26190.)
    limited=json.loads(advanced_api.professional_survey_batch_result(
        association_json=json.dumps([dict(monitor='FM01',rain_gauge='RG01',diameter_mm=600,upstream=[])]),
        monitor_sources_json=json.dumps([dict(source,monitor='FM01')]),
        rain_sources_json=json.dumps(rain_sources),start='2026-01-01',end='2026-01-04',max_gap_seconds=120.))
    row=limited['monitors'][0]['event_response']['rows'][0]
    assert row['q_peak_m3s']==pytest.approx(1.)
    assert row['q_peak_window_support_complete'] is False
    assert row['depth_velocity_support_complete'] is False
    assert row['q_dwf_support_complete'] is False
    assert row['min_depth_pass'] is None and row['response_ratio_pass'] is None


def test_standalone_balance_uses_explicit_flow_source_not_primary_depth(tmp_path):
    primary=tmp_path/'depth.fdv'
    primary.write_text('**IDENTIFIER: 1,DM01\n**FIELD: 1,DEPTH\n**UNITS: 1,m\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 5\n*CEND\n0.2\n0.2\n0.2\n')
    flow=tmp_path/'flow.fdv'
    flow.write_text('**IDENTIFIER: 1,FM01\n**FIELD: 1,FLOW\n**UNITS: 1,m3/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 5\n*CEND\n0.1\n0.2\n0.3\n')
    browser_api.clear_cache()
    source=dict(path=str(primary),flow_path=str(flow),flow_col='flow')
    result=json.loads(advanced_api.survey_volume_balance_result(
        association_json=json.dumps([dict(monitor='FM02',upstream=['FM01'])]),
        monitor_sources_json=json.dumps([dict(source,monitor='FM01'),dict(source,monitor='FM02')]),
        start='2026-01-05T00:00',end='2026-01-05T00:10'))
    row=result['rows'][0]
    assert row['downstream_volume_m3']==pytest.approx(120.)
    assert row['upstream_sum_m3']==pytest.approx(120.)
    assert result['source_issues']==[]
