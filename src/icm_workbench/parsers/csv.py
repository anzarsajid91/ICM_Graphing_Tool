from __future__ import annotations
import csv
import io
import re
from pathlib import Path
import pandas as pd
from .common import ParsedData,clean_numeric,detect_time_column,infer_quantity,canonical_unit,detect_unit

def _read_text(path):
    """Decode common engineering CSV exports without treating encoding as format semantics."""
    data=Path(path).read_bytes()
    if data.startswith((b"\xff\xfe",b"\xfe\xff")):
        return data.decode("utf-16"),"utf-16"
    if data.startswith(b"\xef\xbb\xbf"):
        return data.decode("utf-8-sig"),"utf-8-sig"
    # Some logger/Excel exports are UTF-16 without a BOM. A strong NUL-byte
    # pattern is safer than trying UTF-16 speculatively on arbitrary 8-bit CSV.
    sample=data[:4096]
    if sample and sample.count(b"\x00")>=max(2,len(sample)//8):
        even=sum(1 for i in range(0,len(sample),2) if sample[i]==0)
        odd=sum(1 for i in range(1,len(sample),2) if sample[i]==0)
        encoding="utf-16be" if even>odd else "utf-16le"
        return data.decode(encoding),encoding
    try:
        return data.decode("utf-8"),"utf-8"
    except UnicodeDecodeError:
        return data.decode("cp1252"),"cp1252"

def _head(path,lines=100):
    # Header detection must not decode an entire 60 MB model export four times.
    with Path(path).open('rb') as source:
        sample=source.read(65536)
    if sample.startswith((b'\xff\xfe',b'\xfe\xff')):
        text=sample.decode('utf-16',errors='ignore')
    elif sample.startswith(b'\xef\xbb\xbf'):
        text=sample.decode('utf-8-sig',errors='ignore')
    elif sample[:4096].count(b'\x00')>=max(2,len(sample[:4096])//8):
        text=sample.decode('utf-16be' if sample[:4096:2].count(0)>sample[1:4096:2].count(0) else 'utf-16le',errors='ignore')
    else:
        text=sample.decode('utf-8',errors='replace')
    return "\n".join(text.splitlines()[:lines])
def is_icm_hyd_csv(path):
    text=_head(path).lower();return "p_datetime" in text and ("type=hyd" in text or "u_level" in text or "u_flow" in text or "u_velocity" in text)
def _detect_time_basis(values):
    """Classify explicit timezone/offset timestamps before model-clock use."""
    raw = pd.Series(values, dtype="string").str.strip()
    # Require a time before numeric offsets so an ISO date ending in -DD
    # remains a naive date. Pandas also accepts short offsets and common
    # written timezone tokens, which must not become a model clock.
    aware = raw.str.contains(
        r"(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*"
        r"(?:[+-]\d{2}(?::?\d{2})?|(?!(?:am|pm)$)[a-z][a-z_/]{0,31})"
        r"|\s(?:utc|gmt)(?:[+-]\d{1,2}(?::?\d{2})?)?)$",
        case=False, regex=True, na=False,
    )
    return "timezone-aware/unresolved" if bool(aware.any()) else "model clock/unspecified"


def _parse_timestamps(values):
    """Parse UK-style timestamps without corrupting explicit year-first/ISO dates.

    Pandas dayfirst=True can reinterpret YYYY-MM-DD values (for example 2026-02-01
    as 2026-01-02) and can invalidate vectorised dates after day 12. Resolve each
    group by its explicit lexical shape instead.
    """
    raw=pd.Series(values,dtype="string").str.strip()
    sample=raw.dropna().head(256)
    # ICM model exports can have over a million timestamps with one consistent
    # UK layout. Exact-format parsing is vectorised; pandas' format='mixed'
    # otherwise falls back to much slower per-value interpretation.
    known_formats=(
        (r'^\d{2}/\d{2}/\d{4} \d{2}:\d{2}:\d{2}$','%d/%m/%Y %H:%M:%S'),
        (r'^\d{2}/\d{2}/\d{4} \d{2}:\d{2}$','%d/%m/%Y %H:%M'),
        (r'^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}$','%d-%m-%Y %H:%M:%S'),
        (r'^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$','%d-%m-%Y %H:%M'),
    )
    if len(sample)>=8:
        for pattern,date_format in known_formats:
            if sample.str.match(pattern).mean()<.98:continue
            parsed=pd.to_datetime(raw,format=date_format,errors='coerce')
            unusual=parsed.isna()&raw.notna()
            if unusual.any():
                parsed.loc[unusual]=pd.to_datetime(raw.loc[unusual],errors='coerce',format='mixed',dayfirst=True).to_numpy()
            return parsed
    year_first=raw.str.match(r"^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]|$)",na=False)
    out=pd.Series(pd.NaT,index=raw.index,dtype="datetime64[ns]")
    if year_first.any():
        out.loc[year_first]=pd.to_datetime(
            raw.loc[year_first],errors="coerce",format="mixed",yearfirst=True,dayfirst=False
        ).to_numpy()
    other=~year_first
    if other.any():
        out.loc[other]=pd.to_datetime(
            raw.loc[other],errors="coerce",format="mixed",dayfirst=True
        ).to_numpy()
    return out


def _quantity(path):
    text=_head(path).upper()
    if "U_VELOCITY" in text:return "velocity","m/s"
    if "U_FLOW" in text:return "flow","m³/s"
    if "U_LEVEL" in text or "M AD" in text or "MAOD" in text:return "level","m"
    return "depth","m"

def _vertical_reference(path, quantity):
    if quantity != "level":
        return None
    text=_head(path).upper()
    if "M AOD" in text or "MAOD" in text:
        return "AOD"
    if "M AD" in text:
        return "AD"
    return None

def parse_icm_hyd_csv(path):
    text,source_encoding=_read_text(path); lines=text.splitlines(); start=next((i+1 for i,line in enumerate(lines) if line.strip().lower().startswith("p_datetime")),None)
    if start is None:raise ValueError("P_DATETIME section not found")
    rows=[]; malformed=0
    for line in lines[start:]:
        if not line.strip():continue
        try:parts=next(csv.reader([line]))
        except Exception:malformed+=1;continue
        if len(parts)<2:malformed+=1;continue
        rows.append((parts[0].strip(),parts[1].strip()))
    if not rows:raise ValueError("No P_DATETIME/value rows found")
    quantity,unit=_quantity(path)
    # U_LEVEL describes survey elevations. U_VALUES, when present, declares
    # the actual P_VALUE series unit and must take precedence.
    settings={}; keys=[]
    for line in lines[:start]:
        parts=next(csv.reader([line]))
        if not parts:continue
        tag=parts[0].strip().lower()
        if tag=="usersettings":
            keys=[x.strip().upper() for x in parts[1:]]
        elif tag=="usersettingsvalues":
            settings.update(zip(keys,(x.strip() for x in parts[1:])))
    unit=settings.get("U_VALUES") or unit
    resolved,factor=canonical_unit(quantity,unit)
    frame=pd.DataFrame(rows,columns=["raw_timestamp","raw_value"])
    frame["timestamp"]=_parse_timestamps(frame.pop("raw_timestamp"))
    invalid=int(frame.timestamp.isna().sum());malformed+=invalid;frame=frame.dropna(subset=["timestamp"])
    if frame.empty:raise ValueError("No valid P_DATETIME/value rows found")
    values,audit=clean_numeric(frame.pop("raw_value")); frame["value"]=values*(factor if factor is not None else 1.0); frame=frame.sort_values("timestamp", kind="stable")
    reference=_vertical_reference(path,quantity)
    metadata={"quantity":quantity,"original_unit":unit,"canonical_unit":resolved,"unit_status":"resolved" if resolved else "unresolved","conversion_factor":factor if factor is not None else 1.0,"source_encoding":source_encoding,"time_basis":"model clock/unspecified","timestamp_convention":"instantaneous"}
    if reference is not None:
        metadata["vertical_reference"]=reference
        metadata["source_unit_label"]=f"{unit} {reference}"
    return ParsedData(frame,"icm_hyd_p_datetime_csv",metadata,{**audit,"malformed_rows":malformed,"duplicate_timestamps":int(frame.timestamp.duplicated().sum()),"rows":len(frame)})
def _read_tabular_csv(path, **options):
    try:
        path=Path(path)
        if path.stat().st_size>2_000_000:
            # Simple, large logger/model exports benefit substantially from
            # pandas' compiled CSV parser and avoid an extra full-text copy.
            sample=_head(path,8)
            try:
                dialect=csv.Sniffer().sniff(sample,delimiters=',;\t|')
            except csv.Error:
                dialect=None
            with path.open('rb') as source: prefix=source.read(4096)
            source_encoding=('utf-16' if prefix.startswith((b'\xff\xfe',b'\xfe\xff')) else
                             'utf-8-sig' if prefix.startswith(b'\xef\xbb\xbf') else
                             'utf-16be' if prefix[::2].count(0)>len(prefix)//8 else
                             'utf-16le' if prefix[1::2].count(0)>len(prefix)//8 else 'utf-8')
            if dialect:
                try:
                    df=pd.read_csv(path,sep=dialect.delimiter,engine='c',encoding=source_encoding,**options)
                except UnicodeDecodeError:
                    source_encoding='cp1252';df=pd.read_csv(path,sep=dialect.delimiter,engine='c',encoding=source_encoding,**options)
                except pd.errors.ParserError:
                    dialect=None
            if not dialect:
                text,source_encoding=_read_text(path)
                df=pd.read_csv(io.StringIO(text),sep=None,engine="python",**options)
        else:
            text,source_encoding=_read_text(path)
            df=pd.read_csv(io.StringIO(text),sep=None,engine="python",**options)
    except Exception as exc:raise ValueError(f"Could not parse tabular CSV: {exc}") from exc
    df.columns=[str(c).strip() for c in df.columns]
    return df, source_encoding


_PROJECT_CLOCK_COLUMN = "Hydra Bench fixed model clock"
_VERTICAL_DATUM_COLUMN = "Hydra Bench vertical datum"
_COMPARISON_METADATA_COLUMNS = (_PROJECT_CLOCK_COLUMN, _VERTICAL_DATUM_COLUMN)


def _comparison_declaration(df, column):
    if column not in df.columns:
        return None, False
    values = df[column].astype("string").str.strip().dropna()
    values = values[values.ne("")]
    distinct = values.str.casefold().unique()
    if len(distinct) == 0:
        return None, False
    if len(distinct) != 1 or values.str.len().gt(160).any() or values.str.contains(
        r"[\x00-\x1f\x7f]", regex=True
    ).any():
        return None, True
    if distinct[0] in {"unknown", "unspecified", "unresolved", "none", "n/a"}:
        return None, False
    return str(values.iloc[0]), False


def parse_tabular_csv(path):
    path=Path(path)
    df,source_encoding=_read_tabular_csv(
        path, dtype={column: "string" for column in _COMPARISON_METADATA_COLUMNS}
    )
    project_clock, clock_conflict = _comparison_declaration(df, _PROJECT_CLOCK_COLUMN)
    vertical_datum, datum_conflict = _comparison_declaration(df, _VERTICAL_DATUM_COLUMN)
    tc=detect_time_column(df)
    if not tc:raise ValueError(f"Could not detect a timestamp column. Columns={list(df.columns)}")
    time_basis=_detect_time_basis(df[tc])
    if time_basis=="timezone-aware/unresolved":
        # Preserve absolute ordering for preview only. UTC-normalised timestamps
        # remain analytically blocked until the engineer resolves model-clock basis.
        timestamps=pd.to_datetime(df[tc],errors="coerce",format="mixed",utc=True).dt.tz_localize(None)
    else:
        timestamps=_parse_timestamps(df[tc])
    status_cols=[c for c in df.columns if c!=tc and re.search(r"\b(?:state|status|alarm|mode)\b",c.replace("_"," "),re.IGNORECASE)]
    value_cols=[]
    for column in df.columns:
        if column==tc or column in _COMPARISON_METADATA_COLUMNS:continue
        numeric=pd.to_numeric(df[column],errors="coerce")
        if numeric.notna().any() and (column not in status_cols or not (df[column].notna() & numeric.isna()).any()):
            value_cols.append(column)
    if not value_cols and not status_cols:raise ValueError("No numeric value columns found")
    out=pd.DataFrame({"timestamp":timestamps}); audits={}; quantities={}; series_meta={}
    for c in value_cols:
        quantity=infer_quantity(c) or infer_quantity(path.stem)
        cleaned,audits[c]=clean_numeric(df[c]); quantities[c]=quantity
        # A filename can describe a site or export convention rather than the
        # numeric column. Only an explicit unit in that column is strong enough
        # to scale values on import. Otherwise the engineer must assign it.
        original_unit=detect_unit(c,quantity)
        canonical,factor=canonical_unit(quantity,original_unit) if quantity and original_unit else (None,None)
        if canonical is not None and factor is not None:
            out[c]=cleaned*float(factor)
            unit_status="resolved"
        else:
            out[c]=cleaned
            unit_status="unresolved"
        series_meta[c]={
            # Generic/tabular CSV semantics are name-inferred defaults, not an
            # authoritative declaration. Keep that provenance explicit so the
            # browser can let an engineer reinterpret each series independently
            # while native structured formats remain protected.
            "quantity":quantity,
            "inferred_quantity":quantity,
            "quantity_source":"inferred" if quantity else "unresolved",
            "original_unit":original_unit,
            "unit_source":"column_header" if original_unit else "unresolved",
            "canonical_unit":canonical,
            "conversion_factor":factor,
            "unit_status":unit_status,
        }
        if quantity == "level":
            # "m AD" means above a datum without naming it. "m AOD" explicitly
            # names Ordnance Datum and remains evidence if the file disagrees.
            header_unit = re.sub(r"[^a-z]", "", (original_unit or "").casefold())
            header_datum = "AOD" if header_unit == "maod" else None
            declared_datum = vertical_datum
            if declared_datum and declared_datum.casefold() in {"ad", "above datum"}:
                declared_datum = None
            if header_datum or declared_datum:
                series_meta[c]["vertical_datum"] = header_datum or declared_datum
            if datum_conflict or (
                header_datum and declared_datum and header_datum.casefold() != declared_datum.casefold()
            ):
                series_meta[c]["vertical_datum_conflict"] = True
    invalid=int(out.timestamp.isna().sum());out=out.dropna(subset=["timestamp"]).sort_values("timestamp", kind="stable")
    metadata={"columns":value_cols,"quantity_by_column":quantities,"series_metadata":series_meta,"source_encoding":source_encoding,"time_basis":time_basis,"time_resolution_required":time_basis=="timezone-aware/unresolved","timestamp_convention":"instantaneous"}
    if project_clock:
        metadata["project_clock"] = project_clock
    if clock_conflict:
        metadata["timestamp_ambiguous"] = True
    if vertical_datum and vertical_datum.casefold() not in {"ad", "above datum"}:
        metadata["vertical_datum"] = vertical_datum
    if datum_conflict:
        metadata["vertical_datum_conflict"] = True
    if status_cols:
        metadata.update(status_columns=status_cols,status_timestamp_column=tc)
    return ParsedData(out,"tabular_csv",metadata,{"invalid_timestamps":invalid,"duplicate_timestamps":int(out.timestamp.duplicated().sum()),"column_audit":audits,"rows":len(out)})


def read_tabular_status(path, timestamp, column, missing_token=None):
    """Read only the selected raw state column using the normal CSV delimiters and encodings."""
    if Path(path).stat().st_size > 32 * 1024 * 1024:
        raise ValueError("Select a state CSV up to 32 MiB for this transformation.")
    names={timestamp,column}
    frame,_=_read_tabular_csv(path,usecols=lambda name:str(name).strip() in names,dtype=str,keep_default_na=False)
    if len(frame.columns)!=2 or set(frame.columns)!=names:
        raise ValueError("Choose distinct, available state and timestamp columns.")
    if _detect_time_basis(frame[timestamp])=="timezone-aware/unresolved":
        raise ValueError("Resolve the state source to the confirmed project clock.")
    times=pd.DatetimeIndex(_parse_timestamps(frame[timestamp])).as_unit("ns")
    labels=[value if isinstance(value,str) and value.strip() and value!=missing_token else None for value in frame[column]]
    return times,labels


def parse_csv(path):
    p=Path(path);return parse_icm_hyd_csv(p) if is_icm_hyd_csv(p) else parse_tabular_csv(p)
