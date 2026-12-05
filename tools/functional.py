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
        # 8. scrubbing: every segment of the ride is a clip, sought frame by frame
        names = ["sky", "smog", "street", "devpops", "agilestate", "knights", "sergiu", "lot"]
        segs = [S[n] for n in names]
        seen = {}
        for a, z in zip(segs, segs[1:]):
            for t in (0.4, 0.6, 0.8):
                page.evaluate(f"window.__vc.setP({a + (z - a) * t})")
                page.evaluate("window.__vc.settle(30000)")
                i = info(page)
                seen.setdefault(i["clip"], []).append(i["frame"])
        clips = [c for c in seen if c]
        ok(None not in seen and len(clips) == 7, f"all 7 segments play footage {sorted(clips)}")
        ok(all(fr == sorted(fr) and len(set(fr)) == 3 and fr[0] > 0 for fr in seen.values()), f"frames advance with scroll in every clip {seen}")
        # each scrubbed frame sits inside the segment's trim window ([in, out] s, whole clip by default)
        win = page.evaluate("window.__vc.trims()")  # clip: [in s, out s or None, fps]
        inside = {c: all(win[c][0] * win[c][2] - 1 <= f <= (1e9 if win[c][1] is None else win[c][1] * win[c][2] + 1) for f in fr) for c, fr in seen.items() if c}
        ok(all(inside.values()), f"scrubbed frames stay inside each clip's trim window {win}")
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
        pr.wait_for_timeout(600)  # an instant jump; the margin only absorbs a busy machine
        ok(abs(info(pr)["p"] - S["knights"]) < 0.002, f"reduced motion travels without animating (p {info(pr)['p']:.4f} vs {S['knights']})")
        ok(not info(pr)["fx"]["on"] and "sky" not in info(pr)["idle"], "reduced motion: no rain/drops layer and no idle loop")
        pr.context.close()
    if MODE != "3d":
        # 14. living sky (idle loop) and weather in front of the footage, at phone size
        pw_ = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, device_scale_factor=2).new_page()
        route(pw_, logs)
        boot(pw_)
        fxi = lambda: info(pw_)["fx"]
        pw_.wait_for_function("(f => f.on && f.rain > 0.8 && f.drops > 0)(window.__vc.info().fx)", timeout=15000)
        f0 = fxi()
        ok(f0["cap"] <= 42 and f0["w"] <= 412 * 2.01, f"phone: drops capped and layer at most 2x ({f0})")
        if MODE == "film":
            pw_.wait_for_function("window.__vc.info().idle.sky.w === 1", timeout=30000)
            t0 = info(pw_)["idle"]["sky"]["t"]; pw_.wait_for_timeout(600); t1 = info(pw_)["idle"]["sky"]["t"]
            ok(t1 != t0, f"resting at the sky crossfades into the living loop and plays it ({t0} → {t1})")
            pw_.evaluate("window.scrollBy(0, 120)")
            pw_.wait_for_function("window.__vc.info().idle.sky.w < 0.02", timeout=1000)
            ok(True, "scrolling crossfades straight back to the scrubbed footage")
        else:
            ok("sky" not in info(pw_)["idle"], "stills mode does not load the idle loop")
        pw_.evaluate("window.__vc.setP(window.__vc.stops().devpops)")
        pw_.wait_for_timeout(3500)
        f1 = fxi()
        ok(f1["rain"] < 0.45 and f1["dropK"] < 0.35, f"street level: lighter rain and fewer drops ({f1})")
        pw_.evaluate("window.__vc.enter('devpops')"); pw_.evaluate("window.__vc.finish()")
        pw_.wait_for_function("(f => f.rain < 0.02 && f.drops === 0)(window.__vc.info().fx)", timeout=5000)
        ok(True, "no rain or drops inside a building")
        pw_.evaluate("window.__vc.exit()")
        pw_.wait_for_function("window.__vc.info().fx.rain > 0.2", timeout=8000)
        ok(True, "rain comes back outside")
        pw_.context.close()
        po = b.new_context(viewport={"width": 412, "height": 915}).new_page()
        route(po, logs)
        boot(po, ("&" if QS else "?") + "fx=off")
        ok(not info(po)["fx"]["on"] and po.evaluate("getComputedStyle(document.getElementById('weather')).display") == "none", "?fx=off turns rain and drops off")
        po.context.close()
    # 13. sound: off until asked, lazy-loads, crossfades indoors and back, remembered, pauses when hidden
    sctx = b.new_context(viewport={"width": 1280, "height": 800})
    ps = sctx.new_page()
    route(ps, logs)
    audio_reqs = []
    ps.on("request", lambda r: audio_reqs.append(r.url.split("?", 1)[0].rsplit("/", 1)[-1]) if "/audio/" in r.url else None)
    boot(ps)
    snd = lambda: ps.evaluate("window.__vcSound()")
    ps.wait_for_timeout(800)
    ok(not audio_reqs and snd()["state"] == "none" and ps.locator("#soundBtn").get_attribute("aria-pressed") == "false",
       "sound is off by default and no audio is fetched")
    ps.click("#soundBtn")
    ps.wait_for_function("(s => s.state === 'running' && s.voices['wind-sky-b'] && s.voices['wind-sky-b'].state === 'ready')(window.__vcSound())", timeout=30000)
    ok(ps.locator("#soundBtn").get_attribute("aria-pressed") == "true" and ps.evaluate("localStorage.getItem('vc-sound')") == "1",
       "sound toggle turns the mix on and remembers it")
    ok(sorted(audio_reqs) == ["music-street.m4a", "rain-street.m4a", "wind-sky-b.m4a"], f"only the outdoor beds load first {sorted(audio_reqs)}")
    ps.click(f'.rail button[data-i="{idx.index("devpops")}"]')
    at(ps, "devpops")
    ps.wait_for_function("(s => s.voices['music-devpops'] && s.voices['music-devpops'].state === 'ready')(window.__vcSound())", timeout=30000)
    ok("music-devpops.m4a" in audio_reqs and not any(x.startswith(("music-knight", "music-sergiu", "music-agile")) for x in audio_reqs),
       "a building's track loads when it is approached, the others don't")
    v = snd()["voices"]
    ok(v["rain-street"]["gain"] > 0.5 and v["wind-sky-b"]["gain"] < 0.005, "at street level the street rain has replaced the sky wind")
    ps.click('#sheet [data-enter="devpops"]')
    ps.wait_for_function("window.__vc.info().inside === 'devpops'", timeout=T)
    ps.wait_for_timeout(1700)
    v = snd()["voices"]
    ok(v["music-devpops"]["w"] == 1 and v["music-street"]["w"] == 0 and v["rain-indoor"]["w"] == 1, f"inside: DevPops track + indoor rain, street mix faded out")
    ps.click("#exitBtn")
    ps.wait_for_function("window.__vc.info().ov === null", timeout=T)
    ps.wait_for_timeout(1700)
    v = snd()["voices"]
    ok(v["music-devpops"]["w"] == 0 and v["music-street"]["w"] == 1, "leaving crossfades back to the street")
    ps.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
    ps.wait_for_function("window.__vcSound().state === 'suspended'", timeout=5000)
    ps.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange'))")
    ps.wait_for_function("window.__vcSound().state === 'running'", timeout=5000)
    ok(True, "audio pauses while the tab is hidden and resumes after")
    ok(snd()["errors"] == 0, "every audio file decoded")
    # remembered across visits: shows on, starts at the first tap
    ps.reload()
    ps.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
    ok(ps.locator("#soundBtn").inner_text().strip().lower() == "sound on" and snd()["state"] == "none", "the remembered choice shows before any tap")
    ps.mouse.click(640, 300)
    ps.wait_for_function("window.__vcSound().state === 'running'", timeout=10000)
    ok(True, "the first tap starts the remembered sound")
    ps.click("#soundBtn")
    ps.wait_for_timeout(600)
    ok(not snd()["on"] and ps.evaluate("localStorage.getItem('vc-sound')") == "0", "turning sound off is remembered too")
    sctx.close()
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
