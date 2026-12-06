"""The tram Easter egg (src/js/12-egg.js, src/egg/): hotspot, deep link, ride, game, back to the city.

    python3 egg_check.py <outdir>

First, can it be found: at 1440x900, 1023x1179, 820x1180 (touch) and 412x915 (touch), at the street stop,
the marker stays wholly in the viewport through a whole tram pass, at least 44 px, opaque, on top and clear of
the HUD; rides on the tram while it is in view; nudges once a few seconds after arrival; is a gold ring that
contrasts with its centre; shows "Board the tram" on focus and hover; boards on a click or tap; and the
Directory's Night Line row boards too. Reduced motion: a static marker, and Tab + Enter board.
Then desktop (1440x900, mouse and keys) and phone (412x915, touch, swipes and the thumb pads). Checks that the
page loads no egg file before the tram is boarded, that the hotspot sits on the street stop only, is
keyboard-focusable and never stops the scroll ride, that on a phone it is a thumb-sized target over the
part of the passing tram in view, that ?egg=tram opens the ride and the game (an old &run=rail
too), that the canvas is scaled by a whole number, that the controls work and a run can be played, ended and
left, that "Back to the city" returns to the street stop, reduced motion, a localStorage that throws, and
0 console errors. The pixel effects: a hit is acted out (white frame, freeze, flare, sparks, the obstacle knocked
away, red edges), particles stay under their cap, the way back closes an iris; with reduced motion a hit has no
freeze, shake, flash or flare, nothing dims or flies, and the way back is immediate. The street: the lamp posts stand
whole on their feet while it scrolls (read off the canvas). The menu: a destination board hung on an overhead wire with
the real buttons laid exactly over the drawn neon ones; on a phone it hangs in the sky clear of the street, its buttons
thumb-sized, the pads lit, and JUMP starts the run; with reduced motion the board is simply there.
Screenshots land in <outdir>. Exits non-zero on a failure. EGG_SKIP_MARKER=1 skips the marker's timing checks (they
need an idle machine), for working on the game itself.
"""
import sys, os, pathlib, json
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


# The pixel effects, watched every frame: the most particles alive at once, and what was on in the frame of the
# first hit and of the game over (TramRun.fx()).
FXWATCH = """() => { const w = window.__fxw = { max: 0, hit: null, over: null }; let h = window.TramRun.state().hearts;
  const f = () => { const s = window.TramRun.state(), x = window.TramRun.fx(); if (!x) return;
    w.max = Math.max(w.max, x.parts);
    if (s.hearts < h && !w.hit) w.hit = { ...x, white: x.white };
    if (s.phase === 'over' && !w.over) w.over = x;
    h = s.hearts; if (s.phase !== 'closed') requestAnimationFrame(f); };
  requestAnimationFrame(f); }"""
FX_MAX = 260


def fx_seen(page, name, calm=False):
    """After a run ended by hits: the first hit was acted out (or, with reduced motion, kept calm), the particles stayed under the cap."""
    page.wait_for_function("window.__fxw.over", timeout=3000)
    w = page.evaluate("window.__fxw")
    hit = w["hit"] or {}
    if calm:
        ok(not hit.get("freeze") and not hit.get("shake") and not hit.get("vig") and not hit.get("white") and hit.get("flares") == 0 and hit.get("hud") == 0,
           f"{name}: reduced motion, a hit has no freeze, shake, flash or flare ({hit})")
        ok(w["max"] <= 12, f"{name}: reduced motion keeps the effects calm (at most {w['max']} particles)")
    else:
        ok(hit.get("freeze") and hit.get("white") and hit.get("flares", 0) >= 1 and hit.get("bodies", 0) >= 1 and hit.get("parts", 0) >= 10 and hit.get("vig"),
           f"{name}: a hit is acted out: white frame, freeze on contact, flare, sparks, the obstacle knocked away, red edges ({hit})")
        ok(w["max"] <= FX_MAX, f"{name}: particles stay under the cap ({w['max']} <= {FX_MAX})")


# The lamp posts stand whole: from under the lantern down to the pavement, every row of the post's column is
# darker than the wall beside it (the post was once cut in two, its top scrolling with the shopfronts and its foot
# with the road). TramRun.lamps() says where the posts are; the canvas says what is drawn there.
POLE = """() => { const c = document.querySelector('#tramRun canvas.tr-game'), g = c.getContext('2d'), W = c.width, out = [];
  const d = g.getImageData(0, 0, W, c.height).data, lum = (x, y) => { const i = (y * W + x) * 4; return 0.3 * d[i] + 0.55 * d[i + 1] + 0.15 * d[i + 2]; };
  const run = window.TramRun.layout().runX; // (the runner may stand in front of a post)
  for (const L of window.TramRun.lamps()) { if (L.x < 16 || L.x > W - 16 || Math.abs(L.x - run) < 26) continue; let n = 0; const bad = [];
    for (let y = L.head + 30; y <= L.foot; y++) { if (Math.abs(y - L.wire) <= 1) continue; n++;
      let mn = 1e9; const side = []; for (let x = L.x - 3; x <= L.x + 3; x++) mn = Math.min(mn, lum(x, y));
      for (let x = L.x - 14; x <= L.x + 14; x++) if (Math.abs(x - L.x) > 5) side.push(lum(x, y)); side.sort((a, b) => a - b);
      if (mn > 0.7 * side[side.length >> 1]) bad.push(y); }
    out.push({ x: L.x, rows: n, bad }); }
  return out; }"""


def poles_whole(page, name):
    seen, bad = 0, []
    for _ in range(8):
        for L in page.evaluate(POLE):
            seen += 1
            if len(L["bad"]) >= 3:  # (a spark or a drone can pass in front of a post for a row or two)
                bad.append(L)
        page.wait_for_timeout(300)
    ok(seen >= 3 and len(bad) <= 1, f"{name}: the lamp posts stand whole on their feet while the street scrolls ({seen} looks, broken: {bad[:2]})")


def menu_drawn(page, name, phone, h):
    """The menu is made of the game's art: a destination board hung on a wire, neon buttons drawn on the canvas with
    the real buttons laid exactly over them; on a phone it hangs in the sky over the street, which stays in view."""
    page.wait_for_function("window.TramRun.menu() && window.TramRun.menu().arrived", timeout=5000)
    m = page.evaluate("window.TramRun.menu()")
    ok(m["kind"] == "title" and m["board"] and m["board"]["wire"] < m["board"]["y"], f"{name}: the start menu is a destination board hung on an overhead wire ({m['board']})")
    off = max(max(abs(b["css"]["x"] - b["drawnCss"]["x"]), abs(b["css"]["y"] - b["drawnCss"]["y"])) for b in m["buttons"])
    ok(len(m["buttons"]) == 2 and off < 1.5, f"{name}: its buttons are drawn neon with the real buttons laid over them (off by {off:.2f} px)")
    if phone:
        ok(m["bottom"] <= m["street"] + 8 and m["pads"], f"{name}: on a phone the menu hangs in the sky (bottom {m['bottom']} above the street at {m['street']}) and the thumb pads are lit")
        ok(all(b["css"]["h"] >= 43.5 for b in m["buttons"]), f"{name}: the menu's buttons are thumb-sized ({[round(b['css']['h']) for b in m['buttons']]})")
    else:
        ok(m["bottom"] < m["kerb"] - 60, f"{name}: the menu leaves the street and the runner in view (bottom {m['bottom']}, kerb {m['kerb']})")


def play(page, name, s0):
    """The careful bot plays 160 m (obstacles can be cleared), then steers into trouble until the run ends."""
    page.evaluate(FXWATCH)
    page.evaluate(BOT)
    poles_whole(page, name)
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
    fx_seen(page, name)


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
    ok(hot.is_visible() and "Board the tram" in (hot.get_attribute("aria-label") or ""), f"{name}: a marker named \"Board the tram\" waits at the street stop")
    # with a street idle loop (tools/street_tram.py) the hotspot follows the passing tram; without one the
    # tram stands in the street still and the hotspot rests on it
    loop = page.evaluate("!!(window.__vc.info().idle || {}).street")
    if loop:
        page.wait_for_function("window.__vc.info().idle.street && window.__vc.info().idle.street.w === 1", timeout=T)
        page.wait_for_function("document.getElementById('tramEgg').classList.contains('live')", timeout=15000, polling=50)
        page.wait_for_function("Math.abs(window.__vc.info().idle.street.t - 4.4) < 0.15", timeout=15000, polling=16)
    else:
        page.wait_for_timeout(1200)
    box = hot.bounding_box()
    ok(box is not None and box["x"] + box["width"] / 2 < w and box["y"] < h * 0.8, f"{name}: the hotspot {'follows the tram while it passes' if loop else 'sits on the tram'} ({box})")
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
    ok(page.locator("#tramEgg").is_hidden() or (loop and not page.evaluate("document.getElementById('tramEgg').classList.contains('live')")), f"{name}: scrolling over the hotspot moves on down the street")
    page.evaluate(f"window.__vc.setP({S['street']})"); page.evaluate("window.__vc.settle(30000)"); page.wait_for_timeout(500)
    # 2. board: click the hotspot (desktop), or tap the tram's nose at the right edge while it passes (phone)
    y_before = page.evaluate("scrollY")
    if phone:
        if loop:
            page.wait_for_function("Math.abs(window.__vc.info().idle.street.t - 5.5) < 0.2 && document.getElementById('tramEgg').classList.contains('live')", timeout=20000, polling=16)
        else:
            page.wait_for_selector("#tramEgg", state="visible", timeout=5000)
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
    menu_drawn(page, name, phone, h)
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
    ok(page.evaluate("!!(window.TramRun.fx() && window.TramRun.fx().iris)"), f"{name}: on the way back the picture closes in on the runner (iris)")
    page.wait_for_function("!document.getElementById('tramRun') && !window.__vc.egg.held", timeout=5000)
    page.wait_for_timeout(300)
    ok(abs(page.evaluate("scrollY") - y_before) < 2 and abs(page.evaluate("window.__vc.info().p") - S["street"]) < 0.002, f"{name}: Back to the city returns to the street stop")
    ok(not page.evaluate("document.documentElement.classList.contains('locked')"), f"{name}: scrolling is unlocked again")
    if loop:
        page.wait_for_function("window.__vc.info().idle.street && window.__vc.info().idle.street.playing", timeout=10000)
        ok(True, f"{name}: the street comes back to life (idle loop plays again)")
    else:
        page.wait_for_selector("#tramEgg", state="visible", timeout=5000)
        ok(True, f"{name}: the marker is back on the tram")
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


# ---- the marker can be found: every test size, at the street stop ----
SIZES = [("desk", 1440, 900, False), ("tall", 1023, 1179, False), ("tablet", 820, 1180, True), ("phone", 412, 915, True)]

# pixels of the marker, from a screenshot of it: the golden ring against its dark inside, and how much of the ring is gold
RING = """async ([b64, s]) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data, k = c.width / s, R = s / 2;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = (i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
  const ring = [], inner = []; let gold = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const r = Math.hypot(x / k - R, y / k - R), i = (y * c.width + x) * 4;
    if (r >= R - 2 && r <= R - 0.5) { ring.push(L(i)); if (d[i] > 200 && d[i + 1] > 150 && d[i + 2] < 170) gold++; }
    else if (r >= R - 9 && r <= R - 5) inner.push(L(i));
  }
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const lr = med(ring), li = med(inner);
  return { contrast: +((Math.max(lr, li) + 0.05) / (Math.min(lr, li) + 0.05)).toFixed(2), gold: +(gold / ring.length).toFixed(2) };
}"""

MARK = """() => { const b = document.getElementById('tramEgg'); if (!b || b.hidden) return null;
  const r = b.getBoundingClientRect(), cs = getComputedStyle(b), dot = b.querySelector('.te-dot');
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  const rect = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().toJSON() : null; };
  return { x: r.x, y: r.y, w: r.width, h: r.height, op: +cs.opacity * +getComputedStyle(dot).opacity, vis: cs.visibility,
    hit: !!hit && b.contains(hit), live: b.classList.contains('live'), nudge: b.classList.contains('nudge'),
    t: window.__vc.info().idle.street ? window.__vc.info().idle.street.t : 0,
    hud: [rect('.top'), rect('#sheet'), rect('#rail')] }; }"""


def clear_of(m, r):
    return r is None or not r["width"] or m["x"] + m["w"] <= r["left"] or m["x"] >= r["right"] or m["y"] + m["h"] <= r["top"] or m["y"] >= r["bottom"]


def at_street(b, w, h, phone, reduced=False):
    ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2 if phone else 1, is_mobile=phone, has_touch=phone,
                        reduced_motion="reduce" if reduced else "no-preference")
    page = ctx.new_page()
    route(page, logs)
    reqs = []
    page.on("request", lambda r: reqs.append(r.url))
    page.goto(serve())
    page.wait_for_function("window.__vc && window.__vc.ready", timeout=T)
    page.evaluate(f"window.__vc.setP({page.evaluate('window.__vc.stops()')['street']})")
    page.evaluate("window.__vc.settle(30000)")
    page.reqs = reqs
    return ctx, page


def findable(b, name, w, h, phone):
    print(f"--- marker {name} {w}x{h}")
    ctx, page = at_street(b, w, h, phone)
    page.wait_for_selector("#tramEgg", state="visible", timeout=5000)
    # when the nudge first shows, in s after the marker did
    page.evaluate("""() => { const b = document.getElementById('tramEgg'), t0 = performance.now(); window.__nudgeAt = null;
      new MutationObserver(() => { if (window.__nudgeAt == null && b.classList.contains('nudge')) window.__nudgeAt = (performance.now() - t0) / 1000; })
        .observe(b, { attributes: true, attributeFilter: ['class'] }); }""")
    # about 10 s of the idle loop (a whole tram pass), sampled: on the rails, then on the tram, always whole, visible, uncovered and clear of the HUD
    loop = page.evaluate("!!(window.__vc.info().idle || {}).street")
    if loop:
        page.wait_for_function("window.__vc.info().idle.street && window.__vc.info().idle.street.w === 1", timeout=T)
    seen, bad, live = [], [], 0
    for i in range(110):
        m = page.evaluate(MARK)
        if m:
            seen.append(m)
            live += m["live"]
            inside = m["x"] >= 0 and m["y"] >= 0 and m["x"] + m["w"] <= w and m["y"] + m["h"] <= h
            if not (inside and m["w"] >= 44 and m["h"] >= 44 and m["op"] > 0.95 and m["vis"] == "visible" and m["hit"] and all(clear_of(m, r) for r in m["hud"])):
                bad.append({k: (round(v) if isinstance(v, float) else v) for k, v in m.items() if k != "hud"})
        if i == 25 and seen and not seen[-1]["live"]:
            page.screenshot(path=str(OUT / f"marker-{name}-{w}x{h}-rails.png"))
        page.wait_for_timeout(90)
    ok(len(seen) >= 105, f"{name}: the marker stays up at the street stop through a whole tram pass ({len(seen)}/110 samples)")
    ok(not bad, f"{name}: the marker is always wholly inside the {w}x{h} viewport, at least 44 px, opaque, on top and clear of the top bar, stop card and rail ({bad[:2]})")
    if loop:
        ok(live >= 10, f"{name}: the marker rides on the tram while it is in view ({live} samples)")
    else:
        spots = {(round(m["x"]), round(m["y"])) for m in seen}
        ok(len(spots) == 1, f"{name}: no idle loop, so the marker rests in one place, on the tram of the street still ({sorted(spots)[:3]})")
    nudge_at = page.evaluate("window.__nudgeAt")
    ok(nudge_at is not None and 1.5 < nudge_at < 5, f"{name}: a one-time nudge comes a few seconds after arriving ({nudge_at} s)")
    # its look: a golden ring that stands out from its dark centre
    page.wait_for_function("!document.getElementById('tramEgg').classList.contains('nudge')", timeout=10000)
    # between two passes, the marker waiting on the rails
    if loop:
        page.wait_for_function("(({ t }) => t > 0.4 && t < 2)(window.__vc.info().idle.street)", timeout=12000, polling=50)
    page.wait_for_timeout(400)
    m = page.evaluate(MARK)
    import base64
    png = page.screenshot(clip={"x": m["x"], "y": m["y"], "width": m["w"], "height": m["h"]})
    (OUT / f"marker-{name}-ring.png").write_bytes(png)
    px = page.evaluate(RING, [base64.b64encode(png).decode(), m["w"]])
    ok(px["contrast"] >= 3 and px["gold"] >= 0.5, f"{name}: the ring is gold and contrasts with its centre ({px})")
    tip = "() => { const t = document.querySelector('#tramEgg .te-tip'), r = t.getBoundingClientRect(); return { op: +getComputedStyle(t).opacity, txt: t.innerText.trim(), x0: r.left, x1: r.right }; }"
    ok(page.evaluate(tip)["op"] < 0.05, f"{name}: no label once the nudge is over")
    shows = "+getComputedStyle(document.querySelector('#tramEgg .te-tip')).opacity > 0.95"
    page.locator("#tramEgg").focus()
    try:
        page.wait_for_function(shows, timeout=3000)
    except Exception:
        pass
    tp = page.evaluate(tip)
    ok(tp["op"] > 0.95 and tp["txt"].lower() == "board the tram" and tp["x0"] >= 0 and tp["x1"] <= w, f"{name}: focus shows the label 'Board the tram', on screen ({tp})")
    if not phone:
        page.locator("#tramEgg").blur()
        if loop:
            page.wait_for_function("(({ t }) => t > 0.3 && t < 2.2)(window.__vc.info().idle.street)", timeout=12000, polling=50)
        page.wait_for_timeout(400)
        hb = page.locator("#tramEgg").bounding_box()
        page.mouse.move(hb["x"] + hb["width"] / 2, hb["y"] + hb["height"] / 2)
        try:
            page.wait_for_function(shows, timeout=3000)
        except Exception:
            pass
        ok(page.evaluate(tip)["op"] > 0.95, f"{name}: hovering shows the label")
    page.screenshot(path=str(OUT / f"marker-{name}-{w}x{h}-label.png"))
    ok(not [u for u in page.reqs if "/egg/" in u] and not page.evaluate("!!window.TramRun"), f"{name}: nothing of the game is fetched before boarding")
    # it boards: a tap on a touch screen, a click otherwise (on the resting marker: a riding one can move between
    # reading its box and the tap)
    if loop and phone:
        page.wait_for_function("(({ t }) => t > 0.3 && t < 2.2)(window.__vc.info().idle.street)", timeout=20000, polling=50)
        page.wait_for_timeout(300)
    hb = page.locator("#tramEgg").bounding_box()
    (page.touchscreen.tap if phone else page.mouse.click)(hb["x"] + hb["width"] / 2, hb["y"] + hb["height"] / 2)
    page.wait_for_function("window.TramRun && window.TramRun.state().ride !== undefined", timeout=T)
    ok(page.evaluate("document.documentElement.classList.contains('egg-on')"), f"{name}: {'tapping' if phone else 'clicking'} the marker starts the game")
    ctx.close()
    # the second way in: Directory → Night Line
    ctx, page = at_street(b, w, h, phone)
    page.evaluate(f"window.__vc.setP({page.evaluate('window.__vc.stops()')['devpops']})")
    press(page, phone, page.locator("#dirBtn"))
    row = page.locator(".dir-egg")
    row.scroll_into_view_if_needed()
    ok(row.is_visible() and "night line" in row.inner_text().lower() and "tram game" in row.inner_text().lower(), f"{name}: the Directory lists Night Line, the hidden tram game")
    page.screenshot(path=str(OUT / f"marker-{name}-{w}x{h}-directory.png"))
    ok(not [u for u in page.reqs if "/egg/" in u], f"{name}: opening the Directory fetches nothing of the game")
    press(page, phone, page.locator("#dirEgg"))
    page.wait_for_function("window.TramRun && window.TramRun.state().ride !== undefined", timeout=T)
    ok(page.evaluate("document.getElementById('directory').hidden && document.documentElement.classList.contains('egg-on')"), f"{name}: Directory → Board the tram closes the Directory and starts the game")
    ctx.close()


def still_marker(b):
    """Reduced motion: no pulse, no bounce, a static marker; the keyboard boards with Enter."""
    ctx, page = at_street(b, 1023, 1179, False, reduced=True)
    page.wait_for_selector("#tramEgg", state="visible", timeout=5000)
    page.wait_for_function("document.getElementById('tramEgg').classList.contains('nudge')", timeout=8000)
    anims = page.evaluate("document.getAnimations().filter((a) => a.effect && a.effect.target && (a.effect.target.closest ? a.effect.target.closest('#tramEgg') : a.effect.target === document.querySelector('#tramEgg .te-dot'))).length")
    pseudo = page.evaluate("getComputedStyle(document.querySelector('#tramEgg .te-dot'), '::before').animationName + '|' + getComputedStyle(document.querySelector('#tramEgg .te-dot')).animationName")
    ok(anims == 0 and pseudo == "none|none", f"reduced motion: the marker does not pulse or bounce ({anims} animations, {pseudo})")
    page.screenshot(path=str(OUT / "marker-reduced-1023x1179.png"))
    page.keyboard.press("Tab")
    for _ in range(30):
        if page.evaluate("document.activeElement && document.activeElement.id") == "tramEgg":
            break
        page.keyboard.press("Tab")
    ok(page.evaluate("document.activeElement && document.activeElement.id") == "tramEgg", "keyboard: Tab reaches the marker")
    page.keyboard.press("Enter")
    page.wait_for_function("window.TramRun && window.TramRun.state().phase !== undefined", timeout=T)
    ok(page.evaluate("document.documentElement.classList.contains('egg-on')"), "keyboard: Enter on the marker starts the game")
    ctx.close()


with sync_playwright() as pw:
    b = launch(pw)
    if not os.environ.get("EGG_SKIP_MARKER"):  # (the marker's timings need an idle machine)
        for sz in SIZES:
            findable(b, *sz)
        still_marker(b)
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
    m = page.evaluate("window.TramRun.menu()")
    ok(m and m["arrived"], "reduced motion: the menu's board is simply there (nothing rides in, rolls or sparks)")
    # reduced motion in play: calm effects, and the run still ends the same way
    page.keyboard.press("Enter"); phase_is(page, "run", 3000)
    page.evaluate(FXWATCH)
    page.evaluate("localStorage.setItem('vc-tram-best', '1')")
    end_run(page)
    fx_seen(page, "reduced", calm=True)
    ok(st(page)["hearts"] == 0 and page.evaluate("window.TramRun.fx().dim") == 0, "reduced motion: the run ends, no dimming, no confetti for the new best")
    page.get_by_role("button", name="Back to the city").click()
    page.wait_for_function("!document.getElementById('tramRun')", timeout=1000)
    ok(True, "reduced motion: Back to the city closes at once (no iris)")
    ctx.close()
    # a localStorage that throws: the game still runs and ends
    ctx, page = deep(b, "nostore", 412, 915, True, broken_storage=True)
    phase_is(page, "title", 20000)
    page.wait_for_function("window.TramRun.pads().length === 2", timeout=5000)
    jp = [p for p in page.evaluate("window.TramRun.pads()") if p["act"] == "jump"][0]
    page.touchscreen.tap(jp["x"], jp["y"]); phase_is(page, "run", 3000)
    ok(True, "phone: on the start screen the lit JUMP pad starts the run")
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

sizes = {str(p.relative_to(DIST / "egg")): p.stat().st_size for p in sorted((DIST / "egg").rglob("*")) if p.is_file() and p.suffix != ".md"}  # the licence notice is never fetched
print("egg files:", json.dumps(sizes), f"total {sum(sizes.values()) / 1024:.1f} KB")
print(f"boarding downloads {sum(sizes.values()) / 1024:.1f} KB in {len(sizes)} files (pixel art {sum(v for k, v in sizes.items() if k.startswith('px/')) / 1024:.1f} KB)")
errs = [l for l in logs if "error" in l.lower()]
print("console errors:", len(errs)); [print("  ", e[:300]) for e in errs[:10]]
print("ALL PASS (egg)" if not fails and not errs else f"{len(fails)} FAILED")
sys.exit(1 if fails or errs else 0)
