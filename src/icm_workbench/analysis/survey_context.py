from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
import pandas as pd

from icm_workbench.analysis.integration import integrate_series, _subtract
from icm_workbench.analysis.validity import validity_summary


_HEADER_ALIASES = {
    "monitor": {
        "fm", "fdv", "fdvname", "fdvmonitor", "monitor", "monitorname",
        "flowmonitor", "flowmonitorname", "site", "sitename",
    },
    "rain_gauge": {
        "rg", "rgused", "raingauge", "raingaugeused", "rainfallgauge",
        "associatedrg", "associatedraingauge", "gauge",
    },
    "diameter_mm": {
        "diameter", "diametermm", "pipediameter", "pipediametermm",
        "pipediam", "pipeidmm", "diameterm", "pipediameterm", "pipeidm",
        "diametercm", "pipediametercm", "pipeidcm",
    },
    "upstream": {
        "upstream", "upstreamtrace", "upstreammonitor", "upstreammonitors",
        "upstreamflowmonitor", "upstreamflowmonitors", "upstreamfm",
    },
}


def _header_token(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(value or "").strip().lower())


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    return "" if text.lower() in {"nan", "none", "null"} else text


def _float_or_none(value: Any) -> float | None:
    text = _clean_text(value)
    if not text:
        return None
    try:
        number = float(text.replace(",", ""))
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _diameter_value_mm(value: Any, header: Any) -> tuple[float | None, str | None, bool]:
    """Resolve supported association diameter units to canonical millimetres.

    The established fm_rg_assoc convention is millimetres when the column header
    does not explicitly state a unit. Unit detection therefore requires a
    delimited/suffixed unit token; letters inside the word "diameter" must never
    be mistaken for the unit "meter".
    """
    number = _float_or_none(value)
    if number is None:
        return None, None, True

    raw_header = str(header or "").strip()
    token = _header_token(raw_header)
    lower = raw_header.lower().replace("³", "3")
    explicit = re.search(
        r"(?:^|[\s_\[(])"
        r"(mm|millimet(?:re|er)s?|cm|centimet(?:re|er)s?|m|met(?:re|er)s?|"
        r"in|inch(?:es)?|ft|feet|foot)"
        r"\s*[\])]?[\s]*$",
        lower,
    )
    unit = explicit.group(1) if explicit else None

    # Preserve compact aliases where the unit is genuinely encoded in the
    # canonicalised header. Bare Diameter/PipeDiameter remains the historical
    # millimetre convention and is labelled as an assumption for provenance.
    if unit is None:
        if token in {"diameterm", "pipediameterm", "pipeidm"}:
            unit = "m"
        elif token in {"diametercm", "pipediametercm", "pipeidcm"}:
            unit = "cm"
        elif token in {"diametermm", "pipediametermm", "pipeidmm"}:
            unit = "mm"

    if unit in {"in", "inch", "inches", "ft", "feet", "foot"}:
        return None, raw_header or None, False
    if unit in {"cm", "centimetre", "centimetres", "centimeter", "centimeters"}:
        return float(number) * 10.0, "cm", True
    if unit in {"m", "metre", "metres", "meter", "meters"}:
        return float(number) * 1000.0, "m", True
    if unit in {"mm", "millimetre", "millimetres", "millimeter", "millimeters"}:
        return float(number), "mm", True

    return float(number), "mm (assumed by fm_rg_assoc contract)", True

def _split_upstream(value: Any) -> list[str]:
    text = _clean_text(value)
    if not text:
        return []
    parts = [x.strip() for x in re.split(r"[,;\n]+", text) if x.strip()]
    seen: set[str] = set()
    out: list[str] = []
    for part in parts:
        key = _header_token(part)
        if key and key not in seen:
            seen.add(key)
            out.append(part)
    return out


def normalise_association_table(
    headers: list[Any],
    rows: list[list[Any]],
) -> dict[str, Any]:
    """Normalise the four-column fm_rg_assoc.xlsx contract.

    Header aliases are preferred. Missing/unknown headers fall back to positional
    columns 1..4: monitor, rain gauge, pipe diameter (mm), upstream flow monitors.
    Duplicate/conflicting monitor rows are surfaced; no values are silently merged.
    """
    headers = list(headers or [])
    tokens = [_header_token(x) for x in headers]
    positions: dict[str, int] = {}
    for field, aliases in _HEADER_ALIASES.items():
        positions[field] = next(
            (i for i, token in enumerate(tokens) if token in aliases),
            -1,
        )
    for field, fallback in (
        ("monitor", 0),
        ("rain_gauge", 1),
        ("diameter_mm", 2),
        ("upstream", 3),
    ):
        if positions[field] < 0 and len(headers) > fallback:
            positions[field] = fallback

    records: list[dict[str, Any]] = []
    issues: list[dict[str, Any]] = []
    by_monitor: dict[str, dict[str, Any]] = {}
    for row_index, raw in enumerate(rows or [], start=2):
        row = list(raw or [])

        def cell(field: str) -> Any:
            pos = positions[field]
            return row[pos] if pos >= 0 and pos < len(row) else None

        monitor = _clean_text(cell("monitor"))
        if not monitor:
            if any(_clean_text(x) for x in row):
                issues.append(
                    {
                        "severity": "warning",
                        "row": row_index,
                        "field": "monitor",
                        "message": "Ignored non-empty row because monitor name is blank.",
                    }
                )
            continue
        diameter_header = (
            headers[positions["diameter_mm"]]
            if positions["diameter_mm"] >= 0 and positions["diameter_mm"] < len(headers)
            else None
        )
        diameter_raw = cell("diameter_mm")
        diameter_mm, diameter_unit, diameter_unit_supported = _diameter_value_mm(
            diameter_raw, diameter_header
        )
        record = {
            "monitor": monitor,
            "rain_gauge": _clean_text(cell("rain_gauge")) or None,
            "diameter_mm": diameter_mm,
            "diameter_raw": _clean_text(diameter_raw) or None,
            "diameter_source_unit": diameter_unit,
            "upstream": _split_upstream(cell("upstream")),
            "source": "fm_rg_assoc.xlsx",
            "row": row_index,
        }
        if _clean_text(diameter_raw) and _float_or_none(diameter_raw) is None:
            issues.append(
                {
                    "severity": "warning",
                    "row": row_index,
                    "monitor": monitor,
                    "field": "diameter_mm",
                    "message": "Pipe diameter is not numeric; workbook value retained as unresolved.",
                }
            )
        elif _clean_text(diameter_raw) and not diameter_unit_supported:
            issues.append(
                {
                    "severity": "warning",
                    "row": row_index,
                    "monitor": monitor,
                    "field": "diameter_mm",
                    "message": (
                        "Pipe diameter unit is unsupported; use mm, cm or m. "
                        "Diameter is treated as unresolved."
                    ),
                }
            )
        if record["diameter_mm"] is not None and record["diameter_mm"] <= 0:
            issues.append(
                {
                    "severity": "warning",
                    "row": row_index,
                    "monitor": monitor,
                    "field": "diameter_mm",
                    "message": "Pipe diameter must be positive; value treated as unresolved.",
                }
            )
            record["diameter_mm"] = None

        key = _header_token(monitor)
        previous = by_monitor.get(key)
        if previous is not None:
            same = (
                previous.get("rain_gauge") == record.get("rain_gauge")
                and previous.get("diameter_mm") == record.get("diameter_mm")
                and [_header_token(x) for x in previous.get("upstream", [])]
                == [_header_token(x) for x in record.get("upstream", [])]
            )
            issues.append(
                {
                    "severity": "warning" if same else "error",
                    "row": row_index,
                    "monitor": monitor,
                    "field": "monitor",
                    "message": (
                        "Duplicate monitor row matches the earlier definition."
                        if same
                        else "Conflicting duplicate monitor row; first workbook row remains authoritative."
                    ),
                }
            )
            continue
        by_monitor[key] = record
        records.append(record)

    known = {_header_token(x["monitor"]): x["monitor"] for x in records}
    for record in records:
        monitor_key = _header_token(record["monitor"])
        for upstream in record["upstream"]:
            key = _header_token(upstream)
            if key == monitor_key:
                issues.append(
                    {
                        "severity": "error",
                        "row": record["row"],
                        "monitor": record["monitor"],
                        "field": "upstream",
                        "message": "Monitor cannot reference itself as an upstream monitor.",
                    }
                )
            elif key not in known:
                issues.append(
                    {
                        "severity": "warning",
                        "row": record["row"],
                        "monitor": record["monitor"],
                        "field": "upstream",
                        "message": f"Upstream monitor {upstream!r} is not defined elsewhere in the association workbook.",
                    }
                )

    return {
        "records": records,
        "issues": issues,
        "columns": {
            field: (
                headers[pos]
                if pos >= 0 and pos < len(headers)
                else None
            )
            for field, pos in positions.items()
        },
        "status": (
            "error"
            if any(x["severity"] == "error" for x in issues)
            else ("warning" if issues else "ok")
        ),
        "method": "fm-rg-association-v1",
        "precedence": "workbook-authoritative",
    }


def merge_authoritative_associations(
    records: list[dict[str, Any]],
    inferred: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Apply workbook precedence and expose conflicts with inferred source metadata."""
    inferred = inferred or {}
    inferred_by_key = {_header_token(k): v for k, v in inferred.items()}
    merged: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []

    for original in records or []:
        record = dict(original)
        source = inferred_by_key.get(_header_token(record.get("monitor")), {})
        inf_diameter = _float_or_none(source.get("diameter_mm"))
        if (
            record.get("diameter_mm") is not None
            and inf_diameter is not None
            and not math.isclose(float(record["diameter_mm"]), inf_diameter, rel_tol=0.0, abs_tol=0.5)
        ):
            conflicts.append(
                {
                    "monitor": record["monitor"],
                    "field": "diameter_mm",
                    "workbook": record["diameter_mm"],
                    "inferred": inf_diameter,
                    "resolution": "workbook",
                }
            )
        if record.get("diameter_mm") is None and inf_diameter is not None:
            record["diameter_mm_inferred"] = inf_diameter

        inf_rg = _clean_text(source.get("rain_gauge"))
        if (
            record.get("rain_gauge")
            and inf_rg
            and _header_token(record["rain_gauge"]) != _header_token(inf_rg)
        ):
            conflicts.append(
                {
                    "monitor": record["monitor"],
                    "field": "rain_gauge",
                    "workbook": record["rain_gauge"],
                    "inferred": inf_rg,
                    "resolution": "workbook",
                }
            )
        if not record.get("rain_gauge") and inf_rg:
            record["rain_gauge_inferred"] = inf_rg
        merged.append(record)

    return {
        "records": merged,
        "conflicts": conflicts,
        "precedence": "fm_rg_assoc.xlsx overrides inferred FDV/source metadata",
    }


def classify_volume_balance(
    downstream_volume_m3: float | None,
    upstream_volume_m3: float | None,
    *,
    complete: bool = True,
    amber_tolerance_percent: float = 10.0,
) -> dict[str, Any]:
    if (
        not complete
        or downstream_volume_m3 is None
        or upstream_volume_m3 is None
        or not np.isfinite(downstream_volume_m3)
        or not np.isfinite(upstream_volume_m3)
    ):
        return {
            "rag": "Grey",
            "ratio": None,
            "deficit_m3": None,
            "deficit_percent": None,
            "reason": "Incomplete assessable support.",
        }
    lhs = float(downstream_volume_m3)
    rhs = float(upstream_volume_m3)
    if rhs <= 0:
        return {
            "rag": "Grey",
            "ratio": None,
            "deficit_m3": lhs - rhs,
            "deficit_percent": None,
            "reason": "Upstream signed volume is non-positive; verify sign convention and source mapping.",
        }
    ratio = lhs / rhs
    deficit = lhs - rhs
    deficit_pct = (rhs - lhs) / rhs * 100.0
    amber_floor = 1.0 - max(0.0, float(amber_tolerance_percent)) / 100.0
    if ratio >= 1.0:
        rag = "Green"
        reason = "Downstream volume is at least the summed upstream measured volume."
    elif ratio >= amber_floor:
        rag = "Amber"
        reason = "Downstream volume is slightly below the summed upstream measured volume."
    else:
        rag = "Red"
        reason = "Downstream volume is materially below the summed upstream measured volume."
    return {
        "rag": rag,
        "ratio": float(ratio),
        "deficit_m3": float(deficit),
        "deficit_percent": float(deficit_pct),
        "reason": reason,
    }


def _normalise_flow_frame(frame: pd.DataFrame, column: str) -> pd.DataFrame:
    if frame is None or getattr(frame, "empty", True):
        return pd.DataFrame(columns=["timestamp", "flow"])
    out = frame[["timestamp", column]].copy()
    out["timestamp"] = pd.to_datetime(out["timestamp"], errors="coerce")
    out["flow"] = pd.to_numeric(out[column], errors="coerce")
    return (
        out[["timestamp", "flow"]]
        .dropna(subset=["timestamp"])
        .sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )


def _inside_exclusion(stamp: pd.Timestamp, exclusions: list[Any]) -> bool:
    for exc in exclusions or []:
        start = pd.Timestamp(getattr(exc, "start", exc.get("start") if isinstance(exc, dict) else None))
        end = pd.Timestamp(getattr(exc, "end", exc.get("end") if isinstance(exc, dict) else None))
        if pd.notna(start) and pd.notna(end) and start <= stamp < end:
            return True
    return False


def _integrate_instantaneous_no_exclusions(
    frame: pd.DataFrame,
    value_col: str,
    start: pd.Timestamp,
    end: pd.Timestamp,
    *,
    max_gap_seconds: float,
) -> dict[str, Any]:
    """Vectorised equivalent of integrate_series for the no-exclusion case.

    Volume Balance only needs instantaneous signed integration. Keeping this
    fast path local avoids changing the general integration engine while
    preserving its exact interval clipping, linear boundary interpolation,
    gap classification, uncovered support and calculation-status contract.
    """
    s, e = pd.Timestamp(start), pd.Timestamp(end)
    if e <= s:
        raise ValueError("end must be after start")
    requested_seconds = float((e - s).total_seconds())

    if frame is None or frame.empty or len(frame) < 2:
        validity = validity_summary(
            requested_seconds=requested_seconds,
            valid_seconds=0.0,
            excluded_seconds=0.0,
            unknown_seconds=0.0,
            uncovered_seconds=requested_seconds,
        )
        return {
            "integral": 0.0,
            "requested_seconds": requested_seconds,
            "valid_seconds": 0.0,
            "excluded_seconds": 0.0,
            "gap_seconds": 0.0,
            "uncovered_seconds": requested_seconds,
            "coverage_fraction": validity["coverage_fraction"],
            "status": validity["calculation_status"],
            "validity": validity,
            "semantics": "instantaneous",
        }

    ts = pd.to_datetime(frame["timestamp"], errors="coerce").to_numpy(
        dtype="datetime64[ns]"
    )
    values = pd.to_numeric(frame[value_col], errors="coerce").to_numpy(
        dtype=float
    )
    t0 = ts[:-1]
    t1 = ts[1:]
    v0 = values[:-1]
    v1 = values[1:]

    nat = np.datetime64("NaT", "ns")
    valid_ts = (~np.isnat(t0)) & (~np.isnat(t1))
    t0_ns = t0.astype("int64", copy=False)
    t1_ns = t1.astype("int64", copy=False)
    s_ns = np.datetime64(s.to_datetime64(), "ns").astype("int64")
    e_ns = np.datetime64(e.to_datetime64(), "ns").astype("int64")

    dt_ns = t1_ns - t0_ns
    positive_dt = valid_ts & (dt_ns > 0)
    a_ns = np.maximum(t0_ns, s_ns)
    b_ns = np.minimum(t1_ns, e_ns)
    support_ns = np.maximum(0, b_ns - a_ns)
    intersects = positive_dt & (support_ns > 0)

    seconds_per_ns = 1e-9
    support_seconds = support_ns.astype(np.float64) * seconds_per_ns
    dt_seconds = dt_ns.astype(np.float64) * seconds_per_ns

    invalid_pair = intersects & (
        (dt_seconds > float(max_gap_seconds))
        | ~np.isfinite(v0)
        | ~np.isfinite(v1)
    )
    valid_pair = intersects & ~invalid_pair

    gap_seconds = float(np.sum(support_seconds[invalid_pair]))
    valid_seconds = float(np.sum(support_seconds[valid_pair]))
    total = 0.0
    if bool(np.any(valid_pair)):
        dt_valid_ns = dt_ns[valid_pair].astype(np.float64)
        fp = (
            (a_ns[valid_pair] - t0_ns[valid_pair]).astype(np.float64)
            / dt_valid_ns
        )
        fq = (
            (b_ns[valid_pair] - t0_ns[valid_pair]).astype(np.float64)
            / dt_valid_ns
        )
        vv0 = v0[valid_pair]
        vv1 = v1[valid_pair]
        vp = vv0 + (vv1 - vv0) * fp
        vq = vv0 + (vv1 - vv0) * fq
        total = float(
            np.sum((vp + vq) * 0.5 * support_seconds[valid_pair])
        )

    uncovered_seconds = max(
        0.0, requested_seconds - valid_seconds - gap_seconds
    )
    validity = validity_summary(
        requested_seconds=requested_seconds,
        valid_seconds=valid_seconds,
        excluded_seconds=0.0,
        unknown_seconds=gap_seconds,
        uncovered_seconds=uncovered_seconds,
    )
    return {
        "integral": total,
        "requested_seconds": requested_seconds,
        "valid_seconds": valid_seconds,
        "excluded_seconds": 0.0,
        "gap_seconds": gap_seconds,
        "uncovered_seconds": uncovered_seconds,
        "coverage_fraction": validity["coverage_fraction"],
        "status": validity["calculation_status"],
        "validity": validity,
        "semantics": "instantaneous",
    }


def _integration_support_window(
    frame: pd.DataFrame,
    start: pd.Timestamp,
    end: pd.Timestamp,
) -> pd.DataFrame:
    """Return only rows that can contribute support to [start, end).

    integrate_series evaluates adjacent timestamp pairs. Therefore one sample
    immediately before the requested start and the first sample at/after the
    requested end are sufficient to preserve all boundary interpolation and
    support/gap semantics; every more distant pair has zero intersection with
    the requested week.
    """
    if frame is None or frame.empty or len(frame) <= 2:
        return frame
    ts = pd.to_datetime(frame["timestamp"], errors="coerce").to_numpy(
        dtype="datetime64[ns]"
    )
    start64 = np.datetime64(pd.Timestamp(start).to_datetime64(), "ns")
    end64 = np.datetime64(pd.Timestamp(end).to_datetime64(), "ns")
    left = max(0, int(np.searchsorted(ts, start64, side="left")) - 1)
    right_index = int(np.searchsorted(ts, end64, side="left"))
    right = min(len(frame), right_index + 1)
    if right <= left:
        right = min(len(frame), left + 2)
    return frame.iloc[left:right]


def _legacy_signed_volume(
    frame: pd.DataFrame,
    start: pd.Timestamp,
    end: pd.Timestamp,
    exclusions: list[Any],
) -> tuple[float | None, bool, int]:
    x = frame.loc[
        (frame["timestamp"] >= start) & (frame["timestamp"] < end)
    ].copy()
    if exclusions:
        x = x.loc[
            ~x["timestamp"].map(lambda t: _inside_exclusion(pd.Timestamp(t), exclusions))
        ]
    q = pd.to_numeric(x["flow"], errors="coerce")
    valid = x["timestamp"].notna() & q.notna()
    x = x.loc[valid].copy()
    q = pd.to_numeric(x["flow"], errors="coerce")
    n_valid = int(len(q))
    zero_issue = bool(n_valid and (q == 0.0).mean() > 0.50)
    if n_valid < 2:
        return None, zero_issue, n_valid
    t = pd.to_datetime(x["timestamp"], errors="coerce")
    dt = t.diff().dt.total_seconds().iloc[1:].to_numpy(dtype=float)
    q0 = q.iloc[:-1].to_numpy(dtype=float)
    q1 = q.iloc[1:].to_numpy(dtype=float)
    good = np.isfinite(dt) & (dt > 0)
    if not np.any(good):
        return None, zero_issue, n_valid
    volume = float(np.sum((q0[good] + q1[good]) * 0.5 * dt[good]))
    return volume, zero_issue, n_valid


def _diagnostic_recommendation(
    downstream: str,
    upstream: list[str],
    volumes: dict[str, dict[str, Any]],
    classification: dict[str, Any],
) -> tuple[str, str]:
    involved = [downstream, *upstream]
    incomplete = [
        name for name in involved
        if (volumes.get(name) or {}).get("status") != "complete"
    ]
    if incomplete:
        return (
            ", ".join(incomplete),
            "Resolve incomplete/gapped support for the listed monitor(s) before interpreting continuity. Excluded time is not treated as non-flow.",
        )

    zero_issue = [
        name for name in involved if bool((volumes.get(name) or {}).get("zero_issue"))
    ]
    rag = classification.get("rag")
    if rag == "Green":
        return (
            "No specific monitor indicated",
            "No measured volume deficit is indicated. A downstream excess may reflect legitimate lateral/unmonitored inflow; investigate only if the magnitude is implausible.",
        )

    downstream_zero = downstream in zero_issue
    upstream_values = [
        (name, float((volumes.get(name) or {}).get("volume_m3") or 0.0))
        for name in upstream
    ]
    dominant = max(upstream_values, key=lambda x: x[1], default=(None, 0.0))[0]
    if downstream_zero:
        source = downstream
        evidence = "Downstream monitor has >50% exact-zero valid flow values in this week."
    elif dominant:
        source = f"{dominant} (largest upstream contributor; not proof of fault)"
        evidence = "No direct single-monitor fault is proven by the balance alone."
    else:
        source = "Downstream/upstream measurement set"
        evidence = "The balance alone cannot isolate a single monitor."

    deficit = classification.get("deficit_percent")
    if rag == "Red":
        action = (
            f"Measured downstream volume is {deficit:.1f}% below the upstream sum. "
            if deficit is not None
            else "Measured downstream volume is materially below the upstream sum. "
        )
    else:
        action = (
            f"Measured downstream volume is {deficit:.1f}% below the upstream sum and within the Amber tolerance. "
            if deficit is not None
            else "Measured downstream volume is slightly below the upstream sum. "
        )
    return (
        source,
        action
        + evidence
        + " Check source QA, monitor zero/flatline behaviour, clock alignment, sign convention and sensor/installation performance before attributing the imbalance. Lateral and unmonitored inflows mean this is a diagnostic, not a closed-system mass balance.",
    )


def _merge_support(intervals: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """Canonical half-open intervals; adjacent valid sample pairs share support."""
    merged: list[tuple[int, int]] = []
    for a, b in sorted(intervals):
        if b <= a:
            continue
        if merged and a <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
        else:
            merged.append((a, b))
    return merged


def _intersect_support(left: list[tuple[int, int]], right: list[tuple[int, int]]) -> list[tuple[int, int]]:
    out = []
    i = j = 0
    while i < len(left) and j < len(right):
        a, b = max(left[i][0], right[j][0]), min(left[i][1], right[j][1])
        if b > a:
            out.append((a, b))
        if left[i][1] <= right[j][1]:
            i += 1
        else:
            j += 1
    return _merge_support(out)


def _flow_support_pieces(frame: pd.DataFrame, start: pd.Timestamp, end: pd.Timestamp,
                         exclusions: list[Any], max_gap_seconds: float) -> list[tuple[int, int, float, float]]:
    """Signed linear pairs, with identical finite/gap/exclusion rules to integrate_series.

    Keep endpoint values on each clipped piece: later common-mask clipping must
    interpolate the original pair, rather than stitch over missing/excluded time.
    """
    pieces = []
    samples = list(frame.itertuples(index=False, name=None))
    for (t0, v0), (t1, v1) in zip(samples, samples[1:]):
        seconds = (t1 - t0).total_seconds()
        if seconds <= 0 or seconds > max_gap_seconds or not np.isfinite(v0) or not np.isfinite(v1):
            continue
        a, b = max(t0, start), min(t1, end)
        if b <= a:
            continue
        for x, y in _subtract(a, b, exclusions):
            vx = v0 + (v1 - v0) * ((x - t0).total_seconds() / seconds)
            vy = v0 + (v1 - v0) * ((y - t0).total_seconds() / seconds)
            pieces.append((x.value, y.value, float(vx), float(vy)))
    return pieces


def _common_integral(pieces: list[tuple[int, int, float, float]], intervals: list[tuple[int, int]]) -> float:
    total = 0.0
    i = j = 0
    while i < len(pieces) and j < len(intervals):
        p, q, vp, vq = pieces[i]
        a, b = max(p, intervals[j][0]), min(q, intervals[j][1])
        if b > a:
            va = vp + (vq - vp) * ((a - p) / (q - p))
            vb = vp + (vq - vp) * ((b - p) / (q - p))
            total += (va + vb) * 0.5 * ((b - a) / 1e9)
        if q <= intervals[j][1]:
            i += 1
        else:
            j += 1
    return float(total)


def survey_volume_balance(
    flows: dict[str, pd.DataFrame],
    associations: list[dict[str, Any]],
    *,
    start: Any = None,
    end: Any = None,
    exclusions: list[Any] | None = None,
    exclusions_by_monitor: dict[str, list[Any]] | None = None,
    max_gap_seconds: float = 900.0,
    amber_tolerance_percent: float = 10.0,
) -> dict[str, Any]:
    """Weekly W-SUN FSAT parity plus support-aware continuity diagnostic."""
    exclusions = list(exclusions or [])
    exclusions_by_monitor = {
        str(name): list(items or [])
        for name, items in (exclusions_by_monitor or {}).items()
    }
    flow_frames = {
        str(name): _normalise_flow_frame(frame, "flow")
        for name, frame in (flows or {}).items()
    }
    timestamps = [
        x["timestamp"]
        for x in flow_frames.values()
        if x is not None and not x.empty
    ]
    if not timestamps:
        return {
            "rows": [],
            "monitor_weeks": [],
            "summary": {"Green": 0, "Amber": 0, "Red": 0, "Grey": 0},
            "method": "weekly-volume-balance-v3-common-support",
            "reason": "No mapped flow data available.",
        }
    all_ts = pd.concat(timestamps, ignore_index=True).dropna()
    domain_start = pd.Timestamp(start) if start else pd.Timestamp(all_ts.min())
    domain_end = pd.Timestamp(end) if end else pd.Timestamp(all_ts.max())
    if domain_end <= domain_start:
        raise ValueError("Analysis end must be after analysis start.")

    first_period = domain_start.to_period("W-SUN")
    last_period = domain_end.to_period("W-SUN")
    periods = pd.period_range(first_period, last_period, freq="W-SUN")

    monitor_weeks: list[dict[str, Any]] = []
    rows: list[dict[str, Any]] = []
    summary = {"Green": 0, "Amber": 0, "Red": 0, "Grey": 0}

    assoc_by_monitor = {str(x.get("monitor")): x for x in associations or []}
    for period in periods:
        week_start = max(pd.Timestamp(period.start_time), domain_start)
        week_end = min(pd.Timestamp(period.end_time).floor("D") + pd.Timedelta(days=1), domain_end)
        if week_end <= week_start:
            continue
        week_volumes: dict[str, dict[str, Any]] = {}
        source_pieces = {}
        retained_support = {}
        for monitor, frame in flow_frames.items():
            monitor_exclusions = exclusions_by_monitor.get(monitor, exclusions)
            legacy_volume, zero_issue, n_valid = _legacy_signed_volume(
                frame, week_start, week_end, monitor_exclusions
            )
            support_frame = _integration_support_window(
                frame, week_start, week_end
            )
            result = (
                _integrate_instantaneous_no_exclusions(
                    support_frame,
                    "flow",
                    week_start,
                    week_end,
                    max_gap_seconds=float(max_gap_seconds),
                )
                if not monitor_exclusions
                else integrate_series(
                    support_frame,
                    "flow",
                    week_start,
                    week_end,
                    semantics="instantaneous",
                    max_gap_seconds=float(max_gap_seconds),
                    exclusions=monitor_exclusions,
                )
            )
            source_pieces[monitor] = _flow_support_pieces(
                support_frame, week_start, week_end, monitor_exclusions, float(max_gap_seconds)
            )
            retained_support[monitor] = [(a.value, b.value) for a, b in _subtract(week_start, week_end, monitor_exclusions)]
            volume = float(result["integral"]) if result.get("valid_seconds", 0.0) > 0 else None
            rec = {
                "week_ending": pd.Timestamp(period.end_time).floor("D"),
                "monitor": monitor,
                "volume_m3": volume,
                "legacy_volume_m3": legacy_volume,
                "zero_issue": zero_issue,
                "n_valid": n_valid,
                "coverage_fraction": result.get("coverage_fraction"),
                "requested_seconds": result.get("requested_seconds"),
                "requested_coverage_fraction": (float(result.get("valid_seconds", 0.0)) / float(result["requested_seconds"])),
                "status": result.get("status"),
                "valid_seconds": result.get("valid_seconds"),
                "gap_seconds": result.get("gap_seconds"),
                "excluded_seconds": result.get("excluded_seconds"),
                "uncovered_seconds": result.get("uncovered_seconds"),
            }
            week_volumes[monitor] = rec
            monitor_weeks.append(dict(rec))

        for downstream, assoc in assoc_by_monitor.items():
            upstream = [str(x) for x in assoc.get("upstream", []) if str(x)]
            if not upstream:
                continue
            requested_seconds = float((week_end - week_start).total_seconds())
            common = [(week_start.value, week_end.value)]
            eligible = list(common)
            required = [downstream, *upstream]
            for name in required:
                common = _intersect_support(common, _merge_support([(a, b) for a, b, _, _ in source_pieces.get(name, [])]))
                eligible = _intersect_support(eligible, retained_support.get(name, []))
            common_seconds = sum((b - a) / 1e9 for a, b in common)
            eligible_seconds = sum((b - a) / 1e9 for a, b in eligible)
            same_retained_basis = all(retained_support.get(name) == retained_support.get(downstream) for name in required)
            formal_eligible = False
            decision_basis = "incomplete-common-support"
            down = week_volumes.get(downstream)
            ups = [week_volumes.get(name) for name in upstream]
            if down is None or any(x is None for x in ups):
                missing = [downstream] if down is None else []
                missing += [name for name, item in zip(upstream, ups) if item is None]
                classification = classify_volume_balance(None, None, complete=False)
                source, recommendation = (
                    ", ".join(missing),
                    "Map/load the missing flow monitor source(s) before interpreting continuity.",
                )
                lhs = rhs = None
                legacy_status = "NA"
                coverage = None
            else:
                lhs = _common_integral(source_pieces[downstream], common) if common_seconds > 0 else None
                rhs = sum(_common_integral(source_pieces[name], common) for name in upstream) if common_seconds > 0 else None
                formal_eligible = bool(
                    same_retained_basis and common_seconds > 0
                    and abs(common_seconds - eligible_seconds) < 1e-6
                    and all(week_volumes[name].get("status") == "complete" for name in required)
                )
                decision_basis = ("complete-approved-retained-period" if formal_eligible
                                  else "unapproved-common-period" if not same_retained_basis
                                  else "incomplete-common-support")
                # Retain the partial-window ratio, but it cannot authorise a
                # whole requested/retained-period decision by itself.
                classification = classify_volume_balance(
                    lhs, rhs, complete=common_seconds > 0,
                    amber_tolerance_percent=amber_tolerance_percent,
                )
                if not formal_eligible:
                    classification["rag"] = "Grey"
                    classification["reason"] = ("No common valid support; no continuity diagnostic is available. Review source data and exclusions."
                                                if common_seconds == 0 else "Common valid intervals support a diagnostic only; source exclusions differ. Align and approve the retained basis before formal screening."
                                                if not same_retained_basis else "Incomplete common valid support; formal screening withheld.")
                else:
                    classification["reason"] += " Retained-period screening over the same approved support; not a whole-week decision beyond that basis."
                legacy_lhs = down.get("legacy_volume_m3")
                legacy_rhs_values = [x.get("legacy_volume_m3") for x in ups]
                if legacy_lhs is None or any(x is None for x in legacy_rhs_values):
                    legacy_status = "NA"
                else:
                    legacy_rhs = float(sum(float(x) for x in legacy_rhs_values))
                    legacy_status = "OK" if float(legacy_lhs) >= legacy_rhs else "Not OK"
                    if down.get("zero_issue") or any(x.get("zero_issue") for x in ups):
                        legacy_status += "*"
                if formal_eligible and classification["rag"] != "Grey":
                    source, recommendation = _diagnostic_recommendation(downstream, upstream, week_volumes, classification)
                else:
                    source, recommendation = "Common support requires review", classification["reason"]
                coverage = min(float(week_volumes[name].get("coverage_fraction") or 0.0) for name in required)

            rag = classification["rag"]
            summary[rag] = summary.get(rag, 0) + 1
            rows.append(
                {
                    "week_ending": pd.Timestamp(period.end_time).floor("D"),
                    "downstream_monitor": downstream,
                    "upstream_monitors": upstream,
                    "downstream_volume_m3": lhs,
                    "upstream_sum_m3": rhs,
                    "balance_ratio": classification.get("ratio"),
                    "deficit_m3": classification.get("deficit_m3"),
                    "deficit_percent": classification.get("deficit_percent"),
                    "legacy_fsat_status": legacy_status,
                    "rag": rag,
                    "rag_reason": classification.get("reason"),
                    "minimum_coverage_fraction": coverage,
                    "requested_seconds": requested_seconds,
                    "common_valid_seconds": common_seconds,
                    "eligible_retained_seconds": eligible_seconds,
                    "requested_coverage_fraction": common_seconds / requested_seconds,
                    "retained_coverage_fraction": common_seconds / eligible_seconds if eligible_seconds > 0 else None,
                    "formal_decision_eligible": formal_eligible,
                    "decision_basis": decision_basis,
                    "common_valid_intervals": [{"start": pd.Timestamp(a), "end": pd.Timestamp(b)} for a, b in common],
                    "source_support": {name: dict(week_volumes[name]) for name in required if name in week_volumes},
                    "likely_source": source,
                    "recommendation": recommendation,
                    "workbook_diameter_mm": assoc.get("diameter_mm"),
                    "mapped_rain_gauge": assoc.get("rain_gauge"),
                }
            )

    return {
        "rows": rows,
        "monitor_weeks": monitor_weeks,
        "summary": summary,
        "period": {"start": domain_start, "end": domain_end},
        "criteria": {
            "week_grouping": "W-SUN",
            "legacy_method": "signed trapezoidal integration; OK when downstream >= summed upstream; * when any involved monitor has >50% exact-zero valid flow values",
            "enhanced_method": "signed actual-timestep integration on the intersection of all required station valid intervals after source exclusions; formal RAG requires complete identical approved retained support",
            "green": "balance ratio >= 1.00",
            "amber": f"{1.0 - float(amber_tolerance_percent) / 100.0:.3f} <= ratio < 1.00",
            "red": f"ratio < {1.0 - float(amber_tolerance_percent) / 100.0:.3f}",
            "grey": "incomplete/unsupported calculation",
            "amber_tolerance_percent": float(amber_tolerance_percent),
        },
        "method": "weekly-volume-balance-v3-common-support",
        "caveat": "Diagnostic continuity check only. Lateral inflows, unmonitored branches, storage and timing effects mean it is not a closed-system mass balance.",
    }


def _indexed_series(
    hydraulic: pd.DataFrame,
    column: str | None,
) -> pd.Series:
    if not column or column not in hydraulic.columns:
        return pd.Series(dtype=float)
    x = hydraulic[["timestamp", column]].copy()
    x["timestamp"] = pd.to_datetime(x["timestamp"], errors="coerce")
    x[column] = pd.to_numeric(x[column], errors="coerce")
    x = (
        x.dropna(subset=["timestamp"])
        .sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
    )
    return pd.Series(x[column].to_numpy(dtype=float), index=x["timestamp"])


def _mask_exclusions_series(series: pd.Series, exclusions: list[Any]) -> pd.Series:
    if series.empty or not exclusions:
        return series
    out = series.copy()
    for exc in exclusions:
        start = pd.Timestamp(getattr(exc, "start", exc.get("start") if isinstance(exc, dict) else None))
        end = pd.Timestamp(getattr(exc, "end", exc.get("end") if isinstance(exc, dict) else None))
        if pd.notna(start) and pd.notna(end):
            out.loc[(out.index >= start) & (out.index < end)] = np.nan
    return out


def _longest_flatline(series: pd.Series, tolerance: float, expected_step_min: float) -> float:
    if series.empty:
        return 0.0
    x = series.sort_index()
    longest = current = 0.0
    previous_time = None
    previous_value = None
    for stamp, value in x.items():
        if (
            previous_time is not None
            and np.isfinite(previous_value)
            and np.isfinite(value)
        ):
            dt = float((pd.Timestamp(stamp) - pd.Timestamp(previous_time)).total_seconds() / 60.0)
            same = (
                dt > 0
                and dt <= max(expected_step_min * 3.0, expected_step_min + 1.0)
                and abs(float(value) - float(previous_value)) <= tolerance
            )
            current = current + dt if same else 0.0
            longest = max(longest, current)
        else:
            current = 0.0
        previous_time = stamp
        previous_value = value
    return float(longest)


def _full_event_window_support(
    series: pd.Series, start: pd.Timestamp, end: pd.Timestamp,
    interval_min: float, *, nonnegative: bool = False, maximum_gap_seconds: float | None = None,
) -> bool:
    """Require finite, gap-bounded source observations bracketing the window.

    Missing/excluded samples are already represented as NaN. The existing
    survey gap convention allows at most 1.5 nominal sample intervals.
    Rainfall must also be nonnegative. This is a support guard, not a change
    to the established FSAT depth/response ratio or dry-window mean formulas.
    """
    if series.empty or not np.isfinite(interval_min) or interval_min <= 0:
        return False
    left = int(series.index.searchsorted(start, side="right")) - 1
    right = int(series.index.searchsorted(end, side="left"))
    if left < 0 or right >= len(series) or right <= left:
        return False
    block = series.iloc[left:right + 1]
    values = block.to_numpy(dtype=float)
    if not bool(np.isfinite(values).all()):
        return False
    if nonnegative and bool((values < 0).any()):
        return False
    gaps_seconds = (block.index[1:] - block.index[:-1]).total_seconds().to_numpy()
    max_gap = float(interval_min) * 90.0
    if maximum_gap_seconds is not None:
        if not np.isfinite(maximum_gap_seconds) or maximum_gap_seconds <= 0:
            return False
        max_gap = min(max_gap, float(maximum_gap_seconds))
    return bool((gaps_seconds > 0).all() and
                (gaps_seconds <= max_gap + 1e-6).all())



def _event_series_step(series: pd.Series) -> float:
    if len(series.index) < 2:
        return float("nan")
    gaps = (series.index[1:] - series.index[:-1]).total_seconds().to_numpy() / 60.0
    gaps = gaps[(gaps > 0) & np.isfinite(gaps)]
    return float(np.median(gaps)) if gaps.size else float("nan")


def _event_nearest_observation(
    series: pd.Series, instant: pd.Timestamp, step_min: float,
) -> tuple[float | None, pd.Timestamp | None, float | None, bool]:
    """Keep observed nearest value for diagnostics; qualify only within half a sample.

    An excluded sample at the intended timestamp cannot be silently bridged.
    """
    valid = series[np.isfinite(series.to_numpy(dtype=float))]
    if valid.empty:
        return None, None, None, False
    loc = valid.index.get_indexer([instant], method="nearest")[0]
    stamp = pd.Timestamp(valid.index[loc])
    offset = abs(float((stamp - instant).total_seconds()))
    # Check the nearest sample on the actual source grid as well: an excluded
    # or invalid exact/nearer sample does not become a supported interpolation.
    source_loc = series.index.get_indexer([instant], method="nearest")[0]
    aligned = bool(np.isfinite(step_min) and step_min > 0
                   and offset <= step_min * 30.0 + 1e-6
                   and np.isfinite(series.iloc[source_loc]))
    return float(valid.iloc[loc]), stamp, offset, aligned

def fsat_event_response_assessment(
    hydraulic: pd.DataFrame,
    rain_frame: pd.DataFrame,
    *,
    rain_col: str,
    rain_interval_min: float | None,
    diameter_mm: float | None,
    network_wapug_events: list[dict[str, Any]] | None,
    depth_col: str | None = None,
    velocity_col: str | None = None,
    flow_col: str | None = None,
    monitor_type: str = "FM",
    start: Any = None,
    end: Any = None,
    exclusions: list[Any] | None = None,
    rain_exclusions: list[Any] | None = None,
    channel_exclusions: dict[str, list[Any]] | None = None,
    native_channels: dict[str, pd.DataFrame] | None = None,
    max_gap_seconds: float = 900.0,
) -> dict[str, Any]:
    """Port FSAT Event Response diameter gates and derived criteria."""
    hydraulic_exclusions = list(exclusions or [])
    channel_exclusions = {
        str(name): list(items or [])
        for name, items in (channel_exclusions or {}).items()
    }
    rainfall_exclusions = (
        hydraulic_exclusions
        if rain_exclusions is None
        else list(rain_exclusions or [])
    )
    if hydraulic is None or getattr(hydraulic, "empty", True):
        return {"rows": [], "reason": "Hydraulic data unavailable.", "method": "fsat-event-response-v60-browser-window-support-v4"}
    rain = rain_frame[["timestamp", rain_col]].copy()
    rain["timestamp"] = pd.to_datetime(rain["timestamp"], errors="coerce")
    rain[rain_col] = pd.to_numeric(rain[rain_col], errors="coerce")
    rain = (
        rain.dropna(subset=["timestamp"])
        .sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
    )
    rain_series = pd.Series(rain[rain_col].to_numpy(dtype=float), index=rain["timestamp"])
    rain_series = _mask_exclusions_series(rain_series, rainfall_exclusions)
    # Nonfinite values are missing support, not raw candidate maxima.
    rain_series = rain_series.where(np.isfinite(rain_series))
    interval = float(rain_interval_min or 2.0)
    rain_increment = rain_series * interval / 60.0

    native_channels = native_channels or {}
    depth = _mask_exclusions_series(
        _indexed_series(native_channels.get("depth", hydraulic), depth_col),
        [*hydraulic_exclusions, *channel_exclusions.get("depth", [])],
    )
    velocity = _mask_exclusions_series(
        _indexed_series(native_channels.get("velocity", hydraulic), velocity_col),
        [*hydraulic_exclusions, *channel_exclusions.get("velocity", [])],
    )
    flow = _mask_exclusions_series(
        _indexed_series(native_channels.get("flow", hydraulic), flow_col),
        [*hydraulic_exclusions, *channel_exclusions.get("flow", [])],
    )
    depth = depth.where(np.isfinite(depth))
    velocity = velocity.where(np.isfinite(velocity))
    flow = flow.where(np.isfinite(flow))
    depth_step, velocity_step, flow_step = (_event_series_step(series) for series in (depth, velocity, flow))
    type_name = monitor_type.upper()
    velocity_applicable = type_name in {"FM", "SM"}
    flow_monitor = velocity_applicable


    events = list(network_wapug_events or [])
    if start:
        s = pd.Timestamp(start)
        events = [e for e in events if pd.Timestamp(e["end"]) >= s]
    if end:
        emax = pd.Timestamp(end)
        events = [e for e in events if pd.Timestamp(e["start"]) <= emax]

    diameter = _float_or_none(diameter_mm)
    rows: list[dict[str, Any]] = []
    for event in events:
        t0, t1 = pd.Timestamp(event["start"]), pd.Timestamp(event["end"])
        rain_event = rain_series.loc[t0:t1].dropna()
        peak_rain_time = (
            rain_event.idxmax()
            if not rain_event.empty and float(rain_event.max()) > 0.0
            else None
        )
        row: dict[str, Any] = {
            "event": event.get("event"),
            "event_start": t0,
            "event_end": t1,
            "network_wapug": bool(event.get("qualifies_network_wapug", True)),
            "operational_gauges": event.get("operational_gauges"),
            "spatial_cv_percent": event.get("spatial_cv_percent"),
            "diameter_mm": diameter,
            "rain_peak_time": peak_rain_time,
            "depth_velocity_response": "No (DQ: No)",
            "response_window_start": None,
            "response_window_end": None,
            "response_window_support_complete": False,
            "rain_event_support_complete": False,
            "depth_response_support_complete": False,
            "velocity_response_support_complete": False if velocity_applicable else None,
            "depth_velocity_support_complete": False,
            "q_peak_window_support_complete": False if flow_monitor and diameter is not None and diameter >= 300.0 else None,
            "q_peak_time": None,
            "depth_at_peak_sample_time": None,
            "depth_at_peak_offset_seconds": None,
            "depth_at_peak_alignment_complete": None,
            "q_initial_sample_time": None,
            "q_initial_offset_seconds": None,
            "q_initial_alignment_complete": None,
            "observed_min_depth_pass": None,
            "observed_response_ratio_pass": None,
            "min_depth_at_peak_flow_m": None,
            "min_depth_threshold_m": None,
            "min_depth_pass": None,
            "response_ratio": None,
            "response_ratio_threshold": None,
            "response_ratio_pass": None,
            "q_peak_m3s": None,
            "q_initial_m3s": None,
            "q_dwf_m3s": None,
            "q_dwf_window_start": None,
            "q_dwf_window_end": None,
            "q_dwf_support_complete": None,
            "comments": [],
        }
        if peak_rain_time is None:
            row["comments"].append("No mapped rain peak in event window.")
            rows.append(row)
            continue

        response_end = peak_rain_time + pd.Timedelta(hours=18)
        response_antecedent = peak_rain_time - pd.Timedelta(hours=1)
        row["response_window_start"] = peak_rain_time
        row["response_window_end"] = response_end
        row["rain_event_support_complete"] = _full_event_window_support(
            rain_series, t0, t1, interval, nonnegative=True)
        row["depth_response_support_complete"] = _full_event_window_support(
            depth, response_antecedent, response_end, depth_step, maximum_gap_seconds=max_gap_seconds)
        if velocity_applicable:
            row["velocity_response_support_complete"] = _full_event_window_support(
                velocity, response_antecedent, response_end, velocity_step, maximum_gap_seconds=max_gap_seconds)
        row["depth_velocity_support_complete"] = bool(
            row["rain_event_support_complete"] and row["depth_response_support_complete"]
            and (not velocity_applicable or row["velocity_response_support_complete"]))
        if row["q_peak_window_support_complete"] is not None:
            row["q_peak_window_support_complete"] = _full_event_window_support(
                flow, peak_rain_time, response_end, flow_step, maximum_gap_seconds=max_gap_seconds)
        row["response_window_support_complete"] = bool(
            row["depth_velocity_support_complete"]
            and row["q_peak_window_support_complete"] is not False)
        if not row["rain_event_support_complete"]:
            row["comments"].append("Mapped rainfall event window has incomplete, excluded or invalid support; observed rain peak is diagnostic.")
        if not row["depth_velocity_support_complete"]:
            row["comments"].append("Incomplete depth/velocity or mapped rain support for the 1 h antecedent and 18 h response window under the applied hydraulic gap limit; observed D/V response is diagnostic only.")
        if row["q_peak_window_support_complete"] is False:
            row["comments"].append("Incomplete flow support in the 18 h response window under the applied hydraulic gap limit; observed peak and peak-derived criteria are diagnostic only.")
        linked_depth = linked_velocity = False
        dq_skip_depth = dq_skip_velocity = False
        if not depth.empty:
            depth_window = depth.loc[peak_rain_time:response_end]
            flat = _longest_flatline(depth_window, 1e-4, depth_step)
            dq_skip_depth = bool(flat >= 60.0 and flat / (18.0 * 60.0) >= 0.50)
            if not dq_skip_depth:
                antecedent = depth.loc[
                    max(depth.index.min(), peak_rain_time - pd.Timedelta(hours=1)):peak_rain_time
                ].dropna()
                post = depth.loc[peak_rain_time:response_end].dropna()
                if not antecedent.empty and not post.empty:
                    linked_depth = float(post.max() - antecedent.min()) >= 0.10

        if monitor_type.upper() in {"FM", "SM"} and not velocity.empty:
            velocity_window = velocity.loc[peak_rain_time:response_end]
            flat = _longest_flatline(velocity_window, 1e-3, velocity_step)
            dq_skip_velocity = bool(flat >= 60.0 and flat / (18.0 * 60.0) >= 0.50)
            if not dq_skip_velocity:
                antecedent = velocity.loc[
                    max(velocity.index.min(), peak_rain_time - pd.Timedelta(hours=1)):peak_rain_time
                ].dropna()
                post = velocity.loc[peak_rain_time:response_end].dropna()
                if not antecedent.empty and not post.empty:
                    linked_velocity = float(post.max() - antecedent.min()) >= 0.15

        if monitor_type.upper() in {"DM", "RM"}:
            linked_velocity = False
        if linked_depth or linked_velocity:
            tag = "D+V" if linked_depth and linked_velocity else ("D" if linked_depth else "V")
            row["depth_velocity_response"] = f"Yes ({tag})"
        else:
            dq_any = bool(
                (not linked_depth and dq_skip_depth)
                or (
                    monitor_type.upper() in {"FM", "SM"}
                    and not linked_velocity
                    and dq_skip_velocity
                )
            )
            row["depth_velocity_response"] = f"No (DQ: {'Yes' if dq_any else 'No'})"

        if not flow_monitor or diameter is None or diameter < 300.0:
            row["comments"].append(
                "Derived Min D / response-ratio criteria not evaluated: "
                + ("depth-only monitor." if not flow_monitor else
                   "missing pipe diameter." if diameter is None else "pipe diameter < 300 mm.")
            )
            rows.append(row)
            continue
        flow_window = flow.loc[peak_rain_time:response_end].dropna() if not flow.empty else pd.Series(dtype=float)
        if (
            flow_window.empty
            or float(flow_window.max() - flow_window.min()) <= 1e-9
            or float(flow_window.abs().max()) <= 0.005
        ):
            row["comments"].append("Flow missing/flat/near-zero in the 0–18 h window after rain peak.")
            rows.append(row)
            continue

        peak_flow_time = flow_window.idxmax()
        q_peak = float(flow_window.max())
        row["q_peak_m3s"] = q_peak
        row["q_peak_time"] = peak_flow_time
        d_at, d_stamp, d_offset, d_aligned = _event_nearest_observation(depth, peak_flow_time, depth_step)
        row["depth_at_peak_sample_time"] = d_stamp
        row["depth_at_peak_offset_seconds"] = d_offset
        row["depth_at_peak_alignment_complete"] = d_aligned
        if d_at is not None:
            threshold_d = 0.150 if diameter <= 900.0 else 0.300
            row["min_depth_at_peak_flow_m"] = d_at
            row["min_depth_threshold_m"] = threshold_d
            row["observed_min_depth_pass"] = bool(d_at >= threshold_d)
            if row["rain_event_support_complete"] and row["q_peak_window_support_complete"] and d_aligned:
                row["min_depth_pass"] = row["observed_min_depth_pass"]
        if not d_aligned:
            row["comments"].append("Depth observation is not aligned to the observed flow peak within half a nominal depth interval; minimum-depth criterion withheld.")

        q_initial, initial_stamp, initial_offset, initial_aligned = _event_nearest_observation(flow, t0, flow_step)
        row["q_initial_m3s"] = q_initial
        row["q_initial_sample_time"] = initial_stamp
        row["q_initial_offset_seconds"] = initial_offset
        row["q_initial_alignment_complete"] = initial_aligned
        if not initial_aligned:
            row["comments"].append("Initial flow observation is not aligned to event start within half a nominal flow interval; response-ratio criterion withheld.")

        steps = max(1, int(np.ceil(12.0 * 60.0 / max(interval, 1e-6))))
        wet_mask = (rain_increment.fillna(0.0) >= 0.05).astype(int).rolling(
            window=steps, min_periods=1
        ).sum() > 0
        q_dwf = None
        row["q_dwf_support_complete"] = False
        for back_h in range(0, 14 * 24 + 1):
            candidate_end = t0 - pd.Timedelta(hours=back_h)
            candidate_start = candidate_end - pd.Timedelta(hours=24)
            # The 12 h wet mask has an antecedent dependency. Without a full
            # source window it can look dry merely because rainfall is missing.
            antecedent_start = candidate_start - pd.Timedelta(hours=12)
            # Earlier candidates cannot recover missing antecedent source support.
            if rain_series.empty or flow.empty or antecedent_start < rain_series.index[0] or candidate_start < flow.index[0]:
                break
            if not _full_event_window_support(rain_series, antecedent_start, candidate_end, interval, nonnegative=True):
                continue
            if not _full_event_window_support(flow, candidate_start, candidate_end, flow_step, maximum_gap_seconds=max_gap_seconds):
                continue
            wet = wet_mask.loc[candidate_start:candidate_end]
            if wet.empty or bool(wet.any()):
                continue
            q = flow.loc[candidate_start:candidate_end].dropna()
            if q.empty:
                continue
            candidate = float(q.mean())
            if np.isfinite(candidate) and candidate > 0.0:
                q_dwf = candidate
                row["q_dwf_window_start"] = candidate_start
                row["q_dwf_window_end"] = candidate_end
                row["q_dwf_support_complete"] = True
                break
        row["q_dwf_m3s"] = q_dwf

        if q_dwf is None:
            row["comments"].append("No fully supported dry 24 h DWF window with complete 12 h antecedent rainfall found within 14 days before the event.")
        elif row["q_initial_m3s"] is None:
            row["comments"].append("Initial flow unavailable at event start.")
        else:
            ratio = (q_peak - float(row["q_initial_m3s"])) / float(q_dwf)
            threshold_r = 5.0 if diameter <= 900.0 else 3.0
            row["response_ratio"] = float(ratio)
            row["response_ratio_threshold"] = threshold_r
            row["observed_response_ratio_pass"] = bool(ratio >= threshold_r)
            if row["rain_event_support_complete"] and row["q_peak_window_support_complete"] and row["q_initial_alignment_complete"]:
                row["response_ratio_pass"] = row["observed_response_ratio_pass"]
        rows.append(row)

    return {
        "rows": rows,
        "criteria": {
            "diameter_gate_mm": 300.0,
            "min_depth_threshold_300_to_900_mm_m": 0.150,
            "min_depth_threshold_over_900_mm_m": 0.300,
            "response_ratio_threshold_300_to_900_mm": 5.0,
            "response_ratio_threshold_over_900_mm": 3.0,
            "response_window_hours": 18.0,
            "response_antecedent_hours": 1.0,
            "response_window_support": "finite, gap-bounded mapped event rainfall and applicable hydraulic channels; peak-derived criteria require complete flow window and aligned observations",
            "hydraulic_max_gap_seconds": max_gap_seconds,
            "hydraulic_gap_rule": "minimum of applied maximum gap and 1.5 nominal hydraulic sample intervals; rainfall uses its own interval support",
            "point_alignment": "nearest finite observation within half a nominal interval, with nearest source sample valid",
            "dwf_search_days": 14,
            "dwf_window_hours": 24,
            "dwf_antecedent_rainfall_hours": 12,
            "dwf_window_support": "finite gap-bounded flow (24 h) and rainfall (24 h + 12 h antecedent)",
            "raw_depth_rise_threshold_m": 0.10,
            "raw_velocity_rise_threshold_m_s": 0.15,
        },
        "exclusion_policy": {
            "hydraulic_exclusion_count": len(hydraulic_exclusions),
            "rainfall_exclusion_count": len(rainfall_exclusions),
            "scoped": True,
        },
        "method": "fsat-event-response-v60-browser-window-support-v4",
        "method_note": "Min D and response-ratio thresholds are ported from fdv_weekly_assessment_irish_water_v60.py. Raw D/V response thresholds are used because browser-loaded FDV sources do not carry the companion workbook residual columns.",
    }
