"""Bump the app version so phones never load a mix of old and new files.
Usage: python3 release.py   (then commit and push)"""
import re, pathlib
root = pathlib.Path(__file__).parent
v = int((root / 'VERSION').read_text().strip()) + 1 if (root / 'VERSION').exists() else 1
(root / 'VERSION').write_text(f'{v}\n')
files = ['index.html', 'sw.js'] + [str(p.relative_to(root)) for p in (root / 'js').glob('*.js')]
for f in files:
    p = root / f
    s = p.read_text()
    # versioned links: ./x.js, js/x.js, styles.css, config.js
    s = re.sub(r"((?:\./|js/)?[\w-]+\.(?:js|css))(\?v=\d+)?(['\"])", lambda m: f"{m.group(1)}?v={v}{m.group(3)}" if not m.group(1).startswith('sw.') else m.group(0), s)
    s = re.sub(r"const CACHE = 'choo-v\d+'", f"const CACHE = 'choo-v{v}'", s)
    p.write_text(s)
print('version', v)
