// Mock Control Center for Permission Manager. Test only.
//
// Switches (URL query):
//   ?noenv        no window.inRiverGlobal at all (not a Control Center page)
//   ?picker       inRiverGlobal exists but has no currentEnvironment (the customer picker page)
//   ?envunknown   currentEnvironment.environmentId is -1
//   ?envdisplay   the name is only in displayName (no fullname);  ?envsafename: no name field, only customerSafename/environmentSafename;  ?noenvname: nothing at all (the host is shown)
//   ?noperms      the role Editor comes back without a permissions field in every read;  ?nullperms: permissions is null
//   ?freshnoperms from the third role read on (the fresh read of an apply) Editor has no permissions field;  ?freshempty: an empty list
//   ?readfail     the first permission read (the one at start-up) answers 500
//   ?reviewfail   the second role read (the review read) answers 500
//   ?freshfail    the third role read (the fresh read of an apply) answers 500;  ?verifyfail: the fourth (the verify read) answers 500
//   ?slowput      PUT /api/inriver/role takes 400 ms
//   ?badenv       the page's environment id is 7, which the mock Control Center does not serve ("blank Customer Environment")
//   ?putfail      PUT /api/inriver/role answers 500 { error: { message: "Role is locked" } } for the role Editor
//   ?silentput    PUT /api/inriver/role answers 200 but changes nothing (the verify step must catch it)
//   ?race         the permission Race_Perm appears on the server only after the first POST for it, which answers 400 "UNIQUE KEY"
//   ?postfail     POST /api/inriver/permission answers 400 for a name that starts with Bad
//   ?xss          a permission and a role whose names are HTML
//   ?dropother    PUT /api/inriver/role applies the list but silently drops EditTableView from the role Editor
//   ?htmlok       GET /api/inriver/permission answers 200 with an HTML page (a signed-out session);  ?notlist: 200 with a JSON object, not a list
//   ?hangput      PUT /api/inriver/role for Editor applies the list and answers (500) only after 1.5 s
//   ?putapply500  PUT /api/inriver/role applies the list (EditTableView dropped from Editor) and then answers 500
//   ?putplain     PUT /api/inriver/role applies the list and answers 200 with the plain text OK (not JSON);  ?putplainnoop: the same answer but nothing is applied
//   ?upperview    the environment also has a permission named VIEW (id 12), held by the role Reader
//   ?synddup      the environment also has Syndicate (id 13) and a custom syndicate (id 14), both held by Administrator
//   ?fullstored   the remembered Full screen choice is on when the page loads;  ?nostorage: localStorage throws
//   ?nosheet      CSSStyleSheet.prototype.replaceSync throws (so the app must fall back to a <style> element)
// Role reads are counted: 1 start-up, 2 review, 3 fresh read of the apply, 4 verify read. (A Reload adds one.)
// Hooks: __ccSetRolePerms(roleId, [permissionIds]) changes a role behind the app's back; __ccAddPerm(name), __ccDelPerm(name), __ccRemoveRole(id);
// __setEnv(id) changes the page's environment id (as a switch without a reload would); __cc.calls lists every call { method, path, env, body };
// __ccState() is what the server holds; __ipm is the app's internal state (from the __ipmExpose hook).
(function () {
  var H = window.__harness;
  H.delay = 5;
  var ENV = 42;
  var xss = H.flag('xss');
  window.__cc = { calls: [] };

  // the cases share an origin, so the remembered Full screen choice is reset on every page load, unless a case asks for one
  try { localStorage.removeItem('inriver-permission-manager.fullscreen'); if (H.flag('fullstored')) localStorage.setItem('inriver-permission-manager.fullscreen', '1'); } catch (e) { /* no storage */ }
  if (H.flag('nostorage')) { Storage.prototype.getItem = function () { throw new Error('storage is blocked'); }; Storage.prototype.setItem = function () { throw new Error('storage is blocked'); }; }

  if (H.flag('nosheet')) CSSStyleSheet.prototype.replaceSync = function () { throw new Error('constructable stylesheets are not available'); };
  window.__ipmExpose = function (o) { window.__ipm = o; };

  if (!H.flag('noenv')) {
    var global = { customerEnvironment: { customerSafename: null, environmentSafename: null } };
    if (!H.flag('picker')) {
      var cur = {
        customerId: 5, environmentId: H.flag('envunknown') ? -1 : (H.flag('badenv') ? 7 : ENV),
        environmentType: 'SEDEMO', safename: 'demo', entityModel: {}
      };
      if (H.flag('envdisplay')) cur.displayName = 'Demo Display';
      else if (!H.flag('envsafename') && !H.flag('noenvname')) cur.fullname = 'Demo Environment';
      global.customerEnvironment.currentEnvironment = cur;
      if (!H.flag('noenvname') && !H.flag('envdisplay')) { global.customerEnvironment.customerSafename = 'democustomer'; global.customerEnvironment.environmentSafename = 'demo-env'; }
    }
    window.inRiverGlobal = global;
  }
  window.__setEnv = function (id) { window.inRiverGlobal.customerEnvironment.currentEnvironment.environmentId = id; };

  var PERMS = [
    { id: 1, name: 'View', description: 'login' },
    { id: 2, name: 'ManageExtensions', description: 'ext' },
    { id: 3, name: 'EditTableView', description: 'edit' },
    { id: 4, name: 'ContentStore', description: 'store' },
    { id: 5, name: 'InspireAdmin', description: 'inspire' },
    { id: 6, name: 'AddComments', description: 'comments' },
    { id: 7, name: 'AddFile', description: 'files' },
    { id: 8, name: 'addfile', description: 'differs only by case' },
    { id: 9, name: 'inspireuser', description: 'matches InspireUser case-insensitively' },
    { id: 10, name: 'Custom_One', description: 'a custom permission' }
  ];
  if (H.flag('synddup')) { PERMS.push({ id: 13, name: 'Syndicate', description: 'catalogue' }, { id: 14, name: 'syndicate', description: 'differs only by case' }); }
  if (xss) PERMS.push({ id: 11, name: 'Hostile<img src=x onerror=alert(1)>', description: 'd<b>x</b>' });
  function P(id) { return PERMS.filter(function (p) { return p.id === id; })[0]; }
  function copy(p) { return { id: p.id, name: p.name, description: p.description }; }
  var ROLES = [
    { id: 1, name: 'Administrator', description: 'all', permissions: [1, 2, 3, 4, 5, 6, 7] },
    { id: 2, name: 'Editor', description: 'edit', permissions: [1, 3], extra: { keep: 'me' } },
    { id: 3, name: 'Reader', description: 'read', permissions: [1, 3, 6] },
    { id: 4, name: 'Tiny', description: 'one permission', permissions: [5] },
    { id: 6, name: 'Analyst', description: 'sorts second', permissions: [1] }
  ];
  if (H.flag('synddup')) ROLES[0].permissions.push(13, 14);
  if (H.flag('upperview')) { PERMS.push({ id: 12, name: 'VIEW', description: 'upper case copy' }); ROLES[2].permissions.push(12); }
  if (xss) ROLES.push({ id: 5, name: 'Role<img src=x onerror=alert(1)>', description: 'd', permissions: [1] });
  var raceVisible = false;

  function ccFail(status, message) {
    return Promise.resolve(new Response(JSON.stringify({ error: { message: message } }), { status: status, headers: { 'Content-Type': 'application/json' } }));
  }
  function guard(req) {
    var env = req.header('inRiverEnvironmentId');
    window.__cc.calls.push({ method: req.method, path: req.path, env: env, body: req.body });
    if (String(env) !== String(ENV)) return ccFail(400, 'blank Customer Environment');
    return null;
  }
  function roleOut(r) {
    var o = { id: r.id, name: r.name, description: r.description, permissions: r.permissions.map(function (id) { return copy(P(id)); }) };
    if (r.extra) o.extra = r.extra;   // a field the app does not know: a save must keep it
    return o;
  }
  var roleReads = 0, permReads = 0;
  window.__ccSetRolePerms = function (id, ids) { ROLES.filter(function (r) { return r.id === id; })[0].permissions = ids.slice(); };
  window.__ccAddPerm = function (name) { PERMS.push({ id: 200 + PERMS.length, name: name, description: 'added by someone else' }); };
  window.__ccDelPerm = function (name) {
    var p = PERMS.filter(function (x) { return x.name === name; })[0];
    PERMS.splice(PERMS.indexOf(p), 1);
    ROLES.forEach(function (r) { r.permissions = r.permissions.filter(function (id) { return id !== p.id; }); });
  };
  window.__ccRenamePerm = function (id, name) { P(id).name = name; };
  window.__ccRemoveRole = function (id) { ROLES = ROLES.filter(function (r) { return r.id !== id; }); };
  window.__ccAddRole = function (id, name, ids) { ROLES.push({ id: id, name: name, description: 'added by someone else', permissions: ids.slice() }); };

  H.route('GET', /^\/api\/inriver\/permission$/, function (req) {
    var g = guard(req); if (g) return g;
    permReads++;
    if (H.flag('readfail') && permReads === 1) return ccFail(500, 'Control Center is busy');
    if (H.flag('htmlok')) return Promise.resolve(new Response('<html><body>Please sign in</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    if (H.flag('notlist')) return { status: 'signed out' };
    return PERMS.filter(function (p) { return p.name !== 'Race_Perm' || raceVisible; }).map(copy);
  });
  H.route('GET', /^\/api\/inriver\/role$/, function (req) {
    var g = guard(req); if (g) return g;
    roleReads++;
    if (H.flag('reviewfail') && roleReads === 2) return ccFail(500, 'Control Center is busy');
    if (H.flag('freshfail') && roleReads === 3) return ccFail(500, 'Control Center is busy');
    if (H.flag('verifyfail') && roleReads === 4) return ccFail(500, 'Control Center is busy');
    return ROLES.map(function (r) {
      var o = roleOut(r);
      if (r.name === 'Editor') {
        if (H.flag('noperms')) delete o.permissions;
        if (H.flag('nullperms')) o.permissions = null;
        if (H.flag('freshnoperms') && roleReads >= 3) delete o.permissions;
        if (H.flag('freshempty') && roleReads >= 3) o.permissions = [];
      }
      return o;
    });
  });
  H.route('POST', /^\/api\/inriver\/permission$/, function (req) {
    var g = guard(req); if (g) return g;
    var b = req.body || {};
    if (H.flag('postfail') && /^Bad/.test(b.name)) return ccFail(400, 'Control Center refuses this name');
    if (H.flag('race') && b.name === 'Race_Perm' && !raceVisible) {
      raceVisible = true;
      PERMS.push({ id: 90, name: 'Race_Perm', description: 'created by someone else' });
      return ccFail(400, 'Violation of UNIQUE KEY constraint');
    }
    if (PERMS.some(function (p) { return p.name.toLowerCase() === String(b.name).toLowerCase(); })) return ccFail(400, 'Violation of UNIQUE KEY constraint');
    var np = { id: 100 + PERMS.length, name: b.name, description: b.description || '' };
    PERMS.push(np);
    return copy(np);
  });
  H.route('PUT', /^\/api\/inriver\/role$/, function (req) {
    var g = guard(req); if (g) return g;
    var b = req.body || {};
    var r = ROLES.filter(function (x) { return x.id === b.id; })[0];
    if (!r) return ccFail(404, 'Role not found');
    if (H.flag('putfail') && r.name === 'Editor') return ccFail(500, 'Role is locked');
    if (H.flag('hangput') && r.name === 'Editor') return new Promise(function (res) { setTimeout(function () { r.permissions = (b.permissions || []).map(function (p) { return p.id; }); res(new Response(JSON.stringify({ error: { message: 'too late' } }), { status: 500, headers: { 'Content-Type': 'application/json' } })); }, 1500); });
    window.__cc.lastPut = b;
    if (H.flag('putapply500') && r.name === 'Editor') {
      r.permissions = (b.permissions || []).map(function (p) { return p.id; }).filter(function (id) { return id !== 3; });
      return ccFail(500, 'Gateway error');
    }
    if (H.flag('putplainnoop')) return Promise.resolve(new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    if (H.flag('putplain')) {
      r.permissions = (b.permissions || []).map(function (p) { return p.id; });
      return Promise.resolve(new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    }
    if (!H.flag('silentput')) {
      r.permissions = (b.permissions || []).map(function (p) { return p.id; });
      if (b.extra) r.extra = b.extra;
      if (H.flag('dropother') && r.name === 'Editor') r.permissions = r.permissions.filter(function (id) { return id !== 3; });
    }
    if (H.flag('slowput')) return new Promise(function (res) { setTimeout(function () { res(roleOut(r)); }, 400); });
    return roleOut(r);
  });
  // Nothing may ever be removed: such a request is recorded (the cases check for it) and answered with an error.
  H.route(String.fromCharCode(68, 69, 76, 69, 84, 69), /^\/api\/inriver\//, function (req) { guard(req); return H.fail(405, 'the app must never delete'); });
  window.__ccState = function () { return { permissions: PERMS.map(copy), roles: ROLES.map(roleOut) }; };
})();
