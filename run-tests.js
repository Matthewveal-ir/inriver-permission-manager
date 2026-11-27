// One command for everything that guards Permission Manager (from anywhere):
//   node run-tests.js
// 1. static checks on the source files (the script parses; no innerHTML from data; no delete requests; the loader is exactly the
//    expected one everywhere it appears; the install page, README and bookmark.html carry the same loader)
// 2. every scripted case in test/cases.js, in headless Chrome or Edge (python test/harness/run.py .)
// Exit code 0 only if all of it passes.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const EXPECTED_URL = 'https://cdn.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js';
const LOADER = "javascript:(function(){if(window.__ipmLoading)return;window.__ipmLoading=1;var s=document.createElement('script');" +
  "s.src='" + EXPECTED_URL + "?t='+Date.now();s.onload=function(){window.__ipmLoading=0};s.onerror=function(){window.__ipmLoading=0;" +
  "alert('Permission Manager could not load from cdn.jsdelivr.net')};document.head.appendChild(s)})()";
const DEL = String.fromCharCode(68, 69, 76, 69, 84, 69);

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + 'static: ' + name + (ok ? '' : '  - ' + detail));
  if (!ok) failed++;
}
function unescapeHtml(s) { return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }

const app = read('permission-manager.js');
const loaderSrc = read('loader.js');

// the script parses
try { new vm.Script(app, { filename: 'permission-manager.js' }); check('permission-manager.js parses', true); }
catch (e) { check('permission-manager.js parses', false, e.message); }
try { new vm.Script(loaderSrc, { filename: 'loader.js' }); check('loader.js parses', true); }
catch (e) { check('loader.js parses', false, e.message); }

// no HTML is ever built from data
const htmlSinks = app.match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\.srcdoc|createContextualFragment|DOMParser/g);
check('no innerHTML / outerHTML / insertAdjacentHTML / document.write', !htmlSinks, htmlSinks && htmlSinks.join(', '));
check('no eval or Function constructor', !/\beval\s*\(|new\s+Function\s*\(/.test(app), 'found');
check('no window.confirm / prompt (questions are asked inside the overlay)', !/window\.(confirm|prompt)|[^A-Za-z.]confirm\(|[^A-Za-z.]prompt\(/.test(app), 'found');
const seBlock = app.slice(app.indexOf('var SE_SET = ['), app.indexOf('var STATUS_ORDER'));
const seNames = Array.from(seBlock.matchAll(/\{ n: "([^"]+)"/g)).map((m) => m[1]);
check('SE_SET has 66 unique names, without inRiverMediaSuite, with View and ManageExtensions', seNames.length === 66 && new Set(seNames).size === 66 && seNames.indexOf('inRiverMediaSuite') === -1 && seNames.indexOf('View') !== -1 && seNames.indexOf('ManageExtensions') !== -1, seNames.length + ' names');
check('no inline style attribute set from the script (CSP)', !/setAttribute\(\s*['"]style['"]/.test(app), 'found');

// nothing is ever deleted
check('no ' + DEL + ' request or word in the app', app.indexOf(DEL) === -1, 'the word appears in permission-manager.js');
check('api() is only called with GET, POST and PUT', Array.from(app.matchAll(/api\(\s*'([A-Z]+)'/g)).every((m) => ['GET', 'POST', 'PUT'].indexOf(m[1]) !== -1), 'another method');

// the code sits in the shadow root
check('the overlay is built in a shadow root', /attachShadow\(\{ mode: 'open' \}\)/.test(app) && /adoptedStyleSheets/.test(app) && /createElement\('style'\)/.test(app), 'attachShadow, adoptedStyleSheets or the <style> fallback is missing');
check('the version constant is set', /var VERSION = '\d+\.\d+\.\d+';/.test(app), 'no VERSION');
check('no external hosts in the app', !/https?:\/\/(?!www\.w3\.org|github\.com)/.test(app), (app.match(/https?:\/\/[^\s'"]+/g) || []).join(', '));

// the loader: exactly the expected URL, and the same line everywhere
const code = loaderSrc.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('');
check('loader.js is the expected loader', 'javascript:' + code === LOADER, code.slice(0, 120));
const urls = loaderSrc.match(/https?:\/\/[^\s'")?]+/g) || [];
check('loader.js has exactly one URL, the pinned jsDelivr one', urls.length === 1 && urls[0] === EXPECTED_URL, urls.join(', '));
const index = read('index.html'), readme = read('README.md'), bookmark = read('bookmark.html');
const hrefs = Array.from(index.matchAll(/<a[^>]*\sid="bookmark"[^>]*\shref="([^"]*)"/g)).map((m) => unescapeHtml(m[1]));
check('index.html drag link href is the loader', hrefs.length === 1 && hrefs[0] === LOADER, hrefs[0]);
const bm = bookmark.match(/<A\s+HREF="([^"]*)"/);
check('bookmark.html HREF is the loader exactly', !!bm && unescapeHtml(bm[1]) === LOADER, bm && bm[1].slice(0, 120));
check('index.html copy button reads the drag link (one source of truth)', /getElementById\('bookmark'\)\.getAttribute\('href'\)/.test(index), 'the copy script does not read the link');
check('README.md has the loader in its manual-install block', readme.indexOf(LOADER) !== -1, 'not found');
check('only the expected jsDelivr URL appears in the install files', [index, readme, bookmark].every((s) => (s.match(/cdn\.jsdelivr\.net[^\s'"<]*/g) || []).every((u) => u.indexOf('cdn.jsdelivr.net/gh/Matthewveal-ir/inriver-permission-manager@1/permission-manager.js') === 0 || u === 'cdn.jsdelivr.net' || u === 'cdn.jsdelivr.net,' || u === 'cdn.jsdelivr.net.' || u === 'cdn.jsdelivr.net)')), 'another jsDelivr URL');
check('the icon is not loaded from Cloudinary at runtime', [app, index, loaderSrc].every((s) => !/cloudinary/i.test(s)), 'cloudinary in a shipped file');

// the cases
const env = Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' });
const r = spawnSync('python', [path.join(ROOT, 'test', 'harness', 'run.py'), '.'], { cwd: ROOT, env: env, encoding: 'utf8' });
const out = (r.stdout || '') + (r.stderr || '');
console.log(out.trimEnd());
if (r.status !== 0) { console.log('FAIL  cases: run.py exited with ' + r.status); failed++; }
console.log(failed ? '\nFAILED: ' + failed + ' step(s)' : '\nAll static checks and cases passed.');
process.exit(failed ? 1 : 0);
