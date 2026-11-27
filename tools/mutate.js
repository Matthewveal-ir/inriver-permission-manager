// Mutation checks: breaks permission-manager.js one safety rule at a time, runs the scripted cases, and requires the named
// cases to fail. A mutation that no case notices means a rule has no test. The file is always put back, even on an error or Ctrl+C.
//
//   node tools/mutate.js            every mutation (a few minutes)
//   node tools/mutate.js 3 9 12     only these numbers
//   node tools/mutate.js --list     show the list
// Exit code: 0 all mutations were caught, 1 one was missed, 2 a pattern no longer matches the source (update this file).
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'permission-manager.js');
const ORIGINAL = fs.readFileSync(APP);
function restore() { try { fs.writeFileSync(APP, ORIGINAL); } catch (e) { /* nothing more to do */ } }
process.on('exit', restore);
process.on('SIGINT', () => { restore(); process.exit(130); });
process.on('uncaughtException', (e) => { restore(); console.error(e); process.exit(2); });

// [name, [[find, replace], ...], [cases that must fail]]. Every find must occur exactly once, on one line.
const M = [
  ['drop the inRiverEnvironmentId header', [["'inRiverEnvironmentId': String(S.envId)", "'X-Dropped': String(S.envId)"]], ['H1']],
  ['protected rule in the apply (isProtected always false)', [["function isProtected(name) { return PROTECTED.indexOf(lower(name)) !== -1; }", "function isProtected(name) { return false; }"]], ['R3', 'R9']],
  ['protected rule in the grid (permLocked always false)', [["function permLocked(row, role) { return PROTECTED.indexOf(lower(row.name)) !== -1 && permHas(row, role); }", "function permLocked(row, role) { return false; }"]], ['G6', 'R9']],
  ['array guard (readable always true)', [["function readable(role) { return Array.isArray(role.permissions); }", "function readable(role) { return true; }"]], ['G7', 'B13']],
  ['empty-list guard off', [["if (!finalIds.length) {", "if (false) {"]], ['B9']],
  ['"looks empty now" guard off', [["if (seenCount > 0 && grp.before.length === 0) {", "if (false) {"]], ['B14']],
  ['no-change guard off', [["if (sameIds(finalIds, grp.before)) { grp.noPut = true; continue; }", "if (false) { grp.noPut = true; continue; }"]], ['B17', 'B18']],
  ['busy guard on a second load off', [["if (existing.getAttribute('data-busy') === '1') { alert('An apply is running'); return; }", "if (false) { alert('An apply is running'); return; }"]], ['R7']],
  ['busy lock off (locked() always false)', [["function locked() { return S.busy || S.working; }", "function locked() { return false; }"]], ['R7']],
  ['double apply guard off', [["if (!d || d.stage !== 'review' || !confirmEnabled()) return;", "if (!d) return;"]], ['R8']],
  ['verify trusts a grant', [["if (has) add(it, was ? 'already' : 'done', was ? 'already in place' : 'granted');", "if (true) add(it, was ? 'already' : 'done', was ? 'already in place' : 'granted');"]], ['B5']],
  ['verify trusts a removal', [["if (!has) add(it, was ? 'already' : 'done', was ? 'already in place' : 'removed');", "if (true) add(it, was ? 'already' : 'done', was ? 'already in place' : 'removed');"]], ['B5b']],
  ['verify does not compare the whole saved list (every role counts as landed)', [["if (!lost.length && !extra.length) {", "if (true) {"]], ['B20', 'B6', 'B6b', 'B22']],
  ['textContent replaced by innerHTML', [["if (o.text != null) n.textContent = o.text;", "if (o.text != null) n.innerHTML = o.text;"]], ['R6']],
  ['environment check on Confirm off', [["if (cur.kind !== 'ok' || String(cur.id) !== String(S.envId) || String(d.envId) !== String(S.envId)) {", "if (false) {"]], ['E1', 'E2']],
  ['review not pinned (no pin, reload and clicks allowed behind a dialog)', [
    ["  if (S.dlg) return false;   // a review is pinned to the environment it was made for", "  if (false) return false;"],
    ["if (S.dlg && !DLG_ACTIONS[act]) {", "if (false) {"],
    [" || String(d.envId) !== String(S.envId)) {", ") {"]], ['E2']],
  ['no inert behind a dialog', [["function setInert(on) {", "function setInert(on) { return;"]], ['E2']],
  ['review does not check the environment', [["if (now.kind !== 'ok' || String(now.id) !== String(S.envId)) { note(MSG_ENV_CHANGED, true); return; }", ""]], ['E3']],
  ['apply uses the review read for the roles (stale)', [["var roles = fresh.roles;", "var roles = JSON.parse(JSON.stringify(S.roles));"]], ['B12', 'B17']],
  ['the role PUT drops unknown fields', [["Object.assign({}, grp.role, { permissions: plist })", "{ id: grp.role.id, name: grp.role.name, permissions: plist }"]], ['B19']],
  ['a role id that matches nothing falls back to the name', [["for (var i = 0; i < roles.length; i++) if (String(roles[i].id) === String(it.roleId)) return roles[i];", "for (var i = 0; i < roles.length; i++) if (String(roles[i].id) === String(it.roleId)) return roles[i];\n    return findByName(roles, it.role);"]], ['B21']],
  ['a 200 answer that is not JSON is accepted', [["if (text && !parsed && method === 'GET') throw new Error(", "if (false) throw new Error("]], ['H7']],
  ['an answer that is not a list is accepted', [["if (!Array.isArray(perms) || !Array.isArray(roles)) throw new Error(", "if (false) throw new Error("]], ['H8']],
  ['no timeout on calls', [["      reject(e);", "      void e;"]], ['T1']],
  ['no warning when leaving during an apply', [["  if (!S.busy) return;   // an apply is running: leaving the page would cut it off half way", "  return;"]], ['T2']],
  ['closing with unsaved changes does not ask', [["if (!force && counts().total > 0 && !S.dlg) {", "if (false) {"]], ['K1']],
  ['the backup has no readAt', [["readAt: S.readAt, ", ""]], ['BK1']],
  ['Add custom does not point to a Missing catalogue row', [["if (cat) { refuse(", "if (false) { refuse("]], ['G10']],
  ['the whole-list compare only runs for roles whose PUT answered ok', [["if (!g.sent) return;", "if (!g.saved) return;"]], ['B22']],
  ['a write answered 200 with a body that is not JSON is a hard error', [["if (text && !parsed && method === 'GET') throw new Error(", "if (text && !parsed) throw new Error("]], ['B24']],
  ['a timed-out save is failed, not unverified', [["if (g.timedOut) { g.unverified = MSG_TIMED_OUT; return; }", "if (false) { g.unverified = MSG_TIMED_OUT; return; }"]], ['T1']],
  ['Review does not refuse a role whose save timed out', [["if (stuck) { note(", "if (false) { note("]], ['T3', 'T4']],
  ['a Reload is not trusted after a quiet minute', [["startedAt - e.at >= TIMEOUT_QUIET || ", ""]], ['T4']],
  ['a Reload does not notice that the sent list landed', [[" || (!ro.unknown && sameIds(Object.keys(ro.has), e.sent))", ""]], ['T3']],
  ['the dialog is not focused while it applies', [["d.stage === 'apply' ? dlgEl :", "false ? dlgEl :"]], ['R7']],
  ['the Full screen button does nothing', [["fullscreen: function () { setFull(!S.full); },", "fullscreen: function () {},"]], ['S5']],
  ['the Full screen choice is not remembered', [["try { S.full = localStorage.getItem(FULL_KEY) === '1'; }", "try { S.full = false; }"]], ['S6', 'S6b']],
  ['the window is full size at start (not 80%)', [["width: 80vw; height: 80vh;", "width: 100%; height: 100%;"]], ['S5']],
  ['SE: extras the role holds are not removed', [["if (role.has[String(p.id)] && !inSet[String(p.id)] && !isProtected(p.name)) out.remove.push(", "if (false) out.remove.push("]], ['SE1', 'SE3']],
  ['SE: protected permissions are removed too', [["if (role.has[String(p.id)] && !inSet[String(p.id)] && !isProtected(p.name)) out.remove.push(", "if (role.has[String(p.id)] && !inSet[String(p.id)]) out.remove.push("]], ['SE3']],
  ['SE: the role has its old pending removals kept', [["if (S.revoke[k].roleId === role.id) { delete S.revoke[k]; cleared++; }", ""]], ['SE1']],
  ['SE: staging drops the other roles\' pending grants', [["if (S.grant[k].roleId === role.id) { delete S.grant[k]; cleared++; }", "{ delete S.grant[k]; cleared++; }"]], ['SE1']],
  ['SE: a created permission always takes the SE description', [["description: cat ? cat.d : se.d, custom: !cat", "description: se.d, custom: !cat"]], ['SE1']],
  ['SE: names are matched exact-case only', [["var p = permFind(se.n, null);", "var p = S.I.byExact[se.n] || null;"]], ['SE1']],
  ['SE: no note when the role already has the set', [["note(role.name + ' already has the SE permissions' + (cleared ? '; its pending changes were cleared' : ''));", ""]], ['SE4']],
  ['SE: the button stays enabled behind a dialog or while busy', [["el.se.disabled = locked() || !!S.dlg || !S.perms;", "el.se.disabled = false;"]], ['SE5']],
  ['Review summary does not count removals', [["(rem ? ', including ' + plural(rem, 'removal') : '')", "''"]], ['R1', 'SE1']],
  ['Review lists removals in plan order, not first', [["((a.it.status === 'revoke' ? 0 : 1) - (b.it.status === 'revoke' ? 0 : 1)) || (a.i - b.i)", "(a.i - b.i)"]], ['R1', 'SE1']],
  ['dialogs are not limited to the window', [["max-width: calc(100% - 24px); max-height: calc(100% - 24px);", "max-width: 94vw; max-height: 90vh;"]], ['D1']],
  ['SE staging does not read again', [["var ok = await load();", "var ok = true;"]], ['SE6']],
  ['SE: the pending changes are not mentioned when cleared', [["(cleared ? '; its pending changes were cleared' : '')", "''"]], ['SE7']],
  ['the apply looks a permission up by name, not id', [["var perm = findPerm(perms, it);", "var perm = findByName(perms, it.permission);"]], ['SE8']],
  ['SE: a pending create keeps its own casing and description', [["if (S.create[ln]) { S.create[ln].name = c.name; S.create[ln].description = c.description; S.create[ln].custom = c.custom; }", "if (S.create[ln]) { }"]], ['SE9']],
  ['the <style> fallback is empty', [["st.textContent = CSS;", "st.textContent = '';"]], ['S2']]
];

if (process.argv.includes('--list')) { M.forEach((m, i) => console.log(i + '  ' + m[0] + '  -> ' + m[2].join(','))); process.exit(0); }
const only = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
const env = Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' });
const source = ORIGINAL.toString('utf8');
let missed = 0, broken = 0;

function runCases() {
  const r = spawnSync('python', [path.join(ROOT, 'test', 'harness', 'run.py'), '.'], { cwd: ROOT, env: env, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const failing = out.split(/\r?\n/).filter((l) => /^FAIL\s/.test(l)).map((l) => l.trim().split(/\s+/)[1]);
  return { failing: failing, status: r.status, out: out };
}

// the unmutated file must pass, or the results mean nothing
const base = runCases();
if (base.status !== 0) { console.log('The unmutated suite does not pass (exit ' + base.status + '): fix that first.\n' + base.out.split(/\r?\n/).filter((l) => /^FAIL|passed/.test(l)).join('\n')); process.exit(2); }
console.log('baseline: ' + (base.out.split(/\r?\n/).filter((l) => /passed/.test(l))[0] || ''));

try {
  M.forEach((m, i) => {
    if (only.length && only.indexOf(String(i)) === -1) return;
    let text = source, ok = true;
    m[1].forEach((pair) => {
      const n = text.split(pair[0]).length - 1;
      if (n !== 1) { console.log(String(i).padStart(2) + '  ' + m[0] + '  PATTERN MATCHES ' + n + ' TIMES: ' + pair[0].slice(0, 70)); ok = false; return; }
      text = text.replace(pair[0], () => pair[1]);
    });
    if (!ok) { broken++; return; }
    fs.writeFileSync(APP, text);
    const r = runCases();
    restore();
    const missing = m[2].filter((c) => r.failing.indexOf(c) === -1);
    const line = String(i).padStart(2) + '  ' + (missing.length ? 'MISSED ' : 'caught ') + m[0] + '  failing: ' + (r.failing.join(',') || 'none');
    console.log(line + (missing.length ? '   (expected ' + missing.join(',') + ' to fail)' : ''));
    if (missing.length) missed++;
  });
} finally { restore(); }
console.log(missed || broken ? '\n' + missed + ' missed, ' + broken + ' with a pattern that no longer matches' : '\nAll mutations were caught.');
process.exit(broken ? 2 : (missed ? 1 : 0));
