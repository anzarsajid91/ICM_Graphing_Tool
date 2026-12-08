# Use Hydra Bench offline

From Home, expand **Offline access** and choose **Prepare offline copy**
while connected. The setup panel estimates the size of the fixed application files.
The browser downloads and verifies those files. Wait for **Offline copy prepared**, save your
workspace as needed, then reopen the same address in the same browser.
New imports, analysis and exports run in the browser.

The copy contains application files and the engineering engine. Use the
existing workspace download and local-file workflows to retain project
data between sessions. If an offline update is ready, save work and close
all Hydra Bench tabs before reopening. An existing tab continues to use
the previous complete application release.

To prepare a fresh copy, choose **Remove offline copy**, save any work,
close all Hydra Bench tabs, and reopen online. This removes only the
fixed application cache for this deployment path. The browser can also
evict data under its own storage limits and private browsing policy. If a
missing offline file prevents even the Home screen from opening, use the
browser’s site storage tools to remove this site’s service worker and app
cache. Consult the browser before clearing all site storage, which can
also clear saved workspaces.

The supported verification scope is desktop Chromium and Firefox. The
first setup requires connectivity and a secure browser context. Explicit
links to external reference documents still require connectivity.

## Maintaining an installed offline release

A rollback to a Pages artifact predating offline support can leave installed
browsers running their cached release even while fresh browsers receive the
rollback. When online rollback must reach current installations, preserve
the worker’s existing URL on the same deployment path through a protected
revert PR. A compatible retained worker can transition to the corrected
release inventory. If offline support itself must be withdrawn, review
the repository’s retirement worker template as part of that rollback
candidate and publish it at the existing worker URL through the normal
protected process. Run the registered-browser and fresh-browser rollback
checks before release.

An open controlled tab keeps its coherent incumbent release until it closes.
Ask users to save work, close all Hydra Bench tabs, then reopen online.
The retirement worker removes this deployment’s application cache and
unregisters. It leaves other cache namespaces and project storage intact.
Validate build identity in a previously installed browser after closing
the last old tab and in a fresh browser. A missing worker script at the
deployment URL does not retire an installed worker.
