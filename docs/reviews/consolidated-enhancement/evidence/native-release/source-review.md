# Native release source review inputs

These inputs supersede the previous ELK-enabled packet. Existing approval ledgers retain their contents. The seven source changes and changed policy evidence require exact maintainer review.

| File | Previously approved SHA-256 | Candidate SHA-256 | Change and request boundary |
| --- | --- | --- | --- |
| `web/assets/runtime.release.js` | bcfa205b85df48f8fbb59bef9cc10bf67730d72e25d9959320cf69ea497f22d5 | `cb6b643d1ca8fda2ff6c265ce5ba81e001e5ade709d775f87afc3e93967c5843` | Shares existing role and quantity state, import handling and worker RPC. The reorganised controls make no new requests. |
| `web/assets/precision-workbench.js` | d4731ed01627b94ae91b329ab233cc375dc70ebc455fdc8fa2ed08c09b5dbf00 | `732cd5b5c347855eee5d9219090679311938ad0dbf64466578cafdd6d4f980e1` | Uses the existing local report download; removes duplicated role staging. The prototype source-offer link is excluded. |
| `web/index.html` | 3fc05c6fdb35cbb0d665f98d99f50460938e1f865fc3a2087d9af4bc0c60244a | `e2aed34de903e94ca1d22c0c03779426461bdf2f3d2c5566fd090934926406c4` | Changes first-party navigation, offline preparation and Time Series structure. Keeps file input browser-local. |
| `web/offline-worker.js` | New | `3893095707297151cb386f6f899090f5769b88e601935b4c2e8d22a161843a70` | Fetches only fixed same-origin assets from the staged release inventory after explicit preparation and verifies each digest. |
| `web/assets/offline-controls.js` | New | `a3d40cf075c509532cce4a43b809d008117ea3c310513f40dc2315759e15459f` | Registers the fixed first-party worker within the app scope. Prepares and removes only the app’s offline copy. |
| `web/bulk/bulk.js` | New | `542411bde3e7e7409215fc686427cd63d2504d928bb4c9728c40ef3bae6e169e` | Reads local files, transfers typed coordinates to the existing explicitly selected local transform worker and produces local downloads. |
| `web/assets/network-schematic.js` | f2264dc1431446841d7637d71d8b16e5a08d61a4a9bfb6b30207c8e511a0d5da | `bac77eceb6d896b7d05a283511b5f24da6e72037fb69f0d28e7a5f9714efa82e` | Retains native layout and adds publication page-density guidance and accurate view captions. The experimental worker adapter and controls are excluded. |
| `web/vendor/manifest.json` | 09bd4ee30ffa0951b6fea96c1c9c1cbc1aaf08f84105cad4a69251cfaa7f22e4 | `09bd4ee30ffa0951b6fea96c1c9c1cbc1aaf08f84105cad4a69251cfaa7f22e4` | Identical to the existing approved inventory. ELK and its translated dependencies are excluded. |
| `SECURITY.md` | 480b6a91a72ec28bb80f0a92d05e77d24d01e7fdf370f1270c41cc30a4f1bcdb | `f27a6922fc19486ca1634157ffded7dbc33845dbf576ea7a6ad098f8c3b1710e` | Describes explicit caching of fixed application assets and excludes engineering data and request-derived cache keys. |

[Proposed security claims](claim-text-for-review.md) · [Replay](native-first-party.patch)
