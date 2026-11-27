"""Vendored copy of the inriver-application-templates harness, adjusted for this project.
The page is <project>/test/page.html; permission-manager.js and loader.js are copied next to it so cases can load them.

Build mock test pages.

Injects harness/core.js (fake appHelper + fetch router), the template's
test/mock-data.js and, if it exists, test/cases.js straight after <head>, in a
copy of the template HTML, and writes it to harness/site/<name>/index.html,
plus run.html (the scripted test runner). The template file itself is never
changed. To run the scripted cases, use harness/run.py.

Usage (from the repo root):
    python harness/build.py                                   # every template folder that has test/mock-data.js
    python harness/build.py templates/field-manager           # one folder
    python harness/build.py templates/universal-settings --mock templates/field-manager/test/mock-data.js
    python harness/build.py "one-off-templates/Kitchen Builder" --html kitchen-sales-code-builder.html

Then serve harness/site on port 3405 (the "harness" entry in .claude/launch.json,
or: python -m http.server 3405 --directory harness/site) and open
http://localhost:3405/<name>/ . Exit code 1 if any page failed to build.
"""
import argparse
import json
import pathlib
import re
import shutil
import sys

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent.parent   # the project root (vendored copy: test/harness/)
SITE = HERE / 'site'
CORE = HERE / 'core.js'
RUNNER = HERE / 'runner.html'


def slug(folder):
    return re.sub(r'[^a-z0-9]+', '-', folder.name.lower()).strip('-')


def find_html(folder, explicit=None):
    if not explicit:
        explicit = 'test/page.html'
    if explicit:
        p = folder / explicit
        if not p.is_file():
            raise SystemExit(f'{p} not found')
        return p
    manifest = folder / 'manifest.json'
    if manifest.is_file():
        try:
            files = [t.get('file') for t in json.loads(manifest.read_text(encoding='utf-8')).get('templates', []) if t.get('file')]
        except (ValueError, AttributeError):
            files = []
        if files and (folder / files[0]).is_file():
            return folder / files[0]
    htmls = sorted(folder.glob('*.html'))
    if len(htmls) == 1:
        return htmls[0]
    raise SystemExit(f'{folder}: cannot tell which HTML file is the template '
                     f'({len(htmls)} found, no usable manifest.json). Pass --html <file>.')


def script_block(path):
    text = path.read_text(encoding='utf-8')
    if re.search(r'</script', text, re.I):
        raise SystemExit(f"{path} contains a literal '</script'. Split it, e.g. '<' + '/script>'.")
    return f'<script>\n// ---- {path.name} (test harness only) ----\n{text}\n</script>\n'


def build(folder, mock=None, html=None, name=None):
    folder = folder.resolve()
    src = find_html(folder, html)
    mock = (mock or folder / 'test' / 'mock-data.js').resolve()
    if not mock.is_file():
        raise SystemExit(f'{mock} not found. Write the mock data first (see harness/README.md).')
    page = src.read_text(encoding='utf-8')
    m = re.search(r'<head[^>]*>', page, re.I)
    if not m:
        raise SystemExit(f'{src} has no <head> tag')
    cases = folder / 'test' / 'cases.js'
    inject = '\n' + script_block(CORE) + script_block(mock) + (script_block(cases) if cases.is_file() else '')
    out_dir = SITE / (name or 'permission-manager')
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / 'index.html'
    out.write_text(page[:m.end()] + inject + page[m.end():], encoding='utf-8')
    (out_dir / 'run.html').write_text(RUNNER.read_text(encoding='utf-8'), encoding='utf-8')
    for asset in ('permission-manager.js', 'loader.js'):
        if (folder / asset).is_file():
            shutil.copyfile(folder / asset, out_dir / asset)
    vendor = folder / 'test' / 'vendor'   # local copies of CDN libraries, for templates that load them
    if vendor.is_dir():
        shutil.copytree(vendor, out_dir / 'vendor', dirs_exist_ok=True)
    extra = ' + test/cases.js' if cases.is_file() else ' (no test/cases.js)'
    print(f'wrote {out.relative_to(REPO)}  <- {src.relative_to(REPO)} + {mock.relative_to(REPO)}{extra}')
    return out_dir.name


def write_index():
    pages = sorted(p.parent.name for p in SITE.glob('*/index.html'))
    links = '\n'.join(f'<li><a href="{p}/">{p}</a></li>' for p in pages)
    (SITE / 'index.html').write_text(
        '<!DOCTYPE html><meta charset="utf-8"><title>Template harness</title>'
        '<body style="font-family:system-ui;padding:24px"><h1>Template harness</h1>'
        f'<p>Mock pages built by harness/build.py.</p><ul>{links}</ul></body>\n', encoding='utf-8')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder', nargs='?', help='template folder, e.g. templates/field-manager')
    ap.add_argument('--mock', help='mock-data.js to use instead of <folder>/test/mock-data.js')
    ap.add_argument('--html', help='template HTML file name inside the folder, when it cannot be worked out')
    ap.add_argument('--name', help='output folder name under harness/site (default: folder name)')
    a = ap.parse_args()
    SITE.mkdir(exist_ok=True)
    if a.folder:
        build(pathlib.Path(a.folder), pathlib.Path(a.mock) if a.mock else None, a.html, a.name)
    else:
        folders = [REPO] if (REPO / 'test' / 'mock-data.js').is_file() else []
        if not folders:
            print('no template folders with test/mock-data.js found')
        failed = 0
        for f in folders:
            try:
                build(f)
            except SystemExit as e:
                failed += 1
                print(f'FAILED {f.relative_to(REPO)}: {e}', file=sys.stderr)
        write_index()
        sys.exit(1 if failed else 0)
    write_index()


if __name__ == '__main__':
    main()
