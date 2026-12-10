"""Makes Night Line's pixel art: everything in src/egg/px/ comes out of this script.

    tools/.venv/bin/python tools/nl_art.py [step ...]      (needs Pillow and numpy; no step = all)

  palette   the 36 colours, one table for the pictures and the code (written into src/egg/tram-run.js between its
            NL-PALETTE marks)
  plates    the painted plates put on a true pixel grid (needs NL_PLATES=<folder of the raw plates>; its results are
            the masters in ai/egg/nl/, so every other step runs without the plates)
  shops     the shopfront modules, with their painted-in rain, falls and reflections taken out
  back      the far skyline and the towers behind the shops
  ground    tileable tram track, lane, quay wall and canal
  courier   the runner: 21 frames from the traced parts in ai/egg/nl/courier-parts.txt, sheet and JSON
  props     lamp, tram, barrier, hanging sign, spark, spout
  hero      a new runner from loose frames: `nl_art.py hero <N> <folder> [<where to>]` writes nl-hero<N>.png and .json, played
            with &hero=<N> in the address (see hero() below; not part of "all")
  cast      the five couriers a player can choose: each packed by hero() from its frames in ai/egg/nl/heroes/<N>-<name>/,
            and nl-cast.png, the small strip of all five running that the menu shows
  look      checks: palette membership, hard edges, lone pixels; NL_LOOK=<folder> also gets the courier's sheet at 6x

The plates are pictures of pixel art, not pixel art: their "pixels" are soft blobs on a grid that drifts. `snap()`
finds the grid lines themselves (the best chain of colour edges about one pitch apart, rows and columns), then takes
each cell's median colour, so a drawn pixel becomes exactly one pixel. Everything is deterministic.
"""
import json, math, os, pathlib, re, sys
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "ai" / "egg" / "nl"
OUT = ROOT / "src" / "egg" / "px"
JS = ROOT / "src" / "egg" / "tram-run.js"

# ---------- the 36 colours ----------
PAL = dict(
    ink="#151727", white="#eef7ff",
    slate1="#173356", slate2="#1c3e62", slate3="#24477a", slate4="#2b5d85", slate5="#427798", slate6="#5c9fb3",
    indigo1="#2c2a58", indigo2="#3a4770", indigo3="#4a5b9b", indigo4="#6671b3", indigo5="#8798cb",
    mauve1="#683b7d", mauve2="#9d6777", mauve3="#bb797c",
    mirror="#5b6fb8", pool="#a8a6e0", poolLight="#c9c8f2",
    canal1="#0b4a66", canal2="#046983", canal3="#0f8aa3", canal4="#26abbd",
    wood="#462f2e", leather="#7c4b3b", amber="#e3a05f", gold="#ffd98a",
    pink="#ff5fa8", cyan="#3fe6dc",
    coatDark="#8b2a34", coat="#bf3438", coatLight="#de5764", skin="#faba85", teal="#29797e", tealLight="#3aa2a2",
    danger="#e6f25a",
)
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
COL = {k: rgb(v) for k, v in PAL.items()}
assert len(set(PAL.values())) == 36, len(set(PAL.values()))
# three more that only the runners (nl-hero*.png) may use; each also has colours of its own (own_colours())
HERO_COL = {k: rgb(v) for k, v in dict(green="#2ee66b", deepGreen="#128a4a", hot="#ff4b3a").items()}


def lab(c):
    c = np.asarray(c, float) / 255
    c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    m = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]])
    x = c @ m.T / np.array([.9505, 1, 1.089])
    f = np.where(x > .008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def to_pal(a, names, lw=1.0):
    """Nearest allowed colour in Lab, no dither. a: h x w x 3 (or 4); returns RGBA."""
    P = np.array([{**COL, **HERO_COL}[n] for n in names])
    w = np.array([lw, 1, 1])
    d = (((lab(a[..., :3])[:, :, None] - lab(P)[None, None]) * w) ** 2).sum(-1).argmin(-1)
    out = np.zeros(a.shape[:2] + (4,), np.uint8)
    out[..., :3] = P[d]
    out[..., 3] = 255 if a.shape[2] == 3 else np.where(a[..., 3] > 127, 255, 0)
    return out


def save(im, name, where=OUT, more=()):
    """An RGBA array or image as a palette PNG: at most 37 entries (and `more`), index 0 clear."""
    a = np.asarray(im) if not isinstance(im, np.ndarray) else im
    cols = [(0, 0, 0)] + list(COL.values()) + list(more)
    idx = np.zeros(a.shape[:2], np.uint8)
    for i, c in enumerate(cols[1:], 1):
        idx[(a[..., 3] > 127) & (a[..., 0] == c[0]) & (a[..., 1] == c[1]) & (a[..., 2] == c[2])] = i
    assert ((idx > 0) == (a[..., 3] > 127)).all(), f"{name}: a colour outside the palette"
    used = sorted(set(np.unique(idx)) | {0})
    lut = np.zeros(256, np.uint8)
    for k, u in enumerate(used):
        lut[u] = k
    p = Image.fromarray(lut[idx], "P")
    p.putpalette(sum([list(cols[u]) for u in used], []))
    where.mkdir(parents=True, exist_ok=True)
    p.save(where / name, transparency=0, optimize=True, bits=4 if len(used) <= 16 else 8)
    print(f"  {name}: {p.width}x{p.height}, {len(used) - 1} colours, {(where / name).stat().st_size} B")


# ---------- the grid ----------
def edges(a, axis):
    d = np.abs(np.diff(a.astype(float), axis=axis)).sum(2)
    d = np.where(d > 30, np.minimum(d, 200), 0)
    return np.concatenate([[0], d.sum(1 - axis)])


def grid(e, p, tol=.28, lam=.18):
    """Grid lines: the chain of positions about `p` apart that collects the most edge."""
    n = len(e); e = np.log1p(e / (np.median(e) + 1))
    lo, hi = int(math.floor(p * (1 - tol))), int(math.ceil(p * (1 + tol)))
    best = np.full(n + hi + 1, -1e9); prev = np.full(n + hi + 1, -1, int); best[:hi] = 0
    for x in range(hi, n + hi):
        for s in range(lo, hi + 1):
            v = best[x - s] - lam * (s - p) ** 2
            if v > best[x]:
                best[x], prev[x] = v, x - s
        if x < n:
            best[x] += e[x]
    x = int(np.argmax(best[n:n + hi]) + n); out = []
    while x >= 0:
        out.append(x); x = prev[x]
    return out[::-1]


def snap(a, p):
    xs, ys = grid(edges(a, 1), p), grid(edges(a, 0), p)
    H, W = a.shape[:2]
    out = np.zeros((len(ys) - 1, len(xs) - 1, a.shape[2]), np.uint8)
    for j in range(len(ys) - 1):
        y0, y1 = ys[j], min(ys[j + 1], H); m = (y1 - y0) * .2
        row = a[int(y0 + m):max(int(y0 + m) + 1, math.ceil(y1 - m))]
        for i in range(len(xs) - 1):
            x0, x1 = xs[i], min(xs[i + 1], W); m = (x1 - x0) * .2
            cell = row[:, int(x0 + m):max(int(x0 + m) + 1, math.ceil(x1 - m))]
            if cell.size:
                out[j, i] = np.median(cell.reshape(-1, a.shape[2]), axis=0)
    keep_y, keep_x = [k for k in range(len(ys) - 1) if min(ys[k + 1], H) - ys[k] > p * .5], [k for k in range(len(xs) - 1) if min(xs[k + 1], W) - xs[k] > p * .5]
    return out[keep_y][:, keep_x]


# ---------- a small pixel canvas ----------
class Px:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.a = np.zeros((h, w, 4), np.uint8)

    def put(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.a[y, x] = (*COL[c], 255) if c else (0, 0, 0, 0)

    def rect(self, x, y, w, h, c):
        x0, y0 = max(0, x), max(0, y)
        self.a[y0:max(y0, y + h), x0:max(x0, x + w)] = (*COL[c], 255) if c else (0, 0, 0, 0)

    def blit(self, o, x, y):
        a = o.a if isinstance(o, Px) else o
        for j in range(a.shape[0]):
            for i in range(a.shape[1]):
                if a[j, i, 3] and 0 <= y + j < self.h and 0 <= x + i < self.w:
                    self.a[y + j, x + i] = a[j, i]

    def outline(self, c="ink"):
        m = self.a[..., 3] > 0
        p = np.pad(m, 1)
        n = p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
        self.a[n & ~m] = (*COL[c], 255)


# ---------- steps ----------
def palette():
    """The table, into the game's code."""
    s = JS.read_text()
    a, b = "  // NL-PALETTE (tools/nl_art.py palette)\n", "  // /NL-PALETTE\n"
    rows, line = [], "   "
    for k, v in PAL.items():
        bit = f" {k}: '{v}',"
        if len(line) + len(bit) > 118:
            rows.append(line); line = "   "
        line += bit
    body = "  const PAL = {\n" + "\n".join(rows + [line]) + "\n  };\n"
    if a in s:
        s = s[:s.index(a) + len(a)] + body + s[s.index(b):]
        JS.write_text(s); print("  palette: 36 colours in tram-run.js")
    else:
        print("  palette: no NL-PALETTE mark in tram-run.js")


PLATES = {  # name: plate, crop in source px, pitch in source px (found per plate; the grid search lets it drift)
    "shops-a": ("plate-shopfronts-a.png", (0, 60, 2688, 1152), 6.3), "shops-b": ("plate-shopfronts-b.png", (0, 60, 2688, 1152), 6.3),
    "ground-b": ("plate-street-canal-b.png", (0, 290, 2688, 1152), 6.0), "ground-a": ("plate-street-canal.png", (0, 250, 2688, 1152), 6.0),
    "skyline": ("plate-far-skyline.png", (0, 330, 2688, 806), 7.9), "towers": ("plate-mid-towers.png", (0, 60, 2688, 1152), 6.4),
    "lamp": ("../concept/05-objects-sheet.png", (500, 20, 700, 510), 5.9), "bracket": ("../concept/05-objects-sheet.png", (440, 880, 760, 1110), 5.9),
    "tram": ("sheet-tram.png", (180, 0, 2500, 780), 8.6),
}


def plates():
    src = pathlib.Path(os.environ["NL_PLATES"])
    for name, (f, (x0, y0, x1, y1), p) in PLATES.items():
        a = snap(np.asarray(Image.open(src / f).convert("RGB"))[y0:y1, x0:x1], p)
        SRC.mkdir(parents=True, exist_ok=True)
        Image.fromarray(a).save(SRC / f"{name}.png", optimize=True)
        print(f"  {name}: {a.shape[1]}x{a.shape[0]} at pitch {p}, {(SRC / (name + '.png')).stat().st_size} B")


CH = {"#": "ink", "R": "coat", "d": "coatDark", "l": "coatLight", "s": "skin", "h": "ink", "t": "teal", "T": "tealLight",
      "u": "slate1", "b": "wood", "B": "leather"}


def parts():
    out, cur = {}, None
    for ln in (SRC / "courier-parts.txt").read_text().splitlines():
        if ln.startswith("# ") or not ln.strip():
            continue
        if ln.startswith("["):
            f = ln.strip("[]").split(); cur = {"at": (int(f[1]), int(f[2])), "rows": []}
            for k in range(3, len(f), 3):
                cur[f[k]] = (int(f[k + 1]), int(f[k + 2]))
            out[f[0]] = cur
        elif cur is not None:
            cur["rows"].append(ln)
    for p in out.values():
        w = max(map(len, p["rows"])); c = Px(w, len(p["rows"]))
        for y, r in enumerate(p["rows"]):
            for x, ch in enumerate(r):
                if ch != ".":
                    c.put(x, y, CH[ch])
        p["px"] = c
    return out


CELL, ANCHOR = 64, (26, 58)
rad = math.radians


def limb(pts, r, fill, shade=None, light=None):
    """A bent limb as whole pixels: every pixel within r of the line through pts; lit on its leading side."""
    c = Px(CELL, CELL)
    for y in range(CELL):
        for x in range(CELL):
            best = None
            for k in range(len(pts) - 1):
                (x0, y0), (x1, y1) = pts[k], pts[k + 1]
                dx, dy = x1 - x0, y1 - y0; L = dx * dx + dy * dy or 1
                u = min(1, max(0, ((x - x0) * dx + (y - y0) * dy) / L))
                px, py = x0 + u * dx, y0 + u * dy; d = math.hypot(x - px, y - py)
                if d <= (r[k] if isinstance(r, (list, tuple)) else r) and (best is None or d < best[0]):
                    best = (d, (x - px) * (1 if dy >= 0 else -1), (y - py))
            if best:
                c.put(x, y, light if light and best[1] > .6 else shade if shade and best[1] < -.6 else fill)
    return c


def leg(hip, th, sh, near, flat, TH=5.9, SH=5.7):
    """Hip to boot: thigh and shin angles in degrees, 0 = straight down, + = forward. Returns layer and sole row."""
    kx, ky = hip[0] + TH * math.sin(rad(th)), hip[1] + TH * math.cos(rad(th))
    ax, ay = kx + SH * math.sin(rad(sh)), ky + SH * math.cos(rad(sh))
    trouser = limb([hip, (kx, ky), (ax, ay)], [2.1, 1.75], "wood", None, "leather" if near else None)
    fa = 90 if flat else sh + 78  # the boot's own angle
    tx, ty = ax + 3.1 * math.sin(rad(fa)), ay + 3.1 * math.cos(rad(fa))
    boot = limb([(ax - 1.2 * math.sin(rad(sh)), ay - 1.2 * math.cos(rad(sh))), (ax, ay), (tx, ty)], [2.0, 1.7], "leather" if near else "wood", "wood" if near else None)
    out = Px(CELL, CELL); out.blit(trouser, 0, 0); out.blit(boot, 0, 0); out.outline()
    ys = np.nonzero((boot.a[..., 3] > 0).any(1))[0]
    return out, int(ys.max())


def arm(sh, up, fo, near, hand=True, UP=5.0, FO=5.4):
    ex, ey = sh[0] + UP * math.sin(rad(up)), sh[1] + UP * math.cos(rad(up))
    hx, hy = ex + FO * math.sin(rad(fo)), ey + FO * math.cos(rad(fo))
    c = limb([sh, (ex, ey), (hx, hy)], [2.0, 1.7], "coat" if near else "coatDark", "coatDark" if near else None)
    out = Px(CELL, CELL); out.blit(c, 0, 0)
    gx, gy = hx + 1.6 * math.sin(rad(fo)), hy + 1.6 * math.cos(rad(fo))
    if hand:
        out.blit(limb([(gx, gy), (gx + .4, gy)], 1.3, "skin"), 0, 0)
    out.outline()
    return out, (gx, gy)


def umbrella(g, ang, L=13.5):
    """The closed umbrella from the grip: handle, furled cloth, brass tip."""
    s, c = math.sin(rad(ang)), math.cos(rad(ang))
    at = lambda d: (g[0] + s * d, g[1] + c * d)
    o = Px(CELL, CELL)
    o.blit(limb([at(-2), at(2)], .7, "leather"), 0, 0)
    o.blit(limb([at(2.6), at(6.5), at(L - 2)], [1.85, 1.2], "slate5", "indigo3", "slate6"), 0, 0)
    tip = at(L)
    o.blit(limb([at(L - 1.6), tip], .7, "amber"), 0, 0)
    o.outline()
    return o


def pose(P, torso, hip, near_leg, far_leg, near_arm, far_arm, brolly, head="head", nod=(0, 0), hand_holds="near"):
    """One frame: far arm, far leg, umbrella, near leg, torso with the backpack, head, near arm."""
    f = Px(CELL, CELL)
    T = P[torso]; ox, oy = round(hip[0]) - T["at"][0], round(hip[1]) - T["at"][1]
    sh = lambda k: (ox + T[k][0], oy + T[k][1])
    fa, fh = arm(sh("far"), *far_arm, False)
    na, nh = arm(sh("near"), *near_arm, True)
    u = umbrella(nh if hand_holds == "near" else fh, brolly)
    if hand_holds == "far":
        f.blit(u, 0, 0)
    f.blit(fa, 0, 0)
    f.blit(far_leg, 0, 0)
    if hand_holds == "near":
        f.blit(u, 0, 0)
    f.blit(near_leg, 0, 0)
    f.blit(T["px"], ox, oy)
    H = P[head]; nx, ny = ox + T["neck"][0] + nod[0], oy + T["neck"][1] + nod[1]
    w = P["wrap"]; f.blit(w["px"], nx - w["at"][0] - (0 if torso == "torso_up" else 1), ny - w["at"][1] + 1)
    f.blit(H["px"], nx - H["at"][0], ny - H["at"][1])
    f.blit(na, 0, 0)
    g = nh if hand_holds == "near" else fh
    return f, (nx - 5, ny), (round(g[0]), round(g[1]))


def courier():
    P = parts(); X, G = ANCHOR; frames, necks, hands = [], [], []

    def add(r):
        frames.append(r[0]); necks.append(list(map(int, r[1]))); hands.append(list(map(int, r[2])))

    def stand(hx, near, far, lift, **k):
        """Two legs under a hip, the whole figure moved so that the lower sole stands on the ground (minus lift)."""
        hip = (hx, 40)
        y = max(leg(hip, *near, True, k.get("flat", True))[1], leg(hip, *far, False, k.get("flat", True))[1])
        hip = (hx, 40 + (G - 1 - lift) - y)
        return hip, leg(hip, *near, True, k.get("flat_n", k.get("flat", True)))[0], leg(hip, *far, False, k.get("flat_f", k.get("flat", True)))[0]

    # idle: breathing, the umbrella's tip on the ground like a cane
    for i, (dy, um) in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        hip, n, f = stand(X - 1, (4, 0), (-8, -4), 0)
        add(pose(P, "torso_up", (hip[0], hip[1] + dy), n, f, (14, 24), (30, 40), 2, hand_holds="far"))
    # run: one leg's cycle (thigh, shin), the other half a cycle behind; arms against the legs
    cyc = [(40, 14), (24, -16), (-2, -16), (-30, -36), (-40, -72), (-12, -100), (30, -62), (54, -20)]
    lift = [0, 0, 0, 2, 0, 0, 0, 2]
    for i in range(8):
        n, f = cyc[i], cyc[(i + 4) % 8]
        stance_near = i < 4
        hip, nl, fl = stand(X - 1, n, f, lift[i], flat_n=stance_near and i != 3, flat_f=(not stance_near) and i != 7)
        # the stance foot decides the height
        sw = math.cos(2 * math.pi * i / 8)
        add(pose(P, "torso_run", (hip[0] - 1, hip[1] + 1), nl, fl, (-38 - 20 * sw, -18 - 30 * sw), (34 + 30 * sw, 112 + 22 * sw), -62 - 14 * sw))
    # jump: takeoff, rise, apex, fall
    hip, n, f = stand(X - 1, (62, -42), (44, -52), 0)
    add(pose(P, "torso_run", (hip[0] - 2, hip[1] + 1), n, f, (-50, -40), (30, 90), -70))
    for nleg, fleg, na, fa, um, dy in [((74, 2), (-34, -62), (-56, -40), (76, 146), -52, 0), ((84, -14), (34, -78), (-66, -62), (84, 130), -72, 0), ((46, 10), (-16, -38), (-86, -96), (70, 104), -104, 0)]:
        hip = (X - 1, G - 14 + dy)
        add(pose(P, "torso_run", (hip[0] - 1, hip[1] + 1), leg(hip, *nleg, True, False)[0], leg(hip, *fleg, False, False)[0], na, fa, um))
    # slide: drop, then sitting back on one hand with a leg out and the umbrella pushed ahead
    hip, n, f = stand(X - 3, (70, -20), (88, 30), 0)
    add(pose(P, "torso_low", (hip[0], hip[1] + 1), n, f, (-40, -20), (60, 84), 84, hand_holds="far"))
    for i in range(2):
        hip = (X - 5, G - 4)
        n = leg((hip[0] + 1, hip[1]), 84, 88 + 3 * i, True, False, 6.6, 6.4)[0]; f = leg((hip[0] + 1, hip[1] - 2), 132 - 4 * i, 22, False, True, 6.4, 6)[0]
        add(pose(P, "torso_lie", (hip[0], hip[1] + i % 2), n, f, (-74, -8 + 4 * i), (84, 112), 104 - i * 4, hand_holds="far"))
    # hit: thrown back, then a stumble forward
    hip, n, f = stand(X + 1, (34, 20), (-10, -30), 1)
    add(pose(P, "torso_up", (hip[0] - 1, hip[1]), n, f, (70, 96), (100, 120), 130, head="head_hurt", nod=(-3, 1)))
    hip, n, f = stand(X - 1, (40, -12), (-30, -50), 0)
    add(pose(P, "torso_run", (hip[0], hip[1] + 1), n, f, (30, 70), (60, 100), 100, head="head_hurt", nod=(1, 2)))

    cols = 7; sheet = Px(CELL * cols, CELL * 3)
    for i, f in enumerate(frames):
        sheet.blit(f, (i % cols) * CELL, (i // cols) * CELL)
    save(sheet.a, "nl-courier.png")
    ys = np.nonzero((frames[0].a[..., 3] > 0).any(1))[0]
    meta = {"cell": [CELL, CELL], "anchor": list(ANCHOR), "stand": int(ys.max() - ys.min() + 1), "facing": "right", "cols": cols, "anims": {
        "idle": {"frames": [0, 1, 2, 3], "ms": [250] * 4, "loop": True},
        "run": {"frames": list(range(4, 12)), "per": "ground", "px_per_cycle": 48, "loop": True},
        "jump_take": {"frames": [11], "ms": [50], "squash_w": 1}, "jump_rise": {"frames": [13], "squash_w": 1}, "jump_apex": {"frames": [14], "squash_w": 1}, "jump_fall": {"frames": [15], "squash_w": 1},
        "slide_in": {"frames": [16], "ms": [50], "squash_w": .5}, "slide": {"frames": [17, 18], "ms": [120, 120], "loop": True, "squash_w": .5},
        "hit": {"frames": [19, 20], "ms": [80, 120]}}, "neck": necks, "hand": hands}
    (OUT / "nl-courier.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")
    print("  standing", meta["stand"], "px")



# ---------- backdrops ----------
BACK = ["ink", "slate1", "slate2", "slate3", "slate4", "slate5", "slate6", "indigo1", "indigo2", "indigo3", "indigo4", "indigo5",
        "mauve1", "mauve2", "mauve3", "wood", "leather", "amber", "gold", "pink", "cyan"]


def master(name):
    return np.asarray(Image.open(SRC / f"{name}.png").convert("RGB")).copy()


def keyed(a):
    """The magenta as alpha, with the one-pixel fringe it leaves on the edges taken off."""
    r, g, b = (a[..., i].astype(int) for i in range(3))
    m = (r > 190) & (b > 200) & (g < 60)
    fringe = m.copy()
    for _ in range(2):
        p = np.pad(fringe, 1)
        near = p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
        fringe |= near & (r > g + 30) & (b > g + 45)
    return np.dstack([a, np.where(fringe, 0, 255).astype(np.uint8)])


def calm(a, d=7.0):
    """Brings a pixel to the mean of the neighbours it nearly matches, so flat stone lands on one colour."""
    L = lab(a[..., :3]); acc = a[..., :3].astype(float).copy(); n = np.ones(a.shape[:2])
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy or dx:
                q = np.roll(np.roll(L, dy, 0), dx, 1); w = np.linalg.norm(L - q, axis=-1) < d
                acc += np.where(w[..., None], np.roll(np.roll(a[..., :3].astype(float), dy, 0), dx, 1), 0); n += w
    out = a.copy(); out[..., :3] = np.clip(acc / n[..., None], 0, 255).astype(np.uint8)
    return out


def lone(a, keep=("pink", "cyan", "gold", "amber")):
    """A pixel unlike all four neighbours, whose neighbours agree, becomes what they are (never neon or light)."""
    k = (a[..., 0].astype(int) << 16) | (a[..., 1].astype(int) << 8) | a[..., 2]
    hold = {(COL[c][0] << 16) | (COL[c][1] << 8) | COL[c][2] for c in keep}
    out = a.copy(); n = 0
    for y in range(1, a.shape[0] - 1):
        for x in range(1, a.shape[1] - 1):
            if not a[y, x, 3] or int(k[y, x]) in hold or not (a[y - 1, x, 3] and a[y + 1, x, 3] and a[y, x - 1, 3] and a[y, x + 1, 3]):
                continue
            q = [k[y - 1, x], k[y + 1, x], k[y, x - 1], k[y, x + 1]]
            if k[y, x] not in q and max(q.count(v) for v in q) >= 3:
                v = max(q, key=q.count); out[y, x, :3] = (v >> 16, (v >> 8) & 255, v & 255); n += 1
    return out, n


# module: plate, x0, x1, ground row, the painted fall's column (or None), a blank name frame (x, y, w, h) or None,
# its neon colour, and the neon's centre and width for the mirror in the water
MODS = [
    ("noodles", "shops-a", 1, 101, 168, 93, None, "cyan", (51, 26)),
    ("pharmacy", "shops-a", 104, 183, 168, 175, None, "cyan", (141, 18)),
    ("arcade", "shops-a", 186, 283, 168, 278, None, "pink", (234, 62)),
    ("cafe", "shops-a", 287, 360, 168, 354, None, "pink", (322, 20)),
    ("shutter", "shops-a", 362, 433, 168, 426, (371, 101, 50, 9), "pink", (396, 46)),
    ("laundry", "shops-b", 2, 109, 170, 10, "frame", "cyan", (57, 56)),
    ("books", "shops-b", 111, 202, 170, 118, "frame", "gold", (157, 46)),
    ("flowers", "shops-b", 351, 453, 170, 360, "frame", "pink", (403, 54)),
    ("alley", "shops-b", 313, 350, 170, None, None, "gold", (331, 8)),
]
NAME_ROWS = {"laundry": (28, 86, 94, 111), "books": (133, 181, 94, 111), "flowers": (375, 431, 94, 111)}


def shops():
    mods = []
    for name, plate, x0, x1, gy, fall, frame, neon, (nx, nw) in MODS:
        a = keyed(master(plate))
        if fall is not None:  # the painted waterfall and its splash go: the wall beside them comes across
            for y in range(127, gy):
                r = 8 if y > gy - 9 else 4
                a0, b0 = max(x0, fall - r), min(x1 - 1, fall + r)
                L, R = a[y, max(x0, a0 - 1)].copy(), a[y, min(x1 - 1, b0 + 1)].copy()
                for x in range(a0, b0 + 1):
                    a[y, x] = L if (x - a0) < (b0 - a0) / 2 and a0 > x0 else R
        a = calm(a)
        q = to_pal(a, BACK)
        sign = None
        if frame == "frame":  # keep the neon outline, blank the inside for a name drawn by the game
            fx0, fx1, fy0, fy1 = NAME_ROWS[name]; lum = a[fy0:fy1 + 1, fx0:fx1 + 1, :3].astype(int).max(-1)
            line = lum > 150
            for i in range(line.shape[1]):
                ys = np.nonzero(line[:, i])[0]
                if len(ys) < 1:
                    continue
                for j in range(ys[0], ys[-1] + 1):
                    edge = j <= ys[0] + 0 or j == ys[-1] or i <= 0 or i >= line.shape[1] - 1
                    q[fy0 + j, fx0 + i] = (*COL[neon if edge else "slate1"], 255)
            sign = (fx0 + 3, fy1 - 9, fx1 - fx0 - 5, 8)
        elif frame:
            sign = frame
            q[frame[1]:frame[1] + frame[3], frame[0]:frame[0] + frame[2]] = (*COL["slate1"], 255)
        q = q[:gy, x0:x1]
        top = int(np.nonzero((q[..., 3] > 0).sum(1) > 0)[0][0])
        q, n = lone(q[top:])
        # where its windows are lit: their light lies on the water too
        warm = np.isin(q[-58:-4, :, 0], [COL["amber"][0], COL["gold"][0]]).sum(0) > 6; win, i = [], 0
        while i < len(warm):
            j = i
            while j < len(warm) and warm[j:j + 3].any():
                j += 1
            if j - i >= 6:
                win.append([i, j - i])
            i = j + 1
        mods.append(dict(name=name, px=q, win=win, neon=neon, nx=nx - x0, nw=nw, fall=None if fall is None else [fall - x0, 128 - top],
                         sign=None if sign is None else [sign[0] - x0, sign[1] - top, sign[2], sign[3]]))
    # the open pieces, where the sky and the far houses show: the tram shelter with its stop pole, and a railing
    a = calm(keyed(master("shops-b")))[115:170, 204:305]
    q = to_pal(a, BACK)
    cut = np.zeros(q.shape[:2], bool)
    for y in range(q.shape[0]):
        inset = max(0, 6 - y * 2) if y < 10 else 4
        if y < 10:
            cut[y, 1 + inset:82 - inset] = True
        elif y < 51:
            cut[y, 5:80] = True
        else:
            cut[y, [5, 6, 7, 8, 28, 29, 49, 50, 73, 74, 75, 76]] = True
    cut[1:16, 85:100] = True; cut[16:55, 91:94] = True; cut[51:55, 88:97] = True
    q[~cut] = 0
    shelter = Px(q.shape[1], q.shape[0]); shelter.a[:] = q
    mods.append(dict(name="shelter", px=shelter.a, neon="cyan", nx=92, nw=12, fall=None, sign=None))
    r = Px(96, 22)
    for x in range(0, 96, 6):
        r.rect(x + 2, 4, 1, 14, "slate1"); r.put(x + 2, 3, "slate4")
    r.rect(0, 5, 96, 1, "slate1"); r.rect(0, 6, 96, 1, "slate4"); r.rect(0, 15, 96, 1, "slate1")
    r.rect(0, 18, 96, 4, "slate3"); r.rect(0, 18, 96, 1, "slate5")
    for x in (0, 47):
        r.rect(x, 1, 5, 21, "slate2"); r.rect(x, 1, 1, 21, "slate5"); r.rect(x - 1, 0, 7, 1, "slate5"); r.rect(x + 4, 2, 1, 20, "slate1")
    mods.append(dict(name="railing", px=r.a, neon=None, nx=0, nw=0, fall=None, sign=None))
    # pack: the pavement strip on top, then rows of modules
    W = 400; pave = Px(W, 6); rng = np.random.RandomState(5)
    pave.rect(0, 0, W, 6, "indigo3"); pave.rect(0, 0, W, 1, "indigo4"); pave.rect(0, 5, W, 1, "slate1")
    x = 0
    while x < W:
        w = int(rng.randint(24, 44)); w = W - x if W - x - w < 24 else w
        pave.rect(x, 0, 1, 5, "slate2"); pave.rect(x + 2, 1, max(2, w // 3), 1, "indigo5" if rng.rand() < .4 else "indigo4"); x += w
    order = sorted(mods, key=lambda m: -m["px"].shape[0]); sheet = Px(W, 900); sheet.blit(pave, 0, 0); x, y, rh = 0, 6, 0
    for m in order:
        h, w = m["px"].shape[:2]
        if x + w > W:
            x, y, rh = 0, y + rh, 0
        sheet.a[y:y + h, x:x + w] = m["px"]; m["rect"] = [x, y, w, h]; x += w; rh = max(rh, h)
    save(sheet.a[:y + rh], "nl-shops.png")
    META["shops"] = [{**{k: m[k] for k in ("name", "rect", "neon", "nx", "nw", "fall", "sign")}, "win": m.get("win", [])} for m in mods]
    META["pave"] = [0, 0, W, 6]


def back():
    """Two strips under each other: the far skyline, and the towers one step darker, flatter and with fewer lit windows."""
    a = master("skyline"); H, W = a.shape[:2]
    m = np.stack([np.median(np.stack([np.roll(np.roll(a[..., c], dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)]), axis=0) for c in range(3)], -1)
    l = m @ np.array([.3, .59, .11]); sky = (m[..., 0] > 76) | (m[..., 2] > 158)
    out = Px(W, H)
    for x in range(W):
        col = [("front" if l[y, x] < 74 else "sky" if sky[y, x] else "far") for y in range(H)]
        ff = next((y for y in range(H) if col[y:y + 4].count("front") >= 3), H - 1)
        fb = next((y for y in range(H) if col[y:y + 5].count("sky") <= 1), ff)
        for y in range(min(fb, ff), H):
            out.put(x, y, "indigo2" if y >= ff else "indigo3")
        for y in range(ff + 2, H):
            r, g, b = a[y, x].astype(int)
            if r > 150 and r > b:
                out.put(x, y, "amber")
            elif g > 140:
                out.put(x, y, "slate6")
            elif l[y, x] > 70 and y > ff + 6:
                out.put(x, y, "slate3")
    far = lone(out.a)[0]
    t = keyed(master("towers"))[:, :412]  # the right-hand house is cut by the plate's edge; the strip closes before it
    g = t.astype(float); lum = g[..., :3].max(-1); lit = (g[..., 0] > 170) & (g[..., 2] < 140); neon = (lum > 190) & ~lit
    g[..., :3] *= .8
    q = to_pal(calm(np.dstack([np.clip(g[..., :3], 0, 255).astype(np.uint8), t[..., 3]])), ["slate1", "slate2", "slate3", "indigo1", "indigo2"])
    q[lit & (t[..., 3] > 0)] = (*COL["amber"], 255)
    k = np.random.RandomState(3); seen = np.zeros(lit.shape, bool)  # every other window is dark
    for y in range(lit.shape[0]):
        for x in range(lit.shape[1]):
            if lit[y, x] and not seen[y, x]:
                st, cells = [(y, x)], []; seen[y, x] = True
                while st:
                    cy, cx = st.pop(); cells.append((cy, cx))
                    for ny in range(cy - 2, cy + 3):
                        for nx in range(cx - 2, cx + 3):
                            if 0 <= ny < lit.shape[0] and 0 <= nx < lit.shape[1] and lit[ny, nx] and not seen[ny, nx]:
                                seen[ny, nx] = True; st.append((ny, nx))
                off = k.rand() < .5; big = len(cells) > 150
                for c in cells:
                    if off or big:
                        q[c] = (*COL["leather" if big and not off else "slate1"], 255)
    for n, c in (("pink", (1, 0)), ("cyan", (0, 1))):
        mk = neon & (t[..., 3] > 0) & ((g[..., 0] > g[..., 1]) == (n == "pink"))
        q[mk] = (*COL["mauve2" if n == "pink" else "slate6"], 255)
    tow = lone(q)[0]
    ys, xs = np.nonzero((tow[:70, :, :3] == COL["leather"]).all(-1)); cy, cx = int(round(ys.mean())), int(round(xs.mean()))  # the tower's clock, lit
    for dy in range(-8, 9):
        for dx in range(-8, 9):
            d = dx * dx + dy * dy
            if d < 62:
                tow[cy + dy, cx + dx] = (*COL["leather" if d >= 42 else "amber"], 255)
    for dx, dy in [(0, -d) for d in range(5)] + [(d, 0) for d in range(4)] + [(0, 1)]:
        tow[cy + dy, cx + dx] = (*COL["ink"], 255)
    # the night haze between them and the shops: one step paler and bluer than the shops' slate, so the houses in front stand out
    haze = {"slate1": "slate2", "indigo1": "slate2", "slate2": "indigo2", "slate3": "indigo2", "indigo2": "slate3"}; src = tow.copy()
    for a, b in haze.items():
        tow[(src[..., :3] == COL[a]).all(-1) & (src[..., 3] > 0)] = (*COL[b], 255)
    w = max(far.shape[1], tow.shape[1]); sheet = Px(w, far.shape[0] + tow.shape[0])
    sheet.a[:far.shape[0], :far.shape[1]] = far; sheet.a[far.shape[0]:, :tow.shape[1]] = tow
    save(sheet.a, "nl-back.png")
    META["far"] = [0, 0, far.shape[1], far.shape[0]]; META["towers"] = [0, far.shape[0], tow.shape[1], tow.shape[0]]


# ---------- the ground: tram track 14 rows, lane 36, quay wall 18, canal 84; all tile every 480 px ----------
def ground():
    """Drawn on the grid in the proportions and colours of plate B's true-pixel master (ground-b.png), since the
    plate's own clear stretches between its painted puddles are too short to tile."""
    W = 480; g = Px(W, 152); r = np.random.RandomState(1905)

    def cobbles(y0, h, base, joint, light, sizes, seed):
        q = np.random.RandomState(seed); g.rect(0, y0, W, h, base); y, band = y0, 0
        while y < y0 + h:
            bh = int(q.choice(sizes)); bh = min(bh, y0 + h - y); x = int(q.randint(0, 14)); start = x
            while x < start + W:
                w = int(q.randint(13, 30)); w = start + W - x if start + W - x - w < 12 else w
                for d in range(bh - 1):  # the side joint leans a pixel, its corners are worn away
                    if 0 < d < bh - 1:
                        g.put((x + (d > bh // 2 and w % 3 == 0)) % W, y + d, joint)
                gap = int(q.randint(3, max(4, w - 9))); glen = int(q.randint(3, 9)) if q.rand() < .75 else 0
                for d in range(1, w):  # the bed joint is broken where the stones have settled, as on the plate
                    if not gap <= d < gap + glen:
                        g.put((x + d) % W, y + bh - 1, joint)
                if light and q.rand() < .22 and bh > 4:
                    for d in range(3, 3 + int(q.randint(3, max(4, w - 8)))):
                        g.put((x + d) % W, y + 1, light)
                x += w
            y += bh; band += 1

    cobbles(0, 14, "slate2", "slate1", None, [5, 4], 4)
    for y in (3, 10):  # two rails: polished head, dark groove
        g.rect(0, y - 1, W, 1, "slate1"); g.rect(0, y, W, 1, "indigo4"); g.rect(0, y + 1, W, 1, "ink")
        x = 0
        while x < W:
            w = int(r.randint(6, 18)); g.rect(x, y, w, 1, "indigo5"); x += w + int(r.randint(16, 46))
    cobbles(14, 36, "slate3", "slate2", "slate4", [7, 8, 9], 11)
    g.rect(0, 14, W, 1, "slate2")
    # coping: four rows of pale slabs with slanted joints, then the wall's blocks
    g.rect(0, 50, W, 4, "indigo4"); g.rect(0, 50, W, 1, "indigo5"); g.rect(0, 53, W, 1, "indigo3"); x = 0
    while x < W:
        w = int(r.randint(26, 42)); w = W - x if W - x - w < 26 else w
        for d in range(4):
            g.put(x + 3 - d, 50 + d, "indigo2")
        if r.rand() < .6:
            g.rect(x + 8, 51, int(r.randint(4, 9)), 1, "indigo5")
        x += w
    g.rect(0, 54, W, 14, "slate2"); g.rect(0, 54, W, 1, "slate1")
    for y, off in ((55, 0), (62, 15)):
        h = 6; x = off
        while x < W + off:
            w = int(r.randint(22, 40)); w = W + off - x if W + off - x - w < 22 else w
            c = "slate3" if r.rand() < .25 else "slate2"
            for d in range(w):
                for e in range(h):
                    g.put((x + d) % W, y + e, c)
            for e in range(h + 1):
                g.put(x % W, y + e, "slate1")
            x += w
        g.rect(0, y + h, W, 1, "slate1")
    # canal: four flat teals; the surface line and its dashes are drawn by the game
    g.rect(0, 68, W, 84, "canal2"); g.rect(0, 68, W, 9, "canal1")
    for x in range(W):  # the wall's shadow ends in broken steps
        d = int(2 + 1.6 * math.sin(x * 2 * math.pi / 60) + 1.2 * math.sin(x * 2 * math.pi / 32 + 1))
        g.rect(x, 77, 1, max(0, d), "canal1")
    q = np.random.RandomState(8); boxes = []
    for _ in range(900):  # under the surface: big sunken blocks, barely darker; nearer it, long ripples
        deep = len(boxes) < 12
        w, h = (int(q.randint(34, 70)), int(q.randint(9, 15))) if deep else (int(q.randint(8, 30)), 1)
        x, y = int(q.randint(0, W)), int(q.randint(98, 150 - h)) if deep else int(80 + 60 * q.rand() ** 1.6)
        if any(abs(y + h / 2 - b[1] - b[3] / 2) < (h + b[3]) / 2 + 4 and min(abs(x + w / 2 - b[0] - b[2] / 2), W - abs(x + w / 2 - b[0] - b[2] / 2)) < (w + b[2]) / 2 + 9 for b in boxes):
            continue
        boxes.append((x, y, w, h))
        for dx in range(w):
            for dy in range(h):
                # a sunken block is only its worn lower edge and two stubs of its sides: the water stays calm and flat
                if h > 1 and not (dy == h - 1 and 1 <= dx < w - 1 and (dx * 7 + x) % 23 > 4 or dx in (0, w - 1) and h // 2 < dy < h - 1):
                    continue
                g.put((x + dx) % W, y + dy, "canal1" if deep else "canal3")
        if len(boxes) > 58:
            break
    save(g.a, "nl-ground.png")
    META["ground"] = {"w": W, "track": [0, 14], "lane": [14, 36], "wall": [50, 18], "canal": [68, 84]}


# ---------- props ----------
def cutout(a, tol=9.0):
    """Key a sheet's flat dark background away from the edges inwards, so dark parts inside the drawing stay."""
    L = lab(a); bg = np.median(L[[0, -1]].reshape(-1, 3), 0); like = np.linalg.norm(L - bg, axis=-1) < tol
    H, W = like.shape; out = np.zeros((H, W), bool); st = [(y, x) for y in range(H) for x in (0, W - 1)] + [(y, x) for x in range(W) for y in (0, H - 1)]
    while st:
        y, x = st.pop()
        if 0 <= y < H and 0 <= x < W and like[y, x] and not out[y, x]:
            out[y, x] = True; st += [(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)]
    return np.dstack([a, np.where(out, 0, 255).astype(np.uint8)])


def trim(a):
    ys, xs = np.nonzero(a[..., 3]); return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def props():
    P = []
    iron = ["ink", "slate1", "slate2", "slate3", "slate4", "slate5"]
    # the lamp: its iron from the approved sheet, without the painted halo and floor light
    a = master("lamp"); H, W = a.shape[:2]; r, g, b = (a[..., i].astype(int) for i in range(3))
    glass = np.zeros((H, W), bool); glass[17:31, 8:29] = True; glass &= (r > 190) & (g > 130)
    cool = (b >= r - 4) | (a.max(-1) < 38)
    q = to_pal(a, iron); q[glass] = to_pal(a, ["amber", "gold", "white"], 1.6)[glass]
    body = np.zeros((H, W), bool)
    for y in range(H):
        hw = 4 if y < 9 else 11 if y < 17 else 10 if y < 32 else 10 if y < 42 else 4 if y < 72 else 6 if y < 80 else 8
        xs = np.arange(W); near = abs(xs - 18) <= hw
        dark = np.linalg.norm(lab(a[y][None])[0] - lab(np.array([[[29, 34, 38]]]))[0, 0], axis=-1) > 7
        body[y] = near & ((cool[y] & (dark | (abs(xs - 18) <= (2 if 31 < y < 43 else max(1, hw - 2))))) | glass[y])
        if 31 < y < 43:  # the scrolls: only their drawn line
            body[y] &= (abs(xs - 18) <= 2) | (a[y].max(-1) > 72)
    body[87:] = False
    q[~body] = 0
    l = Px(W, H); l.a[:] = q
    l.a[32:43, :15] = 0; l.a[32:43, 22:] = 0
    for dx, dy, c in ((3, 2, 4), (4, 1, 4), (5, 0, 5), (6, 0, 5), (7, 1, 4), (8, 2, 4), (8, 3, 4), (7, 4, 3), (6, 4, 3), (6, 3, 3), (3, 6, 3), (4, 5, 3), (2, 7, 3)):
        for s_ in (-1, 1):
            l.put(18 + s_ * dx, 34 + dy, f"slate{c}")
    l.outline(); l = trim(l.a)
    P.append(("lamp", [lone(l)[0]], (l.shape[1] // 2, l.shape[0] - 1)))
    # the tram, three windows shorter, off its painted rail
    a = master("tram")[:93]; c = cutout(a, 7); c[:27, 218:] = c[:27, 218:]; c = np.concatenate([c[:, :98], c[:, 166:]], 1)
    r, g, b = (c[..., i].astype(int) for i in range(3))
    q = to_pal(c, ["ink", "slate1", "indigo2", "slate4", "wood", "leather", "amber", "gold", "mauve1", "mauve2"], 1.0)
    red = (r > g * 1.9) & (r > b * 1.5) & (g < 70); q[red & (c[..., 3] > 0)] = (*COL["mauve1"], 255)
    hot = red & (r > 165); q[hot & (c[..., 3] > 0)] = (*COL["mauve2"], 255)
    yy, xx = np.mgrid[:q.shape[0], :q.shape[1]]
    spark = (yy < 18) & (xx > 168) | (yy < 15) & (xx > 155) & (r > 120) & ~((yy >= 6) & (yy <= 7) & (xx < 174)); q[spark] = 0
    q = trim(lone(q)[0]); P.append(("tram", [q], (q.shape[1] // 2, q.shape[0] - 1)))
    # the works barrier, 20x22: striped boards on two legs, a beacon on top (the beacon's light is the game's)
    b = Px(22, 24)
    for x in (3, 17):
        b.rect(x, 7, 2, 16, "indigo3"); b.rect(x, 7, 1, 16, "indigo5"); b.rect(x - 2, 21, 6, 2, "indigo2"); b.rect(x - 2, 21, 6, 1, "indigo4")
    for y, h in ((6, 6), (15, 4)):
        b.rect(1, y, 20, h, "white")
        for x in range(1, 21):
            for d in range(h):
                if ((x + d) // 4) % 2 == 0:
                    b.put(x, y + d, "amber")
        b.rect(1, y + h - 1, 20, 1, "leather")
    b.rect(9, 2, 4, 3, "indigo5"); b.rect(8, 5, 6, 1, "indigo2"); b.outline()
    P.append(("barrier", [b.a], (11, 22)))
    # the hanging shop sign: post, arm and scroll, chains, the neon fan and a blank name board under it
    a = master("bracket"); s = Px(52, 66)
    s.rect(2, 2, 3, 58, "slate4"); s.rect(2, 2, 1, 58, "slate5"); s.rect(4, 2, 1, 58, "slate2"); s.rect(0, 59, 7, 5, "slate2"); s.rect(0, 59, 7, 2, "slate4"); s.rect(0, 59, 7, 1, "slate5"); s.rect(1, 1, 5, 1, "slate5")
    s.rect(5, 6, 45, 2, "slate4"); s.rect(5, 6, 45, 1, "slate5"); s.rect(50, 5, 1, 4, "slate5")
    for i in range(11):
        s.put(5 + i, 19 - i, "slate4"); s.put(5 + i, 20 - i, "slate2")
    for x, y in ((9, 10), (10, 10), (8, 11), (8, 12), (9, 13), (11, 11), (11, 12), (10, 12)):
        s.put(x, y, "slate4")
    for x in (16, 44):
        for y in range(8, 22):
            s.put(x + (y % 2), y, "slate5" if y % 4 < 2 else "slate4")
    fan = cutout(a[20:38, 12:54], 12); fr = fan[..., 1].astype(int)
    f = Px(42, 18)
    for y in range(18):
        for x in range(42):
            if fan[y, x, 3]:
                f.put(x, y, "cyan" if fr[y, x] > 165 else "slate1" if fr[y, x] > 60 else None)
    s.blit(f, 9, 21)
    s.rect(11, 39, 38, 11, "slate1"); s.rect(11, 39, 38, 1, "cyan"); s.rect(11, 49, 38, 1, "cyan"); s.rect(11, 39, 1, 11, "cyan"); s.rect(48, 39, 1, 11, "cyan")
    s.outline(); st = s.a
    P.append(("sign", [st], (30, 50)))  # its anchor: the middle of the board, its lower edge
    P.append(("board", [st[38:51, 10:50].copy()], (20, 12)))
    META["signName"] = [13, 41, 34, 7]
    # sparks: a four-point star turning, four frames, white-hot core
    fr = []
    for arm, dg in ((4, 1), (3, 2), (2, 1), (3, 0)):
        p = Px(11, 11)
        for d in range(1, arm + 1):
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                p.put(5 + dx * d, 5 + dy * d, "gold" if d < arm else "amber")
        for d in range(1, dg + 1):
            for dx, dy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
                p.put(5 + dx * d, 5 + dy * d, "gold")
        p.rect(4, 4, 3, 3, "gold"); p.rect(5, 4, 1, 3, "white"); p.rect(4, 5, 3, 1, "white"); fr.append(p.a)
    P.append(("spark", fr, (5, 5)))
    # the drain spout in the quay wall
    d = Px(12, 10)
    d.rect(1, 0, 10, 3, "indigo4"); d.rect(1, 0, 10, 1, "indigo5"); d.rect(3, 3, 6, 4, "indigo3"); d.rect(3, 3, 1, 4, "indigo4"); d.rect(4, 5, 4, 3, "ink"); d.outline("slate1")
    P.append(("spout", [d.a], (6, 8)))
    W = 224; sheet = Px(W, 400); x, y, rh = 0, 0, 0; out = {}
    for name, frames, an in sorted(P, key=lambda p: -p[1][0].shape[0]):
        rects = []
        for f in frames:
            h, w = f.shape[:2]
            if x + w > W:
                x, y, rh = 0, y + rh, 0
            sheet.a[y:y + h, x:x + w] = f; rects.append([x, y, w, h]); x += w; rh = max(rh, h)
        out[name] = {"rects": rects, "anchor": list(an)}
    save(sheet.a[:y + rh], "nl-props.png"); META["props"] = out


# ---------- a new runner ----------
# name, pictures wanted, milliseconds each (None: by the ground covered), loops, squash_w, what the game plays without it
STAND = 46 # how tall a runner stands
HERO = [("idle", 1, 250, True, 0, None), ("run", 8, None, True, None, None),
        ("jump_take", 1, 50, False, .3, "jump_rise"), ("jump_rise", 2, 80, True, .3, "run"), ("jump_apex", 2, 90, False, .3, "jump_rise"),
        ("jump_fall", 2, 80, True, .3, "jump_apex"), ("land", 3, (50, 60, 60), False, .3, "run"),
        ("slide_in", 1, 50, False, .3, "slide"), ("slide", 2, 120, True, .3, None), ("hit", 2, (80, 120), False, 0, "run")]
NEEDED = ("idle", "run", "jump_rise", "slide")


def own_colours(pics, most=40):
    """A runner's own colours: black becomes the street's ink, what is all but one of the game's colours becomes it,
    near-twins become one, the rest stays as it was drawn. Returns {drawn: shipped}."""
    a = np.concatenate([p[p[..., 3] > 127][:, :3] for p in pics]); c, n = np.unique(a, axis=0, return_counts=True); order = np.argsort(-n, kind="stable"); c = c[order]
    game = np.array(list(COL.values()) + list(HERO_COL.values())); L, LG = lab(c), lab(game)
    for tol in np.arange(3, 30, .5):
        kept, kl, to = [], [], {}
        for v, l in zip(c, L):
            d = np.sqrt(((LG - l) ** 2).sum(1)); e = np.sqrt(((np.array(kl) - l) ** 2).sum(1)) if kl else np.array([99.])
            if l[0] < 6:
                t = COL["ink"]
            elif e.min() <= tol:
                t = kept[int(e.argmin())]
            elif d.min() <= tol:
                t = tuple(int(x) for x in game[int(d.argmin())]); kept.append(t); kl.append(LG[int(d.argmin())])
            else:
                t = tuple(int(x) for x in v); kept.append(t); kl.append(l)
            to[tuple(int(x) for x in v)] = t
        if len(set(to.values())) <= most:
            return to


def hero(n, folder, where=OUT, alone=True):
    """Loose frames to a sheet the game runs. folder: transparent PNGs, the figure facing right, of any size, named
    <animation>_<number>.png (run_0.png) or <animation>/<anything>.png in order; and, if wanted, hero.json:

      {"anims": {"land": {"ms": [50, 60, 60], "squash_w": 0.4}},      what differs from the HERO table
       "run": {"px_per_cycle": 48},
       "points": {"back": {"run": [30, 28], "run_3": [31, 27]}},       in the picture's own pixels; an animation, or one frame
       "shift": {"jump_apex": [0, -4]},                                move frames by hand, right and down
       "colours": ["white", "ink", "green"],                           the only ones allowed; "game": the 36 and the three
                                                                       (default "own": as drawn, at most 40, see own_colours())
       "canal": ["green", "deepGreen"]}                                its two colours in the canal (default: its own two brightest)

    Nothing is ever resized. Each frame is padded or cropped to 64x64 by the feet: its lowest pixel stands on row 57
    (a run keeps its bounce, of one pixel; a jump_apex floats, its middle where the standing figure's is), and
    left to right the standing figure's feet stand at 26 and every other frame keeps its place against it."""
    folder, where = pathlib.Path(folder), pathlib.Path(where); opt = json.loads((folder / "hero.json").read_text()) if (folder / "hero.json").exists() else {}
    warn = lambda t: print("  ! " + t)
    num = lambda p: [int(v) for v in re.findall(r"\d+", p.stem)] or [0]
    found = {}
    for a, *_ in HERO:
        fs = [f for f in folder.glob("*.png") if re.fullmatch(rf"{a}[ _-]?\d+", f.stem)] or list((folder / a).glob("*.png"))
        if fs:
            found[a] = [np.asarray(Image.open(f).convert("RGBA")) for f in sorted(fs, key=lambda p: (num(p), p.name))]
    odd = [f.name for f in folder.glob("*.png") if not any(re.fullmatch(rf"{a}[ _-]?\d+", f.stem) for a, *_ in HERO)]
    if odd:
        warn(f"not used, no such animation: {', '.join(odd)}")
    lack = [a for a in NEEDED if a not in found]
    if lack:
        sys.exit(f"  missing: {', '.join(a + '_0.png' for a in lack)} (these have no stand-in)")

    def box(a):
        on = a[..., 3] > 127; ys, xs = np.nonzero(on.any(1))[0], np.nonzero(on.any(0))[0]
        if not len(ys):
            sys.exit("  an empty frame")
        return xs[0], ys[0], xs[-1] + 1, ys[-1] + 1
    mass = lambda a: float(np.nonzero(a[..., 3] > 127)[1].mean())
    X, G = ANCHOR; st = found["idle"][0]; x0, y0, x1, y1 = box(st); stand = y1 - y0
    soles = np.nonzero((st[y1 - 3:y1, :, 3] > 127).any(0))[0]; sx = round(X - (soles[0] + soles[-1] + 1) / 2); lean = mass(st) + sx
    if abs(stand - STAND) > 2:
        warn(f"the standing figure is {stand} px tall, not {STAND}: ask for it again, do not scale it")
    names = opt.get("colours", "own"); own = own_colours([f for fr in found.values() for f in fr]) if names == "own" else None
    if names == "game":
        names = list(COL) + list(HERO_COL)

    def paint(c):
        if own is None:
            return to_pal(c, names)
        o = np.zeros_like(c); ys, xs = np.nonzero(c[..., 3] > 127)
        for y, x in zip(ys, xs):
            o[y, x] = (*own[tuple(int(v) for v in c[y, x, :3])], 255)
        return o
    cells, order, anims, at, tall = [], [], {}, {}, {}
    for a, want, ms, loop, sw, _ in HERO:
        if a not in found:
            continue
        fr = found[a]; bx = [box(f) for f in fr]; same = len({f.shape for f in fr}) == 1; low = max(b[3] for b in bx); ids = []
        for i, f in enumerate(fr):
            key = f"{a}_{i}"; b = bx[i]
            dy = G - (min(low, b[3] + 1) if a == "run" and same else b[3]) # (a run bounces a pixel; more and the planted foot hovers)
            if a == "jump_apex":
                dy = round(G - stand / 2 - (b[1] + b[3]) / 2)
            if a == "jump_rise" and "jump_take" in found and f.shape == found["jump_take"][0].shape:
                dy = G - box(found["jump_take"][0])[3] # (the feet leave the ground, the head does not dip)
            dx = sx if f.shape == st.shape else round(lean - (np.mean([mass(q) for q in fr]) if same else mass(f)))
            ox, oy = opt.get("shift", {}).get(key, opt.get("shift", {}).get(a, (0, 0))); dx += ox; dy += oy
            c = np.zeros((CELL, CELL, 4), np.uint8); h, w = f.shape[:2]; X0, Y0, X1, Y1 = max(0, dx), max(0, dy), min(CELL, w + dx), min(CELL, h + dy)
            if X1 > X0 and Y1 > Y0:
                c[Y0:Y1, X0:X1] = f[Y0 - dy:Y1 - dy, X0 - dx:X1 - dx]
            cut = int((f[..., 3] > 127).sum() - (c[..., 3] > 127).sum())
            if cut:
                warn(f"{key}: {cut} pixels lie outside the 64x64 cell and are cut off (move it with \"shift\")")
            ids.append(len(cells)); at[key] = (dx, dy); order.append(key); cells.append(paint(c)); tall[key] = (b[3] - b[1], b[2] - b[0])
        A = {"frames": ids}
        if a == "run":
            A.update(per="ground", px_per_cycle=48)
        elif len(ids) > 1 or a in ("jump_take", "land", "slide_in"):
            A["ms"] = [ms[min(i, len(ms) - 1)] if isinstance(ms, tuple) else ms for i in range(len(ids))]
        if loop:
            A["loop"] = True
        if sw:
            A["squash_w"] = sw
        A.update(opt.get("anims", {}).get(a, {})); anims[a] = A
        if "ms" in A and len(A["ms"]) != len(ids):
            sys.exit(f"  {a}: {len(ids)} frames but {len(A['ms'])} times")
    cols = 7; sheet = np.zeros((CELL * math.ceil(len(cells) / cols), CELL * cols, 4), np.uint8)
    for i, c in enumerate(cells):
        sheet[i // cols * CELL:i // cols * CELL + CELL, i % cols * CELL:i % cols * CELL + CELL] = c
    both = {**COL, **HERO_COL}; on = sheet[sheet[..., 3] > 0][:, :3]; both.update({"#%02x%02x%02x" % tuple(int(x) for x in v): tuple(int(x) for x in v) for v in np.unique(on, axis=0) if tuple(int(x) for x in v) not in both.values()}); count = {k: int((on == v).all(1).sum()) for k, v in both.items()}
    count = {k: v for k, v in sorted(count.items(), key=lambda q: -q[1]) if v}
    bright = [k for k in sorted(count, key=lambda k: -count[k] * (max(both[k]) - min(both[k])) ** 2) if k != "skin"][:2]; canal = (opt.get("canal") or bright * 2)[:2]
    hx = lambda k: "#%02x%02x%02x" % both[k]
    meta = {"cell": [CELL, CELL], "anchor": list(ANCHOR), "stand": int(stand), "facing": "right", "cols": cols, "anims": anims, "mirror": "own", "canal": [hx(k) for k in canal]}
    for name, pts in opt.get("points", {}).items(): # one [x, y] (or null) per cell, moved along with its picture
        got = [pts.get(k, pts.get(k.rsplit("_", 1)[0])) for k in order]
        meta[name] = [None if q is None else [int(q[0] + at[k][0]), int(q[1] + at[k][1])] for k, q in zip(order, got)]
        if None in got:
            warn(f"point {name}: none for {', '.join(k for k, q in zip(order, got) if q is None)}")
    save(sheet, f"nl-hero{n}.png", where, [v for k, v in both.items() if k not in COL])
    if alone:
        (where / f"nl-hero{n}.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")
    print("  cells: " + ", ".join(f"{i} {k}" for i, k in enumerate(order)))
    print("  colours: " + ", ".join(f"{k} {100 * v / len(on):.0f}%" for k, v in count.items()))
    for a, want, _, _, _, stand_in in HERO:
        if a not in found:
            print(f"  {a}: none, the game plays {stand_in}")
    # what the jump will look like: the figure's drawn size with its share of the code's squash and stretch
    up, down = next(a for a in ("jump_take", "jump_rise") if a in found), "land" if "land" in found else "run"
    w1, w2 = anims[up].get("squash_w", 1), anims[down].get("squash_w", 1); t, l = tall[up + "_0"], tall[down + "_0"]
    print(f"  first frame in the air {t[0] * (1 + .3 * w1):.0f} px tall (wanted: 50 or more); frame of contact {l[0] * (1 - .35 * w2):.0f} tall, {l[1] * (1 + .35 * w2):.0f} wide (wanted: 24 to 28, wider than tall): tune with squash_w")
    if os.environ.get("NL_LOOK"):
        d = pathlib.Path(os.environ["NL_LOOK"]); d.mkdir(parents=True, exist_ok=True); im = Image.fromarray(sheet)
        bg = Image.new("RGBA", im.size, (*COL["slate3"], 255)); bg.alpha_composite(im); bg = np.asarray(bg.resize((im.width * 6, im.height * 6), 0).convert("RGB")).copy()
        for y in range(G * 6, bg.shape[0], CELL * 6): # the ground line
            bg[y] = COL["danger"]
        Image.fromarray(bg).save(d / f"sheet-hero-{n}-x6.png")
    return meta, cells, {hx(k) for k in count}


def cast():
    """The couriers to choose from. Their JSON goes into nl-props.json (which is fetched anyway: no request more), the colours
    each may use into ai/egg/nl/heroes/colours.json (tools/egg_check.py), and all of them running, small, into nl-cast.png."""
    metas, colours, rows = {}, {}, []; w = 38
    for d in sorted((SRC / "heroes").iterdir()):
        if not d.is_dir():
            continue
        n, name = d.name.split("-", 1); print(f" {n} {name}"); m, cells, used = hero(n, d, alone=False); m["name"] = name.capitalize(); metas[n] = m; colours[n] = sorted(used)
        run = [cells[i] for i in m["anims"]["run"]["frames"]]; on = np.any([c[..., 3] > 0 for c in run], axis=0); xs, ys = np.nonzero(on.any(0))[0], np.nonzero(on.any(1))[0]
        x = max(0, (xs[0] + xs[-1] + 1 - w) // 2); rows.append(np.concatenate([c[ANCHOR[1] - 48:ANCHOR[1], x:x + w] for c in run], axis=1))
    strip = np.concatenate(rows); every = {tuple(int(v) for v in c) for c in np.unique(strip[strip[..., 3] > 0][:, :3], axis=0)}
    save(strip, "nl-cast.png", more=sorted(every - set(COL.values())))
    META["heroes"] = metas; META["cast"] = [w, 48, 8]
    (SRC / "heroes" / "colours.json").write_text(json.dumps(colours, indent=1) + "\n")


def look():
    """Checks on what ships: only palette colours, hard edges, few lone pixels; with NL_LOOK=<folder> also the courier at 6x on the lane."""
    for p in sorted(OUT.glob("nl-*.png")):
        own = json.loads((SRC / "heroes" / "colours.json").read_text()) if (SRC / "heroes" / "colours.json").exists() else {}; k = re.sub(r"\D", "", p.stem)
        pal = set(COL.values()) | {rgb(c) for h, cs in own.items() if h == k or p.stem == "nl-cast" for c in cs}
        a = np.asarray(Image.open(p).convert("RGBA")); on = a[..., 3] > 0; used = {tuple(int(v) for v in c) for c in np.unique(a[on][:, :3], axis=0)}
        assert used <= pal and set(np.unique(a[..., 3])) <= {0, 255}, p.name
        same = np.zeros(on.shape, bool); k = a.astype(np.int64); key = k[..., 0] * 65536 + k[..., 1] * 256 + k[..., 2] + np.where(on, 0, 1 << 25)
        for dy, dx in [(0, 1), (1, 0), (1, 1), (1, -1)]:
            h, w = on.shape; A = key[:h - dy, max(0, -dx):w - max(0, dx)]; B = key[dy:, max(0, dx):w - max(0, -dx)]; eq = A == B
            same[:h - dy, max(0, -dx):w - max(0, dx)] |= eq; same[dy:, max(0, dx):w - max(0, -dx)] |= eq
        print(f"  {p.name}: {len(used)} palette colours, lone pixels {100 * (on & ~same).sum() / on.sum():.2f} %")
    if os.environ.get("NL_LOOK"):
        d = pathlib.Path(os.environ["NL_LOOK"]); d.mkdir(parents=True, exist_ok=True); im = Image.open(OUT / "nl-courier.png").convert("RGBA")
        bg = Image.new("RGBA", im.size, (*COL["slate3"], 255)); bg.alpha_composite(im); bg.resize((im.width * 6, im.height * 6), 0).convert("RGB").save(d / "courier-sheet-x6.png")


META = {}


def write_meta():
    p = OUT / "nl-props.json"; old = json.loads(p.read_text()) if p.exists() else {}
    old.update(META); p.write_text(json.dumps(old, separators=(",", ":"), sort_keys=True) + "\n"); print("  nl-props.json", p.stat().st_size, "B")


STEPS = ["palette", "shops", "back", "ground", "courier", "props", "cast", "look"]
if __name__ == "__main__":
    if sys.argv[1:2] == ["hero"]:
        if not (4 <= len(sys.argv) <= 5 and re.fullmatch(r"[1-9]\d?", sys.argv[2])):
            sys.exit("usage: nl_art.py hero <number, 1 to 99> <folder of frames> [<folder to write to>]")
        hero(*sys.argv[2:]); sys.exit()
    for s in sys.argv[1:] or STEPS:
        print(s); globals()[s]()
    if META:
        write_meta()
