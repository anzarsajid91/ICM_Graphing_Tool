# System curve and head-loss review

Before at 59fa809672a86641f6c3c110142f37695da9390d and revised development assets on a local main shell. Build metadata in the synthetic exports identifies that shell. No production claim.

| Task | Before | Revised |
| --- | --- | --- |
| Interpret the duty and the operating curve | [Plot](curve-before.png) | [Plot](curve-after.png) |
| Read the branch contributions | [Sheet](sheet-before.png) | [Sheet](sheet-after.png) |

Open Hydraulic Calculations → System curve. Select specified Darcy factors. Enter static head −1 m, flow 0.05 m³/s, maximum 0.15 m³/s and one pipe 1,000 m long with internal diameter 0.3 m, Darcy factor 0.02 and K values 2, 0.5 and 1 for fittings, entrance and exit. Calculate, review, download HTML and CSV, then print from the downloaded file.

A 1024 × 800 Chromium window at 200% browser zoom measured 512 × 330 CSS pixels. Previously the review tables were 720 pixels across inside a 476-pixel dialog. All six now fit at 454 pixels. The curve uses more of the available width. The taller plot and wrapped rows increase vertical scrolling. Keyboard dismissal returns to the review action. Both native zoom runs recorded 105 guarded requests with zero violations.

The [repository copy](system-curve.csv) uses LF line endings (SHA-256 583c64f1135d1d8f209344aed9bb0dbb8da49e346dd20d659e4c1de26ec8d44e). The original CRLF download was byte-identical before and after, SHA-256 eff4a29cbe969d62c0e0ea844dfcabb29f589a12bc2aec1c4dd70ad8de145484. Compare all 41 flows q = 0.15i/40, i = 0…40, against −1 + (0.02 × 1000/0.3 + 3.5) × (4q/(π × 0.3²))²/(2 × 9.80665). Browser regression tolerances are 1e−15 m³/s and 1e−12 m. Duty head is 0.7900097694866131 m.

The [downloaded HTML printed to A4 landscape](downloaded-sheet.pdf) went from five to four pages. The separate print-window test produced five pages with repeated column headings. The results heading starts with the duty and graph. Pagination depends on print settings.

## Focused review

Terra independently compared the screen and print images and confirmed that the new values were visible. A scrolled still cannot demonstrate access to the sheet controls or printed text size. The native zoom run activated the HTML download and returned focus on Escape. Sol independently checked the five loss contributions and all 41 points, maximum absolute discrepancy 3.6 × 10⁻¹⁵ m. The printed sample pairs matched the original CSV. Following the design question about print size, Sol measured 9 pt table text and 12.39 pt tick labels, with all text bounds inside the A4 page. These AI checks concern the single fixed-factor case only.

## HYD-66 · Numeric limit regression

Sol challenged the compact tick format with the same input except −100,000 m static lift. This tests the supported numerical boundary only. It is not a design case. All five labels showed −1.00e+5 even though the curve varied by 16.11 m. Reproduced in the application at [665d3ba](offset-before.png). The [revised plot](offset-after.png) uses one common decimal resolution derived from the grid interval on offset axes. The five labels are −100000, −99996, −99991.9, −99987.9 and −99983.9 m. The browser test requires distinct labels within 0.05 m of the independent curve grid. This tolerance applies to displayed ticks only. The downloaded CSV is byte-identical before and after. Chromium recorded 105 requests with zero observed violations in each 200% run. Terra confirmed distinct labels without clipping on reinspection.
