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

At every stop the building shows past the card: in portrait at least 45% of the picture above the card, in
landscape (card on the left) a fifth of the screen above it and 40% of the width beside it.

Then, at 390x844 and 844x390 with the notch and home bar of an iPhone (Chromium's safe-area override): no
control sits under them, and the stop rail clears the home bar at every stop, and the
game's thumb pads, score and buttons stay clear of both. Mid-ride at 412x915: the address bar showing and hiding (the window 56 px taller) and
turning the phone keep the same frame on screen and never stretch the picture (the canvas always matches the
window). In WebKit: the first frame scrubbed in a clip is the wanted frame, not the clip's opening picture. With
Data Saver on (navigator.connection.saveData) the ride uses the stills and fetches no clip. Touch screens can't
pull the page down to reload it (overscroll-behavior).

Settling (Chromium, whose CDP touch input drives real scrolling): a drag or flick that ends inside the range
of a stop rests exactly on it, forwards and backwards; outside the range the page stays; nothing moves while a
finger is down; a touch during a settle stops it where it is. A desktop wheel scroll never settles, and with
reduced motion nothing settles.

Footage: a portrait phone gets the phone clips (film/phone/), landscape and a tablet the full ones (film/clips/);
a phone that never scrolls fetches only the first two clips, and a jump fetches the clips there and the next ones
on, never one further ahead; turning the phone mid-ride falls back to the full clip at the same frame. The phone
clips show the full clips' picture: at 360x640 (the widest phone that gets them) and 412x915, at every stop
(with its idle loop paused at the same moment) and at a quarter, half and three quarters of every segment, the
stage is compared with the same page on the full clips (?clips=full): no shift, and the difference stays at
encoding level.

HUD type and cards (at every stop and in the Directory): no text in the HUD, the labels, the cards, the rail or the
Directory under 12 px; the card's tab shows its whole text (nothing clipped or cut with …); a building without a
live site shows its status as a line, never as a button that does nothing (no disabled or inert "button" in a card).

Serves dist/ itself unless --url is given. Exits non-zero on a failure. Screenshots land in <outdir>.
"""
import argparse, io, pathlib, sys
import numpy as np
from PIL import Image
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

# HUD type floor, the card's tab and dead buttons.
HUDTYPE = r"""
() => {
  const vis = (e) => { for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (p.hidden || s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; } return true; };
  const small = [];
  for (const e of document.querySelectorAll('.hud *, #labels *, #scan *, .dir-panel *')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!e.getBoundingClientRect().width || !vis(e)) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize);
    if (fs < 12) small.push(`${fs}px "${e.textContent.trim().slice(0, 24)}"`);
  }
  const tab = document.querySelector('.sheet:not([aria-hidden]) .tab'), cut = [];
  if (tab && vis(tab)) for (const t of [tab, ...tab.children]) if (t.scrollWidth > t.clientWidth + 0.5) cut.push(t.textContent.trim());
  const dead = [...document.querySelectorAll('.sheet:not([aria-hidden]) [aria-disabled="true"], .sheet:not([aria-hidden]) .btn:not(a):not(button), .sheet:not([aria-hidden]) .btn-ghost:not(a):not(button)')].map((e) => e.textContent.trim());
  const status = document.querySelector('.sheet:not([aria-hidden]) .status');
  return { small: [...new Set(small)], cut, dead, status: status ? status.textContent.trim() : '', tab: tab ? tab.textContent.trim() : '' };
}
"""

# The stop card against the picture.
SHEET = r"""
() => {
  const s = document.querySelector('.sheet:not([aria-hidden])'), v = window.__vc.egg.view();
  if (!s || !v || s.hidden || !s.getBoundingClientRect().height) return null;
  const r = s.getBoundingClientRect();
  return { top: Math.round(r.top), right: Math.round(r.right), vw: innerWidth, vh: innerHeight, sh: v.sh, compact: document.documentElement.classList.contains('compact-card') };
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
            small_all, cut_all, dead_all = set(), set(), set()
            for k, p in spots:
                go(page, p)
                h = page.evaluate(HUDTYPE)
                small_all.update(f"[{k}] {x}" for x in h["small"]); cut_all.update(f"[{k}] {x}" for x in h["cut"]); dead_all.update(f"[{k}] {x}" for x in h["dead"])
                if k == "knights":
                    ok(bool(h["status"]), f"{eng} {size} knights: the building without a live site says so in a status line ({h['status']!r})")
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
                    # the building shows past the card: in portrait at least 45% of the picture above it, in
                    # landscape (the card sits on the left) at least a fifth of the screen above it and 40% of the
                    # width beside it
                    sc = page.evaluate(SHEET)
                    if sc:
                        if sc["vw"] < sc["vh"]:
                            ok(sc["top"] >= 0.45 * sc["sh"], f"{eng} {size} {k}: the building shows above the card ({sc['top'] / sc['sh']:.0%} of the picture above it{', compact card' if sc['compact'] else ''})")
                        else:
                            ok(sc["top"] >= 0.2 * sc["vh"] and sc["vw"] - sc["right"] >= 0.4 * sc["vw"],
                               f"{eng} {size} {k}: the building shows beside and above the card ({sc['top']} px above it, {(sc['vw'] - sc['right']) / sc['vw']:.0%} of the width beside it{', compact card' if sc['compact'] else ''})")
                if k in ("sky", "devpops", "lot"):
                    page.screenshot(path=str(OUT / f"{eng}-{size}-{k}.jpg"), type="jpeg", quality=70)
            go(page, 0)
            page.click("#dirBtn"); page.wait_for_timeout(300)
            r = page.evaluate(TARGETS); n_all += r["n"]
            bad_all.update(f"[directory] {x}" for x in r["bad"])
            small_all.update(f"[directory] {x}" for x in page.evaluate(HUDTYPE)["small"])
            page.evaluate("document.querySelector('.dir-panel').scrollTop = 1e6"); page.wait_for_timeout(200)
            r = page.evaluate(TARGETS); n_all += r["n"]
            bad_all.update(f"[directory end] {x}" for x in r["bad"])
            page.screenshot(path=str(OUT / f"{eng}-{size}-directory-end.jpg"), type="jpeg", quality=70)
            ok(not small_all, f"{eng} {size}: no HUD, card, rail or Directory text under 12 px" + "".join("\n     " + x for x in sorted(small_all)[:12]))
            ok(not cut_all, f"{eng} {size}: every card's tab shows its whole text, the closing card's too" + "".join("\n     " + x for x in sorted(cut_all)))
            ok(not dead_all, f"{eng} {size}: no card shows a button that does nothing" + "".join("\n     " + x for x in sorted(dead_all)))
            ok(worst_over <= 0, f"{eng} {size}: nothing scrolls sideways (page {worst_over:+d} px wider than the screen)")
            ok(not bad_all, f"{eng} {size}: every control on screen is a 44 px thumb target ({n_all} probed)" + ("".join("\n     " + x for x in sorted(bad_all)[:12])))
            ctx.close()

            # the game: its buttons too
            ctx, page = phone(b, eng, size, dpr)
            page.goto(url() + "?egg=tram")
            page.wait_for_function("window.TramRun && window.TramRun.state().phase === 'title' && window.TramRun.menu().ready", timeout=T)  # (a menu takes no press while it comes up)
            page.wait_for_timeout(300)
            r = page.evaluate(TARGETS)
            ok(not r["bad"] and r["overflow"] <= 0, f"{eng} {size}: Night Line's start card fits and its buttons are thumb targets ({r['n']} probed)" + "".join("\n     " + x for x in r["bad"]))
            page.locator(".tr-btn.go").first.tap(); page.wait_for_function("window.TramRun.state().phase === 'run'", timeout=T); page.wait_for_timeout(1500)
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
                under, rail_low = set(), 0
                for k, p in order + [("directory", 0)]:
                    go(page, p)
                    if k != "directory":
                        rail_low = max(rail_low, page.evaluate("Math.max(...[...document.querySelectorAll('#rail button, #rail a')].map((e) => e.getBoundingClientRect().bottom))"))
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
                ok(rail_low <= h - ins["bottom"] + 0.5, f"{eng} {size}: the stop rail clears the home bar at every stop (its buttons end {h - rail_low:.0f} px above the bottom, the home bar takes {ins['bottom']})")
                ok(not under, f"{eng} {size} with an iPhone's notch and home bar: nothing sits under them, at every stop and in the Directory" + "".join("\n     " + x for x in sorted(under)[:10]))
                ctx.close()

                # Night Line with the same notch and home bar: its thumb pads, score and buttons stay clear of them
                ctx, page = phone(b, eng, size, 3)
                ctx.new_cdp_session(page).send("Emulation.setSafeAreaInsetsOverride", {"insets": ins})
                page.goto(url() + "?egg=tram")
                page.wait_for_function("window.TramRun && window.TramRun.state().phase === 'title' && window.TramRun.menu().ready", timeout=T)  # (a menu takes no press while it comes up)
                page.wait_for_timeout(900)
                box = "(q) => [...document.querySelectorAll(q)].filter((e) => e.offsetWidth).map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, r.left, r.top, r.right, r.bottom]; })"
                things = page.evaluate(box, ".tr-card .tr-btn")
                page.locator(".tr-btn.go").first.tap(); page.wait_for_function("window.TramRun.state().phase === 'run'", timeout=T); page.wait_for_timeout(700)
                pads, hud = page.evaluate("window.TramRun.pads()"), page.evaluate("window.TramRun.hud()")
                things += page.evaluate(box, ".tr-tools .tr-btn") + [["pad " + q["act"], q["x"] - q["w"] / 2, q["y"] - q["h"] / 2, q["x"] + q["w"] / 2, q["y"] + q["h"] / 2] for q in pads] + [["score", hud["x"], hud["y"], hud["x"] + 60, hud["y"] + 40]]
                low = [f"{n} ({l:.0f},{t:.0f},{r_:.0f},{bt:.0f})" for n, l, t, r_, bt in things if l < ins["left"] - 0.5 or t < ins["top"] - 0.5 or r_ > w - ins["right"] + 0.5 or bt > h - ins["bottom"] + 0.5]
                thin = [q for q in pads if q["h"] < 44]
                page.screenshot(path=str(OUT / f"safe-{size}-game.jpg"), type="jpeg", quality=70)
                ok(not low and not thin and len(pads) == (2 if h > w else 0), f"{eng} {size} with the notch and home bar: Night Line's pads, score and buttons stay clear of them ({len(things)} looked at{', pads %.0f px tall' % pads[0]['h'] if pads else ''})" + "".join("\n     " + x for x in low))
                ctx.close()

        # ---------- address bar and rotation, mid-ride ----------
        ctx, page = phone(b, eng, "412x859", 2.625)
        open_ride(page, qs="?load=all", clips=7)
        S, order = stops_and_mid(page)
        p = S["street"] + (S["devpops"] - S["street"]) * 0.3
        go(page, p)
        INFO = "() => { const c = document.getElementById('city'), i = window.__vc.info(); return { item: i.item, frame: i.frame, set: i.clipSet, cw: c.width, ch: c.height, iw: innerWidth, ih: innerHeight, dpr: i.dpr }; }"
        a0 = page.evaluate(INFO)
        steps = [("the address bar hides (window 56 px taller)", 412, 915), ("the address bar shows again", 412, 859),
                 ("the phone turns to landscape", 859, 412), ("the phone turns back", 412, 859)]
        for what, w, h in steps:
            page.set_viewport_size({"width": w, "height": h}); page.wait_for_timeout(400); page.evaluate("window.__vc.settle(30000)")
            a1 = page.evaluate(INFO)
            ok(a1["item"] == a0["item"] and abs(a1["frame"] - a0["frame"]) <= 1, f"{eng}: {what}: the same frame stays on screen ({a0['item']} #{a0['frame']} {a0['set']} → {a1['item']} #{a1['frame']} {a1['set']})")
            ok(a1["set"] == ("full" if w > h else "phone"), f"{eng}: {what}: the {'full' if w > h else 'phone'} clip is on screen ({a1['set']})")
            ok(abs(a1["ch"] - round(a1["ih"] * a1["dpr"])) <= 1 and abs(a1["cw"] - round(a1["iw"] * a1["dpr"])) <= 1,
               f"{eng}: {what}: the picture is not stretched (canvas {a1['cw']}x{a1['ch']} for {a1['iw']}x{a1['ih']} @{a1['dpr']:.2f})")
        page.screenshot(path=str(OUT / f"{eng}-turned-back.jpg"), type="jpeg", quality=70)
        ctx.close()

        # ---------- WebKit: the first frame scrubbed in a clip is the wanted one ----------
        if eng == "webkit":
            ctx, page = phone(b, eng, "390x844", 3)
            page.add_init_script("""window.__vids = []; { const ce = document.createElement.bind(document);
              document.createElement = function (t, o) { const e = ce(t, o); if (String(t).toLowerCase() === 'video') window.__vids.push(e); return e; }; }""")
            open_ride(page, qs="?load=all", clips=7)
            S, order = stops_and_mid(page)
            for i in (3, 4):  # straight into the middle of clips d and e, with no seek in them before
                go(page, (order[i][1] + order[i + 1][1]) / 2)
                d = page.evaluate("""async () => {
                  const info = window.__vc.info(), name = info.clip;
                  const v = window.__vids.find((x) => x.src && !x.loop && Math.abs(x.currentTime - (info.frame - info.first + 0.5) / 24) < 0.01);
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

        # ---------- which clips a screen gets, and nothing fetched far ahead ----------
        for size, dpr, want in (("360x640", 3, "phone"), ("390x844", 3, "phone"), ("412x915", 2.625, "phone"), ("844x390", 3, "full"), ("768x1024", 2, "full")):
            ctx, page = phone(b, eng, size, dpr)
            got = []
            page.on("request", lambda r: got.append(r.url.split("?")[0].split("/film/")[1]) if "/film/" in r.url and r.url.split("?")[0].endswith(".mp4") else None)
            open_ride(page, clips=2)
            page.wait_for_timeout(5000)  # time enough to start a third clip, if it were going to
            i = page.evaluate("window.__vc.info()")
            dirs = sorted({u.split("/")[0] for u in got})
            ok(i["set"] == want and dirs == [want if want == "phone" else "clips"], f"{eng} {size}: gets the {want} clips ({i['set']}, fetched from {dirs})")
            scrubbed = sorted(u.split("/")[1][0] for u in got if "/idle-" not in u)
            ok(scrubbed == ["a", "b"], f"{eng} {size}: without scrolling only the first two clips are fetched ({scrubbed})")
            if size == "412x915":
                S, order = stops_and_mid(page)
                go(page, S["agilestate"]); page.wait_for_function("Object.values(window.__vc.info().clips).filter((s) => s === 'ready').length >= 4", timeout=T)
                page.wait_for_timeout(3000)
                scrubbed = sorted(u.split("/")[1][0] for u in got if "/idle-" not in u)
                ok(scrubbed == ["a", "b", "e", "f"], f"{eng} {size}: a jump to Agile State fetches the next two clips down from there, nothing further ({scrubbed})")
                go(page, S["agilestate"] - 0.01); page.wait_for_timeout(3000)
                scrubbed = sorted(u.split("/")[1][0] for u in got if "/idle-" not in u)
                ok("d" in scrubbed and "c" in scrubbed and "g" not in scrubbed, f"{eng} {size}: riding back up fetches the clips above ({scrubbed})")
                n = len(got); go(page, S["devpops"]); go(page, S["agilestate"]); page.wait_for_timeout(1500)
                ok(len(got) == n, f"{eng} {size}: riding over fetched clips again fetches nothing again ({got[n:]})")
            ctx.close()

        # ---------- the phone clips show the full clips' picture ----------
        PAUSE_LOOPS = """async () => { const vs = window.__vids.filter((v) => v.loop && v.readyState >= 2);
          for (const v of vs) { v.pause(); await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); v.currentTime = 2; }); }
          await new Promise((r) => setTimeout(r, 300)); return vs.length; }"""
        for size, dpr in (("360x640", 3), ("412x915", 2.625)):
            w, h = map(int, size.split("x"))
            pages = []
            for qs in ("?fx=off&load=all", "?fx=off&load=all&clips=full"):  # phone clips, full clips
                ctx, page = phone(b, eng, size, dpr)
                page.add_init_script("window.__vcTest = true;")  # no random glitch frames on the canvas
                page.add_init_script("""window.__vids = []; { const ce = document.createElement.bind(document);
                  document.createElement = function (t, o) { const e = ce(t, o); if (String(t).toLowerCase() === 'video') window.__vids.push(e); return e; }; }""")
                open_ride(page, qs=qs, clips=7)
                page.add_style_tag(content="body > *:not(#city):not(canvas) { visibility: hidden !important; }")
                pages.append((ctx, page))
            S, order = stops_and_mid(pages[0][1])
            spots = []
            for k, (n, p0) in enumerate(order):
                spots.append((n, p0))
                if k + 1 < len(order):
                    spots += [(f"{n}+{q}", p0 + (order[k + 1][1] - p0) * q) for q in (0.25, 0.5, 0.75)]
            sh = round(h * 0.78)
            def shot(page):
                i = page.evaluate("window.__vc.info()")
                img = Image.open(io.BytesIO(page.screenshot(clip={"x": 0, "y": 0, "width": w, "height": sh}))).convert("RGB")
                return np.asarray(img).astype(float), i.get("clipSet"), i["frame"], i["item"]
            worst, bad, stale = 0.0, [], {"phone": 0, "full": 0}
            for n, p0 in spots:
                for _, page in pages:
                    go(page, p0)
                if "+" not in n:  # a stop: let the idle loop fade in, then hold both at the same moment
                    for _, page in pages:
                        page.wait_for_timeout(1300)
                    for _, page in pages:
                        page.evaluate(PAUSE_LOOPS)
                prev = None
                for attempt in range(3):
                    (A, sa, fa, item), (B, sb, fb, _) = shot(pages[0][1]), shot(pages[1][1])
                    if prev is not None:  # which side's picture changed after scrubbing away and back: that one was stale
                        for side, X, Y in (("phone", prev[0], A), ("full", prev[1], B)):
                            if np.abs(X - Y).mean() > 7:
                                stale[side] += 1
                    m = 12
                    d = {dx: np.abs(A[:, m:-m] - B[:, m + dx:B.shape[1] - m + dx]).mean() for dx in (-3, 0, 3)}
                    good = fa == fb and d[0] <= 7 and d[0] < min(d[-3], d[3])
                    if good or "+" not in n:
                        break
                    # Headless WebKit sometimes paints a <video>'s earlier frame after a seek reports done (the
                    # cache then holds that stale paint): scrub both a few frames away and back, and look again.
                    Image.fromarray(np.concatenate([B, np.full((B.shape[0], 8, 3), 255.0), A], 1).astype(np.uint8)).save(OUT / f"{eng}-{size}-mismatch-{n.replace('+', '-')}-{attempt}.jpg", quality=80)
                    prev = (A, B)
                    for _, page in pages:
                        go(page, p0 - 0.004)
                    for _, page in pages:
                        go(page, p0)
                worst = max(worst, d[0])
                if item.startswith("seg:") and (sa, sb) != ("phone", "full"):
                    bad.append(f"{n}: sets {sa}/{sb}")
                if not good:
                    bad.append(f"{n}: frames {fa}/{fb}, mean diff {d[0]:.1f} (shifted 3 px: {d[-3]:.1f} / {d[3]:.1f})")
                if n in ("street", "street+0.5", "devpops+0.25", "devpops+0.5"):
                    Image.fromarray(np.concatenate([B, np.full((B.shape[0], 8, 3), 255.0), A], 1).astype(np.uint8)).save(OUT / f"{eng}-{size}-match-{n.replace('+', '-')}.jpg", quality=80)
            for ctx, _ in pages:
                ctx.close()
            ok(not bad, f"{eng} {size}: the phone clips show the full clips' picture at {len(spots)} spots (worst mean difference {worst:.1f} of 255"
               + (f"; stale video paints scrubbed away: {stale['full']} on the full clips, {stale['phone']} on the phone clips" if any(stale.values()) else "") + ")" + "".join("\n     " + x for x in bad[:10]))

        # ---------- settle on a stop after a touch scroll (Chromium: CDP touch input drives native scrolling) ----------
        if eng == "chromium":
            for size in ("412x915", "844x390"):
                w, h = map(int, size.split("x"))
                ctx, page = phone(b, eng, size, 2)
                cdp = ctx.new_cdp_session(page)
                open_ride(page)
                S, order = stops_and_mid(page)
                G = page.evaluate("({LH: innerHeight, max: document.documentElement.scrollHeight - innerHeight, s: __vc.settleInfo()})")
                LH, R = G["LH"], G["s"]["range"]
                ok(G["s"]["on"] and R > 0, f"{eng} {size}: settling is on for touch (range {R} screens)")
                stop_px = lambda k: S[k] * G["max"]
                x = w // 2

                def put(y):
                    page.evaluate(f"scrollTo(0, {y})"); page.wait_for_timeout(900)
                    page.evaluate("(() => { const s = __vc.settleInfo(); if (s.last) s.last.state = 'old'; })()")

                def drag(dy, ms=900, steps=24, end=True):
                    y0 = int(h * 0.8) if dy > 0 else int(h * 0.2)
                    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y0}]})
                    for k in range(1, steps + 1):
                        page.wait_for_timeout(ms / steps)
                        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y0 - dy * k / steps}]})
                    page.wait_for_timeout(120)
                    if end:
                        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

                def after(t=1800):
                    page.wait_for_timeout(t)
                    return page.evaluate("({y: scrollY, last: __vc.settleInfo().last})")

                a_, b_ = ("devpops", "agilestate") if size == "412x915" else ("knights", "sergiu")
                # a slow drag lifted at rest 0.25 screens short of a stop (inside the range): it rests exactly on it
                put(stop_px(a_) - 0.25 * LH - 0.45 * LH); drag(int(0.45 * LH))
                r = after()
                ok(abs(r["y"] - stop_px(a_)) <= 1 and (r["last"] or {}).get("state") == "done",
                   f"{eng} {size}: a drag that ends {abs((r['last'] or {}).get('screens', 0)):.2f} screens short of {a_} rests exactly on it (off by {r['y'] - stop_px(a_):+.1f} px)")
                # the same backwards, past the stop
                put(stop_px(a_) + 0.25 * LH + 0.45 * LH); drag(-int(0.45 * LH))
                r = after()
                ok(abs(r["y"] - stop_px(a_)) <= 1, f"{eng} {size}: dragging back up to just past {a_} rests on it too (off by {r['y'] - stop_px(a_):+.1f} px)")
                # a quick flick (no fling) ending inside the range
                put(stop_px(b_) - 0.3 * LH - 0.3 * LH)
                cdp.send("Input.synthesizeScrollGesture", {"x": x, "y": int(h * 0.75), "yDistance": -int(0.3 * LH), "speed": 2500, "gestureSourceType": "touch", "preventFling": True})
                r = after()
                ok(abs(r["y"] - stop_px(b_)) <= 1, f"{eng} {size}: a flick that ends inside the range rests exactly on {b_} (off by {r['y'] - stop_px(b_):+.1f} px)")
                # outside the range: it does not move
                put(stop_px(b_) - (R + 0.2) * LH - 0.45 * LH); drag(int(0.45 * LH))
                y_end = page.evaluate("scrollY"); r = after()
                ok(abs(r["y"] - y_end) <= 1 and (r["last"] or {}).get("state") == "old",
                   f"{eng} {size}: a drag that ends {(stop_px(b_) - y_end) / LH:.2f} screens from the nearest stop stays where it ended (moved {r['y'] - y_end:+.0f} px)")
                # a finger held still at the end of a drag: no settle while it is down
                put(stop_px(a_) - 0.2 * LH - 0.45 * LH); drag(int(0.45 * LH), end=False)
                y_end = page.evaluate("scrollY"); page.wait_for_timeout(1200); y_held = page.evaluate("scrollY")
                ok(abs(y_held - y_end) <= 1, f"{eng} {size}: nothing moves while the finger is still down ({y_held - y_end:+.0f} px)")
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); after()
                # a touch during a settle cancels it at once
                put(stop_px(a_) - 0.35 * LH - 0.45 * LH); drag(int(0.45 * LH))
                page.wait_for_function("(__vc.settleInfo().last || {}).state === 'moving'", timeout=3000); page.wait_for_timeout(80)
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": h // 2}]})
                y_t = page.evaluate("scrollY"); page.wait_for_timeout(300); y_t2 = page.evaluate("scrollY")
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
                r = after()
                ok((r["last"] or {}).get("state") == "cancelled" and abs(y_t2 - y_t) <= 2 and abs(r["y"] - y_t2) <= 1 and abs(r["y"] - stop_px(a_)) > 20,
                   f"{eng} {size}: a touch during a settle stops it where it is ({r['y'] - stop_px(a_):+.0f} px from {a_}, moved {r['y'] - y_t:+.0f} px after the touch)")
                ctx.close()

            # a desktop wheel scroll never settles
            ctx = b.new_context(viewport={"width": 1280, "height": 720})
            page = ctx.new_page()
            if not a.url:
                route(page, logs)
            open_ride(page)
            S, order = stops_and_mid(page)
            mx = page.evaluate("document.documentElement.scrollHeight - innerHeight")
            page.evaluate(f"scrollTo(0, {S['devpops'] * mx - 0.6 * 720})"); page.wait_for_timeout(600)
            page.mouse.move(640, 300); page.mouse.wheel(0, 0.4 * 720); page.wait_for_timeout(600)
            y_end = page.evaluate("scrollY"); page.wait_for_timeout(1500)
            r = page.evaluate("({y: scrollY, last: __vc.settleInfo().last})")
            ok(abs(r["y"] - y_end) <= 1 and not r["last"], f"{eng} desktop: a wheel scroll that ends {(S['devpops'] * mx - y_end) / 720:.2f} screens short of a stop stays there (moved {r['y'] - y_end:+.0f} px)")
            ctx.close()
            # reduced motion: no settle
            ctx, page = phone(b, eng, "412x915", 2, reduced_motion="reduce")
            open_ride(page)
            ok(not page.evaluate("__vc.settleInfo().on"), f"{eng}: with reduced motion the ride never settles on its own")
            ctx.close()

        # ---------- Data Saver ----------
        ctx, page = phone(b, eng, "390x844", 3)
        page.add_init_script("Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g', addEventListener() {} }, configurable: true });")
        clips = []
        page.on("request", lambda r: clips.append(r.url) if "/clips/" in r.url or "/phone/" in r.url else None)
        open_ride(page)
        page.wait_for_timeout(4000)
        ok(page.evaluate("window.__vc.stillsOnly && window.__vc.saveData") and not clips, f"{eng}: with Data Saver on, the ride uses the stills and fetches no clip ({len(clips)} clip requests)")
        ctx.close()
        b.close()

errs = [l for l in logs if "[pageerror]" in l or "[error]" in l]
ok(not errs, f"no page errors ({len(errs)})" + "".join("\n     " + e[:200] for e in errs[:5]))
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
