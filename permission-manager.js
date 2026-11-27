/*
 * Permission Manager for inriver Control Center
 * https://github.com/Matthewveal-ir/inriver-permission-manager
 * MIT licence. See LICENSE.
 *
 * Runs on a Control Center page (loaded by the bookmark, see loader.js). It reads the environment's permissions and roles through
 * Control Center's own API, shows a grid, and on Confirm creates permissions and saves roles the same way. Role changes made
 * through any other API are stored but never take effect for users; Control Center's own save does.
 *
 * Safety rules (each one has a test case in test/cases.js):
 *  - it never deletes a permission, and never sends a delete request (only GET, POST and PUT are used);
 *  - View and ManageExtensions can never be removed from a role (the grid and the apply both refuse);
 *  - a role is never saved when its permissions did not come back as a list, when its new list would be empty,
 *    when it looks empty now but had permissions at review, or when nothing would change;
 *  - one apply at a time per tab (a busy flag, shown as data-busy on the host element);
 *  - all text goes in with textContent, never as HTML.
 */
(function () {
'use strict';

var VERSION = '1.0.0';
var HOST_ID = 'inriver-permission-manager';
var PROTECTED = ['view', 'manageextensions'];
// Name fields of currentEnvironment, best first (fullname is the readable one on demo-euw).
var ENV_FIELDS = ['fullname', 'name', 'environmentName', 'displayName', 'environment'];
var MSG_NO_PAGE = 'Open this on a Control Center page for the environment';
var MSG_NO_ENV = 'Open a customer environment in Control Center first, then click Permission Manager again';
var MSG_ENV_CHANGED = 'The environment changed: Reload';

// ---------- the environment ----------
// kind: 'nopage' (no inRiverGlobal), 'noenv' (inRiverGlobal but no environment chosen yet), 'ok'.
function readEnv() {
  var g, ce, cur, id, name = '', field = '', i;
  try { g = window.inRiverGlobal; } catch (e) { g = null; }
  if (!g || typeof g !== 'object') return { kind: 'nopage' };
  try {
    ce = g.customerEnvironment;
    cur = ce && ce.currentEnvironment;
    id = cur && cur.environmentId;
  } catch (e2) { id = null; }
  if (id === null || id === undefined || id === '' || id === -1) return { kind: 'noenv' };
  for (i = 0; i < ENV_FIELDS.length; i++) {
    if (cur[ENV_FIELDS[i]]) { name = String(cur[ENV_FIELDS[i]]); field = ENV_FIELDS[i]; break; }
  }
  if (!name && (ce.customerSafename || ce.environmentSafename)) {
    name = [ce.customerSafename, ce.environmentSafename].filter(Boolean).join(' / ');
    field = 'customerSafename / environmentSafename';
  }
  return { kind: 'ok', id: id, name: name, field: field };
}

var env = readEnv();
if (env.kind === 'nopage') { alert(MSG_NO_PAGE); return; }
if (env.kind === 'noenv') { alert(MSG_NO_ENV); return; }

// A second load: bring the open overlay to the front, or refuse while it is applying.
var existing = document.getElementById(HOST_ID);
if (existing) {
  if (existing.getAttribute('data-busy') === '1') { alert('An apply is running'); return; }
  document.body.appendChild(existing);
  return;
}

var S = {
  envId: env.id, envName: env.name, envField: env.field,
  perms: null, roles: null, I: null,
  create: {}, grant: {}, revoke: {},       // pending changes: create[ln], grant[ln + \u0001 + roleId], revoke[same]
  open: {}, search: '', fStatus: '', fGroup: '', sort: 'group', anchor: null,
  busy: false,       // an apply is running
  working: false,    // a read is running
  loadError: '', dlg: null, previewCounts: {}, readAt: '', timedOut: {}   // timedOut[roleId] = { at, sent, name }: a role save that timed out
};
function envLabel() { return S.envName || (location.hostname + ' (host)'); }

// ---------- small helpers ----------
function dict() { return Object.create(null); }
function lower(s) { return String(s == null ? '' : s).toLowerCase(); }
function errText(e) { return e && e.message ? e.message : String(e); }
function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
function pk(ln, roleId) { return ln + '\u0001' + roleId; }
function locked() { return S.busy || S.working; }

// ---------- Control Center API ----------
// Every call carries the inRiverEnvironmentId header; without it Control Center answers 500 ("blank Customer Environment").
var API_TIMEOUT = 60000;
var TIMEOUT_QUIET = 60000;   // after a timed-out save, wait this long before trusting a Reload
var MSG_TIMED_OUT = 'timed out: it may still be saved. Reload in a minute before applying again';
// fetch ignores a stalled server, so every call races a timer
function withTimeout(promise, ms) {
  var timer;
  var t = new Promise(function (resolve, reject) {
    timer = setTimeout(function () {
      var e = new Error('timed out after ' + (ms >= 1000 ? Math.round(ms / 1000) + ' seconds' : ms + ' ms'));
      e.timedOut = true;
      reject(e);
    }, ms);
  });
  return Promise.race([promise, t]).then(function (v) { clearTimeout(timer); return v; }, function (e) { clearTimeout(timer); throw e; });
}
async function api(method, path, body) {
  var opts = { method: method, credentials: 'include', headers: { 'Accept': 'application/json', 'inRiverEnvironmentId': String(S.envId) } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  var ctl = typeof AbortController === 'function' ? new AbortController() : null;
  if (ctl) opts.signal = ctl.signal;
  var got;
  try {
    got = await withTimeout((async function () { var r = await fetch(path, opts); return { res: r, text: await r.text() }; })(), API_TIMEOUT);
  } catch (e) {
    if (ctl) { try { ctl.abort(); } catch (e2) { /* already finished */ } }
    throw e;
  }
  var res = got.res, text = got.text, data = null, parsed = true;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; parsed = false; }
  if (!res.ok) {
    var msg = (data && data.error && data.error.message) || (data && (data.message || data.Message)) || String(text || '').slice(0, 200) || ('HTTP ' + res.status);
    var err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  // a signed-out session can answer 200 with a login page: that is not data (a read must be JSON)
  if (text && !parsed && method === 'GET') throw new Error('Control Center did not return JSON (signed out?)');   // for a write the verify read decides
  return data;
}
// both reads must be lists, or nothing is shown or written from them
async function readAll() {
  var perms = await api('GET', '/api/inriver/permission');
  var roles = await api('GET', '/api/inriver/role');
  if (!Array.isArray(perms) || !Array.isArray(roles)) throw new Error('Control Center did not return a list (signed out?)');
  return { perms: perms, roles: roles };
}
// exact-case name first, then the first case-insensitive match
function findByName(list, name) {
  var i;
  for (i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
  for (i = 0; i < list.length; i++) if (lower(list[i].name) === lower(name)) return list[i];
  return null;
}
// by id when the item has one, otherwise by name
function findRole(roles, it) {
  if (it.roleId != null) {   // with an id, only that id counts: a role of the same name with another id is a different role
    for (var i = 0; i < roles.length; i++) if (String(roles[i].id) === String(it.roleId)) return roles[i];
    return null;
  }
  return findByName(roles, it.role);
}
// a role whose permissions did not come back as a list is unreadable: it must never be changed
function readable(role) { return Array.isArray(role.permissions); }
function hasPerm(role, permId) {
  return (role.permissions || []).some(function (p) { return String(p.id) === String(permId); });
}
function isProtected(name) { return PROTECTED.indexOf(lower(name)) !== -1; }
function sameIds(a, b) {
  if (a.length !== b.length) return false;
  var m = {};
  a.forEach(function (x) { m[String(x)] = true; });
  return b.every(function (x) { return m[String(x)]; });
}

// ---------- the permission catalogue (community article "Permissions", plus a few seen elsewhere) ----------
var PERM_GROUPS = ['General', 'Inspire', 'Workflows and Table view', 'Data import', 'Syndication', 'Media', 'Entities', 'Links', 'Various', 'Custom'];   // the community's order
// g = group, n = name, d = description
var PERM_CAT = [
  { g: "General", n: "BrandStore_Admin", d: "User can manage store configurations." },
  { g: "General", n: "ChannelInsightAdmin", d: "User can access Configure button for Channel Insights." },
  { g: "General", n: "ContentStore", d: "User can administer Content Store (create, update, delete Content Store sites and site users)." },
  { g: "General", n: "inRiverCampaignPlanner", d: "User can use Planner." },
  { g: "General", n: "inRiverEnrich", d: "User can use Enrich." },
  { g: "General", n: "inRiverPlanAndRelease", d: "User can use Plan & Release." },
  { g: "General", n: "inRiverPrint", d: "User can administer Inriver Print." },
  { g: "General", n: "SupplierOnboarding", d: "User can administer Supplier Onboarding (create, update, delete, Suppliers)." },
  { g: "General", n: "View", d: "User can log in to the system, view, and search data." },
  { g: "Inspire", n: "InspireAdmin", d: "User can administrate and configure Inspire." },
  { g: "Inspire", n: "InspireUser", d: "User can work with Inspire." },
  { g: "Inspire", n: "InspireBatchUser", d: "User can work with Inspire Batch." },
  { g: "Inspire", n: "InspireDetailUser", d: "User can work with Inspire inside the Details tab to generate optimized content suggestions." },
  { g: "Inspire", n: "InspireDetailTranslateUser", d: "User can work with Inspire inside the Details tab to translate existing product information." },
  { g: "Inspire", n: "InspireSearchAndExtractUser", d: "User can use Search and Extract in Inspire to retrieve external content and generate Field values." },
  { g: "Inspire", n: "InspireTableViewUser", d: "User can use Inspire inside Table view to generate optimized content suggestions." },
  { g: "Inspire", n: "InspireTableViewTranslateUser", d: "User can use Inspire inside Table view to translate existing product information." },
  { g: "Inspire", n: "GlossaryAppAdmin", d: "User can add and manage glossaries for Inspire." },
  { g: "Inspire", n: "GlossaryAppUser", d: "User can use glossaries in Inspire to improve translations." },
  { g: "Inspire", n: "EnrichAssistantUser", d: "User can access and launch the Enrich Assistant." },
  { g: "Workflows and Table view", n: "ManageWorkflows", d: "User can set up and configure Workflows." },
  { g: "Workflows and Table view", n: "EnableManualWorkflowTriggering", d: "User can manually trigger workflows for an Entity." },
  { g: "Workflows and Table view", n: "EditTableView", d: "User can modify, undo, redo, and save data directly within the table view." },
  { g: "Workflows and Table view", n: "ShareWorkspaces", d: "User can share a workspace." },
  { g: "Workflows and Table view", n: "ManageSharedWorkspaces", d: "User can delete a shared workspace and change who it is shared with." },
  { g: "Data import", n: "ContentOnboardingAdminAccess", d: "User can set up an integration mapping using the Edit Integration Mapping menu option." },
  { g: "Data import", n: "ContentOnboardingUserAccess", d: "User can upload and map data using Data Import." },
  { g: "Data import", n: "ContentOnboardingUserEditReadOnlyFields", d: "User can update Fields marked as read-only during Data Import." },
  { g: "Data import", n: "ContentOnboardingUserEditHiddenFields", d: "User can update Fields marked as hidden during Data Import." },
  { g: "Data import", n: "ContentOnboardingAiAccess", d: "User can use AI to map fields in the data import process." },
  { g: "Data import", n: "ContentOnboardingApiAccess", d: "User can use API to access Content Onboarding." },
  { g: "Data import", n: "RffOnboardingNewUi", d: "User can access the new UI within Content Onboarding." },
  { g: "Syndication", n: "Syndicate", d: "User can administer Syndicate." },
  { g: "Syndication", n: "SyndicateManageOutputs", d: "Required in order to access the Syndicate output wizard." },
  { g: "Syndication", n: "SyndicateAdvance_Config", d: "User can administer Syndicate Advance." },
  { g: "Syndication", n: "SyndicateAdvance_User", d: "User can use Syndicate Advance." },
  { g: "Syndication", n: "ViewSyndicationApiSubmissionDetails", d: "User can access the API submission details of a syndication with errors." },
  { g: "Media", n: "MediaAssetAiEnhancements", d: "User can transform and adjust resources via the AI Enhancements tab." },
  { g: "Media", n: "MediaAssetClassicEnhancements", d: "User can transform and adjust resources via the Classic Enhancement tab." },
  { g: "Entities", n: "AddEntity", d: "User can add new Entities (for example, Product, Item, Resource)." },
  { g: "Entities", n: "UpdateEntity", d: "User can edit Entity data." },
  { g: "Entities", n: "CopyEntity", d: "User can create copies of existing Entities." },
  { g: "Entities", n: "LockEntity", d: "User can lock and unlock an Entity." },
  { g: "Entities", n: "DeleteEntity", d: "User can delete Entities." },
  { g: "Links", n: "AddLink", d: "User can add Links between Entities." },
  { g: "Links", n: "UpdateLink", d: "User can update Links between Entities." },
  { g: "Links", n: "DeleteLink", d: "User can delete Links between Entities." },
  { g: "Links", n: "DeleteAllLinksForLinkType", d: "User can delete all Links per Entity Link type." },
  { g: "Links", n: "ManageLinkRules", d: "User can add, update and delete Link rules." },
  { g: "Various", n: "AddComments", d: "User can add comments on an Entity." },
  { g: "Various", n: "AddFile", d: "User can upload new files (for example, images, PDFs)." },
  { g: "Various", n: "AdministerSpecificationTemplates", d: "User can add, edit and delete specification templates." },
  { g: "Various", n: "APIManageUsers", d: "User can manage users via the REST API." },
  { g: "Various", n: "AssignmentDashboardOnLogin", d: "User lands on a dashboard with all their workflow assignments instead of the standard Dashboard." },
  { g: "Various", n: "ChangeEntitySegment", d: "User can change Segment on an Entity (Content Segmentation only)." },
  { g: "Various", n: "ChangeFieldSet", d: "User can change the Fieldset for an Entity." },
  { g: "Various", n: "DeleteComments", d: "User can delete comments on an Entity." },
  { g: "Various", n: "ImportEntitySettings", d: "User can access Excel Import settings to prevent extensions and post processing from running." },
  { g: "Various", n: "ManageExtensions", d: "User can upload and manage extensions via the REST API." },
  { g: "Various", n: "ManageModel", d: "User can manage the data model, including the CVLs, via the REST API." },
  { g: "Various", n: "ManageServerSettings", d: "User can access and change server settings via the REST API." },
  { g: "Various", n: "PublishChannel", d: "User can rebuild, synchronize, and publish or unpublish a Channel." },
  { g: "Various", n: "SharePlannerViews", d: "User can share views from Planner with other users." },
  { g: "Various", n: "MCPUser", d: "Having access to the MCP functionality." },
  { g: "Various", n: "ManageSharedExportSettings", d: "User can manage shared export settings." },
  { g: "Various", n: "APIViewSystemLogs", d: "User can view system logs via the REST API." }
];
var STATUS_ORDER = ['Missing', 'Custom', 'Exists'];
var ROLE_UNKNOWN = "Couldn't read this role's permissions";
var PROT_TIP = 'Protected';
var NAME_OK = /^\S+$/;   // a new permission name: not empty, no whitespace (underscores are fine)

// ---------- state: the last read, indexed ----------
function index() {
  var I = { byName: dict(), byExact: dict(), byId: dict(), roles: [], roleById: dict() };
  // same precedence as before: the id, then the exact-case name, then the first case-insensitive match
  S.perms.forEach(function (p) {
    I.byId[String(p.id)] = p;
    if (!I.byExact[p.name]) I.byExact[p.name] = p;
    if (!I.byName[lower(p.name)]) I.byName[lower(p.name)] = p;
  });
  var roles = S.roles.map(function (r) {
    var has = dict(), ok = readable(r);
    if (ok) r.permissions.forEach(function (p) { has[String(p.id)] = true; });
    return { id: String(r.id), name: String(r.name || ''), ln: lower(r.name), has: has, unknown: !ok };
  });
  roles.sort(function (a, b) {   // Administrator first, then A to Z
    var aa = a.ln === 'administrator', ba = b.ln === 'administrator';
    if (aa !== ba) return aa ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  I.roles = roles;
  roles.forEach(function (r) { I.roleById[r.id] = r; });
  S.I = I;
}
function permFind(name, id) {
  var I = S.I;
  if (id != null && I.byId[String(id)]) return I.byId[String(id)];
  return I.byExact[name] || I.byName[lower(name)] || null;
}
// After a read, pending changes that no longer change anything are dropped (done by someone else, or by this apply).
function prune() {
  var I = S.I;
  Object.keys(S.create).forEach(function (ln) {
    if (!NAME_OK.test(S.create[ln].name)) { delete S.create[ln]; return; }
    if (I.byName[ln]) delete S.create[ln];
  });
  Object.keys(S.grant).forEach(function (k) {
    var g = S.grant[k], p = permFind(g.name, g.permId), r = I.roleById[g.roleId];
    if (!r || r.unknown || (p && r.has[String(p.id)])) delete S.grant[k];
  });
  Object.keys(S.revoke).forEach(function (k) {
    var g = S.revoke[k], p = permFind(g.name, g.permId), r = I.roleById[g.roleId];
    if (!r || r.unknown || !p || !r.has[String(p.id)]) delete S.revoke[k];
  });
}
function setState(perms, roles) {
  S.perms = perms; S.roles = roles; S.readAt = new Date().toISOString();
  index();
  prune();
}

// ---------- grid rows ----------
function mkRow(name, group, desc, status, id) {
  var ln = lower(name);
  return { ln: ln, name: name, group: group, desc: desc || '', status: status, id: id, sk: lower(name + ' ' + group + ' ' + (desc || '') + ' ' + status) };
}
function permRows() {
  var out = [], seen = dict(), claimed = dict();
  PERM_CAT.forEach(function (c) {
    var env2 = permFind(c.n, null);
    seen[lower(c.n)] = true;
    if (env2) claimed[String(env2.id)] = true;
    out.push(mkRow(c.n, c.g, c.d, env2 ? 'Exists' : 'Missing', env2 ? env2.id : null));
  });
  // environment permissions no catalogue row stands for are Custom; two that differ only by case get their own rows
  S.perms.forEach(function (p) {
    if (claimed[String(p.id)]) return;
    var ln = lower(p.name), row = mkRow(p.name, 'Custom', p.description || '', 'Custom', p.id);
    if (seen[ln]) row.ln = 'dup:' + p.id;
    seen[ln] = true;
    out.push(row);
  });
  Object.keys(S.create).forEach(function (ln) {
    var c = S.create[ln];
    if (c.custom && !seen[ln]) { seen[ln] = true; out.push(mkRow(c.name, 'Custom', c.description, 'Missing', null)); }
  });
  return out;
}
function permHas(row, role) { return row.id != null && !!role.has[String(row.id)]; }
function permEff(row, role) {
  var k = pk(row.ln, role.id);
  return permHas(row, role) ? !S.revoke[k] : !!S.grant[k];
}
function permLocked(row, role) { return PROTECTED.indexOf(lower(row.name)) !== -1 && permHas(row, role); }
function counts() {
  var c = Object.keys(S.create).length, g = Object.keys(S.grant).length, r = Object.keys(S.revoke).length;
  return { creates: c, grants: g, removals: r, total: c + g + r };
}
// One cell: tick it (grant) or untick it (remove). Ticking a role on a missing permission also ticks Create.
// A protected cell and a role whose permissions could not be read take no change.
function setCell(row, role, on) {
  if (permLocked(row, role) || role.unknown) return;
  var k = pk(row.ln, role.id), rec = { name: row.name, role: role.name, roleId: role.id, permId: row.id };
  if (permHas(row, role)) {
    if (on) delete S.revoke[k]; else S.revoke[k] = rec;
  } else if (on) {
    S.grant[k] = rec;
    if (row.id == null && !S.create[row.ln]) S.create[row.ln] = { name: row.name, description: row.desc, custom: row.group === 'Custom' };
  } else delete S.grant[k];
}
function dropGrantsOf(ln) {
  Object.keys(S.grant).forEach(function (k) { if (k.indexOf(ln + '\u0001') === 0) delete S.grant[k]; });
}
function addCreate(r) {
  if (r.status === 'Missing' && !S.create[r.ln]) S.create[r.ln] = { name: r.name, description: r.desc, custom: r.group === 'Custom' };
}
// rows left by search and filters, split into groups in the community order; a group with no matching row is left out
function groups() {
  var q = lower(S.search.trim());
  var rows = permRows().filter(function (r) {
    return (!q || r.sk.indexOf(q) !== -1) && (!S.fStatus || r.status === S.fStatus) && (!S.fGroup || r.group === S.fGroup);
  });
  if (S.sort === 'name') rows.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }); });
  else if (S.sort === 'status') rows.sort(function (a, b) { return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status); });
  var by = dict(), order = PERM_GROUPS.slice();
  rows.forEach(function (r) {
    if (!by[r.group]) by[r.group] = [];
    by[r.group].push(r);
  });
  return order.filter(function (g) { return by[g]; }).map(function (g) {
    var rs = by[g];
    return { name: g, rows: rs, missing: rs.filter(function (r) { return r.status === 'Missing'; }).length, open: !!S.open[g] };
  });
}
function groupNamed(name) { return groups().filter(function (g) { return g.name === name; })[0] || null; }
function visibleRows() {
  var out = [];
  groups().forEach(function (g) { if (g.open) out = out.concat(g.rows); });
  return out;
}

// ---------- the overlay: a fixed host element with a shadow root ----------
var CSS = [
  ':host { all: initial; }',
  '*, *::before, *::after { box-sizing: border-box; }',
  '.root { position: fixed; top: 0; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; background: #f4f6fa; color: #0f172a; font: 13px/1.4 "Segoe UI", Arial, sans-serif; }',
  '.head { display: flex; align-items: center; gap: 12px; padding: 10px 18px; background: #fff; border-bottom: 1px solid #e5e7eb; flex: 0 0 auto; }',
  '.head svg { flex: 0 0 auto; }',
  '.title { font-size: 16px; font-weight: 700; }',
  '.ver { color: #64748b; font-size: 12px; }',
  '.envtxt { color: #475569; }',
  '.grow { flex: 1 1 auto; }',
  '.note { padding: 6px 18px; font-weight: 600; flex: 0 0 auto; }',
  '.note:empty { display: none; }',
  '.note.bad { color: #b91c1c; }',
  '.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 18px; background: #fff; border-bottom: 1px solid #e5e7eb; flex: 0 0 auto; }',
  '.tools .sep { width: 1px; height: 22px; background: #e5e7eb; margin: 0 4px; }',
  'button { font: inherit; padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; cursor: pointer; }',
  'button:hover:not(:disabled) { background: #f1f5f9; }',
  'button:disabled { opacity: 0.45; cursor: default; }',
  'button.primary { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
  'button.primary:hover:not(:disabled) { background: #1e40af; }',
  'button.danger { background: #b91c1c; border-color: #b91c1c; color: #fff; }',
  'button.compact { padding: 2px 8px; font-size: 12px; }',
  'input[type=text], select { font: inherit; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; }',
  '.addmsg { color: #b91c1c; font-weight: 600; }',
  '.gridbox { flex: 1 1 auto; min-height: 0; padding: 10px 18px; display: flex; flex-direction: column; }',
  '.state { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 18px; }',
  '.state.bad { color: #b91c1c; }',
  '.permwrap { flex: 1 1 auto; min-height: 0; overflow: auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; }',
  'table.grid { border-collapse: separate; border-spacing: 0; width: auto; min-width: 100%; }',
  'table.grid th, table.grid td { padding: 6px 10px; border-bottom: 1px solid #f0f2f5; text-align: left; vertical-align: middle; }',
  'table.grid th { position: sticky; top: 0; z-index: 6; background: #f1f5f9; font-weight: 600; white-space: nowrap; }',
  'table.grid th.pc-name, table.grid td.pc-name { position: sticky; left: 0; min-width: 240px; border-right: 1px solid #e5e7eb; }',
  'table.grid td.pc-name { z-index: 4; background: #fff; }',
  'table.grid th.pc-name { z-index: 8; background: #f1f5f9; }',
  'td.pc, th.rolehead { text-align: center; min-width: 84px; }',
  'td.pc { position: relative; z-index: 1; }',
  'td.pc.add { background: #d7f5e9; }',
  'td.pc.rev { background: #fbdcdc; }',
  'td.pc.rev::after { content: ""; position: absolute; left: 28%; right: 28%; top: 50%; border-top: 2px solid #b91c1c; pointer-events: none; }',
  'td.pc.unk, tr.pg-row td.pc.unk { background: repeating-linear-gradient(45deg, #f3f4f6, #f3f4f6 6px, #e5e7eb 6px, #e5e7eb 12px); }',
  'th.unk { color: #b45309; }',
  'td.pc-desc { min-width: 260px; max-width: 420px; color: #475569; }',
  'tr.pg-row td { background: #eaeff8; font-weight: 600; border-top: 1px solid #d5dcea; }',
  'tr.pg-row td.pc-name { background: #eaeff8; }',
  'tr.pg-row td.pg-mid { font-weight: 400; }',
  'button.pg-toggle { border: 0; background: transparent; padding: 2px 4px; font-weight: 600; }',
  '.badge { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; }',
  '.badge.good { background: #d7f5e9; color: #065f46; }',
  '.badge.warn { background: #fef3c7; color: #92400e; }',
  '.badge.purple { background: #ede9fe; color: #5b21b6; }',
  'label.ck { margin-left: 6px; font-size: 12px; cursor: pointer; }',
  '.bar { display: flex; align-items: center; gap: 10px; padding: 10px 18px; background: #fff; border-top: 1px solid #e5e7eb; flex: 0 0 auto; }',
  '.barinfo { font-weight: 600; }',
  '.layer { position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(15,23,42,0.55); }',
  '.dlg { background: #fff; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,0.3); width: 780px; max-width: 94vw; max-height: 90vh; display: flex; flex-direction: column; }',
  '.dlghead { padding: 14px 18px; border-bottom: 1px solid #e5e7eb; font-size: 16px; font-weight: 700; }',
  '.dlgbody { padding: 14px 18px; overflow: auto; flex: 1 1 auto; }',
  '.dlgfoot { padding: 12px 18px; border-top: 1px solid #e5e7eb; display: flex; align-items: center; justify-content: flex-end; gap: 8px; }',
  '.list { border: 1px solid #e5e7eb; border-radius: 8px; margin-top: 10px; max-height: 46vh; overflow: auto; }',
  '.lrow { padding: 5px 10px; border-bottom: 1px solid #f0f2f5; display: flex; gap: 8px; }',
  '.lrow .ic { width: 18px; flex: 0 0 18px; color: #475569; }',
  '.lrow .lt { flex: 1 1 auto; word-break: break-word; }',
  '.lrow .ln { color: #6b7280; text-align: right; }',
  '.lrow.revoke .ic, .lrow.revoke .lt { color: #b91c1c; }',
  '.lrow.revoke .lt { text-decoration: line-through; }',
  '.lrow.error .ic, .lrow.error .ln, .lrow.failed .ic, .lrow.failed .ln { color: #b91c1c; }',
  '.lrow.ok .ic { color: #059669; }',
  '.warnbox { margin-top: 10px; padding: 8px 10px; border: 1px solid #f5b5b5; background: #fdecec; border-radius: 8px; color: #7f1d1d; }',
  '.sum { font-weight: 600; }',
  '.sum.big { font-size: 14px; font-weight: 700; color: #059669; }',
  '.sum.big.bad { color: #b91c1c; }',
  '.progress { white-space: pre-wrap; margin-top: 8px; color: #475569; }',
  '.dmsg { margin-top: 10px; font-weight: 600; }',
  '.dmsg.bad { color: #b91c1c; }',
  'textarea { width: 100%; margin-top: 8px; font: 12px Consolas, monospace; }'
].join('\n');

function applyStyles(shadow) {
  // A constructable stylesheet is not subject to the page's style-src; try it first, then fall back to a <style> element.
  try {
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
    return 'sheet';
  } catch (e) {
    var st = document.createElement('style');
    st.textContent = CSS;
    shadow.appendChild(st);
    return 'style';
  }
}

function h(tag, o, kids) {
  var n = document.createElement(tag);
  if (o) {
    if (o.text != null) n.textContent = o.text;
    if (o.cls) n.className = o.cls;
    if (o.attrs) Object.keys(o.attrs).forEach(function (k) { n.setAttribute(k, o.attrs[k]); });
  }
  (kids || []).forEach(function (k) { if (k) n.appendChild(k); });
  return n;
}
function bm(id, extra) { return Object.assign({ 'data-bm': id }, extra || {}); }
function btn(label, id, action, cls, disabled) {
  var b = h('button', { text: label, cls: cls || '', attrs: bm(id, { type: 'button', 'data-action': action }) });
  if (disabled) b.disabled = true;
  return b;
}
function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
function opt(value, label) { return h('option', { text: label, attrs: { value: value } }); }

var host = document.createElement('div');
host.id = HOST_ID;
[['position', 'fixed'], ['top', '0'], ['left', '0'], ['right', '0'], ['bottom', '0'], ['width', 'auto'], ['height', 'auto'], ['margin', '0'], ['padding', '0'],
  ['display', 'block'], ['z-index', '2147483647'], ['visibility', 'visible'], ['opacity', '1']].forEach(function (p) { host.style.setProperty(p[0], p[1], 'important'); });
var shadow = host.attachShadow({ mode: 'open' });
host.setAttribute('data-styles', applyStyles(shadow));
var root = h('div', { cls: 'root' });
shadow.appendChild(root);

// the inriver "iR" icon as an inline SVG (no image request, so the page's img-src does not matter); traced from assets/inriver-icon.png
function logo() {
  var NS = 'http://www.w3.org/2000/svg';
  var svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 1250 805');
  svg.setAttribute('width', '28'); svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('data-bm', 'logo');
  path.setAttribute('fill', '#056dff');
  path.setAttribute('d', 'M0 0H345V235C190 240 75 320 0 442ZM345 288V805H0V550C60 400 190 295 345 288ZM429 0H915C1075 0 1198 115 1198 265C1198 400 1160 430 1074 481L1250 805H877L773 592V805H429V400C429 320 470 288 548 288H773V398L808 397C855 395 885 365 885 318C885 270 855 235 808 235H548C470 235 429 200 429 122Z');
  svg.appendChild(path);
  return svg;
}

var el = {};   // the parts that are updated in place
el.title = h('span', { text: 'Permission Manager', cls: 'title', attrs: bm('title') });
el.ver = h('span', { text: 'v' + VERSION, cls: 'ver', attrs: bm('version') });
el.env = h('span', { cls: 'envtxt', attrs: bm('env') });
el.reload = btn('Reload', 'reload', 'reload');
el.backup = btn('Download backup', 'backup', 'backup');
el.close = btn('Close', 'close', 'close');
el.head = h('div', { cls: 'head' }, [logo(), el.title, el.ver, el.env, h('span', { cls: 'grow' }), el.reload, el.backup, el.close]);
root.appendChild(el.head);
el.note = h('div', { cls: 'note', attrs: bm('message') });
root.appendChild(el.note);

el.search = h('input', { attrs: bm('search', { type: 'text', placeholder: 'Search permissions', 'aria-label': 'Search permissions' }) });
el.fStatus = h('select', { attrs: bm('filter-status', { 'aria-label': 'Filter by status' }) }, [opt('', 'All statuses'), opt('Exists', 'Exists'), opt('Missing', 'Missing'), opt('Custom', 'Custom')]);
el.fGroup = h('select', { attrs: bm('filter-group', { 'aria-label': 'Filter by group' }) }, [opt('', 'All groups')].concat(PERM_GROUPS.map(function (g) { return opt(g, g); })));
el.sort = h('select', { attrs: bm('sort', { 'aria-label': 'Sort' }) }, [opt('group', 'Sort: group'), opt('name', 'Sort: name'), opt('status', 'Sort: status')]);
el.addName = h('input', { attrs: bm('add-name', { type: 'text', placeholder: 'New permission name', 'aria-label': 'New permission name' }) });
el.addDesc = h('input', { attrs: bm('add-desc', { type: 'text', placeholder: 'Description', 'aria-label': 'New permission description' }) });
el.addMsg = h('span', { cls: 'addmsg', attrs: bm('add-msg') });
el.tools = h('div', { cls: 'tools' }, [
  el.search, el.fStatus, el.fGroup, el.sort,
  btn('Select all missing', 'all-missing', 'all-missing'), btn('Expand all', 'expand-all', 'expand-all'), btn('Collapse all', 'collapse-all', 'collapse-all'),
  h('span', { cls: 'sep' }), el.addName, el.addDesc, btn('Add custom permission', 'add', 'add'), el.addMsg
]);
root.appendChild(el.tools);
el.gridbox = h('div', { cls: 'gridbox', attrs: bm('gridbox') });
root.appendChild(el.gridbox);
el.barInfo = h('span', { cls: 'barinfo', attrs: bm('bar-info') });
el.review = btn('Review & apply', 'review', 'review', 'primary');
el.discard = btn('Discard', 'discard', 'discard');
el.bar = h('div', { cls: 'bar' }, [el.barInfo, h('span', { cls: 'grow' }), el.discard, el.review]);
root.appendChild(el.bar);
el.layer = null;

function note(text, bad) {
  el.note.textContent = text || '';
  el.note.className = 'note' + (bad ? ' bad' : '');
}
function renderHead() {
  el.env.textContent = 'Environment: ' + envLabel() + ' (id ' + S.envId + ')';
  var lk = locked();
  el.reload.disabled = lk; el.backup.disabled = lk || !S.perms; el.close.disabled = lk;
}
function setBusy(on) {
  S.busy = on;
  if (on) host.setAttribute('data-busy', '1'); else host.removeAttribute('data-busy');
  renderHead(); renderBar();
}
function setWorking(on) { S.working = on; renderHead(); renderBar(); }

function renderBar() {
  var c = counts();
  el.barInfo.textContent = c.total ? plural(c.total, 'change') + ': ' + plural(c.creates, 'create') + ', ' + plural(c.grants, 'grant') + ', ' + plural(c.removals, 'removal') : 'No changes';
  el.review.disabled = !c.total || locked() || !S.perms;
  el.discard.disabled = !c.total || locked();
}

// ---------- the grid ----------
function groupTick(g, role) {
  var on = 0;
  g.rows.forEach(function (r) { if (permEff(r, role)) on++; });
  var st = on === 0 ? 0 : (on === g.rows.length ? 2 : 1);   // none, mixed, all
  var cb = h('input', { attrs: { type: 'checkbox', 'data-action': 'pgrole', 'data-g': g.name, 'data-r': role.id, 'aria-label': 'Every ' + g.name + ' permission for ' + role.name } });
  if (role.unknown) { cb.disabled = true; cb.setAttribute('aria-label', g.name + ' for ' + role.name + ': ' + ROLE_UNKNOWN); }
  else { cb.checked = st === 2; if (st === 1) cb.indeterminate = true; }
  return h('td', { cls: 'pc' + (role.unknown ? ' unk' : ''), attrs: role.unknown ? { title: ROLE_UNKNOWN } : {} }, [cb]);
}
function groupRow(g) {
  var label = g.name + ' · ' + g.rows.length + (g.missing ? ' · ' + g.missing + ' missing' : '');
  var toggle = h('button', { cls: 'pg-toggle', attrs: { type: 'button', 'data-action': 'pgroup', 'data-g': g.name, 'aria-expanded': g.open ? 'true' : 'false' } },
    [h('span', { text: g.open ? '▾ ' : '▸ ' }), h('span', { text: label, attrs: bm('group-label') })]);
  var mid = h('td', { cls: 'pg-mid', attrs: { colspan: '3' } });
  if (g.missing) mid.appendChild(h('button', { text: 'Create all missing', cls: 'compact', attrs: { type: 'button', 'data-action': 'pg-create-missing', 'data-g': g.name } }));
  var tr = h('tr', { cls: 'pg-row', attrs: { 'data-group': g.name } }, [h('td', { cls: 'pc-name' }, [toggle]), mid]);
  S.I.roles.forEach(function (role) { tr.appendChild(groupTick(g, role)); });
  return tr;
}
function permRow(r) {
  var badgeCls = r.status === 'Exists' ? 'good' : (r.status === 'Missing' ? 'warn' : 'purple');
  var status = h('td', {}, [h('span', { text: r.status, cls: 'badge ' + badgeCls, attrs: bm('status') })]);
  if (r.status === 'Missing') {
    var cc = h('input', { attrs: { type: 'checkbox', 'data-action': 'pcreate', 'data-p': r.ln, 'aria-label': 'Create ' + r.name } });
    cc.checked = !!S.create[r.ln];
    status.appendChild(h('label', { cls: 'ck' }, [cc, h('span', { text: ' Create' })]));
  }
  var tr = h('tr', { attrs: { 'data-perm': r.name, 'data-ln': r.ln } }, [
    h('td', { cls: 'pc-name' }, [h('b', { text: r.name })]), status, h('td', { text: r.group }), h('td', { text: r.desc, cls: 'pc-desc' })]);
  S.I.roles.forEach(function (role) {
    var cb = h('input', { attrs: { type: 'checkbox', 'data-action': 'pcell', 'data-p': r.ln, 'data-r': role.id, 'aria-label': r.name + ' for ' + role.name } });
    if (role.unknown) {
      cb.disabled = true; cb.setAttribute('aria-label', r.name + ' for ' + role.name + ': ' + ROLE_UNKNOWN);
      tr.appendChild(h('td', { cls: 'pc unk', attrs: { title: ROLE_UNKNOWN } }, [cb]));
      return;
    }
    var eff = permEff(r, role), has = permHas(r, role), lock = permLocked(r, role), cls = 'pc';
    if (has && !eff) cls += ' rev'; else if (!has && eff) cls += ' add';
    cb.checked = eff;
    if (lock) cb.disabled = true;
    tr.appendChild(h('td', { cls: cls, attrs: lock ? { title: PROT_TIP } : {} }, [cb]));
  });
  return tr;
}
function renderGrid() {
  var old = el.gridbox.querySelector('.permwrap'), pos = old ? [old.scrollLeft, old.scrollTop] : null;
  clear(el.gridbox);
  if (S.loadError) {
    el.gridbox.appendChild(h('div', { cls: 'state bad', text: 'Could not load permissions: ' + S.loadError, attrs: bm('load-error') }));
  } else if (!S.perms) {
    el.gridbox.appendChild(h('div', { cls: 'state', text: 'Reading the permissions and roles…', attrs: bm('loading') }));
  } else {
    var gs = groups();
    if (!gs.length) {
      el.gridbox.appendChild(h('div', { cls: 'state', text: 'No matches', attrs: bm('no-matches') }));
    } else {
      var head = h('tr', {}, [h('th', { text: 'Permission', cls: 'pc-name' }), h('th', { text: 'Status' }), h('th', { text: 'Group' }), h('th', { text: 'Description' })]);
      S.I.roles.forEach(function (role) {
        var th = h('th', { cls: 'rolehead' + (role.unknown ? ' unk' : ''), attrs: { 'data-r': role.id } }, [h('span', { text: role.name })]);
        if (role.unknown) { th.setAttribute('title', ROLE_UNKNOWN); th.appendChild(h('span', { text: ' ⚠', attrs: bm('role-warn') })); }
        head.appendChild(th);
      });
      var tbody = h('tbody');
      gs.forEach(function (g) {
        tbody.appendChild(groupRow(g));
        if (g.open) g.rows.forEach(function (r) { tbody.appendChild(permRow(r)); });
      });
      var wrap = h('div', { cls: 'permwrap', attrs: bm('permwrap') }, [h('table', { cls: 'grid', attrs: bm('grid') }, [h('thead', {}, [head]), tbody])]);
      el.gridbox.appendChild(wrap);
      if (pos) { wrap.scrollLeft = pos[0]; wrap.scrollTop = pos[1]; }
    }
  }
  renderBar();
}
function renderAll() { renderHead(); renderGrid(); }

// ---------- grid actions ----------
var DLG_ACTIONS = { 'dlg-cancel': 1, 'dlg-close': 1, 'dlg-confirm': 1, 'dlg-closeforce': 1, 'copy-result': 1 };
function onClick(ev) {
  var t = ev.target, a = t && t.closest ? t.closest('[data-action]') : null;
  if (!a) return;
  var act = a.getAttribute('data-action');
  // behind a dialog everything is inert; this also stops a scripted click
  if (S.dlg && !DLG_ACTIONS[act]) { if (a.type === 'checkbox') a.checked = !a.checked; return; }
  var fn = ACTIONS[act];
  if (fn) fn(a, ev);
}
function refuseWhenLocked(a) {
  if (!locked()) return false;
  if (a.type === 'checkbox') a.checked = !a.checked;
  return true;
}
var ACTIONS = {
  reload: function () { if (!locked()) load(); },
  backup: function () { downloadBackup(); },
  close: function () { closeOverlay(); },
  review: function () { openReview(); },
  discard: function () {
    if (locked()) return;
    S.create = {}; S.grant = {}; S.revoke = {}; S.anchor = null;
    renderGrid();
  },
  pgroup: function (a) {
    var g = a.getAttribute('data-g');
    S.open[g] = !S.open[g];
    renderGrid();
  },
  'expand-all': function () { PERM_GROUPS.forEach(function (g) { S.open[g] = true; }); if (S.perms) renderGrid(); },
  'collapse-all': function () { S.open = {}; if (S.perms) renderGrid(); },
  'all-missing': function () {
    if (locked() || !S.perms) return;
    permRows().forEach(addCreate);
    renderGrid();
  },
  'pg-create-missing': function (a) {
    if (locked()) return;
    var g = groupNamed(a.getAttribute('data-g'));
    if (!g) return;
    g.rows.forEach(addCreate);
    renderGrid();
  },
  pcreate: function (a) {
    if (refuseWhenLocked(a)) return;
    var ln = a.getAttribute('data-p'), row = permRows().filter(function (r) { return r.ln === ln; })[0];
    if (!row) return;
    if (a.checked) S.create[ln] = { name: row.name, description: row.desc, custom: row.group === 'Custom' };
    else { delete S.create[ln]; dropGrantsOf(ln); }
    renderGrid();
  },
  pcell: function (a, ev) {
    if (refuseWhenLocked(a)) return;
    var ln = a.getAttribute('data-p'), rid = a.getAttribute('data-r'), on = a.checked, role = S.I.roleById[rid];
    if (!role) return;
    var row = permRows().filter(function (r) { return r.ln === ln; })[0];
    if (!row) return;
    var A = S.anchor;
    if (ev && ev.shiftKey && A && A.r === rid) {   // shift-click: the range in this column, between the last click and this one
      var vis = visibleRows(), x = -1, y = -1;
      vis.forEach(function (r, i) { if (r.ln === A.p) x = i; if (r.ln === ln) y = i; });
      if (x >= 0 && y >= 0) vis.slice(Math.min(x, y), Math.max(x, y) + 1).forEach(function (r) { setCell(r, role, on); });
      else setCell(row, role, on);
      try { window.getSelection().removeAllRanges(); } catch (e) { /* nothing selected */ }
    } else setCell(row, role, on);
    S.anchor = { r: rid, p: ln };
    renderGrid();
  },
  // the tick in a group header, for one role: it goes through setCell for every row of the group, so protected cells and unreadable roles are left alone
  pgrole: function (a) {
    if (refuseWhenLocked(a)) return;
    var g = groupNamed(a.getAttribute('data-g')), role = S.I.roleById[a.getAttribute('data-r')], on = a.checked;
    if (!g || !role || role.unknown) return;
    g.rows.forEach(function (r) { if (permEff(r, role) !== on) setCell(r, role, on); });
    renderGrid();
  },
  add: function () {
    if (locked() || !S.perms) return;
    var name = el.addName.value.trim(), desc = el.addDesc.value.trim(), ln = lower(name);
    function refuse(m) { el.addMsg.textContent = m; }
    if (!name) { refuse('Enter a permission name'); return; }
    if (!NAME_OK.test(name)) { refuse("A permission name can't contain spaces"); return; }
    if (S.I.byName[ln] || S.create[ln]) { refuse('A permission named ' + name + ' already exists'); return; }
    var cat = PERM_CAT.filter(function (c) { return lower(c.n) === ln; })[0];
    if (cat) { refuse(cat.n + ' is in the list: tick Create on its row'); return; }
    S.create[ln] = { name: name, description: desc, custom: true };
    S.open.Custom = true;
    el.addName.value = ''; el.addDesc.value = ''; el.addMsg.textContent = '';
    renderGrid();
  }
};
shadow.addEventListener('click', onClick);
el.search.addEventListener('input', function () { S.search = el.search.value; S.anchor = null; if (S.perms) renderGrid(); });
el.fStatus.addEventListener('change', function () { S.fStatus = el.fStatus.value; S.anchor = null; if (S.perms) renderGrid(); });
el.fGroup.addEventListener('change', function () { S.fGroup = el.fGroup.value; S.anchor = null; if (S.perms) renderGrid(); });
el.sort.addEventListener('change', function () { S.sort = el.sort.value; S.anchor = null; if (S.perms) renderGrid(); });

// ---------- loading ----------
async function load() {
  if (S.dlg) return;   // a review is pinned to the environment it was made for
  // Reload also notices a changed environment: the pending changes belonged to the old one, so they are cleared.
  var cur = readEnv();
  if (cur.kind !== 'ok') { note(cur.kind === 'noenv' ? MSG_NO_ENV : MSG_NO_PAGE, true); return; }
  var changed = String(cur.id) !== String(S.envId);
  if (changed) {
    S.envId = cur.id; S.envName = cur.name; S.envField = cur.field;
    S.create = {}; S.grant = {}; S.revoke = {}; S.anchor = null; S.perms = null; S.roles = null; S.I = null; S.timedOut = {};
  }
  var startedAt = Date.now();
  S.loadError = '';
  setWorking(true);
  if (!S.perms) renderGrid();
  note('Reading the permissions and roles…');
  try {
    var r = await readAll();
    setState(r.perms, r.roles);
    // a role whose save timed out is trusted again after a quiet minute, or as soon as its list is the one that was sent
    Object.keys(S.timedOut).forEach(function (id) {
      var e = S.timedOut[id], ro = S.I.roleById[id];
      if (changed || !ro || startedAt - e.at >= TIMEOUT_QUIET || (!ro.unknown && sameIds(Object.keys(ro.has), e.sent))) delete S.timedOut[id];
    });
    note(changed ? 'The environment changed: the pending changes were cleared.' : '');
  } catch (e) {
    if (!S.perms) S.loadError = errText(e);
    note('Could not read Control Center: ' + errText(e) + ' (click Reload to try again)', true);
  }
  setWorking(false);
  renderAll();
}

// ---------- backup ----------
function backupData() {
  var nameOf = {};
  S.perms.forEach(function (p) { nameOf[p.id] = p.name; });
  return {
    tool: 'Permission Manager', kind: 'permissions-backup', version: VERSION, savedAt: new Date().toISOString(), readAt: S.readAt, host: location.hostname,
    environmentId: S.envId, environmentName: S.envName,
    permissions: S.perms.map(function (p) { return { id: p.id, name: p.name, description: p.description }; }),
    roles: S.roles.map(function (r) {
      var ids = readable(r) ? r.permissions.map(function (p) { return p.id; }) : [];
      var o = { id: r.id, name: r.name, permissionIds: ids, permissions: ids.map(function (id) { return nameOf[id] || String(id); }) };
      if (!readable(r)) o.permissionsUnknown = true;
      return o;
    })
  };
}
function downloadBackup() {
  if (!S.perms) return;
  var blob = new Blob([JSON.stringify(backupData(), null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.setAttribute('download', 'permissions-backup-' + String(S.envId) + '-' + new Date().toISOString().slice(0, 10) + '.json');
  shadow.appendChild(a);
  a.click();
  shadow.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
}

// ---------- what would happen, item by item (nothing is written here) ----------
function pendingList() {
  var out = { create: [], grant: [], revoke: [] };
  Object.keys(S.create).forEach(function (ln) { out.create.push({ name: S.create[ln].name, description: S.create[ln].description || '' }); });
  Object.keys(S.grant).forEach(function (k) { out.grant.push({ permission: S.grant[k].name, role: S.grant[k].role, roleId: S.grant[k].roleId }); });
  Object.keys(S.revoke).forEach(function (k) { out.revoke.push({ permission: S.revoke[k].name, role: S.revoke[k].role, roleId: S.revoke[k].roleId }); });
  return out;
}
function buildPlan(list, perms, roles) {
  var items = [], willCreate = {}, seen = {};
  list.create.forEach(function (c) {
    var it = { kind: 'create', permission: c.name, description: c.description, status: 'create', note: '' };
    if (findByName(perms, c.name) || willCreate[lower(c.name)]) { it.status = 'exists'; it.note = 'already exists'; }
    else willCreate[lower(c.name)] = true;
    items.push(it);
  });
  function resolve(name) {
    var p = findByName(perms, name);
    return p ? { exists: true, perm: p } : (willCreate[lower(name)] ? { exists: false, perm: null } : null);
  }
  list.grant.forEach(function (g) {
    var it = { kind: 'grant', permission: g.permission, role: g.role, roleId: g.roleId, status: 'grant', note: '' };
    var role = findRole(roles, g), pr = resolve(g.permission), key = 'grant|' + lower(g.permission) + '|' + (role ? role.id : lower(g.role));
    if (!role) { it.status = 'error'; it.note = 'unknown role'; }
    else if (!readable(role)) { it.status = 'error'; it.note = "could not read this role's permissions"; }
    else if (!pr) { it.status = 'error'; it.note = 'unknown permission'; }
    else if (seen[key] || (pr.exists && hasPerm(role, pr.perm.id))) { it.status = 'noop'; it.note = 'nothing to do'; }
    else seen[key] = true;
    items.push(it);
  });
  list.revoke.forEach(function (g) {
    var it = { kind: 'revoke', permission: g.permission, role: g.role, roleId: g.roleId, status: 'revoke', note: '' };
    var role = findRole(roles, g), pr = resolve(g.permission), key = 'revoke|' + lower(g.permission) + '|' + (role ? role.id : lower(g.role));
    if (isProtected(g.permission)) { it.status = 'protected'; it.note = 'protected, skipped'; }
    else if (!role) { it.status = 'error'; it.note = 'unknown role'; }
    else if (!readable(role)) { it.status = 'error'; it.note = "could not read this role's permissions"; }
    else if (!pr) { it.status = 'error'; it.note = 'unknown permission'; }
    else if (seen[key] || !pr.exists || !hasPerm(role, pr.perm.id)) { it.status = 'noop'; it.note = 'nothing to do'; }
    else seen[key] = true;
    items.push(it);
  });
  return items;
}
function todoCount(items) {
  return items.filter(function (it) { return it.status === 'create' || it.status === 'grant' || it.status === 'revoke'; }).length;
}
function itemLabel(it) {
  if (it.kind === 'create') return 'Create permission ' + it.permission;
  if (it.kind === 'grant') return 'Grant ' + it.permission + ' to ' + it.role;
  return 'Remove ' + it.permission + ' from ' + it.role;
}

// ---------- the dialog: review, apply, result ----------
var ICON = { create: '+', grant: '+', revoke: '−', exists: '=', noop: '=', protected: '⛔', error: '✗', ok: '✓', failed: '✗', unverified: '?' };
var CAT_STATUS = { done: 'ok', already: 'noop', skipped: 'protected', unverified: 'unverified', failed: 'failed' };
var CAT_ICON = { done: '✓', already: '✓', skipped: '⛔', unverified: '?', failed: '✗' };
function summaryText(sm) {
  return sm.done + ' done, ' + sm.already + ' already in place, ' + sm.skipped + ' skipped, ' + sm.failed + ' failed' + (sm.unverified ? ' (' + sm.unverified + ' not verified)' : '');
}
function listBox(rows) {
  var box = h('div', { cls: 'list', attrs: bm('list') });
  rows.forEach(function (r) {
    box.appendChild(h('div', { cls: 'lrow ' + r[0], attrs: bm('row', { 'data-status': r[0] }) }, [
      h('span', { text: r[3] || ICON[r[0]] || '', cls: 'ic' }), h('span', { text: r[1], cls: 'lt' }), h('span', { text: r[2] || '', cls: 'ln' })]));
  });
  return box;
}
function setInert(on) {
  [el.head, el.tools, el.gridbox, el.bar].forEach(function (n) { if (on) n.setAttribute('inert', ''); else n.removeAttribute('inert'); });
}
function closeDlg() {
  if (locked()) return;
  S.dlg = null;
  setInert(false);
  if (el.layer && el.layer.parentNode) el.layer.parentNode.removeChild(el.layer);
  el.layer = null;
}
function hasRemovals(items) { return items.some(function (it) { return it.status === 'revoke'; }); }
function confirmEnabled() {
  var d = S.dlg;
  return !!d && !d.refused && todoCount(d.items) > 0 && !locked() && (!hasRemovals(d.items) || d.typed === 'REMOVE');
}
function updateConfirm() {
  var b = el.layer && el.layer.querySelector('[data-bm="confirm"]');
  if (b) b.disabled = !confirmEnabled();
}
function renderDlg() {
  var d = S.dlg;
  if (!d) return;
  if (!el.layer) { el.layer = h('div', { cls: 'layer', attrs: bm('layer') }); root.appendChild(el.layer); }
  setInert(true);
  clear(el.layer);
  var head = h('div', { cls: 'dlghead', attrs: bm('dialog-title') }), body = h('div', { cls: 'dlgbody' }), foot = h('div', { cls: 'dlgfoot' });
  if (d.stage === 'close') {
    head.textContent = 'Close Permission Manager?';
    body.appendChild(h('div', { cls: 'sum', attrs: bm('close-confirm'), text: plural(counts().total, 'change') + ' not applied will be lost.' }));
    foot.appendChild(btn('Keep working', 'cancel', 'dlg-cancel'));
    foot.appendChild(btn('Close and discard', 'close-discard', 'dlg-closeforce', 'danger'));
  } else if (d.stage === 'review') {
    head.textContent = 'Review the changes';
    var n = todoCount(d.items);
    body.appendChild(h('div', { cls: 'sum', attrs: bm('summary'), text: n ? plural(n, 'change') + ' will be made. Nothing has been changed yet.' : 'There is nothing to do.' }));
    body.appendChild(listBox(d.items.map(function (it) { return [it.status, itemLabel(it), it.note]; })));
    if (hasRemovals(d.items)) {
      var inp = h('input', { attrs: bm('remove-input', { type: 'text', autocomplete: 'off', 'aria-label': 'Type REMOVE to confirm the removals' }) });
      inp.value = d.typed || '';
      inp.addEventListener('input', function () { d.typed = inp.value; updateConfirm(); });
      body.appendChild(h('div', { cls: 'warnbox', attrs: bm('remove-warning') }, [
        h('div', { text: 'This list removes permissions from roles. Type REMOVE to enable Confirm.' }), h('div', {}, [inp])]));
    }
    if (d.message) body.appendChild(h('div', { cls: 'dmsg bad', text: d.message, attrs: bm('dialog-message') }));
    foot.appendChild(btn('Cancel', 'cancel', 'dlg-cancel'));
    foot.appendChild(btn('Confirm', 'confirm', 'dlg-confirm', 'primary', !confirmEnabled()));
  } else if (d.stage === 'apply') {
    head.textContent = 'Applying';
    body.appendChild(h('div', { text: 'Applying. Please wait…', cls: 'sum' }));
    body.appendChild(h('div', { cls: 'progress', attrs: bm('progress'), text: d.lines.join('\n') }));
  } else {
    head.textContent = 'Result';
    var sm = d.summary;
    body.appendChild(h('div', { cls: 'sum big' + (sm.failed ? ' bad' : ''), attrs: bm('summary'), text: summaryText(sm) }));
    body.appendChild(listBox(d.results.map(function (r) { return [CAT_STATUS[r.cat], r.label, r.message, CAT_ICON[r.cat]]; })));
    body.appendChild(h('div', { cls: 'dmsg', text: 'Users see changes at their next sign-in.', attrs: bm('signin-note') }));
    if (d.message) body.appendChild(h('div', { cls: 'dmsg' + (d.messageBad ? ' bad' : ''), text: d.message, attrs: bm('dialog-message') }));
    if (d.fallbackText) { var ta = h('textarea', { attrs: bm('result-text', { rows: '8', readonly: 'readonly' }) }); ta.value = d.fallbackText; body.appendChild(ta); }
    foot.appendChild(btn('Copy result', 'copy-result', 'copy-result'));
    foot.appendChild(btn('Close', 'dlg-close', 'dlg-close', 'primary'));
  }
  var dlgEl = h('div', { cls: 'dlg', attrs: bm('dialog', { tabindex: '-1' }) }, [head, body, foot]);
  el.layer.appendChild(dlgEl);
  var focusTo = d.stage === 'apply' ? dlgEl : (el.layer.querySelector('[data-bm="remove-input"]') || el.layer.querySelector('button:not(:disabled)'));
  if (focusTo) { try { focusTo.focus(); } catch (e) { /* not focusable */ } }
}
ACTIONS['dlg-cancel'] = function () { closeDlg(); };
ACTIONS['dlg-close'] = function () { closeDlg(); };
ACTIONS['dlg-confirm'] = function () { confirmApply(); };
ACTIONS['copy-result'] = function () { copyResult(); };
ACTIONS['dlg-closeforce'] = function () { S.dlg = null; closeOverlay(true); };

function resultJson() {
  var d = S.dlg, sm = d.summary;
  return JSON.stringify({
    kind: 'permission-manager-result', version: 1, toolVersion: VERSION, environmentId: S.envId, environmentName: S.envName, environmentNameField: S.envField, environmentLabel: envLabel(),
    finishedAt: new Date().toISOString(),
    done: sm.done, already: sm.already, skipped: sm.skipped, failed: sm.failed, unverified: sm.unverified,
    roles: d.roleChecks || [],
    items: d.results.map(function (r) { return { kind: r.kind, permission: r.permission, role: r.role, result: r.cat, message: r.message }; })
  }, null, 2);
}
async function copyResult() {
  var d = S.dlg, text = resultJson();
  try { await navigator.clipboard.writeText(text); d.message = 'Result copied.'; d.messageBad = false; d.fallbackText = ''; }
  catch (e) { d.message = 'Could not copy: select the text below and press Ctrl+C.'; d.messageBad = true; d.fallbackText = text; }
  renderDlg();
  var ta = el.layer && el.layer.querySelector('[data-bm="result-text"]');
  if (ta) { ta.focus(); ta.select(); }
}

// ---------- review: a fresh read and the preview ----------
async function openReview() {
  if (locked() || S.dlg || !S.perms || !counts().total) return;
  var now = readEnv();
  if (now.kind !== 'ok' || String(now.id) !== String(S.envId)) { note(MSG_ENV_CHANGED, true); return; }
  var pl = pendingList();
  var stuck = pl.grant.concat(pl.revoke).filter(function (x) { return S.timedOut[String(x.roleId)]; })[0];
  if (stuck) { note(stuck.role + ' had a save that timed out: Reload first', true); return; }
  setWorking(true);
  note('Reading the permissions and roles…');
  var fresh;
  try { fresh = await readAll(); }
  catch (e) { setWorking(false); note('Could not read Control Center: ' + errText(e), true); return; }
  S.previewCounts = {};
  fresh.roles.forEach(function (r) { if (readable(r)) S.previewCounts[String(r.id)] = r.permissions.length; });
  S.dlg = { stage: 'review', envId: S.envId, items: buildPlan(pendingList(), fresh.perms, fresh.roles), typed: '', message: '', refused: false, lines: [] };
  note('');
  setWorking(false);
  renderDlg();
}

// ---------- apply ----------
async function confirmApply() {
  var d = S.dlg;
  if (!d || d.stage !== 'review' || !confirmEnabled()) return;
  // the environment may have been switched since this overlay opened: refuse before anything is written
  var cur = readEnv();
  if (cur.kind !== 'ok' || String(cur.id) !== String(S.envId) || String(d.envId) !== String(S.envId)) {
    d.refused = true; d.message = MSG_ENV_CHANGED; renderDlg();
    return;
  }
  setBusy(true); d.stage = 'apply'; d.lines = []; renderDlg();
  function progress(line) {
    d.lines.push(line);
    var p = el.layer && el.layer.querySelector('[data-bm="progress"]');
    if (p) p.textContent = d.lines.join('\n');
  }
  var results = [], items = d.items, created = {}, byRole = {}, order = [], verified = null;
  function add(it, cat, message) {
    it.done = true;
    results.push({ kind: it.kind, permission: it.permission, role: it.role, label: itemLabel(it), cat: cat, message: message });
  }
  try {
    // 1. creates, one at a time. An error that mentions UNIQUE KEY means the permission already exists.
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.kind !== 'create' || it.status !== 'create') continue;
      progress('Creating permission ' + it.permission + '…');
      try {
        var made = await api('POST', '/api/inriver/permission', { name: it.permission, description: it.description || '' });
        created[lower(it.permission)] = { ok: true, id: made && made.id };
      } catch (e) {
        if (/UNIQUE KEY/i.test(errText(e))) created[lower(it.permission)] = { ok: true, exists: true };
        else created[lower(it.permission)] = { ok: false, message: errText(e) };
      }
    }
    // 2. read again: the new ids, and the role lists as they are now (never a stale copy)
    progress('Reading the permissions and roles…');
    var fresh = await readAll();
    var perms = fresh.perms;
    var roles = fresh.roles;

    // 3. one save per changed role, with its full permission list
    items.forEach(function (it) {
      if (it.status !== 'grant' && it.status !== 'revoke') return;
      var role = findRole(roles, it);
      if (!role) { add(it, 'failed', 'unknown role'); return; }
      if (!readable(role)) { add(it, 'failed', "could not read this role's permissions"); return; }
      var perm = findByName(perms, it.permission);
      if (!perm) { add(it, 'failed', (created[lower(it.permission)] && created[lower(it.permission)].message) || 'the permission does not exist'); return; }
      if (it.status === 'revoke' && isProtected(perm.name)) { add(it, 'skipped', 'protected, skipped'); return; }
      var k = String(role.id);
      if (!byRole[k]) {
        order.push(k);
        byRole[k] = { role: role, items: [], perms: {}, order: [], before: [] };
        role.permissions.forEach(function (p) { byRole[k].perms[String(p.id)] = p; byRole[k].order.push(String(p.id)); byRole[k].before.push(String(p.id)); });
      }
      byRole[k].items.push({ it: it, perm: perm });
    });
    for (var r = 0; r < order.length; r++) {
      var grp = byRole[order[r]];
      // a role that had permissions at review and has none now is not trusted: never save it
      var seenCount = S.previewCounts[order[r]];
      if (seenCount > 0 && grp.before.length === 0) {
        grp.items.forEach(function (x) { add(x.it, 'failed', "the role's permissions look empty now (it had " + seenCount + ' at review): not saving'); });
        grp.skip = true; continue;
      }
      grp.items.forEach(function (x) {
        var pid = String(x.perm.id), present = !!grp.perms[pid];
        x.it.already = x.it.status === 'grant' ? present : !present;
        if (x.it.status === 'grant') { if (!present) { grp.perms[pid] = { id: x.perm.id, name: x.perm.name, description: x.perm.description }; grp.order.push(pid); } }
        else { delete grp.perms[pid]; }
      });
      var finalIds = grp.order.filter(function (pid) { return grp.perms[pid]; });
      if (!finalIds.length) { grp.items.forEach(function (x) { add(x.it, 'failed', 'refusing to save a role with no permissions'); }); grp.skip = true; continue; }
      // nothing to change: it was already done when Confirm was pressed
      if (sameIds(finalIds, grp.before)) { grp.noPut = true; continue; }
      grp.finalIds = finalIds;
      grp.sent = true;   // from here on the server may hold this list, whatever the answer is
      progress('Saving role ' + grp.role.name + '…');
      var plist = finalIds.map(function (pid) { var p = grp.perms[pid]; return { id: p.id, name: p.name, description: p.description }; });
      try {
        // the role as read, with every field it has, and the new list
        await api('PUT', '/api/inriver/role', Object.assign({}, grp.role, { permissions: plist }));
        grp.saved = true;
      } catch (e) {
        grp.error = errText(e);
        if (e && e.timedOut) {
          grp.timedOut = true;
          S.timedOut[String(grp.role.id)] = { at: Date.now(), sent: finalIds.slice(), name: grp.role.name };
        }
      }
    }

    // 4. verify every item against a final read: ok only if the server now matches
    progress('Checking the result…');
    var fin = await readAll();
    var perms2 = fin.perms;
    var roles2 = fin.roles;
    verified = { perms: perms2, roles: roles2 };
    // every role a PUT was sent for (saved, refused, or timed out): the server's whole list is the sent list (it saved, perhaps late),
    // the list from before (it did not), or something else (lost and extra are named)
    d.roleChecks = [];
    order.forEach(function (k) {
      var g = byRole[k];
      if (!g.sent) return;
      var r2 = roles2.filter(function (x) { return String(x.id) === k; })[0];
      if (!r2 || !readable(r2)) return;   // its items report "not found when checking"
      var nowIds = r2.permissions.map(function (p) { return String(p.id); }), want = g.finalIds;
      var nameOf = function (id) {
        var p = perms2.filter(function (x) { return String(x.id) === id; })[0] || g.perms[id] || null;
        return p ? p.name : id;
      };
      var lost = want.filter(function (id) { return nowIds.indexOf(id) === -1; }).map(nameOf);
      var extra = nowIds.filter(function (id) { return want.indexOf(id) === -1; }).map(nameOf);
      d.roleChecks.push({ role: g.role.name, roleId: g.role.id, lost: lost, extra: extra });
      if (!lost.length && !extra.length) { g.landed = true; delete S.timedOut[k]; return; }
      if (g.timedOut) { g.unverified = MSG_TIMED_OUT; return; }
      if (g.error && sameIds(nowIds, g.before)) return;   // a plain refusal: its items show the error
      g.mismatch = "the server's list differs from what was saved: " + [lost.length ? 'lost ' + lost.join(', ') : '', extra.length ? 'extra ' + extra.join(', ') : ''].filter(Boolean).join('; ');
    });
    items.forEach(function (it) {
      if (it.done) return;
      if (it.status === 'protected') { add(it, 'skipped', it.note); return; }
      if (it.status === 'error') { add(it, 'failed', it.note); return; }
      if (it.kind === 'create') {
        var c = created[lower(it.permission)] || {};
        var p2 = it.status === 'exists' ? findByName(perms2, it.permission) : perms2.filter(function (p) { return p.name === it.permission; })[0];
        if (!p2) add(it, 'failed', c.message || (it.status === 'exists' ? 'no longer exists' : 'not found after creating it'));
        else if (it.status === 'exists' || c.exists) add(it, 'already', it.status === 'exists' ? it.note : 'already existed');
        else add(it, 'done', 'created');
        return;
      }
      var role2 = findRole(roles2, it), perm2 = findByName(perms2, it.permission);
      if (!role2 || !perm2 || !readable(role2)) { add(it, 'failed', 'not found when checking'); return; }
      var has = hasPerm(role2, perm2.id), rg = byRole[String(role2.id)];
      if (rg && rg.mismatch) { add(it, 'failed', rg.mismatch); return; }
      if (rg && rg.unverified) { add(it, 'unverified', rg.unverified); return; }
      var was = it.status === 'noop' || it.already;
      if (it.kind === 'grant') {
        if (has) add(it, was ? 'already' : 'done', was ? 'already in place' : 'granted');
        else add(it, 'failed', (rg && rg.error) || 'saved, but the server does not show it');
      } else {
        if (!has) add(it, was ? 'already' : 'done', was ? 'already in place' : 'removed');
        else add(it, 'failed', (rg && rg.error) || 'saved, but the server still shows it');
      }
    });
  } catch (e) {
    // a read failed: report what was really done, and what was never attempted
    var why = errText(e);
    items.forEach(function (it) {
      if (it.done) return;
      if (it.status === 'protected') { add(it, 'skipped', it.note); return; }
      if (it.status === 'noop' || it.status === 'exists') { add(it, 'already', it.note); return; }
      if (it.status === 'error') { add(it, 'failed', it.note); return; }
      if (it.kind === 'create') {
        var c2 = created[lower(it.permission)];
        if (!c2) add(it, 'failed', 'not started: ' + why);
        else if (c2.ok) add(it, 'unverified', 'saved, not verified: click Reload');
        else add(it, 'failed', c2.message);
        return;
      }
      var rid = null;
      Object.keys(byRole).forEach(function (k) { byRole[k].items.forEach(function (x) { if (x.it === it) rid = k; }); });
      var g2 = rid ? byRole[rid] : null;
      if (g2 && g2.sent && g2.timedOut) add(it, 'unverified', MSG_TIMED_OUT);
      else if (g2 && g2.saved) add(it, 'unverified', 'saved, not verified: click Reload');
      else if (g2 && g2.noPut) add(it, 'unverified', 'already in place at review, not verified: click Reload');
      else if (g2 && g2.error) add(it, 'failed', g2.error);
      else add(it, 'failed', 'not started: ' + why);
    });
  }
  var count = function (cat) { return results.filter(function (x) { return x.cat === cat; }).length; };
  d.results = results;
  d.summary = { done: count('done'), already: count('already'), skipped: count('skipped'), failed: count('failed'), unverified: count('unverified') };
  d.stage = 'done'; d.message = ''; d.fallbackText = '';
  // the grid follows what the server now shows; pending items that are done leave the list, failed ones stay
  if (verified) setState(verified.perms, verified.roles);
  setBusy(false);
  renderDlg();
  renderGrid();
}

// ---------- close, keyboard, start ----------
function onKey(e) {
  if (e.key !== 'Escape' || locked()) return;
  if (S.dlg) closeDlg(); else closeOverlay();
}
function onUnload(e) {
  if (!S.busy) return;   // an apply is running: leaving the page would cut it off half way
  e.preventDefault();
  e.returnValue = '';
}
function closeOverlay(force) {
  if (locked()) return;
  if (!force && counts().total > 0 && !S.dlg) { S.dlg = { stage: 'close', items: [] }; renderDlg(); return; }   // unsaved changes: ask first, inside the overlay
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('beforeunload', onUnload);
  if (host.parentNode) host.parentNode.removeChild(host);
}
document.addEventListener('keydown', onKey, true);
window.addEventListener('beforeunload', onUnload);
document.body.appendChild(host);
renderAll();
// test hook: inert unless a test page defines it
if (typeof window.__ipmExpose === 'function') window.__ipmExpose({ S: S, host: host, version: VERSION, confirmApply: confirmApply, setTimeoutMs: function (ms) { API_TIMEOUT = ms; } });
load();
})();
