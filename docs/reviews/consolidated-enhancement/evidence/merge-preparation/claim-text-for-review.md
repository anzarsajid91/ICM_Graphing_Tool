# Proposed security claim wording for the integrated release

These are proposed statements for maintainer semantic review of the published
unified replay and Time Series supplemental patch. No registry or approval hash
has changed. The release still requires a protected build and verification at
the final head. [Exact inputs](source-review.md)

| Claim | Proposed statement |
| --- | --- |
| SC-02 Network connectivity | Application code, fonts and fixed runtime libraries are served from the application origin. First use and offline preparation require connectivity. After successful preparation, the retained application copy can reopen at the same address in the same browser while offline. Hosting and network infrastructure receive ordinary application-resource request information when online. External references require separate connectivity. |
| SC-03 Data storage and retention | Selected files and calculations use browser memory and the worker virtual filesystem. Named workspaces and network layouts can persist in localStorage. Interface preferences use sessionStorage. When prepared explicitly, an app-scoped Cache Storage entry holds fixed, digest-checked release resources. The offline cache does not contain imported project data. Local data diagnostics remove the supported workspace and recovery copies after confirmation. Remove offline copy removes this app's fixed release cache. Use browser site-data controls to remove other retained origin data and manage exported files separately. |
| SC-04 Application security controls | The source confidentiality gate detects changes to reviewed network-capable files. Dependency files are checked against a maintained hash inventory. Browser request tests reject unapproved destinations, resource queries, request bodies and network sockets in tested flows. A separate HTTP-level observer checks the offline worker's installation requests. Enforced repository checks and release rules remain necessary to prevent bypass. |
| SC-05 Software dependencies | Runtime components include Pyodide, NumPy, pandas, Plotly, SheetJS, Inter, and the fixed local coordinate conversion resources recorded in the dependency inventory. Selected cyclic schematic previews can use a separately distributed, optional ELK worker. The inventory identifies versions, checksums, licences and corresponding-source information. The application does not retrieve source archives at runtime. Dependency changes require security, licence and compatibility review. |
| SC-07 Limitations and responsible use | Tests cover defined workflows in supported desktop browsers. Offline availability depends on successful preparation, browser storage limits and eviction policy. A controlled tab may keep the incumbent release until all its tabs close. Browser extensions, endpoint security and subsequent handling of exported files remain outside application control. Apply your organisation's data-handling requirements. Passing tests does not establish universal security. |

SC-01, SC-06 and SC-08 retain their current policy, build verification
limitation and private disclosure wording. Rebind only the evidence reviewed for
the exact candidate. The fixed-app cache behavior described above was exercised
in Chromium and Firefox using synthetic inputs. Optional worker distribution
still requires a separate licensing decision. [Evidence and licence boundary](../package-review/claim-review.md)
