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
  look      checks: palette membership, lone pixels, a contact sheet (into NL_LOOK=<folder>)

The plates are pictures of pixel art, not pixel art: their "pixels" are soft blobs on a grid that drifts. `snap()`
finds the grid lines themselves (the best chain of colour edges about one pitch apart, rows and columns), then takes
each cell's median colour, so a drawn pixel becomes exactly one pixel. Everything is deterministic.
"""
import json, math, os, pathlib, sys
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


def lab(c):
    c = np.asarray(c, float) / 255
    c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    m = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]])
    x = c @ m.T / np.array([.9505, 1, 1.089])
    f = np.where(x > .008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def to_pal(a, names, lw=1.0):
    """Nearest allowed colour in Lab, no dither. a: h x w x 3 (or 4); returns RGBA."""
    P = np.array([COL[n] for n in names])
    w = np.array([lw, 1, 1])
    d = (((lab(a[..., :3])[:, :, None] - lab(P)[None, None]) * w) ** 2).sum(-1).argmin(-1)
    out = np.zeros(a.shape[:2] + (4,), np.uint8)
    out[..., :3] = P[d]
    out[..., 3] = 255 if a.shape[2] == 3 else np.where(a[..., 3] > 127, 255, 0)
    return out


def save(im, name, where=OUT):
    """An RGBA array or image as a palette PNG: at most 37 entries, index 0 clear."""
    a = np.asarray(im) if not isinstance(im, np.ndarray) else im
    cols = [(0, 0, 0)] + list(COL.values())
    idx = np.zeros(a.shape[:2], np.uint8)
    for i, c in enumerate(cols[1:], 1):
        idx[(a[..., 3] > 127) & (a[..., 0] == c[0]) & (a[..., 1] == c[1]) & (a[..., 2] == c[2])] = i
    assert ((idx > 0) == (a[..., 3] > 127)).all(), f"{name}: a colour outside the palette"
    used = sorted(set(np.unique(idx)) | {0})
    lut = np.zeros(64, np.uint8)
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
        "jump_take": {"frames": [12], "ms": [40]}, "jump_rise": {"frames": [13]}, "jump_apex": {"frames": [14]}, "jump_fall": {"frames": [15]},
        "slide_in": {"frames": [16], "ms": [50]}, "slide": {"frames": [17, 18], "ms": [120, 120], "loop": True},
        "hit": {"frames": [19, 20], "ms": [80, 120]}}, "neck": necks, "hand": hands}
    (OUT / "nl-courier.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")
    print("  standing", meta["stand"], "px")


STEPS = ["palette", "courier"]
if __name__ == "__main__":
    for s in sys.argv[1:] or [x for x in STEPS if x != "plates"]:
        print(s); globals()[s]()
