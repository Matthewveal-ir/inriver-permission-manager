// Scripted cases for Permission Manager, run against a mock Control Center (test/mock-data.js).
// Run: node run-tests.js   (or: python test/harness/run.py .)
// The app lives in a shadow root, so these cases reach it through q()/qa() below instead of the harness's document selectors.
// Ids: W = wrong page, H = header, S = styles and isolation, K = keys and closing, G = grid, R = review and safety rules,
// B = apply (carried over from the Environment Manager helper, B3 to B26), L = loader, E = environment check, BK = backup.
(function () {
  var test = window.__harness.test;
  var HOST_ID = 'inriver-permission-manager';
  var DELETE = String.fromCharCode(68, 69, 76, 69, 84, 69);

  // ---------- helpers ----------
  function host() { return document.getElementById(HOST_ID); }
  function sr() { var h = host(); return h && h.shadowRoot; }
  function q(sel) { var r = sr(); return r ? r.querySelector(sel) : null; }
  function qa(sel) { var r = sr(); return r ? Array.prototype.slice.call(r.querySelectorAll(sel)) : []; }
  function txt(sel) { var n = q(sel); return n ? n.textContent.replace(/\s+/g, ' ').trim() : null; }
  // like t.expectText, but inside the shadow root
  function etext(t, sel, sub) { var v = txt(sel); if (v === null) t.fail('expected "' + sub + '" in ' + sel + ', but nothing matches'); else if (v.indexOf(sub) === -1) t.fail('expected "' + sub + '" in ' + sel + ', got "' + v + '"'); }
  function ck(x) { var n = typeof x === 'string' ? q(x) : x; if (!n) throw new Error('no element ' + x); n.click(); }
  function calls() { return window.__cc.calls; }
  function writes() { return calls().filter(function (c) { return c.method !== 'GET'; }); }
  function puts() { return writes().filter(function (c) { return c.method === 'PUT'; }); }
  function seq() { return calls().map(function (c) { return c.method + ' ' + c.path; }); }
  function names(perms) { return perms.map(function (p) { return p.name; }).join(); }
  function serverPerms(roleName) { return window.__ccState().roles.filter(function (r) { return r.name === roleName; })[0].permissions.map(function (p) { return p.name; }).join(); }
  function bar() { return txt('[data-bm="bar-info"]'); }
  function loadApp() {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'permission-manager.js?' + Date.now() + Math.random();
      s.onload = resolve; s.onerror = function () { reject(new Error('permission-manager.js did not load')); };
      document.head.appendChild(s);
    });
  }
  async function open(t) {
    await loadApp();
    await t.waitFor(function () { return q('[data-bm="grid"]'); });
    await t.idle();
  }
  function expandAll() { ck('[data-bm="expand-all"]'); }
  function row(name) { return q('tr[data-perm="' + name + '"]'); }
  function cell(name, roleId) { var r = row(name); if (!r) throw new Error('no row ' + name + ' (is its group expanded?)'); return r.querySelector('input[data-action="pcell"][data-r="' + roleId + '"]'); }
  function tick(name, roleId) { ck(cell(name, roleId)); }
  function groupRow(g) { return q('tr.pg-row[data-group="' + g + '"]'); }
  function groupTickOf(g, roleId) { return groupRow(g).querySelector('input[data-action="pgrole"][data-r="' + roleId + '"]'); }
  function groupLabel(g) { var r = groupRow(g); return r ? r.querySelector('[data-bm="group-label"]').textContent : null; }
  function createBox(name) { return row(name).querySelector('input[data-action="pcreate"]'); }
  function addCustom(name, desc) {
    var n = q('[data-bm="add-name"]'), d = q('[data-bm="add-desc"]');
    n.value = name; d.value = desc || '';
    ck('[data-bm="add"]');
  }
  function dlgRows() { return qa('[data-bm="dialog"] [data-bm="row"]'); }
  function rowText(r) { return r.textContent.replace(/\s+/g, ' ').trim(); }
  function dlgRow(label) { return dlgRows().filter(function (x) { return rowText(x).indexOf(label) !== -1; })[0]; }
  function dlgStatus(label) { var r = dlgRow(label); return r ? r.getAttribute('data-status') : null; }
  function summary(t) { return txt('[data-bm="dialog"] [data-bm="summary"]'); }
  async function review(t) {
    await t.click(q('[data-bm="review"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"]'); });
  }
  async function confirm(t) {
    await t.click(q('[data-bm="confirm"]'));
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
  }
  function noDelete(t) { t.expect(!calls().some(function (c) { return c.method === DELETE; }), 'nothing is ever deleted'); }
  function injectRevoke(permName, role) {
    var S = window.__ipm.S, k = permName.toLowerCase() + '\u0001' + role.id;
    S.revoke[k] = { name: permName, role: role.name, roleId: String(role.id), permId: role.permId };
  }
  // the standard scenario: a create with a grant, a grant, a removal (Syndicate_User is a Missing catalogue permission)
  function std() {
    expandAll();
    tick('SyndicateAdvance_User', 2);
    tick('ContentStore', 2);
    tick('AddComments', 3);   // Reader has it: unticking is a removal
  }

  // ---------- W: the wrong page ----------
  test('W1', 'No inRiverGlobal at all: the "Open this on a Control Center page" alert, no overlay, no calls', { query: 'noenv' }, async function (t) {
    await loadApp();
    t.expect(t.dialogs.length === 1 && t.dialogs[0].message === 'Open this on a Control Center page for the environment', 'alert: ' + JSON.stringify(t.dialogs));
    t.expect(host() === null, 'no overlay');
    t.expect(calls().length === 0, 'no calls');
  });
  test('W2', 'The customer picker (inRiverGlobal but no currentEnvironment): the "Open a customer environment" alert, no overlay, no calls', { query: 'picker' }, async function (t) {
    await loadApp();
    t.expect(t.dialogs.length === 1 && t.dialogs[0].message === 'Open a customer environment in Control Center first, then click Permission Manager again', 'alert: ' + JSON.stringify(t.dialogs));
    t.expect(host() === null && calls().length === 0, 'no overlay, no calls');
  });
  test('W3', 'The environment id is -1: the same "Open a customer environment" alert', { query: 'envunknown' }, async function (t) {
    await loadApp();
    t.expect(t.dialogs.length === 1 && /^Open a customer environment/.test(t.dialogs[0].message), 'alert: ' + JSON.stringify(t.dialogs));
    t.expect(host() === null && calls().length === 0, 'no overlay, no calls');
  });

  // ---------- H: the header ----------
  test('H1', 'Header: title, version, environment name and id, Reload / Download backup / Close; only the two reads at start-up, both with the environment header', async function (t) {
    await open(t);
    t.expect(txt('[data-bm="title"]') === 'Permission Manager', 'title');
    t.expect(txt('[data-bm="version"]') === 'v1.0.0', 'version: ' + txt('[data-bm="version"]'));
    t.expect(txt('[data-bm="env"]') === 'Environment: Demo Environment (id 42)', 'env: ' + txt('[data-bm="env"]'));
    ['reload', 'backup', 'close'].forEach(function (b) { t.expect(q('[data-bm="' + b + '"]') && !q('[data-bm="' + b + '"]').disabled, 'button ' + b); });
    t.expect(q('[data-bm="logo"]') && q('[data-bm="logo"]').querySelector('path'), 'the inriver icon is an inline svg');
    t.expect(seq().join('|') === 'GET /api/inriver/permission|GET /api/inriver/role', 'start-up reads: ' + seq());
    t.expect(calls().every(function (c) { return c.env === '42'; }), 'the inRiverEnvironmentId header on every call');
    t.expect(writes().length === 0, 'nothing written');
  });
  test('H2', 'The name comes from displayName when fullname is missing, and the field is recorded', { query: 'envdisplay' }, async function (t) {
    await open(t);
    t.expect(txt('[data-bm="env"]') === 'Environment: Demo Display (id 42)', 'env: ' + txt('[data-bm="env"]'));
    t.expect(window.__ipm.S.envField === 'displayName', 'field: ' + window.__ipm.S.envField);
  });
  test('H3', 'No name field: the customer and environment safenames are used', { query: 'envsafename' }, async function (t) {
    await open(t);
    t.expect(txt('[data-bm="env"]') === 'Environment: democustomer / demo-env (id 42)', 'env: ' + txt('[data-bm="env"]'));
    t.expect(window.__ipm.S.envField === 'customerSafename / environmentSafename', 'field: ' + window.__ipm.S.envField);
  });
  test('H4', 'Nothing at all: the host is shown with "(host)" so it is not mistaken for the environment name', { query: 'noenvname' }, async function (t) {
    await open(t);
    t.expect(/^Environment: .+ \(host\) \(id 42\)$/.test(txt('[data-bm="env"]')), 'env: ' + txt('[data-bm="env"]'));
    t.expect(window.__ipm.S.envField === '', 'no field recorded');
  });
  test('H5', 'A Control Center read that fails at start-up is shown with its message, nothing is written, and Reload tries again', { query: 'readfail' }, async function (t) {
    await open2(t);
    etext(t, '[data-bm="load-error"]', 'Control Center is busy');
    t.expect(q('[data-bm="review"]').disabled, 'Review & apply is disabled');
    t.expect(writes().length === 0, 'nothing written');
    await t.click(q('[data-bm="reload"]'));
    await t.waitFor(function () { return q('[data-bm="grid"]'); });
    t.expect(qa('tr.pg-row').length === 10, 'the grid is there after Reload');
    t.expect(txt('[data-bm="message"]') === '', 'the message is gone');
  });
  test('H6', 'A rejected environment (400 "blank Customer Environment") is shown, not swallowed', { query: 'badenv' }, async function (t) {
    await open2(t);
    etext(t, '[data-bm="load-error"]', 'blank Customer Environment');
    t.expect(qa('tr[data-perm]').length === 0 && writes().length === 0, 'no grid, no writes');
  });
  // like open(), but the grid may not appear (a failed read)
  async function open2(t) {
    await loadApp();
    await t.waitFor(function () { return q('[data-bm="load-error"]') || q('[data-bm="grid"]'); });
    await t.idle();
  }

  // ---------- S: styles and isolation ----------
  test('S1', 'Styles: a constructable stylesheet is used when it works (no <style> element)', async function (t) {
    await open(t);
    var root = sr();
    t.expect(root.adoptedStyleSheets.length === 1 && root.querySelectorAll('style').length === 0, 'sheet used: ' + root.adoptedStyleSheets.length + ' sheets, ' + root.querySelectorAll('style').length + ' style elements');
    t.expect(host().getAttribute('data-styles') === 'sheet', 'data-styles: ' + host().getAttribute('data-styles'));
    expandAll(); tick('ContentStore', 2);
    t.expect(getComputedStyle(cell('ContentStore', 2).parentNode).backgroundColor === 'rgb(215, 245, 233)', 'a pending grant is green: ' + getComputedStyle(cell('ContentStore', 2).parentNode).backgroundColor);
  });
  test('S2', 'Styles: when constructable stylesheets are not available the same CSS goes in a <style> element inside the shadow root', { query: 'nosheet' }, async function (t) {
    await open(t);
    var root = sr();
    t.expect(root.adoptedStyleSheets.length === 0 && root.querySelectorAll('style').length === 1, 'fallback: ' + root.adoptedStyleSheets.length + ' sheets, ' + root.querySelectorAll('style').length + ' style elements');
    t.expect(host().getAttribute('data-styles') === 'style', 'data-styles: ' + host().getAttribute('data-styles'));
    expandAll(); tick('ContentStore', 2); tick('EditTableView', 2);
    t.expect(getComputedStyle(cell('ContentStore', 2).parentNode).backgroundColor === 'rgb(215, 245, 233)', 'green grant');
    t.expect(getComputedStyle(cell('EditTableView', 2).parentNode).backgroundColor === 'rgb(251, 220, 220)', 'red removal');
    t.expect(getComputedStyle(cell('EditTableView', 2).parentNode, '::after').borderTopStyle === 'solid', 'with a strike-through');
  });
  test('S3', 'Isolation: the page\'s own CSS (it hides buttons and divs and sets a font) cannot reach the overlay; the host is above everything; nothing of the overlay is in the page DOM', async function (t) {
    await open(t);
    var h = host(), reload = q('[data-bm="reload"]');
    t.expect(h.shadowRoot && h.shadowRoot.mode === 'open', 'open shadow root');
    t.expect(getComputedStyle(h).position === 'fixed' && getComputedStyle(h).zIndex === '2147483647', 'fixed, max z-index: ' + getComputedStyle(h).position + ' ' + getComputedStyle(h).zIndex);
    t.expect(h.getBoundingClientRect().width === window.innerWidth && h.getBoundingClientRect().height === window.innerHeight, 'the host (the dimmed backdrop) covers the page');
    t.expect(reload.getClientRects().length > 0 && getComputedStyle(reload).display !== 'none', 'a button the page CSS tries to hide is visible');
    t.expect(getComputedStyle(reload).fontSize !== '3px' && getComputedStyle(q('.title')).fontFamily.indexOf('Comic') === -1, 'the page font does not leak in: ' + getComputedStyle(q('.title')).fontFamily);
    t.expect(getComputedStyle(q('.title')).color !== 'rgb(255, 0, 0)', 'the page colour does not leak in');
    t.expect(document.querySelectorAll('[data-bm]').length === 0 && h.children.length === 0, 'no overlay element in the light DOM');
    t.expect(document.body.lastElementChild === h, 'the host is the last child of body');
  });

  // ---------- K: keys and closing ----------
  test('K1', 'Escape closes a dialog first; with unsaved changes closing the overlay asks first (inside the overlay); Keep working keeps everything; Close and discard closes', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    await t.key(document, 'Escape');
    t.expect(q('[data-bm="dialog"]') === null && host() !== null, 'the first Escape closes the review dialog only');
    await t.key(document, 'Escape');
    t.expect(host() !== null && txt('[data-bm="close-confirm"]') === '1 change not applied will be lost.', 'the second Escape asks: ' + txt('[data-bm="close-confirm"]'));
    t.expect(t.dialogs.length === 0, 'not a window.confirm');
    await t.key(document, 'Escape');
    t.expect(host() !== null && q('[data-bm="dialog"]') === null && bar() === '1 change: 0 creates, 1 grant, 0 removals', 'Escape on the question means keep working, the change is still pending');
    ck('[data-bm="close"]');
    t.expect(q('[data-bm="close-confirm"]') !== null, 'Close asks too');
    ck('[data-bm="cancel"]');
    t.expect(host() !== null && q('[data-bm="dialog"]') === null, 'Keep working');
    ck('[data-bm="close"]'); ck('[data-bm="close-discard"]');
    t.expect(host() === null, 'Close and discard closes the overlay');
    t.expect(writes().length === 0, 'nothing written');
  });
  test('K3', 'With nothing pending Escape and Close close the overlay at once', async function (t) {
    await open(t);
    await t.key(document, 'Escape');
    t.expect(host() === null, 'Escape closes it');
    await loadApp();
    await t.waitFor(function () { return q('[data-bm="grid"]'); });
    ck('[data-bm="close"]');
    t.expect(host() === null, 'Close closes it');
  });
  test('K2', 'A second load while the overlay is open brings it to the front and keeps its state; nothing is read again', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    var h = host(), later = document.createElement('p'); later.textContent = 'later'; document.body.appendChild(later);
    var n = calls().length;
    await loadApp();
    t.expect(host() === h && document.querySelectorAll('#' + HOST_ID).length === 1, 'the same single overlay');
    t.expect(document.body.lastElementChild === h, 'moved to the front');
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'its state is kept: ' + bar());
    t.expect(calls().length === n && t.dialogs.length === 0, 'no new calls, no alert');
  });

  // ---------- G: the grid ----------
  test('G1', 'Rows: the 66-row catalogue plus the custom permissions of the environment, with the right statuses; names match exact-case first, then case-insensitively; columns Administrator first, then A to Z', async function (t) {
    await open(t);
    expandAll();
    t.expect(qa('tr[data-perm]').length === 68, 'rows: ' + qa('tr[data-perm]').length + ' (66 + 2 custom)');
    function st(n) { var r = row(n); return r && r.querySelector('[data-bm="status"]').textContent; }
    t.expect(st('View') === 'Exists' && st('AddFile') === 'Exists', 'View, AddFile exist');
    t.expect(st('SyndicateAdvance_Config') === 'Missing', 'SyndicateAdvance_Config is missing');
    t.expect(st('InspireUser') === 'Exists', 'InspireUser exists through "inspireuser" (case-insensitive)');
    t.expect(row('inspireuser') === null, 'and "inspireuser" is not shown as a custom row');
    t.expect(st('Custom_One') === 'Custom', 'Custom_One is custom');
    t.expect(st('addfile') === 'Custom' && st('AddFile') === 'Exists', 'addfile (differs only by case) gets its own custom row, AddFile keeps the exact match');
    t.expect(row('Custom_One').children[2].textContent === 'Custom' && row('View').children[2].textContent === 'General', 'the group column');
    t.expect(row('View').children[3].textContent === 'User can log in to the system, view, and search data.', 'descriptions come from the catalogue');
    t.expect(qa('th[data-r]').map(function (h) { return h.getAttribute('data-r'); }).join() === '1,6,2,3,4', 'role columns: ' + qa('th[data-r]').map(function (h) { return h.textContent; }).join());
    t.expect(createBox('SyndicateAdvance_Config') !== null && row('View').querySelector('input[data-action="pcreate"]') === null, 'Missing rows have a Create box, others do not');
  });
  test('G2', 'Groups: all collapsed at start with counts; expand one, expand all, collapse all', async function (t) {
    await open(t);
    t.expect(qa('tr.pg-row').length === 10 && qa('tr[data-perm]').length === 0, 'ten collapsed groups, no rows');
    t.expect(groupLabel('General') === 'General · 9 · 7 missing', 'label: ' + groupLabel('General'));
    t.expect(groupLabel('Inspire') === 'Inspire · 11 · 9 missing', 'label: ' + groupLabel('Inspire'));
    t.expect(groupLabel('Custom') === 'Custom · 2', 'label: ' + groupLabel('Custom'));
    t.expect(groupRow('Syndication').querySelector('button[data-action="pg-create-missing"]') !== null, 'Create all missing on a group with missing rows');
    t.expect(groupRow('Custom').querySelector('button[data-action="pg-create-missing"]') === null, 'and not where nothing is missing');
    ck(groupRow('Inspire').querySelector('button[data-action="pgroup"]'));
    t.expect(qa('tr[data-perm]').length === 11 && groupRow('Inspire').querySelector('button[data-action="pgroup"]').getAttribute('aria-expanded') === 'true', 'Inspire open with 11 rows');
    t.expect(groupRow('Links').querySelector('button[data-action="pgroup"]').getAttribute('aria-expanded') === 'false', 'the others stay closed');
    expandAll();
    t.expect(qa('tr[data-perm]').length === 68, 'expand all: ' + qa('tr[data-perm]').length);
    ck('[data-bm="collapse-all"]');
    t.expect(qa('tr[data-perm]').length === 0 && qa('tr.pg-row').length === 10, 'collapse all');
  });
  test('G3', 'Group tick per role: tri-state; ticking grants (and creates what is missing), unticking removes, protected cells are skipped', async function (t) {
    await open(t);
    var g = 'Workflows and Table view', tickE = groupTickOf(g, 2);
    t.expect(tickE.indeterminate === true && tickE.checked === false, 'Editor has EditTableView only: mixed');
    t.expect(groupTickOf(g, 1).indeterminate === true, 'Administrator: mixed too (EditTableView only)');
    ck(tickE);
    t.expect(bar() === '8 changes: 4 creates, 4 grants, 0 removals', 'ticked: ' + bar());
    t.expect(groupTickOf(g, 2).checked === true && groupTickOf(g, 2).indeterminate === false, 'now all');
    t.expect(groupTickOf(g, 3).checked === false && groupTickOf(g, 3).indeterminate === true, 'other roles are not touched');
    ck(groupTickOf(g, 2));
    t.expect(bar() === '5 changes: 4 creates, 0 grants, 1 removal', 'unticked: ' + bar());
    // Administrator, General: View is protected
    ck(groupTickOf('General', 1));
    t.expect(groupTickOf('General', 1).checked === true, 'all General ticked for Administrator');
    ck(groupTickOf('General', 1));
    var S = window.__ipm.S;
    t.expect(S.revoke['contentstore\u00011'] && !S.revoke['view\u00011'], 'unticking removes ContentStore but never View');
    expandAll();
    t.expect(cell('View', 1).checked === true && cell('View', 1).disabled, 'View stays ticked and locked');
    t.expect(groupTickOf('General', 1).indeterminate === true, 'the group tick shows mixed again');
  });
  test('G4', 'Create all missing (group) and Select all missing (everything)', async function (t) {
    await open(t);
    ck(groupRow('Syndication').querySelector('button[data-action="pg-create-missing"]'));
    t.expect(bar() === '5 changes: 5 creates, 0 grants, 0 removals', 'group: ' + bar());
    ck('[data-bm="all-missing"]');
    t.expect(bar() === '58 changes: 58 creates, 0 grants, 0 removals', 'all: ' + bar());
    expandAll();
    t.expect(qa('input[data-action="pcreate"]').every(function (c) { return c.checked; }) && qa('input[data-action="pcreate"]').length === 58, 'every Missing row has Create ticked');
  });
  test('G5', 'A cell on a Missing row also ticks Create (green); unticking Create drops the grant; a removal is red with a strike-through', async function (t) {
    await open(t);
    expandAll();
    tick('SyndicateAdvance_Config', 3);
    t.expect(bar() === '2 changes: 1 create, 1 grant, 0 removals', 'bar: ' + bar());
    t.expect(createBox('SyndicateAdvance_Config').checked === true, 'Create is ticked');
    t.expect(cell('SyndicateAdvance_Config', 3).parentNode.classList.contains('add') && getComputedStyle(cell('SyndicateAdvance_Config', 3).parentNode).backgroundColor === 'rgb(215, 245, 233)', 'green');
    ck(createBox('SyndicateAdvance_Config'));
    t.expect(bar() === 'No changes' && cell('SyndicateAdvance_Config', 3).checked === false, 'unticking Create drops the grant: ' + bar());
    tick('AddComments', 3);
    var td = cell('AddComments', 3).parentNode;
    t.expect(bar() === '1 change: 0 creates, 0 grants, 1 removal', 'removal: ' + bar());
    t.expect(td.classList.contains('rev') && getComputedStyle(td).backgroundColor === 'rgb(251, 220, 220)' && getComputedStyle(td, '::after').borderTopStyle === 'solid', 'red with a strike-through');
    tick('AddComments', 3);
    t.expect(bar() === 'No changes', 'ticking it again undoes the removal');
  });
  test('G6', 'Locked cells: View and ManageExtensions cannot be unticked (tooltip "Protected"); where a role lacks them they can be granted', async function (t) {
    await open(t);
    expandAll();
    ['View', 'ManageExtensions'].forEach(function (n) {
      var c = cell(n, 1);
      t.expect(c.checked && c.disabled && c.parentNode.getAttribute('title') === 'Protected', n + ' for Administrator is locked with the tooltip');
      c.click();
    });
    t.expect(bar() === 'No changes', 'clicking a locked cell changes nothing');
    t.expect(!cell('View', 4).disabled, 'Tiny has no View: not locked');
    tick('View', 4);
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'granting View to Tiny: ' + bar());
  });
  test('G7', 'A role whose permissions did not come back: its column shows a warning, its cells are disabled, it is never changed; the other roles still work', { query: 'noperms' }, async function (t) {
    await open(t);
    expandAll();
    t.expect(q('th[data-r="2"] [data-bm="role-warn"]') !== null && q('th[data-r="3"] [data-bm="role-warn"]') === null, 'warning on Editor only');
    t.expect(q('th[data-r="2"]').getAttribute('title') === "Couldn't read this role's permissions", 'with a tooltip');
    var ec = qa('input[data-action="pcell"][data-r="2"]');
    t.expect(ec.length > 60 && ec.every(function (c) { return c.disabled; }), 'every Editor cell is disabled');
    t.expect(ec[0].parentNode.getAttribute('title') === "Couldn't read this role's permissions", 'cell tooltip');
    t.expect(groupTickOf('General', 2).disabled, 'and the group tick');
    ec[0].click(); groupTickOf('General', 2).click();
    t.expect(bar() === 'No changes', 'nothing can be pending for it');
    tick('ContentStore', 3);
    await review(t); await confirm(t);
    t.expect(puts().length === 1 && puts()[0].body.id === 3, 'only Reader is saved: ' + puts().map(function (p) { return p.body.id; }));
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });
  test('G8', 'Search, filters and sort work inside groups; empty groups hide', async function (t) {
    await open(t);
    var S = q('[data-bm="search"]');
    await t.type(S, 'syndicate');
    t.expect(qa('tr.pg-row').length === 1 && groupLabel('Syndication') === 'Syndication · 4 · 4 missing', 'search "syndicate": ' + qa('tr.pg-row').map(function (r) { return r.getAttribute('data-group'); }));
    expandAll();
    t.expect(qa('tr[data-perm]').length === 4, 'four rows');
    await t.type(S, 'zzzz');
    t.expect(q('[data-bm="no-matches"]') !== null && qa('tr.pg-row').length === 0, 'no matches');
    await t.type(S, '');
    t.expect(qa('tr.pg-row').length === 10, 'cleared');
    await t.type(q('[data-bm="filter-status"]'), 'Custom');
    t.expect(qa('tr.pg-row').length === 1 && groupLabel('Custom') === 'Custom · 2', 'status Custom shows only the Custom group');
    await t.type(q('[data-bm="filter-status"]'), 'Exists');
    await t.type(q('[data-bm="filter-group"]'), 'Inspire');
    t.expect(qa('tr[data-perm]').map(function (r) { return r.getAttribute('data-perm'); }).join() === 'InspireAdmin,InspireUser', 'Exists + Inspire: ' + qa('tr[data-perm]').map(function (r) { return r.getAttribute('data-perm'); }));
    await t.type(q('[data-bm="filter-status"]'), '');
    var order = function () { return qa('tr[data-perm]').map(function (r) { return r.getAttribute('data-perm'); }); };
    t.expect(order()[0] === 'InspireAdmin' && order().length === 11, 'default order is the catalogue order');
    await t.type(q('[data-bm="sort"]'), 'name');
    t.expect(order()[0] === 'EnrichAssistantUser' && order()[1] === 'GlossaryAppAdmin', 'sorted by name: ' + order().slice(0, 2));
    await t.type(q('[data-bm="sort"]'), 'status');
    var sts = qa('tr[data-perm] [data-bm="status"]').map(function (s) { return s.textContent; });
    t.expect(sts.slice(0, 9).every(function (s) { return s === 'Missing'; }) && sts.slice(9).every(function (s) { return s === 'Exists'; }), 'sorted by status, Missing first: ' + sts);
    t.expect(order()[0] === 'InspireBatchUser', 'stable within a status');
    await t.type(q('[data-bm="filter-group"]'), '');
    t.expect(qa('tr.pg-row').length === 10, 'group filter cleared');
    await t.type(q('[data-bm="filter-group"]'), 'Links');
    t.expect(qa('tr.pg-row').length === 1 && groupLabel('Links') === 'Links · 5 · 5 missing', 'group filter alone: ' + qa('tr.pg-row').map(function (r) { return r.getAttribute('data-group'); }));
    expandAll();
    t.expect(qa('tr[data-perm]').length === 5 && qa('tr[data-perm]').every(function (r) { return r.children[2].textContent === 'Links'; }), 'only Links rows');
    await t.type(q('[data-bm="filter-group"]'), '');
  });
  test('G9', 'Shift-click selects a range in one column; a click in another column starts again', async function (t) {
    await open(t);
    ck(groupRow('Entities').querySelector('button[data-action="pgroup"]'));
    tick('AddEntity', 3);
    t.expect(bar() === '2 changes: 1 create, 1 grant, 0 removals', 'first click: ' + bar());
    cell('CopyEntity', 3).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, shiftKey: true }));
    t.expect(bar() === '6 changes: 3 creates, 3 grants, 0 removals', 'shift-click CopyEntity: ' + bar());
    t.expect(cell('UpdateEntity', 3).checked && !cell('LockEntity', 3).checked, 'AddEntity to CopyEntity are ticked, LockEntity is not');
    cell('DeleteEntity', 4).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, shiftKey: true }));
    t.expect(cell('DeleteEntity', 4).checked && !cell('LockEntity', 4).checked && bar() === '8 changes: 4 creates, 4 grants, 0 removals', 'a shift-click in a different column acts on one cell: ' + bar());
  });
  test('G10', 'Add custom permission: underscores allowed; empty, whitespace and duplicate names refused', async function (t) {
    await open(t);
    var msg = function () { return txt('[data-bm="add-msg"]'); };
    addCustom('');
    t.expect(msg() === 'Enter a permission name' && bar() === 'No changes', 'empty: ' + msg());
    addCustom('has space');
    t.expect(msg() === "A permission name can't contain spaces", 'whitespace: ' + msg());
    addCustom('View');
    t.expect(msg() === 'A permission named View already exists', 'existing: ' + msg());
    addCustom('view');
    t.expect(msg() === 'A permission named view already exists', 'case-insensitive: ' + msg());
    addCustom('syndicateadvance_config');
    t.expect(msg() === 'SyndicateAdvance_Config is in the list: tick Create on its row', 'a Missing catalogue name points to the row: ' + msg());
    expandAll(); ck(createBox('SyndicateAdvance_Config'));
    addCustom('SyndicateAdvance_Config');
    t.expect(/already exists/.test(msg()), 'once Create is ticked it is pending: ' + msg());
    ck(createBox('SyndicateAdvance_Config'));
    addCustom('custom_one');
    t.expect(/already exists/.test(msg()), 'an environment custom permission: ' + msg());
    addCustom('Brand_New_Perm', 'My description');
    t.expect(msg() === '' && bar() === '1 change: 1 create, 0 grants, 0 removals', 'accepted: ' + bar());
    t.expect(row('Brand_New_Perm') && row('Brand_New_Perm').querySelector('[data-bm="status"]').textContent === 'Missing' && row('Brand_New_Perm').children[2].textContent === 'Custom', 'a Missing row in the Custom group, opened');
    t.expect(window.__ipm.S.create['brand_new_perm'].description === 'My description', 'with its description');
    t.expect(q('[data-bm="add-name"]').value === '', 'the fields are cleared');
    addCustom('BRAND_NEW_PERM');
    t.expect(/already exists/.test(msg()), 'a name that is already pending is refused: ' + msg());
  });
  test('G11', 'The bar counts creates, grants and removals; Discard clears them', async function (t) {
    await open(t);
    t.expect(bar() === 'No changes' && q('[data-bm="review"]').disabled && q('[data-bm="discard"]').disabled, 'nothing pending: both buttons disabled');
    expandAll();
    tick('SyndicateAdvance_User', 2); tick('ContentStore', 2); tick('AddComments', 3);
    t.expect(bar() === '4 changes: 1 create, 2 grants, 1 removal', 'bar: ' + bar());
    t.expect(!q('[data-bm="review"]').disabled, 'Review & apply is enabled');
    ck('[data-bm="discard"]');
    t.expect(bar() === 'No changes' && cell('AddComments', 3).checked && !cell('ContentStore', 2).checked, 'discarded, cells back as they were');
    t.expect(writes().length === 0, 'no calls');
  });

  // ---------- R: review and the safety rules ----------
  test('R1', 'Review (fresh read): every kind of item is shown, nothing is written, every call carries the header', async function (t) {
    await open(t);
    expandAll();
    tick('SyndicateAdvance_User', 2);           // create + grant
    tick('ContentStore', 2);                    // will be done by someone else: nothing to do
    tick('AddComments', 3);                     // removal
    addCustom('Late_Perm');                     // will be created by someone else: already exists
    tick('EditTableView', 6);                   // role will be removed: unknown role
    tick('Custom_One', 3);                      // permission will be deleted: unknown permission
    injectRevoke('View', { id: '1', name: 'Administrator', permId: 1 });   // protected
    window.__ccSetRolePerms(2, [1, 3, 4]); window.__ccAddPerm('Late_Perm'); window.__ccRemoveRole(6); window.__ccDelPerm('Custom_One');
    var before = writes().length;
    await review(t);
    t.expect(seq().slice(-2).join('|') === 'GET /api/inriver/permission|GET /api/inriver/role', 'the review reads afresh');
    t.expect(summary(t) === '3 changes will be made, including 1 removal. Nothing has been changed yet.', 'summary: ' + summary(t));
    t.expect(dlgRows()[0].getAttribute('data-status') === 'revoke' && /Remove AddComments from Reader/.test(rowText(dlgRows()[0])), 'the removal is listed first, in red: ' + rowText(dlgRows()[0]));
    t.expect(dlgStatus('Create permission SyndicateAdvance_User') === 'create' && dlgRows().map(function (r) { return r.getAttribute('data-status'); }).slice(1).indexOf('revoke') === -1, 'and no other removal below it');
    t.expect(dlgRows().length === 8, 'a row per item: ' + dlgRows().length);
    t.expect(dlgStatus('Create permission SyndicateAdvance_User') === 'create', 'create');
    t.expect(dlgStatus('Create permission Late_Perm') === 'exists', 'already exists');
    t.expect(dlgStatus('Grant SyndicateAdvance_User to Editor') === 'grant', 'grant');
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'noop', 'nothing to do');
    t.expect(dlgStatus('Grant EditTableView to Analyst') === 'error' && /unknown role/.test(rowText(dlgRow('to Analyst'))), 'unknown role');
    t.expect(dlgStatus('Grant Custom_One to Reader') === 'error' && /unknown permission/.test(rowText(dlgRow('Custom_One to Reader'))), 'unknown permission');
    t.expect(dlgStatus('Remove AddComments from Reader') === 'revoke', 'removal');
    t.expect(dlgStatus('Remove View from Administrator') === 'protected' && /protected, skipped/.test(rowText(dlgRow('Remove View'))), 'protected, skipped');
    t.expect(writes().length === before && writes().length === 0, 'nothing written by a review');
    t.expect(calls().every(function (c) { return c.env === '42' && c.method === 'GET'; }), 'only reads, all with the header');
    t.expect(q('[data-bm="dialog"] .lrow.revoke') !== null, 'removals are marked (red)');
  });
  test('R2', 'Removals are listed in red and Confirm works at once (no typing); nothing is written before Confirm', async function (t) {
    await open(t);
    expandAll();
    tick('AddComments', 3);
    await review(t);
    t.expect(q('[data-bm="remove-input"]') === null && q('[data-bm="remove-warning"]') === null, 'no text box');
    t.expect(dlgStatus('Remove AddComments from Reader') === 'revoke' && q('[data-bm="dialog"] .lrow.revoke') !== null, 'the removal is listed, in red');
    t.expect(!q('[data-bm="confirm"]').disabled, 'Confirm is enabled straight away');
    t.expect(writes().length === 0, 'zero writes before Confirm');
    await t.click(q('[data-bm="confirm"]'));
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
    t.expect(serverPerms('Reader') === 'View,EditTableView', 'done: ' + serverPerms('Reader'));
  });
  test('R3', 'View and ManageExtensions can never be removed: refused in the grid, and again in the apply if they get into the list', async function (t) {
    await open(t);
    expandAll();
    tick('ContentStore', 2);
    injectRevoke('View', { id: '3', name: 'Reader', permId: 1 });
    injectRevoke('manageextensions', { id: '1', name: 'Administrator', permId: 2 });
    await review(t);
    t.expect(dlgStatus('Remove View from Reader') === 'protected' && dlgStatus('Remove manageextensions from Administrator') === 'protected', 'both marked protected');
    t.expect(!q('[data-bm="confirm"]').disabled, 'Confirm is enabled');
    await confirm(t);
    t.expect(puts().length === 1 && puts()[0].body.id === 2, 'only Editor is saved: ' + puts().map(function (p) { return p.body.id; }));
    t.expect(serverPerms('Reader') === 'View,EditTableView,AddComments' && /View/.test(serverPerms('Administrator')) && /ManageExtensions/.test(serverPerms('Administrator')), 'the server still has them');
    t.expect(summary(t) === '1 done, 0 already in place, 2 skipped, 0 failed', 'summary: ' + summary(t));
    t.expect(qa('[data-bm="dialog"] [data-status="protected"]').length === 2, 'skipped rows');
    noDelete(t);
  });
  test('R4', 'Nothing to do (every item is an error or nothing to do): Confirm is disabled', async function (t) {
    await open(t);
    expandAll();
    tick('EditTableView', 6);
    window.__ccRemoveRole(6);
    await review(t);
    t.expect(summary(t) === 'There is nothing to do.', 'summary: ' + summary(t));
    t.expect(q('[data-bm="confirm"]').disabled, 'Confirm disabled');
    t.expect(dlgStatus('Grant EditTableView to Analyst') === 'error', 'the error is shown');
  });
  test('R5', 'A review read that fails is shown and no dialog opens', { query: 'reviewfail' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await t.click(q('[data-bm="review"]'));
    etext(t, '[data-bm="message"]', 'Could not read Control Center: Control Center is busy');
    t.expect(q('[data-bm="dialog"]') === null && writes().length === 0, 'no dialog, no writes');
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'the pending change is kept');
    t.expect(!q('[data-bm="review"]').disabled, 'and the buttons work again');
  });
  test('R6', 'HTML in names is shown as text in the grid, the review and the result; nothing is injected', { query: 'xss' }, async function (t) {
    await open(t);
    expandAll();
    var hostile = 'Hostile<img src=x onerror=alert(1)>';
    t.expect(row(hostile) !== null && row(hostile).children[0].textContent === hostile, 'the permission name is text in the grid');
    t.expect(qa('th[data-r="5"]')[0].textContent === 'Role<img src=x onerror=alert(1)>', 'the role name is text in the header');
    t.expect(row(hostile).children[3].textContent === 'd<b>x</b>', 'the description is text');
    tick(hostile, 2);
    await review(t);
    t.expect(rowText(dlgRows()[0]).indexOf('Grant ' + hostile + ' to Editor') !== -1, 'text in the review: ' + rowText(dlgRows()[0]));
    await confirm(t);
    t.expect(rowText(dlgRows()[0]).indexOf(hostile) !== -1, 'text in the result');
    t.expect(qa('img').length === 0 && qa('b').every(function (b) { return b.children.length === 0; }), 'no <img> element, and no element inside a <b>');
    t.expect(t.dialogs.length === 0, 'no alert fired');
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });
  test('R7', 'A second load during an apply is refused ("An apply is running"); during the apply the overlay cannot be closed, the grid is frozen, Escape does nothing', { query: 'slowput' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    var h = host();
    q('[data-bm="confirm"]').click();   // not awaited: the apply is running
    await t.waitFor(function () { return host().getAttribute('data-busy') === '1'; });
    t.expect(sr().activeElement === q('[data-bm="dialog"]') && q('[data-bm="dialog"]').getAttribute('tabindex') === '-1', 'the focus is on the dialog while it applies');
    await loadApp();
    await t.wait(30);
    t.expect(t.dialogs.length === 1 && t.dialogs[0].message === 'An apply is running', 'refused: ' + JSON.stringify(t.dialogs));
    t.expect(host() === h && document.querySelectorAll('#' + HOST_ID).length === 1, 'the same overlay');
    t.expect(q('[data-bm="close"]').disabled && q('[data-bm="reload"]').disabled && q('[data-bm="review"]').disabled, 'Close, Reload and Review are disabled');
    ck('[data-bm="close"]'); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));   // no t.key: it waits for the apply to finish
    t.expect(host() === h && q('[data-bm="dialog"]') !== null, 'Close and Escape do nothing');
    var c = cell('ContentStore', 3); c.click();
    t.expect(c.checked === false && window.__ipm.S.grant['contentstore\u00013'] === undefined, 'a grid click is ignored');
    t.expect(q('[data-bm="cancel"]') === null, 'no Cancel while it runs');
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
    t.expect(host().getAttribute('data-busy') === null, 'no longer busy');
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });

  // ---------- B: the apply ----------
  test('B3', 'Cancel leaves everything as it was: the pending changes stay, nothing was written', async function (t) {
    await open(t);
    std();
    var b = bar();
    await review(t);
    t.expect(writes().length === 0, 'nothing before Confirm');
    await t.click(q('[data-bm="cancel"]'));
    t.expect(q('[data-bm="dialog"]') === null && bar() === b && b === '4 changes: 1 create, 2 grants, 1 removal', 'cancelled, bar: ' + bar());
    t.expect(writes().length === 0, 'still nothing written');
  });
  test('B4', 'Confirm: creates first, then a fresh read, then one PUT per changed role with its exact list, then verify; the summary has the four counts; the grid follows the server', async function (t) {
    await open(t);
    std();
    await review(t); await confirm(t);
    var s = seq();
    t.expect(s.join('|') === ['GET /api/inriver/permission', 'GET /api/inriver/role', 'GET /api/inriver/permission', 'GET /api/inriver/role', 'POST /api/inriver/permission', 'GET /api/inriver/permission', 'GET /api/inriver/role', 'PUT /api/inriver/role', 'PUT /api/inriver/role', 'GET /api/inriver/permission', 'GET /api/inriver/role'].join('|'), 'order: ' + s);
    t.expect(calls().every(function (c) { return c.env === '42'; }), 'the header on every call');
    var post = writes()[0];
    t.expect(post.method === 'POST' && post.body.name === 'SyndicateAdvance_User' && post.body.description === 'User can use Syndicate Advance.' && Object.keys(post.body).sort().join() === 'description,name', 'the create body: ' + JSON.stringify(post.body));
    var p = puts();
    t.expect(p.length === 2, 'one PUT per changed role (Administrator, Tiny, Analyst are untouched): ' + p.length);
    var ed = p.filter(function (c) { return c.body.id === 2; })[0], rd = p.filter(function (c) { return c.body.id === 3; })[0];
    t.expect(ed && ed.body.name === 'Editor' && ed.body.description === 'edit', 'the role body has id, name and description');
    t.expect(ed && names(ed.body.permissions) === 'View,EditTableView,SyndicateAdvance_User,ContentStore', 'Editor gets exactly: ' + (ed && names(ed.body.permissions)));
    t.expect(ed && ed.body.permissions.every(function (x) { return typeof x.id === 'number' && typeof x.name === 'string' && 'description' in x; }), 'each permission is {id, name, description}');
    t.expect(rd && names(rd.body.permissions) === 'View,EditTableView', 'Reader loses AddComments, keeps the rest: ' + (rd && names(rd.body.permissions)));
    t.expect(serverPerms('Editor') === 'View,EditTableView,SyndicateAdvance_User,ContentStore' && serverPerms('Reader') === 'View,EditTableView', 'the mock server holds the result');
    noDelete(t);
    t.expect(summary(t) === '4 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
    t.expect(dlgRows().length === 4 && dlgRows().every(function (r) { return r.getAttribute('data-status') === 'ok' && /✓/.test(r.textContent); }), 'four rows, all ticked');
    etext(t, '[data-bm="signin-note"]', "Changes usually apply straight away; if a user doesn't see one, they can sign out and back in.");
    t.expect(bar() === 'No changes', 'done items left the pending list: ' + bar());
    t.expect(row('SyndicateAdvance_User').querySelector('[data-bm="status"]').textContent === 'Exists' && cell('SyndicateAdvance_User', 2).checked && !cell('SyndicateAdvance_User', 2).parentNode.classList.contains('add'), 'the grid re-rendered from the verify read');
    t.expect(cell('AddComments', 3).checked === false && !cell('AddComments', 3).parentNode.classList.contains('rev'), 'the removal is now the state');
    t.expect(groupLabel('Syndication') === 'Syndication · 5 · 4 missing', 'group counts follow: ' + groupLabel('Syndication'));
    await t.click(q('[data-bm="dlg-close"]'));
    t.expect(q('[data-bm="dialog"]') === null && host() !== null, 'Close closes the result, not the overlay');
  });
  test('B5', 'A role save that fails: its items show ✗ with Control Center\'s message, the other role is fine, and the failed item stays pending', { query: 'putfail' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2); tick('AddComments', 3);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'failed' && /Role is locked/.test(rowText(dlgRow('Grant ContentStore'))), 'the Editor item failed with the message');
    t.expect(dlgStatus('Remove AddComments from Reader') === 'ok', 'Reader is fine');
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 1 failed', 'summary: ' + summary(t));
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'the failed grant is still pending: ' + bar());
    t.expect(cell('ContentStore', 2).checked && cell('ContentStore', 2).parentNode.classList.contains('add'), 'still shown green');
    t.expect(serverPerms('Reader') === 'View,EditTableView', 'Reader saved');
  });
  test('B6', 'A save the server accepts but does not apply is caught by the verify read, and stays pending', { query: 'silentput' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'failed' && /the server's list differs from what was saved: lost ContentStore/.test(rowText(dlgRow('Grant ContentStore'))), 'caught: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 1 failed', 'summary: ' + summary(t));
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'pending: ' + bar());
  });
  test('B6b', 'A removal the server accepts but does not apply is caught by the verify read, and stays pending', { query: 'silentput' }, async function (t) {
    await open(t);
    expandAll(); tick('AddComments', 3);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Remove AddComments from Reader') === 'failed' && /the server's list differs from what was saved: extra AddComments/.test(rowText(dlgRows()[0])), 'caught: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 1 failed', 'summary: ' + summary(t));
    t.expect(bar() === '1 change: 0 creates, 0 grants, 1 removal', 'pending: ' + bar());
  });
  test('B7', 'A permission that already exists on the server (UNIQUE KEY) counts as already existing; the grant that needs it still works', { query: 'race' }, async function (t) {
    await open(t);
    addCustom('Race_Perm');
    tick('Race_Perm', 2);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Create permission Race_Perm') === 'noop' && /already existed/.test(rowText(dlgRow('Create permission'))), 'the create counts as already existing');
    t.expect(dlgStatus('Grant Race_Perm to Editor') === 'ok', 'the grant works');
    t.expect(serverPerms('Editor') === 'View,EditTableView,Race_Perm', 'server: ' + serverPerms('Editor'));
    t.expect(summary(t) === '1 done, 1 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });
  test('B8', 'A create that Control Center refuses: ✗ with its message, the grant that needed it fails too, the rest is not lost, the failures stay pending', { query: 'postfail' }, async function (t) {
    await open(t);
    expandAll();
    addCustom('Bad_One'); tick('Bad_One', 3); tick('ContentStore', 2);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Create permission Bad_One') === 'failed' && /refuses this name/.test(rowText(dlgRow('Create permission'))), 'the create failed with the message');
    t.expect(dlgStatus('Grant Bad_One to Reader') === 'failed' && /refuses this name/.test(rowText(dlgRow('Grant Bad_One'))), 'and so did the grant');
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'ok' && /ContentStore/.test(serverPerms('Editor')), 'the other change went through');
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 2 failed', 'summary: ' + summary(t));
    t.expect(bar() === '2 changes: 1 create, 1 grant, 0 removals' && row('Bad_One') !== null, 'both failures stay pending, the row is still there: ' + bar());
  });
  test('B9', 'A role is never saved with an empty permission list', async function (t) {
    await open(t);
    expandAll(); tick('InspireAdmin', 4);
    await review(t); await confirm(t);
    t.expect(puts().length === 0, 'no PUT');
    t.expect(dlgStatus('Remove InspireAdmin from Tiny') === 'failed' && /refusing to save a role with no permissions/.test(rowText(dlgRows()[0])), 'refused: ' + rowText(dlgRows()[0]));
    t.expect(serverPerms('Tiny') === 'InspireAdmin', 'Tiny keeps its permission');
    t.expect(bar() === '1 change: 0 creates, 0 grants, 1 removal', 'still pending: ' + bar());
  });
  test('B10', 'Case-insensitive names: a permission found as "inspireuser" is granted by id, nothing is created', async function (t) {
    await open(t);
    expandAll(); tick('InspireUser', 3);
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'no create: ' + bar());
    await review(t); await confirm(t);
    t.expect(writes().filter(function (c) { return c.method === 'POST'; }).length === 0, 'no POST');
    t.expect(puts().length === 1 && names(puts()[0].body.permissions) === 'View,EditTableView,AddComments,inspireuser', 'PUT: ' + names(puts()[0].body.permissions));
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });
  test('B11', 'Copy result copies JSON with the environment and the items; when the clipboard refuses the text is offered in a box', async function (t) {
    var copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function (x) { copied.push(x); return Promise.resolve(); } } });
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t); await confirm(t);
    await t.click(q('[data-bm="copy-result"]'));
    await t.waitFor(function () { return copied.length === 1; });
    var res = JSON.parse(copied[0]);
    t.expect(res.kind === 'permission-manager-result' && res.version === 1 && res.toolVersion === '1.0.0' && res.environmentId === 42 && res.environmentName === 'Demo Environment' && res.environmentNameField === 'fullname', 'environment: ' + copied[0].replace(/\s+/g, ' ').slice(0, 220));
    t.expect(res.done === 1 && res.already === 0 && res.skipped === 0 && res.failed === 0 && res.unverified === 0 && res.items.length === 1 && res.items[0].result === 'done' && res.items[0].permission === 'ContentStore' && res.items[0].role === 'Editor', 'counts and items');
    t.expect(!isNaN(Date.parse(res.finishedAt)), 'finishedAt');
    etext(t, '[data-bm="dialog-message"]', 'Result copied.');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function () { return Promise.reject(new Error('denied')); } } });
    await t.click(q('[data-bm="copy-result"]'));
    await t.waitFor(function () { return q('[data-bm="result-text"]'); });
    t.expect(JSON.parse(q('[data-bm="result-text"]').value).kind === 'permission-manager-result', 'the text is offered to copy by hand');
  });
  test('B12', 'Stale review: a permission that someone removed after the review read is not put back', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    window.__ccSetRolePerms(2, [1]);   // someone removed EditTableView from Editor
    await confirm(t);
    t.expect(puts().length === 1 && names(puts()[0].body.permissions) === 'View,ContentStore', 'PUT built from the fresh read: ' + names(puts()[0].body.permissions));
    t.expect(serverPerms('Editor') === 'View,ContentStore', 'server: ' + serverPerms('Editor'));
  });
  test('B13', 'The fresh read (after the creates) has no permissions list for a role: its items fail and the role is never saved', { query: 'freshnoperms' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2); tick('AddComments', 3);
    await review(t); await confirm(t);
    t.expect(puts().length === 1 && puts()[0].body.id === 3, 'only Reader is saved: ' + puts().map(function (p) { return p.body.id; }));
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'failed' && /could not read this role's permissions/.test(rowText(dlgRow('Grant ContentStore'))), 'Editor item: ' + rowText(dlgRow('Grant ContentStore')));
    t.expect(serverPerms('Editor') === 'View,EditTableView', 'Editor untouched');
  });
  test('B14', 'A role that had permissions at review but none in the fresh read is not saved', { query: 'freshempty' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t); await confirm(t);
    t.expect(puts().length === 0, 'no PUT');
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'failed' && /look empty now \(it had 2 at review\): not saving/.test(rowText(dlgRows()[0])), 'refused: ' + rowText(dlgRows()[0]));
  });
  test('B15', 'The verify read fails after the writes: what was done is "saved, not verified: click Reload"; protected keeps its meaning; the grid is not re-rendered from nothing', { query: 'verifyfail' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    injectRevoke('View', { id: '3', name: 'Reader', permId: 1 });
    await review(t); await confirm(t);
    t.expect(puts().length === 1, 'the save happened');
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'unverified' && /saved, not verified: click Reload/.test(rowText(dlgRow('Grant ContentStore'))), 'unverified: ' + rowText(dlgRow('Grant ContentStore')));
    t.expect(dlgStatus('Remove View from Reader') === 'protected', 'protected is still skipped');
    t.expect(summary(t) === '0 done, 0 already in place, 1 skipped, 0 failed (1 not verified)', 'summary: ' + summary(t));
    await t.click(q('[data-bm="dlg-close"]'));
    await t.click(q('[data-bm="reload"]'));
    t.expect(Object.keys(window.__ipm.S.grant).length === 0 && cell('ContentStore', 2).checked && !cell('ContentStore', 2).parentNode.classList.contains('add'), 'Reload brings the grid up to date and drops the done grant: ' + bar());
  });
  test('B16', 'The fresh read fails after the creates: the creates are "saved, not verified", what was never attempted is "not started"', { query: 'freshfail' }, async function (t) {
    await open(t);
    expandAll();
    addCustom('Fresh_One'); tick('Fresh_One', 2); tick('AddComments', 3);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Create permission Fresh_One') === 'unverified' && /saved, not verified/.test(rowText(dlgRow('Create permission'))), 'create: ' + rowText(dlgRow('Create permission')));
    t.expect(dlgStatus('Grant Fresh_One to Editor') === 'failed' && /not started: Control Center is busy/.test(rowText(dlgRow('Grant Fresh_One'))), 'grant: ' + rowText(dlgRow('Grant Fresh_One')));
    t.expect(dlgStatus('Remove AddComments from Reader') === 'failed' && /not started/.test(rowText(dlgRow('Remove AddComments'))), 'removal: ' + rowText(dlgRow('Remove AddComments')));
    t.expect(puts().length === 0, 'no role was saved');
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 2 failed (1 not verified)', 'summary: ' + summary(t));
  });
  test('B17', 'Already done when Confirm is pressed: no PUT, and the item is "already in place"', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    window.__ccSetRolePerms(2, [1, 3, 4]);
    await confirm(t);
    t.expect(puts().length === 0, 'no PUT');
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'noop' && /already in place/.test(rowText(dlgRows()[0])), 'already in place: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === '0 done, 1 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
    t.expect(bar() === 'No changes', 'and it leaves the pending list');
  });
  test('B18', 'A removal that someone already did after the review: no PUT either', async function (t) {
    await open(t);
    expandAll(); tick('AddComments', 3);
    await review(t);
    window.__ccSetRolePerms(3, [1, 3]);
    await confirm(t);
    t.expect(puts().length === 0, 'no PUT');
    t.expect(summary(t) === '0 done, 1 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });
  test('B19', 'The role PUT keeps every field of the role as read (description, and fields the app does not know)', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t); await confirm(t);
    var put = window.__cc.lastPut;
    t.expect(put.id === 2 && put.name === 'Editor' && put.description === 'edit', 'id, name and description');
    t.expect(put.extra && put.extra.keep === 'me', 'an unknown field is preserved: ' + JSON.stringify(put));
    t.expect(names(put.permissions) === 'View,EditTableView,ContentStore', 'with the new permission list');
  });

  // ---------- E: the environment check ----------
  test('E1', 'If the environment changed since the overlay opened, Confirm is refused ("The environment changed: Reload") and nothing is written; Reload takes the new environment and clears the pending changes', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    var n = calls().length;
    window.__setEnv(43);
    await t.click(q('[data-bm="confirm"]'));
    t.expect(txt('[data-bm="dialog-message"]') === 'The environment changed: Reload', 'message: ' + txt('[data-bm="dialog-message"]'));
    t.expect(writes().length === 0 && calls().length === n, 'no call at all after Confirm');
    t.expect(q('[data-bm="confirm"]').disabled, 'Confirm stays disabled');
    await t.click(q('[data-bm="cancel"]'));
    await t.click(q('[data-bm="reload"]'));
    await t.waitFor(function () { return /id 43/.test(txt('[data-bm="env"]')); });
    t.expect(bar() === 'No changes', 'the pending changes belonged to the old environment: ' + bar());
    t.expect(calls().filter(function (c) { return c.env === '43'; }).length >= 1, 'the new id is used for the header');
  });

  // ---------- BK: the backup ----------
  test('BK1', 'Download backup: a JSON file of the current permissions and each role\'s permission list; no call is made', async function (t) {
    await open(t);
    var n = calls().length;
    ck('[data-bm="backup"]');
    var d = t.download();
    t.expect(d && /^permissions-backup-42-\d{4}-\d\d-\d\d\.json$/.test(d.name), 'file name: ' + (d && d.name));
    var b = JSON.parse(await d.text());
    t.expect(b.kind === 'permissions-backup' && b.tool === 'Permission Manager' && b.environmentId === 42 && b.environmentName === 'Demo Environment' && !isNaN(Date.parse(b.savedAt)) && !isNaN(Date.parse(b.readAt)) && Date.parse(b.readAt) <= Date.parse(b.savedAt), 'header fields, savedAt and readAt');
    t.expect(b.permissions.length === 10 && b.permissions[0].name === 'View' && b.permissions[0].id === 1 && b.permissions[0].description === 'login', 'permissions');
    var ed = b.roles.filter(function (r) { return r.name === 'Editor'; })[0];
    t.expect(b.roles.length === 5 && ed.id === 2 && ed.permissionIds.join() === '1,3' && ed.permissions.join() === 'View,EditTableView' && !ed.permissionsUnknown, 'roles: ' + JSON.stringify(ed));
    t.expect(calls().length === n, 'taken from the last read: no call');
  });
  test('BK2', 'The backup marks a role whose permissions could not be read', { query: 'noperms' }, async function (t) {
    await open(t);
    ck('[data-bm="backup"]');
    var b = JSON.parse(await t.download().text());
    var ed = b.roles.filter(function (r) { return r.name === 'Editor'; })[0];
    t.expect(ed.permissionsUnknown === true && ed.permissionIds.length === 0, 'Editor: ' + JSON.stringify(ed));
  });

  // ---------- fix round 1 ----------
  test('B5b', 'A removal in a role whose save fails: ✗ with the message, nothing is trusted, it stays pending', { query: 'putfail' }, async function (t) {
    await open(t);
    expandAll(); tick('EditTableView', 2);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Remove EditTableView from Editor') === 'failed' && /Role is locked/.test(rowText(dlgRows()[0])), 'failed: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 1 failed', 'summary: ' + summary(t));
    t.expect(bar() === '1 change: 0 creates, 0 grants, 1 removal', 'pending: ' + bar());
  });
  test('B20', 'Verify compares the saved role\'s whole list: a permission the server dropped makes every item of that role fail, and the result JSON says what was lost', { query: 'dropother' }, async function (t) {
    var copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function (x) { copied.push(x); return Promise.resolve(); } } });
    await open(t);
    expandAll(); tick('ContentStore', 2); tick('AddComments', 2);
    await review(t); await confirm(t);
    t.expect(puts().length === 1 && names(puts()[0].body.permissions) === 'View,EditTableView,ContentStore,AddComments', 'the PUT was right: ' + names(puts()[0].body.permissions));
    ['Grant ContentStore to Editor', 'Grant AddComments to Editor'].forEach(function (l) {
      t.expect(dlgStatus(l) === 'failed' && /the server's list differs from what was saved: lost EditTableView/.test(rowText(dlgRow(l))), l + ': ' + rowText(dlgRow(l)));
    });
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 2 failed', 'summary: ' + summary(t));
    t.expect(cell('EditTableView', 2).checked === false && cell('ContentStore', 2).checked === true, 'the grid shows what the server really holds: EditTableView is gone');
    await t.click(q('[data-bm="copy-result"]'));
    await t.waitFor(function () { return copied.length === 1; });
    var res = JSON.parse(copied[0]);
    t.expect(res.roles.length === 1 && res.roles[0].role === 'Editor' && res.roles[0].roleId === 2 && res.roles[0].lost.join() === 'EditTableView' && res.roles[0].extra.length === 0, 'lost and extra per role: ' + JSON.stringify(res.roles));
  });
  test('B21', 'A role that was removed and another role of the same name with a different id added: the item is "unknown role", nothing is saved', async function (t) {
    await open(t);
    expandAll(); tick('EditTableView', 6);
    window.__ccRemoveRole(6); window.__ccAddRole(9, 'analyst', [1]);
    await review(t);
    t.expect(dlgStatus('Grant EditTableView to Analyst') === 'error' && /unknown role/.test(rowText(dlgRows()[0])), 'unknown role: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === 'There is nothing to do.' && q('[data-bm="confirm"]').disabled, 'nothing to do, Confirm disabled');
    t.expect(puts().length === 0, 'no PUT');
  });
  test('R8', 'A double click on Confirm starts one apply: exactly one PUT per role', { query: 'slowput' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2); tick('AddComments', 3);
    await review(t);
    var b = q('[data-bm="confirm"]');
    b.click(); b.click(); window.__ipm.confirmApply(); window.__ipm.confirmApply();   // the DOM cannot be clicked twice (the button is gone), so the function is called directly too
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
    t.expect(puts().length === 2 && puts().map(function (c) { return c.body.id; }).sort().join() === '2,3', 'one PUT per role: ' + puts().map(function (c) { return c.body.id; }));
    t.expect(summary(t) === '2 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
  });
  test('R9', 'A custom permission named VIEW (upper case) held by a role: its cell is locked, and an injected removal of it comes out protected', { query: 'upperview' }, async function (t) {
    await open(t);
    expandAll();
    t.expect(row('VIEW') && row('VIEW').querySelector('[data-bm="status"]').textContent === 'Custom', 'VIEW is a custom row next to View');
    t.expect(cell('VIEW', 3).checked && cell('VIEW', 3).disabled && cell('VIEW', 3).parentNode.getAttribute('title') === 'Protected', 'Reader holds it: locked');
    injectRevoke('VIEW', { id: '3', name: 'Reader', permId: 12 });
    tick('ContentStore', 2);
    await review(t);
    t.expect(dlgStatus('Remove VIEW from Reader') === 'protected', 'protected: ' + dlgStatus('Remove VIEW from Reader'));
    await confirm(t);
    t.expect(puts().length === 1 && puts()[0].body.id === 2, 'only Editor is saved');
    t.expect(/VIEW/.test(serverPerms('Reader')), 'Reader still holds VIEW');
  });
  test('H7', 'A 200 answer that is not JSON (a signed-out session) is a load error, not an empty environment', { query: 'htmlok' }, async function (t) {
    await open2(t);
    etext(t, '[data-bm="load-error"]', 'Control Center did not return JSON (signed out?)');
    t.expect(qa('tr.pg-row').length === 0 && qa('tr[data-perm]').length === 0, 'no rows: no 66 Missing permissions');
    t.expect(q('[data-bm="review"]').disabled && writes().length === 0, 'nothing can be applied, nothing written');
  });
  test('H8', 'A 200 answer that is JSON but not a list is a load error too', { query: 'notlist' }, async function (t) {
    await open2(t);
    etext(t, '[data-bm="load-error"]', 'Control Center did not return a list (signed out?)');
    t.expect(qa('tr[data-perm]').length === 0 && writes().length === 0, 'no rows, nothing written');
  });
  test('E2', 'A review is pinned to its environment: behind a dialog the page is inert and Reload does nothing; if the environment is switched, Confirm is refused with zero writes', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    t.expect(qa('.head, .tools, .gridbox, .bar').length === 4 && qa('.head, .tools, .gridbox, .bar').every(function (n) { return n.hasAttribute('inert'); }), 'header, toolbar, grid and bar are inert');
    t.expect(q('[data-bm="dialog"]').contains(sr().activeElement), 'the focus is inside the dialog');
    var n = calls().length, b = bar();
    window.__setEnv(43);
    ck('[data-bm="reload"]'); ck('[data-bm="discard"]');
    var c = cell('ContentStore', 3); c.click();
    await t.idle();
    t.expect(calls().length === n && bar() === b && c.checked === false, 'Reload, Discard and a grid click do nothing behind the dialog');
    t.expect(txt('[data-bm="env"]') === 'Environment: Demo Environment (id 42)', 'the header still shows the environment the review was made for');
    await t.click(q('[data-bm="confirm"]'));
    t.expect(txt('[data-bm="dialog-message"]') === 'The environment changed: Reload' && writes().length === 0 && calls().length === n, 'Confirm refused, no call at all');
    await t.click(q('[data-bm="cancel"]'));
    t.expect(qa('[inert]').length === 0, 'inert is removed when the dialog closes');
  });
  test('E3', 'If the environment was switched before Review is pressed, Review refuses and reads nothing', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    var n = calls().length;
    window.__setEnv(43);
    await t.click(q('[data-bm="review"]'));
    t.expect(txt('[data-bm="message"]') === 'The environment changed: Reload' && q('[data-bm="dialog"]') === null && calls().length === n, 'refused: ' + txt('[data-bm="message"]'));
  });
  test('T1', 'A call that never answers fails with "timed out": its items are "unverified" (it may still be saved), and the apply carries on to the verify read', { query: 'hangput' }, async function (t) {
    await open(t);
    window.__ipm.setTimeoutMs(300);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    q('[data-bm="confirm"]').click();
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'unverified' && /timed out: it may still be saved\. Reload in a minute before applying again/.test(rowText(dlgRows()[0])), 'unverified: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 0 failed (1 not verified)', 'summary: ' + summary(t));
    t.expect(host().getAttribute('data-busy') === null && !q('[data-bm="reload"]').disabled, 'not busy any more');
    t.expect(seq().slice(-2).join('|') === 'GET /api/inriver/permission|GET /api/inriver/role', 'the verify read still ran');
    t.expect(Object.keys(window.__ipm.S.timedOut).join() === '2', 'the role is remembered as timed out');
  });
  test('T2', 'Leaving the page while an apply runs is warned about (beforeunload); not otherwise', { query: 'slowput' }, async function (t) {
    await open(t);
    var ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    t.expect(ev.defaultPrevented === false, 'no warning when idle');
    expandAll(); tick('ContentStore', 2);
    await review(t);
    q('[data-bm="confirm"]').click();
    await t.waitFor(function () { return host().getAttribute('data-busy') === '1'; });
    var ev2 = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev2);
    t.expect(ev2.defaultPrevented === true, 'warned while applying');
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
    var ev3 = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev3);
    t.expect(ev3.defaultPrevented === false, 'no warning when done');
  });
  test('S4', 'The header row and the name column are sticky, with the header above the body cells and the name column', async function (t) {
    await open(t);
    expandAll();
    var cs = function (n, pseudo) { return getComputedStyle(n, pseudo || null); };
    var th = q('table.grid th[data-r]'), thName = q('table.grid th.pc-name'), tdName = row('View').querySelector('td.pc-name'), tdCell = row('View').querySelector('td.pc'), gName = groupRow('General').querySelector('td.pc-name');
    t.expect(cs(th).position === 'sticky' && cs(thName).position === 'sticky' && cs(tdName).position === 'sticky' && cs(gName).position === 'sticky', 'sticky: ' + [cs(th).position, cs(thName).position, cs(tdName).position, cs(gName).position]);
    t.expect(cs(tdName).left === '0px' && cs(thName).left === '0px' && cs(th).top === '0px', 'pinned to the left and top edges');
    var z = function (n) { return Number(cs(n).zIndex); };
    t.expect(z(th) > z(tdCell) && z(th) > z(tdName) && z(thName) > z(th) && z(tdName) > z(tdCell), 'z-index: header ' + z(th) + ', header name ' + z(thName) + ', name column ' + z(tdName) + ', cells ' + z(tdCell));
    t.expect(cs(tdName).backgroundColor !== 'rgba(0, 0, 0, 0)' && cs(thName).backgroundColor !== 'rgba(0, 0, 0, 0)', 'opaque, so scrolled cells do not show through');
    var wrap = q('.permwrap');
    t.expect(wrap.scrollHeight > wrap.clientHeight, 'the grid scrolls inside the overlay');
    wrap.scrollTop = 600; await t.wait(60);
    t.expect(Math.abs(th.getBoundingClientRect().top - wrap.getBoundingClientRect().top) < 3, 'the header stays at the top while scrolled: ' + (th.getBoundingClientRect().top - wrap.getBoundingClientRect().top));
    if (wrap.scrollWidth > wrap.clientWidth) {
      wrap.scrollLeft = 150; await t.wait(60);
      t.expect(Math.abs(thName.getBoundingClientRect().left - wrap.getBoundingClientRect().left) < 3, 'the name column stays at the left while scrolled');
    }
  });

  test('B22', 'A PUT that is applied and then answers 500: the server\'s list is neither the sent one nor the old one, so every item of the role fails with what was lost', { query: 'putapply500' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2); tick('AddComments', 2);
    await review(t); await confirm(t);
    ['Grant ContentStore to Editor', 'Grant AddComments to Editor'].forEach(function (l) {
      t.expect(dlgStatus(l) === 'failed' && /the server's list differs from what was saved: lost EditTableView/.test(rowText(dlgRow(l))), l + ': ' + rowText(dlgRow(l)));
    });
    t.expect(summary(t) === '0 done, 0 already in place, 0 skipped, 2 failed', 'summary: ' + summary(t));
  });
  test('B23', 'A write answered 200 with a body that is not JSON is not an error: the verify read decides, and the applied list counts as done', { query: 'putplain' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'ok' && /granted/.test(rowText(dlgRows()[0])), 'done: ' + rowText(dlgRows()[0]));
    t.expect(summary(t) === '1 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
    t.expect(serverPerms('Editor') === 'View,EditTableView,ContentStore', 'server: ' + serverPerms('Editor'));
  });
  test('B24', 'A write answered 200 with a non-JSON body that applied nothing: the verify read says so (lost ...), not "did not return JSON"', { query: 'putplainnoop' }, async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    await review(t); await confirm(t);
    t.expect(dlgStatus('Grant ContentStore to Editor') === 'failed' && /the server's list differs from what was saved: lost ContentStore/.test(rowText(dlgRows()[0])), 'verify decided: ' + rowText(dlgRows()[0]));
    t.expect(!/did not return JSON/.test(rowText(dlgRows()[0])), 'not a hard error');
  });
  // shared by T3 and T4: Editor's save times out and lands later (the mock applies it after 1.5 s)
  async function timedOutSave(t) {
    await open(t);
    window.__ipm.setTimeoutMs(300);
    expandAll(); tick('ContentStore', 2);
    await review(t);
    q('[data-bm="confirm"]').click();
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
    ck('[data-bm="dlg-close"]');
    t.expect(bar() === '1 change: 0 creates, 1 grant, 0 removals', 'the grant is still pending (the verify read has the old list): ' + bar());
    q('[data-bm="review"]').click();
    t.expect(txt('[data-bm="message"]') === 'Editor had a save that timed out: Reload first' && q('[data-bm="dialog"]') === null, 'Review refused: ' + txt('[data-bm="message"]'));
    var n = calls().length;
    q('[data-bm="reload"]').click();
    await t.waitFor(function () { return !window.__ipm.S.working; }, 8000);
    t.expect(calls().length > n, 'Reload read again');
    t.expect(Object.keys(window.__ipm.S.timedOut).join() === '2', 'still remembered: the list is the old one and less than a minute has passed');
    q('[data-bm="review"]').click();
    t.expect(txt('[data-bm="message"]') === 'Editor had a save that timed out: Reload first' && q('[data-bm="dialog"]') === null, 'still refused after that Reload');
  }
  test('T3', 'A timed-out save: Review for that role is refused until a Reload shows the role\'s list equal to the one that was sent', { query: 'hangput' }, async function (t) {
    await timedOutSave(t);
    await t.wait(1500);   // the mock applies the save now
    await t.click(q('[data-bm="reload"]'));
    t.expect(Object.keys(window.__ipm.S.timedOut).length === 0, 'cleared: Editor now holds the sent list');
    t.expect(cell('ContentStore', 2).checked && bar() === 'No changes', 'the grid shows it: ' + bar());
    tick('AddComments', 2);
    await review(t);
    t.expect(q('[data-bm="dialog"]') !== null && dlgStatus('Grant AddComments to Editor') === 'grant', 'Review is allowed again');
  });
  test('T4', 'A timed-out save: a Reload that starts a minute after the timeout also allows Review (the clock is moved back in the test)', { query: 'hangput' }, async function (t) {
    await timedOutSave(t);
    window.__ipm.S.timedOut['2'].at = Date.now() - 61000;
    q('[data-bm="reload"]').click();
    await t.waitFor(function () { return !window.__ipm.S.working; }, 8000);
    t.expect(Object.keys(window.__ipm.S.timedOut).length === 0, 'cleared by time');
    await review(t);
    t.expect(q('[data-bm="dialog"]') !== null, 'Review is allowed again');
  });

  // ---------- the window and Full screen ----------
  function near(a, b, tol) { return Math.abs(a - b) <= (tol || 2); }
  function winRect() { return q('[data-bm="window"]').getBoundingClientRect(); }
  function storedFull() { try { return localStorage.getItem('inriver-permission-manager.fullscreen'); } catch (e) { return 'blocked'; } }
  test('S5', 'The overlay opens as a centred window at 80% of the page with the dimmed page around it; Full screen fills the page and back; the grid stays inside the window', async function (t) {
    await open(t);
    var iw = window.innerWidth, ih = window.innerHeight, r = winRect(), bd = q('[data-bm="backdrop"]');
    t.expect(near(r.width, iw * 0.8) && near(r.height, ih * 0.8), 'window is 80%: ' + r.width + ' x ' + r.height + ' of ' + iw + ' x ' + ih);
    t.expect(near(r.left, (iw - r.width) / 2) && near(r.top, (ih - r.height) / 2), 'centred');
    t.expect(bd.getBoundingClientRect().width === iw && bd.getBoundingClientRect().height === ih && getComputedStyle(bd).backgroundColor === 'rgba(15, 23, 42, 0.55)', 'the dimmed backdrop covers the page');
    var b = q('[data-bm="fullscreen"]');
    t.expect(b.getAttribute('title') === 'Full screen' && b.getAttribute('aria-label') === 'Full screen' && b.getAttribute('aria-pressed') === 'false' && b.querySelector('svg'), 'the button: ' + b.getAttribute('title'));
    var wrap = q('.permwrap'), wr = wrap.getBoundingClientRect();
    t.expect(wr.left >= r.left && wr.right <= r.right + 1 && wr.top >= r.top && wr.bottom <= r.bottom + 1, 'the grid is inside the window');
    ck(b);
    r = winRect();
    t.expect(near(r.width, iw) && near(r.height, ih) && near(r.left, 0) && near(r.top, 0), 'full screen fills the page: ' + r.width + ' x ' + r.height);
    t.expect(q('[data-bm="window"]').classList.contains('full') && q('[data-bm="fullscreen"]').getAttribute('title') === 'Exit full screen' && q('[data-bm="fullscreen"]').getAttribute('aria-label') === 'Exit full screen' && q('[data-bm="fullscreen"]').getAttribute('aria-pressed') === 'true', 'the button now says Exit full screen');
    t.expect(document.fullscreenElement === null, 'not the browser Fullscreen API');
    t.expect(storedFull() === '1', 'remembered: ' + storedFull());
    ck('[data-bm="fullscreen"]');
    r = winRect();
    t.expect(near(r.width, iw * 0.8) && near(r.height, ih * 0.8) && q('[data-bm="fullscreen"]').getAttribute('title') === 'Full screen' && storedFull() === '0', 'back to the window');
    t.expect(writes().length === 0 && bar() === 'No changes', 'the toggle changes nothing else');
  });
  test('S6', 'The Full screen choice is remembered: the next open starts full; a stored choice is used at start; without storage it still works', async function (t) {
    await open(t);
    ck('[data-bm="fullscreen"]');
    await t.key(document, 'Escape');
    t.expect(host() === null, 'closed');
    await loadApp();
    await t.waitFor(function () { return q('[data-bm="grid"]'); });
    t.expect(q('[data-bm="window"]').classList.contains('full') && near(winRect().width, window.innerWidth), 'the next open is full screen');
    ck('[data-bm="fullscreen"]');
    t.expect(!q('[data-bm="window"]').classList.contains('full'), 'and it can be turned off again');
  });
  test('S6b', 'A stored Full screen choice is used when the overlay opens', { query: 'fullstored' }, async function (t) {
    await open(t);
    t.expect(q('[data-bm="window"]').classList.contains('full') && q('[data-bm="fullscreen"]').getAttribute('title') === 'Exit full screen', 'starts full');
  });
  test('S6c', 'With localStorage blocked the overlay still opens as a window and the toggle still works', { query: 'nostorage' }, async function (t) {
    await open(t);
    t.expect(near(winRect().width, window.innerWidth * 0.8), 'starts as a window');
    ck('[data-bm="fullscreen"]');
    t.expect(q('[data-bm="window"]').classList.contains('full') && near(winRect().width, window.innerWidth), 'the toggle works for this session');
    ck('[data-bm="fullscreen"]');
    t.expect(!q('[data-bm="window"]').classList.contains('full'), 'and back');
  });
  test('S7', 'Clicking the dimmed backdrop does not close the overlay (window or full screen), and nothing is lost', async function (t) {
    await open(t);
    expandAll(); tick('ContentStore', 2);
    q('[data-bm="backdrop"]').click();
    t.expect(host() !== null && bar() === '1 change: 0 creates, 1 grant, 0 removals', 'still open, change kept');
    ck('[data-bm="fullscreen"]');
    q('[data-bm="backdrop"]').click();
    t.expect(host() !== null && q('[data-bm="dialog"]') === null, 'still open in full screen');
    await review(t);
    q('[data-bm="backdrop"]').click();
    t.expect(q('[data-bm="dialog"]') !== null, 'a dialog is not closed by a backdrop click either');
  });
  test('S8', 'In full screen the grid still scrolls inside the window and the header row and name column stay sticky', async function (t) {
    await open(t);
    expandAll();
    ck('[data-bm="fullscreen"]');
    var cs = function (n) { return getComputedStyle(n); };
    var th = q('table.grid th[data-r]'), thName = q('table.grid th.pc-name'), tdName = row('View').querySelector('td.pc-name');
    t.expect(cs(th).position === 'sticky' && cs(thName).position === 'sticky' && cs(tdName).position === 'sticky', 'sticky in full screen');
    t.expect(Number(cs(thName).zIndex) > Number(cs(th).zIndex) && Number(cs(th).zIndex) > Number(cs(tdName).zIndex), 'z-index order');
    var wrap = q('.permwrap'), wr = wrap.getBoundingClientRect(), r = winRect();
    t.expect(wr.bottom <= r.bottom + 1 && wr.right <= r.right + 1, 'the grid is inside the window');
    t.expect(wrap.scrollHeight > wrap.clientHeight, 'it scrolls inside the window');
    wrap.scrollTop = 600; await t.wait(60);
    t.expect(Math.abs(th.getBoundingClientRect().top - wrap.getBoundingClientRect().top) < 3, 'the header stays at the top while scrolled');
  });

  // ---------- Apply SE permissions ----------
  function seNames(kind) { return qa('[data-bm="se-list-' + kind + '"] div').map(function (d) { return d.textContent; }); }
  function seCounts() { return txt('[data-bm="se-counts"]'); }
  async function openSE(t) { await t.click(q('[data-bm="se"]')); await t.waitFor(function () { return q('[data-bm="se-role"]'); }); }
  function lowerSorted(a) { return a.map(function (x) { return x.toLowerCase(); }).sort().join(); }
  function idsOfNames(names) {
    var perms = window.__ccState().permissions, out = [];
    names.forEach(function (n) {
      var p = perms.filter(function (x) { return x.name === n; })[0] || perms.filter(function (x) { return x.name.toLowerCase() === n.toLowerCase(); })[0];
      if (p && out.indexOf(p.id) === -1) out.push(p.id);
    });
    return out;
  }

  test('SE1', 'Apply SE permissions on Administrator: the exact creates, grants and removals are staged (this role\'s old pending replaced, other roles and unrelated creates kept), the review lists them, and Confirm saves one PUT whose list is the SE set, creates first', async function (t) {
    await open(t);
    t.expect(window.__ipm.SE_SET.length === 66 && !window.__ipm.SE_SET.some(function (x) { return x.n === 'inRiverMediaSuite'; }), 'the set has 66 permissions, without inRiverMediaSuite');
    expandAll();
    tick('AddComments', 1);      // Administrator's own pending removal: replaced by the staging
    tick('ContentStore', 3);     // Reader's pending grant: kept
    addCustom('Keep_Me');        // an unrelated pending create: kept
    await openSE(t);
    t.expect(q('[data-bm="se-role"]').value === '1', 'Administrator is pre-selected');
    t.expect(txt('[data-bm="se-note"]') === 'This replaces any pending changes for Administrator.', 'the replace note: ' + txt('[data-bm="se-note"]'));
    t.expect(seCounts() === '59 to create, 60 to grant, 1 to remove', 'preview: ' + seCounts());
    t.expect(seNames('create').length === 59 && seNames('create').indexOf('UpdateCVL') !== -1 && seNames('create').indexOf('InspireUser') === -1 && seNames('create').indexOf('inRiverMediaSuite') === -1, 'the create list');
    t.expect(seNames('grant').length === 60 && seNames('grant').indexOf('inspireuser') !== -1 && seNames('grant').indexOf('BrandStore_Admin') !== -1, 'the grant list (inspireuser matched case-insensitively)');
    t.expect(seNames('remove').join() === 'ContentStore', 'the remove list: ' + seNames('remove'));
    t.expect(q('[data-bm="se-create"]').tagName === 'DETAILS' && q('[data-bm="se-create"] summary').textContent === 'Create (59)', 'expandable groups');
    t.expect(writes().length === 0, 'the preview writes nothing');
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    var S = window.__ipm.S;
    t.expect(!S.revoke['addcomments\u00011'] && S.revoke['contentstore\u00011'], 'Administrator: its old pending is replaced, ContentStore is staged for removal');
    t.expect(S.grant['contentstore\u00013'] !== undefined, 'Reader\'s pending grant is kept');
    t.expect(S.create['keep_me'] !== undefined && Object.keys(S.create).length === 60, 'the unrelated create is kept, 59 more: ' + Object.keys(S.create).length);
    t.expect(S.create['addentity'].description === 'User can add new Entities (for example, Product, Item, Resource).' && S.create['addentity'].custom === false, 'a catalogue name takes the catalogue description');
    t.expect(S.create['updatecvl'].description === 'User can edit and add CVL' && S.create['updatecvl'].custom === true, 'a name outside the catalogue takes the SE description');
    t.expect(summary(t) === '122 changes will be made, including 1 removal. Nothing has been changed yet.', 'the review opened by itself: ' + summary(t));
    t.expect(dlgRows()[0].getAttribute('data-status') === 'revoke', 'the removal is first');
    t.expect(dlgRows().length === 122 && qa('[data-bm="dialog"] [data-status="create"]').length === 60 && qa('[data-bm="dialog"] [data-status="grant"]').length === 61 && qa('[data-bm="dialog"] [data-status="revoke"]').length === 1, 'review rows: ' + dlgRows().length);
    t.expect(writes().length === 0, 'nothing written before Confirm');
    await t.click(q('[data-bm="cancel"]'));
    t.expect(cell('ContentStore', 1).parentNode.classList.contains('rev') && cell('InspireUser', 1).checked && cell('InspireUser', 1).parentNode.classList.contains('add'), 'the grid shows red and green as usual');
    await review(t); await confirm(t);
    var w = writes(), lastPost = -1, firstPut = -1;
    w.forEach(function (c, i) { if (c.method === 'POST') lastPost = i; if (c.method === 'PUT' && firstPut === -1) firstPut = i; });
    t.expect(w.filter(function (c) { return c.method === 'POST'; }).length === 60 && lastPost < firstPut, 'the creates go first: ' + w.length + ' writes');
    t.expect(!w.some(function (c) { return c.method === 'POST' && c.body.name.toLowerCase() === 'inspireuser'; }), 'InspireUser is not created: it exists as "inspireuser"');
    var pa = puts().filter(function (c) { return c.body.id === 1; });
    t.expect(puts().length === 2 && pa.length === 1, 'one PUT for Administrator (and one for Reader): ' + puts().length);
    var got = pa[0].body.permissions, want = window.__ipm.SE_SET.map(function (x) { return x.n; });
    t.expect(got.length === 66 && lowerSorted(got.map(function (x) { return x.name; })) === lowerSorted(want), 'the PUT list is exactly the SE set');
    t.expect(idsOfNames(want).sort(function (a, b) { return a - b; }).join() === got.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(), 'as ids too');
    t.expect(summary(t) === '122 done, 0 already in place, 0 skipped, 0 failed', 'summary: ' + summary(t));
    t.expect(lowerSorted(window.__ccState().roles.filter(function (r) { return r.name === 'Administrator'; })[0].permissions.map(function (x) { return x.name; })) === lowerSorted(want), 'the server holds exactly the set');
    t.expect(/View/.test(serverPerms('Administrator')) && /ManageExtensions/.test(serverPerms('Administrator')), 'View and ManageExtensions are still there');
    noDelete(t);
  });
  test('SE2', 'Picking another role changes the preview; staging it replaces nothing for other roles', async function (t) {
    await open(t);
    await openSE(t);
    await t.type(q('[data-bm="se-role"]'), '3');
    t.expect(seCounts() === '59 to create, 63 to grant, 0 to remove', 'Reader: ' + seCounts());
    t.expect(txt('[data-bm="se-note"]') === 'This replaces any pending changes for Reader.', 'the note follows the role');
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    var S = window.__ipm.S;
    t.expect(Object.keys(S.grant).filter(function (k) { return S.grant[k].roleId === '3'; }).length === 63 && Object.keys(S.grant).filter(function (k) { return S.grant[k].roleId === '1'; }).length === 0, 'only Reader\'s column');
    t.expect(summary(t) === '122 changes will be made. Nothing has been changed yet.', 'review: ' + summary(t));
  });
  test('SE3', 'View and ManageExtensions are never staged for removal, in any case ("VIEW" included); other extras are, even inRiverMediaSuite', { query: 'upperview' }, async function (t) {
    await open(t);
    var plan = window.__ipm.sePlan({ id: '9', name: 'X', has: { '1': true, '2': true, '3': true } }, [{ n: 'EditTableView', d: 'x' }]);
    t.expect(plan.remove.length === 0 && plan.grant.length === 0 && plan.create.length === 0, 'View and ManageExtensions outside the set are kept: ' + JSON.stringify(plan));
    plan = window.__ipm.sePlan({ id: '9', name: 'X', has: { '1': true, '3': true, '4': true } }, [{ n: 'EditTableView', d: 'x' }]);
    t.expect(plan.remove.map(function (r) { return r.name; }).join() === 'ContentStore', 'ContentStore is removed: ' + JSON.stringify(plan.remove));
    window.__ccAddPerm('inRiverMediaSuite');
    var id = window.__ccState().permissions.filter(function (x) { return x.name === 'inRiverMediaSuite'; })[0].id;
    window.__ccSetRolePerms(3, [1, 3, 6, 12, id]);
    await t.click(q('[data-bm="reload"]'));
    await openSE(t);
    await t.type(q('[data-bm="se-role"]'), '3');
    t.expect(seNames('remove').join() === 'inRiverMediaSuite', 'Reader holds VIEW (protected, case-insensitively) and inRiverMediaSuite: only the latter is removed: ' + seNames('remove'));
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    t.expect(dlgStatus('Remove inRiverMediaSuite from Reader') === 'revoke' && !dlgRow('Remove VIEW'), 'the review removes inRiverMediaSuite and not VIEW');
  });
  test('SE4', 'A role that already has exactly the SE set: "<Role> already has the SE permissions", no review, nothing changed', async function (t) {
    await open(t);
    var names = window.__ipm.SE_SET.map(function (x) { return x.n; });
    names.forEach(function (n) { if (idsOfNames([n]).length === 0) window.__ccAddPerm(n); });
    window.__ccSetRolePerms(6, idsOfNames(names));
    await t.click(q('[data-bm="reload"]'));
    await openSE(t);
    await t.type(q('[data-bm="se-role"]'), '6');
    t.expect(seCounts() === '0 to create, 0 to grant, 0 to remove', 'preview: ' + seCounts());
    await t.click(q('[data-bm="se-stage"]'));
    t.expect(txt('[data-bm="message"]') === 'Analyst already has the SE permissions', 'note: ' + txt('[data-bm="message"]'));
    t.expect(q('[data-bm="dialog"]') === null && bar() === 'No changes' && writes().length === 0, 'no review, nothing pending, nothing written');
  });
  test('SE5', 'The button is disabled while a dialog is open or an apply runs; Escape cancels the dialog; an unreadable role cannot be picked', { query: 'noperms&slowput' }, async function (t) {
    await open(t);
    t.expect(!q('[data-bm="se"]').disabled, 'enabled when idle');
    await openSE(t);
    t.expect(q('[data-bm="se"]').disabled, 'disabled while its own dialog is open');
    var opts = qa('[data-bm="se-role"] option');
    t.expect(opts.filter(function (o) { return o.disabled; }).map(function (o) { return o.value; }).join() === '2' && /permissions unknown/.test(opts.filter(function (o) { return o.value === '2'; })[0].textContent), 'Editor (unreadable) is disabled');
    await t.key(document, 'Escape');
    t.expect(q('[data-bm="dialog"]') === null && !q('[data-bm="se"]').disabled, 'Escape cancels and re-enables the button');
    t.expect(bar() === 'No changes' && writes().length === 0, 'nothing staged');
    expandAll(); tick('ContentStore', 3);
    await review(t);
    t.expect(q('[data-bm="se"]').disabled, 'disabled while the review is open');
    q('[data-bm="confirm"]').click();
    await t.waitFor(function () { return host().getAttribute('data-busy') === '1'; });
    t.expect(q('[data-bm="se"]').disabled, 'disabled while applying');
    q('[data-bm="se"]').click();
    t.expect(q('[data-bm="se-role"]') === null, 'and a scripted click does nothing');
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 8000);
  });

  // ---------- fix round 3 ----------
  function fitsWindow(t, label) {
    var d = q('[data-bm="dialog"]').getBoundingClientRect(), w = winRect();
    t.expect(d.top >= w.top - 1 && d.bottom <= w.bottom + 1 && d.left >= w.left - 1 && d.right <= w.right + 1, label + ': the dialog (' + Math.round(d.top) + '..' + Math.round(d.bottom) + ') fits the window (' + Math.round(w.top) + '..' + Math.round(w.bottom) + ')');
  }
  function visibleInDialog(t, sel, label) {
    var b = q(sel), r = b && b.getBoundingClientRect(), d = q('[data-bm="dialog"]').getBoundingClientRect();
    t.expect(b && b.getClientRects().length > 0 && r.bottom <= d.bottom + 1 && r.top >= d.top && r.bottom <= winRect().bottom + 1, label + ' is visible inside the dialog and the window');
  }
  test('D1', 'Dialogs fit the 80% window: the SE dialog with every group open scrolls inside, its footer stays visible', async function (t) {
    await open(t);
    await openSE(t);
    qa('[data-bm="dialog"] details').forEach(function (x) { x.open = true; });
    await t.wait(50);
    fitsWindow(t, 'SE dialog');
    var body = q('.dlgbody');
    t.expect(body.scrollHeight > body.clientHeight, 'the body scrolls (' + body.scrollHeight + ' > ' + body.clientHeight + ')');
    visibleInDialog(t, '[data-bm="se-stage"]', 'Stage and review');
    visibleInDialog(t, '[data-bm="cancel"]', 'Cancel');
    ck('[data-bm="fullscreen"]');   // header is inert: the toggle does nothing while a dialog is open
    t.expect(!q('[data-bm="window"]').classList.contains('full'), 'the window stays as it is behind a dialog');
  });
  test('D2', 'Dialogs fit the window at the result stage too, with the copy fallback text box', async function (t) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function () { return Promise.reject(new Error('denied')); } } });
    await open(t);
    await openSE(t);
    await t.type(q('[data-bm="se-role"]'), '3');
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    fitsWindow(t, 'review of 122 items');
    visibleInDialog(t, '[data-bm="confirm"]', 'Confirm');
    await t.click(q('[data-bm="confirm"]'));
    await t.waitFor(function () { return q('[data-bm="dlg-close"]'); }, 20000);
    await t.click(q('[data-bm="copy-result"]'));
    await t.waitFor(function () { return q('[data-bm="result-text"]'); });
    fitsWindow(t, 'result with the text box');
    visibleInDialog(t, '[data-bm="dlg-close"]', 'Close');
    visibleInDialog(t, '[data-bm="copy-result"]', 'Copy result');
  });
  test('SE6', 'Stage and review reads again: a role that gained an extra and lost an SE permission since the grid was read still ends with exactly the set', async function (t) {
    await open(t);
    await openSE(t);                                          // the preview is from the old read
    window.__ccSetRolePerms(1, [1, 2, 3, 4, 5, 6, 10]);        // behind the app's back: AddFile lost, Custom_One gained
    var n = calls().length;
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    t.expect(seq().slice(n, n + 2).join('|') === 'GET /api/inriver/permission|GET /api/inriver/role', 'a fresh read comes first: ' + seq().slice(n, n + 2));
    var S = window.__ipm.S;
    t.expect(S.revoke['custom_one\u00011'] && S.revoke['contentstore\u00011'] && S.grant['addfile\u00011'], 'staged from the fresh state: Custom_One and ContentStore out, AddFile in');
    await confirm(t);
    var want = window.__ipm.SE_SET.map(function (x) { return x.n; });
    t.expect(lowerSorted(window.__ccState().roles.filter(function (r) { return r.name === 'Administrator'; })[0].permissions.map(function (x) { return x.name; })) === lowerSorted(want), 'the role ends with exactly the set');
  });
  test('SE7', 'Nothing to do still clears that role\'s pending changes and says so', async function (t) {
    await open(t);
    var names = window.__ipm.SE_SET.map(function (x) { return x.n; });
    names.forEach(function (n) { if (idsOfNames([n]).length === 0) window.__ccAddPerm(n); });
    window.__ccSetRolePerms(6, idsOfNames(names));
    await t.click(q('[data-bm="reload"]'));
    expandAll(); tick('EditTableView', 6);                    // Analyst holds it: a pending removal
    t.expect(bar() === '1 change: 0 creates, 0 grants, 1 removal', 'a pending removal: ' + bar());
    await openSE(t);
    await t.type(q('[data-bm="se-role"]'), '6');
    await t.click(q('[data-bm="se-stage"]'));
    t.expect(txt('[data-bm="message"]') === 'Analyst already has the SE permissions; its pending changes were cleared', 'note: ' + txt('[data-bm="message"]'));
    t.expect(bar() === 'No changes' && q('[data-bm="dialog"]') === null && cell('EditTableView', 6).checked, 'cleared, no review, the grid shows the real state');
  });
  test('SE8', 'Permissions are followed by id: with Syndicate and a custom syndicate both held, only "syndicate" is removed, and it is still the same permission after a rename', { query: 'synddup' }, async function (t) {
    await open(t);
    await openSE(t);
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    t.expect(dlgStatus('Remove syndicate from Administrator') === 'revoke' && !dlgRow('Remove Syndicate from'), 'only the custom one is removed');
    await t.click(q('[data-bm="cancel"]'));
    window.__ccRenamePerm(14, 'Syndicate_Legacy');              // renamed behind the app's back
    await review(t);
    t.expect(dlgStatus('Remove syndicate from Administrator') === 'revoke', 'the removal still points at the same permission (by id): ' + dlgStatus('Remove syndicate from Administrator'));
    await confirm(t);
    var pa = puts().filter(function (c) { return c.body.id === 1; })[0];
    var ids = pa.body.permissions.map(function (x) { return x.id; });
    t.expect(ids.indexOf(13) !== -1 && ids.indexOf(14) === -1, 'the PUT keeps Syndicate (13) and drops the renamed permission (14)');
    t.expect(summary(t) === '121 done, 0 already in place, 0 skipped, 0 failed' || /0 failed/.test(summary(t)), 'summary: ' + summary(t));
  });
  test('SE9', 'A pending create that differs from an SE name only in case takes the SE casing and description', async function (t) {
    await open(t);
    addCustom('updatecvl', 'mine');
    t.expect(window.__ipm.S.create['updatecvl'].name === 'updatecvl', 'a custom create in lower case');
    await openSE(t);
    await t.click(q('[data-bm="se-stage"]'));
    await t.waitFor(function () { return q('[data-bm="dialog"] [data-bm="summary"]'); });
    var c = window.__ipm.S.create['updatecvl'];
    t.expect(c.name === 'UpdateCVL' && c.description === 'User can edit and add CVL', 'SE casing and description: ' + JSON.stringify(c));
    t.expect(dlgStatus('Create permission UpdateCVL') === 'create' && !dlgRow('Create permission updatecvl'), 'the review has it once, in the SE casing');
  });

  // ---------- L: the loader ----------
  test('L1', 'The loader adds one script tag for the pinned jsDelivr URL with a cache-buster, does nothing else, and clears its flag on load and on error', async function (t) {
    var text = await (await fetch('loader.js')).text();
    var added = [], real = document.head.appendChild, n = calls().length;
    document.head.appendChild = function (node) { added.push(node); return node; };
    try { (0, eval)(text); (0, eval)(text); } finally { document.head.appendChild = real; }
    t.expect(added.length === 1 && added[0].tagName === 'SCRIPT', 'one script tag, and a second click while loading adds none: ' + added.length);
    t.expect(/^https:\/\/cdn\.jsdelivr\.net\/gh\/Matthewveal-ir\/inriver-permission-manager@1\/permission-manager\.js\?t=\d+$/.test(added[0].src), 'src: ' + added[0].src);
    t.expect(window.__ipmLoading === 1, 'flag set while loading');
    added[0].onerror();
    t.expect(window.__ipmLoading === 0 && t.dialogs.length === 1 && t.dialogs[0].message === 'Permission Manager could not load from cdn.jsdelivr.net', 'error: ' + JSON.stringify(t.dialogs));
    window.__ipmLoading = 1; added[0].onload();
    t.expect(window.__ipmLoading === 0, 'flag cleared on load');
    t.expect(calls().length === n, 'no API calls');
  });
})();
