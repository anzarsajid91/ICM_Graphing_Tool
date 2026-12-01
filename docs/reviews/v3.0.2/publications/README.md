# Reference network publication comparison

The original v3.0.1 replay used the same 101-node, 101-link synthetic network and two monitor deployments. The development replay below uses the approved browser build with the revised topology projection, layered routing and transparent reach-count labels. The [measurement record](chromium/review.json) identifies the source digests and browser.

| View | v3.0.1 canvas | Revised canvas | Actual publication files |
| --- | --- | --- | --- |
| Detailed Network | [Before](../../v3.0.1/evidence/detailed.jpg) | [After](chromium/detailed-canvas.png) | [SVG](chromium/detailed.svg) · [PNG](chromium/detailed-publication.png) · [PDF](chromium/detailed.pdf) |
| Engineering Schematic | [Before](../../v3.0.1/evidence/engineering.jpg) | [After](chromium/engineering-canvas.png) | [SVG](chromium/engineering.svg) · [PNG](chromium/engineering-publication.png) · [PDF](chromium/engineering.pdf) |
| Strategic Asset Diagram | [Before](../../v3.0.1/evidence/strategic.jpg) | [After](chromium/strategic-canvas.png) | [SVG](chromium/strategic.svg) · [PNG](chromium/strategic-publication.png) · [PDF](chromium/strategic.pdf) |

Engineering displays 14 points and 14 connectors. Strategic displays 11 points and 11 connectors. Both represent all 101 source nodes and 101 source links. The Strategic feeders identify their receiving assets. Inline pump and weir symbols stay on the represented route. Measured caption placement leaves the connector strokes visible. The revised export includes the mode, scope and source counts. The traced-branch export excluded unrelated feeders.

The guarded Chromium playback observed 37 requests and zero violations. The files above are synthetic development evidence. Exact-revision and independent review decisions remain in the release tracker.
