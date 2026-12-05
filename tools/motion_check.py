"""The ride in motion: scroll every segment with real wheel input and look at every frame of the film layer.

    python3 motion_check.py <outdir> [--engines chromium,firefox,webkit] [--paces normal,fast,back]
                            [--size 1280x720] [--dpr 1] [--dist <dir> | --url <page url>] [--headed]

Every other check samples the picture after setP() + settle(), so it only ever sees a picture at rest. This one
rides like a visitor: no __vcTest (scroll damping on), all clips loaded first, then the mouse wheel moves from
stop to stop at
  normal  the owner's pace: about 2 s per 10 s clip, 1 s at each stop (the whole ride in about 21 s)
  fast    the whole ride in about 8 s
  back    the normal pace from the last stop back up to the first
and a rAF sampler (registered after the player's own rAF, so it reads the frame just composed) measures the
centre of the film canvas every frame. It fails on any frame inside a segment whose clip is ready where
  black   the mean luminance collapses to the fill colour (#0b0718, luma 10): the canvas showed no picture, or
  dip     the luminance falls under 55 % of the segment's running level and is back within 4 frames (a
          clip that dropped out under a blending still, or a black frame caught half-way).
Then it stops in the middle of every segment (and resizes the window once while a clip is on screen) and fails
unless the settled picture is the exact wanted frame of the clip.
Writes <outdir>/<engine>-<pace>.json (every sample) and prints a summary per engine and pace.
Exits non-zero if any frame fails. Firefox (Gecko) is the engine that showed the black frames in the field.
"""
import json
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import shoot
from playwright.sync_api import sync_playwright


def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
ENGINES = arg("--engines", "chromium,firefox,webkit").split(",")
PACES = arg("--paces", "normal,fast,back").split(",")
W, H = map(int, arg("--size", "1280x720").split("x"))
DPR = float(arg("--dpr", "1"))
if "--dist" in sys.argv:
    shoot.DIST = pathlib.Path(arg("--dist", "")).resolve()
URL = arg("--url", None)
HEADED = "--headed" in sys.argv
PACE = {  # seconds per segment, seconds resting at each stop
    "normal": (1.9, 1.0),
    "fast": (0.75, 0.35),
    "back": (1.9, 1.0),
}
FILL_LUMA, BLACK = 10.1, 14.0

SAMPLER = """() => {
  if (window.__mc) return;
  const city = document.getElementById('city');
  const sc = document.createElement('canvas'); sc.width = 48; sc.height = 27;
  const sx = sc.getContext('2d', { willReadFrequently: true });
  const rec = []; const t0 = performance.now();
  window.__mc = { rec, on: false };
  const tick = () => {
    requestAnimationFrame(tick);
    if (!window.__mc.on) return;
    sx.drawImage(city, 0, 0, 48, 27);
    // the centre of the picture (the HUD sheet and the reflection on portrait screens stay out of it)
    const d = sx.getImageData(12, 4, 24, 14).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const i = window.__vc.info();
    rec.push([+(performance.now() - t0).toFixed(1), +(s / (d.length / 4)).toFixed(1), i.item, i.clipState, i.frame, i.want, +i.p.toFixed(5), window.__mc.tag || '']);
  };
  requestAnimationFrame(tick);
}"""


def launch(pw, engine):
    # Chromium with its own GPU path (not shoot.py's SwiftShader, which composes at a few frames a second)
    if engine == "chromium":
        return pw.chromium.launch(headless=not HEADED, args=["--autoplay-policy=no-user-gesture-required"])
    if engine == "firefox":
        return pw.firefox.launch(headless=not HEADED, firefox_user_prefs={"media.autoplay.default": 0, "media.autoplay.blocking_policy": 0})
    return pw.webkit.launch(headless=not HEADED)


def ride(page, pace):
    seg_s, rest_s = PACE[pace]
    stops = sorted(page.evaluate("window.__vc.stops()").items(), key=lambda kv: kv[1])
    if pace == "back":
        stops = stops[::-1]
    page.evaluate(f"window.scrollTo(0, {stops[0][1]} * (document.documentElement.scrollHeight - innerHeight))")
    page.wait_for_function(f"Math.abs(window.__vc.info().p - {stops[0][1]}) < 1e-3", timeout=30000)
    page.evaluate("window.__vc.settle(20000)")
    page.mouse.move(W / 2, H * 0.4)
    page.evaluate("window.__mc.rec.length = 0; window.__mc.on = true")
    mx = page.evaluate("document.documentElement.scrollHeight - innerHeight")
    for k in range(len(stops) - 1):
        a, b = stops[k][1] * mx, stops[k + 1][1] * mx
        page.evaluate(f"window.__mc.tag = '{stops[k][0]}>{stops[k + 1][0]}'")
        # the wheel follows the clock, not a fixed number of ticks: an engine slow to take each wheel
        # event gets fewer, larger ones and the segment still takes seg_s
        t0, done = time.perf_counter(), 0.0
        while True:
            u = min(1.0, (time.perf_counter() - t0) / seg_s)
            y = a + (b - a) * (u * u * (3 - 2 * u))  # ease in and out, like a hand on a wheel or trackpad
            if abs(y - a - done) >= 1:
                page.mouse.wheel(0, round(y - a - done))
                done += round(y - a - done)
            if u >= 1:
                break
            time.sleep(1 / 60)
        page.evaluate(f"window.__mc.tag = 'rest:{stops[k + 1][0]}'")
        time.sleep(rest_s)
    time.sleep(0.6)
    page.evaluate("window.__mc.on = false")
    return page.evaluate("window.__mc.rec.slice()")


def wheel_to(page, p, secs):
    """Wheel from where the page is to playhead p in about secs."""
    mx = page.evaluate("document.documentElement.scrollHeight - innerHeight")
    a = page.evaluate("window.scrollY"); b = p * mx
    t0, done = time.perf_counter(), 0.0
    while True:
        u = min(1.0, (time.perf_counter() - t0) / secs)
        y = a + (b - a) * (u * u * (3 - 2 * u))
        if abs(y - a - done) >= 1:
            page.mouse.wheel(0, round(y - a - done)); done += round(y - a - done)
        if u >= 1:
            return
        time.sleep(1 / 60)


def rest(page):
    """Wheel scrolling can still be gliding (smooth scrolling): wait until the page has not moved for 400 ms."""
    page.evaluate("window.__mcY = { y: -1, t: 0 }")
    page.wait_for_function("""() => { const w = window.__mcY, n = performance.now();
        if (scrollY !== w.y) { w.y = scrollY; w.t = n; } return n - w.t > 400; }""", polling=50, timeout=15000)


def stop_checks(page, eng):
    """Stop in the middle of every segment: once the scroll rests, the picture must be the exact wanted frame."""
    stops = sorted(page.evaluate("window.__vc.stops()").items(), key=lambda kv: kv[1])
    out = []
    for k in range(len(stops) - 1):
        name = f"{stops[k][0]}>{stops[k + 1][0]}"
        target = stops[k][1] + 0.5 * (stops[k + 1][1] - stops[k][1])
        wheel_to(page, target, 0.8)
        rest(page)
        # Firefox turns wheel deltas into a smooth scroll of its own and can stop short or long of a big jump
        # (the first one, from the last stop up, ended in the sky stop's hold): finish the way exactly
        if abs(page.evaluate("window.__vc.info().p") - target) > 0.002:
            page.evaluate(f"window.scrollTo(0, {target} * (document.documentElement.scrollHeight - innerHeight))")
        if k == 3:  # a resize while a clip is on screen: portrait (reflection pass) and back
            page.set_viewport_size({"width": 600, "height": 900}); time.sleep(0.4)
            page.set_viewport_size({"width": W, "height": H})
        rest(page)
        settled = page.evaluate("window.__vc.settle(15000)")
        time.sleep(0.2)
        i = page.evaluate("window.__vc.info()")
        fc = page.evaluate("window.__vc.frameCheck ? window.__vc.frameCheck() : null")
        luma = page.evaluate("(() => { const c = document.createElement('canvas'); c.width = 48; c.height = 27; const x = c.getContext('2d'); x.drawImage(document.getElementById('city'), 0, 0, 48, 27); const d = x.getImageData(12, 4, 24, 14).data; let s = 0; for (let j = 0; j < d.length; j += 4) s += 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]; return s / (d.length / 4); })()")
        good = settled and i["clipState"] == "ready" and i["frame"] == i["want"] and i.get("shown", i["frame"]) == i["want"] and luma >= BLACK and (fc is None or (fc["clip"] == i["clip"] and fc["frame"] == i["want"] and fc["diff"] < 3))
        out.append((name, good))
        print(f"   stop   {name:22s} {'ok ' if good else 'BAD'} settled={settled} frame={i['frame']} want={i['want']} shown={i.get('shown')} luma={luma:.0f} check={fc}")
        if not good:
            fails.append(f"{eng}: resting mid {name} does not show the exact wanted frame")
    return out


def judge(rec):
    """Black and dip frames inside segments whose clip is ready."""
    bad, level = [], {}
    for i, r in enumerate(rec):
        t, luma, item, cstate = r[0], r[1], r[2], r[3]
        if not item.startswith("seg:") or cstate != "ready":
            continue
        if luma < BLACK:
            bad.append(("black", i, r))
            continue
        lv = level.get(item)
        if lv and luma < 0.55 * lv:
            nxt = [x[1] for x in rec[i + 1:i + 5] if x[2] == item]
            if any(x >= 0.8 * lv for x in nxt):
                bad.append(("dip", i, r))
                continue
        level[item] = luma if lv is None else 0.7 * lv + 0.3 * luma
    return bad


def runs(idx):
    """Lengths of the runs of consecutive frame indices."""
    out = []
    for k, i in enumerate(idx):
        if k and i == idx[k - 1] + 1:
            out[-1] += 1
        else:
            out.append(1)
    return out


fails = []
with sync_playwright() as pw:
    for eng in ENGINES:
        b = launch(pw, eng)
        page = b.new_context(viewport={"width": W, "height": H}, device_scale_factor=DPR).new_page()
        logs = []
        shoot.route(page, logs)
        u = URL or shoot.serve()
        page.goto(u + ("&" if "?" in u else "?") + "load=all")  # every clip first (the player otherwise fetches as you ride)
        page.wait_for_function("window.__vc && window.__vc.ready", timeout=60000)
        page.wait_for_function("(() => { const c = Object.values(window.__vc.info().clips); return c.length >= 7 && c.every((s) => s === 'ready' || s === 'error'); })()", timeout=300000)
        clips = page.evaluate("window.__vc.info().clips")
        page.evaluate(SAMPLER)
        print(f"== {eng} {b.version} {W}x{H}@{DPR} clips: {sum(1 for s in clips.values() if s == 'ready')}/{len(clips)} ready")
        if any(s != "ready" for s in clips.values()):
            fails.append(f"{eng}: clips not ready {clips}")
        for pace in PACES:
            rec = ride(page, pace)
            (OUT / f"{eng}-{pace}.json").write_text(json.dumps(rec))
            bad = judge(rec)
            seg = [r for r in rec if r[2].startswith("seg:") and r[3] == "ready"]
            secs = (rec[-1][0] - rec[0][0]) / 1000 if rec else 0
            black = [i for k, i, _ in bad if k == "black"]
            dip = [i for k, i, _ in bad if k == "dip"]
            per = {}
            for k, i, r in bad:
                per[r[2]] = per.get(r[2], 0) + 1
            print(f"   {pace:6s} {len(rec)} frames in {secs:.1f} s ({len(rec) / max(secs, 1e-3):.0f} Hz), {len(seg)} in clip segments: "
                  f"black {len(black)} (runs {runs(black)}), dip {len(dip)}" + (f"  {per}" if per else ""))
            if bad:
                fails.append(f"{eng} {pace}: {len(black)} black + {len(dip)} dip frames while a clip was ready")
        if "--no-stops" not in sys.argv:
            stop_checks(page, eng)
        errs = [l for l in logs if "pageerror" in l]
        if errs:
            fails.append(f"{eng}: page errors {errs[:3]}")
        b.close()

print("FAIL\n  " + "\n  ".join(fails) if fails else "PASS: no frame of the film layer collapsed while a clip was ready")
sys.exit(1 if fails else 0)
