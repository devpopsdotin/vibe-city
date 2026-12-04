"""The tram Easter egg (src/js/12-egg.js, src/egg/): hotspot, deep link, ride, game, back to the city.

    python3 egg_check.py <outdir>

Desktop (1440x900, mouse and keys) and phone (412x915, touch, swipes and the thumb pads). Checks that the
page loads no egg file before the tram is boarded, that the hotspot sits on the street stop only, is
keyboard-focusable and never stops the scroll ride, that on a phone it is a thumb-sized target over the
part of the passing tram in view, that ?egg=tram opens the ride and the game (an old &run=rail
too), that the canvas is scaled by a whole number, that the controls work and a run can be played, ended and
left, that "Back to the city" returns to the street stop, reduced motion, a localStorage that throws, and
0 console errors. Screenshots land in <outdir>. Exits non-zero on a failure.
"""
import sys, pathlib, json
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve, launch, DIST
from playwright.sync_api import sync_playwright

OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
logs, fails = [], []
T = 60000


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def st(page):
    return page.evaluate("window.TramRun ? (({ frameMs, ...s }) => s)(window.TramRun.state()) : null")


def phase_is(page, ph, timeout=T):
    page.wait_for_function(f"window.TramRun && window.TramRun.state().phase === '{ph}'", timeout=timeout)


def waitn(page, key, n):
    try:
        page.wait_for_function(f"window.TramRun.state().{key} >= {n}", timeout=3000)
        return True
    except Exception:
        print("   state:", st(page))
        return False


# Hands off: the next barrier or drone hits, and the run ends.
CRASH = "() => clearInterval(window.__bot)"


def end_run(page):
    page.evaluate(CRASH)
    phase_is(page, "over", 240000)
    page.evaluate("clearInterval(window.__bot)")


# Plays like a careful visitor: jumps barriers and puddles, slides under drones.
BOT = """() => { window.__bot = setInterval(() => {
  const s = window.TramRun.state(); if (s.phase !== 'run') return;
  const near = window.TramRun.peek(s.speed * 0.5).filter((e) => e.dz > 0).sort((a, b) => a.dz - b.dz)[0];
  if (!near) return;
  if ((near.type === 'barrier' || near.type === 'puddle') && near.dz < s.speed * 0.3 && s.y === 0) window.TramRun.act('jump');
  if (near.type === 'drone' && near.dz < s.speed * 0.3 && !s.slide && s.y === 0) window.TramRun.act('slide');
}, 16); }"""


def swipe(page, cdp, x0, y0, x1, y1):
    pts = [(x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6) for k in range(7)]
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": pts[0][0], "y": pts[0][1]}]})
    for x, y in pts[1:]:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})


def press(page, phone, loc):
    loc.tap() if phone else loc.click()


def pixel_canvas(page, name):
    """The game draws on a small canvas scaled up by a whole number, pixelated."""
    r = page.evaluate("""() => { const c = document.querySelector('#tramRun canvas.tr-game'), s = window.TramRun.state();
      return { w: c.width, h: c.height, cssW: c.getBoundingClientRect().width, ir: getComputedStyle(c).imageRendering, scale: s.scale, dpr: devicePixelRatio, vw: innerWidth }; }""")
    k = r["cssW"] * r["dpr"] / r["w"]
    ok(abs(k - round(k)) < 0.01 and round(k) == r["scale"] and r["ir"] in ("pixelated", "crisp-edges") and r["w"] <= 640, f"{name}: a {r['w']}x{r['h']} canvas shown at a whole {r['scale']}x scale, pixelated ({r})")


def landed(page):
    """Wait for the runner to touch down: y stays 0 for the frame after a jump starts, so first wait to leave the ground."""
    try:
        page.wait_for_function("window.TramRun.state().y > 0", timeout=600)
    except Exception:
        pass
    page.wait_for_function("window.TramRun.state().y === 0", timeout=5000)
    page.wait_for_timeout(80)


def controls(page, ctx, name, phone, w, h):
    if phone:
        cdp = ctx.new_cdp_session(page)
        landed(page)
        j0, s0_ = st(page)["jumps"], st(page)["slides"]
        swipe(page, cdp, w * 0.6, h * 0.4, w * 0.3, h * 0.4); page.wait_for_timeout(150)
        swipe(page, cdp, w * 0.3, h * 0.4, w * 0.6, h * 0.4); page.wait_for_timeout(150)
        ok(st(page)["jumps"] == j0 and st(page)["slides"] == s0_, f"{name}: sideways swipes do nothing")
        swipe(page, cdp, w * 0.5, h * 0.55, w * 0.5, h * 0.3)
        ok(waitn(page, "jumps", j0 + 1), f"{name}: swipe up jumps")
        landed(page)
        swipe(page, cdp, w * 0.5, h * 0.3, w * 0.5, h * 0.55)
        ok(waitn(page, "slides", s0_ + 1), f"{name}: swipe down slides")
        page.wait_for_function("!window.TramRun.state().slide", timeout=5000)
        page.touchscreen.tap(w * 0.5, h * 0.4)
        ok(waitn(page, "jumps", j0 + 2), f"{name}: a tap jumps")
        landed(page)
        pads = {p["act"]: p for p in page.evaluate("window.TramRun.pads()")}
        ok(set(pads) == {"jump", "slide"} and all(p["y"] > h * 0.7 for p in pads.values()), f"{name}: JUMP and SLIDE pads under the street ({pads})")
        page.touchscreen.tap(pads["jump"]["x"], pads["jump"]["y"])
        ok(waitn(page, "jumps", j0 + 3), f"{name}: the JUMP pad jumps")
        landed(page)
        page.touchscreen.tap(pads["slide"]["x"], pads["slide"]["y"])
        ok(waitn(page, "slides", s0_ + 2), f"{name}: the SLIDE pad slides")
        page.wait_for_function("!window.TramRun.state().slide", timeout=5000)
        return
    ok(page.evaluate("window.TramRun.pads().length") == 0, f"{name}: no thumb pads on a landscape screen")
    page.wait_for_function("window.TramRun.state().y === 0", timeout=5000)
    j0, s0_ = st(page)["jumps"], st(page)["slides"]
    page.keyboard.press("ArrowLeft"); page.keyboard.press("KeyD"); page.wait_for_timeout(150)
    ok(st(page)["jumps"] == j0 and st(page)["slides"] == s0_ and st(page)["phase"] == "run", f"{name}: ← and D do nothing (one track)")
    page.keyboard.press("Space")
    ok(waitn(page, "jumps", j0 + 1), f"{name}: Space jumps")
    landed(page)
    page.keyboard.press("ArrowUp")
    up = waitn(page, "jumps", j0 + 2)
    if not up:  # a press while still in the air is ignored by design; land and try once more
        landed(page)
        page.keyboard.press("ArrowUp"); up = waitn(page, "jumps", j0 + 2)
    ok(up, f"{name}: ↑ jumps")
    landed(page)
    page.keyboard.press("ArrowDown")
    ok(waitn(page, "slides", s0_ + 1), f"{name}: ↓ slides")
    page.wait_for_timeout(500)
    page.keyboard.press("KeyP")
    phase_is(page, "paused", 2000)
    d0 = st(page)["dist"]; page.wait_for_timeout(500)
    ok(st(page)["dist"] == d0, f"{name}: P pauses the run")
    page.keyboard.press("Escape")
    phase_is(page, "run", 2000)
    ok(True, f"{name}: Escape resumes")


def play(page, name, s0):
    """The careful bot plays 160 m (obstacles can be cleared), then steers into trouble until the run ends."""
    page.evaluate(BOT)
    h0, d0 = st(page)["hearts"], st(page)["dist"]
    page.wait_for_function(f"window.TramRun.state().dist > {d0 + 160} || window.TramRun.state().phase !== 'run'", timeout=120000)
    s1 = st(page)
    page.screenshot(path=str(OUT / f"{NAME[0]}-4-run.png"))
    ok(s1["phase"] == "run" and s1["hearts"] >= h0 - 1, f"{name}: jumping and sliding clears the obstacles ({s1})")
    ok(s1["speed"] > s0["speed"], f"{name}: the speed rises ({s0['speed']} → {s1['speed']})")
    end_run(page)
    page.wait_for_timeout(700)
    s2 = st(page)
    page.screenshot(path=str(OUT / f"{NAME[0]}-5-over.png"))
    best = page.evaluate("localStorage.getItem('vc-tram-best')")
    ok(s2["hearts"] == 0 and best is not None and int(best) >= s2["score"] > 0, f"{name}: the run ends, its best score kept ({s2['score']}, best {best})")


NAME = [""]
EGG_FILES = ["egg.json", "interior.webp", "side-facade.png", "side-far.png", "side-ground.png", "side-sprites.json", "side-sprites.png", "tram-run.js"]

def device(b, name, w, h, phone):
    print(f"--- {name} {w}x{h}")
    NAME[0] = name
    ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2 if phone else 1, is_mobile=phone, has_touch=phone)
    page = ctx.new_page()
    route(page, logs)
    page.on("requestfailed", lambda r: print("   request failed:", r.url, r.failure))
    reqs = []
    page.on("request", lambda r: reqs.append(r.url))
    egg_reqs = lambda: [u for u in reqs if "/egg/" in u]
    # 1. a normal visit: no egg file is fetched, the hotspot shows at the street stop only
    page.goto(serve())
    page.wait_for_function("window.__vc && window.__vc.ready", timeout=T)
    S = page.evaluate("window.__vc.stops()")
    page.evaluate(f"window.__vc.setP({S['devpops']})"); page.evaluate("window.__vc.settle(30000)"); page.wait_for_timeout(400)
    ok(page.locator("#tramEgg").is_hidden(), f"{name}: no hotspot away from the street stop")
    page.evaluate(f"window.__vc.setP({S['street']})"); page.evaluate("window.__vc.settle(30000)"); page.wait_for_timeout(400)
    hot = page.locator("#tramEgg")
    ok(hot.is_visible() and hot.get_attribute("aria-label") and not hot.inner_text().strip(), f"{name}: a hotspot with an accessible name and no visible label waits at the street stop")
    page.wait_for_function("window.__vc.info().idle.street && window.__vc.info().idle.street.w === 1", timeout=T)
    page.wait_for_function("document.getElementById('tramEgg').classList.contains('live')", timeout=15000, polling=50)
    page.wait_for_function("Math.abs(window.__vc.info().idle.street.t - 4.4) < 0.15", timeout=15000, polling=16)
    box = hot.bounding_box()
    ok(box is not None and box["x"] + box["width"] / 2 < w and box["y"] < h * 0.8, f"{name}: the hotspot follows the tram while it passes ({box})")
    if phone:
        ok(box["width"] >= 64 and box["x"] >= -8 and box["x"] + box["width"] <= w + 8,  # (its size eases, so allow a few px)
           f"{name}: on a touch screen the target over the passing tram is thumb-sized and wholly on screen ({box})")
    else:
        ok(44 <= box["width"] <= 150, f"{name}: on desktop the ring keeps its size ({box})")
    page.screenshot(path=str(OUT / f"{name}-1-hotspot.png"))
    ok(not egg_reqs() and not page.evaluate("!!window.TramRun"), f"{name}: the page loads no egg file and no game code before boarding")
    hot.focus()
    ok(page.evaluate("document.activeElement && document.activeElement.id") == "tramEgg", f"{name}: the hotspot takes keyboard focus")
    # the ride is never blocked: scrolling past the stop still works with the hotspot up
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2) if not phone else None
    page.mouse.wheel(0, 600) if not phone else page.evaluate("window.scrollBy(0, 600)")
    page.wait_for_function(f"window.__vc.info().p > {S['street']} + 0.004", timeout=8000)
    ok(page.locator("#tramEgg").is_hidden() or not page.evaluate("document.getElementById('tramEgg').classList.contains('live')"), f"{name}: scrolling over the hotspot moves on down the street")
    page.evaluate(f"window.__vc.setP({S['street']})"); page.evaluate("window.__vc.settle(30000)"); page.wait_for_timeout(500)
    # 2. board: click the hotspot (desktop), or tap the tram's nose at the right edge while it passes (phone)
    y_before = page.evaluate("scrollY")
    if phone:
        page.wait_for_function("Math.abs(window.__vc.info().idle.street.t - 5.5) < 0.2 && document.getElementById('tramEgg').classList.contains('live')", timeout=20000, polling=16)
        hb = page.locator("#tramEgg").bounding_box()
        page.touchscreen.tap(hb["x"] + hb["width"] * 0.7, hb["y"] + hb["height"] / 2)
    else:
        page.locator("#tramEgg").click()
    page.wait_for_function("window.TramRun && window.TramRun.state().ride", timeout=T)
    page.wait_for_timeout(700)
    page.screenshot(path=str(OUT / f"{name}-2-ride.png"))
    page.wait_for_function("window.TramRun && window.TramRun.state().score !== undefined", timeout=T)
    got = sorted(u.rsplit("/", 1)[-1] for u in egg_reqs())
    ok(got == EGG_FILES, f"{name}: boarding fetches the game and its art {got}")
    ok(page.evaluate("document.documentElement.classList.contains('locked') && window.__vc.egg.held"), f"{name}: the city is paused and locked under the game")
    if phone:
        page.touchscreen.tap(w / 2, h / 2)
    else:
        page.keyboard.press("Space")
    phase_is(page, "title", 3000)
    ok(True, f"{name}: the ride is skippable")
    page.wait_for_timeout(600)
    page.screenshot(path=str(OUT / f"{name}-3-title.png"))
    # 3. the run: one Start button; jump, slide, pause; sideways swipes and arrows do nothing
    ok(page.get_by_role("button", name="Start").is_visible() and page.locator(".tr-panel .tr-btn.go").count() == 1, f"{name}: the start screen offers one Start button")
    if phone:
        page.get_by_role("button", name="Start").tap()
    else:
        page.keyboard.press("Enter")
    phase_is(page, "run", 5000)
    s0 = st(page)
    ok(s0["hearts"] == 3, f"{name}: a run starts with three hearts")
    pixel_canvas(page, name)
    controls(page, ctx, name, phone, w, h)
    play(page, name, s0)
    ok(page.get_by_role("button", name="Run again").is_visible() and page.get_by_role("button", name="Back to the city").is_visible(), f"{name}: game over offers Run again and Back to the city")
    (page.get_by_role("button", name="Run again").tap() if phone else page.get_by_role("button", name="Run again").click())
    phase_is(page, "run", 3000)
    ok(st(page)["hearts"] == 3 and st(page)["score"] < 20, f"{name}: Run again starts a fresh run")
    # 6. back to the city, at the stop the visitor left
    if phone:
        page.locator(".tr-tools .tr-btn", has_text="Pause").tap()
    else:
        page.locator(".tr-tools .tr-btn", has_text="Pause").click()
    phase_is(page, "paused", 2000)
    (page.get_by_role("button", name="Back to the city").tap() if phone else page.get_by_role("button", name="Back to the city").click())
    page.wait_for_function("!document.getElementById('tramRun') && !window.__vc.egg.held", timeout=5000)
    page.wait_for_timeout(300)
    ok(abs(page.evaluate("scrollY") - y_before) < 2 and abs(page.evaluate("window.__vc.info().p") - S["street"]) < 0.002, f"{name}: Back to the city returns to the street stop")
    ok(not page.evaluate("document.documentElement.classList.contains('locked')"), f"{name}: scrolling is unlocked again")
    page.wait_for_function("window.__vc.info().idle.street && window.__vc.info().idle.street.playing", timeout=10000)
    ok(True, f"{name}: the street comes back to life (idle loop plays again)")
    ctx.close()


def deep(b, name, w, h, phone, reduced=False, broken_storage=False, query="?egg=tram"):
    ctx = b.new_context(viewport={"width": w, "height": h}, is_mobile=phone, has_touch=phone, reduced_motion="reduce" if reduced else "no-preference")
    page = ctx.new_page()
    route(page, logs)
    page.on("requestfailed", lambda r: print("   request failed:", r.url, r.failure))
    if broken_storage:
        page.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } });")
    reqs = []
    page.on("request", lambda r: reqs.append(r.url))
    page.goto(serve() + query)
    page.wait_for_function("window.TramRun", timeout=T)
    page.reqs = reqs
    return ctx, page


with sync_playwright() as pw:
    b = launch(pw)
    device(b, "desk", 1440, 900, False)
    device(b, "phone", 412, 915, True)
    # deep link, played through on its own: the ride ends by itself, the run ends, back to the street
    ctx, page = deep(b, "deep", 1440, 900, False)
    page.wait_for_function("window.TramRun.state().ride", timeout=T)
    phase_is(page, "title", 20000)
    ok(abs(page.evaluate("window.__vc.info().p") - page.evaluate("window.__vc.stops().street")) < 0.002, "?egg=tram lands on the street stop and opens the ride, which ends by itself")
    page.keyboard.press("Enter"); phase_is(page, "run", 3000)
    end_run(page)
    page.get_by_role("button", name="Back to the city").click()
    page.wait_for_function("!document.getElementById('tramRun')", timeout=5000)
    ok("egg=" not in page.url and abs(page.evaluate("window.__vc.info().p") - page.evaluate("window.__vc.stops().street")) < 0.002, f"?egg=tram: back to the city drops the parameter and stays on the street ({page.url})")
    ctx.close()
    # an old ?egg=tram&run=rail link (the rail run is gone): the run opens as usual, no error, nothing extra fetched
    for w_, h_, phone_ in ((1440, 900, False), (412, 915, True)):
        nm = "deep-rail-" + ("phone" if phone_ else "desk")
        ctx, page = deep(b, nm, w_, h_, phone_, query="?egg=tram&run=rail")
        phase_is(page, "title", 20000)
        files = sorted({u.rsplit("/", 1)[-1] for u in page.reqs if "/egg/" in u})
        ok(files == EGG_FILES, f"{nm}: ?egg=tram&run=rail falls back to the run ({files})")
        press(page, phone_, page.get_by_role("button", name="Start"))
        phase_is(page, "run", 5000)
        pixel_canvas(page, nm)
        press(page, phone_, page.locator(".tr-tools .tr-btn", has_text="Pause")); phase_is(page, "paused", 2000)
        press(page, phone_, page.get_by_role("button", name="Back to the city"))
        page.wait_for_function("!document.getElementById('tramRun')", timeout=5000)
        ok("run=" not in page.url and "egg=" not in page.url, f"{nm}: back to the city drops ?egg and &run ({page.url})")
        ctx.close()
    # reduced motion: no animated ride, straight to the game's title
    ctx, page = deep(b, "reduced", 1280, 800, False, reduced=True)
    phase_is(page, "title", 20000)
    ok(page.locator(".tr-ride").count() == 0, "reduced motion skips the animated ride and offers the game")
    ctx.close()
    # a localStorage that throws: the game still runs and ends
    ctx, page = deep(b, "nostore", 412, 915, True, broken_storage=True)
    phase_is(page, "title", 20000)
    page.locator(".tr-btn.go").tap(); phase_is(page, "run", 3000)
    end_run(page)
    ok(st(page)["best"] == 0, "a localStorage that throws: the run ends without errors (best not kept)")
    ctx.close()
    # sound: the game's button is the site's sound setting
    ctx, page = deep(b, "sound", 1280, 800, False)
    phase_is(page, "title", 20000)
    page.keyboard.press("Enter"); phase_is(page, "run", 3000)
    page.locator(".tr-tools .tr-btn", has_text="Sound").click()
    page.wait_for_timeout(300)
    ok(page.evaluate("localStorage.getItem('vc-sound')") == "1" and page.locator("#soundBtn").get_attribute("aria-pressed") == "true", "the game's sound button turns the site's sound on (and is remembered)")
    page.keyboard.press("KeyM"); page.wait_for_timeout(300)
    ok(page.evaluate("localStorage.getItem('vc-sound')") == "0", "M mutes it again")
    ctx.close()
    b.close()

sizes = {str(p.relative_to(DIST / "egg")): p.stat().st_size for p in sorted((DIST / "egg").rglob("*")) if p.is_file()}
print("egg files:", json.dumps(sizes), f"total {sum(sizes.values()) / 1024:.1f} KB")
print(f"boarding downloads {sum(sizes.values()) / 1024:.1f} KB in {len(sizes)} files (pixel art {sum(v for k, v in sizes.items() if k.startswith('px/')) / 1024:.1f} KB)")
errs = [l for l in logs if "error" in l.lower()]
print("console errors:", len(errs)); [print("  ", e[:300]) for e in errs[:10]]
print("ALL PASS (egg)" if not fails and not errs else f"{len(fails)} FAILED")
sys.exit(1 if fails or errs else 0)
