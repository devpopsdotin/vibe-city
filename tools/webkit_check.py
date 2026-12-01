"""Scrub the footage in WebKit (Safari's engine) at phone size and time each seek.

    python3 webkit_check.py <outdir>
"""
import json, sys, pathlib, time
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve
from playwright.sync_api import sync_playwright

OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
logs = []
with sync_playwright() as pw:
    b = pw.webkit.launch()
    ctx = b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    route(page, logs)
    page.add_init_script("window.__vcTest = true;")
    page.goto(serve())
    page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
    page.wait_for_function("Object.values(window.__vc.info().clips).every(s => s === 'ready') && Object.keys(window.__vc.info().clips).length === 7", timeout=120000)
    S = page.evaluate("window.__vc.stops()")
    # scrub the whole ride in 1% steps, forwards then backwards, timing each settle
    ps = [S["sky"] + (S["lot"] - S["sky"]) * k / 100 for k in range(101)]
    times, frames = [], []
    for p in ps + ps[::-1]:
        t0 = time.perf_counter()
        page.evaluate(f"window.__vc.setP({p})")
        page.evaluate("window.__vc.settle(10000)")
        times.append((time.perf_counter() - t0) * 1000)
        i = page.evaluate("window.__vc.info()")
        frames.append((i["item"], i["frame"]))
    for p, name in ((ps[20], "wk-clip-b"), (ps[46], "wk-clip-d"), (ps[61], "wk-clip-e"), (S["sergiu"], "wk-sergiu")):
        page.evaluate(f"window.__vc.setP({p})"); page.evaluate("window.__vc.settle(10000)"); page.wait_for_timeout(700)
        page.screenshot(path=str(OUT / f"{name}.png"))
    # sound in WebKit: the tap unlocks the context and the AAC files decode
    page.click("#soundBtn")
    page.wait_for_function("(s => s.state === 'running' && Object.values(s.voices).length >= 3 && Object.values(s.voices).every(v => v.state !== 'loading'))(window.__vcSound())", timeout=30000)
    snd = page.evaluate("window.__vcSound()")
    print("sound:", snd["state"], "errors", snd["errors"], {k: v["state"] for k, v in snd["voices"].items()})
    times.sort()
    print("webkit", page.evaluate("navigator.userAgent")[:90])
    print(f"seek+draw round trip over {len(times)} steps (ms, includes Playwright IPC): median {times[len(times)//2]:.0f}, p90 {times[int(len(times)*0.9)]:.0f}, max {times[-1]:.0f}")
    clipf = [f for it, f in frames if it.startswith("seg:") and f >= 0]
    print("distinct clip frames drawn:", len(set(clipf)), "| sample:", frames[10:14], frames[60:62])
    b.close()
errs = [l for l in logs if "error" in l.lower()]
print("console errors:", len(errs)); [print("  ", e[:300]) for e in errs[:10]]
