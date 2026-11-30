"""Headless render harness for Vibe City.

Routes the CDN script and Google Fonts to local copies, sets scroll depths through
window.__vc, and saves screenshots + a contact sheet. Usage:
  python3 shoot.py <outdir> <width>x<height> [dpr] [p1,p2,...] [--interior id,id] [--fallback]
"""
import json
import pathlib
import sys
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent
PAGE = (ROOT.parent / "dist" / "vibe-city-standalone.html").as_uri()
THREE = ROOT / "node_modules" / "three" / "build" / "three.min.js"
FS = ROOT / "node_modules" / "@fontsource"

FACES = [
    ("Teko", "teko", ["500", "600"]),
    ("Chakra Petch", "chakra-petch", ["400", "500", "600"]),
    ("JetBrains Mono", "jetbrains-mono", ["400", "600"]),
    ("Tilt Neon", "tilt-neon", ["400"]),
    ("Oxanium", "oxanium", ["500", "700", "800"]),
    ("Dela Gothic One", "dela-gothic-one", ["400"]),
]


def font_css():
    """Fontsource's own per-weight CSS keeps every subset and its unicode-range, like Google Fonts does."""
    import re
    rules = []
    for fam, slug, weights in FACES:
        for w in weights:
            css = FS / slug / f"{w}.css"
            if not css.exists():
                continue
            txt = css.read_text()
            txt = re.sub(r"url\(\./files/([^)]+)\)", lambda m: f"url(https://fonts.gstatic.com/local/{m.group(1)})", txt)
            rules.append(txt)
    return "\n".join(rules)


def route(page, logs):
    css = font_css()
    page.route("**/three.min.js", lambda r: r.fulfill(path=str(THREE), content_type="application/javascript"))
    page.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(body=css, content_type="text/css"))

    def gstatic(r):
        name = r.request.url.rsplit("/", 1)[-1]
        for _, slug, _ in FACES:
            f = FS / slug / "files" / name
            if f.exists():
                return r.fulfill(path=str(f), content_type="font/woff2")
        return r.abort()

    page.route("https://fonts.gstatic.com/**", gstatic)
    page.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))


def frames(page, n=3):
    page.evaluate("n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); })", n)


def main():
    out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    w, h = map(int, sys.argv[2].split("x"))
    dpr = float(sys.argv[3]) if len(sys.argv) > 3 and not sys.argv[3].startswith("-") else 1.0
    ps = [0, 0.15, 0.3, 0.42, 0.5, 0.6, 0.675, 0.74, 0.805, 0.87, 0.935, 1.0]
    if len(sys.argv) > 4 and not sys.argv[4].startswith("-"):
        ps = [float(x) for x in sys.argv[4].split(",")]
    interiors = []
    if "--interior" in sys.argv:
        interiors = sys.argv[sys.argv.index("--interior") + 1].split(",")
    logs = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"])
        ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, has_touch=w < 700, is_mobile=w < 700)
        page = ctx.new_page()
        route(page, logs)
        page.add_init_script("window.__vcTest = true;")
        t0 = time.time()
        page.goto(PAGE)
        page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
        page.evaluate("document.fonts.ready")
        frames(page, 4)
        print("boot", round(time.time() - t0, 1), "s", json.dumps(page.evaluate("window.__vc.info ? window.__vc.info() : window.__vc")))
        shots = []
        for p in ps:
            page.evaluate(f"window.__vc.setP({p})")
            frames(page, 3)
            f = out / f"p{p:.3f}.png"
            page.screenshot(path=str(f))
            shots.append(str(f))
        for pid in interiors:
            page.evaluate(f"window.__vc.enter('{pid}')")
            frames(page, 2)
            page.evaluate("window.__vc.finish()")
            frames(page, 4)
            page.wait_for_timeout(1600)
            f = out / f"in-{pid}.png"
            page.screenshot(path=str(f))
            shots.append(str(f))
            page.evaluate("window.__vc.exit()")
            frames(page, 2)
            page.evaluate("window.__vc.finish()")
            frames(page, 3)
        info = page.evaluate("window.__vc.info ? window.__vc.info() : null")
        print("info", json.dumps(info))
        b.close()
    (out / "log.txt").write_text("\n".join(logs))
    errs = [l for l in logs if "error" in l.lower() or "warn" in l.lower()]
    print("console:", len(logs), "lines;", len(errs), "errors/warnings")
    for l in errs[:30]:
        print("  ", l[:400])


if __name__ == "__main__":
    main()
