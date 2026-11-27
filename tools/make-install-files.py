"""Writes index.html (the GitHub Pages install page) from tools/index.template.html and loader.js, and refreshes the loader line in README.md.

Run from the project root:  python tools/make-install-files.py
The loader is read from loader.js (comment lines dropped, lines joined, "javascript:" in front), so the install page and README.md
(which has the same line pasted in) carry exactly the loader. run-tests.js checks that. No third-party packages are needed.
"""
import html
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'loader.js').read_text(encoding='utf-8')
loader = 'javascript:' + ''.join(l for l in src.splitlines() if not l.lstrip().startswith('//'))
esc = html.escape(loader, quote=True).replace('&#x27;', "'")   # only & < > " need escaping inside a double-quoted attribute

index = (ROOT / 'tools' / 'index.template.html').read_text(encoding='utf-8')
(ROOT / 'index.html').write_text(index.replace('{{LOADER}}', esc), encoding='utf-8')

readme = ROOT / 'README.md'
if readme.exists():
    text = readme.read_text(encoding='utf-8')
    text = re.sub(r'javascript:\(function\(\)\{if\(window\.__ipmLoading\).*?document\.head\.appendChild\(s\)\}\)\(\)', lambda m: loader, text, flags=re.S)
    readme.write_text(text, encoding='utf-8')
print('wrote index.html (loader %d characters)' % len(loader))
