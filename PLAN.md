# PLAN — Permission Manager bookmarklet (inriver Control Center)

## Context

Permission work in Environment Manager ended up split three ways: a template tab that reads through the PermissionManager extension, a change list copied to the clipboard, and a Control Center bookmarklet that does the writes. We proved live on demo-euw (2026-11-26) that only Control Center's own API makes permission and role changes take effect. Everything else (Remoting, `:test`, `:run`, `UpdateRole` re-saves) is stored but ignored by the permission cache.

So permission management becomes **one standalone bookmarklet that runs entirely on Control Center**. It reads, shows the grid, and applies, all on Control Center's own API. There's no template, no extension and no clipboard hand-off. The code lives in a new **public** GitHub repo and is served from **jsDelivr**; the bookmark is just a small loader. Environment Manager is being restored to its pre-permissions state in the main chat, so the source of truth for the code we reuse is commit `7758bd7` of `inriver-application-templates`.

**Decisions (owner, 2026-11-27)**
- **Repo:** `Matthewveal-ir/inriver-permission-manager`, **public**. Local folder: `Coding\inriver-permission-manager\`, next to the templates repo and not inside it.
- **Versioning:** the loader pulls `@1`, which is the newest `v1.x.y` tag. Every release is tagged and then purged on `purge.jsdelivr.net`.
- **Install:** a GitHub Pages install page with the drag link. The README links to it and also has the code to paste by hand.
- **Public code:** the owner confirmed that publishing Control Center's internal endpoints is OK.
- **Licence:** MIT, matching the Labs templates. Change it at approval if you want something else.

## Repo layout

```
inriver-permission-manager/
  permission-manager.js   the whole app, readable, no build step (jsDelivr serves it as-is)
  loader.js               readable source of the bookmark (documented); the one-line javascript: URL is in index.html + README
  index.html              GitHub Pages install page: drag link, 3 steps, "Copy bookmark code", what it does, safety rules
  README.md               what it is, install link, manual install code block, release steps, limitations
  CHANGELOG.md  LICENSE  .gitignore
  PLAN.md  progress.md    this plan + build/test log
  test/
    harness/              vendored copy of inriver-application-templates/harness (run.py, build.py, core.js, runner.html)
    page.html             stand-in Control Center page
    mock-data.js          window.inRiverGlobal + fetch routes for /api/inriver/permission and /api/inriver/role
    cases.js              scripted cases
  run-tests.js            one command: static checks + all cases (exit 1 on any failure)
```

There's no minify step and no drift guard. The old 24 KB limit came from putting the whole script in a `javascript:` URL, and the loader removes that. That retires `build.js`, the sha256 files and the embedded copies.

## The loader (the bookmark)

```js
javascript:(function(){if(window.__ipmLoading)return;window.__ipmLoading=1;var s=document.createElement('script');
s.src='https://cdn.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js?t='+Date.now();
s.onload=function(){window.__ipmLoading=0};s.onerror=function(){window.__ipmLoading=0;
alert('Permission Manager could not load from cdn.jsdelivr.net')};document.head.appendChild(s)})()
```
- It loads the script with a `<script>` tag, not fetch and eval. Control Center's CSP allows `cdn.jsdelivr.net` in `script-src`.
- `?t=` stops the browser serving a stale copy.
- The loader does nothing else. Every check lives in the app, so it can be fixed without anyone re-installing the bookmark.

## The app (`permission-manager.js`)

**Start-up**
- **Wrong page:** if `inRiverGlobal.customerEnvironment.currentEnvironment.environmentId` is missing, show the alert "Open this on a Control Center page for the environment" and stop.
- **Second click:** if the overlay is already open, bring it to the front. If an apply is running, refuse with "An apply is running".
- **Header:** Permission Manager, version, environment name (using the 4-field fallback from `apply-permissions.js`, else "host (host)"), env id, plus **Reload**, **Download backup** and **Close** buttons.

**Isolation:** the overlay is a fixed full-screen host element with a **Shadow DOM**, so Control Center's CSS can't reach it and it can't reach Control Center. Styles go in the shadow root, either as a `<style>` or a constructable sheet; pre-check A decides which. All text goes in with `textContent`, and no `innerHTML` is built from data.

**Read:** `GET /api/inriver/permission` and `GET /api/inriver/role`, both carrying the `inRiverEnvironmentId` header. Reuse `api()`, `findByName()`, `readable()`, `hasPerm()`, `isProtected()` and `sameIds()` from `bookmarklet/apply-permissions.js@7758bd7`.

**Grid**, ported from the Permissions tab in `environment-manager.html@7758bd7` (`PERM_GROUPS`, `PERM_CAT` from line 3107, and the logic of `permRows`, `permGroups`, `permSetCell`, `permLocked`, `renderPermGrid` and `renderPermBar`):
- **Rows:** the 66-row catalogue (copied exactly, descriptions included) plus custom permissions found in the environment. Names are matched exact-case first, then case-insensitively. Each row has a status: Exists, Missing or Custom.
- **Groups:** in the community order, all collapsed at start. Each header shows its counts ("Inspire · 11 · 3 missing") and a "Create all missing" button. "Expand all", "Collapse all" and "Select all missing" sit above the grid.
- **Role columns:** Administrator first, then A–Z. Each group header row has a per-role tri-state tick. Unticking it skips protected cells.
- **Cells:** a pending grant shows **green**; a pending removal shows **red with strike-through**. Ticking a cell on a Missing row also ticks Create. Shift-click selects a range in one column.
- **Locked cells:** `View` and `ManageExtensions` can't be unticked, with the tooltip "Protected".
- **Unreadable roles:** if a role's `permissions` isn't an array, its column header shows a warning and its cells are disabled.
- **Finding rows:** a search box, filters for status and group, and sort by group, name or status. Filtering works inside groups, and empty groups hide.
- **Sticky parts:** the header row and the name column stay in place, and the grid scrolls inside the overlay.
- **Add custom permission:** name plus description. It refuses an empty name, whitespace, or a name that already exists (`^\S+$`); underscores are allowed.
- **Sticky bar:** "N changes: X creates, Y grants, Z removals · Review & apply · Discard".

**Apply**, reusing `confirmApply` from `apply-permissions.js` but fed from the pending state instead of a pasted list:
1. **Review** reads afresh, then shows the preview item by item: create, grant, remove, already exists, nothing to do, protected skipped, unknown or unreadable role. Removals show in red.
   - Removals are shown in red. Confirm works straight away (decided later: no typed confirmation).
   - Nothing is written before Confirm.
2. **Environment check:** on Confirm, read the environment id again. If it has changed since the overlay opened, refuse with "The environment changed: Reload".
3. **Creates** run one at a time with `POST /api/inriver/permission {name, description}`. An error containing "UNIQUE KEY" counts as already exists.
4. **Fresh read**, then **one `PUT /api/inriver/role` per changed role**, with the body `Object.assign({}, role, {permissions})`. A role is **never** saved when:
   - its `permissions` didn't come back as an array;
   - its list would end up empty;
   - it looks empty now but had permissions at preview;
   - its final set equals what it has now (no change).
5. **Verify read:** ✓ or ✗ per item, then the summary "N done, M already in place, K skipped, J failed (U not verified)". A read failure after writes says "saved, not verified".
6. **After apply:** the grid re-renders from the verify read. Items that are done leave the pending list; failed ones stay. **Copy result** copies the result JSON. The note "Users see changes at their next sign-in" is shown.

**Safety rules**, each one a test case:
- it never deletes a permission, and never sends a DELETE;
- `View` and `ManageExtensions` can never be removed, enforced in the grid and again in apply;
- the role save rules in step 4;
- only one apply at a time (a busy flag, plus `data-busy` on the host);
- all text goes in with `textContent`.

**Download backup:** a JSON file of the current permissions and each role's permission list, taken from the last read. It's optional and never blocks Apply.

**Dropped from v1.3, because the clipboard hand-off is gone:** the change-list parse, the list age and source warning, the id-mismatch flag and the "I have checked" tick. The environment check in step 2 replaces them.

## Pre-checks, before the build (read-only, demo-euw Control Center in the owner's Chrome)

- **A. Full CSP:** check `style-src` for inline `<style>` versus constructable sheets in a shadow root, and confirm `script-src` still includes `cdn.jsdelivr.net`.
- **B. Environment name:** which `currentEnvironment` field holds the name.
- **C. Environment switcher:** does Control Center change `currentEnvironment` without a page reload? This decides whether the step 2 check matters in practice.
- **D. Other regions:** if the owner can open a Control Center in another region (e.g. use), check its CSP the same way. If he can't, README lists the regions checked.

## How the work is split

- **Planner (this chat):** this plan, the briefs, checking reports, sign-off, ship.
- **Pre-checks:** the `template-tester` in live, read-only mode, in the owner's Chrome.
- **Build:** the `template-builder` agent, briefed that this is not an application template. It follows this plan instead of `ApplicationTemplate.md` and writes the app, `loader.js`, `index.html`, README, tests and harness copy in the new folder. It runs `git init` locally but makes no commits to GitHub.
- **Mock test:** the `template-tester` runs `node run-tests.js`.
- **Review:** the `template-reviewer` gets fresh eyes on this plan plus the code.
- **Fixes:** fix rounds go back to the builder.

## Tests (mock)

- **Carried over:** the bookmarklet cases B3–B26 from `test/cases.js@7758bd7`, adapted to the grid and the Review step instead of a paste:
  - the header on every call;
  - the order: creates, then fresh read, then one PUT per changed role with the exact list, then verify;
  - no calls before Confirm;
  - a failing PUT shows ✗; a save the server ignores is caught by verify;
  - UNIQUE KEY;
  - no empty role, and no save for a role without a `permissions` array;
  - a stale preview doesn't put a removed permission back;
  - no PUT when nothing changes;
  - the second-click busy guard;
  - the PUT keeps unknown fields;
  - HTML in names shows as text;
  - case-insensitive names;
  - a read failure after writes.
- **New grid cases:**
  - catalogue plus custom rows with the right statuses;
  - groups collapsed at start, counts, expand and collapse;
  - per-role group tick, tri-state, skipping protected cells;
  - Create all missing / Select all missing;
  - a cell on a Missing row ticks Create;
  - locked cells;
  - an unreadable role column is disabled;
  - search, filters and sort;
  - shift-click range;
  - Add custom permission accepts underscores and refuses empty, whitespace and duplicate names;
  - bar counts and Discard;
  - removals are listed in red and Confirm needs no typing;
  - the grid re-renders after apply, with failed items still pending;
  - the environment-changed refusal;
  - backup contents;
  - the wrong-page alert;
  - the loader file contains only the expected URL and nothing else.
- **Static checks:** there's no `innerHTML` from data, no `DELETE`, the code sits in the shadow root, and the script parses.
- **Mutation checks**, each of which must make its case fail: drop the header, the protected rule, the array guard, the empty guard, the busy guard, the verify, and `textContent`.

## Live test (demo-euw, after mock tests and review pass)

1. **Before pushing:** the tester injects `permission-manager.js` on a demo-euw Control Center page through Chrome's JS tool, which is equivalent to the loader. the owner picks the test role and the permissions first. **Allowed writes:**
   - **create** one documented underscore permission that is Missing (e.g. `SyndicateAdvance_Config` or `BrandStore_Admin`); it stays;
   - **grant** it to the owner's own role, plus **revoke** one non-protected permission that role has;
   - the owner signs out and back in to the portal and checks both took effect (`appHelper` permissions, or the feature itself);
   - **restore:** grant the revoked permission back and revoke the test grant, both through the tool, then sign in again and check.
   - Before every Confirm, the tester checks that the preview lists only those items.
2. **After pushing:** install the bookmark from the Pages site, click it on Control Center, and check that it loads the `@1` build (the version shows in the header). Do one harmless Reload. The writes are already proven by step 1.

## Ship (after the live test passes; the owner already OK'd the public repo)

1. Commit in `Coding\inriver-permission-manager`, then `gh repo create Matthewveal-ir/inriver-permission-manager --public --source . --push`.
2. Tag `v1.0.0` and push the tag. Turn on Pages from `main` at `/` with `gh api repos/.../pages`.
3. Purge `https://purge.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js`, then check that the CDN URL serves the tagged file.
4. Run the post-push live check (step 2 above). Check `origin/main` after pushing, since OneDrive can reset refs.
5. The README release steps for later versions: bump `VERSION` and `CHANGELOG`, tag `vX.Y.Z`, push the tags, purge `@1`.
6. Save a memory note about the new project, and leave a hand-over note in the shared notes folder for the main chat.

## Out of scope

Deleting permissions, creating or deleting roles, assigning users to roles, segment roles, restricted fields, and any change to Environment Manager or the PermissionManager extension (the main chat owns those).

## Risks

- **Internal API:** Control Center's API is internal and undocumented, so it may change. The tool fails loudly per item and never silently.
- **Supply chain:** anyone who can push to the repo can run code in an admin's Control Center session. The repo is the owner's only, with 2FA. Exact-version pinning with an SRI hash was considered and declined in favour of auto-update through `@1`.
- **Other regions** may have a different CSP. Pre-check D covers this, and the README states which regions were checked.
- **jsDelivr cache:** `@1` can serve the old build for up to 7 days unless purged, so the purge is part of every release.

## Changes agreed after this plan was approved (v1.0.0)

These replace the matching parts of the plan above.

- **Window:** the overlay is a centred window at 80% of the page (minimum size, maximum 100%) over a dimmed Control Center page; clicking the dimmed area does nothing. A Full screen / Exit full screen button in the header fills the page and back (an in-page toggle, remembered in `localStorage` when it is available). Dialogs fit inside the window and scroll their body, with the footer always visible.
- **Sign-in note:** "Changes usually apply straight away; if a user doesn't see one, they can sign out and back in." (replaces "Users see changes at their next sign-in.")
- **No typed confirmation:** the `REMOVE` step is gone. Review lists every item, removals first and in red, the summary says how many removals there are, and Confirm works straight away. Nothing is written before Confirm.
- **Apply SE permissions** (toolbar button): a role picker (Administrator pre-selected, else the first readable role; unreadable roles disabled) and a live preview. The set is 66 permissions. The target is that the role holds exactly the set: missing permissions are created (catalogue description if the name is in the catalogue, else the set's description) and granted, existing ones the role lacks are granted, and what the role holds outside the set is removed, except View and ManageExtensions. Names match exact-case first, then case-insensitively. "Stage and review" reads again, replaces that role's pending grants and removals (other roles' changes and unrelated creates stay), shows it in the grid, and opens the Review. If nothing would change it says "<Role> already has the SE permissions" (adding "; its pending changes were cleared" when there were any). The button is disabled while loading, applying or with a dialog open.
- **Safety additions from review:** after saving, every role a PUT was sent for has its whole list compared with what the server holds (lost and extra are named). A save that times out is "unverified", and Review refuses that role until a Reload shows its list or a minute has passed. Calls time out after 60 seconds; a 200 answer that is not JSON, or not a list, is an error. A review is pinned to its environment and the page is inert behind a dialog. Permissions are followed by id once an item has one.
