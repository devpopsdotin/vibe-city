"""Headless render harness for Vibe City.

Serves dist/ over HTTP (the footage player fetches dist/film/), routes the CDN script
and Google Fonts to local copies, sets scroll depths through window.__vc, and saves
screenshots. Usage:
  python3 shoot.py <outdir> <width>x<height> [dpr] [p1,p2,...] [--interior id,id] [--mode film|3d|stills]
Without a p list, film mode shoots every stop and the middle of every segment.
"""
import functools
import http.server
import json
import pathlib
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent
DIST = ROOT.parent / "dist"
PAGE = None  # set by serve()


def no_weather(handler):
    """/api/weather is the Worker's (worker/index.js); a static server has none. Answer as the Worker does when the
    weather is unavailable (200, {"error": ...}), so every check sees the page as it is without weather (today's
    look) and no failed request in the console. tools/weather_check.py answers it itself."""
    if handler.path.split("?")[0] != "/api/weather":
        return False
    body = b'{"v":1,"error":"weather unavailable"}'
    handler.send_response(200)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)
    return True


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if not no_weather(self):
            super().do_GET()


def serve():
    """Serve dist/ on a free localhost port (once per process); returns the page URL."""
    global PAGE
    if PAGE:
        return PAGE
    # a listen backlog of 5 (the default) drops connections when a page fetches a burst of files at once (net::ERR_SOCKET_NOT_CONNECTED)
    srv_cls = type("Server", (http.server.ThreadingHTTPServer,), {"request_queue_size": 128})
    srv = srv_cls(("127.0.0.1", 0), functools.partial(_Quiet, directory=str(DIST)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    PAGE = f"http://127.0.0.1:{srv.server_address[1]}/vibe-city-standalone.html"
    return PAGE


def launch(pw):
    """Playwright's Chromium; falls back to installed Google Chrome (both decode H.264)."""
    args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl",
            "--autoplay-policy=no-user-gesture-required"]
    try:
        return pw.chromium.launch(args=args)
    except Exception:
        return pw.chromium.launch(channel="chrome", args=args)


def settle(page):
    """Wait until the current playhead's frame is drawn (film mode decodes asynchronously)."""
    page.evaluate("window.__vc.settle ? window.__vc.settle(30000) : true")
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
    ps = None
    if len(sys.argv) > 4 and not sys.argv[4].startswith("-"):
        ps = [float(x) for x in sys.argv[4].split(",")]
    mode = sys.argv[sys.argv.index("--mode") + 1] if "--mode" in sys.argv else "film"
    interiors = []
    if "--interior" in sys.argv:
        interiors = sys.argv[sys.argv.index("--interior") + 1].split(",")
    logs = []
    with sync_playwright() as pw:
        b = launch(pw)
        ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, has_touch=w < 700, is_mobile=w < 700)
        page = ctx.new_page()
        route(page, logs)
        page.add_init_script("window.__vcTest = true;")
        t0 = time.time()
        page.goto(serve() + ("" if mode == "film" else f"?mode={mode}"))
        page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
        page.evaluate("document.fonts.ready")
        if ps is None and page.evaluate("window.__vc.mode") == "3d":
            ps = [0, 0.15, 0.3, 0.42, 0.5, 0.6, 0.675, 0.74, 0.805, 0.87, 0.935, 1.0]
        elif ps is None:
            st = sorted(page.evaluate("window.__vc.stops()").values())
            ps = sorted(set([round(x, 4) for x in st] + [round((a + b) / 2, 4) for a, b in zip(st, st[1:])] + [1.0]))
        frames(page, 4)
        print("boot", round(time.time() - t0, 1), "s", json.dumps(page.evaluate("window.__vc.info ? window.__vc.info() : window.__vc")))
        shots = []
        for p in ps:
            page.evaluate(f"window.__vc.setP({p})")
            frames(page, 3)
            settle(page)
            page.wait_for_timeout(700)  # let the sheet title finish its decode animation
            f = out / f"p{p:.3f}.png"
            page.screenshot(path=str(f))
            shots.append(str(f))
        for pid in interiors:
            page.evaluate(f"window.__vc.enter('{pid}')")
            frames(page, 2)
            settle(page)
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
