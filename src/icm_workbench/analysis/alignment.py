from __future__ import annotations

import numpy as np
import pandas as pd

from .exclusions import interval_excluded_seconds, normalise_exclusions
from .validity import validity_summary


def _subtract_interval(start, end, exclusions):
    pieces = [(pd.Timestamp(start), pd.Timestamp(end))]
    for exc in normalise_exclusions(exclusions):
        es, ee = pd.Timestamp(exc.start), pd.Timestamp(exc.end)
        nxt = []
        for a, b in pieces:
            if ee <= a or es >= b:
                nxt.append((a, b))
                continue
            if es > a:
                nxt.append((a, min(es, b)))
            if ee < b:
                nxt.append((max(ee, a), b))
        pieces = [(a, b) for a, b in nxt if b > a]
    return pieces



def _valid_segments(df, value_col, max_gap_seconds):
    x = df[["timestamp", value_col]].copy()
    x["timestamp"] = pd.to_datetime(x["timestamp"], errors="coerce")
    x[value_col] = pd.to_numeric(x[value_col], errors="coerce")
    x = (
        x.dropna(subset=["timestamp"])
        .sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
    )
    if x.empty:
        return []
    finite = np.isfinite(pd.to_numeric(x[value_col], errors="coerce").to_numpy(dtype=float))
    invalid = pd.Series(~finite, index=x.index)
    dt = x["timestamp"].diff().dt.total_seconds()
    breaks = invalid | invalid.shift(fill_value=False) | dt.gt(float(max_gap_seconds))
    group = breaks.cumsum()
    out = []
    for _, g in x.groupby(group):
        values = pd.to_numeric(g[value_col], errors="coerce")
        keep = np.isfinite(values.to_numpy(dtype=float))
        cleaned = g.loc[keep].copy()
        if not cleaned.empty:
            out.append(cleaned)
    return out

def interpolate_without_bridging(source, target_times, value_col, max_gap_seconds):
    result = pd.Series(index=target_times, dtype=float)
    for segment in _valid_segments(source, value_col, max_gap_seconds):
        if len(segment) == 1:
            t = pd.Timestamp(segment.iloc[0]["timestamp"])
            if t in result.index:
                result.loc[t] = float(segment.iloc[0][value_col])
            continue
        s0, s1 = segment["timestamp"].iloc[0], segment["timestamp"].iloc[-1]
        wanted = target_times[(target_times >= s0) & (target_times <= s1)]
        if len(wanted) == 0:
            continue
        base = segment.set_index("timestamp")[[value_col]]
        union = base.index.union(wanted).sort_values()
        vals = (
            base.reindex(union)
            .interpolate(method="time", limit_area="inside")
            .reindex(wanted)[value_col]
        )
        result.loc[wanted] = vals.to_numpy()
    return result



def pair_series(
    observed,
    modelled,
    obs_col,
    model_col,
    max_gap_seconds=900.0,
    start=None,
    end=None,
):
    """Pair observed targets with bounded model interpolation.

    The requested analysis window clips target observations, not the source
    samples needed to bracket those targets. This preserves defensible source
    points just outside the boundary without allowing interpolation across a
    gap larger than max_gap_seconds.
    """
    obs = observed[["timestamp", obs_col]].copy()
    mod = modelled[["timestamp", model_col]].copy()
    for d, col in ((obs, obs_col), (mod, model_col)):
        d["timestamp"] = pd.to_datetime(d["timestamp"], errors="coerce")
        d[col] = pd.to_numeric(d[col], errors="coerce")
        d.dropna(subset=["timestamp"], inplace=True)
        d.sort_values("timestamp", kind="stable", inplace=True)
        d.drop_duplicates("timestamp", keep="last", inplace=True)

    obs_values = pd.to_numeric(obs[obs_col], errors="coerce").to_numpy(dtype=float)
    obs = obs.loc[np.isfinite(obs_values)].copy()
    if start is not None:
        obs = obs[obs.timestamp >= pd.Timestamp(start)]
    if end is not None:
        obs = obs[obs.timestamp <= pd.Timestamp(end)]
    if obs.empty or mod.empty:
        return pd.DataFrame(columns=["timestamp", "obs", "sim"])

    a = max(obs.timestamp.min(), mod.timestamp.min())
    b = min(obs.timestamp.max(), mod.timestamp.max())
    if b < a:
        return pd.DataFrame(columns=["timestamp", "obs", "sim"])
    obs = obs[(obs.timestamp >= a) & (obs.timestamp <= b)]
    if obs.empty:
        return pd.DataFrame(columns=["timestamp", "obs", "sim"])

    target = pd.DatetimeIndex(obs.timestamp)
    sim = interpolate_without_bridging(mod, target, model_col, max_gap_seconds)
    paired = pd.DataFrame(
        {"timestamp": target, "obs": obs[obs_col].to_numpy(), "sim": sim.to_numpy()}
    )
    finite = np.isfinite(pd.to_numeric(paired["obs"], errors="coerce")) & np.isfinite(
        pd.to_numeric(paired["sim"], errors="coerce")
    )
    return paired.loc[finite].reset_index(drop=True)

def time_coverage(
    df,
    value_col,
    start,
    end,
    max_gap_seconds=900.0,
    exclusions=(),
):
    """Return disjoint support coverage using the common validity-state contract."""
    s, e = pd.Timestamp(start), pd.Timestamp(end)
    requested = max(float((e - s).total_seconds()), 0.0)
    if requested <= 0:
        validity = validity_summary(requested_seconds=0.0, valid_seconds=0.0)
        return {
            "requested_seconds": 0.0,
            "valid_seconds": 0.0,
            "missing_seconds": 0.0,
            "unknown_seconds": 0.0,
            "excluded_seconds": 0.0,
            "uncovered_seconds": 0.0,
            "coverage_fraction": None,
            "status": "unavailable",
            "validity": validity,
        }

    exclusions = normalise_exclusions(exclusions)
    excluded_seconds = float(interval_excluded_seconds(s, e, exclusions))

    x = df[["timestamp", value_col]].copy()
    x["timestamp"] = pd.to_datetime(x.timestamp, errors="coerce")
    x[value_col] = pd.to_numeric(x[value_col], errors="coerce")
    x = (
        x.dropna(subset=["timestamp"])
        .sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
    )

    valid_seconds = 0.0
    missing_seconds = 0.0
    unknown_seconds = 0.0
    timestamps = x["timestamp"].to_numpy(dtype="datetime64[ns]")
    values = pd.to_numeric(x[value_col], errors="coerce").to_numpy(dtype=float)
    if not exclusions and len(timestamps)>1:
        # The ordinary, unexcluded case needs no per-timestep pandas objects.
        # Clip each support interval against the requested analysis window.
        t=timestamps.astype("int64")
        duration=(t[1:]-t[:-1])/1e9
        clipped=(np.minimum(t[1:], e.value)-np.maximum(t[:-1], s.value))/1e9
        clipped=np.maximum(clipped, 0.0)
        positive=duration>0
        good=positive&(duration<=float(max_gap_seconds))&np.isfinite(values[:-1])&np.isfinite(values[1:])
        valid_seconds=float(clipped[good].sum())
        missing_seconds=float(clipped[positive&(duration<=float(max_gap_seconds))&~(np.isfinite(values[:-1])&np.isfinite(values[1:]))].sum())
        unknown_seconds=float(clipped[positive&(duration>float(max_gap_seconds))].sum())
    for i in range(0 if exclusions else len(x)-1, len(x) - 1):
        t0 = pd.Timestamp(timestamps[i])
        t1 = pd.Timestamp(timestamps[i + 1])
        dt = float((t1 - t0).total_seconds())
        if dt <= 0:
            continue
        a, b = max(t0, s), min(t1, e)
        if b <= a:
            continue
        retained = (float((b - a).total_seconds()) if not exclusions else float(
            sum((q - p).total_seconds() for p, q in _subtract_interval(a, b, exclusions))
        ))
        if retained <= 0:
            continue
        v0 = values[i]
        v1 = values[i + 1]
        if dt > float(max_gap_seconds):
            unknown_seconds += retained
        elif pd.isna(v0) or pd.isna(v1):
            missing_seconds += retained
        else:
            valid_seconds += retained

    assessable = max(0.0, requested - excluded_seconds)
    uncovered_seconds = max(
        0.0,
        assessable - valid_seconds - missing_seconds - unknown_seconds,
    )
    validity = validity_summary(
        requested_seconds=requested,
        valid_seconds=valid_seconds,
        excluded_seconds=excluded_seconds,
        missing_seconds=missing_seconds,
        unknown_seconds=unknown_seconds,
        uncovered_seconds=uncovered_seconds,
    )
    return {
        "requested_seconds": requested,
        "valid_seconds": valid_seconds,
        "missing_seconds": missing_seconds,
        "unknown_seconds": validity["unknown_seconds"],
        "excluded_seconds": excluded_seconds,
        "uncovered_seconds": uncovered_seconds,
        "coverage_fraction": validity["coverage_fraction"],
        "status": validity["calculation_status"],
        "validity": validity,
    }
