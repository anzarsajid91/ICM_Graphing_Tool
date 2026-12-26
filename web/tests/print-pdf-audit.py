"""Inspect actual Chromium spill assessment PDF artefact, not DOM/emulation only.

Requires Poppler pdftotext. Enforces glyph margin and prevents an orphan
annual-summary row. Does not substitute for native physical printer evidence.
"""
from __future__ import annotations
import re
import subprocess
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

pdf=Path(sys.argv[1])
years=int(sys.argv[2])
bbox=subprocess.check_output(["pdftotext","-bbox",str(pdf),"-"],text=True)
layout=subprocess.check_output(["pdftotext","-layout",str(pdf),"-"],text=True)
pages=ET.fromstring(bbox).findall(".//{*}page")
failures=[]
for n,page in enumerate(pages,1):
    w,h=float(page.attrib["width"]),float(page.attrib["height"])
    words=page.findall(".//{*}word")
    if not words:
        failures.append(f"Empty page {n}")
        continue
    bounds=[min(float(x.attrib["xMin"]) for x in words),min(float(x.attrib["yMin"]) for x in words),
            w-max(float(x.attrib["xMax"]) for x in words),h-max(float(x.attrib["yMax"]) for x in words)]
    margins=[round(x*25.4/72,2) for x in bounds]
    print(f"Page {n} glyph margin L/T/R/B mm: {margins}")
    if min(margins)<5:failures.append(f"Page {n}: glyphs inside 5mm margin")
    page_text=" ".join("".join(w.itertext()) for w in words)
    if not re.search(rf"Page {n} of {len(pages)}\b",page_text):failures.append(f"Page {n}: missing or incorrect page number")
total_annual_rows=0
for n,part in enumerate(layout.split("\f"),1):
    # Only the direct annual comparison has observed/modelled count columns;
    # annual year values in the monthly matrices are not this table.
    marker=re.search(r"Year\s+Observed count\s+Modelled count\s+Count",part)
    if not marker:continue
    tail=part[marker.end():]
    rows=re.findall(r"(?m)^\s*(20\d\d)\s+(?:\d+\s+|$)",tail)
    # PDF emits a separate year-only line when cells are different row heights.
    # Normalize anchored year lines; never count source dates or a footer.
    total_annual_rows+=len(rows)
    print(f"Page {n} annual comparison rows: {len(rows)}")
    if years>1 and len(rows)<2:failures.append(f"Page {n}: orphan annual comparison rows")
if total_annual_rows!=years:failures.append(f"Expected {years} annual comparison rows, found {total_annual_rows}")
hashes=re.findall(r"(?<![a-f0-9])[a-f0-9]{64}(?![a-f0-9])",layout,re.I)
print(f"Full SHA-256 tokens: {len(hashes)}")
if len(hashes)<3:failures.append("Missing complete source/scope fingerprints")
if failures:
    print("PRINT AUDIT FAIL:", "; ".join(failures))
    raise SystemExit(1)
print("PRINT AUDIT PASS (actual PDF glyph bounds and annual register pagination)")
