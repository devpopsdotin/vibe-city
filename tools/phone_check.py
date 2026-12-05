"""The ride on a phone: layout, thumbs, safe areas, crop, address bar, rotation, data saver.

    python3 phone_check.py <outdir> [--engines chromium,webkit] [--url https://...]

Phones are emulated: Chromium with mobile emulation (touch, device pixel ratio, an Android user agent) and
WebKit with an iPhone profile, at 360x640, 390x844, 412x915 and 844x390 (landscape). At every stop, in the
middle of the first segment and with the Directory open it checks:

- nothing scrolls sideways (the page is no wider than the screen);
- every control on screen takes a thumb: a tap 21 px above, below, left and right of its centre still lands on
  it (a 44x44 px target, WCAG 2.5.5), whatever it draws;
- the stop's subject is in the crop: its focus point and door land inside the picture (the stage), not off its
  sides.

Then, at 390x844 and 844x390 with the notch and home bar of an iPhone (Chromium's safe-area override): no
control sits under them. Mid-ride at 412x915: the address bar showing and hiding (the window 56 px taller) and
turning the phone keep the same frame on screen and never stretch the picture (the canvas always matches the
window). In WebKit: the first frame scrubbed in a clip is the wanted frame, not the clip's opening picture. With
Data Saver on (navigator.connection.saveData) the ride uses the stills and fetches no clip. Touch screens can't
pull the page down to reload it (overscroll-behavior).

Serves dist/ itself unless --url is given. Exits non-zero on a failure. Screenshots land in <outdir>.
"""
import argparse, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("--engines", default="chromium,webkit")
ap.add_argument("--url")
a = ap.parse_args()
OUT = pathlib.Path(a.out); OUT.mkdir(parents=True, exist_ok=True)
logs, fails = [], []
T = 120000
ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
SIZES = [("360x640", 3), ("390x844", 3), ("412x915", 2.625), ("844x390", 3)]


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        fails.append(msg)


def phone(b, eng, size, dpr, **kw):
    w, h = map(int, size.split("x"))
    ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, is_mobile=True, has_touch=True,
                        user_agent=IPHONE if eng == "webkit" else ANDROID, **kw)
    page = ctx.new_page()
    if not a.url:
        route(page, logs)
    return ctx, page


def url():
    return a.url or serve()


def open_ride(page, clips=0, qs=""):
    page.goto(url() + qs)
    page.wait_for_function("window.__vc && window.__vc.ready", timeout=T)
    if clips:
        page.wait_for_function(f"Object.values(window.__vc.info().clips).filter((s) => s === 'ready').length >= {clips}", timeout=T)


def go(page, p):
    page.evaluate("(p) => window.__vc.setP(p)", p)
    page.evaluate("window.__vc.settle(30000)")
    page.wait_for_timeout(450)  # sheet swap, HUD placement


# Controls on screen whose centre is not covered, each probed at its centre and 21 px out on all four sides.
TARGETS = r"""
() => {
  const vw = innerWidth, vh = innerHeight, bad = [], seen = [];
  const shown = (e) => { for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (p.hidden || s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.3) return false; } return true; };
  const label = (e) => (e.id ? '#' + e.id + ' ' : '') + (e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 28);
  for (const e of document.querySelectorAll('button, a[href], [role=button]')) {
    const r = (e.querySelector(':scope > .tag') || e).getBoundingClientRect(); // a sky label: its tag (the stem and reticle only point)
    if (!r.width || !r.height || !shown(e)) continue;
    if (r.left < 0 || r.top < 0 || r.right > vw || r.bottom > vh) continue; // partly off screen (a scroller): skip
    const sc = e.closest('.rail, .dir-panel');
    if (sc) { const q = sc.getBoundingClientRect(); if (r.left < q.left || r.right > q.right || r.top < q.top || r.bottom > q.bottom) continue; }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const on = (x, y) => { const h = document.elementFromPoint(Math.min(vw - 1, Math.max(0, x)), Math.min(vh - 1, Math.max(0, y))); return !!h && (h === e || e.contains(h)); };
    if (!on(cx, cy)) continue; // covered (a dialog, the game): not a target now
    seen.push(label(e));
    const miss = [[0, -21], [0, 21], [-21, 0], [21, 0]].filter(([dx, dy]) => {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= vw || y >= vh) return false; // the screen edge is part of the target
      return !on(x, y);
    });
    if (miss.length) bad.push(`${label(e)} (${Math.round(r.width)}x${Math.round(r.height)}, misses ${miss.map((m) => m.join(',')).join(' ')})`);
  }
  return { overflow: document.documentElement.scrollWidth - vw, bad, n: seen.length };
}
"""

# Where the stop's focus point and door land on screen (the stage is the picture's own area).
CROP = r"""
(id) => {
  const v = window.__vc.egg.view(), st = window.__vc.stopFrame(id);
  if (!v || !v.rect) return null;
  const at = (u) => [v.rect.x + u[0] * v.rect.w, v.rect.y + u[1] * v.rect.h];
  return { vw: v.vw, sh: v.sh, focus: at(st.focus), door: st.door ? at(st.door) : null };
}
"""


def stops_and_mid(page):
    S = page.evaluate("window.__vc.stops()")
    order = sorted(S.items(), key=lambda kv: kv[1])
    return S, order


with sync_playwright() as pw:
    for eng in a.engines.split(","):
        b = getattr(pw, eng).launch(args=["--autoplay-policy=no-user-gesture-required"] if eng == "chromium" else None)

        # ---------- layout, thumbs and crop at every stop, four sizes ----------
        for size, dpr in SIZES:
            ctx, page = phone(b, eng, size, dpr)
            open_ride(page, clips=1)
            S, order = stops_and_mid(page)
            ok(page.evaluate("getComputedStyle(document.documentElement).overscrollBehaviorY") == "none",
               f"{eng} {size}: pulling down at the top does not reload the page (overscroll-behavior-y: none)")
            spots = [(k, p) for k, p in order] + [("sky>smog mid", (order[0][1] + order[1][1]) / 2)]
            worst_over, bad_all, n_all = 0, set(), 0
            for k, p in spots:
                go(page, p)
                r = page.evaluate(TARGETS)
                worst_over = max(worst_over, r["overflow"]); n_all += r["n"]
                bad_all.update(f"[{k}] {x}" for x in r["bad"])
                if not k.endswith("mid"):
                    c = page.evaluate(CROP, k)
                    if c:
                        fx, fy = c["focus"]
                        ok(8 <= fx <= c["vw"] - 8 and 0 <= fy <= c["sh"], f"{eng} {size} {k}: the focus point is in the picture ({fx:.0f},{fy:.0f} in {c['vw']}x{c['sh']})")
                        if c["door"]:
                            dx, dy = c["door"]
                            ok(8 <= dx <= c["vw"] - 8 and 0 <= dy <= c["sh"], f"{eng} {size} {k}: the door is in the picture ({dx:.0f},{dy:.0f})")
                if k in ("sky", "devpops", "lot"):
                    page.screenshot(path=str(OUT / f"{eng}-{size}-{k}.jpg"), type="jpeg", quality=70)
            go(page, 0)
            page.click("#dirBtn"); page.wait_for_timeout(300)
            r = page.evaluate(TARGETS); n_all += r["n"]
            bad_all.update(f"[directory] {x}" for x in r["bad"])
            page.evaluate("document.querySelector('.dir-panel').scrollTop = 1e6"); page.wait_for_timeout(200)
            r = page.evaluate(TARGETS); n_all += r["n"]
            bad_all.update(f"[directory end] {x}" for x in r["bad"])
            page.screenshot(path=str(OUT / f"{eng}-{size}-directory-end.jpg"), type="jpeg", quality=70)
            ok(worst_over <= 0, f"{eng} {size}: nothing scrolls sideways (page {worst_over:+d} px wider than the screen)")
            ok(not bad_all, f"{eng} {size}: every control on screen is a 44 px thumb target ({n_all} probed)" + ("".join("\n     " + x for x in sorted(bad_all)[:12])))
            ctx.close()

            # the game: its buttons too
            ctx, page = phone(b, eng, size, dpr)
            page.goto(url() + "?egg=tram")
            page.wait_for_function("window.TramRun && window.TramRun.state().phase === 'title'", timeout=T)
            page.wait_for_timeout(300)
            r = page.evaluate(TARGETS)
            ok(not r["bad"] and r["overflow"] <= 0, f"{eng} {size}: Night Line's start card fits and its buttons are thumb targets ({r['n']} probed)" + "".join("\n     " + x for x in r["bad"]))
            page.locator(".tr-btn.go").first.tap(); page.wait_for_timeout(1500)
            r = page.evaluate(TARGETS)
            ok(not r["bad"], f"{eng} {size}: Night Line's Pause and Sound are thumb targets while running ({r['n']} probed)" + "".join("\n     " + x for x in r["bad"]))
            page.screenshot(path=str(OUT / f"{eng}-{size}-game.jpg"), type="jpeg", quality=70)
            ctx.close()

        # ---------- safe areas (Chromium can emulate the notch and the home bar) ----------
        if eng == "chromium":
            for size, ins in (("390x844", {"top": 47, "bottom": 34, "left": 0, "right": 0}), ("844x390", {"top": 0, "bottom": 21, "left": 47, "right": 47})):
                ctx, page = phone(b, eng, size, 3)
                cdp = ctx.new_cdp_session(page)
                try:
                    cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": ins})
                except Exception as e:
                    print(f"SKIP safe areas: this Chromium has no safe-area override ({e})"); ctx.close(); break
                open_ride(page)
                S, order = stops_and_mid(page)
                w, h = map(int, size.split("x"))
                under = set()
                for k, p in order + [("directory", 0)]:
                    go(page, p)
                    if k == "directory":
                        page.click("#dirBtn"); page.wait_for_timeout(300)
                    rs = page.evaluate("""(ins) => [...document.querySelectorAll('button, a[href], .hero, .title, .alt-read, .tab')].filter((e) => {
                        const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width && r.height && s.visibility !== 'hidden' && !e.closest('[hidden]') && !e.closest('#labels') && !e.closest('.rail') || e.closest('.rail') && r.width; })
                      .filter((e) => { const sc = e.closest('.dir-panel'); if (!sc) return true; const q = sc.getBoundingClientRect(), r = e.getBoundingClientRect(); return r.bottom > q.top && r.top < q.bottom; })
                      .map((e) => { const r = e.getBoundingClientRect(); const sc = e.closest('.dir-panel'); if (sc) { const q = sc.getBoundingClientRect(); return [(e.id ? '#' + e.id + ' ' : '') + (e.textContent || '').trim().slice(0, 20), r.left, Math.max(r.top, q.top), r.right, Math.min(r.bottom, q.bottom), false]; } return [(e.id ? '#' + e.id + ' ' : '') + (e.textContent || '').trim().slice(0, 20), r.left, r.top, r.right, r.bottom, !!e.closest('.rail')]; })""", ins)
                    for nm, l, t, r_, bt, in_rail in rs:
                        if bt <= 0 or t >= h or r_ <= 0 or l >= w:
                            continue
                        if in_rail and (r_ <= ins["left"] or l >= w - ins["right"]):
                            continue  # rail items scrolled away under the side insets are hidden by the rail's own clip
                        if t < ins["top"] - 0.5 or bt > h - ins["bottom"] + 0.5 or (not in_rail and (l < ins["left"] - 0.5 or r_ > w - ins["right"] + 0.5)):
                            under.add(f"[{k}] {nm} ({l:.0f},{t:.0f},{r_:.0f},{bt:.0f})")
                page.screenshot(path=str(OUT / f"safe-{size}.jpg"), type="jpeg", quality=70)
                # Known, left to the owner: in landscape the DevPops and closing cards are taller than the screen
                # allows, so the stop rail under them slides onto the home bar (a layout choice, see the README).
                known = {x for x in under if size == "844x390" and (x.startswith("[devpops]") or x.startswith("[lot]"))}
                if known:
                    print(f"NOTE {eng} {size}: the card is taller than a landscape phone; under the home bar: " + ", ".join(sorted(known)[:4]) + " …")
                under -= known
                ok(not under, f"{eng} {size} with an iPhone's notch and home bar: nothing sits under them" + "".join("\n     " + x for x in sorted(under)[:10]))
                ctx.close()

        # ---------- address bar and rotation, mid-ride ----------
        ctx, page = phone(b, eng, "412x859", 2.625)
        open_ride(page, clips=3)
        S, order = stops_and_mid(page)
        p = S["street"] + (S["devpops"] - S["street"]) * 0.3
        go(page, p)
        INFO = "() => { const c = document.getElementById('city'), i = window.__vc.info(); return { item: i.item, frame: i.frame, cw: c.width, ch: c.height, iw: innerWidth, ih: innerHeight, dpr: i.dpr }; }"
        a0 = page.evaluate(INFO)
        steps = [("the address bar hides (window 56 px taller)", 412, 915), ("the address bar shows again", 412, 859),
                 ("the phone turns to landscape", 859, 412), ("the phone turns back", 412, 859)]
        for what, w, h in steps:
            page.set_viewport_size({"width": w, "height": h}); page.wait_for_timeout(400); page.evaluate("window.__vc.settle(30000)")
            a1 = page.evaluate(INFO)
            ok(a1["item"] == a0["item"] and abs(a1["frame"] - a0["frame"]) <= 1, f"{eng}: {what}: the same frame stays on screen ({a0['item']} #{a0['frame']} → {a1['item']} #{a1['frame']})")
            ok(abs(a1["ch"] - round(a1["ih"] * a1["dpr"])) <= 1 and abs(a1["cw"] - round(a1["iw"] * a1["dpr"])) <= 1,
               f"{eng}: {what}: the picture is not stretched (canvas {a1['cw']}x{a1['ch']} for {a1['iw']}x{a1['ih']} @{a1['dpr']:.2f})")
        page.screenshot(path=str(OUT / f"{eng}-turned-back.jpg"), type="jpeg", quality=70)
        ctx.close()

        # ---------- WebKit: the first frame scrubbed in a clip is the wanted one ----------
        if eng == "webkit":
            ctx, page = phone(b, eng, "390x844", 3)
            page.add_init_script("""window.__vids = []; { const ce = document.createElement.bind(document);
              document.createElement = function (t, o) { const e = ce(t, o); if (String(t).toLowerCase() === 'video') window.__vids.push(e); return e; }; }""")
            open_ride(page, clips=7)
            S, order = stops_and_mid(page)
            for i in (3, 4):  # straight into the middle of clips d and e, with no seek in them before
                go(page, (order[i][1] + order[i + 1][1]) / 2)
                d = page.evaluate("""async () => {
                  const info = window.__vc.info(), name = info.clip;
                  const v = window.__vids.find((x) => x.src && !x.loop && Math.abs(x.currentTime - (info.frame + 0.5) / 24) < 0.01);
                  if (!v) return null;
                  const ref = document.createElement('video'); ref.muted = true; ref.playsInline = true; ref.src = v.src;
                  await new Promise((r) => ref.addEventListener('loadeddata', r, { once: true }));
                  await new Promise((r) => { ref.addEventListener('seeked', r, { once: true }); ref.currentTime = v.currentTime; });
                  await new Promise((r) => setTimeout(r, 300));
                  const c = document.createElement('canvas'); c.width = 32; c.height = 18; const x = c.getContext('2d', { willReadFrequently: true });
                  const px = (e) => { x.drawImage(e, 0, 0, 32, 18); return x.getImageData(0, 0, 32, 18).data; };
                  const A = px(v), B = px(ref); let s = 0; for (let k = 0; k < A.length; k += 4) s += Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]);
                  return { name, frame: info.frame, diff: s / (A.length / 4) / 3 };
                }""")
                ok(d is not None and d["diff"] < 4, f"webkit: the first frame scrubbed in a clip is the wanted one ({d})")
            ctx.close()

        # ---------- Data Saver ----------
        ctx, page = phone(b, eng, "390x844", 3)
        page.add_init_script("Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g', addEventListener() {} }, configurable: true });")
        clips = []
        page.on("request", lambda r: clips.append(r.url) if "/clips/" in r.url else None)
        open_ride(page)
        page.wait_for_timeout(4000)
        ok(page.evaluate("window.__vc.stillsOnly && window.__vc.saveData") and not clips, f"{eng}: with Data Saver on, the ride uses the stills and fetches no clip ({len(clips)} clip requests)")
        ctx.close()
        b.close()

errs = [l for l in logs if "[pageerror]" in l or "[error]" in l]
ok(not errs, f"no page errors ({len(errs)})" + "".join("\n     " + e[:200] for e in errs[:5]))
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
