"""Checks that the built pages carry the site's own address from SITE (src/js/01-config.js) and nothing else.

  python3 site_check.py

No browser needed. For every dist/*.html page: canonical, og:url, og:image and twitter:image point at
SITE.url, the share image exists in dist/, and no shipped file names another address of this site
(localhost, 127.0.0.1, *.github.io, or a <your-...> placeholder).
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
cfg = (ROOT / "src" / "js" / "01-config.js").read_text(encoding="utf-8")
site = re.search(r"const SITE = \{[\s\S]*?\n\};", cfg).group(0)
field = lambda k: re.search(rf"\b{k}: '([^']+)'", site).group(1)
URL, IMAGE = field("url"), field("image")
STRAY = re.compile(r"localhost|127\.0\.0\.1|[\w.-]+\.github\.io|<your-[\w-]*>|vibe-city\.(?:run|com|app|dev)", re.I)
fails = 0


def ok(cond, msg):
    global fails
    print(("PASS " if cond else "FAIL ") + msg)
    fails += 0 if cond else 1


def meta(html, attr, name):
    m = re.search(rf'<meta {attr}="{re.escape(name)}" content="([^"]*)"', html)
    return m and m.group(1)


pages = sorted(DIST.glob("*.html"))
ok({"index.html", "vibe-city-standalone.html", "vibe-city.html"} <= {p.name for p in pages}, "dist/ has index.html, vibe-city-standalone.html, vibe-city.html")
for p in pages:
    html = p.read_text(encoding="utf-8")
    stray = sorted(set(STRAY.findall(html)))
    ok(not stray, f"{p.name} names no other address of the site" + (f" (found {stray})" if stray else ""))
    if p.name == "404.html":
        ok(f'href="{URL}/"' in html, f"404.html links back to {URL}/")
        continue
    canon = re.search(r'<link rel="canonical" href="([^"]*)"', html)
    ok(canon is not None and canon.group(1) == URL + "/", f"{p.name} canonical is {URL}/")
    ok(meta(html, "property", "og:url") == URL + "/", f"{p.name} og:url is {URL}/")
    for attr, name in (("property", "og:image"), ("name", "twitter:image")):
        ok(meta(html, attr, name) == f"{URL}/{IMAGE}", f"{p.name} {name} is {URL}/{IMAGE}")
    for attr, name in (("property", "og:title"), ("property", "og:description"), ("name", "twitter:card"), ("name", "description")):
        ok(bool(meta(html, attr, name)), f"{p.name} has {name}")
    ok(re.search(r'<link rel="icon"', html) is not None, f"{p.name} has a favicon")

ok((DIST / IMAGE).exists(), f"dist/{IMAGE} exists (run tools/film_assets.py)")
ok((DIST / "_headers").exists(), "dist/_headers exists (Cloudflare response headers)")
big = [f"{f.relative_to(DIST)} ({f.stat().st_size / 2**20:.1f} MiB)" for f in DIST.rglob("*") if f.is_file() and f.stat().st_size > 25 * 2**20]
ok(not big, "no file over Cloudflare's 25 MiB static-asset limit" + (f" ({big})" if big else ""))
print(f"\n{fails} failure(s)" if fails else "\nall passed")
sys.exit(1 if fails else 0)
