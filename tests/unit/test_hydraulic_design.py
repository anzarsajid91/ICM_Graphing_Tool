import json
from math import pi, sqrt
from pathlib import Path

import pytest

from icm_workbench.analysis.design_flows import (
    documented_continuation_flow, england_continuation_flow, england_treatment_design_flows,
    ireland_combined_continuation_flow, review_continuation_flow, uisce_peak_foul_flow, wales_continuation_flow,
)
from icm_workbench.analysis.pipe_capacity import circular_gravity_section_review
from icm_workbench.analysis.pumping import pump_duty, system_curve


def catchment(identifier, classification, p, g, i, e, **extra):
    return dict(id=identifier, classification=classification, population=p, domestic_l_head_day=g,
                infiltration_l_day=i, trade_l_day=e, **extra)


def test_england_combined_and_explicit_zero():
    result = england_continuation_flow([catchment("A", "partially-separate", 100, 150, 3000, 2000)])
    assert result["dwf_l_day"] == 20000
    assert result["retained_l_day"] == 160000
    assert result["retained_l_s"] == pytest.approx(160000 / 86400)
    assert result["retained_m3_s"] == pytest.approx(160000 / 86400000)
    assert england_continuation_flow([catchment("A", "combined", 0, 0, 0, 0)])["retained_l_day"] == 0


def test_england_separate_and_mixed_allowances():
    a = catchment("A", "combined", 100, 150, 3000, 2000)
    b = catchment("B", "qualifying-separate", 50, 120, 1000, 500,
                  eligibility_confirmed=True, evidence="Reviewed synthetic storm-response records")
    assert england_continuation_flow([b])["retained_l_day"] == 20500
    result = england_continuation_flow([a, b, {"id":"C", "classification":"surface-water", "evidence":"No foul input"}])
    assert result["retained_l_day"] == 180500
    assert result["dwf_l_day"] == 27500
    assert result["totals"]["domestic_l_day"] == 21000
    assert result["totals"]["separate_population"] == 50
    assert result["totals"]["combined_population"] == 100
    assert result["rows"][-1]["included"] is False


@pytest.mark.parametrize("value", [None, "", -1, float("nan"), float("inf"), True])
def test_england_requires_reviewed_numeric_inputs(value):
    with pytest.raises(ValueError, match="infiltration"):
        england_continuation_flow([catchment("A", "combined", 100, 150, value, 0)])


def test_england_guards_eligibility_and_duplicate_rows():
    a = catchment("A", "qualifying-separate", 50, 120, 1000, 500, evidence="Only a note")
    with pytest.raises(ValueError, match="confirmation"):
        england_continuation_flow([a])
    a["eligibility_confirmed"] = True
    with pytest.raises(ValueError, match="unique"):
        england_continuation_flow([a, {"id":"a", "classification":"excluded", "evidence":"Duplicate"}])
    with pytest.raises(ValueError, match="basis"):
        england_continuation_flow([{"id":"S", "classification":"surface-water"}])


def test_wales_gn066_and_ireland_combined_keep_distinct_evidence():
    combined = catchment("A", "combined", 100, 150, 3000, 2000)
    separate = catchment("B", "qualifying-separate", 50, 120, 1000, 500, eligibility_confirmed=True, evidence="Reviewed")
    welsh = wales_continuation_flow([combined, separate], "GN066 applies to this reviewed synthetic overflow")
    assert welsh["retained_l_day"] == 180500
    assert welsh["method"].startswith("nrw-wales-gn066")
    assert welsh["applicability"]["evidence"].startswith("GN066")
    assert wales_continuation_flow([separate], "Reviewed").get("retained_l_day") == 20500
    with pytest.raises(ValueError, match="applicability"):
        wales_continuation_flow([combined], "")
    ireland = ireland_combined_continuation_flow([combined], "Reviewed EPA and site design basis")
    assert ireland["retained_l_day"] == 160000
    assert ireland["method"].startswith("ie-doe")
    with pytest.raises(ValueError, match="combined"):
        ireland_combined_continuation_flow([combined, separate], "Reviewed")


def test_documented_continuation_separately_audits_reviewed_factors():
    methodology = dict(name="Synthetic project method", reference="Permit schedule 2, revision A",
                       evidence="Reviewed applicability", domestic_factor=2, infiltration_factor=1.2,
                       trade_factor=2.5, population_allowance_l_head_day=50)
    result = documented_continuation_flow([catchment("A", "combined", 100, 150, 3000, 2000)], methodology)
    assert result["dwf_l_day"] == 20000
    assert result["retained_l_day"] == 43600
    assert result["totals"]["custom_trade_l_day"] == 5000
    assert result["totals"]["custom_infiltration_l_day"] == 3600
    assert result["applicability"]["name"] == methodology["name"]
    with pytest.raises(ValueError, match="reference"):
        documented_continuation_flow([catchment("A", "combined", 100, 150, 3000, 2000)], dict(methodology, reference=" "))
    with pytest.raises(ValueError, match="trade factor"):
        documented_continuation_flow([catchment("A", "combined", 100, 150, 3000, 2000)], dict(methodology, trade_factor=-1))


def test_continuation_sensitivity_and_pass_forward_comparisons():
    source = catchment("A", "combined", 100, 150, 3000, 2000)
    result = review_continuation_flow([source],"england", sensitivity_percent=10,
        permitted={"flow_l_s":1.5,"evidence":"Synthetic permit schedule"},
        pipe={"diameter_m":.6,"gradient":.002,"roughness_m":.001,"viscosity_m2_s":.000001})
    assert result["retained_l_day"] == 160000
    assert [(row["key"],row["low_l_day"],row["high_l_day"]) for row in result["sensitivity"]] == [
        ("population",144900,175100),("domestic_l_head_day",158500,161500),
        ("infiltration_l_day",159700,160300),("trade_l_day",159400,160600)]
    permit,pipe = result["comparisons"]
    assert permit["difference_l_s"] == pytest.approx(1.5-160000/86400)
    assert permit["status"] == "below screening flow"
    assert pipe["available_l_s"] == pytest.approx(288.094, abs=.001)
    assert pipe["status"] == "at or above screening flow"
    assert source["population"] == 100
    with pytest.raises(ValueError, match="permit.*evidence"):
        review_continuation_flow([source],"england",permitted={"flow_l_s":0,"evidence":""})
    with pytest.raises(ValueError, match="sensitivity"):
        review_continuation_flow([source],"england",sensitivity_percent=101)
    boundary = review_continuation_flow([dict(source, population=1e9)],"england",sensitivity_percent=5)
    assert boundary["sensitivity"][0]["high_l_day"] is None
    assert "population" in boundary["sensitivity"][0]["high_note"]
    assert boundary["sensitivity"][0]["low_l_day"] < boundary["retained_l_day"]


def test_england_treatment_uses_governing_season_and_separate_infiltration():
    winter = dict(population=100, domestic_l_head_day=150, infiltration_dwf_l_day=2500,
                  infiltration_max_l_day=12000, trade_l_day=1000)
    summer = dict(winter, population=150, infiltration_max_l_day=4000)
    result = england_treatment_design_flows({"summer": summer, "winter": winter})
    assert result["governing_periods"] == ["summer"]
    assert result["fft_l_day"] == 74500
    assert result["fft_l_s"] == pytest.approx(74500 / (24 * 60 * 60))
    assert [(row["period"], row["dwf_l_day"], row["fft_l_day"]) for row in result["periods"]] == [
        ("winter", 18500, 60000), ("summer", 26000, 74500)]
    assert england_treatment_design_flows({"annual": winter})["governing_periods"] == ["annual"]
    assert england_treatment_design_flows({"summer": winter, "winter": winter})["governing_periods"] == ["winter", "summer"]
    with pytest.raises(ValueError, match="annual.*winter and summer"):
        england_treatment_design_flows({"summer": summer})
    with pytest.raises(ValueError, match="Maximum infiltration"):
        england_treatment_design_flows({"annual": dict(winter, infiltration_max_l_day=0)})


def test_uisce_peak_foul_audits_separate_sources_and_factors():
    data = dict(population=400, domestic_l_head_day=150, commercial_l_day=5500, infiltration_l_day=12000,
                trade_l_day=2000, domestic_factor=6, commercial_factor=3.5, trade_factor=3)
    result = uisce_peak_foul_flow(**data)
    assert result["peak_l_day"] == 360000 + 19250 + 12000 + 6000
    assert result["base_domestic_l_day"] == 60000
    assert result["peak_trade_l_day"] == 6000
    assert result["peak_m3_s"] == pytest.approx(397250 / (24 * 60 * 60 * 1000))
    with pytest.raises(ValueError, match="commercial peaking"):
        uisce_peak_foul_flow(**dict(data, commercial_factor=0))
    with pytest.raises(ValueError, match="population"):
        uisce_peak_foul_flow(**dict(data, population=float("nan")))


def test_circular_gravity_boundary_shear_and_cleansing_screen():
    area = pi * .6**2 / 8
    result = circular_gravity_section_review(.6, .3, .15, .005, 1000, .75, True)
    assert result["area_m2"] == pytest.approx(area)
    assert result["hydraulic_radius_m"] == pytest.approx(.6 / 4)
    assert result["velocity_m_s"] == pytest.approx(.15 / area)
    assert result["flow_at_minimum_m3_s"] == pytest.approx(.75 * area)
    assert result["mean_shear_pa"] == pytest.approx(1000 * 9.80665 * .15 * .005)
    assert result["velocity_status"] == "meets threshold"
    assert circular_gravity_section_review(.6, .6, .15, .005, 1000, .75, False)["mean_shear_pa"] is None
    dry = circular_gravity_section_review(.6, 0, 0, .005, 1000, .75, True)
    assert dry["velocity_m_s"] is None and dry["mean_shear_pa"] is None
    with pytest.raises(ValueError, match="dry"):
        circular_gravity_section_review(.6, 0, .15, .005, 1000, .75, True)
    with pytest.raises(ValueError, match="depth"):
        circular_gravity_section_review(.6, .62, .15, .005, 1000, .75, True)
    with pytest.raises(ValueError, match="finite hydraulic section"):
        circular_gravity_section_review(.6, 1e-280, .15, .005, 1000, .75, True)


def pipe(**updates):
    return dict(dict(diameter_m=.3, length_m=1000, darcy_factor=.02, minor_k=2, entrance_k=.5, exit_k=1), **updates)


def test_fixed_darcy_components_negative_static_and_zero_flow():
    expected_v = .05/(pi*.3**2/4)
    dynamic = expected_v**2/(2*9.80665)
    result = system_curve([[pipe()]], -10, .05, .1)
    assert result["loss_m"] == pytest.approx((.02*1000/.3 + 3.5)*dynamic)
    assert result["total_head_m"] == pytest.approx(-10+result["loss_m"])
    row = result["rows"][0]
    assert row["friction_m"] == pytest.approx(.02*1000/.3*dynamic)
    assert row["fittings_m"] == pytest.approx(2*dynamic)
    assert row["entrance_m"] == pytest.approx(.5*dynamic)
    assert row["exit_m"] == pytest.approx(dynamic)
    assert system_curve([[pipe()]], -10, 0, .1)["total_head_m"] == -10


def test_series_and_unequal_parallel_branches():
    a = pipe(minor_k=0, entrance_k=0, exit_k=0)
    b = dict(a, length_m=4000)
    result = system_curve([[a,b],[a]], 0, .09, .1)
    one = system_curve([[a]], 0, .09, .1)
    assert [row["flow_m3_s"] for row in result["rows"]] == pytest.approx([.06,.03,.09])
    assert result["rows"][0]["loss_m"] == pytest.approx(result["rows"][1]["loss_m"])
    assert result["loss_m"] == pytest.approx(one["loss_m"]*(1+4/9))
    with pytest.raises(ValueError, match="Darcy"):
        system_curve([[pipe(darcy_factor=0)]],0,.05,.1)


def test_calculated_darcy_friction_for_turbulent_series_and_negative_static_head():
    # Choose roughness to satisfy the published Colebrook equation at f = .02.
    diameter, velocity, reynolds = .6, 1.5, 900000
    roughness = diameter * 3.7 * (10**(-.5/sqrt(.02)) - 2.51/(reynolds*sqrt(.02)))
    q = velocity * pi * diameter**2 / 4
    raw = pipe(diameter_m=diameter, length_m=120, roughness_m=roughness, darcy_factor=None)
    result = system_curve([[raw], [dict(raw, length_m=240)]], -2, q, .6,
                          friction_method="calculated", viscosity_m2_s=1e-6)
    dynamic_head = 1.5**2/(2*9.80665)
    assert result["total_head_m"] == pytest.approx(-2 + 19*dynamic_head, abs=1e-10)
    assert result["rows"][0]["darcy_factor"] == pytest.approx(.02)
    assert result["rows"][0]["reynolds"] == pytest.approx(900000)
    assert result["rows"][0]["fittings_m"] == pytest.approx(2*dynamic_head)
    assert result["rows"][0]["entrance_m"] == pytest.approx(.5*dynamic_head)
    assert result["rows"][0]["exit_m"] == pytest.approx(dynamic_head)


def test_calculated_parallel_common_head_with_different_flow_regimes():
    g = 9.80665
    q_large = 1.5 * pi*.6**2/4
    q_small = .1 * pi*.01**2/4
    head = 7.5*1.5**2/(2*g)
    # Independently select a laminar tube's length at the reference common head.
    length_small = g*.01**2*head/(32*1e-6*.1)
    roughness = .6*3.7*(10**(-.5/sqrt(.02)) - 2.51/(900000*sqrt(.02)))
    pipes = [pipe(diameter_m=.6, length_m=120, roughness_m=roughness),
             pipe(diameter_m=.01, length_m=length_small, roughness_m=0, minor_k=0, entrance_k=0, exit_k=0)]
    result = system_curve([pipes], 0, q_large+q_small, .5,
                          friction_method="calculated", viscosity_m2_s=1e-6)
    assert [row["regime"] for row in result["rows"]] == ["turbulent", "laminar"]
    assert [row["flow_m3_s"] for row in result["rows"]] == pytest.approx([q_large,q_small], rel=1e-8)
    assert [row["loss_m"] for row in result["rows"]] == pytest.approx([head,head], rel=1e-8)


def test_calculated_transition_is_a_gap_even_between_curve_samples():
    pipes = [[pipe(diameter_m=.01, length_m=2, roughness_m=0)]]
    q = .3 * pi*.01**2/4  # Re 3,000, with the first positive display sample above Re 4,000.
    result = system_curve(pipes, -1, q, .01, friction_method="calculated", viscosity_m2_s=1e-6)
    assert result["total_head_m"] is None
    assert result["rows"] == []
    assert result["curve"][0] == (0, -1)
    assert any(0 < flow < .00025 and head is None for flow, head in result["curve"])
    assert result["curve"][-1][1] > 0
    with pytest.raises(ValueError, match="roughness"):
        system_curve([[dict(pipes[0][0], roughness_m=.001)]], 0, q, .01,
                     friction_method="calculated", viscosity_m2_s=1e-6)


def test_calculated_parallel_solves_positive_flows_near_zero():
    raw = pipe(diameter_m=.01, length_m=2, roughness_m=0, minor_k=0, entrance_k=0, exit_k=0)
    result = system_curve([[raw, dict(raw, length_m=4)]], 0, 1e-30, .01,
                          friction_method="calculated", viscosity_m2_s=1e-6)
    assert [row["flow_m3_s"] for row in result["rows"]] == pytest.approx([2e-30/3, 1e-30/3], rel=1e-8, abs=0)
    zero = system_curve([[raw, raw]], 0, 0, .01, friction_method="calculated", viscosity_m2_s=1e-6)
    assert [row["darcy_factor"] for row in zero["rows"]] == [None, None]
    assert zero["total_head_m"] == 0


def unit_resistance():
    # A = 1 m². Setting fL/D = 2g makes R exactly 1 in the
    # closed-form head equation with zero minor losses.
    diameter = sqrt(4/pi)
    return [[pipe(diameter_m=diameter, length_m=2*9.80665*diameter/.02, minor_k=0, entrance_k=0, exit_k=0)]]


def test_pump_multiple_and_tangent_intersections_on_one_segment():
    args = (unit_resistance(), 2, [[0,0],[4,12]], "single", 1, 1000, .5)
    result = pump_duty(*args)
    assert [row["flow_m3_s"] for row in result["duties"]] == pytest.approx([1,2])
    assert [row["local_slope"] for row in result["duties"]] == ["rising residual","falling residual"]
    assert result["duties"][1]["input_kw"] == pytest.approx(2*9.80665*6/.5)
    tangent = pump_duty(args[0], 2.25, *args[2:])
    assert len(tangent["duties"]) == 1
    assert tangent["duties"][0]["flow_m3_s"] == pytest.approx(1.5)
    assert tangent["duties"][0]["local_slope"] == "near tangency"


def test_pump_no_extrapolation_shared_vertex_and_identical_configurations():
    stages = unit_resistance()
    assert pump_duty(stages, 0, [[2,1],[3,1]], "single", 1, 1000, None)["duties"] == []
    duty = pump_duty(stages, 0, [[0,3],[1,1],[2,0]], "single", 1, 1000, None)["duties"]
    assert len(duty) == 1 and duty[0]["flow_m3_s"] == pytest.approx(1)
    assert duty[0]["input_kw"] is None
    series = pump_duty(stages, 0, [[0,2],[3,2]], "series", 2, 1000, None)
    assert series["duties"][0]["flow_m3_s"] == pytest.approx(2)
    assert series["pump_curve"][-1] == (3,4)
    parallel = pump_duty(stages, 0, [[0,4],[1.5,4]], "parallel", 2, 1000, None)
    assert parallel["duties"][0]["flow_m3_s"] == pytest.approx(2)
    assert parallel["measured_range_m3_s"] == [0,3]
    with pytest.raises(ValueError, match="strictly"):
        pump_duty(stages, 0, [[1,4],[1,3]], "single", 1, 1000, None)


def test_pump_curve_csv_preserves_order_and_converts_reviewed_columns():
    from icm_workbench.analysis.pumping import map_pump_curve_csv, preview_pump_curve_csv

    text = '\ufeff"Test head",Setup,"Rated flow"\r\n"10",A,"0"\r\n\r\n"8",A,"360"\r\n'
    assert preview_pump_curve_csv(text)["headers"] == ["Test head", "Setup", "Rated flow"]
    result = map_pump_curve_csv(text, 2, 0, "m³/h", "ft")
    assert result["points"][0] == pytest.approx([0, 3.048])
    assert result["points"][1] == pytest.approx([.1, 2.4384])
    assert result["head_column"] == "Test head"


def test_pump_curve_csv_rejects_ambiguous_units_or_invalid_rows():
    from icm_workbench.analysis.pumping import map_pump_curve_csv, preview_pump_curve_csv

    for text, message in [('q,h\n0,2\n0,3', "strictly"), ('q,h\n0,2\n1,', "numeric"),
                          ('q,h\n0,2\n1,=1+2', "numeric"), ('q,h\n0,2\n1,1e999', "finite")]:
        with pytest.raises(ValueError, match=message):
            map_pump_curve_csv(text, 0, 1, "L/s", "m")
    with pytest.raises(ValueError, match="unit"):
        map_pump_curve_csv('q,h\n0,2\n1,3', 0, 1, "gpm", "m")
    with pytest.raises(ValueError, match="distinct"):
        map_pump_curve_csv('q,h\n0,2\n1,3', 0, 0, "L/s", "m")
    with pytest.raises(ValueError, match="quoting"):
        preview_pump_curve_csv('q,h\n0,2\n1,"untied')
    with pytest.raises(ValueError, match="500"):
        preview_pump_curve_csv('q,h\n'+"1,2\n"*501)


def test_native_catchment_preview_retains_units_and_missing_population():
    from icm_workbench.analysis.design_flows import preview_catchment_csv

    raw = ('\ufeff**** hw_node\nnode_id,x,y\nA,0,1\n'
           '**** hw_subcatchment\nsubcatchment_id,population,trade_flow\n'
           'FieldDescription,Population,Trade flow\nUserUnits,,l/s\n'
           '0012,,0\n0013,#D,"0.1"\n'
           '**** hw_conduit\nfrom,to\nA,B\n')
    result = preview_catchment_csv(raw)
    assert result["native"] is True
    assert result["header"] == ["subcatchment_id","population","trade_flow"]
    assert result["units"] == ["","","l/s"]
    assert result["rows"] == [{"line":8,"cells":["0012","","0"]},{"line":9,"cells":["0013","#D","0.1"]}]


def test_catchment_preview_rejects_malformed_and_oversized_tables():
    from icm_workbench.analysis.design_flows import preview_catchment_csv

    for raw,message in [("ID,id\nA,B","unique"),('ID,Pop\nA,"untied',"quoting"),("ID,Pop\nA,2,3","column count"),
                        ("ID,Pop\n"+"A,1\n"*101,"100 rows"),("**\0**", "NUL")]:
        with pytest.raises(ValueError,match=message):
            preview_catchment_csv(raw)
def test_modelled_continuation_respects_crossings_flow_direction_and_gaps():
    from icm_workbench.analysis.design_flows import modelled_continuation_during_spills

    start = 1735689600000
    at = lambda seconds: [start + value * 1000 for value in seconds]
    # A reversed outlet channel crosses 1 L/s at 30 and 270 s. The
    # continuation channel is supported on [30,60] and [180,270].
    result = modelled_continuation_during_spills(
        at([0, 60, 240, 300]), [0, -.002, -.002, 0],
        at([0, 60, 120, 180, 240, 300]), [-.001, -.001, None, .001, -.003, -.003],
        start, start + 300000, 180, .001, -1, -1, .002,
    )
    assert result["status"] == "partial"
    assert result["overflow_valid_seconds"] == 300
    assert result["physical_spill_seconds"] == 240
    assert result["continuation_valid_seconds"] == 120
    assert result["continuation_unknown_seconds"] == 120
    # Deficit is 30 s × 1 L/s plus a 45 s triangle, peak 3 L/s.
    assert result["deficit_m3"] == pytest.approx(.0975, abs=1e-12)
    # Exceedance is a 15 s triangle, peak 1 L/s, plus 30 s × 1 L/s.
    assert result["above_requirement_m3"] == pytest.approx(.0375, abs=1e-12)
    assert result["rows"][0]["start"] == "2025-01-01T00:00:30"
    assert result["rows"][0]["end"] == "2025-01-01T00:04:30"


def test_modelled_continuation_distinguishes_dry_and_unsupported_assessments():
    from icm_workbench.analysis.design_flows import modelled_continuation_during_spills

    start = 1735689600000
    finish = start + 300000
    times = [start, finish]
    basis = (start, finish, 300, 0, 1, 1, .002)
    dry = modelled_continuation_during_spills(times, [0, 0], [], [], *basis)
    assert dry["status"] == "complete" and dry["physical_spill_seconds"] == 0
    assert dry["deficit_m3"] is None and dry["rows"] == []
    missing = modelled_continuation_during_spills(times, [.01, .01], [start], [.002], *basis)
    assert missing["status"] == "unavailable" and missing["continuation_unknown_seconds"] == 300
    assert missing["deficit_m3"] is None
    complete = modelled_continuation_during_spills(times, [.01, .01], times, [.003, .001], *basis)
    assert complete["status"] == "complete" and complete["deficit_m3"] == pytest.approx(.075)
    assert complete["above_requirement_m3"] == pytest.approx(.075)
    with pytest.raises(ValueError, match="strictly increasing"):
        modelled_continuation_during_spills(times, [0, 0], [start, start], [.002, .002], *basis)
    with pytest.raises(ValueError, match="direction"):
        modelled_continuation_during_spills(times, [0, 0], times, [.002, .002], start, finish, 300, 0, 0, 1, .002)


def test_lateral_link_report_uses_flat_rows_and_preserves_composite_keys():
    from icm_workbench.analysis.design_flows import preview_catchment_csv

    header = "Share,Host,Reach,Catchment\n"
    result = preview_catchment_csv(header + '25,00127,01,"Site, north"\n', table="lateral-link-report")
    assert result["rows"] == [{"line": 2, "cells": ["25", "00127", "01", "Site, north"]}]
    with pytest.raises(ValueError, match="flat lateral link report"):
        preview_catchment_csv("**** hw_subcatchment\n" + header + "25,00127,01,A\n", table="lateral-link-report")
    with pytest.raises(ValueError, match="1,000|1000"):
        preview_catchment_csv(header + "25,00127,01,A\n" * 1001, table="lateral-link-report")
    with pytest.raises(ValueError, match="Malformed"):
        preview_catchment_csv(header + "25,00127,01\n", table="lateral-link-report")


def test_native_icm_event_fixed_profiles_and_nominal_loading_have_independent_units():
    from icm_workbench.analysis.design_flows import (parse_icm_design_event, preview_catchment_csv,
                                                     review_icm_nominal_loading)

    water = parse_icm_design_event(
        'TITLE\nSynthetic event\nUnits_Concentration,Units_Average_Flow\nmg/l,L/day\n'
        'PROFILE_NUMBER,FLOW,PROFILE_DESCRIPTION\n2,160,"Model, house"\n'
        'DESIGN_PROFILES\nTIME,FLOW\n00:00,2\nPROFILE_NUMBER,FLOW\n3,0\n', "domestic")
    trade = parse_icm_design_event('PROFILE_NUMBER,PROFILE_DESCRIPTION,FLOW\n1,legacy,1.25\n', "trade")
    table = preview_catchment_csv(
        '**** hw_subcatchment\nsubcatchment_id,land_use_id,population,connectivity,wastewater_profile,additional_foul_flow,trade_profile,trade_flow,base_flow\n'
        'UserUnits,,,,,L/s,,L/s,L/s\n00127,,200,90,2,0.01,1,0.02,0.5\n'
        '00128,,50,100,3,,1,0,0\n00129,,50,100,0,0,1,0,0\n')
    result = review_icm_nominal_loading(table, water, trade, 'L/day', 'L/s')
    first, blank, disabled = result['rows']
    assert water['profiles'][0] == {'profile': 2, 'description': 'Model, house', 'value': 160, 'raw': '160', 'line': 6}
    assert first['domestic_l_head_day'] == 160
    assert first['connected_population'] == 180
    assert first['additional_foul_l_day'] == 864
    assert first['nominal_domestic_l_day'] == 29664
    assert first['nominal_trade_l_day'] == 2160
    assert 'legacy scaling factor' in first['trade_note']
    assert first['base_flow_raw'] == '0.5'
    assert blank['nominal_domestic_l_day'] is None and blank['domestic_l_head_day'] == 0
    assert disabled['nominal_domestic_l_day'] == 0 and disabled['domestic_l_head_day'] is None
    with pytest.raises(ValueError, match='conflict'):
        review_icm_nominal_loading(table, water, trade, 'm³/day', 'L/s')
    with pytest.raises(ValueError, match='conflict'):
        review_icm_nominal_loading(table, water, trade, 'L/day', 'L/day')


@pytest.mark.parametrize('source,kind,pattern', [
    ('PROFILE_NUMBER,FLOW\n2,160\nPROFILE_NUMBER,FLOW\n2,180\n', 'domestic', 'Duplicate'),
    ('PROFILE_NUMBER,FLOW\n1000,160\n', 'domestic', '1 to 999'),
    ('PROFILE_NUMBER,FLOW\n1,-10\n', 'domestic', 'non-negative'),
    ('Units_Average_Flow\nL/d\nPROFILE_NUMBER,FLOW\n1,1\n', 'trade', 'Waste Water'),
    ('PROFILE_NUMBER,FLOW\n', 'domestic', 'missing'),
    ('PROFILE_NUMBER,FLOW\n2,nan\n', 'domestic', 'non-negative'),
])
def test_native_icm_event_rejects_invalid_or_incompatible_fixed_profiles(source, kind, pattern):
    from icm_workbench.analysis.design_flows import parse_icm_design_event

    with pytest.raises(ValueError, match=pattern):
        parse_icm_design_event(source, kind)


def test_icm_land_use_defaults_preserve_zero_and_identify_the_native_source():
    from icm_workbench.analysis.design_flows import preview_catchment_csv, resolve_icm_catchment_defaults

    source = preview_catchment_csv(
        "**** hw_subcatchment\nsubcatchment_id,land_use_id,contributing_area,population,connectivity,wastewater_profile,base_flow\n"
        "UserUnits,,m²,,%,,m³/s\nA,LU-01,25000,,,,0.012\nB,LU-01,40000,0,0,0,0.005\n"
        "C,LU-02,1000,,,,0.013\nD,LU-01,99999,#D,75,3,0.014\n"
    )
    # The native document defines density as people per hectare and the
    # engineer confirms that this export uses those units.
    land_use = preview_catchment_csv(
        "**** hw_land_use\nland_use_id,population_density,connectivity,wastewater_profile\n"
        "UserUnits,people/ha,%,\nLU-01,80,90,2\n", table="hw_land_use"
    )
    rows = resolve_icm_catchment_defaults(source, land_use, "m²", "people/ha")["rows"]
    assert rows[0]["population"] == {"value": 200, "basis": "land use", "source_line": 4}
    assert rows[0]["connectivity"]["value"] == 90
    assert rows[0]["wastewater_profile"]["value"] == 2
    assert rows[0]["population_times_connectivity"] == 180
    assert rows[0]["source_attributes"]["base_flow"] == "0.012"
    for name in ("population", "connectivity", "wastewater_profile"):
        assert rows[1][name]["value"] == 0 and rows[1][name]["basis"] == "subcatchment"
    assert rows[2]["population"]["basis"] == "unresolved land use"
    assert rows[3]["population"]["basis"] == "unresolved source token"
    assert rows[3]["connectivity"]["value"] == 75
    with pytest.raises(ValueError, match="area unit"):
        resolve_icm_catchment_defaults(source, land_use, "ha", "people/ha")
    with pytest.raises(ValueError, match="duplicate land-use"):
        duplicated = preview_catchment_csv("land_use_id,population_density\nLU-01,80\nlu-01,90", table="hw_land_use")
        resolve_icm_catchment_defaults(source, duplicated, "m²", "people/ha")


def test_calculated_darcy_parallel_series_against_epanet():
    fixture = (Path(__file__).resolve().parents[2] / "docs/reviews/consolidated-enhancement"
               / "evidence/epanet-parallel-series/results.json")
    data = json.loads(fixture.read_text())
    inputs, epanet = data["inputs"], data["epanet"]
    result = system_curve(inputs["stages"], 0, inputs["flow_m3_s"], .1,
                          friction_method="calculated", viscosity_m2_s=inputs["viscosity_m2_s"])
    heads = epanet["heads_m"]
    inlet_loss = heads["Supply"] - heads["Split"]
    stage_loss = heads["Split"] - heads["Demand"]
    assert result["loss_m"] == pytest.approx(inlet_loss + stage_loss, rel=.01)
    assert [row["regime"] for row in result["rows"]] == ["turbulent"] * 3
    assert [row["loss_m"] for row in result["rows"]] == pytest.approx(
        [inlet_loss, stage_loss, stage_loss], rel=.01)
    assert [row["flow_m3_s"] for row in result["rows"]] == pytest.approx(
        [epanet["flows_m3_s"][link] for link in ("Inlet", "BarrelA", "BarrelB")], rel=.01)
