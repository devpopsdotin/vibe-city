"""A returning visitor's browser cache across a deploy that changed footage.

    python3 cache_check.py <old dist> [<new dist>] [--engines chromium,firefox] [--out <dir>]

Serves <old dist> on one localhost origin with the response headers of its _headers file (the 30-day max-age on
film media, revalidation for everything else, as Cloudflare sends them), visits it in a persistent browser profile
until every clip and still has loaded (?load=all: the player otherwise fetches footage as you ride), then serves <new dist> (default: ../dist) on the same origin and visits it
again in the same profile, and a third time. Every film file the new page uses must be the new build's file: the check compares the
body size of each film/ response (resource timing, cached or not) with the file on disk in <new dist>. A film file
that is still the old build's copy is a mixed ride (old footage in the new page) and fails the check. On the third visit every film file must come from the cache (versioned addresses stay cached).
Without arguments for <new dist> it checks ../dist, the build of this checkout. Each engine runs twice: at
1280x720 (the full clips) and at 412x915 (a phone screen: the phone clips, film/phone/).
"""
import hashlib
import http.server
import json
import pathlib
import re
import shutil
import sys
import tempfile
import threading
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent
args = [a for a in sys.argv[1:]]


def opt(name, default):
    if name in args:
        i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
    return default


ENGINES = opt("--engines", "chromium,firefox").split(",")
OUT = pathlib.Path(opt("--out", str(ROOT / "out" / "cache")))
OLD = pathlib.Path(args[0]).resolve()
NEW = pathlib.Path(args[1] if len(args) > 1 else ROOT.parent / "dist").resolve()
OUT.mkdir(parents=True, exist_ok=True)
state = {"root": OLD}


def rules(dist):
    """(pattern, {header: value}) from a Cloudflare _headers file; patterns may end in *."""
    out, cur = [], None
    for line in (dist / "_headers").read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line[0].isspace():
            cur = (line.strip(), {}); out.append(cur)
        elif cur and ":" in line:
            k, v = line.strip().split(":", 1); cur[1][k.strip()] = v.strip()
    return out


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(state["root"]), **k)

    def log_message(self, *a):
        pass

    def do_GET(self):
        from shoot import no_weather
        if no_weather(self):
            return
        # revalidate by content (ETag), as Cloudflare does; never by modification time
        if "If-Modified-Since" in self.headers:
            del self.headers["If-Modified-Since"]
        f = pathlib.Path(self.translate_path(self.path))
        if f.is_dir():
            f = f / "index.html"
        self._etag = None
        if f.is_file():
            self._etag = '"' + hashlib.sha1(f.read_bytes()).hexdigest()[:16] + '"'
            if self.headers.get("If-None-Match") == self._etag:
                self.send_response(304)
                self.end_headers()
                return
        super().do_GET()

    def end_headers(self):
        path = urlsplit(self.path).path
        cc = "public, max-age=0, must-revalidate"
        for pat, hdrs in rules(state["root"]):
            hit = path.startswith(pat[:-1]) if pat.endswith("*") else path == pat
            if hit and "Cache-Control" in hdrs:
                cc = hdrs["Cache-Control"]
        self.send_header("Cache-Control", cc)
        if getattr(self, "_etag", None):
            self.send_header("ETag", self._etag)
        super().end_headers()


srv = type("S", (http.server.ThreadingHTTPServer,), {"request_queue_size": 128})(("127.0.0.1", 0), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
PAGE = f"http://127.0.0.1:{srv.server_address[1]}/vibe-city-standalone.html?load=all"

# every clip ready and every still's hi-res image in (the player loads them nearest-first in the background)
LOADED = "(() => { const i = window.__vc && window.__vc.ready && window.__vc.info(); return !!i && Object.values(i.clips).every((s) => s === 'ready') && i.stills >= 8; })()"
FILM = """() => performance.getEntriesByType('resource').filter((e) => e.name.includes('/film/') && !e.name.includes('manifest.json'))
  .map((e) => ({ url: e.name, transfer: e.transferSize, body: e.encodedBodySize || e.decodedBodySize }))"""

fails = []


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def visit(ctx, tag, name):
    page = ctx.new_page()
    page.goto(PAGE)
    page.wait_for_function(LOADED, timeout=180000, polling=250)
    S = page.evaluate("window.__vc.stops()")
    page.evaluate(f"window.__vc.setP({S['street']})"); page.evaluate("window.__vc.settle(30000)"); page.wait_for_timeout(600)
    page.screenshot(path=str(OUT / f"{name}-{tag}-street.png"))
    got = page.evaluate(FILM)
    page.close()
    return got


with sync_playwright() as pw:
    for eng, (vw, vh) in [(e, v) for e in ENGINES for v in ((1280, 720), (412, 915))]:
        view = "phone" if vw < vh else "desktop"
        print(f"== {eng} {vw}x{vh}: {OLD.name} then {NEW.name}, one profile, one origin")
        prof = tempfile.mkdtemp(prefix=f"vc-cache-{eng}-")
        try:
            ctx = getattr(pw, eng).launch_persistent_context(prof, viewport={"width": vw, "height": vh})
            state["root"] = OLD
            visit(ctx, "1-old", f"{eng}-{view}")
            state["root"] = NEW
            got = visit(ctx, "2-new", f"{eng}-{view}")
            again = visit(ctx, "3-new-again", f"{eng}-{view}")
            ctx.close()
        finally:
            shutil.rmtree(prof, ignore_errors=True)
        eng = f"{eng} {view}"
        stale, fresh, cached = [], 0, 0
        for e in got:
            rel = re.sub(r"\?.*$", "", e["url"].split("/film/", 1)[1])
            disk = (NEW / "film" / rel).stat().st_size
            cached += e["transfer"] == 0
            if e["body"] and e["body"] != disk:
                stale.append(f"{rel}: {e['body']} bytes, new build has {disk}" + (" (from cache)" if e["transfer"] == 0 else ""))
            else:
                fresh += 1
        print(f"   {len(got)} film responses on the second visit, {cached} from the browser cache")
        sets = sorted({e["url"].split("/film/", 1)[1].split("/", 1)[0] for e in got if ".mp4" in e["url"]})
        ok(sets == (["phone"] if view == "phone" else ["clips"]), f"{eng}: the clips come from film/{'phone' if view == 'phone' else 'clips'}/ ({sets})")
        (OUT / f"{eng.replace(' ', '-')}-film.json").write_text(json.dumps(got, indent=1))
        ok(len(got) >= 15, f"{eng}: the second visit loaded the film files ({len(got)})")
        ok(not stale, f"{eng}: every film file of the new page is the new build's ({len(stale)} stale: {stale[:6]})")
        bare = [e["url"].split("/film/", 1)[1] for e in got if "?v=" not in e["url"]]
        ok(not bare, f"{eng}: the page asks for every film file by its versioned address ({bare[:4]})")
        net = [e["url"].split("/film/", 1)[1] for e in again if e["transfer"] != 0]
        ok(len(again) >= 15 and not net, f"{eng}: a third visit takes every film file from the cache again ({len(again)} files, {len(net)} over the network: {net[:4]})")

print("ALL PASS (cache)" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
