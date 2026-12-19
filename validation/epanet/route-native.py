"""Verify and print native EPANET 2.2 results for the synthetic series route.

Run python3 validation/epanet/route-native.py /path/to/libepanet.so.
CSV output is ordered by traversal from the reservoir to the demand junction.
The independent reference uses series continuity and the SI Hazen–Williams
equation with coefficient 10.67. Accept absolute deviations of 1e-6 L/s
on signed flow, 1e-6 m at the reservoir and 0.01 m on junction heads.
Require exact IDs, link endpoints, version, units, status and sample times.
"""

import argparse
import csv
import ctypes as c
import math
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

FIXTURE = (
    Path(__file__).resolve().parents[2]
    / "docs/reviews/consolidated-enhancement/evidence/epanet-eps/route-series.inp"
)
NODES = ("R-01", "001", "J-02", "003")
# Pipe ID, nominal start and end, length (m), diameter (m), H-W C.
PIPES = (
    ("P-01", "R-01", "001", 100, 0.200, 120),
    ("002", "J-02", "001", 150, 0.175, 125),
    ("P-03", "J-02", "003", 225, 0.225, 130),
)
SAMPLES = ((0, 10), (3600, 20), (7200, 5), (10800, 15))

# Toolkit constants from epanet2_enums.h.
EN_NODECOUNT = 0
EN_LINKCOUNT = 2
EN_LPS = 5
EN_FLOW = 8
EN_HEAD = 10
EN_STATUS = 11
EN_OPEN = 1
EN_NOSAVE = 0
EN_MAXID = 31


def require_equal(label, actual, expected):
    if actual != expected:
        raise RuntimeError(f"{label}: expected {expected!r}, got {actual!r}")


def check_error(operation, error):
    require_equal(f"EPANET {operation} error code", error, 0)


def check_close(label, actual, expected, tolerance):
    if not math.isclose(actual, expected, rel_tol=0, abs_tol=tolerance):
        raise RuntimeError(f"{label}: expected {expected} ± {tolerance}, got {actual}")
    return abs(actual - expected)


def native_rows(library, withdrawals=False):
    fixture = FIXTURE.with_name("route-withdrawals.inp") if withdrawals else FIXTURE
    api = c.CDLL(str(library.resolve()))
    project = c.c_void_p()
    version = c.c_int()
    check_error("getversion", api.EN_getversion(c.byref(version)))
    require_equal("EPANET version", version.value, 20200)
    check_error("createproject", api.EN_createproject(c.byref(project)))

    def call(operation, *args):
        check_error(operation, getattr(api, "EN_" + operation)(project, *args))

    def get_value(operation, result, *args):
        call(operation, *args, c.byref(result))
        return result.value

    def verified_index(kind, identifier):
        encoded = identifier.encode("ascii")
        index = get_value(f"get{kind}index", c.c_int(), encoded)
        stored = c.create_string_buffer(EN_MAXID + 1)
        call(f"get{kind}id", index, stored)
        require_equal(f"{kind} ID at {index}", stored.value, encoded)
        return index

    max_head_error = max_flow_error = 0.0
    rows = []
    try:
        with TemporaryDirectory() as tmp:
            call("open", bytes(fixture), bytes(Path(tmp) / "route-series.rpt"), b"")
            require_equal("flow units", get_value("getflowunits", c.c_int()), EN_LPS)
            require_equal(
                "node count", get_value("getcount", c.c_int(), EN_NODECOUNT), len(NODES)
            )
            require_equal(
                "link count", get_value("getcount", c.c_int(), EN_LINKCOUNT), len(PIPES)
            )
            nodes = {node: verified_index("node", node) for node in NODES}
            pipes = {pipe[0]: verified_index("link", pipe[0]) for pipe in PIPES}
            for pipe, start, end, *_ in PIPES:
                first, second = c.c_int(), c.c_int()
                call("getlinknodes", pipes[pipe], c.byref(first), c.byref(second))
                require_equal(
                    f"{pipe} endpoints", (first.value, second.value), (nodes[start], nodes[end])
                )

            call("openH")
            call("initH", EN_NOSAVE)
            for sample, (seconds, demand) in enumerate(SAMPLES):
                elapsed = get_value("runH", c.c_long())
                require_equal("sample time in seconds", elapsed, seconds)
                heads = [
                    get_value("getnodevalue", c.c_double(), index, EN_HEAD)
                    for index in nodes.values()
                ]
                flows = [
                    get_value("getlinkvalue", c.c_double(), index, EN_FLOW)
                    for index in pipes.values()
                ]
                expected_head = 100.0
                max_head_error = max(
                    max_head_error,
                    check_close(f"{seconds}s {NODES[0]} head", heads[0], expected_head, 1e-6),
                )
                for route_index, (pipe, start, _, length_m, diameter_m, roughness) in enumerate(PIPES):
                    require_equal(
                        f"{seconds}s {pipe} status",
                        get_value("getlinkvalue", c.c_double(), pipes[pipe], EN_STATUS),
                        EN_OPEN,
                    )
                    # 2, 3, 10 L/s demands in traversal order share one pattern.
                    rate = demand * (1.5, 1.3, 1)[route_index] if withdrawals else demand
                    expected_flow = rate if start == NODES[route_index] else -rate
                    max_flow_error = max(
                        max_flow_error,
                        check_close(
                            f"{seconds}s {pipe} flow", flows[route_index], expected_flow, 1e-6
                        ),
                    )
                    expected_head -= (
                        10.67 * length_m * (rate / 1000 / roughness) ** 1.852 / diameter_m ** 4.871
                    )
                    next_node = route_index + 1
                    max_head_error = max(
                        max_head_error,
                        check_close(
                            f"{seconds}s {NODES[next_node]} head", heads[next_node], expected_head, 0.01
                        ),
                    )
                rows.append((elapsed, *heads, *flows))
                expected_step = SAMPLES[sample + 1][0] - seconds if sample + 1 < len(SAMPLES) else 0
                require_equal("hydraulic step in seconds", get_value("nextH", c.c_long()), expected_step)
            call("closeH")
            call("close")
    finally:
        call("deleteproject")
    print(
        f"EPANET {version.value}, {len(rows)} samples; maximum independent deviations "
        f"{max_head_error:.6g} m and {max_flow_error:.6g} L/s",
        file=sys.stderr,
    )
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("library", type=Path)
    parser.add_argument("--withdrawals", action="store_true")
    args = parser.parse_args()
    rows = native_rows(args.library, args.withdrawals)
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["seconds", *(f"{node}_m" for node in NODES), *(f"{pipe[0]}_Lps" for pipe in PIPES)])
    writer.writerows(rows)
