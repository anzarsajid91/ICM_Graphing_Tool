"""Run the synthetic one-pipe Manning comparison with the local SWMM solver."""
import ctypes as c
import json
from math import isclose, sqrt
from pathlib import Path

from icm_workbench.browser_api import circular_manning_capacity

ROOT = Path(__file__).resolve().parent
SWMM_TAG = "v5.2.4"
SWMM_COMMIT = "7952ca837988b1c32f791812eccc9fd64547e093"
HYDRA_COMMIT = "7866c921b5b9256ae3e6cbdc0be4b89bd5767057"
TARGET_CMS = 0.220
LENGTH_M = 100.0
DIAMETER_M = 0.6
SLOPE = 0.005
INVERT_DROP_M = 0.5
ROUGHNESS = 0.013
VISCOSITY_M2_S = 1.0e-6
DEPTH_TOLERANCE_M = 0.002
CAPACITY_TOLERANCE_PCT = 0.5
CONTINUITY_TOLERANCE_PCT = 0.01


def load_swmm():
    lib = c.CDLL(str(ROOT / "libswmm5.so"))
    lib.swmm_open.argtypes = [c.c_char_p] * 3
    lib.swmm_start.argtypes = [c.c_int]
    lib.swmm_step.argtypes = [c.POINTER(c.c_double)]
    lib.swmm_getIndex.argtypes = [c.c_int, c.c_char_p]
    lib.swmm_getValue.argtypes = [c.c_int, c.c_int]
    lib.swmm_getValue.restype = c.c_double
    lib.swmm_getMassBalErr.argtypes = [c.POINTER(c.c_float)] * 3
    lib.swmm_getError.argtypes = [c.c_char_p, c.c_int]
    return lib


def require_success(lib, error):
    if error:
        buffer = c.create_string_buffer(1024)
        lib.swmm_getError(buffer, len(buffer) - 1)
        raise RuntimeError(f"SWMM error {error}: {buffer.value.decode()}")


def run_swmm(lib, name, step_s):
    assert lib.swmm_getVersion() == 52004
    inp, rpt, out = (str(ROOT / f"{name}.{ext}").encode() for ext in ("inp", "rpt", "out"))
    require_success(lib, lib.swmm_open(inp, rpt, out))
    try:
        # Object and property enum values from the pinned public swmm5.h.
        pipe = lib.swmm_getIndex(3, b"PIPE")
        assert pipe >= 0
        length, slope, diameter, full_flow = (
            lib.swmm_getValue(prop, pipe) for prop in (403, 404, 405, 406)
        )
        assert isclose(length, LENGTH_M)
        expected_swmm_slope = INVERT_DROP_M / sqrt(LENGTH_M**2 - INVERT_DROP_M**2)
        assert isclose(slope, expected_swmm_slope)
        assert isclose(diameter, DIAMETER_M)
        require_success(lib, lib.swmm_start(1))
        elapsed = c.c_double()
        samples = []
        for _ in range(7200):
            require_success(lib, lib.swmm_step(c.byref(elapsed)))
            seconds = elapsed.value * 86_400.0
            if seconds == 0:
                terminal_depth = lib.swmm_getValue(411, pipe)
                terminal_flow = lib.swmm_getValue(410, pipe)
                break
            if seconds >= 120 - 1e-8:
                depth = lib.swmm_getValue(411, pipe)
                flow = lib.swmm_getValue(410, pipe)
                samples.append((seconds, depth, flow))
        else:
            raise RuntimeError("SWMM did not reach the configured end time")
        require_success(lib, lib.swmm_end())
        runoff_error, flow_error, quality_error = c.c_float(), c.c_float(), c.c_float()
        require_success(lib, lib.swmm_getMassBalErr(
            c.byref(runoff_error), c.byref(flow_error), c.byref(quality_error)
        ))
        require_success(lib, lib.swmm_report())
        assert lib.swmm_getWarnings() == 0
    finally:
        require_success(lib, lib.swmm_close())

    final_s, final_depth, final_flow = samples[-1]
    assert isclose(final_s, 3600 - step_s, abs_tol=1e-8)
    assert isclose(terminal_depth, final_depth, abs_tol=1e-9)
    assert isclose(terminal_flow, final_flow, abs_tol=1e-9)
    assert all(isclose(b[0] - a[0], step_s, abs_tol=1e-8) for a, b in zip(samples, samples[1:]))
    assert max(abs(q - TARGET_CMS) for _, _, q in samples) <= 1e-9
    assert max(abs(y - final_depth) for _, y, _ in samples) <= 1e-9
    assert abs(flow_error.value) <= CONTINUITY_TOLERANCE_PCT
    return {
        "step_s": step_s,
        "first_sample_s": samples[0][0],
        "last_sample_s": final_s,
        "sample_count": len(samples),
        "terminal_time_zero_sentinel": True,
        "internal_gradient_m_per_m": slope,
        "depth_m": final_depth,
        "flow_m3_s": final_flow,
        "full_bore_m3_s": full_flow,
        "flow_continuity_error_pct": flow_error.value,
        "warnings": 0,
    }


def main():
    hydra = json.loads(circular_manning_capacity(
        "depth", ROUGHNESS, VISCOSITY_M2_S, DIAMETER_M, SLOPE, discharge_m3_s=TARGET_CMS
    ))
    assert hydra["status"] == "supported" and len(hydra["solutions"]) == 1
    solution = hydra["solutions"][0]
    hydra_depth = solution["depth_m"]
    hydra_capacity = hydra["full_bore"]["discharge_m3_s"]
    assert isclose(solution["discharge_m3_s"], TARGET_CMS, abs_tol=1e-9)
    lib = load_swmm()
    results = [run_swmm(lib, "circular-steady", 30), run_swmm(lib, "circular-steady-5s", 5)]
    for result in results:
        result["swmm_minus_hydra_depth_mm"] = 1000 * (result["depth_m"] - hydra_depth)
        result["swmm_minus_hydra_full_bore_l_s"] = 1000 * (result["full_bore_m3_s"] - hydra_capacity)
        result["swmm_minus_hydra_full_bore_pct"] = 100 * (result["full_bore_m3_s"] / hydra_capacity - 1)
        assert abs(result["depth_m"] - hydra_depth) <= DEPTH_TOLERANCE_M
        assert abs(result["swmm_minus_hydra_full_bore_pct"]) <= CAPACITY_TOLERANCE_PCT
    evidence = {
        "hydra_commit": HYDRA_COMMIT,
        "swmm_tag": SWMM_TAG,
        "swmm_commit": SWMM_COMMIT,
        "pilot_limits": {
            "depth_absolute_m": DEPTH_TOLERANCE_M,
            "capacity_relative_pct": CAPACITY_TOLERANCE_PCT,
            "continuity_pct": CONTINUITY_TOLERANCE_PCT,
        },
        "synthetic_inputs": {
            "diameter_m": DIAMETER_M,
            "length_m": LENGTH_M,
            "slope_m_per_m": SLOPE,
            "manning_n": ROUGHNESS,
            "target_m3_s": TARGET_CMS,
            "hydra_viscosity_m2_s": VISCOSITY_M2_S,
        },
        "hydra_method": hydra["method"],
        "hydra_depth_m": hydra_depth,
        "hydra_full_bore_m3_s": hydra_capacity,
        "hydra_reynolds": solution["reynolds"],
        "swmm": results,
    }
    print(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    main()
