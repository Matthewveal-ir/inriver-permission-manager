// inriver template test harness, core. TEST ONLY: never ship this in a template.
// build.py injects this file, then the template's test/mock-data.js, straight after <head>.
// It fakes window.appHelper and routes fetch() calls to handlers that mock-data.js registers.
//
// In mock-data.js:
//   __harness.appHelper({ userName: 'ann@example.com' });         // merge into the default appHelper
//   __harness.route('GET', /\/model\/languages$/, function (req) {   // regex is tested against the URL path
//     return __harness.ok([{ name: 'en', displayName: 'English' }]);
//   });
//   __harness.route('POST', /\/query$/, fn, { host: /^api-/ });      // optional host filter
//   __harness.delay = 120;                                            // ms added to ok() responses
//
// req = { method, url, host, path, query (URLSearchParams), body (parsed JSON or raw), header(name), match (regex result) }
// Handlers return a Response, a Promise of one, or a plain value (sent as 200 JSON).
//
// For the tester, in the console or via javascript_tool:
//   __harness.calls     every call as 'GET /api/...'
//   __harness.requests  every call as { method, path, url, body }
//   __harness.unmocked  inriver calls with no route (each is also a console warning)
//   __harness.errors    uncaught errors and unhandled promise rejections
//
// Scripted test cases live in test/cases.js (see harness/README.md) and run with
//   python harness/run.py <folder>
(function () {
  var realFetch = window.fetch.bind(window);
  var H = window.__harness = {
    routes: [], calls: [], requests: [], unmocked: [], errors: [], delay: 0, pending: 0,
    tests: [], downloads: [], dialogs: [], confirmAnswer: true, promptAnswer: null,
    appHelper: function (o) { window.appHelper = Object.assign(window.appHelper || {}, o || {}); return window.appHelper; },
    route: function (method, pattern, handler, opts) {
      H.routes.push({ method: String(method || '*').toUpperCase(), pattern: pattern, handler: handler, host: (opts || {}).host || null });
    },
    ok: function (body, status) {
      var res = function () { var st = status || 200, nullBody = (st === 204 || st === 205 || st === 304); return new Response(nullBody ? null : (body === undefined ? '' : JSON.stringify(body)), { status: st, headers: { 'Content-Type': 'application/json' } }); };
      return H.delay ? new Promise(function (r) { setTimeout(function () { r(res()); }, H.delay); }) : Promise.resolve(res());
    },
    fail: function (status, msg) {
      return Promise.resolve(new Response(JSON.stringify({ errorMessage: msg || 'mock error' }), { status: status || 500, headers: { 'Content-Type': 'application/json' } }));
    },
    param: function (name) { return new URLSearchParams(location.search).get(name); },
    flag: function (name) { return new URLSearchParams(location.search).has(name); },
    // __harness.test('3', 'Save sends PUT', { query: 'empty' }, async function (t) { ... });
    test: function (id, name, opts, fn) {
      if (typeof opts === 'function') { fn = opts; opts = {}; }
      H.tests.push({ id: String(id), name: String(name), opts: opts || {}, fn: fn });
    }
  };
  window.__calls = H.calls; // older harnesses read window.__calls

  window.appHelper = {
    userName: 'tester@example.com', userDisplayName: 'Test User', modelLanguage: 'en', isAdministrator: true,
    restApiUrl: 'https://api-demo-euw.productmarketingcloud.com/'
  };

  window.addEventListener('error', function (e) { H.errors.push(String(e.message || e)); });
  window.addEventListener('unhandledrejection', function (e) { H.errors.push('Unhandled rejection: ' + String((e.reason && e.reason.message) || e.reason)); });

  function headerGetter(h) {
    return function (name) {
      if (!h) return null;
      if (typeof h.get === 'function') return h.get(name);
      var want = String(name).toLowerCase();
      for (var k in h) if (k.toLowerCase() === want) return h[k];
      return null;
    };
  }
  function looksLikeInriver(u) {
    return /productmarketingcloud\.com$/i.test(u.hostname) || (u.origin === location.origin && /^\/api\//.test(u.pathname));
  }

  window.fetch = function (input, opts) {
    opts = opts || {};
    var raw = typeof input === 'string' ? input : (input && input.url) || String(input);
    var method = String(opts.method || (input && input.method) || 'GET').toUpperCase();
    var u;
    try { u = new URL(raw, location.href); } catch (e) { return realFetch(input, opts); }
    var path = decodeURIComponent(u.pathname);
    var body = opts.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { /* keep raw */ } }
    var req = { method: method, url: u.href, host: u.hostname, path: path, query: u.searchParams, body: body, header: headerGetter(opts.headers), match: null };

    // H.pending counts mocked calls still in flight, so tests can wait for the page to go quiet.
    function track(p) {
      H.pending++;
      var done = function () { H.pending--; };
      p.then(done, done);
      return p;
    }

    for (var i = 0; i < H.routes.length; i++) {
      var r = H.routes[i];
      if (r.method !== '*' && r.method !== method) continue;
      if (r.host && !r.host.test(u.hostname)) continue;
      var m = r.pattern instanceof RegExp ? path.match(r.pattern) : (path === r.pattern ? [path] : null);
      if (!m) continue;
      req.match = m;
      H.calls.push(method + ' ' + path);
      H.requests.push({ method: method, path: path, url: u.href, body: body });
      try {
        var out = r.handler(req);
        if (out instanceof Response) return track(Promise.resolve(out));
        if (out && typeof out.then === 'function') return track(out);
        return track(H.ok(out));
      } catch (err) {
        console.error('[harness] route handler threw for ' + method + ' ' + path, err);
        return H.fail(500, 'harness handler error: ' + err.message);
      }
    }

    if (looksLikeInriver(u)) {
      H.calls.push(method + ' ' + path + ' (UNMOCKED)');
      H.requests.push({ method: method, path: path, url: u.href, body: body, unmocked: true });
      H.unmocked.push(method + ' ' + u.href);
      console.warn('[harness] UNMOCKED ' + method + ' ' + u.href + ': add a route in test/mock-data.js');
      return H.fail(404, 'harness: no route for ' + method + ' ' + path);
    }
    return realFetch(input, opts);
  };

  // ---------------------------------------------------------------------------
  // Scripted test cases. harness/run.py opens run.html, which loads the page in an
  // iframe once with ?__list (to read the case list) and then once per case with
  // ?<case query>&__case=<id>. In case mode the page runs that one case after load
  // and posts the result to the runner.
  // ---------------------------------------------------------------------------
  var qs = new URLSearchParams(location.search);
  var caseId = qs.get('__case');
  var listMode = qs.has('__list');
  if (!caseId && !listMode) return;

  function post(msg) {
    if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*');
  }

  // Dialogs would block a headless run, so case mode answers them and records them.
  window.alert = function (m) { H.dialogs.push({ type: 'alert', message: String(m) }); };
  window.confirm = function (m) { H.dialogs.push({ type: 'confirm', message: String(m) }); return H.confirmAnswer; };
  window.prompt = function (m) { H.dialogs.push({ type: 'prompt', message: String(m) }); return H.promptAnswer; };

  // Record downloads (blob URLs and <a download> clicks) instead of performing them.
  var blobs = {};
  var realCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (obj) { var url = realCreate(obj); blobs[url] = obj; return url; };
  var realClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download')) {
      var href = this.href, blob = blobs[href];
      H.downloads.push({
        name: this.getAttribute('download'), href: href,
        text: function () { return blob ? blob.text() : Promise.resolve(href.indexOf('data:') === 0 ? decodeURIComponent(href.slice(href.indexOf(',') + 1)) : ''); }
      });
      return;
    }
    return realClick.call(this);
  };

  if (listMode) {
    document.addEventListener('DOMContentLoaded', function () {
      post({ __harness: 'list', cases: H.tests.map(function (c) { return { id: c.id, name: c.name, query: c.opts.query || '' }; }) });
    });
    return;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function el(target) {
    if (target && target.nodeType) return target;
    var e = document.querySelector(target);
    if (!e) throw new Error('no element matches ' + target);
    return e;
  }
  function txt(e) { return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function short(s) { s = String(s); return s.length > 160 ? s.slice(0, 160) + '...' : s; }
  function matches(r, method, pattern) {
    return (!method || method === '*' || r.method === String(method).toUpperCase()) &&
      (pattern instanceof RegExp ? pattern.test(r.path) : r.path.indexOf(pattern) !== -1);
  }

  function makeT() {
    var failures = [];
    var t = {
      failures: failures,
      $: function (sel) { return document.querySelector(sel); },
      $$: function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); },
      text: function (sel) { return txt(document.querySelector(sel)); },
      wait: sleep,
      // Wait until no mocked call is in flight and no new call has started for quietMs.
      idle: async function (quietMs) {
        quietMs = quietMs || 250;
        var last = -1, since = Date.now(), deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
          if (H.pending === 0 && H.requests.length === last) { if (Date.now() - since >= quietMs) return; }
          else { last = H.requests.length; since = Date.now(); }
          await sleep(50);
        }
      },
      // Wait for a selector to match a visible element, or for a function to return truthy.
      waitFor: async function (what, timeout) {
        var deadline = Date.now() + (timeout || 8000);
        var check = typeof what === 'function' ? what : function () { var e = document.querySelector(what); return e && e.getClientRects().length > 0; };
        while (Date.now() < deadline) {
          var v; try { v = check(); } catch (e) { v = false; }
          if (v) return v;
          await sleep(50);
        }
        throw new Error('waitFor timed out: ' + (typeof what === 'function' ? (what.name || 'condition') : what));
      },
      click: async function (target) { el(target).click(); await t.idle(); },
      type: async function (target, value) {
        var e = el(target);
        if (e.focus) e.focus();
        if (e.isContentEditable) e.textContent = value; else e.value = value;
        e.dispatchEvent(new Event('input', { bubbles: true }));
        e.dispatchEvent(new Event('change', { bubbles: true }));
        await t.idle();
      },
      select: function (target, value) { return t.type(target, value); },
      check: async function (target, on) {
        var e = el(target);
        if (e.checked !== (on !== false)) e.click();
        await t.idle();
      },
      key: async function (target, key) {
        var e = el(target);
        ['keydown', 'keyup'].forEach(function (type) { e.dispatchEvent(new KeyboardEvent(type, { key: key, bubbles: true })); });
        await t.idle();
      },
      fail: function (msg) { failures.push(String(msg)); },
      expect: function (cond, msg) { if (!cond) failures.push(String(msg || 'expectation failed')); return !!cond; },
      expectText: function (sel, sub) {
        var e = document.querySelector(sel);
        if (!e) return t.fail('expected "' + sub + '" in ' + sel + ', but nothing matches ' + sel);
        if (txt(e).indexOf(sub) === -1) t.fail('expected "' + sub + '" in ' + sel + ', got "' + short(txt(e)) + '"');
      },
      expectNoText: function (sel, sub) {
        var e = document.querySelector(sel);
        if (e && txt(e).indexOf(sub) !== -1) t.fail('did not expect "' + sub + '" in ' + sel);
      },
      expectCount: function (sel, n) {
        var c = document.querySelectorAll(sel).length;
        if (c !== n) t.fail('expected ' + n + ' x ' + sel + ', found ' + c);
      },
      expectVisible: function (sel) {
        var e = document.querySelector(sel);
        if (!e || e.getClientRects().length === 0) t.fail('expected ' + sel + ' to be visible');
      },
      expectHidden: function (sel) {
        var e = document.querySelector(sel);
        if (e && e.getClientRects().length > 0) t.fail('expected ' + sel + ' to be hidden');
      },
      calls: function (method, pattern) { return H.requests.filter(function (r) { return matches(r, method, pattern); }); },
      // Returns the last matching request, so its body can be checked.
      expectCall: function (method, pattern, count) {
        var found = t.calls(method, pattern);
        if (count != null ? found.length !== count : found.length === 0) {
          t.fail('expected ' + (count != null ? count + ' x ' : '') + method + ' ' + pattern + ', saw ' + found.length +
            '. Calls: ' + short(H.calls.slice(-8).join(' | ')));
        }
        return found[found.length - 1] || null;
      },
      expectNoCall: function (method, pattern) {
        var found = t.calls(method, pattern);
        if (found.length) t.fail('expected no ' + method + ' ' + pattern + ', saw ' + found.length);
      },
      download: function () { return H.downloads[H.downloads.length - 1] || null; },
      dialogs: H.dialogs
    };
    return t;
  }

  window.addEventListener('load', function () {
    var c = H.tests.filter(function (x) { return x.id === caseId; })[0];
    var started = Date.now();
    var result = { id: caseId, name: c ? c.name : '?', failures: [] };
    var finish = function () {
      var o = (c && c.opts) || {};
      if (H.errors.length && !o.allowErrors) result.failures.push('page errors: ' + short(H.errors.join(' | ')));
      if (H.unmocked.length && !o.allowUnmocked) result.failures.push('unmocked calls: ' + short(H.unmocked.join(' | ')));
      result.pass = result.failures.length === 0;
      result.errors = H.errors.slice();
      result.unmocked = H.unmocked.slice();
      result.calls = H.calls.slice(-12);
      result.ms = Date.now() - started;
      H.result = result;
      post({ __harness: 'result', result: result });
    };
    if (!c) { result.failures.push('no case with id ' + caseId + ' in test/cases.js'); return finish(); }
    var t = makeT();
    result.failures = t.failures;
    Promise.resolve().then(function () { return c.fn(t); }).then(function () { return t.idle(); }).then(finish, function (err) {
      t.failures.push('stopped: ' + (err && err.message ? err.message : String(err)));
      finish();
    });
  });
})();
