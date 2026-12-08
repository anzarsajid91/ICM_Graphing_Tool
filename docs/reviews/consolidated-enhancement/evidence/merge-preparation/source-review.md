# Current candidate source review inputs

These exact source inputs combine the packaged candidate with the Time Series replay at `1668aa583b54aa9008812af7e621ede21a886eef`. This is a review request. Existing approval ledgers retain their current contents.

| File | Previously approved SHA-256 | Candidate SHA-256 | Change and request boundary |
| --- | --- | --- | --- |
| `web/assets/runtime.release.js` | bcfa205b85df48f8fbb59bef9cc10bf67730d72e25d9959320cf69ea497f22d5 | `cb6b643d1ca8fda2ff6c265ce5ba81e001e5ade709d775f87afc3e93967c5843` | Shares existing role and quantity state, import handling and worker RPC. The reorganised controls make no new requests. |
| `web/assets/precision-workbench.js` | d4731ed01627b94ae91b329ab233cc375dc70ebc455fdc8fa2ed08c09b5dbf00 | `b9f7f60c0ed64dffd1dcd9a5a05e98ce5002dd399b7704bc4933a47694cf7926` | Uses the existing locally generated report download and fixed source-offer path. Removes duplicate role staging and discloses optional settings. |
| `web/index.html` | 3fc05c6fdb35cbb0d665f98d99f50460938e1f865fc3a2087d9af4bc0c60244a | `e2aed34de903e94ca1d22c0c03779426461bdf2f3d2c5566fd090934926406c4` | Changes first-party navigation, offline preparation and Time Series structure. Keeps file input browser-local. |
| `web/offline-worker.js` | New | `3893095707297151cb386f6f899090f5769b88e601935b4c2e8d22a161843a70` | Fetches only fixed same-origin assets from the staged release inventory after explicit preparation and verifies each digest. |
| `web/assets/offline-controls.js` | New | `a3d40cf075c509532cce4a43b809d008117ea3c310513f40dc2315759e15459f` | Registers the fixed first-party worker within the app scope. Prepares and removes only the app’s offline copy. |
| `web/bulk/bulk.js` | New | `542411bde3e7e7409215fc686427cd63d2504d928bb4c9728c40ef3bae6e169e` | Reads local files, transfers typed coordinates to the existing explicitly selected local transform worker and produces local downloads. |
| `web/assets/network-schematic.js` | f2264dc1431446841d7637d71d8b16e5a08d61a4a9bfb6b30207c8e511a0d5da | `f35794394e9468840c65aced231230c3325132981a878478ac904d65b46658df` | Optionally loads the fixed layout worker and exchanges opaque handles and graph geometry by local structured clone. Retains native fallback. |
| `web/vendor/manifest.json` | 09bd4ee30ffa0951b6fea96c1c9c1cbc1aaf08f84105cad4a69251cfaa7f22e4 | `34f2dc1fb5b69f2d63a52a4609ce85e5ba2ad98aed4416dd39bee17d679fe6fd` | Describes the additional pinned optional layout worker, redistribution notices and corresponding source. |
| `SECURITY.md` | 480b6a91a72ec28bb80f0a92d05e77d24d01e7fdf370f1270c41cc30a4f1bcdb | `f27a6922fc19486ca1634157ffded7dbc33845dbf576ea7a6ad098f8c3b1710e` | Describes explicit caching of fixed application assets and excludes engineering data and request-derived cache keys. |

Review the updated claims for prepared offline reopening, application-file cache retention, HTTP-level installation tests and the optional worker inventory. Keep the existing limitations and require exact-build release evidence. [Claim change proposal and licence boundary](../package-review/claim-review.md) · [Time Series tests](../time-series-workflow/README.md)
