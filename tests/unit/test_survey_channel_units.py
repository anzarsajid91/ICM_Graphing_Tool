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
