# Progress

## 2026-11-27: first build (v1.0.0, not committed, not pushed)

Built from `PLAN.md` plus the coordinator's pre-check messages. `git init -b main` done locally, no commits.

**Done**
- `permission-manager.js` (IIFE, `VERSION = '1.0.0'`, Shadow DOM overlay, constructable stylesheet with `<style>` fallback, inline SVG iR icon, grid, review dialog, apply + verify, backup, copy result).
- `loader.js`, `index.html` (generated), `bookmark.html` (generated, EXPERIMENT), `README.md`, `CHANGELOG.md`, `LICENSE`, `assets/` (icon PNG, traced SVG, 32x32 PNG), `tools/` (generator and the two page templates).
- Tests: `node run-tests.js` = 18 static checks + 54 cases (all pass). Vendored harness in `test/harness/` (build.py and run.py adjusted: page is `test/page.html`, the app and loader are copied next to the built page, the output folder `test/harness/site/` is gitignored).

**Pre-check results used**
- CSP on demo-euw allows both style paths; the app tries `adoptedStyleSheets` first and falls back to a `<style>` element.
- Env name fields in order: `fullname`, `name`, `environmentName`, `displayName`, `environment`, then `customerSafename / environmentSafename`, then `host (host)`. Which field holds the name on other environments is still unconfirmed (`fullname` seen on demo-euw).
- Wrong page: no `inRiverGlobal` gives "Open this on a Control Center page for the environment"; `inRiverGlobal` without a current environment (the customer picker, or id -1) gives "Open a customer environment in Control Center first, then click Permission Manager again".

**Mutation checks** (temporarily break `permission-manager.js`, run all cases, restore; each must fail the intended case)

| Mutation | Cases that failed |
|---|---|
| drop the `inRiverEnvironmentId` header | H1 and nearly everything (every call is rejected) |
| `isProtected` always false (apply side) | R1, R3, B15 |
| `permLocked` always false (grid side) | G3, G6 |
| `readable()` always true (array guard) | G7, B13, BK2 |
| empty-list guard off | B9 |
| "looks empty now" guard off | B14 |
| no-change guard off | B17, B18 |
| busy guard on second load off | R7 |
| `locked()` always false (busy lock) | R7 |
| verify trusts a grant | B5, B6 |
| verify trusts a removal | B6b (added after the first run found no case caught it) |
| `textContent` replaced by `innerHTML` | R6 (and the static innerHTML check) |
| REMOVE gate off | R2 |
| environment check on Confirm off | E1 |
| apply uses the review's role read (stale) | B12, B13, B14, B17, B18 |
| role PUT drops unknown fields | B4, B19 |
| `<style>` fallback made empty | S2 |

(Superseded by `tools/mutate.js` in fix round 1, below.)

**Left to do**
- Review by the reviewer agent; live test on demo-euw (plan section "Live test"); ship steps (repo create, tag `v1.0.0`, Pages, purge).
- Verify live whether Chrome/Edge honour the icon in `bookmark.html`; if not, remove the "Import with icon" section from `tools/index.template.html`, regenerate, and delete `bookmark.html` and its static check.
- Confirm the Pages URL and the repo link once the repo exists.
- Files are written with CRLF line endings (Windows). Harmless for jsDelivr; add a `.gitattributes` with `* text=auto` if LF is wanted in the repo.

## 2026-11-27: Fix round 1 (review said FIX FIRST)

Still not committed or pushed. `node run-tests.js`: 19 static checks and 67 of 67 cases pass. `node tools/mutate.js`: all 30 mutations caught.

**MUST**
1. Verify compares each saved role's whole list (`finalIds` kept per saved group). A difference marks every item of that role failed with "the server's list differs from what was saved: lost X, Y; extra Z"; `lost`/`extra` per role are in the Copy result JSON (`roles`). Mock flag `?dropother`; case B20. B6 and B6b now expect the "differs" wording (a silent save is a whole-list difference).

**SHOULD**
2. Review pinned to its environment: `S.dlg.envId`, Review refuses if the environment already changed (case E3), Confirm refuses unless `d.envId`, `S.envId` and the current id agree (E1, E2). While a dialog is open header, toolbar, grid and bar are `inert`, focus goes into the dialog, and Reload/Discard/grid clicks do nothing even when scripted (E2).
3. `api()` throws on a 200 answer with a body that is not JSON; `readAll` (start-up, review, apply fresh read, verify read) throws unless both results are lists. Cases H7 (`?htmlok`), H8 (`?notlist`).
4. `findRole`: with a role id, only that id counts; no name fallback. Case B21.
5. README: `git tag -a` + `git push origin main vX.Y.Z`, rollback note, never rename or delete the account or repo, `node tools/mutate.js` in the release steps.
6. `bookmark.html` stays in the repo but is not linked from `index.html` or the README. It will be re-added to the install page only if the live test shows Chrome/Edge honour the icon.
- Extra tests: double Confirm (R8: DOM double click plus `__ipm.confirmApply()` twice, one PUT per role), upper-case `VIEW` permission (R9, `?upperview`), sticky header and name column with computed `position`, z-index order and scrolled positions (S4), the group filter on its own (G8).

**NITS**
- Closing (Escape or Close) with pending changes asks first inside the overlay (K1; K3 for nothing pending). No `window.confirm`; a static check guards that.
- 60 s timeout on every call (race with a timer; the harness fetch ignores AbortController, so the abort is best effort). Case T1 uses `?hangput` and `__ipm.setTimeoutMs`. `beforeunload` warning only while an apply runs (T2).
- Wording: "per tab", "66 known permissions", "(seen on demo-euw)".
- Add custom permission matching a Missing catalogue row: "X is in the list: tick Create on its row" (G10).
- Backup has `readAt` (BK1).
- `tools/mutate.js` is in the repo.

**Mutation table** (`node tools/mutate.js`; each must make the named cases fail)

| # | Mutation | Failing cases (all expected ones present) |
|---|---|---|
| 0 | drop the environment header | H1 and nearly all |
| 1 | `isProtected` always false | R1, R3, B15, R9 |
| 2 | `permLocked` always false | G3, G6, R9 |
| 3 | `readable()` always true | G7, B13, BK2 |
| 4 | empty-list guard off | B9 |
| 5 | "looks empty now" guard off | B14 |
| 6 | no-change guard off | B17, B18 |
| 7 | second-load busy guard off | R7 |
| 8 | `locked()` always false | R7 |
| 9 | double apply guard off | R8 |
| 10 | verify trusts a grant | B5, T1 |
| 11 | verify trusts a removal | B5b |
| 12 | no whole-list compare | B6, B6b, B20 |
| 13 | `textContent` to `innerHTML` | R6 |
| 14 | REMOVE gate off | R2 |
| 15 | environment check on Confirm off | E1, E2 |
| 16 | review not pinned | E2 |
| 17 | no inert behind a dialog | E2 |
| 18 | Review does not check the environment | E3 |
| 19 | stale role read in apply | B12, B13, B14, B17, B18 |
| 20 | PUT drops unknown fields | B4, B19 |
| 21 | role id with no match falls back to name | B21 |
| 22 | non-JSON 200 accepted | H7 |
| 23 | non-list accepted | H8 |
| 24 | no timeout | T1 |
| 25 | no warning while applying | T2 |
| 26 | closing with changes does not ask | K1 |
| 27 | backup without `readAt` | BK1 |
| 28 | Add custom ignores Missing catalogue row | G10 |
| 29 | `<style>` fallback empty | S2 |

**Not done / notes**
- A double click cannot really happen in the DOM (the Confirm button is replaced at once), so the double-apply guard is tested by calling `confirmApply` directly through the test hook.
- A timed-out PUT may still be applied by the server later; the verify read then shows the truth and the grid follows it.
- After a whole-list mismatch the grid re-renders from the verify read, so the grants that did land are not pending any more; the lost permission shows as unticked.
- Files still have CRLF line endings.

## 2026-11-27: Fix round 2 (re-review verdict SHIP)

Not committed or pushed. `node run-tests.js`: 19 static checks, 72 of 72 cases. `node tools/mutate.js`: 37 mutations, all caught (the full run flagged three stale patterns and one weak mutation; fixed in `tools/mutate.js`, and those four re-run alone and caught).

- **SHOULD 1:** the whole-list compare runs for every role where a PUT was sent (saved, refused, or timed out). Server list equal to the sent list: it saved (late), items judged normally. Equal to the list from before: it did not, items fail with the PUT error (a plain 200 that changed nothing still gets the "differs" message). Anything else: every item of the role fails with lost/extra names. A write answered 200 with a non-JSON body is "sent, unknown" and the compare decides; reads still must be JSON. Cases B22 (`?putapply500`), B23 (`?putplain`, done), B24 (`?putplainnoop`, verify decides).
- **SHOULD 2:** a timed-out PUT whose list is not the sent one at the verify read: items are "unverified" ("timed out: it may still be saved. Reload in a minute before applying again"). The role is remembered in `S.timedOut`; Review refuses changes to it ("<Role> had a save that timed out: Reload first") until a Reload that starts at least 60 s after the timeout, or shows the role's list equal to the sent list. `?hangput` now applies the list after 1.5 s. Cases T1, T3, T4 (T4 moves the clock back by editing `S.timedOut[..].at`).
- **Nits:** the dialog has `tabindex="-1"` and takes focus during the Applying stage (R7). README release step 2: run `node tools/mutate.js`, then `node run-tests.js` again, and check `git diff --stat` before tagging.

Mutation delta (new or changed entries in `tools/mutate.js`):

| # | Mutation | Failing cases |
|---|---|---|
| 12 | no whole-list compare (every role counts as landed) | B6, B6b, B20, B22, B24, T1, T3, T4 |
| 24 | no timeout (the timer never rejects) | T1, T3, T4 |
| 29 | compare only for roles whose PUT answered ok | T1, B22 |
| 30 | a write with a non-JSON body is a hard error | B24 |
| 31 | a timed-out save is failed, not unverified | T1 |
| 32 | Review does not refuse a timed-out role | T3, T4 |
| 33 | a Reload is not trusted after a quiet minute | T4 |
| 34 | a Reload does not notice the sent list landed | T3 |
| 35 | the dialog is not focused while it applies | R7 |

Notes: mutation 30 was first MISSED, because a landed list made the outcome the same whatever the write error said. B24 (a non-JSON 200 that applied nothing) separates the two by message, and catches it. Mutation 22 and 24 had stale patterns after the rewrite and were updated.
