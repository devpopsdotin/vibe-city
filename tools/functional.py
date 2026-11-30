"""Exercise the real interaction paths (no test shortcuts for scroll smoothing).

    python3 functional.py <outdir> [--mode film|3d|stills]

Stop positions differ per mode, so they are read from window.__vc.stops().
Exits non-zero if any check fails.
"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve, launch
from playwright.sync_api import sync_playwright

OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
MODE = sys.argv[sys.argv.index("--mode") + 1] if "--mode" in sys.argv else "film"
QS = "" if MODE == "film" else f"?mode={MODE}"
logs, fails = [], []
T = 180000


def info(page): return page.evaluate("window.__vc.info()")


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def at(page, stop, tol=0.01):
    page.wait_for_function(f"Math.abs(window.__vc.info().p - window.__vc.stops()['{stop}']) < {tol}", timeout=T)


def boot(page, suffix=""):
    page.goto(serve() + QS + suffix)
    page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
    return page.evaluate("window.__vc.stops()")


with sync_playwright() as pw:
    b = launch(pw)
    page = b.new_context(viewport={"width": 700, "height": 560}).new_page()
    route(page, logs)
    S = boot(page)
    idx = list(S.keys())
    print(f"mode={page.evaluate('window.__vc.mode')} stops={ {k: round(v, 3) for k, v in S.items()} }")
    ok(page.evaluate("window.__vc.mode") == ("3d" if MODE == "3d" else "film"), f"page boots in {MODE} mode")
    # 1. rail travel to Agile State
    page.click(f'.rail button[data-i="{idx.index("agilestate")}"]')
    at(page, "agilestate")
    ok(abs(info(page)["p"] - S["agilestate"]) < 0.01, f"rail travel reaches Agile State (p={info(page)['p']:.3f})")
    page.wait_for_timeout(600)
    ok(page.locator("#sheet h2 .g-txt").inner_text().strip().upper() == "AGILE STATE", "sheet shows the Agile State card")
    # 2. enter via the sheet button, then exit
    page.click('#sheet [data-enter="agilestate"]')
    page.wait_for_function("window.__vc.info().inside === 'agilestate'", timeout=T)
    page.wait_for_timeout(500)
    ok(page.locator("#interior").is_visible(), "interior opens after the walk-in animation")
    ok(page.evaluate("document.documentElement.classList.contains('locked')"), "page scroll is locked inside")
    ok(page.locator("#intOpen").get_attribute("href") == "https://agilestate.run", "interior 'Open' button links the live site")
    page.screenshot(path=str(OUT / "inside-agile.png"))
    page.click("#exitBtn")
    page.wait_for_function("window.__vc.info().ov === null", timeout=T)
    ok(not page.evaluate("document.documentElement.classList.contains('locked')"), "exit unlocks scrolling")
    ok(page.locator("#interior").is_hidden() or not page.locator("#interior").is_visible(), "interior hidden after exit")
    # 3. directory: go to Sergiu Popa
    page.click("#dirBtn")
    ok(page.locator("#directory").is_visible(), "directory opens")
    page.click('#dirList [data-go="sergiu"]')
    at(page, "sergiu")
    ok(page.locator("#directory").is_hidden(), "directory closes and the camera travels to Sergiu Popa")
    # 4. Enter key opens the active building; hop to DevPops from the profile screen; Escape exits
    page.wait_for_timeout(700)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.keyboard.press("Enter")
    page.wait_for_function("window.__vc.info().inside === 'sergiu'", timeout=T)
    ok(True, "Enter key walks into Sergiu Popa")
    page.wait_for_timeout(600)
    page.click('[data-hop="devpops"]')
    page.wait_for_timeout(400)
    ok(info(page)["inside"] == "devpops" and abs(info(page)["p"] - S["devpops"]) < 0.01, "profile link hops into DevPops")
    ok("DEVPOPS" in page.locator("#intName").inner_text().upper(), "interior title switched to DevPops")
    page.keyboard.press("Escape")
    page.wait_for_function("window.__vc.info().ov === null", timeout=T)
    ok(info(page)["inside"] is None, "Escape walks back out")
    # 5. tap a building label from the sky
    page.click('.rail button[data-i="0"]')
    page.wait_for_function("window.__vc.info().p < 0.005", timeout=T)
    page.wait_for_timeout(500)
    kq = page.evaluate("String(window.__vc.stops().knights)")
    lab = page.locator(f'.plabel[data-travel="{kq}"]')
    ok(lab.bounding_box() is not None and lab.is_visible(), "Knights Quest label visible from the sky")
    lab.click()
    at(page, "knights")
    ok(True, "clicking a sky label lands at Knights Quest")
    # 6. showcase shop chip enters the shop (travels first)
    page.click(f'.rail button[data-i="{idx.index("devpops")}"]')
    at(page, "devpops")
    page.wait_for_timeout(600)
    page.click('#sheet [data-enter="techstart"]')
    page.wait_for_function("window.__vc.info().inside === 'techstart'", timeout=T)
    ok(True, "showcase chip walks into TechStart Solutions")
    page.screenshot(path=str(OUT / "inside-techstart.png"))
    page.click("#exitBtn")
    page.wait_for_function("window.__vc.info().ov === null", timeout=T)

    if MODE != "3d":
        # 7. door marker + scanner at a stop (desktop size, so the gate is clear of the sheet)
        pd = b.new_context(viewport={"width": 1280, "height": 800}).new_page()
        route(pd, logs)
        boot(pd)
        pd.evaluate(f"window.scrollTo(0, {S['knights']} * (document.documentElement.scrollHeight - innerHeight))")
        at(pd, "knights", 0.002)
        pd.wait_for_timeout(500)
        ok(pd.locator("#doorMark").is_visible(), "door marker shows on the Knights Quest gate")
        ok(pd.locator("#scan").is_visible(), "entrance scanner brackets show")
        pd.screenshot(path=str(OUT / "knights-door.png"))
        pd.click("#doorMark")
        pd.wait_for_function("window.__vc.info().inside === 'knights'", timeout=T)
        ok(True, "door marker walks into Knights Quest")
        pd.keyboard.press("Escape")
        pd.wait_for_function("window.__vc.info().ov === null", timeout=T)
        pd.context.close()
    if MODE == "film":
        # 8. scrubbing: scrolling into a clip seeks the matching frame
        segs = page.evaluate("""() => { const s = window.__vc.stops(); return [s.sky, s.smog, s.street, s.devpops]; }""")
        seen = []
        for k, (a, z) in enumerate(zip(segs, segs[1:])):
            for t in (0.4, 0.6, 0.8):
                p = a + (z - a) * t
                page.evaluate(f"window.__vc.setP({p})")
                page.evaluate("window.__vc.settle(30000)")
                i = info(page)
                seen.append((i["clip"], i["frame"]))
        ok(all(c and f > 0 for c, f in seen), f"clips a, b, c are scrubbed frame by frame {seen}")
        frames_c = [f for c, f in seen if c and c.startswith("c-")]
        ok(frames_c == sorted(frames_c) and len(set(frames_c)) == 3, "frames advance with scroll in clip c")
        # 9. past the clips the ride continues on stills
        page.evaluate(f"window.__vc.setP({(S['devpops'] + S['agilestate']) / 2})")
        page.evaluate("window.__vc.settle(30000)")
        ok(info(page)["item"] == "seg:devpops>agilestate" and info(page)["clip"] is None, "DevPops → Agile State runs on the stills crossfade")
        px = page.evaluate("""() => { const c = document.getElementById('city'), x = c.getContext('2d').getImageData(c.width / 2, c.height / 3, 1, 1).data; return x[0] + x[1] + x[2]; }""")
        ok(px > 40, f"the canvas shows footage (centre pixel sum {px})")

    # 10. deep links land on the building (and shops on their host)
    for hash_, stop, title in (("#knights", "knights", "K9TS KNIGHTS QUEST"), ("#sergiu", "sergiu", "SERGIU POPA"), ("#artisan-crafts", "devpops", "DEVPOPS")):
        p2 = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True).new_page()
        route(p2, logs)
        boot(p2, hash_)
        at(p2, stop)
        p2.wait_for_timeout(900)
        ok(p2.locator("#sheet h2 .g-txt").inner_text().strip().upper() == title, f"deep link {hash_} lands on {title.title()}")
        p2.context.close()
    if MODE == "film":
        # 11. reduced motion: stills only (no footage downloaded), instant travel
        pr = b.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce").new_page()
        route(pr, logs)
        boot(pr)
        ok(pr.evaluate("window.__vc.stillsOnly") and not info(pr)["clips"], "reduced motion uses the stills and loads no clips")
        pr.click(f'.rail button[data-i="{idx.index("knights")}"]')
        pr.wait_for_timeout(300)
        ok(abs(info(pr)["p"] - S["knights"]) < 0.002, "reduced motion travels without animating")
        pr.context.close()
    b.close()
    if MODE == "film":
        # 12. no WebGL: ?mode=3d falls back to the footage player
        b2 = pw.chromium.launch(args=["--disable-webgl", "--disable-3d-apis"])
        pg = b2.new_page()
        route(pg, logs)
        pg.goto(serve() + "?mode=3d")
        pg.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
        ok(pg.evaluate("window.__vc.mode") == "film" and pg.locator(".rail button").count() == 8, "without WebGL, ?mode=3d falls back to the footage player")
        b2.close()
errs = [l for l in logs if "error" in l.lower()]
print("console errors:", len(errs)); [print("  ", e[:300]) for e in errs[:10]]
print(f"{'ALL PASS' if not fails and not errs else f'{len(fails)} FAILED'} ({MODE})")
sys.exit(1 if fails or errs else 0)
