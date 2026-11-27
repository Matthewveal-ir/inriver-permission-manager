# Permission Manager for inriver Control Center

A bookmarklet that manages roles and permissions on inriver **Control Center**, from one grid. It reads the environment's permissions and roles, lets you create the documented permissions that are missing, grant them to roles and remove them again, and saves through Control Center's own API after a review step.

Why it runs on Control Center: role changes made through the Remoting or REST APIs are stored, but the permission cache ignores them, so users never see them (seen on demo-euw). Control Center's own save does take effect.

**Install page:** https://matthewveal-ir.github.io/inriver-permission-manager/ (drag the button to your bookmarks bar, then open your environment in Control Center and click it).

## Install by hand

Create a bookmark named "Permission Manager" and paste this as its URL:

```
javascript:(function(){if(window.__ipmLoading)return;window.__ipmLoading=1;var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js?t='+Date.now();s.onload=function(){window.__ipmLoading=0};s.onerror=function(){window.__ipmLoading=0;alert('Permission Manager could not load from cdn.jsdelivr.net')};document.head.appendChild(s)})()
```

The bookmark is only a loader (readable source: `loader.js`). It adds a script tag for `permission-manager.js` from jsDelivr, pinned to `@1`, which is the newest `v1.x.y` tag. Updates reach everyone without re-installing.

## What it does

- Reads `GET /api/inriver/permission` and `GET /api/inriver/role` with the `inRiverEnvironmentId` header.
- Shows the 66 known permissions in the community's groups (all collapsed at start) plus custom permissions found in the environment, next to every role (Administrator first, then A to Z).
- Tick a cell to grant, untick to remove. A pending grant is green, a pending removal is red with a strike-through. Ticking a role on a Missing permission also ticks Create. Group headers have a tri-state tick per role, and Create all missing. Shift-click selects a range in one column.
- **Apply SE permissions** (toolbar): pick a role and it is staged to hold exactly the 66-permission SE set: missing permissions are created and granted, existing ones granted, and anything outside the set removed (never View or ManageExtensions). It reads again first, replaces that role's pending changes, opens the review (removals listed first), and writes nothing until Confirm. "Exactly" covers the permissions Control Center lists for the environment; anything it does not list can be neither seen nor removed.
- Search, filters (status, group) and sort. Add custom permission (any name without spaces; underscores are fine).
- **Review & apply** reads again and previews every change. Nothing is written before Confirm. Removals are shown in red. Confirm re-checks the environment id.
- Apply creates the permissions one at a time, reads again, saves one `PUT /api/inriver/role` per changed role, then reads once more to verify. The result lists every item, with a summary and a Copy result button. Items that failed stay pending in the grid.
- The overlay is a window at 80% of the page, over the dimmed Control Center page. A **Full screen** button in the header fills the page and back (an in-page toggle; the choice is kept in `localStorage` when the browser allows it). Clicking the dimmed area does nothing.
- **Download backup** saves the current permissions and each role's permission list as JSON.

## Safety rules

Each one has a test case in `test/cases.js`.

- It never deletes a permission and never sends a delete request.
- `View` and `ManageExtensions` can never be removed from a role (the grid and the apply both refuse).
- A role is never saved when its permissions did not come back as a list, when its new list would be empty, when it looks empty now but had permissions at review, or when nothing would change.
- One apply at a time per tab, and leaving the page while an apply runs is warned about.
- Every call times out after 60 seconds and an answer that is not JSON (a signed-out session) is an error, never an empty environment.
- After saving, the server's whole list for each saved role is compared with what was saved, not only the items you asked for.
- All text goes in with `textContent`; no HTML is built from data. The overlay lives in a Shadow DOM, so the page's CSS cannot reach it.

## Limitations

- Chrome and Edge show a generic icon for bookmarklets (`javascript:` bookmarks); the bookmark cannot carry the inriver icon.
- It uses Control Center's internal, undocumented API. That API may change; the tool then fails loudly, item by item.
- Changes usually apply straight away; if a user doesn't see one, they can sign out and back in.
- Not covered: deleting permissions, creating or deleting roles, assigning users to roles, segment roles, restricted fields.
- Regions checked so far: **demo-euw** only. Other regions may have a different Content Security Policy. The app tries a constructable stylesheet first and falls back to a `<style>` element in the shadow root.
- Anyone who can push to this repository can run code in an admin's Control Center session through the loader. The repository is single-owner with 2FA.
- **Never rename or delete the GitHub account or this repository.** jsDelivr serves `gh/<account>/<repo>`; a freed name could be registered by someone else and then served through every installed bookmark.

## Tests

```
node run-tests.js
```

Runs the static checks (the script parses, no `innerHTML`, no delete requests, the loader is exactly the expected one everywhere) and every scripted case in headless Chrome or Edge, against a mock Control Center (`test/mock-data.js`). It needs Node, Python 3 and Chrome or Edge. Exit code 1 if anything fails.

```
node tools/mutate.js
```

Mutation checks: breaks `permission-manager.js` one safety rule at a time, runs the suite, and requires the named cases to fail. The file is restored afterwards, even on an error. It takes a few minutes.

`tools/make-install-files.py` regenerates `index.html` from `tools/index.template.html` and `loader.js`.

## Releasing

1. Change `permission-manager.js` and bump `VERSION` in it. Add the entry to `CHANGELOG.md`.
2. `node run-tests.js` must pass. After any change to a safety rule also run `node tools/mutate.js`, then `node run-tests.js` again, and check that `git diff --stat` shows only the changes you meant to make (the mutation script puts the file back, so nothing should be left over) before you tag.
3. Commit, then tag and push the tag by name: `git tag -a vX.Y.Z -m "vX.Y.Z"`, then `git push origin main vX.Y.Z`.
4. Purge the CDN cache, or `@1` can serve the old build for up to 7 days: open https://purge.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js
5. Click the bookmark on Control Center and check that the header shows the new version.

**Rolling back a bad release:** deleting a tag does not roll `@1` back, because jsDelivr keeps what it already cached for that tag. Fix the problem, tag a higher version (for example `v1.0.2`), push it, and purge `@1`. `@1` always resolves to the highest `v1.x.y` tag.

A new major version (`v2`) needs a new loader (`@2`), so the install page changes too.

## Licence

MIT, see `LICENSE`.
