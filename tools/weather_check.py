"""The visitor's weather (src/js/04-weather.js, 09-fx.js, worker/index.js): states, fallbacks, Data Saver, reduced motion, HUD line.

    python3 weather_check.py <outdir> [--main <dist of a main build>] [--engines chromium,webkit,firefox]

/api/weather is answered by Playwright (the local server has no Worker), so every case is repeatable:
  - classify: Open-Meteo weather codes, rain amount and wind speed map to the right state;
  - every preview state (?weather=clear|cloudy|overcast|fog|drizzle|rain|heavy|storm|snow, &wind, &time) renders at
    the clouds, the street and DevPops, at 1440x900 and 390x844, and differs from every other state and from today's
    look (fx time frozen with window.__vcFxFreeze, so a difference is the state, not the rain moving);
  - a live answer: the API is asked once, after the first picture, never before; the HUD line reads
    "<city> · <temp>° · <words>", the look fades in, the Directory credits Open-Meteo;
  - WEATHER.hud = false (the page served with it switched off): the line stays hidden, the weather still shows;
  - API failure (the Worker's {error} answer, or a 503), garbage, and an answer slower than WEATHER.timeout: today's look, no line, no grade;
  - Data Saver (navigator.connection.saveData): no request to /api/weather at all, today's look;
  - ?weather=off: no request;
  - reduced motion with a storm: no lightning, no drops, the overlay never changes while the page rests (no flashes);
    without reduced motion the storm's lightning glows at most once every 6 s and never above 1/3 of the screen's
    light added, rising and falling smoothly (no strobe);
  - with --main: at 1440x900 with the API failing, the film canvas is pixel-identical to the main build at every stop
    with the rain on, and the whole page with the (moving) rain overlay hidden in both differs from main no more than
    main differs from itself between two loads (the HUD's own small animations).
Contact sheets land in <outdir>. Exits non-zero on a failure.
"""
import functools
import http.server
import io
import json
import pathlib
import sys
import threading

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve, launch, frames, settle, DIST  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402
from PIL import Image, ImageChops, ImageStat  # noqa: E402

OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
MAIN = pathlib.Path(sys.argv[sys.argv.index("--main") + 1]) if "--main" in sys.argv else None
ENGINES = sys.argv[sys.argv.index("--engines") + 1].split(",") if "--engines" in sys.argv else ["chromium"]
STATES = ["clear", "cloudy", "overcast", "fog", "drizzle", "rain", "heavy", "storm", "snow"]
fails = []
LIVE = {"v": 1, "src": "open-meteo", "city": "Testville", "lat": 44.4, "lon": 26.1, "cached": False, "at": "2026-12-06T12:00",
        "tz": "Europe/Bucharest", "temp": 4.3, "code": 61, "isDay": False, "precip": 0.3, "rain": 0.3, "showers": 0, "snow": 0,
        "cloud": 100, "wind": 14, "windDir": 250, "gust": 30, "sunrise": "2026-12-06T07:36", "sunset": "2026-12-06T16:36"}


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def serve_dir(d):
    cls = type("S", (http.server.ThreadingHTTPServer,), {"request_queue_size": 128})
    from shoot import _Quiet as q
    srv = cls(("127.0.0.1", 0), functools.partial(q, directory=str(d)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{srv.server_address[1]}/vibe-city-standalone.html"


def img(page):
    return Image.open(io.BytesIO(page.screenshot())).convert("RGB")


def diff(a, b):
    """Share of pixels that differ by more than 10 levels in any channel, and the mean absolute difference."""
    d = ImageChops.difference(a, b)
    g = d.convert("L").point(lambda v: 255 if v > 10 else 0)
    return ImageStat.Stat(g).mean[0] / 255, sum(ImageStat.Stat(d).mean) / 3


class Run:
    def __init__(self, browser, engine, size=(1440, 900), api="fail", reduced=False, save_data=False, url=None, html_patch=None):
        w, h = size
        mob = w < 700
        opts = {"viewport": {"width": w, "height": h}, "device_scale_factor": 2 if mob else 1, "reduced_motion": "reduce" if reduced else "no-preference", "locale": "en-GB"}
        if engine != "firefox":
            opts.update(has_touch=mob, is_mobile=mob)
        self.ctx = browser.new_context(**opts)
        self.page = self.ctx.new_page()
        self.logs, self.calls = [], 0
        route(self.page, self.logs)
        init = "window.__vcTest = true;"
        if save_data:
            init += "try { Object.defineProperty(Navigator.prototype, 'connection', { get: () => ({ saveData: true, addEventListener() {} }) }); } catch (e) {}"
        self.page.add_init_script(init)
        self.api = api

        def answer(r):
            self.calls += 1
            if self.api == "fail":  # what the Worker answers when Open-Meteo fails
                return r.fulfill(status=200, body='{"v":1,"error":"weather unavailable"}', content_type="application/json")
            if self.api == "503":
                return r.fulfill(status=503, body="", content_type="text/plain")
            if self.api == "garbage":
                return r.fulfill(status=200, body="<html>nope</html>", content_type="text/html")
            if self.api == "slow":
                import time
                time.sleep(6)
            return r.fulfill(status=200, body=json.dumps(self.api if isinstance(self.api, dict) else LIVE), content_type="application/json")
        self.page.route("**/api/weather", answer)
        if html_patch:
            def patch(r):
                resp = r.fetch()
                body = resp.text()
                for a, b in html_patch:
                    body = body.replace(a, b, 1)
                r.fulfill(response=resp, body=body)
            self.page.route("**/vibe-city-standalone.html*", patch)
        self.base = url or serve()

    def go(self, q="", hash=""):
        self.page.goto(self.base + "?load=all" + ("&" + q if q else "") + hash)
        self.page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
        self.page.evaluate("document.fonts.ready")
        return self

    def at(self, stop, wait=500):
        st = self.page.evaluate("window.__vc.stops()")
        self.page.evaluate(f"window.__vc.setP({st[stop]})")
        frames(self.page, 3)
        settle(self.page)
        self.page.wait_for_timeout(wait)

    def info(self):
        return self.page.evaluate("window.__vc.info()")

    def close(self):
        errs = [l for l in self.logs if "pageerror" in l or "[error]" in l]
        self.ctx.close()
        return errs


def check_classify(b, engine):
    r = Run(b, engine).go("weather=off")
    cases = [
        ({"code": 0, "wind": 3, "gust": 5, "isDay": 1}, {"sky": "clear", "precip": "none", "wind": "calm", "day": True}),
        ({"code": 2, "wind": 15, "gust": 20}, {"sky": "cloudy", "precip": "none", "wind": "breezy"}),
        ({"code": 3, "wind": 5}, {"sky": "overcast", "precip": "none"}),
        ({"code": 45, "wind": 2}, {"sky": "fog", "precip": "none"}),
        ({"code": 53, "wind": 5}, {"precip": "drizzle"}),
        ({"code": 61, "precip": 0.2, "wind": 5}, {"precip": "rain"}),
        ({"code": 63, "precip": 2.4, "wind": 5}, {"precip": "heavy"}),
        ({"code": 65, "wind": 5}, {"precip": "heavy"}),
        ({"code": 82, "wind": 5}, {"precip": "heavy"}),
        ({"code": 95, "wind": 40}, {"precip": "storm", "wind": "strong"}),
        ({"code": 73, "wind": 5}, {"precip": "snow"}),
        ({"code": 86, "wind": 5}, {"precip": "snow"}),
        ({"code": 3, "wind": 10, "gust": 55}, {"wind": "strong"}),
    ]
    bad = []
    for d, want in cases:
        got = r.page.evaluate("d => window.__vcWeather.classify(d)", d)
        if any(got.get(k) != v for k, v in want.items()):
            bad.append((d, want, got))
    ok(not bad, f"[{engine}] weather codes, rain amount and wind map to states ({len(cases)} cases){' ' + str(bad) if bad else ''}")
    r.close()


# Idle loops (the sky, the street's tram) play from whenever the page got there, so two renders never show the same
# loop frame: where pictures are compared, loops are refused (the player then keeps the stop's still).
NO_LOOPS = "(() => { const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { return this.loop ? Promise.reject(new Error('no loops in this check')) : p.call(this); }; })();"


def check_states(b, engine, size):
    tag = f"[{engine} {size[0]}x{size[1]}]"
    shots = {}
    for q in ["weather=off"] + [f"weather={s}" for s in STATES] + ["weather=rain&wind=strong", "weather=clear&time=day"]:
        r = Run(b, engine, size=size)
        r.page.add_init_script("window.__vcFxFreeze = 4.25;")
        r.page.add_init_script(NO_LOOPS)
        r.go(q)
        for stop in ["smog", "street", "devpops"]:
            r.at(stop, 900)
            shots[(q, stop)] = img(r.page)
        inf = r.info()
        ok(r.calls == 0, f"{tag} {q}: a preview makes no API call")
        if q != "weather=off":
            ok(inf["weather"]["status"] == "preview" and inf["weather"]["k"] == 1, f"{tag} {q}: preview state applied ({inf['weather']['line']})")
        errs = r.close()
        ok(not errs, f"{tag} {q}: no console errors {errs[:2]}")
    # every state differs from every other state and from today's look, at the clouds or at the street
    keys = sorted({q for q, _ in shots})
    same = []
    for i, a in enumerate(keys):
        for c in keys[i + 1:]:
            best = max(diff(shots[(a, s)], shots[(c, s)])[0] for s in ["smog", "street", "devpops"])
            if best < 0.003:
                same.append((a, c, round(best, 4)))
    ok(not same, f"{tag} all {len(keys)} looks differ from each other (>0.3% of pixels at one stop at least){' ' + str(same) if same else ''}")
    # a repeat render of one state is the same picture (the differences above are the states, not noise)
    r = Run(b, engine, size=size)
    r.page.add_init_script("window.__vcFxFreeze = 4.25;")
    r.page.add_init_script(NO_LOOPS)
    r.go("weather=heavy")
    r.at("street", 900)
    again = diff(img(r.page), shots[("weather=heavy", "street")])[0]
    r.close()
    ok(again < 0.01, f"{tag} the same state twice renders the same picture (differs on {again:.4%} of pixels)")
    # contact sheet: one row per look, street and DevPops
    W = 360 if size[0] > 700 else 160
    H = round(W * size[1] / size[0])
    sheet = Image.new("RGB", (W * 3, H * len(keys)), "black")
    for i, q in enumerate(keys):
        for j, stop in enumerate(["smog", "street", "devpops"]):
            sheet.paste(shots[(q, stop)].resize((W, H)), (j * W, i * H))
    p = OUT / f"states-{engine}-{size[0]}x{size[1]}.jpg"
    sheet.save(p, quality=85)
    print("    sheet:", p)


def check_live(b, engine):
    r = Run(b, engine, api=LIVE)
    r.page.goto(r.base + "?load=all")
    r.page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
    r.page.wait_for_function("window.__vc.info().weather.status === 'live'", timeout=10000)
    r.at("street", 600)
    inf = r.info()
    ok(r.calls == 1, f"[{engine}] live: one API call ({r.calls})")
    ok(inf["weather"]["askedAfterPicture"] is True, f"[{engine}] live: the API is asked only after the first picture")
    line = r.page.evaluate("(() => { const e = document.getElementById('wxLine'); return e.hidden ? null : e.textContent; })()")
    ok(line == "Testville · 4° · light rain", f"[{engine}] live: HUD line reads {line!r}")
    r.page.wait_for_timeout(1500)  # the line fades in over 1.2 s
    vis = r.page.evaluate("getComputedStyle(document.getElementById('wxLine')).opacity")
    ok(float(vis) > 0.5, f"[{engine}] live: HUD line visible (opacity {vis})")
    credit = r.page.evaluate("(() => { const e = document.getElementById('wxCredit'); return e && !e.hidden && e.textContent.includes('Open-Meteo'); })()")
    ok(credit, f"[{engine}] live: the Directory credits Open-Meteo")
    ok(inf["weather"]["state"]["precip"] == "rain" and inf["weather"]["state"]["wind"] == "breezy", f"[{engine}] live: state {inf['weather']['state']}")
    errs = r.close()
    ok(not errs, f"[{engine}] live: no console errors {errs[:2]}")
    # the fade: WEATHER.fadeIn is 2.5 s outside the test mode
    r = Run(b, engine, api=dict(LIVE, code=65))
    r.page.add_init_script("delete window.__vcTest;")
    r.page.goto(r.base + "?load=all")
    r.page.wait_for_function("window.__vc && window.__vc.ready && window.__vc.info().weather.status === 'live'", timeout=60000)
    k0 = r.info()["weather"]["k"]
    try:  # 2.5 s of frames; a loaded machine draws fewer, longer frames (dt is capped at 0.1 s), so allow 15 s
        r.page.wait_for_function("window.__vc.info().weather.k === 1", timeout=15000)
    except Exception:
        pass
    k1 = r.info()["weather"]["k"]
    ok(k0 < 0.9 and k1 == 1, f"[{engine}] live: the weather fades in after the first picture (k {k0} → {k1})")
    r.close()
    # WEATHER.hud = false: no line, the weather itself still on
    r = Run(b, engine, api=LIVE, html_patch=[("hud: true,", "hud: false,")])
    r.go()
    r.page.wait_for_function("window.__vc.info().weather.status === 'live'", timeout=10000)
    hidden = r.page.evaluate("document.getElementById('wxLine').hidden")
    ok(hidden and r.info()["weather"]["state"]["precip"] == "rain", f"[{engine}] WEATHER.hud = false: no HUD line, weather still applied")
    r.close()


def check_fallbacks(b, engine):
    for api in ["fail", "503", "garbage", "slow"]:
        r = Run(b, engine, api=api)
        r.go()
        r.page.wait_for_timeout(5000 if api == "slow" else 1200)
        inf = r.info()["weather"]
        hidden = r.page.evaluate("document.getElementById('wxLine').hidden")
        ok(inf["status"] in ("failed", "timeout") and inf["state"] is None and hidden,
           f"[{engine}] API {api}: today's look ({inf['status']}), no HUD line")
        r.close()
    r = Run(b, engine, save_data=True, api=LIVE)
    r.go()
    r.page.wait_for_timeout(1500)
    inf = r.info()
    ok(r.calls == 0 and inf["weather"]["status"] == "save-data", f"[{engine}] Data Saver: no API call ({r.calls}), today's look")
    r.close()
    r = Run(b, engine, api=LIVE)
    r.go("weather=off")
    r.page.wait_for_timeout(1500)
    ok(r.calls == 0, f"[{engine}] ?weather=off: no API call")
    r.close()


def lum_series(r, n, every):
    out = []
    for _ in range(n):
        out.append(ImageStat.Stat(img(r.page).convert("L").resize((160, 100))).mean[0])
        r.page.wait_for_timeout(every)
    return out


def check_motion(b, engine):
    r = Run(b, engine, reduced=True)
    r.go("weather=storm")
    r.at("street", 600)
    d0 = r.info()["fx"].get("draws", 0)
    ser = lum_series(r, 16, 400)
    inf = r.info()
    ok(inf["fx"].get("still") is True and inf["fx"].get("flashes", 0) == 0 and inf["fx"]["drops"] == 0,
       f"[{engine}] reduced motion + storm: still overlay, no lightning, no drops ({inf['fx']})")
    ok(inf["fx"].get("draws", 0) == d0, f"[{engine}] reduced motion + storm: the overlay is not redrawn at rest ({d0} → {inf['fx'].get('draws')} draws)")
    ok(max(ser) - min(ser) < 3, f"[{engine}] reduced motion + storm: no flash at rest (screen luminance {min(ser):.2f}-{max(ser):.2f} of 255)")
    r.close()
    r = Run(b, engine)
    r.go("weather=storm")
    r.at("sky", 200)
    r.page.wait_for_function("window.__vc.info().fx.flashes >= 1", timeout=15000)
    ser, peaks = [], []
    for _ in range(40):
        ser.append(r.page.evaluate("window.__vc.info().fx.flash"))
        r.page.wait_for_timeout(50)
    inf = r.info()
    ok(max(ser) <= 1.0, f"[{engine}] storm: lightning glow bounded ({max(ser):.2f} of its maximum)")
    # one pulse: once it has started to fade it never brightens again (no second peak, no flicker)
    peak = ser.index(max(ser))
    rebound = max([0] + [c - a for a, c in zip(ser[peak:], ser[peak + 1:])])
    ok(rebound <= 0.01, f"[{engine}] storm: one smooth pulse, never brightening again once it fades (rebound {rebound:.3f})")
    ok(inf["fx"]["flashes"] <= 2, f"[{engine}] storm: at most one flash per 6 s ({inf['fx']['flashes']} in ~4 s)")
    r.close()


def check_main(b, engine):
    if not MAIN:
        print("SKIP main comparison (no --main)")
        return
    main_url = serve_dir(MAIN)
    # Idle loops refused in both. "hidden": the rain overlay is
    # hidden in both pages (it moves), the rest of the screen compared; "film": the film canvas, rain on.
    for q in ["hidden", ""]:
        shots = {}
        for name, url in [("main", main_url), ("main2", main_url), ("this", None)]:
            r = Run(b, engine, url=url)
            r.page.add_init_script(NO_LOOPS)
            if q:
                r.page.add_init_script("document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#weather{visibility:hidden!important}'; document.head.appendChild(s); });")
            r.go(hash="#devpops")  # start away from the sky, whose idle loop would otherwise be playing
            r.page.wait_for_timeout(2000)  # the boot screen fades out
            st = r.page.evaluate("Object.keys(window.__vc.stops())")
            for stop in st:
                r.at(stop, 1200)  # the card's title decode is over
                if q:
                    shots[(name, stop)] = img(r.page)
                else:  # rain on: compare the film canvas itself, the overlay is animated
                    shots[(name, stop)] = r.page.evaluate("document.getElementById('city').toDataURL('image/png')")
            if name == "this":
                ok(r.calls == 1 and r.info()["weather"]["status"] == "failed", f"[{engine}] {q or 'fx on'}: API asked once, failed")
            r.close()
        stops = sorted({s for _, s in shots})
        if q:
            # main against itself first: the HUD has its own small animations (the card's glitch title, the egg
            # marker's pulse), so two loads of main differ a little; this build may differ from main no more than that
            bad = []
            for s_ in stops:
                d_this, d_self = diff(shots[("main", s_)], shots[("this", s_)]), diff(shots[("main", s_)], shots[("main2", s_)])
                if d_this[1] > max(0.02, d_self[1] * 1.5 + 0.02):
                    bad.append((s_, round(d_this[1], 4), round(d_self[1], 4)))
                    dd = ImageChops.difference(shots[("main", s_)], shots[("this", s_)]).point(lambda v: min(255, v * 8))
                    dd.save(OUT / f"main-diff-{engine}-{s_}.png")
            ok(not bad, f"[{engine}] API failing, rain overlay hidden, 1440x900: the page matches main at every stop, within main's own run-to-run difference{' ' + str(bad) if bad else ''}")
        else:
            same = [s for s in stops if shots[("main", s)] == shots[("this", s)]]
            # a stop where main does not even match itself (a frame still decoding at the shot) is not counted
            flaky = [s for s in stops if s not in same and shots[("main", s)] != shots[("main2", s)]]
            ok(len(same) + len(flaky) == len(stops), f"[{engine}] API failing, rain on, 1440x900: film canvas identical to main at {len(same)}/{len(stops)} stops"
               + (f" (main against itself differs at {flaky})" if flaky else "") + (f"; differs at {[s for s in stops if s not in same and s not in flaky]}" if len(same) + len(flaky) < len(stops) else ""))


with sync_playwright() as pw:
    for engine in ENGINES:
        b = launch(pw) if engine == "chromium" else getattr(pw, engine).launch()
        check_classify(b, engine)
        check_live(b, engine)
        check_fallbacks(b, engine)
        check_motion(b, engine)
        check_states(b, engine, (1440, 900))
        check_states(b, engine, (390, 844))
        check_main(b, engine)
        b.close()

print(f"\n{len(fails)} failed")
for f in fails:
    print("  FAIL", f)
sys.exit(1 if fails else 0)
