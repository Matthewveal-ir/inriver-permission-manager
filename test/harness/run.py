"""Run a template's scripted test cases (test/cases.js) in headless Chrome or Edge.

Builds the harness page (unless --no-build), serves harness/site on a free port of
its own (it never touches 3405), opens run.html headless, and prints one line per
case. No browser tools, no clicking by hand: one command, one short report.

Usage (from the repo root):
    python test/harness/run.py .                 # every case
    python test/harness/run.py . --cases 3,5,7   # scoped re-test (the first case always runs too)
    python harness/run.py templates/universal-settings --mock templates/field-manager/test/mock-data.js
    python test/harness/run.py . --verbose       # calls and errors for passing cases too

Exit code: 0 all passed, 1 a case failed, 2 the run itself could not happen.
Full results are also written to harness/site/<name>/results.json.
Set HARNESS_BROWSER to a browser executable to override the browser search.
"""
import argparse
import functools
import html
import http.server
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build  # noqa: E402  (harness/build.py)

BROWSERS = [
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
]


def find_browser():
    env = os.environ.get('HARNESS_BROWSER')
    if env:
        return env
    for p in BROWSERS:
        if os.path.isfile(p):
            return p
    for name in ('google-chrome', 'chromium', 'chromium-browser', 'chrome', 'msedge', 'microsoft-edge'):
        p = shutil.which(name)
        if p:
            return p
    return None


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(Quiet, directory=str(build.SITE))
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def run_headless(browser, url, budget_ms):
    profile = tempfile.mkdtemp(prefix='harness-')
    cmd = [browser, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
           '--disable-extensions', '--mute-audio', f'--user-data-dir={profile}',
           # Nothing leaves the machine: every host except the local server fails to resolve.
           '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
           f'--virtual-time-budget={budget_ms}', '--dump-dom', url]
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=600)
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    return out.stdout.decode('utf-8', 'replace')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder', help='template folder, e.g. templates/field-manager')
    ap.add_argument('--cases', help='comma-separated case ids for a scoped re-test')
    ap.add_argument('--mock', help='mock-data.js to use instead of <folder>/test/mock-data.js')
    ap.add_argument('--html', help='template HTML file name, when build.py cannot work it out')
    ap.add_argument('--name', help='output folder name under harness/site')
    ap.add_argument('--no-build', action='store_true', help='use the page already in harness/site')
    ap.add_argument('--timeout', type=int, default=20000, help='per-case timeout in ms (default 20000)')
    ap.add_argument('--verbose', action='store_true', help='show calls and errors for passing cases too')
    a = ap.parse_args()

    folder = pathlib.Path(a.folder)
    if not (folder / 'test' / 'cases.js').is_file():
        print(f'{folder / "test" / "cases.js"} not found. Write the scripted cases first (see harness/README.md).')
        sys.exit(2)
    build.SITE.mkdir(exist_ok=True)
    if a.no_build:
        name = a.name or 'permission-manager'
    else:
        name = build.build(folder, pathlib.Path(a.mock) if a.mock else None, a.html, a.name)
        build.write_index()
    if not (build.SITE / name / 'run.html').is_file():
        print(f'harness/site/{name}/run.html not found. Run without --no-build.')
        sys.exit(2)

    browser = find_browser()
    if not browser:
        print('No Chrome or Edge found. Set HARNESS_BROWSER, or run the cases in a browser at run.html.')
        sys.exit(2)

    httpd = serve()
    try:
        query = f'?timeout={a.timeout}' + (f'&cases={a.cases}' if a.cases else '')
        url = f'http://127.0.0.1:{httpd.server_address[1]}/{name}/run.html{query}'
        dom = run_headless(browser, url, budget_ms=3_600_000)
    finally:
        httpd.shutdown()

    m = re.search(r'<pre id="harness-results">(.*?)</pre>', dom, re.S)
    if not m or not m.group(1).strip():
        print('The run did not finish: no results in the page. Open run.html in a browser to see why.')
        sys.exit(2)
    data = json.loads(html.unescape(m.group(1)))
    (build.SITE / name / 'results.json').write_text(json.dumps(data, indent=2), encoding='utf-8')
    if data.get('error'):
        print(f'Run failed: {data["error"]}')
        sys.exit(2)

    results = data['results']
    scope = f'scoped re-test: {",".join(data["scoped"])} (+ first case)' if data.get('scoped') else 'full'
    print(f'{name}: {data["passed"]} of {data["total"]} passed  [{scope}]')
    for r in results:
        label = 'PASS' if r['pass'] else 'FAIL'
        q = f'  ?{r["query"].lstrip("?")}' if r.get('query') else ''
        print(f'{label}  {r["id"]:>4}  {r["name"]}{q}  ({r.get("ms", 0) / 1000:.1f}s)')
        if not r['pass'] or a.verbose:
            for f in r['failures']:
                print(f'          - {f}')
            if r.get('calls'):
                print(f'          calls: {" | ".join(r["calls"])}')
    sys.exit(0 if data['passed'] == data['total'] else 1)


if __name__ == '__main__':
    main()
