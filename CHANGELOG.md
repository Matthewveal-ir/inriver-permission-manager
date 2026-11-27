# Changelog

## 1.0.0 (not yet released)

First version: one standalone bookmarklet that runs entirely on Control Center. It replaces the Environment Manager Permissions tab, the PermissionManager extension, and the clipboard hand-off to the Apply permissions bookmarklet.

- Permissions grid with the 66 documented permissions in the community's groups, custom permissions, role columns, per-role group ticks, Create all missing, search, filters, sort, shift-click ranges, Add custom permission.
- Review dialog (fresh read, item-by-item preview, removals in red), environment re-check on Confirm, apply with verify read, summary, Copy result.
- Apply SE permissions: stages a role to hold exactly the 66-permission SE set (creates, grants, removals; View and ManageExtensions never removed), then opens the review.
- Review summary counts removals and lists them first; dialogs fit the window; Apply SE permissions reads again before staging.
- Download backup (JSON).
- Opens as a window at 80% of the page over the dimmed Control Center page, with a remembered Full screen toggle.
- Overlay in a Shadow DOM, with a constructable stylesheet and a `<style>` fallback.
- Loader bookmark served from jsDelivr (`@1`) and a GitHub Pages install page. (`bookmark.html`, a bookmarks file with the inriver icon, is in the repo but not linked: it is an experiment.)
- After saving, each saved role's whole list is compared with what the server now holds; calls time out after 60 seconds; an answer that is not JSON or not a list is an error; the review is pinned to its environment and the page is inert behind a dialog; closing with unsaved changes asks first.
