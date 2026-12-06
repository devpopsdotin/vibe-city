"""Turns the generated pixel-art sheets in ai/egg/pixel/ into game-ready pixel art for Night Line.

    python3 egg_pixel.py            (needs Pillow and numpy; writes src/egg/px/)

The sources are 2688x1520 pictures of pixel art, not pixel art: their "pixels" are 4-5 px blobs off any grid,
with soft edges. For each sheet this script:
  - cuts frames apart by the transparent gaps between them (small bits such as rain drops or the hit
    sparks are merged into the frame they belong to),
  - downscales by a whole factor (box filter on premultiplied alpha), thresholds alpha at 50% so there
    are no halos, removes stray single pixels, and quantises to a small palette without dithering,
  - aligns every frame of an animation on a common baseline (the feet) and torso centre, so the run
    cycle does not wobble,
  - keeps a character frame's body only (loose islands such as a cut-off shoe tip are cleared),
  - packs the frames into one atlas PNG plus a JSON of rectangles and anchors,
and the backgrounds become palette PNGs at the same pixel grid (far sky, facade strip, ground strip).
Everything is deterministic, so re-running it gives the same files.
"""
import json, pathlib
from collections import deque
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "ai" / "egg" / "pixel"
OUT = ROOT / "src" / "egg" / "px"
KEY = (0, 255, 0)


def load(name):
    return np.asarray(Image.open(SRC / name).convert("RGBA")).astype(np.float64)


def components(mask, gap=1, cell=4, min_cells=20):
    """Bounding boxes of the shapes in a mask, found on a coarse grid (cells of `cell` px) dilated by `gap` cells."""
    H, W = mask.shape
    g = mask[: H // cell * cell, : W // cell * cell].reshape(H // cell, cell, W // cell, cell).any(axis=(1, 3))
    d = g.copy()
    for dy in range(-gap, gap + 1):
        for dx in range(-gap, gap + 1):
            d |= np.roll(np.roll(g, dy, 0), dx, 1)
    lab = np.zeros(d.shape, int)
    out, n = [], 0
    for y, x in zip(*np.nonzero(d)):
        if lab[y, x]:
            continue
        n += 1
        q = deque([(y, x)]); lab[y, x] = n; ys, xs = [], []
        while q:
            cy, cx = q.popleft(); ys.append(cy); xs.append(cx)
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < d.shape[0] and 0 <= nx < d.shape[1] and d[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = n; q.append((ny, nx))
        ys, xs = np.array(ys), np.array(xs)
        y0, y1, x0, x1 = ys.min() * cell, (ys.max() + 1) * cell, xs.min() * cell, (xs.max() + 1) * cell
        m = mask[y0:y1, x0:x1]
        yy, xx = np.nonzero(m)
        if len(yy) == 0:
            continue
        out.append([x0 + xx.min(), y0 + yy.min(), x0 + xx.max() + 1, y0 + yy.max() + 1, int(m.sum())])
    return out


def merge_small(boxes, min_area, reach):
    """Small shapes (drops, sparkles, sweat marks) join the nearest big shape within `reach` px."""
    big = [b for b in boxes if b[4] >= min_area]
    for s in (b for b in boxes if b[4] < min_area):
        cx, cy = (s[0] + s[2]) / 2, (s[1] + s[3]) / 2
        best, bd = None, reach
        for b in big:
            dx = max(b[0] - cx, 0, cx - b[2]); dy = max(b[1] - cy, 0, cy - b[3])
            dd = (dx * dx + dy * dy) ** 0.5
            if dd < bd:
                best, bd = b, dd
        if best:
            best[0], best[1], best[2], best[3] = min(best[0], s[0]), min(best[1], s[1]), max(best[2], s[2]), max(best[3], s[3])
    return big


def split_wide(a, box, parts):
    """Split a box that holds `parts` touching frames at the emptiest columns."""
    x0, y0, x1, y1 = box[:4]
    col = (a[y0:y1, x0:x1, 3] > 128).sum(0).astype(float)
    cuts, w = [], x1 - x0
    for k in range(1, parts):
        c = int(w * k / parts); lo, hi = c - w // 6, c + w // 6
        cuts.append(lo + int(np.argmin(col[lo:hi])))
    edges = [0] + cuts + [w]
    out = []
    for e0, e1 in zip(edges, edges[1:]):
        m = a[y0:y1, x0 + e0:x0 + e1, 3] > 128
        yy, xx = np.nonzero(m)
        out.append([x0 + e0 + xx.min(), y0 + yy.min(), x0 + e0 + xx.max() + 1, y0 + yy.max() + 1, int(m.sum())])
    return out


def rows(boxes, tol=180):
    """Group boxes into rows by their vertical centre, each row sorted left to right."""
    boxes = sorted(boxes, key=lambda b: (b[1] + b[3]) / 2)
    out = []
    for b in boxes:
        c = (b[1] + b[3]) / 2
        if out and abs(c - out[-1][0]) < tol:
            out[-1][1].append(b); out[-1][0] = np.mean([(x[1] + x[3]) / 2 for x in out[-1][1]])
        else:
            out.append([c, [b]])
    return [sorted(r[1], key=lambda b: b[0]) for r in out]


def downscale(a, f):
    """Box-downscale RGBA by an integer-ish factor on premultiplied alpha; alpha thresholded at 50%."""
    H, W = a.shape[:2]
    h, w = max(1, round(H / f)), max(1, round(W / f))
    pm = a.copy(); pm[..., :3] *= pm[..., 3:4] / 255.0
    im = Image.fromarray(np.clip(pm, 0, 255).astype(np.uint8)).resize((w, h), Image.BOX)
    r = np.asarray(im).astype(np.float64)
    al = r[..., 3]
    rgb = np.where(al[..., None] > 0, r[..., :3] * 255.0 / np.maximum(al[..., None], 1), 0)
    out = np.zeros((h, w, 4)); out[..., :3] = np.clip(rgb, 0, 255); out[..., 3] = np.where(al >= 128, 255, 0)
    return out


def despeckle(a):
    """Drop opaque pixels with at most one opaque neighbour (stray dots from the soft source edges)."""
    m = a[..., 3] > 0
    p = np.pad(m, 1)
    nb = sum(p[1 + dy:1 + dy + m.shape[0], 1 + dx:1 + dx + m.shape[1]] for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)
    a[(m) & (nb <= 1), 3] = 0
    return a


def drop_islands(a, max_area, max_row):
    """Clear small opaque islands (rain streaks left in a keyed sky) whose pixels all sit above max_row."""
    m = a[..., 3] > 0
    h, w = m.shape
    seen = np.zeros_like(m)
    for y0 in range(min(h, max_row)):
        for x0 in np.nonzero(m[y0] & ~seen[y0])[0]:
            comp, q = [], deque([(y0, x0)]); seen[y0, x0] = True
            while q:
                y, x = q.popleft(); comp.append((y, x))
                for ny in (y - 1, y, y + 1):
                    for nx in (x - 1, x, x + 1):
                        if 0 <= ny < h and 0 <= nx < w and m[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True; q.append((ny, nx))
            if len(comp) <= max_area and max(c[0] for c in comp) < max_row:
                for y, x in comp:
                    a[y, x, 3] = 0
    return a


def keep_body(a):
    """A character frame keeps its body only: opaque islands much smaller than the largest one (a shoe tip
    cut loose by the downscale, a stray dot, impact sparks drawn beside the figure) are cleared."""
    m = a[..., 3] > 0
    h, w = m.shape
    lab = np.zeros((h, w), int)
    sizes = [0]
    for y0, x0 in zip(*np.nonzero(m)):
        if lab[y0, x0]:
            continue
        n = len(sizes); lab[y0, x0] = n; q = deque([(y0, x0)]); k = 0
        while q:
            y, x = q.popleft(); k += 1
            for ny in (y - 1, y, y + 1):
                for nx in (x - 1, x, x + 1):
                    if 0 <= ny < h and 0 <= nx < w and m[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n; q.append((ny, nx))
        sizes.append(k)
    big = max(sizes)
    for n, k in enumerate(sizes):
        if n and k < big * 0.15:
            a[lab == n, 3] = 0
    return a


def crop_alpha(a):
    yy, xx = np.nonzero(a[..., 3] > 0)
    return a[yy.min():yy.max() + 1, xx.min():xx.max() + 1]


def anchor(a):
    """Feet baseline (last opaque row) and torso centre (mean x of opaque pixels in the upper 60%)."""
    m = a[..., 3] > 0
    h = m.shape[0]
    yy, xx = np.nonzero(m[: int(h * 0.6)])
    return (float(xx.mean()) if len(xx) else m.shape[1] / 2), int(np.nonzero(m.any(1))[0].max()) + 1


def quantize_rgba(a, colors):
    """Palette PNG: opaque pixels quantised to `colors` (no dither), transparent ones on a key index."""
    rgb = a[..., :3].copy()
    rgb[a[..., 3] == 0] = KEY
    im = Image.fromarray(rgb.astype(np.uint8)).quantize(colors + 1, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = im.getpalette()[: (colors + 1) * 3]
    dist = [sum((pal[i * 3 + k] - KEY[k]) ** 2 for k in range(3)) for i in range(colors + 1)]
    key = int(np.argmin(dist))
    idx = np.asarray(im).copy()
    idx[a[..., 3] == 0] = key
    out = Image.frombytes("P", (idx.shape[1], idx.shape[0]), idx.astype(np.uint8).tobytes()); out.putpalette(im.getpalette())
    out.info["transparency"] = key
    return out


def pack(frames, pad=1, width=512):
    """Shelf-pack named frames into one atlas. frames: [(name, rgba, ax, ay)] → atlas rgba, rects."""
    x = y = shelf = 0
    rects = {}
    order = sorted(range(len(frames)), key=lambda i: -frames[i][1].shape[0])
    places = {}
    for i in order:
        name, a, ax, ay = frames[i]
        h, w = a.shape[:2]
        if x + w > width:
            x, y, shelf = 0, y + shelf + pad, 0
        places[i] = (x, y); x += w + pad; shelf = max(shelf, h)
    H = y + shelf
    atlas = np.zeros((H, width, 4))
    for i, (x, y) in places.items():
        name, a, ax, ay = frames[i]
        h, w = a.shape[:2]
        atlas[y:y + h, x:x + w] = a
        rects.setdefault(name, []).append(None)
    # keep each animation's frames in their original order
    seen = {}
    for i in range(len(frames)):
        name, a, ax, ay = frames[i]
        k = seen.get(name, 0); seen[name] = k + 1
        x, y = places[i]
        rects[name][k] = [int(x), int(y), int(a.shape[1]), int(a.shape[0]), round(float(ax), 1), int(ay)]
    return atlas, rects


def frames_of(a, boxes, f, align=True):
    """Cut, downscale and clean each box; with align, pad all frames to one size on a shared anchor."""
    out = []
    for b in boxes:
        x0, y0, x1, y1 = b[:4]
        p = 4
        sub = a[max(0, y0 - p):y1 + p, max(0, x0 - p):x1 + p]
        d = despeckle(downscale(sub, f))
        d = crop_alpha(keep_body(d) if align else d)
        out.append(d)
    if not align:
        return [(d, *anchor(d)) for d in out]
    anc = [anchor(d) for d in out]
    left = max(ax for ax, ay in anc); right = max(d.shape[1] - ax for d, (ax, ay) in zip(out, anc))
    W = int(np.ceil(left + right)); H = max(ay for ax, ay in anc)
    res = []
    for d, (ax, ay) in zip(out, anc):
        c = np.zeros((H, W, 4))
        ox, oy = int(round(left - ax)), H - ay
        c[oy:oy + d.shape[0], ox:ox + d.shape[1]] = d[: H - oy, : W - ox]
        res.append((c, left, H))
    return res


def background(name, f, colors, crop=None):
    a = load(name)
    if crop:
        a = a[crop[1]:crop[3], crop[0]:crop[2]]
    im = Image.fromarray(a[..., :3].astype(np.uint8))
    w, h = round(im.width / f), round(im.height / f)
    small = im.resize((w, h), Image.BOX)
    return small.quantize(colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)


def key_bg(a, tol=60):
    """Make the flat backdrop of a sheet transparent (colour of the top-left corner). Only backdrop that is
    connected to the sheet's edge goes: dark parts of a sprite in the backdrop's colour (the tram's window
    frames and undercarriage) stay opaque instead of becoming holes."""
    bg = a[4, 4, :3]
    near = np.abs(a[..., :3] - bg).sum(2) <= tol
    H, W = near.shape
    c = 4  # flood on a coarse grid (cells of c px that are all backdrop), then keep pixel detail at the edges
    h, w = H // c, W // c
    cell = near[: h * c, : w * c].reshape(h, c, w, c).all(axis=(1, 3))
    seen = np.zeros_like(cell)
    q = deque((y, x) for y in range(h) for x in (0, w - 1) if cell[y, x])
    q += deque((y, x) for x in range(w) for y in (0, h - 1) if cell[y, x])
    for y, x in q:
        seen[y, x] = True
    while q:
        y, x = q.popleft()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and cell[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; q.append((ny, nx))
    grow = seen.copy()  # the backdrop's ragged rim: backdrop-coloured pixels in cells next to flooded ones
    grow[1:] |= seen[:-1]; grow[:-1] |= seen[1:]; grow[:, 1:] |= seen[:, :-1]; grow[:, :-1] |= seen[:, 1:]
    full = np.zeros((H, W), bool)
    full[: h * c, : w * c] = np.repeat(np.repeat(seen, c, 0), c, 1) | (np.repeat(np.repeat(grow, c, 0), c, 1) & near[: h * c, : w * c])
    a = a.copy(); a[..., 3] = np.where(full, 0, 255)
    return a


def save(img, name):
    OUT.mkdir(parents=True, exist_ok=True)
    img.save(OUT / name, optimize=True)
    return (OUT / name).stat().st_size


def main():
    report = {}
    # ---------- side view ----------
    F_SIDE = 5
    a = load("sprites-side.png")
    bx = merge_small(components(a[..., 3] > 128, gap=1), min_area=1500, reach=40)
    wide = [b for b in bx if b[2] - b[0] > 600]
    for b in wide:
        bx.remove(b); bx += split_wide(a, b, 2)
    R = rows(bx)
    assert [len(r) for r in R] == [8, 8, 10], [len(r) for r in R]
    F_SPR = 8  # runner about a door high on the ÷5 facade
    run = frames_of(a, R[0], F_SPR)
    # row 2: crouch, take-off, rise, fall, land, slide, slide, hit
    poses = frames_of(a, R[1], F_SPR)
    props = frames_of(a, R[2], F_SPR, align=False)
    names2 = ["crouch", "takeoff", "rise", "fall", "land", "slide", "slide", "hit"]
    names3 = ["barrier", "puddle", "drone", "drone", "spark", "spark", "spark", "spark", "heart", "heartEmpty"]
    ex = key_bg(load("sprites-side-extra-tram-lamp.png"))
    eb = merge_small(components(ex[..., 3] > 128, gap=2), min_area=2000, reach=60)
    tram = max(eb, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    # the pantograph's open frame on the roof: backdrop seen through it is backdrop too (the flood can't reach it)
    raw = load("sprites-side-extra-tram-lamp.png")
    y0, y1 = tram[1], tram[1] + int((tram[3] - tram[1]) * 0.2)
    near = np.abs(raw[y0:y1, tram[0]:tram[2], :3] - raw[4, 4, :3]).sum(2) <= 60
    ex[y0:y1, tram[0]:tram[2], 3] = np.where(near, 0, ex[y0:y1, tram[0]:tram[2], 3])
    frames = [("run", *fr) for fr in run] + [(n, *fr) for n, fr in zip(names2, poses)] + [(n, *fr) for n, fr in zip(names3, props)]
    t = frames_of(ex, [tram], 8.5, align=False)[0]
    t = (drop_islands(t[0], 12, 12), *t[1:])  # the wire's hanger dots floating over the roof
    frames += [("tram", *t)]  # the sheet's lamp post is not used: the strip has its own lamps
    atlas, rects = pack(frames)
    report["side-sprites.png"] = save(quantize_rgba(atlas, 96), "side-sprites.png")
    (OUT / "side-sprites.json").write_text(json.dumps(rects, separators=(",", ":")))
    report["side-sprites.json"] = (OUT / "side-sprites.json").stat().st_size
    # backgrounds: far sky (whole), facade strip split at the kerb into facade and ground
    report["side-far.png"] = save(background("far-sky-skyline.png", F_SIDE, 48), "side-far.png")
    strip = load("side-street-strip.png")
    KERB = 1205  # source row just under the lamp bases on the pavement: facade layer above, pavement + road below
    fac = strip[:KERB].copy()
    fac = key_sky(fac)
    fs = drop_islands(downscale(fac, F_SIDE), 260, 110)  # rain streaks and torn-off cloud bits over the roofs
    fs = fill_roofs(fs, downscale(strip[:KERB], F_SIDE))
    report["side-facade.png"] = save(quantize_rgba(fs, 96), "side-facade.png")
    # only the pavement under the facade (12 rows at the game's scale, down to the kerb's top): the game draws the
    # road itself, in layers (wet stone, reflections, rails), so the strip's painted road is not shipped
    report["side-ground.png"] = save(background("side-street-strip.png", F_SIDE, 64, crop=(0, KERB, 2688, KERB + 12 * F_SIDE)), "side-ground.png")
    for k, v in report.items():
        print(f"{k:22s} {v / 1024:7.1f} KB")
    print(f"{'total':22s} {sum(report.values()) / 1024:7.1f} KB")


def fill_roofs(keyed, full, rows=110, thin=3, notch=12):
    """The sky keying eats into the dark slate roofs (their colours are close to the sky's), leaving them torn
    and full of holes. The roofline is taken column by column (the first opaque row), thin spikes are opened
    away and notches up to 2 x `notch` px closed, and everything under that cleaned roofline gets the strip's
    own pixels back (from `full`, the same strip downscaled without keying). Spires and antennas above it stay."""
    a = keyed.copy()
    h, w = a.shape[:2]
    m = a[:rows, :, 3] > 0
    top = np.where(m.any(0), np.argmax(m, 0), rows).astype(int)
    def erode(t, k):  # the solid (rows below the line) shrinks: the line goes down
        return np.array([t[max(0, x - k):x + k + 1].max() for x in range(w)])
    def dilate(t, k):
        return np.array([t[max(0, x - k):x + k + 1].min() for x in range(w)])
    line = erode(dilate(dilate(erode(top, thin), thin), notch), notch)
    fill = (np.arange(h)[:, None] >= line[None, :]) & (np.arange(h)[:, None] < rows)
    a[fill] = full[fill]
    a[fill, 3] = 255
    return a


def key_sky(a):
    """The strip's sky (above the roofs) becomes transparent so the far layer shows through: flood fill from
    the top edge through pixels close to the sky's colours (dark purples and the rain streaks)."""
    H, W = a.shape[:2]
    c = 4
    small = a[: H // c * c, : W // c * c, :3].reshape(H // c, c, W // c, c, 3).mean(axis=(1, 3))
    r, g, bl = small[..., 0], small[..., 1], small[..., 2]
    # sky: dark violet with very little green (roofs are slate, with clearly more green; facades are warm)
    sky = (g < 34) & (bl > r * 1.1) & (r < 130)
    # rain streaks: lighter violet lines inside the sky
    sky |= (g < 60) & (bl > r * 1.15) & (bl > 110) & (r < 150)
    h, w = sky.shape
    seen = np.zeros_like(sky)
    q = deque((0, x) for x in range(w) if sky[0, x])
    for _, x in list(q):
        seen[0, x] = True
    while q:
        y, x = q.popleft()
        for ny, nx in ((y + 1, x), (y, x + 1), (y, x - 1), (y - 1, x)):
            if 0 <= ny < h and 0 <= nx < w and sky[ny, nx] and not seen[ny, nx] and ny < 420 // c:
                seen[ny, nx] = True; q.append((ny, nx))
    # tidy: a non-sky cell with 3+ sky neighbours (a rain streak or a soft roof edge) is sky too
    for _ in range(2):
        p = np.pad(seen, 1)
        nb = p[:-2, 1:-1].astype(int) + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]
        seen = seen | ((nb >= 3) & (np.arange(h)[:, None] < 420 // c))
    full = np.repeat(np.repeat(seen, c, 0), c, 1)
    out = a.copy()
    out[: full.shape[0], : full.shape[1], 3] = np.where(full, 0, 255)
    return out


if __name__ == "__main__":
    main()
