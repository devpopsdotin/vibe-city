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
the real buttons laid exactly over the drawn neon ones; it hangs over the shops, clear of the street, its buttons
thumb-sized, the pads lit, and JUMP starts the run; with reduced motion the board is simply there.
Before all that, in Chromium and WebKit on a phone and a desktop size, the water is measured on the real canvas
(street(): size, contrast with the stones, its own shape in three greys, a lamp mirrored right under itself, movement,
how soon and how often it is in view), the courier against what is round them, the input buffer and the two jump
heights; the squash and stretch of a jump (squash_reads: how much taller the first frame in the air and how much lower
the frame of contact is on a phone, the feet on the ground line, normal again within 13 frames) and trying another
runner (hero_param: &hero=N, and the courier when its files are no good); at four sizes the time there is to react; and on the files the palette and the weight of boarding.
Numbers and canvases land in <outdir>/water-*. EGG_ONLY_STREET=1 runs just these.
Screenshots land in <outdir>. Exits non-zero on a failure, and when fewer results came than EXPECT says.
--leave-out=findable,still_marker leaves the marker's timing checks out (they need an idle machine). It takes whole group
names only (the first word of a name in EXPECT), and an unknown name stops the run before it starts; any other group that
does not run is a FAIL. EGG_ONLY_STREET=1 is for working on the street only and is never a full run.
"""
import sys, os, pathlib, json, functools
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve, launch, DIST
import socketserver
socketserver.TCPServer.request_queue_size = 64  # (the default queue of 5 drops requests when a page asks for everything at once)
from playwright.sync_api import sync_playwright

OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
# --leave-out=findable,still_marker: groups left out of this run on purpose, by their whole name (checked against EXPECT
# below); any other group that does not run is a FAIL
LEAVE = [x for a in sys.argv[2:] if a.startswith("--leave-out=") for x in a.split("=", 1)[1].split(",") if x]
logs, fails = [], []
T = 60000
counted = [0]  # results given so far


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg, flush=True)
    counted[0] += 1
    if not cond:
        fails.append(msg)


def st(page):
    return page.evaluate("window.TramRun ? (({ frameMs, ...s }) => s)(window.TramRun.state()) : null")


def wait(page, js, what, timeout=T, polling="raf"):
    """Waits for something that must come true. If it does not, that is a FAIL like any other, and the checks go on."""
    try:
        page.wait_for_function(js, timeout=timeout, polling=polling); return True
    except Exception as e:
        ok(False, f"{what} (waited {timeout / 1000:g} s: {str(e).splitlines()[0][:90]})"); return False


# How many results each group gives when all of it runs (EGG_COUNTS=1 prints the table anew). A group that stops half
# way gives fewer: that is a FAIL of its own, so a run that lost checks can never read as all passed.
EXPECT = {
    "files_check": 14, "reaction": 4, "menus_clear": 8, "late_taps chromium": 10, "straddle chromium": 8,
    "drawn_first chromium": 8, "boardings chromium": 1, "low_windows chromium": 41, "ducks chromium": 12, "menu_marks chromium": 5,
    "slow_line chromium": 6, "turned chromium": 2, "street chromium phone 412 915": 13,
    "street chromium desktop 1440 900": 12, "squash_reads chromium": 18, "couriers chromium": 101,
    "choosing chromium": 13, "hero_param chromium": 11, "late_taps webkit": 10, "straddle webkit": 6,
    "drawn_first webkit": 8, "boardings webkit": 1, "low_windows webkit": 41, "ducks webkit": 12, "menu_marks webkit": 5,
    "slow_line webkit": 6, "turned webkit": 2, "street webkit phone 412 915": 13,
    "street webkit desktop 1440 900": 12, "squash_reads webkit": 18, "couriers webkit": 101, "choosing webkit": 13,
    "hero_param webkit": 11, "findable desk 1440 900": 13, "findable tall 1023 1179": 13,
    "findable tablet 820 1180": 12, "findable phone 412 915": 12, "still_marker": 3, "device desk 1440 900": 38,
    "device phone 412 915": 40, "deep_link": 2, "old_link": 6, "calm": 6, "no_store": 2, "sound": 2
}  # 695 in all
ran = {}
GROUPS = {k.split()[0] for k in EXPECT}  # the names --leave-out= takes
if set(LEAVE) - GROUPS:
    print(f"--leave-out= takes whole group names; not a group: {sorted(set(LEAVE) - GROUPS)}. The groups: {', '.join(sorted(GROUPS))}"); sys.exit(2)


def section(fn, *a):
    """One group of checks. Whatever stops it half way is a FAIL, and the next group still runs."""
    name = " ".join([fn.__name__] + [str(q) for q in a if isinstance(q, (str, int)) and not isinstance(q, bool)]); n0 = counted[0]
    if fn.__name__ in LEAVE:
        print(f"   ({name}: left out by name)"); return
    try:
        fn(*a)
    except Exception as e:
        import traceback
        at = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename.endswith("egg_check.py")]
        ok(False, f"{name}: stopped at line {at[-1] if at else '?'}: {str(e).splitlines()[0][:160]}")
    got = ran[name] = counted[0] - n0
    if name in EXPECT and got < EXPECT[name]:
        ok(False, f"{name}: only {got} of its {EXPECT[name]} checks gave a result")
    elif name not in EXPECT:
        print(f"   ({name}: {got} results; not in EXPECT)")


def phase_is(page, ph, timeout=T):
    page.wait_for_function(f"window.TramRun && window.TramRun.state().phase === '{ph}'", timeout=timeout)
    if ph in ("title", "paused", "over"):  # (a menu that has just come up takes no press for a second)
        page.wait_for_function("window.TramRun.menu() && window.TramRun.menu().ready", timeout=6000)


def waitn(page, key, n):
    try:
        page.wait_for_function(f"window.TramRun.state().{key} >= {n}", timeout=3000)
        return True
    except Exception:
        print("   state:", st(page))
        return False


# Hands off: the next barriers and signs hit, and the run ends.
CRASH = "() => clearInterval(window.__bot)"


def end_run(page):
    page.evaluate(CRASH)
    phase_is(page, "over", 240000)
    page.evaluate("clearInterval(window.__bot)")


# Plays like a careful visitor: jumps the barriers, slides under the hanging signs, slides into the water to skim it.
BOT = """() => { window.__bot = setInterval(() => {
  const R = window.TramRun, s = R.state(); if (s.phase !== 'run') return;
  for (const e of R.peek(40)) { if (e.safe) continue; const t = e.dz / s.speed;
    if (e.type === 'barrier' && t > 0 && t < 0.3 && s.y === 0) { R.act('jump'); return; }
    if ((e.type === 'sign' || e.type === 'drone') && t > -0.1 && t < 0.25 && !s.slide) { R.act('slide'); return; }
    if (e.type === 'puddle' && t < 0.08 && e.dz + e.len > 0 && !s.slide && s.y === 0) { R.act('slide'); return; } }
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
    if not up:  # a press well before landing is forgotten by design (only the last 0.1 s is kept); land and try once more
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
    wait(page, "window.__fxw.over", f"{name}: the end of the run was seen", 3000)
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


# The lamps stand whole: each is one sprite on the play layer, so from under the lantern down to the foot every row has
# the post's dark outline, in an unbroken column right under the lantern, in three frames a second apart while the
# street scrolls (the posts were once cut in two). TramRun.lamps() says where; the canvas says what is drawn there.
POLE = """() => { const c = document.querySelector('#tramRun canvas.tr-game'), g = c.getContext('2d'), W = c.width, out = [];
  const d = g.getImageData(0, 0, W, c.height).data, ink = (x, y) => { const i = (y * W + x) * 4; return d[i] < 40 && d[i + 1] < 60 && d[i + 2] < 95; };
  const run = window.TramRun.layout().runX; // (the courier may stand in front of a post)
  for (const L of window.TramRun.lamps()) { if (L.x < 16 || L.x > W - 16 || Math.abs(L.x - run) < 40) continue; let n = 0; const bad = [];
    for (let y = L.head + 22; y <= L.foot - 1; y++) { n++; let l = 99, r = -99;
      for (let x = -12; x <= 12; x++) if (ink(L.x + x, y)) { l = Math.min(l, x); r = Math.max(r, x); }
      if (!(l < 0 && r > 0)) bad.push(y); }
    out.push({ x: L.x, rows: n, bad }); }
  return out; }"""


def poles_whole(page, name):
    seen, bad = 0, []
    for k in range(20):  # (a narrow phone shows one lamp at a time: keep looking until enough have gone by)
        if k >= 5 and seen >= 4:
            break
        for L in page.evaluate(POLE):
            seen += 1
            if len(L["bad"]) >= 3:  # (a spark or the rain can pass in front of a post for a row or two)
                bad.append(L)
        page.wait_for_timeout(1000)
    ok(seen >= 3 and len(bad) <= 1, f"{name}: the lamps stand whole, post under the lantern down to the foot, while the street scrolls ({seen} looks, broken: {bad[:2]})")


def menu_drawn(page, name, phone, h):
    """The menu is made of the game's art: a destination board hung on a wire, neon buttons drawn on the canvas with
    the real buttons laid exactly over them; it hangs over the shops, so the street with its water stays in view."""
    wait(page, "window.TramRun.menu() && window.TramRun.menu().arrived", f"{name}: the start menu arrives", 15000)
    m = page.evaluate("window.TramRun.menu()")
    ok(m["kind"] == "title" and m["board"] and m["board"]["wire"] < m["board"]["y"], f"{name}: the start menu is a destination board hung on an overhead wire ({m['board']})")
    off = max(max(abs(b["css"]["x"] - b["drawnCss"]["x"]), abs(b["css"]["y"] - b["drawnCss"]["y"])) for b in m["buttons"])
    cast, sizes = [q for q in m["buttons"] if q["hero"]], [q for q in m["buttons"] if q["size"]]
    ok(len(m["buttons"]) == 9 and off < 1.5, f"{name}: Start, Back, two sizes and five couriers are drawn with the real buttons laid over them (off by {off:.2f} px)")
    W_, H_ = page.viewport_size["width"], page.viewport_size["height"]
    ok([q["hero"] for q in cast] == list(HEROES) and all(q["css"]["x"] >= 0 and q["css"]["y"] >= 0 and q["css"]["x"] + q["css"]["w"] <= W_ and q["css"]["y"] + q["css"]["h"] <= H_ for q in m["buttons"]), f"{name}: all five couriers are on screen at once ({[q['label'] for q in cast]})")
    ok([q["hero"] for q in cast if q["on"]] == [1] and [q["size"] for q in sizes if q["on"]] == ["normal"], f"{name}: with nothing chosen it is Neon in the normal size")
    moved = page.evaluate("""async (bs) => { const c = document.querySelector('#tramRun canvas.tr-front') || document.querySelector('#tramRun canvas.tr-game'), g = c.getContext('2d'), grab = () => bs.map((b) => g.getImageData(b.x, b.y, b.w, b.h).data);
      const a = grab(); await new Promise((q) => setTimeout(q, 350)); const b = grab(); return bs.map((_, i) => { let n = 0; for (let k = 0; k < a[i].length; k += 4) if (a[i][k] !== b[i][k] || a[i][k + 1] !== b[i][k + 1] || a[i][k + 2] !== b[i][k + 2]) n++; return +(100 * n / (a[i].length / 4)).toFixed(1); }); }""", cast)
    ok(min(moved) > 4, f"{name}: each of the five is running in its window ({moved} % of the pixels changed)")
    ok(m["bottom"] <= m["street"], f"{name}: the menu hangs over the shops, above the street (bottom {m['bottom']}, street from {m['street']}), so the courier and the water stay in view")
    if phone:
        ok(m["pads"], f"{name}: on a phone the thumb pads are lit under the start menu")
        ok(all(b["css"]["h"] >= 43.5 for b in m["buttons"]), f"{name}: the menu's buttons are thumb-sized ({[round(b['css']['h']) for b in m['buttons']]})")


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
    ok(s1["skims"] >= 1 and s1["skimMetres"] > 1, f"{name}: sliding into the water skims it ({s1['skims']} skims, {s1['skimMetres']} m)")
    ok(s1["speed"] > s0["speed"], f"{name}: the speed rises ({s0['speed']} → {s1['speed']})")
    end_run(page)
    page.wait_for_timeout(700)
    s2 = st(page)
    page.screenshot(path=str(OUT / f"{NAME[0]}-5-over.png"))
    best = page.evaluate("localStorage.getItem('vc-tram-best')")
    ok(s2["hearts"] == 0 and best is not None and int(best) >= s2["score"] > 0, f"{name}: the run ends, its best score kept ({s2['score']}, best {best})")
    fx_seen(page, name)


NAME = [""]
HEROES = {int(k): v["name"] for k, v in json.loads((DIST / "egg" / "px" / "nl-props.json").read_text())["heroes"].items()}
def egg_files(hero=1):
    """What boarding fetches: the game, the street, the strip of couriers to choose from, and one courier."""
    return sorted(["egg.json", "interior.webp", "nl-back.png", "nl-cast.png", "nl-ground.png", f"nl-hero{hero}.png", "nl-props.json", "nl-props.png", "nl-shops.png", "tram-run.js"])
EGG_FILES = egg_files()
WEIGHT = 325000  # what boarding may weigh, gzip -6 here: about 314,000 now. On the wire it is about 320 KB (Zstandard
# or Brotli, and response headers: 321,097 to 323,291 bytes measured on the preview), so this leaves some 3 per cent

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
        page.wait_for_function("document.getElementById('tramEgg').classList.contains('live')", timeout=40000, polling=50)
        page.wait_for_function("Math.abs(window.__vc.info().idle.street.t - 4.4) < 0.15", timeout=40000, polling=16)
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
            page.wait_for_function("Math.abs(window.__vc.info().idle.street.t - 5.5) < 0.2 && document.getElementById('tramEgg').classList.contains('live')", timeout=40000, polling=16)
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
    skipped = st(page)["phase"] == "ride"  # (on a cold, slow start the ride can have ended by itself: late_taps judges the skip then)
    if skipped:
        page.touchscreen.tap(w / 2, h / 2) if phone else page.keyboard.press("Space")
    phase_is(page, "title", 8000)
    print(f"     {name}: " + ("the ride was skipped" if skipped else "the ride had ended by itself, nothing to skip"))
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
    wait(page, "!document.getElementById('tramEgg').classList.contains('nudge')", f"{name}: the nudge ends", 20000)
    # between two passes, the marker waiting on the rails
    if loop:
        wait(page, "(({ t }) => t > 0.4 && t < 2)(window.__vc.info().idle.street)", f"{name}: the street's loop comes round", 40000, 50)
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
            wait(page, "(({ t }) => t > 0.3 && t < 2.2)(window.__vc.info().idle.street)", f"{name}: the street's loop comes round", 40000, 50)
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
        wait(page, "(({ t }) => t > 0.3 && t < 2.2)(window.__vc.info().idle.street)", f"{name}: the street's loop comes round", 40000, 50)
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


# ---- the water can be seen, and the rest of the street's promises, read off the real canvas in both engines ----
LIB = """() => {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, LT = Array.from({ length: 256 }, (_, i) => lin(i));
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const lab = (r, g, b) => { r = LT[r]; g = LT[g]; b = LT[b]; const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  const Y = (d, i) => 0.2126 * LT[d[i]] + 0.7152 * LT[d[i + 1]] + 0.0722 * LT[d[i + 2]], luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const grab = () => { const c = document.querySelector('#tramRun canvas.tr-game'); return { W: c.width, H: c.height, d: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, url: () => c.toDataURL() }; };
  const inHero = (h, x, y, m) => h && x >= h.x - m && x < h.x + h.w + m && y >= h.y - m && y < h.y + h.h + m;
  const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), mean = (a) => a[0].map((_, k) => a.reduce((s, v) => s + v[k], 0) / a.length);
  // one puddle's own pixels: its rows, set in at the ends as it is round; not where the courier is
  const shape = (p, W, hero) => { const out = []; for (let j = 0; j < p.h; j++) for (let x = p.x + p.inset[j]; x < p.x + p.w - p.inset[j]; x++) if (x >= 0 && x < W && !inHero(hero, x, p.y + j, 5)) out.push([x, p.y + j]); return out; };
  const L = window.__lib = { lab, luma, grab, inHero, dE, mean, shape };
  // what a puddle looks like against the stones beside it in the same rows
  L.puddle = (p) => {
    const R = window.TramRun, { W, H, d, url } = grab(), all = R.water().filter((q) => q.kind !== 'canal'), hero = R.layout().hero, at = (x, y) => (y * W + x) * 4;
    const px = shape(p, W, hero), lane = [], full = p.h * p.w - 2 * p.inset.reduce((a, b) => a + b, 0);
    for (let j = 1; j < p.h - 1; j++) for (let x = 0; x < W; x++) if (!inHero(hero, x, p.y + j, 14) && all.every((q) => x < q.x - 6 || x >= q.x + q.w + 6) && R.peek(60).every((e) => e.type !== 'barrier' || Math.abs(R.layout().runX + e.dz * R.layout().pxm - x) > 18)) lane.push([x, p.y + j]);
    if (lane.length < 14 * (p.h - 2)) return null; // (at least fourteen columns of stones to compare with, or look again a moment later)
    const m = (a) => a.reduce((s, [x, y]) => s + Y(d, at(x, y)), 0) / a.length, wy = m(px), ly = m(lane);
    const col = (a) => mean(a.map(([x, y]) => { const i = at(x, y); return lab(d[i], d[i + 1], d[i + 2]); }));
    const tone = (v) => (v < 85 ? 0 : v < 170 ? 1 : 2), tones = (a) => { const n = [0, 0, 0]; for (const [x, y] of a) n[tone(luma(d, at(x, y)))]++; return n; };
    const tl = tones(lane), own = tl.indexOf(Math.max(...tl)), tw = tones(px);
    const body = px.filter(([x, y]) => { const i = at(x, y); return d[i] === 0xa8 && d[i + 1] === 0xa6 && d[i + 2] === 0xe0; }).length / px.length;
    // a lamp standing over the water, and its own image in it: warm pixels of the canvas under the lantern
    const lamps = R.lamps(); let mirrored = null, under = false; // (under: the courier is on the lamp's image just now, so it cannot be judged)
    for (const q of p.mirrors) { if (q.kind !== 'lamp' || !lamps.some((l) => Math.abs(l.x - q.x) <= 1)) continue;
      if (Math.abs(q.x - hero.x - hero.w / 2) < hero.w / 2 + 12) under = true;
      let sx = 0, n = 0; for (const [x, y] of px) { const i = at(x, y); if (y > p.y + 4 && Math.abs(x - q.x) <= 10 && d[i] > 215 && d[i + 2] < 145 && d[i + 1] > 140) { sx += x; n++; } }
      if (n >= 20) mirrored = { lamp: q.x, image: +(sx / n).toFixed(1), pixels: n }; }
    return { kind: p.kind, id: p.id, x: p.x, y: p.y, w: p.w, h: p.h, share: +(100 * full / (W * H)).toFixed(2), contrast: +((Math.max(wy, ly) + 0.05) / (Math.min(wy, ly) + 0.05)).toFixed(2), dE: +dE(col(px), col(lane)).toFixed(1),
      tones: +(1 - tw[own] / px.length).toFixed(3), laneTone: +(tl[own] / lane.length).toFixed(3), body: +body.toFixed(2), mirrored, under, others: p.mirrors.filter((q) => q.kind !== 'lamp').map((q) => q.kind) };
  };
  // how many of its pixels are different a quarter of a second later (the puddle itself has moved along: compare in its own place)
  L.moves = async (id) => {
    const find = () => window.TramRun.water().find((q) => q.id === id), a = find(); if (!a) return null; const A = grab(), ha = window.TramRun.layout().hero;
    const t0 = performance.now(); await new Promise((r) => setTimeout(r, 235)); await new Promise((r) => requestAnimationFrame(() => r()));
    const b = find(); if (!b) return null; const B = grab(), hb = window.TramRun.layout().hero, dx = b.x - a.x, dy = b.y - a.y; let n = 0, c = 0;
    for (const [x, y] of shape(a, A.W, ha)) { const x2 = x + dx, y2 = y + dy; if (x2 < 0 || x2 >= B.W || inHero(hb, x2, y2, 5)) continue; n++; const i = (y * A.W + x) * 4, j = (y2 * B.W + x2) * 4; if (A.d[i] !== B.d[j] || A.d[i + 1] !== B.d[j + 1] || A.d[i + 2] !== B.d[j + 2]) c++; }
    return n > 80 ? { ms: Math.round(performance.now() - t0), share: +(100 * c / n).toFixed(1) } : null;
  };
  L.frame = () => { // the whole picture: how much of it is water, its middle value, how calm the stones are
    const R = window.TramRun, { W, H, d } = grab(), w = R.water(), l = R.layout(); let n = 0; for (const p of w) n += p.kind === 'canal' ? p.w * p.h : Math.max(0, Math.min(W, p.x + p.w) - Math.max(0, p.x)) * p.h;
    const v = []; for (let i = 0; i < d.length; i += 4) v.push(luma(d, i)); v.sort((a, b) => a - b);
    return { rest: l.camY === 0, water: +(100 * n / (W * H)).toFixed(1), median: Math.round(v[v.length >> 1]), dark: +(100 * v.filter((q) => q < 32).length / v.length).toFixed(1), hero: +(100 * 41 / H).toFixed(1) };
  };
  // the courier's drawing (of the one on the street), and the picture round it as it is on the screen: all layers, in device pixels
  L.load = async () => { const who = window.TramRun.state().wears; if (L.sheet && L.sheet.who === who) return;
    const base = [...document.querySelectorAll('script')].map((s) => s.src).find((s) => /tram-run\\.js/.test(s)).replace(/tram-run\\.js.*/, ''), j = who ? (await (await fetch(base + 'px/nl-props.json')).json()).heroes[who] : await (await fetch(base + 'px/nl-courier.json')).json(), im = new Image(); im.src = base + 'px/' + (who ? 'nl-hero' + who : 'nl-courier') + '.png'; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); L.sheet = { who, j, w: im.width, d: g.getImageData(0, 0, im.width, im.height).data }; };
  L.glass = (m) => { const R = window.TramRun, h = R.layout().hero, [gx, gy, gw, gh] = h.glass.map(Math.round), x0 = gx - m, y0 = gy - m, W = gw + 2 * m, H = gh + 2 * m, k = devicePixelRatio, o = L.sc || (L.sc = document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
    if (o.canvas.width < W) o.canvas.width = W; if (o.canvas.height < H) o.canvas.height = H; o.imageSmoothingEnabled = false; o.fillStyle = '#000'; o.fillRect(0, 0, W, H);
    const at = document.querySelector('#tramRun canvas.tr-game').getBoundingClientRect();
    for (const c of document.querySelectorAll('#tramRun canvas')) { if (c.hidden) continue; const r = c.getBoundingClientRect(); o.drawImage(c, Math.round((r.left - at.left) * k) - x0, Math.round((r.top - at.top) * k) - y0, Math.round(r.width * k), Math.round(r.height * k)); }
    return { h, m, w: gw, hgt: gh, W, H, x0, y0, d: o.getImageData(0, 0, W, H).data }; };
  // the drawing's own pixels, each read in its middle: [offset in the sheet, x, y on the glass]
  L.own = (q, f) => { const { j, w, d: sd } = L.sheet, [bx, by, bw, bh] = q.h.box, ox = (q.h.frame % j.cols) * j.cell[0], oy = Math.floor(q.h.frame / j.cols) * j.cell[1];
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const a = ((oy + by + y) * w + ox + bx + x) * 4; if (sd[a + 3] < 128) continue; f(a, q.m + Math.floor((x + 0.5) * q.w / bw), q.m + Math.floor((y + 0.5) * q.hgt / bh)); } };
  // the other way round: every dot of the figure as it is drawn (a narrow stretch leaves some of the drawing's columns out)
  L.dots = (q, s, f) => { const { j, w, d: sd } = L.sheet, [bx, by, bw, bh] = q.h.box, ox = (q.h.frame % j.cols) * j.cell[0], oy = Math.floor(q.h.frame / j.cols) * j.cell[1], u = s.size === 'big' ? Math.max(s.scale + 1, Math.round(s.scale * 4 / 3)) : s.scale, W = Math.round(q.w / u), H = Math.round(q.hgt / u);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = ((oy + by + Math.floor((y + 0.5) * bh / H)) * w + ox + bx + Math.floor((x + 0.5) * bw / W)) * 4; if (sd[a + 3] > 127) f(a, q.m + Math.floor((x + 0.5) * u), q.m + Math.floor((y + 0.5) * u)); } };
  L.hero = async () => { // the courier against what is round them: every pixel of the drawing against the ring twelve street pixels wide
    await L.load(); await new Promise((r) => requestAnimationFrame(() => r()));
    const s = window.TramRun.state(), sc = s.scale, cv = document.querySelector('#tramRun canvas.tr-game'), q = L.glass(12 * sc), me = [], ring = [], own = new Uint8Array(q.W * q.H), see = (x, y) => { const i = (y * q.W + x) * 4; return lab(q.d[i], q.d[i + 1], q.d[i + 2]); }, e = Math.ceil(q.hgt / q.h.box[3] / 2);
    L.own(q, (a, x, y) => { me.push(see(x, y)); for (let v = y - e; v <= y + e; v++) own.fill(1, v * q.W + x - e, v * q.W + x + e + 1); });
    for (let y = sc >> 1; y < q.H; y += sc) for (let x = sc >> 1; x < q.W; x += sc) { const X = q.x0 + x, Y = q.y0 + y; if (X >= 0 && Y >= 0 && X < cv.width * sc && Y < cv.height * sc && !own[y * q.W + x]) ring.push(see(x, y)); }
    const r = mean(ring); return { h: q.h.h, share: +(100 * q.hgt / (cv.height * sc)).toFixed(1), dE: +(me.reduce((t, v) => t + dE(v, r), 0) / me.length).toFixed(1), y: s.y, wet: s.inWater, skim: s.skim, down: s.slide, hurt: s.invuln > 0 };
  };
}"""
VIEWS = [("phone", 412, 915, True), ("desktop", 1440, 900, False)]
FIRST = """() => { const w = window.__first = { soft: null, real: null, on: 0, n: 0 }; const id = setInterval(() => { const R = window.TramRun, s = R.state(); if (s.phase !== 'run') return clearInterval(id);
  const t = s.t, p = R.water().filter((q) => q.kind !== 'canal'), seen = p.filter((q) => Math.min(s.w, q.x + q.w) - Math.max(0, q.x) >= 12); if (t > 30) return clearInterval(id);
  w.n++; if (seen.length) { w.on++; if (w.soft == null) w.soft = +t.toFixed(1); } }, 100); }"""


def street(pw, eng, name, w, h, phone):
    """A run from Start in one engine at one size: every puddle that comes whole into view is measured on the canvas."""
    tag = f"{eng} {name}"
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()  # (plain: the software WebGL of launch() halves the frame rate)
    ctx, page = deep(b, tag, w, h, phone)
    phase_is(page, "title", 30000)
    page.evaluate(LIB)
    press(page, phone, page.get_by_role("button", name="Start")); phase_is(page, "run", 5000)
    page.evaluate(FIRST); page.evaluate(BOT)
    got, heroes, frames, shot = {}, [], [], False
    while page.evaluate("window.TramRun.state().t") < 30.5 and st(page)["phase"] == "run":
        r = page.evaluate("""async () => { const L = window.__lib, R = window.TramRun, s = R.state(), p = R.water().find((q) => q.kind !== 'canal' && q.inset && q.x + q.w <= s.w && q.x > -q.w * 0.3 && !(window.__done || (window.__done = {}))[q.id]);
          if (!p) return null; const m = L.puddle(p), url = document.querySelector('#tramRun canvas.tr-game').toDataURL(); if (!m) return null; window.__done[p.id] = 1; m.t = s.t; m.moves = await L.moves(p.id); return { m, url }; }""")
        if r:
            m = r["m"]
            if m["moves"] or m["id"] not in got:
                got[m["id"]] = m
            import base64
            (OUT / f"water-{eng}-{name}-{len(got)}.png").write_bytes(base64.b64decode(r["url"].split(",")[1]))
        heroes.append(page.evaluate("window.__lib.hero()")); frames.append(page.evaluate("window.__lib.frame()"))
        page.wait_for_timeout(120)
    ms = list(got.values()); first = page.evaluate("window.__first"); s = st(page)
    moves = [m["moves"]["share"] for m in ms if m["moves"]]
    mir = [m for m in ms if m["mirrored"] and abs(m["mirrored"]["image"] - m["mirrored"]["lamp"]) <= 3]
    med = lambda a: sorted(a)[len(a) // 2]
    res = {"puddles": ms, "first": first, "hero": {"share": med([x["share"] for x in heroes]), "dE_min": min(x["dE"] for x in heroes), "dE": med([x["dE"] for x in heroes])},
           "frame": {k: med([x[k] for x in frames]) for k in frames[0] if k != "rest"}, "state": s, "water_min": min(x["water"] for x in frames if x["rest"])}
    print("   ", json.dumps({k: v for k, v in res.items() if k != "puddles"}))
    for m in ms:
        print("    ", json.dumps(m))
    floor = {k: min(m[k] for m in ms) for k in ("share", "contrast", "dE", "tones", "laneTone", "body")} if ms else {}
    ok(len(ms) >= 4 and any(m["kind"] == "flood" for m in ms) and floor["share"] >= 0.8, f"water_reads {tag}: every puddle and flood is at least 0.8 % of the picture ({len(ms)} measured, smallest {floor.get('share')} %)")
    ok(ms and floor["contrast"] >= 3, f"water_reads {tag}: at least 3:1 against the stones in the same rows (lowest {floor.get('contrast')}:1)")
    ok(ms and floor["dE"] >= 30, f"water_reads {tag}: a colour of its own, ΔE at least 30 (lowest {floor.get('dE')})")
    ok(ms and floor["tones"] >= 0.8 and floor["laneTone"] >= 0.8, f"water_reads {tag}: in three greys it is still its own shape (at least {floor.get('tones', 0):.0%} of its pixels in another grey than the stones, {floor.get('laneTone', 0):.0%} of the stones in one)")
    clear = [m for m in ms if m in mir or not m["under"]]
    ok(len(mir) >= 3 and len(mir) >= len(clear) - 1 and all(m["others"] or m["mirrored"] or m["under"] for m in ms), f"water_reads {tag}: a lamp stands upside down in the water right under itself ({len(mir)} of {len(clear)} where the courier is not standing on it, the others mirror {[m['others'] for m in ms if m not in mir]})")
    # (a shine sweeps a puddle as it comes into view and as the courier reaches it: whoever is measured just then moves more, so the middle one is judged)
    ok(len(moves) >= 4 and min(moves) >= 2 and sorted(moves)[len(moves) // 2] <= 25, f"water_reads {tag}: the water moves, 2 to 25 % of its pixels in a quarter second (the middle one {sorted(moves or [0])[len(moves) // 2]} %, all {min(moves or [0])} to {max(moves or [0])} %)")
    if phone:
        ok(res["water_min"] >= 25, f"water_reads {tag}: canal and puddles cover at least a quarter of the picture (never under {res['water_min']} %)")
    ok(first["soft"] is not None and first["soft"] <= 5 and any(m["t"] <= 10 and m["id"] != ms[0]["id"] for m in ms), f"water_reads {tag}: water in the lane is on screen from {first['soft']} s, the first to skim by 10 s")
    ok(first["on"] / max(1, first["n"]) >= 0.5, f"water_reads {tag}: water lies in the lane in view for {first['on'] / max(1, first['n']):.0%} of the first 30 s")
    ok(res["hero"]["share"] >= 12 and res["hero"]["dE"] >= 40 and res["hero"]["dE_min"] >= 35, f"hero_reads {tag}: the courier is {res['hero']['share']} % of the height and stands out from what is round them (ΔE {res['hero']['dE']}, never under {res['hero']['dE_min']})")
    ok(70 <= res["frame"]["median"] <= 95 and res["frame"]["dark"] < 12, f"picture {tag}: middle value {res['frame']['median']}, {res['frame']['dark']} % nearly black")
    (OUT / f"water-{eng}-{name}.json").write_text(json.dumps(res, indent=1))
    # a press a moment before landing counts; one well before does not; letting go early makes a lower jump
    buf = page.evaluate("""async () => { const R = window.TramRun; clearInterval(window.__bot); const S = () => R.state(), raf = () => new Promise((r) => requestAnimationFrame(r)), land = async () => { while (S().phase === 'run' && (S().y > 0 || S().slide)) await raf(); };
      const left = (y, py) => { if (y >= py || y <= 0) return 9; const v = Math.sqrt(Math.max(0, 2 * 22 * (64 / 44 - y))); return (-v + Math.sqrt(v * v + 2 * 22 * y)) / 22; };
      const clear = async () => { while (S().phase === 'run' && (S().skim || R.peek(S().speed * 1.9).some((e) => e.type !== 'puddle'))) { const e = R.peek(S().speed * 0.3).find((q) => !q.safe && q.type !== 'puddle' && q.dz > 0); if (e && e.dz < S().speed * 0.28 && S().y === 0) R.act(e.type === 'sign' ? 'slide' : 'jump'); await raf(); } await land(); };
      const go = async (when) => { await clear(); const j = S().jumps; R.act('jump'); let py = 0, at = null; for (let i = 0; i < 200; i++) { await raf(); const y = S().y, l = left(y, py); py = y; if (l < when) { at = l; R.act('jump'); break; } } const t = performance.now(); while (performance.now() - t < 420) await raf(); const n = S().jumps - j; await land(); return { at: at && +at.toFixed(3), jumps: n }; };
      const top = async (cut) => { await clear(); R.act('jump', true); let m = 0; if (cut) { await raf(); await raf(); R.letGo(); } for (let i = 0; i < 400; i++) { await raf(); const y = S().y; m = Math.max(m, y); if (y <= 0 && i > 5) break; } return Math.round(m * 44); };
      return { late: await go(0.075), early: await go(0.24), full: await top(false), low: await top(true), phase: S().phase }; }""")
    ok(buf["late"]["jumps"] == 2 and buf["early"]["jumps"] == 1, f"input_buffer {tag}: a jump pressed {buf['late']['at']} s before landing happens on landing, one pressed {buf['early']['at']} s before does not ({buf})")
    ok(abs(buf["full"] - 64) <= 3 and 32 <= buf["low"] <= 42, f"variable jump {tag}: a full jump is {buf['full']} art pixels high, one let go early {buf['low']}")
    ctx.close(); b.close()


# A jump from the tap to 0.4 s after contact, every displayed frame: where and how big the figure is drawn, and, read off
# the canvas, the rows and columns its own colours fill (so what is reported is also what is on the glass).
JUMP = """async (wet) => { const R = window.TramRun, L = window.__lib, S = () => R.state(), raf = () => new Promise((r) => requestAnimationFrame(r));
  await L.hero(); let ok = false;
  for (let i = 0; i < 6000 && !ok; i++) { await raf(); const s = S(); if (s.phase !== 'run') return null; const pk = R.peek(60), v = s.speed, bad = pk.filter((e) => e.type !== 'puddle' && !e.safe), p = pk.filter((e) => e.type === 'puddle'), reach = v * 0.73;
    const e = bad.find((q) => q.dz > 0 && q.dz / v < 0.3); if (e && s.y === 0) { R.act(e.type === 'sign' ? 'slide' : 'jump'); continue; }
    if (s.y > 0 || s.slide || s.t < 1 || s.invuln > 0 || bad.some((q) => q.dz > -2 && q.dz < v * 1.6)) continue;
    ok = wet ? p.some((q) => q.dz > 2 && reach > q.dz + 1.5 && reach < q.dz + q.len - 3) : !p.some((q) => q.dz < reach + v * 0.5 && q.dz + q.len > -2); }
  if (!ok) return null;
  const out = [], t0 = performance.now();
  const snap = () => { const s = S(), l = R.layout(), q = L.glass(0), h = q.h, k = devicePixelRatio, sd = L.sheet.d, sc = s.scale, W = s.w * sc; let hit = 0, all = 0;
    L.dots(q, s, (a, x, y) => { if (q.x0 + x < 0 || q.x0 + x >= W) return; const i = (y * q.W + x) * 4; all++; if (q.d[i] === sd[a] && q.d[i + 1] === sd[a + 1] && q.d[i + 2] === sd[a + 2]) hit++; });
    out.push({ ms: performance.now() - t0, y: s.y, tall: q.hgt / k, wide: q.w / k, own: q.hgt / h.sy / k, foot: (q.y0 + q.hgt - (l.ground + l.camY) * sc) / k, same: hit / all, parts: R.fx().parts, spawned: R.fx().spawned, sx: h.sx, sy: h.sy, frame: h.frame, share: +(100 * q.hgt / (s.h * sc)).toFixed(1) }); };
  await raf(); snap(); R.act('jump'); let up = false, n = 0;
  for (let i = 0; i < 400; i++) { await raf(); snap(); const y = out[out.length - 1].y; if (y > 0) up = true; if (up && y === 0 && ++n > 24) break; }
  return out; }"""


def jump_ok(f, tag, dust=True):
    """The rule for a jump: f is every displayed frame of it, see JUMP."""
    run, air = f[0], [i for i, q in enumerate(f) if q["y"] > 0]; con = air[-1] + 1; take, land = f[air[0]], f[con]; up, down = take["tall"] - run["tall"], run["tall"] - land["tall"]
    ok(up >= 30, f"{tag}: the first frame in the air is {up:.0f} CSS px taller than the run ({run['tall']:.0f} to {take['tall']:.0f}; at least 30)")
    ok(down >= 36 and land["wide"] > land["tall"], f"{tag}: the frame of contact is {down:.0f} CSS px lower ({land['tall']:.0f} high, {land['wide']:.0f} wide; at least 36 and wider than tall)")
    dot = 4.5  # (one pixel of the drawing: a run's frames bounce by that much)
    ok(abs(land["foot"]) < 1 and all(abs(q["foot"]) < dot for q in f[con:]), f"{tag}: the feet stand on the ground line at contact and stay there ({land['foot']:+.0f} px, at most {max(abs(q['foot']) for q in f[con:]):.0f} after it)")
    back = next((i for i, q in enumerate(f[con:]) if all(abs(z["tall"] - z["own"]) < 4 for z in f[con + i:])), 99); ms = f[min(con + back, len(f) - 1)]["ms"] - land["ms"]
    ok(back <= 13 and max(q["tall"] / q["own"] for q in f[con:con + 13]) > 1.03, f"{tag}: it springs back past its own height once and is within a pixel of itself after {back} frames ({ms:.0f} ms; at most 13 frames)")
    same = sorted(f[i]["same"] for i in air)[len(air) // 2]  # (the middle one: rain, spray and a spark's flash pass in front of them for a frame or two)
    ok(take["sy"] > 1.1 and same >= .9, f"{tag}: hard pixels: the first frame in the air is stretched {take['sy']:.2f} times, and what is on the glass through the jump is the drawing's own colours, nothing blended ({same:.0%} of them in the middle frame, {take['same']:.0%} in the first; the rest is rain and spray in front)")
    if dust:
        ok(take["spawned"] - run["spawned"] >= 4 and land["spawned"] - f[con - 1]["spawned"] >= 8, f"{tag}: puffs on the same frames ({take['spawned'] - run['spawned']} at the takeoff, {land['spawned'] - f[con - 1]['spawned']} at contact)")


def squash_reads(pw, eng):
    """Squash and stretch can be seen: on a phone the takeoff adds at least 30 CSS pixels and the landing takes at least 36 away,
    the feet stay on the ground line, and the figure is itself again within 13 frames. &squash= changes it, reduced motion has none."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    for tag, query, wet, reduced in (("on stone", "?egg=tram", False, False), ("on water", "?egg=tram", True, False), ("at 1.4", "?egg=tram&squash=1.4", False, False), ("reduced motion", "?egg=tram", False, True)):
        f = None
        for _ in range(3):
            ctx, page = deep(b, f"{eng} squash", 412, 915, True, reduced=reduced, query=query)
            phase_is(page, "title", 30000); page.evaluate(LIB)
            page.get_by_role("button", name="Start").tap(); phase_is(page, "run", 5000)
            f = page.evaluate(JUMP, wet); ctx.close()
            if f:
                break
        if not f:
            ok(False, f"squash_reads {eng} {tag}: no clear stretch of street for a jump"); continue
        if reduced:
            run, air = f[0], [i for i, q in enumerate(f) if q["y"] > 0]; con = air[-1] + 1; take, land = f[air[0]], f[con]
            puffs = [take["spawned"] - run["spawned"], land["spawned"] - f[con - 1]["spawned"]]
            ok(all(q["sx"] == q["sy"] == 1 for q in f) and max(puffs) <= 1, f"squash_reads {eng} {tag}: no squash, no stretch, no dust ({puffs}; a spark picked up just then is one)"); continue
        jump_ok(f, f"squash_reads {eng} {tag}", dust=not wet)
    b.close()


def couriers(pw, eng):
    """Every courier in both sizes on a phone: read against the street running on the stones and skimming a puddle,
    and their jump against the same rule. Both sizes have the same road ahead and the same rules."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch(); road = {}
    for size in ("normal", "big"):
        for n, who in HEROES.items():
            tag = f"{eng} {who} {size}"; lane, wet, f = [], [], None
            ctx, page = deep(b, tag, 412, 915, True, query=f"?egg=tram&hero={n}&size={size}"); phase_is(page, "title", 30000); page.evaluate(LIB); stand = page.evaluate("window.__lib.hero()")["share"]  # (standing still: the height the art has)
            for _ in range(4):
                page.locator("#tramRun button.go").first.tap(); phase_is(page, "run", 5000); page.evaluate(BOT)
                while (len(lane) < 12 or len(wet) < 4) and page.evaluate("window.TramRun.state().t") < 25 and st(page)["phase"] == "run":
                    q = page.evaluate("window.__lib.hero()"); page.wait_for_timeout(60)
                    if not q["y"] and not q["hurt"] and (q["wet"] or not q["down"]):  # (the bot skims: in water they slide)
                        (wet if q["wet"] else lane).append(q)
                if len(lane) >= 12 and len(wet) >= 4:
                    page.evaluate("() => clearInterval(window.__bot)"); f = page.evaluate(JUMP, False)
                    if f:
                        break
                if st(page)["phase"] == "run":
                    end_run(page)
                page.wait_for_timeout(900)
            s, L = st(page), page.evaluate("window.TramRun.layout()"); road[size] = (s["w"], s["h"], s["scale"], L["ground"], L["street"])
            med = lambda a: sorted(a)[len(a) // 2]
            ok(s["wears"] == n and s["size"] == size and len(lane) >= 12 and len(wet) >= 4, f"couriers {tag}: runs ({len(lane)} looks on the stones, {len(wet)} in water)")
            for where, a in (("on the stones", lane), ("in a puddle", wet)):
                if a:
                    ok(med([q["dE"] for q in a]) >= 38 and min(q["dE"] for q in a) >= 35, f"hero_reads {tag} {where}: stands out from what is round them (ΔE {med([q['dE'] for q in a])}, never under {min(q['dE'] for q in a)})")
            if f:
                run = med([q["share"] for q in lane])
                ok(stand >= (19 if size == "big" else 14) and run >= (16 if size == "big" else 12), f"hero_reads {tag}: {stand} % of the picture's height standing, {run} % running")
                jump_ok(f, f"squash_reads {tag}")
            else:
                ok(False, f"squash_reads {tag}: no clear stretch of street for a jump")
            ctx.close()
    ok(road["normal"] == road["big"], f"couriers {eng}: the bigger courier has the same road ahead on the same picture (width, height, scale, ground, street: {road})")
    b.close()


def choosing(pw, eng):
    """The courier and the size are chosen by touch and by keyboard, only the chosen one is fetched, and both are there
    again after a reload. Storage blocked: the choice holds for the visit, and the game starts with Neon."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    egg = lambda page: sorted(u.rsplit("/", 1)[-1] for u in page.reqs if "/egg/" in u)
    wears = lambda page, n: page.wait_for_function(f"window.TramRun.state().wears === {n}", timeout=8000)
    for phone in (True, False):
        tag = f"choosing {eng} {'by touch' if phone else 'by keyboard'}"
        ctx, page = deep(b, tag, 412 if phone else 1440, 915 if phone else 900, phone); phase_is(page, "title", 30000); page.wait_for_function("window.TramRun.menu().arrived")
        ok(egg(page) == EGG_FILES, f"{tag}: the menu and Neon are here with {len(EGG_FILES)} files")
        small = page.evaluate("window.TramRun.layout().hero")
        if phone:
            page.get_by_role("button", name="Worrybox").tap(); wears(page, 3); page.get_by_role("button", name="Bigger").tap(); want = 3
        else:
            page.keyboard.press("ArrowRight"); page.keyboard.press("ArrowRight"); wears(page, 3); page.keyboard.press("ArrowLeft"); wears(page, 2); page.keyboard.press("ArrowLeft"); page.keyboard.press("ArrowLeft"); wears(page, 5)
            page.keyboard.press("ArrowUp"); ok(st(page)["size"] == "big", f"{tag}: arrow up is Bigger"); page.keyboard.press("ArrowDown"); ok(st(page)["size"] == "normal", f"{tag}: arrow down is Normal")
            for who, key in (("Tramlet", "Enter"), ("Bigger", "Space")):  # reached with Tab alone, too
                for _ in range(12):  # (it goes round the game's own buttons)
                    if page.evaluate("document.activeElement.textContent") == who:
                        break
                    page.keyboard.press("Tab")
                page.keyboard.press(key); page.wait_for_timeout(120)
            wears(page, 4); want = 4
        page.wait_for_timeout(200); s, tall = st(page), page.evaluate("window.TramRun.layout().hero")
        on = page.evaluate("[...document.querySelectorAll('#tramRun [aria-pressed=true]')].map((q) => q.textContent)")
        ok(s["phase"] == "title" and s["hero"] == s["wears"] == want and s["size"] == "big" and on == [HEROES[want], "Bigger"] and tall["h"] > small["h"] * 1.2, f"{tag}: {HEROES[want]} stands on the street, bigger ({small['h']} to {tall['h']} rows; pressed: {on})")
        page.screenshot(path=str(OUT / f"choose-{eng}-{'phone' if phone else 'desk'}.png"))
        n0 = len(page.reqs); page.reload(); page.wait_for_function("window.TramRun", timeout=T); phase_is(page, "title", 30000); page.wait_for_timeout(300); s = st(page)
        again = sorted(u.rsplit("/", 1)[-1] for u in page.reqs[n0:] if "/egg/" in u)
        ok(s["hero"] == s["wears"] == want and s["size"] == "big", f"{tag}: after a reload it is still {HEROES[want]}, bigger"); ok(again == egg_files(want), f"{tag}: and only that courier is fetched ({[q for q in again if 'hero' in q]})")
        (page.get_by_role("button", name="Start").tap() if phone else page.keyboard.press("Enter")); phase_is(page, "run", 5000); end_run(page); page.wait_for_timeout(700)
        press(page, phone, page.get_by_role("button", name="Choose a courier")); phase_is(page, "title", 4000); page.wait_for_function("window.TramRun.menu().arrived && window.TramRun.menu().strip", timeout=5000)
        press(page, phone, page.get_by_role("button", name="Neon")); wears(page, 1); press(page, phone, page.get_by_role("button", name="Normal")); page.keyboard.press("Enter") if not phone else page.get_by_role("button", name="Start").tap()
        phase_is(page, "run", 5000); s = st(page); ok(s["wears"] == 1 and s["size"] == "normal" and s["hearts"] == 3, f"{tag}: from the end of a run back to the choice, and Neon runs"); ctx.close()
    ctx, page = deep(b, "blocked", 412, 915, True, broken_storage=True); phase_is(page, "title", 30000); page.wait_for_function("window.TramRun.menu().arrived"); s0 = st(page)
    page.get_by_role("button", name="Skimmer").tap(); wears(page, 2); page.get_by_role("button", name="Bigger").tap(); page.get_by_role("button", name="Start").tap(); phase_is(page, "run", 5000); end_run(page); page.wait_for_timeout(700)
    page.get_by_role("button", name="Choose a courier").tap(); phase_is(page, "title", 4000); s = st(page)
    ok(s0["hero"] == 1 and s0["size"] == "normal" and s["wears"] == 2 and s["size"] == "big", f"choosing {eng} with storage blocked: the choice works and holds for the visit ({s['hero']}, {s['size']})"); ctx.close()
    b.close()


def hero_param(pw, eng):
    """&hero=N plays px/nl-hero<N>: one of the five, or with &try another sheet, with a JSON of its own. A number nobody
    has means Neon, and a bad saved one is put right. Anything lost or that does not fit together, and the old courier runs. (The sheet tried here is that courier's picture.)"""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch(); px = DIST / "egg" / "px"; png = (px / "nl-courier.png").read_bytes(); j = json.loads((px / "nl-courier.json").read_text())
    spare = {k: j[k] for k in ("cell", "anchor", "stand", "facing")} | {"mirror": "own", "canal": ["#2ee66b", "#128a4a"], "anims": {
        "idle": {"frames": [0]}, "run": j["anims"]["run"], "jump_rise": {"frames": [13, 14], "ms": [80, 80], "loop": True, "squash_w": 0.3}, "land": {"frames": [12, 16, 4], "ms": [50, 60, 60], "squash_w": 0.3}, "slide": j["anims"]["slide"]}}
    bad = {**spare, "anims": {**spare["anims"], "slide": {"frames": [99]}}}
    for tag, q, body, who in (("a sheet with no scarf and a few animations", "&hero=9&try", json.dumps(spare), 9), ("a missing one", "&hero=98&try", None, 0), ("a sheet naming a frame it has not", "&hero=9&try", json.dumps(bad), 0),
                              ("not JSON", "&hero=9&try", "<!doctype html>", 0), ("a number nobody has", "&hero=6", None, 1), ("another", "&hero=99", None, 1), ("a saved number nobody has", "", "saved", 1), ("one of the five, its picture lost", "&hero=2", "lost", 0), ("one of the five", "&hero=4", None, 4), ("hero=0", "&hero=0", None, 1), ("nonsense", "&hero=../x", None, 1)):
        n0 = len(logs); ctx = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, device_scale_factor=2); page = ctx.new_page(); route(page, logs); got = []
        if body == "saved":
            page.add_init_script("if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', 1); localStorage.setItem('vc-tram-hero', '77'); }")
        elif body == "lost":
            page.route("**/nl-hero2.png", lambda r: r.fulfill(status=404, body=""))
        elif body:
            js = functools.partial(lambda t, r: r.fulfill(body=t, content_type="application/json"), body); page.route("**/nl-hero9.json", lambda r: js(r)); page.route("**/nl-hero9.png", lambda r: r.fulfill(body=png, content_type="image/png"))
        page.on("response", lambda r: got.append((r.url.rsplit("/", 1)[-1], r.status)) if "/egg/" in r.url else None)
        page.goto(serve() + "?egg=tram" + q); phase_is(page, "title", 30000); page.wait_for_timeout(600)
        page.get_by_role("button", name="Start").tap(); phase_is(page, "run", 5000); page.evaluate(BOT)
        seen = page.evaluate("""async () => { const R = window.TramRun, f = new Set(); for (let i = 0; i < 400; i++) { await new Promise((r) => requestAnimationFrame(r)); if (i === 30) R.act('jump'); f.add(R.layout().hero.frame); } return { frames: [...f].sort((a, b) => a - b), wears: R.state().wears, phase: R.state().phase }; }""")
        fine = [n for n, s_ in got if s_ < 400]; mine = sorted({n for n in fine if n.startswith(("nl-hero", "nl-courier"))})
        right = seen["wears"] == who and (who or {"nl-courier.json", "nl-courier.png"} <= set(mine)) and (who not in HEROES or sorted(fine) == egg_files(who)) and (who != 9 or (mine == ["nl-hero9.json", "nl-hero9.png"] and len(fine) == 11 and {12, 13} <= set(seen["frames"]) and 15 not in seen["frames"]))
        if who == 1:  # (nobody asks for a file that is not there, and a bad saved number is put right)
            lit = page.evaluate("localStorage.getItem('vc-tram-hero')"); right = right and len(fine) == len(got) and lit in (None, "1")
        ok(right and seen["phase"] == "run" and len(seen["frames"]) >= 8, f"hero_param {eng} {tag} ({q}): {'the old courier' if not who else HEROES.get(who, 'nl-hero9')} runs ({len(fine)} files, {mine}; frames {seen['frames']})")
        new = [l for l in logs[n0:] if "error" in l.lower() and "404" not in l and "hero" not in l]; del logs[n0:]; logs.extend(new)
        ctx.close()
    b.close()


def reaction(pw):
    """Whatever the screen, there is time to see a thing coming: 1.5 s at the start of a run, 0.8 s at top speed."""
    b = launch(pw)
    for w, h, dpr, phone in ((360, 640, 3, True), (390, 844, 3, True), (412, 915, 2, True), (1440, 900, 1, False)):
        ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=phone, has_touch=phone, reduced_motion="reduce")
        page = ctx.new_page(); route(page, logs)
        page.goto(serve() + "?egg=tram"); page.wait_for_function("window.TramRun && window.TramRun.state().phase === 'title'", timeout=T)
        r = page.evaluate("(() => { const l = window.TramRun.layout(), s = window.TramRun.state(); return { start: (l.W - l.runX) / l.pxm / 12, top: (l.W - l.runX) / l.pxm / s.vmax, vmax: s.vmax, canvas: l.W + 'x' + l.H, hero: 100 * 41 / l.H, pads: window.TramRun.pads().length }; })()")
        ok(r["start"] >= 1.5 and r["top"] >= 0.8 - 1e-3, f"reaction_time {w}x{h}: {r['start']:.2f} s at the start, {r['top']:.2f} s at top speed ({r['vmax']} m/s, canvas {r['canvas']}, courier {r['hero']:.1f} % of the height)")
        ctx.close()
    b.close()


def files_check():
    """The pictures use only the 36 colours, and boarding is no heavier than before the redraw."""
    import gzip, re
    from PIL import Image
    js = (DIST / "egg" / "tram-run.js").read_text()
    block = js[js.index("// NL-PALETTE"):js.index("// /NL-PALETTE")]
    pal = {tuple(int(c[i:i + 2], 16) for i in (0, 2, 4)) for c in re.findall(r"#([0-9a-f]{6})", block)}
    # (each courier has a list of their own, written by the packer: tools/nl_art.py cast)
    own = json.loads((pathlib.Path(__file__).resolve().parent.parent / "ai/egg/nl/heroes/colours.json").read_text()); rgb = lambda a: [tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in a]
    ok(set(own) == set(map(str, HEROES)) and max(map(len, own.values())) <= 40 and all(len(set(own[a]) ^ set(own[b])) >= 20 for a in own for b in own if a < b), f"palette: each of the five couriers has at most 40 colours, and they are not the same ones ({ {HEROES[int(k)]: len(v) for k, v in own.items()} })")
    for p in sorted((DIST / "egg" / "px").glob("*.png")):
        im = Image.open(p).convert("RGBA"); cols = {c for _, c in im.getcolors(1 << 20)}
        n = re.match(r"nl-hero(\d+)", p.name); new = set(rgb(own[n[1]])) if n else set().union(*map(rgb, own.values())) if p.name == "nl-cast.png" else set()
        ok(len(pal) == 36 and all(a in (0, 255) for *_, a in cols) and {c[:3] for c in cols if c[3]} <= pal | new, f"palette: {p.name} uses only the 36 colours{f' and the {len(new - pal)} of its own' if new else ''}, no half-transparent pixel ({len({c[:3] for c in cols if c[3]})} of them)")
    wire = {p.name: len(gzip.compress(p.read_bytes(), 6)) if p.suffix in (".js", ".json") else p.stat().st_size for p in (DIST / "egg").rglob("*") if p.is_file() and p.suffix != ".md"}
    # boarding has one courier, the one chosen; the old red one is fetched only when that fails
    sizes = {n: sum(wire[f] for f in egg_files(n)) for n in HEROES}; print("   ", json.dumps({f: wire[f] for f in EGG_FILES}))
    ok(set(wire) == set(EGG_FILES) | {f"nl-hero{n}.png" for n in HEROES} | {"nl-courier.json", "nl-courier.png"}, f"payload: no file is there that nobody asks for ({len(wire)})")
    # (README and the pull request say "about 315 KB on the wire", measured on the preview; this is the same files compressed here)
    ok(max(sizes.values()) <= WEIGHT, f"payload: boarding is at most {max(sizes.values())} bytes compressed, whoever is chosen ({ {HEROES[n]: v for n, v in sizes.items()} }; allowed: {WEIGHT})")


def at_age(page, a, what):
    """Waits, in the page, until the menu now up is `a` seconds old."""
    return wait(page, f"window.TramRun.menu() && window.TramRun.menu().kind && window.TramRun.menu().age >= {a}", what, 10000)


def straddle(pw, eng):
    """A press that begins before the menu takes presses and ends after it presses nothing: a finger put down on START
    0.88 s after the tap that skipped the ride and lifted at 1 s, the same on COURIER at the end of a run, a click on
    RESUME at once after pausing. (Escape and P resume a pause at once, inside the wait: the key that paused takes it away.)"""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    for phone, w, h in ((True, 390, 844), (False, 1280, 720)):
        if phone and eng != "chromium":
            continue  # (only Chromium can hold a finger down)
        good, bad = 0, []
        for _ in range(3):
            ctx, page = deep(b, "straddle", w, h, phone); wait(page, BOARDED, "the ride is on", 30000); cdp = ctx.new_cdp_session(page) if phone else None
            (page.touchscreen.tap if phone else page.mouse.click)(w / 2, h / 2); wait(page, "window.TramRun.state().phase === 'title'", "the menu comes", 5000)
            page.evaluate(DOWNS); q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.label === 'Start').css"); x, y = q["x"] + q["w"] / 2, q["y"] + q["h"] / 2
            at_age(page, 0.88, "0.88 s")
            if phone:
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
            else:
                page.mouse.move(x, y); page.mouse.down()
            at_age(page, 1.0, "1 s")
            if phone:
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            else:
                page.mouse.up()
            page.wait_for_timeout(500); d, u = page.evaluate("[window.__downs[0], window.__ups[0]]"); s = st(page)
            if d is not None and u is not None and d < 0.95 <= u:
                good += 1
                if s["phase"] != "title":
                    bad.append((round(d, 3), round(u, 3), s["phase"]))
            ctx.close()
        ok(good >= 2 and not bad, f"straddle {eng} {w}x{h}: a press on START that began at 0.88 s and ended after 0.95 s presses nothing ({good} of 3 in time, bad: {bad})")
    # a touch as a phone sends it (in both engines): down on START at 0.88 s while it lets presses through, up and the click
    # on START itself after 0.95 s. (On main START takes that click; a mouse press across the same time presses nothing on main either.)
    ctx, page = deep(b, "straddle touch", 1280, 720, False); wait(page, BOARDED, "the ride is on", 30000); page.mouse.click(640, 360); wait(page, "window.TramRun.state().phase === 'title'", "the menu comes", 5000)
    TOUCH = "(k) => { const b = [...document.querySelectorAll('#tramRun .tr-card button')].find((q) => q.textContent === 'Start'), o = { bubbles: true, composed: true, pointerType: 'touch', isPrimary: true, pointerId: 7 }; if (k === 'down') b.dispatchEvent(new PointerEvent('pointerdown', o)); else { b.dispatchEvent(new PointerEvent('pointerup', o)); b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); } return window.TramRun.menu().age; }"
    at_age(page, 0.88, "0.88 s"); d = page.evaluate(TOUCH, "down"); at_age(page, 1.05, "1.05 s"); page.wait_for_timeout(100); u = page.evaluate(TOUCH, "up"); page.wait_for_timeout(300)
    ok(st(page)["phase"] == "title" and d < 0.95 <= u, f"straddle {eng}: a touch on START from {d:.2f} s to {u:.2f} s, its click on START itself, presses nothing ({st(page)['phase']}; on main it starts the run)")
    ctx.close()
    # a finger put down in the run where RUN AGAIN will be, held through the end of the run and lifted once the end screen
    # is ready: a press that was down when the menu came presses nothing (on main it starts a new run). Chromium only.
    if eng == "chromium":
        ctx, page = deep(b, "straddle held", 844, 390, True); cdp = ctx.new_cdp_session(page); phase_is(page, "title", 30000); page.get_by_role("button", name="Start").tap(); phase_is(page, "run", 5000)
        wait(page, "window.TramRun.state().phase === 'over' && window.TramRun.menu().ready", "the run ends", 240000)
        q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.label === 'Run again').css"); x, y = q["x"] + q["w"] / 2, q["y"] + q["h"] / 2
        page.touchscreen.tap(x, y); phase_is(page, "run", 5000); page.wait_for_timeout(500)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        wait(page, "window.TramRun.state().phase === 'over' && window.TramRun.menu().ready", "the run ends under the finger", 240000); at_age(page, 1.2, "1.2 s")
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); page.wait_for_timeout(400); s1 = st(page)["phase"]
        page.touchscreen.tap(x, y); page.wait_for_timeout(400); s2 = st(page)["phase"]
        ok(s1 == "over" and s2 == "run", f"straddle {eng}: a finger held from the run and lifted on RUN AGAIN once the end screen is ready presses nothing; the next tap does ({s1}, {s2}; on main the lift starts a run)")
        ctx.close()
    # the end of a run: COURIER
    ctx, page = deep(b, "straddle end", 844, 390, False); phase_is(page, "title", 30000); page.get_by_role("button", name="Start").click(); phase_is(page, "run", 5000)
    page.evaluate(CRASH); wait(page, "window.TramRun.state().phase === 'over'", "the run ends", 240000); page.evaluate(DOWNS)
    q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.label === 'Courier').css"); page.mouse.move(q["x"] + q["w"] / 2, q["y"] + q["h"] / 2)
    at_age(page, 0.88, "0.88 s"); page.mouse.down(); at_age(page, 1.0, "1 s"); page.mouse.up(); page.wait_for_timeout(400); d, u = page.evaluate("[window.__downs[0], window.__ups[0]]")
    ok(st(page)["phase"] == "over" and d < 0.95 <= u, f"straddle {eng}: on the end screen, a press on COURIER from {d:.2f} s to {u:.2f} s presses nothing ({st(page)['phase']})")
    page.wait_for_timeout(300); page.mouse.down(); page.mouse.up(); ok(wait(page, "window.TramRun.state().phase === 'title'", "COURIER", 4000), f"straddle {eng}: pressed again, COURIER works")
    # the pause menu: a click on RESUME at once does nothing; once it is ready it resumes; P resumes at once
    phase_is(page, "title", 6000); page.get_by_role("button", name="Start").click(); phase_is(page, "run", 5000); page.wait_for_timeout(600); page.keyboard.press("KeyP"); wait(page, "window.TramRun.state().phase === 'paused'", "pause", 3000)
    q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.label === 'Resume').css"); x, y = q["x"] + q["w"] / 2, q["y"] + q["h"] / 2
    page.mouse.click(x, y); a = page.evaluate("window.TramRun.menu().age"); page.wait_for_timeout(200); s1 = st(page)["phase"]
    at_age(page, 1.0, "1 s"); page.mouse.click(x, y); page.wait_for_timeout(300); s2 = st(page)["phase"]
    ok(s1 == "paused" and s2 == "run" and a < 0.95, f"straddle {eng}: a click on RESUME {a:.2f} s after pausing does nothing, one after a second resumes ({s1}, {s2})")
    page.wait_for_timeout(300); page.keyboard.press("KeyP"); wait(page, "window.TramRun.state().phase === 'paused'", "pause", 3000); page.wait_for_timeout(100); page.keyboard.press("KeyP"); page.wait_for_timeout(200)
    ok(st(page)["phase"] == "run", f"straddle {eng}: P pressed again at once resumes (as meant: the key that paused takes the pause away) ({st(page)['phase']})")
    ctx.close(); b.close()


# what a page has running: listeners on the window and the document, intervals, and animation frames asked for in each
# frame the browser draws (a count per frame, so a busy machine that draws fewer frames does not change it)
LEAKS = """(() => { const I = new Set(), live = new Map(); let raf = 0, ids = 0;
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener, cap = (o) => !!(o === true || o && o.capture);
  const key = (t, k, f, o) => (t === window ? 'w' : 'd') + '|' + k + '|' + cap(o) + '|' + (f && typeof f === 'function' ? (f.__id || (f.__id = ++ids)) : String(f));
  EventTarget.prototype.addEventListener = function (k, f, o) { if (this === window || this === document) live.set(key(this, k, f, o), 1); return add.call(this, k, f, o); };
  EventTarget.prototype.removeEventListener = function (k, f, o) { if (this === window || this === document) live.delete(key(this, k, f, o)); return rem.call(this, k, f, o); };
  const si = window.setInterval, ci = window.clearInterval, ra = window.requestAnimationFrame;
  window.setInterval = function (...a) { const id = si.apply(this, a); I.add(id); return id; }; window.clearInterval = function (id) { I.delete(id); return ci.call(this, id); };
  window.requestAnimationFrame = function (f) { raf++; return ra.call(this, f); };
  window.__leaks = async () => { const r0 = raf; let n = 0; await new Promise((q) => { const f = () => (++n >= 30 ? q() : ra.call(window, f)); ra.call(window, f); }); return { listeners: live.size, intervals: I.size, perFrame: +((raf - r0) / n).toFixed(2) }; };
})()"""


def boardings(pw, eng):
    """Three boardings in one page, each left by BACK: nothing of the game stays behind (listeners, intervals, frames)."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch(); ctx = b.new_context(viewport={"width": 1280, "height": 720}); ctx.add_init_script(LEAKS); page = ctx.new_page(); route(page, logs)
    page.goto(serve() + "?egg=tram"); seen = []
    for i in range(3):
        if i:
            page.evaluate("window.__vc.egg.board ? window.__vc.egg.board() : document.getElementById('tramEgg').click()")
        wait(page, BOARDED, f"boarding {i + 1}", 30000); page.mouse.click(640, 360); phase_is(page, "title", 10000)
        page.get_by_role("button", name="Back to the city").click(); wait(page, "!document.getElementById('tramRun')", "the game closes", 5000); page.wait_for_timeout(600)
        seen.append(page.evaluate("window.__leaks()"))
    a, c = seen[0], seen[-1]
    ok(c["listeners"] <= a["listeners"] and c["intervals"] <= a["intervals"] and c["perFrame"] <= a["perFrame"] + 0.2, f"boardings {eng}: after the third boarding nothing more is left running than after the first ({seen})")
    ctx.close(); b.close()

# a hidden tab and slow frames, as a browser does them: no animation frame while hidden (document.hidden, visibilitychange),
# or every frame late
STALL = """(() => { const real = window.requestAnimationFrame.bind(window), q = []; let hid = false; window.__hold = false; window.__slow = 0;
  window.requestAnimationFrame = (f) => { if (window.__hold) { q.push(f); return 0; } if (window.__slow) { setTimeout(() => real(f), window.__slow); return 0; } return real(f); };
  Object.defineProperty(document, 'hidden', { get: () => hid, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => (hid ? 'hidden' : 'visible'), configurable: true });
  window.__hide = (v) => { hid = v; if (v) window.__hold = true; document.dispatchEvent(new Event('visibilitychange')); if (!v) { window.__hold = false; for (const f of q.splice(0)) real(f); } };
})()"""


def pinks(png):
    from PIL import Image
    import io
    return sum(1 for r, g, b in Image.open(io.BytesIO(png)).convert("RGB").getdata() if r > 200 and g < 150 and b > 90)


def drawn_first(pw, eng):
    """No menu takes a press before its buttons are drawn. A tab hidden in mid-run for 3 s (the run pauses itself): at
    once on coming back, a click where RUN AGAIN and BACK will be, and Space, do nothing; once the menu is drawn and its
    wait is over they work. Frames about 8 a second: START takes no click before it is drawn."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    for what in ("Run again", "Back to the city", "Space"):
        ctx = b.new_context(viewport={"width": 1280, "height": 720}); ctx.add_init_script(STALL); page = ctx.new_page(); route(page, logs)
        page.goto(serve() + "?egg=tram"); phase_is(page, "title", 30000); page.get_by_role("button", name="Start").click(); phase_is(page, "run", 5000); page.wait_for_timeout(1500)
        page.evaluate("window.__hide(true)"); page.wait_for_timeout(3000); page.evaluate("window.__hide(false)"); page.evaluate("new Promise((r) => requestAnimationFrame(() => r()))")
        s0 = st(page); m = page.evaluate("window.TramRun.menu().buttons.map((b) => [b.label, b.css.x + b.css.w / 2, b.css.y + b.css.h / 2])"); ready0 = page.evaluate("window.TramRun.menu().ready")
        act = (lambda: page.keyboard.press("Space")) if what == "Space" else (lambda q=next(q for q in m if q[0] == what): page.mouse.click(q[1], q[2]))
        act(); page.wait_for_timeout(250); s1 = st(page); gone = page.evaluate("!document.getElementById('tramRun')")
        ok(not gone and s1["phase"] == "paused" and s1["dist"] == s0["dist"], f"drawn_first {eng}: back from a hidden tab, {what} at once does nothing (menu ready on the first frame: {ready0}; then {'closed' if gone else s1['phase']}, {s0['dist']} m to {None if gone else s1['dist']} m)")
        if gone:
            ctx.close(); continue
        wait(page, "window.TramRun.menu().ready", "the menu gets ready", 6000); page.focus("#tramRun .tr-card .go") if what == "Space" else None; act(); page.wait_for_timeout(900)  # (BACK closes the game after a short iris)
        s2 = page.evaluate("window.TramRun && document.getElementById('tramRun') ? window.TramRun.state() : null")
        ok({"Run again": s2 and s2["phase"] == "run" and s2["dist"] < s0["dist"], "Back to the city": s2 is None, "Space": s2 and s2["phase"] == "run" and s2["dist"] >= s0["dist"]}[what], f"drawn_first {eng}: once the menu is drawn and ready, {what} works ({s2 and (s2['phase'], s2['dist'])})")
        ctx.close()
    # slow frames. Whether the menu was ready is read in the page as each click arrives, before the game sees it. A click
    # that lands just after it got ready rightly starts the run, but then START's pixels were not read at that moment:
    # that try is done again (up to three tries).
    for _ in range(3):
        ctx = b.new_context(viewport={"width": 1280, "height": 720}); ctx.add_init_script(STALL); page = ctx.new_page(); route(page, logs)
        page.goto(serve() + "?egg=tram"); wait(page, BOARDED, "the ride is on", 30000); page.evaluate("window.__slow = 110"); page.mouse.click(640, 360)
        wait(page, "window.TramRun.state().phase === 'title'", "the menu comes", 8000)
        q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.label === 'Start').css"); x, y = q["x"] + q["w"] / 2, q["y"] + q["h"] / 2
        page.evaluate("window.__clk = []; window.addEventListener('click', () => window.__clk.push(window.TramRun.menu() ? window.TramRun.menu().ready : null), true)")
        early, n, raced = [], 0, False
        while n < 40 and not page.evaluate("window.TramRun.menu().ready"):  # (a click every 0.1 s until it is ready: each must do nothing)
            page.mouse.click(x, y); n += 1; page.wait_for_timeout(60)
            if st(page)["phase"] != "title":
                if page.evaluate("window.__clk[window.__clk.length - 1]") is True:
                    raced = True
                else:
                    early.append(n)
                break
        if raced and not early:
            ctx.close(); continue
        break
    pre = sum(1 for r in page.evaluate("window.__clk") if r is False)
    age = page.evaluate("window.TramRun.menu() && window.TramRun.menu().age"); drawn = pinks(page.screenshot(clip={"x": q["x"], "y": q["y"], "width": q["w"], "height": q["h"]})) if not early else 0
    ok(not early and age is not None and drawn >= 40, f"drawn_first {eng}: with a frame every 0.12 s, {pre} clicks on START before the menu was ready did nothing; it got ready at {age or 0:.2f} s with START drawn ({drawn} pink pixels)" + (f"; click {early} pressed it early" if early else ""))
    page.mouse.click(x, y); ok(wait(page, "window.TramRun.state().phase === 'run'", "START", 4000), f"drawn_first {eng}: then START starts the run")
    ctx.close(); b.close()


# (width, height, screen scale, touch, menu over the courier accepted, sizes tried)
LOW = [(1920, 330, 1, 0, 0, ("normal", "big")), (1366, 300, 1, 0, 0, ("normal",)), (1440, 280, 2, 0, 0, ("normal", "big")),
       (2560, 200, 1, 0, 0, ("normal", "big")),  # developer tools docked low, half a wide screen: no menu on main
       (640, 800, 1, 0, 1, ("normal", "big")), (480, 600, 1, 0, 1, ("normal",)),  # small plain windows (a picture 160x200): no menu on main
       (412, 500, 2, 1, 1, ("normal", "big")),  # a small touch screen: no menu on main
       (640, 800, 2, 1, 0, ("normal", "big")), (480, 600, 2, 1, 0, ("normal",))]  # touch screens at 2x: main draws a working menu here too


def low_windows(pw, eng):
    """Small and low windows, each loaded fresh at that size: the menu comes and works (START runs, Escape leaves). On the
    low wide ones it is clear of the courier (on a window 200 px high only the buttons fit, along the top), and at 1920x330
    the end of a run takes COURIER; main has no working menu on any of them. On the small plain windows 640x800 and 480x600
    (1x) and the 412x500 touch screen, where main has no menu either, the picture is too small for a menu beside the
    courier and it may hang over him. The touch screens 640x800 and 480x600 at 2x, where main already draws a working
    menu, are kept to show it stays clear of the courier there."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    for w, h, dpr, touch, over_ok, sizes in LOW:
        tap = lambda page, x, y: (page.touchscreen.tap if touch else page.mouse.click)(x, y)
        new = lambda: b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=bool(touch), has_touch=bool(touch))
        for size in sizes:
            ctx = new(); page = ctx.new_page(); route(page, logs); page.goto(serve() + f"?egg=tram&size={size}")
            wait(page, BOARDED, "the ride is on", 30000); tap(page, w / 2, h / 2)
            if not wait(page, "window.TramRun.state().phase === 'title' && window.TramRun.menu().ready", f"low_windows {eng} {w}x{h}@{dpr} {size}: the start menu comes", 8000):
                ok(False, f"low_windows {eng} {w}x{h}@{dpr} {size}: START starts the run (no menu)"); ctx.close(); continue
            m = page.evaluate("window.TramRun.menu()"); bad = page.evaluate(COVER); labels = [q["label"] for q in m["buttons"]]
            over = [x for x in bad if "covers the courier" in x or "room for" in x]
            if m.get("bare") or over_ok:
                bad = [x for x in bad if x not in over]
            ok(not bad and {"Normal", "Bigger", "Start", "Back to the city"} <= set(labels) and (m.get("bare") or len(labels) == 9) and (not m.get("bare") or h < 250),
               f"low_windows {eng} {w}x{h}@{dpr} {size}: the start menu is drawn, all of it on screen, {'over the courier' if over else 'clear of the courier'} ({'the buttons alone' if m.get('bare') else 'board, windows and buttons'}; {bad[:3]})")
            q = next(q["css"] for q in m["buttons"] if q["label"] == "Start"); tap(page, q["x"] + q["w"] / 2, q["y"] + q["h"] / 2)
            ok(wait(page, "window.TramRun.state().phase === 'run'", "START", 4000), f"low_windows {eng} {w}x{h}@{dpr} {size}: START starts the run")
            if (w, h, size) == (1920, 330, "big"):
                page.evaluate(CRASH); wait(page, "window.TramRun.state().phase === 'over' && window.TramRun.menu().ready", "the run ends", 240000)
                m = page.evaluate("window.TramRun.menu()"); bad = page.evaluate(COVER); q = next((q["css"] for q in m["buttons"] if q["label"] == "Courier"), None)
                page.screenshot(path=str(OUT / f"low-{eng}-{w}x{h}-end.png"))
                ok(not bad and q, f"low_windows {eng} {w}x{h}: the end screen is drawn, clear of the courier ({bad[:3]})")
                if q:
                    tap(page, q["x"] + q["w"] / 2, q["y"] + q["h"] / 2)
                ok(q and wait(page, "window.TramRun.state().phase === 'title' && window.TramRun.menu().ready", "COURIER", 6000), f"low_windows {eng} {w}x{h}: COURIER brings back the choice")
            ctx.close()
        ctx = new(); page = ctx.new_page(); route(page, logs); page.goto(serve() + "?egg=tram")
        wait(page, BOARDED, "the ride is on", 30000); tap(page, w / 2, h / 2); wait(page, "window.TramRun.state().phase === 'title' && window.TramRun.menu().ready", "the menu", 8000)
        page.screenshot(path=str(OUT / f"low-{eng}-{w}x{h}@{dpr}.png")); page.keyboard.press("Escape")
        ok(wait(page, "!document.getElementById('tramRun') && !/egg=tram/.test(location.search)", "Escape", 4000), f"low_windows {eng} {w}x{h}@{dpr}: Escape leaves the game, the address too")
        ctx.close()
    b.close()


def ducks(pw, eng):
    """Tramlet and Hotfoot slide under the hanging signs on low frames of their own. In Normal they are never pressed down.
    In Bigger the courier's pixel is a whole number of screen pixels, so it is not always 4/3 of the street's (1.375 at a
    street scale of 8, 1.4 at 5, 2 at 1, the smallest pictures): Hotfoot is never pressed where it is at most 1.4, Tramlet
    by at most one and a half street pixels; at any scale no head goes higher than the sign lets it (28 street pixels,
    measured while the sign is right over them)."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    for w, h, dpr, phone in ((412, 915, 1, True), (390, 844, 3, True), (1440, 900, 2, False), (1920, 1080, 1, False), (600, 300, 1, False)):
        for n in (4, 5):
            for size in ("normal", "big"):
                if size == "normal" and (w, h) != (412, 915):
                    continue
                ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=phone, has_touch=phone); page = ctx.new_page(); route(page, logs)
                page.goto(serve() + f"?egg=tram&hero={n}&size={size}"); phase_is(page, "title", 30000); press(page, phone, page.get_by_role("button", name="Start")); phase_is(page, "run", 5000)
                wait(page, f"window.TramRun.state().wears === {n}", "the courier is on", 8000); page.evaluate(BOT)
                r = page.evaluate("""async () => { const R = window.TramRun, out = { n: 0, min: 1, top: 0, most: 0, signs: 0 }, t0 = performance.now(); let was = 0;
                  while (performance.now() - t0 < 45000 && R.state().phase === 'run') { const s = R.state(), h = R.layout().hero;
                    if (h && h.sign >= 0.999 && s.slide && s.y === 0) { out.n++; out.min = Math.min(out.min, h.duck); out.top = Math.max(out.top, h.h); out.most = Math.max(out.most, h.h / h.duck - h.h); if (!was) out.signs++; was = 1; } else was = 0;
                    if (out.signs >= 3 && !was) break; await new Promise((q) => requestAnimationFrame(q)); }
                  const sc = R.state().scale; out.q = Math.max(sc + 1, Math.round(sc * 4 / 3)) / sc; return out; }""")
                q = r["q"] if size == "big" else 1
                never = size == "normal" or q <= 4 / 3 + 0.01 or n == 5 and q <= 1.4
                fine = r["n"] >= 10 and r["top"] <= 28.5 and (r["min"] >= 0.999 if never else r["most"] <= 1.5 if q <= 1.4 else True)
                ok(fine, f"ducks {eng} {w}x{h}@{dpr}: {HEROES[n]} at {size} size (pixel {q:.3g} of the street's) under {r['signs']} signs: {'never pressed' if never else 'pressed by at most one and a half street pixels' if q <= 1.4 else 'no head above the sign'} ({r['n']} frames, at most {r['top']} street pixels high, pressed by up to {r['most']:.1f}, least {r['min']:.3f})")
                page.evaluate(CRASH); ctx.close()
    b.close()


# ---- the menus: what they must not cover, when they take a press, what the marks on them mean ----
# (width, height, device pixels per CSS pixel, touch): phones and tablets both ways up, common windows of a computer
MENU_AT = [(320, 568, 2, 1), (360, 640, 3, 1), (360, 800, 1, 1), (375, 548, 2, 1), (375, 667, 2, 1), (390, 664, 3, 1), (390, 844, 3, 1), (412, 915, 2, 1), (412, 915, 2.625, 1), (430, 932, 3, 1), (768, 1024, 2, 1), (820, 1180, 2, 1),
           (568, 320, 2, 1), (640, 360, 3, 1), (667, 375, 2, 1), (844, 390, 3, 1), (915, 412, 2.625, 1), (932, 430, 3, 1), (1024, 768, 2, 1), (1180, 820, 2, 1), (1366, 1024, 2, 1),
           (700, 700, 1, 0), (768, 1024, 1, 0), (800, 900, 1, 0), (800, 340, 1, 0), (1024, 768, 1, 0), (1180, 820, 1, 0), (1280, 600, 1, 0), (1280, 720, 1, 0), (1366, 625, 1, 0), (1366, 633, 1, 0), (1366, 768, 1, 0), (1440, 900, 1, 0), (1440, 900, 2, 0), (1512, 860, 2, 0), (1512, 982, 2, 0),
           (1536, 864, 1, 0), (1600, 790, 1, 0), (1920, 1010, 1, 0), (1920, 1080, 1, 0), (2560, 1080, 1, 0), (2560, 1440, 1, 0)]
# iPhones with the notch and the home bar (top, left and right, bottom, in CSS pixels), both ways up
NOTCHED = [(375, 812, 3, 1, (47, 0, 34)), (390, 844, 3, 1, (47, 0, 34)), (430, 932, 3, 1, (59, 0, 34)), (812, 375, 3, 1, (0, 47, 21)), (844, 390, 3, 1, (0, 47, 21)), (932, 430, 3, 1, (0, 59, 21))]
# every drawn part of the menu and every real button against the courier as drawn (on the glass, in device pixels), the
# room kept for the largest of them, the score and hearts, and the edges of the screen
COVER = """() => { const R = TramRun, m = R.menu(), L = R.layout(), h = L.hero; if (!m || !m.board) return ['no menu'];
  const sc = R.state().scale, k = devicePixelRatio, at = document.querySelector('#tramRun canvas.tr-game').getBoundingClientRect(), bad = [];
  const parts = [['board', m.board.x, m.board.y, m.board.w + 2, m.board.h + 3], ...(m.strip ? [['windows', m.strip.x - 1, m.strip.y, m.strip.w + 2, m.strip.h + 1]] : []), ...(m.plate ? [['plate', m.plate.x, m.plate.y, m.plate.w, m.plate.h]] : []), ...m.buttons.map((b) => [b.label, b.x, b.y, b.w, b.h])];
  const real = m.buttons.map((b) => ['button ' + b.label, (b.css.x - at.left) * k / sc, b.css.y * k / sc, b.css.w * k / sc, b.css.h * k / sc]), glass = h.glass.map((v) => v / sc);
  const no = [['the courier', ...glass], ...(m.keep ? [['the room for the largest courier', m.keep[0], m.keep[1], m.keep[2] - m.keep[0], L.ground - m.keep[1]]] : [])]; if (m.kind !== 'title') no.push(['the score and the hearts', 0, 0, 52 + m.safe.l, 24 + (m.hudTop || 0)]);
  for (const [n, x, y, w, t] of [...parts, ...real]) { if (x < -0.6 || y < -0.6 || (x + w) * sc / k > innerWidth + 1 || (y + t) * sc / k > innerHeight + 1) bad.push(n + ' is off the screen');
    if (x < m.safe.l - 0.6 || y < m.safe.t - 0.6 || (x + w) * sc / k > innerWidth - m.safe.r * sc / k + 1 || (y + t) * sc / k > innerHeight - m.safe.b * sc / k + 1) bad.push(n + ' is under the notch or the home bar');
    for (const [o, a, b, c, d] of no) { const ox = Math.min(x + w, a + c) - Math.max(x, a), oy = Math.min(y + t, b + d) - Math.max(y, b); if (ox > 0.01 && oy > 0.01) bad.push(`${n} covers ${o} by ${ox.toFixed(0)}x${oy.toFixed(0)}`); } }
  if (glass[0] < -0.01) bad.push('the courier is cut by the left edge by ' + (-glass[0]).toFixed(1)); if (h.h < 30 && m.kind === 'title') bad.push('no courier?');
  return bad; }"""


def menus_clear(pw):
    """On every menu (start, pause, pause in mid-jump, end of a run), in both sizes, on every screen of MENU_AT: no board,
    window, plate or button lies over the courier, the score or the hearts, and nothing is off the screen or, on the
    iPhones of NOTCHED, under the notch or the home bar."""
    b = pw.chromium.launch(); seen = {}; pages = []

    def notch(cdp, v):
        if cdp:
            cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": v[4][0], "left": v[4][1], "right": v[4][1], "bottom": v[4][2]}})
    for size in ("normal", "big"):
        for dpr, touch, at in [(*k, [v for v in MENU_AT if v[2:] == k]) for k in sorted({v[2:] for v in MENU_AT})] + [(3, 1, NOTCHED)]:
            ctx = b.new_context(viewport={"width": at[0][0], "height": at[0][1]}, device_scale_factor=dpr, is_mobile=bool(touch), has_touch=bool(touch)); page = ctx.new_page(); route(page, logs)
            cdp = ctx.new_cdp_session(page) if at is NOTCHED else None; notch(cdp, at[0])
            page.goto(serve() + f"?egg=tram&hero=3&size={size}"); phase_is(page, "title"); pages.append((size, at, page, cdp))

    def look(kind, size, at, page, cdp):
        for v in at:
            notch(cdp, v); page.set_viewport_size({"width": v[0], "height": v[1]})
            page.wait_for_function("([w, h]) => innerWidth === w && innerHeight === h && TramRun.layout().W === Math.ceil(Math.round(w * devicePixelRatio) / TramRun.state().scale) && TramRun.layout().H === Math.ceil(Math.round(h * devicePixelRatio) / TramRun.state().scale)", arg=[v[0], v[1]], timeout=20000)
            page.evaluate("() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))")  # (drawn at the new size)
            bad = page.evaluate(COVER); a = seen.setdefault((kind, size), [0, []]); a[0] += 1; safe = page.evaluate("window.TramRun.menu().safe")
            if cdp and not (safe["t"] if v[4][0] else safe["l"] and safe["r"]):
                bad.append(f"the notch is not seen ({safe})")
            if bad:
                a[1].append((v, bad[:4]))
    for size, at, page, cdp in pages:
        look("start", size, at, page, cdp)
        for n in (1, 2, 4, 5, 3):  # (the room kept is the same for all five: at one screen each of them fits into it)
            page.evaluate("(n) => [...document.querySelectorAll('.tr-card button')][n - 1].click()", n); page.wait_for_function(f"window.TramRun.state().wears === {n}"); page.wait_for_timeout(80)
            bad = page.evaluate(COVER)
            if bad:
                seen[("start", size)][1].append((HEROES[n], bad[:4]))
        notch(cdp, at[0]); page.set_viewport_size({"width": at[0][0], "height": at[0][1]}); page.evaluate("document.querySelector('.tr-card .go').click()"); page.wait_for_function("window.TramRun.state().phase === 'run'"); page.wait_for_timeout(900)
        page.keyboard.press("KeyP"); look("pause", size, at, page, cdp); page.keyboard.press("KeyP")
        page.evaluate("async () => { const R = window.TramRun, raf = () => new Promise((r) => requestAnimationFrame(r)); R.act('jump'); for (let i = 0; i < 200 && R.state().y < 1.3; i++) await raf(); }"); page.keyboard.press("KeyP"); look("pause in mid-jump", size, at, page, cdp); page.keyboard.press("KeyP")
    for size, at, page, cdp in pages:
        phase_is(page, "over", 240000); look("end", size, at, page, cdp)
    for (kind, size), (n, bad) in seen.items():
        ok(not bad, f"menus_clear {kind} menu, {size}: at {n} screens from 320x568 to 2560x1440 nothing covers the courier, the score or the hearts, or lies under an iPhone's notch or home bar ({len(bad)} bad: {bad[:3]})")
    b.close()


DOWNS = "window.__downs = []; window.__ups = []; for (const [k, a] of [['pointerdown', window.__downs], ['pointerup', window.__ups]]) addEventListener(k, () => { const m = window.TramRun && window.TramRun.menu(); a.push(m && m.kind ? m.age : -1); }, true)"  # the menu's age at every press
BOARDED = "window.TramRun && window.TramRun.state() && window.TramRun.state().ride && window.TramRun.menu()"  # (the ride is on and the street is in: a tap ends it at once)
FOCUS = "(document.activeElement && document.activeElement.textContent) || ''"


def late_taps(pw, eng):
    """Two taps to skip the ride: wherever and whenever the second one falls, the menu stays, with nothing chosen and
    START in focus. The same for keys, for a key held down, and for a double tap on COURIER at the end of a run."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    for phone, w, h in ((True, 390, 844), (True, 412, 915), (False, 1280, 720)):
        bad, n = [], 0
        for spot in ("the middle", "SKIP", "lower right"):
            for gap in (150, 400, 800):
                ctx, page = deep(b, "late", w, h, phone); wait(page, BOARDED, "the ride is on", 30000)
                box = page.locator(".tr-skip").bounding_box(); x, y = {"the middle": (w / 2, h / 2), "SKIP": (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2), "lower right": (w * .75, h * .48)}[spot]
                tap = (lambda: page.touchscreen.tap(x, y)) if phone else (lambda: page.mouse.click(x, y))
                tap(); page.wait_for_function("window.TramRun.state().phase === 'title'", timeout=5000)
                page.evaluate(DOWNS); page.wait_for_timeout(gap); tap(); took = page.evaluate("window.__downs.length ? window.__downs[window.__downs.length - 1] * 1000 : 9e9")  # (when the page felt it, on the menu's own clock)
                page.wait_for_timeout(1300); s = st(page); f = page.evaluate(FOCUS); n += took < 950  # (a machine so slow that the tap came after the menu was ready proves nothing)
                s = s or {}
                if not (s.get("phase") == "title" and s.get("hero") == 1 and s.get("size") == "normal" and f == "Start") and took < 950:
                    bad.append((spot, gap, round(took), s.get("phase", "closed"), s.get("hero"), s.get("size"), f))
                ctx.close()
        ok(not bad and n >= 6, f"late_taps {eng} {w}x{h}: a second tap 0.15, 0.4 or 0.8 s after the one that skips the ride, in the middle, on SKIP and lower right, presses nothing, and START keeps the focus ({n} of 9 tries in time, bad: {bad[:3]})")
    ctx, page = deep(b, "late keys", 1280, 720, False); wait(page, BOARDED, "the ride is on", 30000)
    page.keyboard.press("Tab"); page.keyboard.press("Tab"); inside = page.evaluate("!!document.activeElement.closest('#tramRun')"); ok(inside and st(page)["ride"], f"late_taps {eng}: Tab during the ride stays in the game")
    page.keyboard.press("Space"); page.wait_for_timeout(400); page.keyboard.press("Space"); page.wait_for_timeout(150); page.keyboard.press("Escape"); page.wait_for_timeout(100); page.keyboard.press("Enter"); page.wait_for_timeout(700)
    ok(st(page)["phase"] == "title" and page.evaluate(FOCUS) == "Start", f"late_taps {eng}: Space, Escape and Enter right after the skip press nothing in the menu")
    ctx.close(); ctx, page = deep(b, "held key", 1280, 720, False); wait(page, BOARDED, "the ride is on", 30000)
    for _ in range(40):  # (held down all the way through the ride's end: the keyboard repeats it)
        page.keyboard.down("Enter"); page.wait_for_timeout(40)
    held = st(page)["phase"]; page.keyboard.up("Enter"); page.wait_for_timeout(150); up = st(page)["phase"]; page.keyboard.press("Enter"); page.wait_for_timeout(150)
    ok(held == up == "title" and st(page)["phase"] == "run", f"late_taps {eng}: Enter held down to skip the ride does not start the run; let go and pressed again it does ({held}, {up}, {st(page)['phase']})")
    ctx.close()
    # Escape held down from the ride, past the time the menu takes presses: the keyboard's repeats do not leave the game
    ctx, page = deep(b, "held escape", 1280, 720, False); wait(page, BOARDED, "the ride is on", 30000)
    for _ in range(55):
        page.keyboard.down("Escape"); page.wait_for_timeout(40)
    held = page.evaluate("document.getElementById('tramRun') ? window.TramRun.state().phase : 'closed'"); page.keyboard.up("Escape"); page.wait_for_timeout(200)
    page.keyboard.press("Escape"); gone = wait(page, "!document.getElementById('tramRun')", "Escape pressed again leaves", 4000)
    ok(held == "title" and gone, f"late_taps {eng}: Escape held down from the ride does not leave the game; let go and pressed again it does ({held})")
    ctx.close()
    # P held down in a run: it pauses once and the repeats do not flip the pause on and off
    ctx, page = deep(b, "held p", 1280, 720, False); phase_is(page, "title", 30000); page.get_by_role("button", name="Start").click(); phase_is(page, "run", 5000); page.wait_for_timeout(500)
    seen = set()
    for _ in range(30):
        page.keyboard.down("KeyP"); page.wait_for_timeout(40); seen.add(st(page)["phase"])
    page.keyboard.up("KeyP"); page.wait_for_timeout(150); held = st(page)["phase"]; page.keyboard.press("KeyP"); page.wait_for_timeout(200)
    ok(seen == {"paused"} and held == "paused" and st(page)["phase"] == "run", f"late_taps {eng}: P held down pauses once and stays paused; let go and pressed again it resumes ({sorted(seen)}, {held}, {st(page)['phase']})")
    ctx.close()
    ctx, page = deep(b, "late end", 412, 915, True, query="?egg=tram&size=big"); phase_is(page, "title", 30000); page.get_by_role("button", name="Start").tap(); phase_is(page, "run", 5000)
    page.wait_for_function("window.TramRun.state().phase === 'over'", timeout=240000); m = page.evaluate("window.TramRun.menu().buttons.map((b) => [b.label, b.css.x + b.css.w / 2, b.css.y + b.css.h / 2])"); go = next(q for q in m if q[0] == "Run again")
    page.touchscreen.tap(go[1], go[2]); page.wait_for_timeout(200); ok(st(page)["phase"] == "over", f"late_taps {eng}: a jump tapped as the run ends does not press RUN AGAIN")
    phase_is(page, "over"); m = page.evaluate("window.TramRun.menu().buttons.map((b) => [b.label, b.css.x + b.css.w / 2, b.css.y + b.css.h / 2])"); c = next(q for q in m if q[0] == "Courier")
    page.touchscreen.tap(c[1], c[2]); page.wait_for_timeout(120); page.touchscreen.tap(c[1], c[2]); page.wait_for_timeout(400); page.touchscreen.tap(c[1], c[2]); page.wait_for_timeout(1200); s = st(page)
    ok(s["phase"] == "title" and s["size"] == "big" and s["hero"] == 1 and page.evaluate("localStorage.getItem('vc-tram-size')") in (None, "big") and page.evaluate(FOCUS) == "Start", f"late_taps {eng}: a double tap on COURIER opens the choice and changes nothing in it ({s['phase']}, {s['size']}, courier {s['hero']})")
    ctx.close(); b.close()


def cyan(png):
    """The share of a picture in the tubes' bright cyan."""
    from PIL import Image
    import io
    d = list(Image.open(io.BytesIO(png)).convert("RGB").getdata())
    return sum(1 for r, g, b in d if g > 150 and b > 150 and r < 140) / max(1, len(d))


def menu_marks(pw, eng):
    """What is chosen and where the mouse or the keyboard is look different; the sill always names the chosen courier;
    START is lit whenever it can be pressed."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch(); ctx, page = deep(b, "marks", 1280, 720, False, query="?egg=tram&size=big"); phase_is(page, "title", 30000)
    shot = lambda l: page.evaluate("(l) => window.TramRun.menu().buttons.filter((q) => q.label === l).map((q) => [q.lit, q.outlined, q.ringed])[0]", l); sill = lambda: page.evaluate("window.TramRun.menu().sill")
    look = lambda: {l: shot(l) for l in ("Normal", "Bigger", "Start")}
    page.wait_for_timeout(300); rest = look()
    ok(rest["Bigger"][0] and not rest["Normal"][0] and rest["Start"][0], f"menu_marks {eng}: Bigger chosen: it is lit, Normal is dark, START is lit ({rest})")
    q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.label === 'Normal').css"); page.mouse.move(q["x"] + q["w"] / 2, q["y"] + q["h"] / 2); page.wait_for_timeout(250); over = look()
    fill = lambda l: cyan(page.screenshot(clip=page.evaluate("(l) => { const q = window.TramRun.menu().buttons.find((b) => b.label === l).css; return { x: q.x + 3, y: q.y + 3, width: q.w - 6, height: q.h - 6 }; }", l)))
    seen_fill = (fill("Bigger"), fill("Normal"))  # (the mouse is on Normal)
    ok(seen_fill[0] >= 0.6 and seen_fill[1] <= 0.35 and seen_fill[0] >= 2.5 * seen_fill[1], f"menu_marks {eng}: the chosen size is a filled plate, the one under the mouse only has its frame lit ({seen_fill[0]:.0%} and {seen_fill[1]:.0%} of their faces cyan)")
    page.mouse.move(5, 700); page.evaluate("[...document.querySelectorAll('.tr-card button')].find((b) => b.textContent === 'Start').focus()")
    for _ in range(12):
        page.keyboard.press("Tab")
        if page.evaluate(FOCUS) == "Normal":
            break
    page.wait_for_timeout(250); key = look()
    ok(over["Normal"] == [False, True, False] and key["Normal"] == [False, True, True] and over["Bigger"][0] and key["Bigger"][0] and over["Start"][0] and key["Start"][0], f"menu_marks {eng}: the mouse or the keyboard on Normal only outlines it; Bigger stays the lit one, START stays lit (mouse {over['Normal']}, keyboard {key['Normal']}: lit, outline, brackets)")
    q = page.evaluate("window.TramRun.menu().buttons.find((b) => b.hero === 4).css"); page.mouse.move(q["x"] + q["w"] / 2, q["y"] + q["h"] / 2); page.wait_for_timeout(250)
    ok(sill() == "Neon" and st(page)["hero"] == 1, f"menu_marks {eng}: with the mouse on Tramlet's window the sill still names the one chosen ({sill()})")
    page.mouse.down(); page.mouse.up(); page.wait_for_function("window.TramRun.state().wears === 4", timeout=8000); page.wait_for_timeout(150)
    ok(sill() == "Tramlet" and page.evaluate(FOCUS) == "Start", f"menu_marks {eng}: pressed, it names him, and the focus is on START again")
    ctx.close(); b.close()


def slow_line(pw, eng):
    """A slow or broken line: the second boarding waits for the street like the first; START waits for the chosen courier's
    picture, but not for ever, and nobody changes in mid-run; a picture that did not come can be asked for again."""

    b = (pw.chromium if eng == "chromium" else pw.webkit).launch()
    # second boarding
    ctx, page = deep(b, "slow", 412, 915, True); phase_is(page, "title", 30000); page.get_by_role("button", name="Back to the city").tap(); page.wait_for_function("!document.getElementById('tramRun')", timeout=5000)
    page.add_script_tag(content="(() => { const f = window.fetch; window.__slow = 1; window.fetch = (u, o) => (/nl-props\\.json/.test(String(u && u.url || u)) ? new Promise((r) => setTimeout(r, 6500)).then(() => f(u, o)) : f(u, o)); })()")
    page.evaluate("window.__vc.egg.board ? window.__vc.egg.board() : document.getElementById('tramEgg').click()"); page.wait_for_function("window.TramRun.state() ? window.TramRun.state().phase !== 'closed' : true", timeout=8000)
    seen = page.evaluate("""async () => { const R = window.TramRun, out = new Set(), t0 = performance.now(); let up = 0; while (performance.now() - t0 < 15000) { const now = performance.now(), r = document.getElementById('tramRun'), b = r && r.querySelectorAll('.tr-card button').length, ride = r && !!r.querySelector('.tr-ride:not(.out)'), m = b && R.state() && R.menu();
      if (b && !up) up = now; out.add(!r ? 'closed' : ride ? 'ride' : m && m.arrived ? 'menu' : b ? (now - up > 2500 ? 'buttons without a menu' : 'menu coming') : 'nothing'); if (m && m.arrived && m.ready) break; await new Promise((q) => requestAnimationFrame(q)); } return [...out]; }""")
    ok(seen[-3:] == ["ride", "menu coming", "menu"] and "buttons without a menu" not in seen, f"slow_line {eng}: the second boarding on a slow line rides until the street is there, then shows the menu ({seen})")
    page.get_by_role("button", name="Start").tap(); page.wait_for_timeout(1500); s = st(page); ok(s["phase"] == "run" and s["dist"] > 8, f"slow_line {eng}: and the run runs ({s['phase']}, {s['dist']} m)"); ctx.close()
    # START before the picture is here (the image is held back in the page, so the checks' own thread stays free)
    HOLD = "(() => { const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'); Object.defineProperty(HTMLImageElement.prototype, 'src', { ...d, set(v) { if (/nl-hero5\\.png/.test(v)) setTimeout(() => d.set.call(this, v), %d); else d.set.call(this, v); } }); })()"
    for ms, want, what in ((1800, 5, "START waits for the picture of the courier just chosen"), (9000, 1, "a picture that takes too long is not waited for: the one on the street runs, and stays the same through the run")):
        ctx = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True); page = ctx.new_page(); route(page, logs); page.add_init_script(HOLD % ms); page.goto(serve() + "?egg=tram"); phase_is(page, "title", 30000)
        page.get_by_role("button", name="Hotfoot").tap(); page.get_by_role("button", name="Start").tap(); t0 = page.evaluate("performance.now()"); page.wait_for_timeout(300); early = st(page)["phase"]; page.wait_for_function("window.TramRun.state().phase === 'run'", timeout=12000); t1 = page.evaluate("performance.now()"); w0 = st(page)["wears"]
        page.evaluate(BOT); page.wait_for_timeout(5500 if ms > 5000 else 1200); s = st(page)
        ok(early == "title" and w0 == s["wears"] == want and t1 - t0 < 7000, f"slow_line {eng}: {what} (the run began after {(t1 - t0) / 1000:.1f} s with {HEROES[w0]}, later {HEROES[s['wears']]})")
        if ms > 5000:
            end_run(page); page.get_by_role("button", name="Run again").tap(); phase_is(page, "run", 5000); ok(st(page)["wears"] == 5, f"slow_line {eng}: the next run has the one chosen ({HEROES.get(st(page)['wears'])})")
        ctx.close()
    # a lost picture, asked for again
    n0 = len(logs); ctx = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True); page = ctx.new_page(); route(page, logs); lost = [True]
    page.route("**/nl-hero2.png", lambda r: r.fulfill(status=404, body="") if lost[0] else r.continue_()); page.goto(serve() + "?egg=tram"); phase_is(page, "title", 30000)
    page.get_by_role("button", name="Skimmer").tap(); page.wait_for_function("window.TramRun.state().wears === 0", timeout=15000); lost[0] = False; page.wait_for_timeout(200)
    page.get_by_role("button", name="Skimmer").tap(); back = wait(page, "window.TramRun.state().wears === 2", f"slow_line {eng}: the picture is fetched again", 8000); ok(back, f"slow_line {eng}: a courier whose picture did not come is there after a second tap on the same window")
    keep = [l for l in logs[n0:] if "404" not in l and "hero2" not in l and "decode" not in l]; del logs[n0:]; logs.extend(keep); ctx.close(); b.close()


def turned(pw, eng):
    """The phone is turned in mid-run, both ways: every puddle drawn is as long as the one the rules use."""
    b = (pw.chromium if eng == "chromium" else pw.webkit).launch(); JS = """() => { const R = window.TramRun, L = R.layout(), rules = R.peek(200).filter((z) => z.type === 'puddle');
      return R.water().filter((q) => q.kind !== 'canal').map((q) => { const e = rules.find((z) => Math.abs(L.runX + z.dz * L.pxm - q.x) < 3); return { x: q.x, w: q.w, rule: e ? Math.round(e.len * L.pxm) : null, gone: q.x < L.runX }; }); }"""
    for a, c in (((412, 915), (915, 412)), ((915, 412), (412, 915))):
        ctx, page = deep(b, "turn", a[0], a[1], True); phase_is(page, "title", 30000); page.get_by_role("button", name="Start").tap(); phase_is(page, "run", 5000); page.evaluate(BOT); page.wait_for_function("window.TramRun.state().t > 3.5", timeout=20000)
        page.set_viewport_size({"width": c[0], "height": c[1]}); page.wait_for_timeout(250); got = []
        for _ in range(12):
            got += page.evaluate(JS); page.wait_for_timeout(250)
        off = [q for q in got if (abs(q["w"] - q["rule"]) > 1 if q["rule"] is not None else not q["gone"])]; got = [q for q in got if q["rule"] is not None]
        ok(len(got) >= 6 and not off and st(page)["phase"] == "run", f"turned {eng} {a[0]}x{a[1]} to {c[0]}x{c[1]}: the water drawn is the water the rules use ({len(got)} looks, off: {off[:2]})"); ctx.close()
    b.close()


def deep_link(b):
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


def old_link(b):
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


def calm(b):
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


def no_store(b):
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


def sound(b):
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


with sync_playwright() as pw:
    section(files_check)
    section(reaction, pw)
    section(menus_clear, pw)
    for eng_ in ("chromium", "webkit"):
        section(late_taps, pw, eng_)
        section(straddle, pw, eng_)
        section(drawn_first, pw, eng_)
        section(boardings, pw, eng_)
        section(low_windows, pw, eng_)
        section(ducks, pw, eng_)
        section(menu_marks, pw, eng_)
        section(slow_line, pw, eng_)
        section(turned, pw, eng_)
        for v_ in VIEWS:
            section(street, pw, eng_, *v_)
        section(squash_reads, pw, eng_)
        section(couriers, pw, eng_)
        section(choosing, pw, eng_)
        section(hero_param, pw, eng_)
    if os.environ.get("EGG_ONLY_STREET"):  # (just the new street, for working on it)
        print("street only, not a full run:", "pass" if not fails else f"{len(fails)} FAILED"); sys.exit(1 if fails else 0)
    b = launch(pw)
    for sz in SIZES:  # (--leave-out=findable,still_marker: the marker's timings need an idle machine)
        section(findable, b, *sz)
    section(still_marker, b)
    section(device, b, "desk", 1440, 900, False)
    section(device, b, "phone", 412, 915, True)
    section(deep_link, b)
    section(old_link, b)
    section(calm, b)
    section(no_store, b)
    section(sound, b)
    b.close()

sizes = {str(p.relative_to(DIST / "egg")): p.stat().st_size for p in sorted((DIST / "egg").rglob("*")) if p.is_file() and p.suffix != ".md"}  # the licence notice is never fetched
print("egg files:", json.dumps(sizes), f"total {sum(sizes.values()) / 1024:.1f} KB")
print(f"boarding downloads {sum(sizes[next(k for k in sizes if k.endswith(f))] for f in EGG_FILES) / 1024:.1f} KB in {len(EGG_FILES)} files before compression; {len(sizes)} files in all, one picture for each courier")
errs = [l for l in logs if "error" in l.lower()]
print("console errors:", len(errs)); [print("  ", e[:300]) for e in errs[:10]]
want = sum(EXPECT.get(k, v) for k, v in ran.items()); missing = [k for k in EXPECT if k not in ran]
for k in missing:
    if k.split()[0] not in LEAVE:
        ok(False, f"{k}: never ran, and it was not left out by name (--leave-out=)")
missing = [k for k in missing if k.split()[0] in LEAVE]
if os.environ.get("EGG_COUNTS"):
    print("EXPECT =", json.dumps(ran, indent=1))
print(f"{counted[0]} results counted, {want} expected from the {len(ran)} groups that ran" + (f"; {len(missing)} groups left out by name: {missing}" if missing else ""))
short = counted[0] < want
print("ALL PASS (egg)" if not fails and not errs and not short else f"{len(fails)} FAILED" + (f", and {want - counted[0]} results missing" if short else ""))
sys.exit(1 if fails or errs or short else 0)
