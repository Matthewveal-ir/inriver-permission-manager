"""Writes index.html and bookmark.html from loader.js and assets/inriver-icon.png.

Run from the project root:  python tools/make-install-files.py
The loader is read from loader.js (comment lines dropped, lines joined, "javascript:" in front), so the install page, the
bookmarks file and README.md (which has the same line pasted in) all carry exactly the loader. run-tests.js checks that.
Needs Pillow (for the 32x32 icon in bookmark.html).
"""
import base64
import html
import io
import pathlib
import re

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'loader.js').read_text(encoding='utf-8')
loader = 'javascript:' + ''.join(l for l in src.splitlines() if not l.lstrip().startswith('//'))
esc = html.escape(loader, quote=True).replace('&#x27;', "'")   # only & < > " need escaping inside a double-quoted attribute

# 32x32 icon, padded to a square, transparent
im = Image.open(ROOT / 'assets' / 'inriver-icon.png').convert('RGBA')
w, h = im.size
s = max(w, h)
sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
sq.paste(im, ((s - w) // 2, (s - h) // 2))
small = sq.resize((32, 32), Image.LANCZOS)
buf = io.BytesIO()
small.save(buf, 'PNG')
small.save(ROOT / 'assets' / 'inriver-icon-32.png')
b64 = base64.b64encode(buf.getvalue()).decode()

index = (ROOT / 'tools' / 'index.template.html').read_text(encoding='utf-8')
index = index.replace('{{LOADER}}', esc)
(ROOT / 'index.html').write_text(index, encoding='utf-8')

bookmark = (ROOT / 'tools' / 'bookmark.template.html').read_text(encoding='utf-8')
bookmark = bookmark.replace('{{LOADER}}', esc).replace('{{ICON}}', b64)
(ROOT / 'bookmark.html').write_text(bookmark, encoding='utf-8')

# README keeps the loader in its manual-install block: refresh it in place
readme = ROOT / 'README.md'
if readme.exists():
    text = readme.read_text(encoding='utf-8')
    text = re.sub(r'javascript:\(function\(\)\{if\(window\.__ipmLoading\).*?document\.head\.appendChild\(s\)\}\)\(\)', lambda m: loader, text, flags=re.S)
    readme.write_text(text, encoding='utf-8')
print('wrote index.html, bookmark.html (loader %d characters)' % len(loader))
