"""Render the street stop's idle loop: the tram pulls out, drives past on the right, the next one arrives,
and the train on the viaduct leaves and the next one pulls in.

    tools/.venv/bin/pip install imageio-ffmpeg numpy opencv-contrib-python-headless
    tools/.venv/bin/python tools/street_tram.py                 # -> ai/clips/idle-street-loop.mp4
    tools/.venv/bin/python tools/street_tram.py --frames DIR    # also write every frame as PNG
    tools/.venv/bin/python tools/street_tram.py --sheet x.jpg   # contact sheet of the whole loop
    tools/.venv/bin/python tools/street_tram.py --only 6.5      # one frame (PNG next to --sheet or ./)
    tools/.venv/bin/python tools/street_tram.py --reflect none  # without the close tram's headlights on the road

No video model: everything is made here, frame by frame, from the street still (ai/keyframes/02-street.png)
and the still's tram front upscaled (ai/street-tram/tram-front-x4.png).
- The tram standing under the viaduct is lifted off the still (a matte from the difference with a clean
  plate) and is the tram whenever it is far away, so the loop starts and ends on exactly the still. The clean
  plate (tram, pantograph and headlight reflections removed) is filled by a perspective clone: the boulevard
  next to the tram, scaled about the vanishing point, repeated inward until the hole is full.
- Close, the tram is a textured box (the upscaled front, a side drawn in the still's palette) driven along the
  painted rails with a pinhole camera fitted to the still (vanishing point, eye height and the standing tram's
  size), so it grows, foreshortens and leaves frame the way the painting says it should, with a blurred body
  reflection on the wet road, glow and motion blur when it is close.
- Its headlights on the road (road_light) follow the still's painted streaks: a warm core in an orange halo
  from the road under each light toward the viewer, cut by the road's seams, breaking into specks lower down
  and tinted by the road; they lengthen faster than they widen as the tram comes closer, and hand over to the
  still's own painted streaks while the tram stands.
- The two-car train on the viaduct (make_viaduct) is lifted off the still the same way: what stands in front
  of it (railing, catenary poles and wires, trees, the lamps) is found in the still and drawn back over it, and
  what it hides is cloned along the bridge (the low city) and a storey down (the facade behind the second car).
  It pulls out to the left after the street tram's close pass; the next one comes out from behind the tree on
  the right and stops where it stood.
- Rain, ripples on the road, steam and flickering signs are drawn on top. Every effect is periodic in the
  loop length, and the frames past the loop end repeat its start, so the dissolve that film_assets.py
  makes at the seam (LOOP_XF) blends identical frames.

The track the Easter-egg marker rides (src/js/12-egg.js, TRAM) is printed at the end.
"""
import argparse
import math
import pathlib
import subprocess
import sys

import cv2
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_W, OUT_H = 1280, 720
RS = 2                                   # render at 2x, area-downscale at the end (antialiasing)
FPS = 24
T = 16.0                                 # loop length, s
TAIL = 0.5                               # extra seconds rendered past T (= the loop's first 0.5 s)

# Camera fitted to the still, in 1280x720 units: rails B (y = 0.384x + 189.9) and A (y = 0.2887x + ...) meet
# at the vanishing point (737, 474); the standing tram's front (31 px wide, base at row 491.4, centre 786.7)
# gives the eye height (gauge 1.435 m between those rails -> 1.67 m) and its distance.
F, U0, V0, EYE = 700.0, 737.0, 474.0, 1.67
Z0 = F * EYE / (491.4 - V0)              # 67.2 m: where the tram stands in the still
X0 = (786.7 - U0) * Z0 / F               # 4.77 m: its centre, right of the camera
XR = 5.06                                # centre between the rails near the camera
TW, YB, YT, LEN = 3.15, 0.45, 4.2, 29.0  # tram width, side body bottom/top (texture t=1/t=0), length (m)
VPF = (712.0, 476.0)                     # where the far tram's own sides converge (the far track bends)
HAZE = np.array([0.66, 0.52, 0.78], np.float32)  # BGR haze colour near the vanishing point (sampled)


def find_ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def read_frames(ff, path, idx):
    out = {}
    for n in idx:
        r = subprocess.run([ff, "-v", "error", "-i", str(path), "-vf", f"select=eq(n\\,{n})", "-vsync", "0",
                            "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True)
        out[n] = cv2.imdecode(np.frombuffer(r.stdout, np.uint8), cv2.IMREAD_COLOR)
    return out


def proj(X, Y, Z):
    return np.array([(U0 + F * X / Z) * RS, (V0 + F * (EYE - Y) / Z) * RS], np.float32)


def smooth(e0, e1, x):
    k = np.clip((x - e0) / (e1 - e0), 0, 1)
    return k * k * (3 - 2 * k)


# ---------------------------------------------------------------- plate and the still's tram
def poly_mask(shape, pts):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.array(pts, np.int32)], 255)
    return m


def make_plate(still):
    """Clean plate at the still's 2688x1520: the tram, its pantograph and headlight streaks cloned away."""
    H, W = still.shape[:2]
    im = still.astype(np.float32)
    vp = np.array([U0, V0]) * W / OUT_W
    body = poly_mask(im.shape, [(1567, 957), (1597, 925), (1621, 917), (1676, 917), (1692, 931), (1695, 1034),
                                (1668, 1042), (1617, 1042), (1567, 1028)])
    panto = poly_mask(im.shape, [(1620, 922), (1629, 895), (1661, 895), (1674, 922)])
    hole = cv2.dilate(body | panto, np.ones((7, 7), np.uint8))
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
    k = 1.4
    mx = (vp[0] + (xs - vp[0]) * k).astype(np.float32)
    my = (vp[1] + (ys - vp[1]) * k).astype(np.float32)
    out = im.copy()
    for _ in range(30):
        samp = cv2.remap(out, mx, my, cv2.INTER_LINEAR)
        out[hole > 0] = samp[hole > 0]
    streak = (poly_mask(im.shape, [(1574, 1026), (1694, 1032), (1694, 1066), (1574, 1060)])
              | poly_mask(im.shape, [(1622, 1034), (1650, 1034), (1652, 1260), (1620, 1260)])
              | poly_mask(im.shape, [(1655, 1034), (1686, 1034), (1688, 1260), (1653, 1260)]))
    streak = cv2.dilate(streak, np.ones((5, 5), np.uint8))
    src = np.roll(out, -78, axis=1)
    out[streak > 0] = src[streak > 0]
    hm = cv2.GaussianBlur(((hole | streak) > 0).astype(np.float32), (0, 0), 2.0)[..., None]
    plate = im * (1 - hm) + out * hm
    return plate, body, panto, streak


def make_sprite(still, plate, body, panto, streak):
    """The standing tram as an RGBA sprite (full res)."""
    im = still.astype(np.float32)
    diff = np.abs(im - plate).max(axis=2)
    a_body = cv2.GaussianBlur((cv2.erode(body, np.ones((3, 3), np.uint8)) > 0).astype(np.float32), (0, 0), 0.8)
    a_pan = (panto > 0) * np.clip((diff - 10) / 35, 0, 1)
    alpha = np.maximum(a_body, a_pan)
    x0, y0, x1, y1 = 1555, 885, 1705, 1048
    spr = np.dstack([im[y0:y1, x0:x1], alpha[y0:y1, x0:x1] * 255]).astype(np.float32)
    # anchor: front base centre of the tram in full-res pixels
    base = (786.7 * still.shape[1] / OUT_W, 491.4 * still.shape[1] / OUT_W)
    return spr, (x0, y0), base, alpha


# ---------------------------------------------------------------- the train on the viaduct
VIA_Y0, VIA_Y1 = 490, 672                # full-res rows of the bridge band (contact wire .. deck top)
VIA_FRONT = 1518                         # full-res x of the standing train's nose (it faces left)


def _clone(base, part, shift, axis, n=5):
    """Fill `part` of `base` from `shift` px away along `axis`, repeated until full (a clone stamp, not a blur)."""
    out = base.copy()
    todo = part.copy()
    for _ in range(n):
        src = np.roll(out, shift, axis=axis)
        free = np.roll(1 - todo, shift, axis=axis)
        put = (todo > 0) & (free > 0)
        out[put] = src[put]
        todo[put] = 0
    return out


def make_viaduct(still):
    """The two-car train standing on the viaduct, lifted off the still (full res): its plate (what it hides), the
    train as premultiplied RGB + alpha, and the alpha of what stands in front of it (railing, catenary poles and
    wires, trees, the lamp), which is drawn back from the still over a moving train."""
    im = still.astype(np.float32)
    H, W = im.shape[:2]
    g = cv2.cvtColor(still, cv2.COLOR_BGR2GRAY).astype(np.float32)
    loc = cv2.GaussianBlur(g, (0, 0), 6)
    dark = ((g < loc - 14) & (g < 120)).astype(np.uint8)

    def rows(a, b):
        m = np.zeros((H, W), np.uint8)
        m[a:b] = 1
        return m

    def opened(m, k):
        return cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, k))
    rails = opened(dark * rows(630, 668), (31, 1))                           # the railing's rails
    posts = opened((g < 90).astype(np.uint8) * rows(634, 664), (1, 12))      # and its posts
    cols = np.zeros((H, W), np.uint8)
    for x0, x1 in ((965, 1035), (1985, 2025), (2095, 2155)):                 # the catenary poles on the bridge
        cols[:, x0:x1] = 1
    poles = cv2.dilate(opened((g < 105).astype(np.uint8) * rows(470, 672), (1, 70)) * cols, np.ones((1, 5), np.uint8))
    wires = opened(dark * rows(495, 545), (61, 1))
    fg = cv2.dilate(rails | posts | poles | wires, np.ones((3, 3), np.uint8))
    b, gg, r = im[..., 0], im[..., 1], im[..., 2]
    leafy = ((r < 100) | ((b > 140) & (gg > 110) & (r < 120))).astype(np.uint8)   # dark or cyan-lit leaves
    trees = np.zeros((H, W), np.uint8)
    for x0, x1 in ((0, 345), (545, 900), (2405, W)):
        trees[VIA_Y0:VIA_Y1, x0:x1] = leafy[VIA_Y0:VIA_Y1, x0:x1]
    trees = cv2.morphologyEx(trees, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    trees[VIA_Y0:VIA_Y1, 388:432] = 1                                         # the lamp post
    trees[VIA_Y0:VIA_Y1, 2440:] = 1           # the right tree and lamp: the next train comes out from behind them
    fg = (fg | trees) * rows(VIA_Y0, VIA_Y1)
    # the train: its outline, plus the pantographs' dark struts
    body = poly_mask(im.shape, [(1521, 662), (1522, 640), (1527, 615), (1531, 598), (1537, 589), (1546, 583), (1556, 580),
                                (1580, 577), (2408, 577), (2416, 581), (2422, 590), (2426, 610), (2427, 662)]) // 255
    pbox = np.zeros((H, W), np.uint8)
    pbox[522:580, 1868:1972] = 1
    pbox[538:580, 2236:2312] = 1
    panto = cv2.dilate(pbox & ((g < loc - 10) & (g < 130)).astype(np.uint8) & (1 - wires), np.ones((2, 2), np.uint8))
    alpha = np.clip(cv2.GaussianBlur(body.astype(np.float32), (0, 0), 0.7) + panto, 0, 1) * (1 - trees)
    # what stands in front, taken out of the still (thin things: inpainting is fine for them)
    clean = cv2.inpaint(still, (fg & (1 - trees)) * 255, 3, cv2.INPAINT_TELEA).astype(np.float32)
    # the train's own pixels under poles and posts: patched from the train just left of them
    vert = cv2.dilate(poles | posts, np.ones((3, 3), np.uint8)) & body
    tc = _clone(clean, vert, 9, 1, 8)
    train = tc * alpha[..., None]
    # what the train hides: the low city in front of the towers comes along the bridge from the left, the
    # towers carry on down a little above it, and the facade behind the second car is cloned a storey down
    hole = cv2.dilate(((body | pbox) > 0).astype(np.uint8), np.ones((5, 5), np.uint8)) * (1 - trees)
    left, right = hole.copy(), hole.copy()
    left[:, 2000:] = 0
    right[:, :2000] = 0
    vh = _clone(clean, left, 430, 1)
    vv = _clone(clean, left, 86, 0)
    wv = 1 - smooth(588, 606, np.arange(H, dtype=np.float32))[:, None, None]
    plate = np.where(left[..., None] > 0, vv * wv + vh * (1 - wv), clean)
    plate = _clone(plate, right, 100, 0)
    fm = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 2.0)[..., None]
    plate = im * (1 - fm) + plate * fm
    fga = cv2.GaussianBlur(fg.astype(np.float32), (0, 0), 0.6)
    return plate, train, alpha, fga


# ---------------------------------------------------------------- textures: the still's tram, close up
# ai/street-tram/tram-front-x4.png: the still's tram (02-street.png x 1612..1692, y 918..1038) upscaled x4 with
# Real-ESRGAN realesrgan-x4plus-anime (ncnn-vulkan, free, local; see tools/upscale_clips.sh for the binary).
FRONT_CROP = (1612, 918)                 # its top-left corner in the still, full-res px
FRONT_QUAD = [(24, 58), (300, 58), (304, 436), (24, 458)]   # front face corners in it (roof shoulder .. bumper)
FRONT_TOP, FRONT_BOT = 45, 20            # px of roof above, and below the bumper, kept
Y_FACE_TOP = 4.55                        # m: the roof shoulder of the front (row 444 of 720 at Z0)

INK = (52, 26, 44)
PAL = dict(white=(196, 168, 238), board=(150, 118, 246), lower=(158, 98, 246), lower2=(170, 130, 240),
           skirt=(70, 34, 52), under=(34, 20, 30), glass_top=(150, 150, 236), glass_bot=(118, 128, 222))


def draw_side(Ht=512):
    """The tram's left side, drawn: the still's palette and line style, two cars, doors, lit windows, bogies."""
    m = Ht / (YT - YB)                      # px per metre
    Wd = int(LEN * m)
    Hu = int(Ht + YB * m)                   # down to the rail
    img = np.zeros((Hu, Wd, 3), np.float32)
    alpha = np.zeros((Hu, Wd), np.float32)
    rng = np.random.default_rng(3)
    T_ = lambda t: int(round(t * Ht))
    X_ = lambda s_: int(round(s_ * m))
    cars = [(0.0, 14.2), (14.8, LEN)]
    for c0, c1 in cars:
        x0, x1 = X_(c0), X_(c1)
        def band(t0, t1, col):
            img[T_(t0):T_(t1), x0:x1] = col
        band(0.0, 0.035, PAL['white']); band(0.035, 0.205, PAL['board']); band(0.205, 0.22, INK)
        band(0.22, 0.56, PAL['board']); band(0.56, 0.59, PAL['white']); band(0.59, 0.80, PAL['lower'])
        band(0.80, 0.86, PAL['lower2']); band(0.86, 0.90, PAL['white']); band(0.90, 1.0, PAL['skirt'])
        alpha[:T_(1.0), x0:x1] = 1
        # bays: windows of 1.15 m between 0.2 m pillars; one double door per car
        door = (c0 + 1.15, c0 + 2.5) if c0 == 0 else (c0 + 5.9, c0 + 7.25)
        s_ = c0 + (0.9 if c0 == 0 else 0.35)
        while s_ < c1 - 0.5:
            if door[0] - 0.05 <= s_ < door[1]:
                s_ = door[1] + 0.2
                continue
            e = min(s_ + 1.15, c1 - 0.35)
            if e > door[0] and s_ < door[0]:
                e = door[0] - 0.2
            if e - s_ > 0.4:
                win(img, X_(s_), X_(e), T_(0.235), T_(0.545), rng)
                cv2.rectangle(img, (X_(s_), T_(0.235)), (X_(e), T_(0.545)), INK, max(2, Ht // 150))
            s_ = e + 0.2
        # cab window at the front of car 1
        if c0 == 0:
            win(img, X_(0.12), X_(0.8), T_(0.235), T_(0.5), rng, people=False)
            cv2.rectangle(img, (X_(0.12), T_(0.235)), (X_(0.8), T_(0.5)), INK, max(2, Ht // 150))
        # double door: two leaves with windows, from the letterboard to the skirt
        dx0, dx1 = X_(door[0]), X_(door[1])
        img[T_(0.22):T_(0.93), dx0:dx1] = np.float32(PAL['lower']) * 0.9
        mid = (dx0 + dx1) // 2
        for lx0, lx1 in ((dx0, mid), (mid, dx1)):
            win(img, lx0 + Ht // 40, lx1 - Ht // 40, T_(0.25), T_(0.62), rng, people=False)
            cv2.rectangle(img, (lx0 + Ht // 40, T_(0.25)), (lx1 - Ht // 40, T_(0.62)), INK, max(2, Ht // 160))
        cv2.rectangle(img, (dx0, T_(0.22)), (dx1, T_(0.93)), INK, max(2, Ht // 120))
        cv2.line(img, (mid, T_(0.22)), (mid, T_(0.93)), INK, max(2, Ht // 150))
        # panel lines and outline
        for t in (0.035, 0.205, 0.56, 0.59, 0.86, 0.90):
            cv2.line(img, (x0, T_(t)), (x1, T_(t)), INK, max(1, Ht // 260))
        cv2.rectangle(img, (x0, 0), (x1 - 1, T_(1.0)), INK, max(3, Ht // 90))
        # bogies and wheels on the rail
        for bs in ((c0 + 2.6, c1 - 2.6)):
            bx = X_(bs)
            cv2.rectangle(img, (bx - X_(1.5), T_(0.97)), (bx + X_(1.5), Hu - X_(0.12)), PAL['under'], -1)
            alpha[T_(0.97):Hu, bx - X_(1.5): bx + X_(1.5)] = 1
            for wx in (bx - X_(0.9), bx + X_(0.9)):
                cy = Hu - X_(0.36)
                cv2.circle(img, (wx, cy), X_(0.36), (22, 12, 18), -1, cv2.LINE_AA)
                cv2.circle(img, (wx, cy), X_(0.36), (120, 90, 140), max(2, Ht // 200), cv2.LINE_AA)
                cv2.circle(img, (wx, cy), X_(0.1), (90, 70, 100), -1, cv2.LINE_AA)
        # the shadowed gap under the body between the bogies
        gap = alpha[T_(1.0):, x0:x1]
        img[T_(1.0):, x0:x1][gap == 0] = PAL['under']
        gap[gap == 0] = 0.35
    # panel seams under every window pillar, rain running down the paint, grime toward the skirt
    for c0, c1 in cars:
        s_ = c0 + 0.9
        while s_ < c1 - 0.3:
            cv2.line(img, (X_(s_ - 0.1), T_(0.605)), (X_(s_ - 0.1), T_(0.86)), tuple(c * 0.7 for c in PAL['lower']), max(1, Ht // 220))
            s_ += 1.35
    wet = np.zeros(img.shape[:2], np.float32)
    for _ in range(int(LEN * 6)):
        x_ = int(rng.uniform(0, Wd))
        y0_ = int(rng.uniform(0.0, 0.7) * Ht)
        cv2.line(wet, (x_, y0_), (x_ + int(rng.uniform(-2, 2)), y0_ + int(rng.uniform(0.08, 0.3) * Ht)), float(rng.uniform(0.3, 1)), 1, cv2.LINE_AA)
    img += cv2.GaussianBlur(wet, (0, 0), 0.8)[..., None] * 26
    grime = np.clip((np.arange(Hu) / Ht - 0.75) / 0.25, 0, 1)[:, None, None] * 0.25
    img *= 1 - grime
    # bellows between the cars
    j0, j1 = X_(14.2), X_(14.8)
    img[T_(0.05):T_(0.97), j0:j1] = (40, 24, 36)
    for k in range(j0, j1, max(3, Ht // 90)):
        cv2.line(img, (k, T_(0.05)), (k, T_(0.97)), (70, 44, 64), 1)
    alpha[T_(0.05):T_(0.97), j0:j1] = 1
    # cel shading: a shadow tone over the lower part of each panel, a light line under the rails of colour
    rows = np.arange(Hu) / Ht
    shade = np.ones(Hu, np.float32)
    shade[(rows > 0.70) & (rows < 0.86)] = 0.84
    shade[(rows > 0.13) & (rows < 0.205)] = 0.88
    shade[(rows > 0.59) & (rows < 0.605)] = 1.12
    win_rows = (rows > 0.22) & (rows < 0.56)
    img[~win_rows] *= shade[~win_rows, None, None]
    # night: a little less saturated and darker than the lit front, light from above, grain
    grey = img.mean(axis=2, keepdims=True)
    img = grey + (img - grey) * 0.82
    g = np.linspace(0.98, 0.74, Hu)[:, None, None].astype(np.float32)
    img = img * g + rng.normal(0, 3.0, img.shape).astype(np.float32)
    img = cv2.GaussianBlur(img, (0, 0), 0.6)
    alpha = cv2.GaussianBlur(alpha, (0, 0), 0.7)
    return np.dstack([np.clip(img, 0, 255), alpha * 255]).astype(np.float32), Hu / Ht


def win(img, x0, x1, y0, y1, rng, people=True):
    """A lit tram window: warm gradient, ceiling light, a few passengers, a sheen across the glass."""
    h, w = y1 - y0, x1 - x0
    if w < 4 or h < 4:
        return
    t = np.linspace(0, 1, h)[:, None, None]
    g = np.float32(PAL['glass_top']) * (1 - t) + np.float32(PAL['glass_bot']) * t
    g = np.repeat(g, w, 1)
    g[: max(2, h // 14)] = (205, 225, 255)                      # ceiling light strip
    if people and rng.random() < 0.6:
        for _ in range(rng.integers(1, 3)):
            px = int(rng.uniform(0.15, 0.85) * w)
            r = max(3, int(h * 0.09))
            py = int(h * rng.uniform(0.55, 0.68))
            col = (70, 52, 80)
            cv2.circle(g, (px, py), r, col, -1, cv2.LINE_AA)
            cv2.ellipse(g, (px, py + int(r * 2.6)), (int(r * 1.9), int(r * 1.8)), 0, 180, 360, col, -1, cv2.LINE_AA)
    sheen = np.zeros((h, w), np.float32)
    cv2.line(sheen, (int(w * 0.15), h), (int(w * 0.55), 0), 1.0, max(2, w // 10))
    g = g + cv2.GaussianBlur(sheen, (0, 0), max(1, w / 30))[..., None] * 28
    img[y0:y1, x0:x1] = g


def make_textures(still_alpha):
    up = cv2.imread(str(ROOT / "ai" / "street-tram" / "tram-front-x4.png")).astype(np.float32)
    ah, aw = up.shape[0] // 4, up.shape[1] // 4
    a = still_alpha[FRONT_CROP[1]:FRONT_CROP[1] + ah, FRONT_CROP[0]:FRONT_CROP[0] + aw]
    a = cv2.resize(a, (up.shape[1], up.shape[0]), interpolation=cv2.INTER_LINEAR)
    fw = FRONT_QUAD[1][0] - FRONT_QUAD[0][0]
    fh_face = FRONT_QUAD[3][1] - FRONT_QUAD[0][1]
    dst = np.float32([(0, FRONT_TOP), (fw, FRONT_TOP), (fw, FRONT_TOP + fh_face), (0, FRONT_TOP + fh_face)])
    M = cv2.getPerspectiveTransform(np.float32(FRONT_QUAD), dst)
    size = (fw, FRONT_TOP + fh_face + FRONT_BOT)
    front = cv2.warpPerspective(up, M, size, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    fa = cv2.warpPerspective(a, M, size, flags=cv2.INTER_LINEAR)
    fa[FRONT_TOP + fh_face:] = 0                       # nothing under the bumper (that is road)
    fa[:, :2] = fa[:, -2:] = 0
    fa = cv2.GaussianBlur(cv2.erode(fa, np.ones((7, 7), np.uint8)), (0, 0), 1.5)
    side, under = draw_side()
    return np.dstack([front, fa * 255]), side, fh_face, under


def pyramid(img):
    lv = [img]
    while min(lv[-1].shape[:2]) > 24:
        lv.append(cv2.pyrDown(lv[-1]))
    return lv


# ---------------------------------------------------------------- drawing helpers
def over(canvas, rgba, x0, y0):
    """Alpha-composite a float RGBA patch (alpha 0..255) onto canvas at (x0, y0), clipped."""
    H, W = canvas.shape[:2]
    h, w = rgba.shape[:2]
    cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x0 + w, W), min(y0 + h, H)
    if cx1 <= cx0 or cy1 <= cy0:
        return
    p = rgba[cy0 - y0: cy1 - y0, cx0 - x0: cx1 - x0]
    a = p[..., 3:4] / 255.0
    canvas[cy0:cy1, cx0:cx1] = canvas[cy0:cy1, cx0:cx1] * (1 - a) + p[..., :3] * a


def warp_quad(tex_pyr, src_quad, dst_quad, W, H, tex_px_per_dst):
    """Warp a textured quad (texture pyramid) into a premultiplied RGBA patch; returns (patch, x0, y0)."""
    lvl = int(np.clip(math.floor(math.log2(max(tex_px_per_dst, 1.0))), 0, len(tex_pyr) - 1))
    tex = tex_pyr[lvl]
    sq = np.float32(src_quad) / (2 ** lvl)
    dq = np.float32(dst_quad)
    x0, y0 = np.floor(dq.min(0)).astype(int) - 2
    x1, y1 = np.ceil(dq.max(0)).astype(int) + 2
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
    if x1 <= x0 or y1 <= y0:
        return None
    M = cv2.getPerspectiveTransform(sq, dq - np.float32([x0, y0]))
    patch = cv2.warpPerspective(tex, M, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR,
                                borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    return patch, x0, y0


# ---------------------------------------------------------------- the tram's timetable
V_MAX, ACC = 15.0, 3.0
T_DEP = 1.2                               # the standing tram pulls out
Z_ARR0, T_ARR0, T_ARR1 = 170.0, 5.0, 14.2  # the next tram appears far away and stops where the first stood


def depart_z(t):
    """Front distance of the departing tram at time t (None before it exists / after it has gone)."""
    if t < T_DEP:
        return Z0
    tt = t - T_DEP
    ta = V_MAX / ACC
    d = 0.5 * ACC * tt * tt if tt < ta else 0.5 * ACC * ta * ta + V_MAX * (tt - ta)
    z = Z0 - d
    return z if z > -LEN - 2 else None


def arrive_z(t):
    if t < T_ARR0:
        return None
    if t >= T_ARR1:
        return Z0
    d = Z_ARR0 - Z0
    k = (t - T_ARR0) / (T_ARR1 - T_ARR0)
    return Z0 + d * (1 - k) ** 2       # constant deceleration to a stop at Z0


HEAD_DX = (-7.7, 9.0)                    # the still's headlights, left and right of the front's base centre (1280 px)


def stamp_ky(s):
    """How much longer the painted headlight streaks get as the tram comes closer (s = Z0 / z): the still's own
    stretch while far, then slower than the tram grows (the reflection lengthens, it does not balloon)."""
    return s * (0.6 + 0.4 * s) if s <= 1.3 else 1.26 * s ** 0.55


def x_at(z):
    return X0 + (XR - X0) * smooth(Z0, Z0 - 25, z)


# The viaduct's timetable, in full-res px of the still (the train runs right to left). The standing train pulls
# out after the street tram's close pass and leaves past the trees on the left; the next one comes out from
# behind the tree on the right while the first is still on the bridge, and stops where it stood before the seam.
VIA_TD, VIA_ACC, VIA_V = 9.5, 180.0, 720.0       # pull-out time (s), acceleration (px/s²), top speed (px/s)
VIA_TA, VIA_DEC = 15.6, 250.0                     # the next train's stop (s) and braking (px/s²)
VIA_LEN = 2427 - VIA_FRONT                        # the train, nose to tail


def via_trains(t):
    """Offsets (full-res px, + = to the right of where the train stands) of the viaduct trains in view, and how
    far each is from rest in time (s); [] while the train stands."""
    out = []
    if VIA_TD <= t:
        tt = t - VIA_TD
        ta = VIA_V / VIA_ACC
        d = 0.5 * VIA_ACC * tt * tt if tt < ta else 0.5 * VIA_ACC * ta * ta + VIA_V * (tt - ta)
        if VIA_FRONT + VIA_LEN - d > -20:
            out.append((-d, tt, -min(VIA_ACC * tt, VIA_V)))
    if t < VIA_TA:
        tau = VIA_TA - t
        e = 0.5 * VIA_DEC * tau * tau
        if VIA_FRONT + e < 2720:
            out.append((e, tau, -VIA_DEC * tau))
    return out


# ---------------------------------------------------------------- the renderer
class Street:
    def __init__(self, a):
        ff = find_ffmpeg()
        still = cv2.imread(str(ROOT / "ai" / "keyframes" / "02-street.png"))
        plate, body, panto, streak = make_plate(still)
        self.full_w = still.shape[1]
        spr, spr_xy, base, self.alpha_full = make_sprite(still, plate, body, panto, streak)
        RW, RH = OUT_W * RS, OUT_H * RS
        self.W, self.H = RW, RH
        sc = RW / still.shape[1]
        self.sc = sc
        self.plate = cv2.resize(plate, (RW, RH), interpolation=cv2.INTER_AREA).astype(np.float32)
        self.still = cv2.resize(still, (RW, RH), interpolation=cv2.INTER_AREA).astype(np.float32)
        self.spr, self.spr_off = spr, (spr_xy[0] - base[0], spr_xy[1] - base[1])
        self.reflect = getattr(a, 'reflect', 'painted')
        front, side, self.face_px, self.under = make_textures(self.alpha_full)
        # premultiply for warping (so edges blend correctly), keep alpha 0..255
        self.front_pyr = pyramid(np.dstack([front[..., :3] * front[..., 3:] / 255, front[..., 3]]))
        self.side_pyr = pyramid(np.dstack([side[..., :3] * side[..., 3:] / 255, side[..., 3]]))
        self.front_sz = front.shape[:2]
        self.side_sz = side.shape[:2]
        self.rng = np.random.default_rng(7)
        self.setup_fx()
        # the viaduct, at render size, cut to its band
        vplate, vtrain, valpha, vfg = make_viaduct(still)
        self.yb0, self.yb1 = int(VIA_Y0 * sc), int(math.ceil(VIA_Y1 * sc)) + 1
        band = lambda a: cv2.resize(a, (RW, RH), interpolation=cv2.INTER_AREA)[self.yb0:self.yb1].astype(np.float32)
        self.v_plate, self.v_fg = band(vplate), band(vfg)[..., None]
        self.v_train = np.dstack([band(vtrain), band(valpha)])
        self.v_still = self.still[self.yb0:self.yb1]
        self.v_fix = 0
        self.v_fix = self.v_still - self.viaduct_band([(0.0, 1.0, 0.0)])   # what the cut-out misses at rest

    def viaduct_band(self, trains):
        """The bridge band with the trains at these offsets (full-res px) moving at these speeds (px/s)."""
        P = self.v_plate.copy()
        h, w = P.shape[:2]
        for off, tau, v in trains:
            s = off * self.sc
            blur = abs(v) * self.sc / FPS * 0.5                     # half a frame's travel (a 180° shutter)
            n = int(np.clip(math.ceil(blur / 1.5), 1, 10))
            acc = None
            for i in range(n):
                dx = s + (blur * (i / (n - 1) - 0.5) if n > 1 else 0)
                M = np.float32([[1, 0, dx], [0, 1, 0]])
                l = cv2.warpAffine(self.v_train, M, (w, h), flags=cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0))
                acc = l if acc is None else acc + l
            acc /= n
            P = P * (1 - acc[..., 3:]) + acc[..., :3]
            P += self.v_fix * (1 - smooth(0.0, 0.4, tau))       # near rest: exactly the still's pixels
        return P * (1 - self.v_fg) + self.v_still * self.v_fg

    # -------------------------------------------- sprite (the still's own tram), for far distances
    def sprite_layer(self, z, x, canvas, alpha=1.0, far_vp=False):
        s = Z0 / z
        if far_vp:   # beyond Z0: along the far track, toward the tram's own vanishing point
            bu = VPF[0] + (786.7 - VPF[0]) * s
            bv = VPF[1] + (491.4 - VPF[1]) * s
        else:
            bu, bv = U0 + F * x / z, V0 + F * EYE / z
        k = self.sc * s
        spr = cv2.resize(self.spr, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
        spr[..., 3] *= alpha
        ox, oy = bu * RS + self.spr_off[0] * k, bv * RS + self.spr_off[1] * k
        self._place(canvas, spr, ox, oy)
        if self.reflect != 'none':
            self.road_light(canvas, [((bu + dx * s) * RS, bv * RS) for dx in HEAD_DX], s, alpha)

    # -------------------------------------------- the headlights on the wet road, the way the still paints them
    def road_light(self, canvas, pts, s, strength=1.0):
        """The headlights on the wet road, after the still's own painted streaks: from where each light meets the
        road, a narrow warm-white core in an orange halo runs down toward the viewer, strongest at the light, cut
        by the road's cracks and seams, breaking into specks lower down and taking on the road's pink and purple
        as it goes. pts: the road under each headlight (render px); s = Z0 / z. At Z0 it matches the still's
        streaks (6 px core, 15 px halo, 110 px long at 1280x720); closer it lengthens faster than it widens."""
        wc = 3.6 * RS * s ** 0.8                  # core half-width
        wh = 8.5 * RS * s ** 0.8                  # halo
        Ln = 110 * RS * stamp_ky(s)               # length
        y0 = int(max(min(p[1] for p in pts) - 2, 0))
        y1 = int(min(max(p[1] for p in pts) + Ln * 1.4, self.H))
        x0 = int(max(min(p[0] for p in pts) - 3 * wh, 0))
        x1 = int(min(max(p[0] for p in pts) + 3 * wh, self.W))
        if y1 - y0 < 2 or x1 - x0 < 2:
            return
        xs = np.arange(x0, x1, dtype=np.float32)[None, :]
        ys = np.arange(y0, y1, dtype=np.float32)[:, None]
        core = np.zeros((y1 - y0, x1 - x0), np.float32)
        halo = np.zeros_like(core)
        for (px, py), wl in zip(pts, (1.0, 0.75)):                   # the still's left streak is the stronger
            u = (ys - py) / Ln
            on = smooth(-0.02, 0.03, u)                                # starts at the road under the light
            fall = on * wl * (1 - smooth(0.55, 1.25, u))               # even along its length, then it runs out
            core += np.exp(-((xs - px) / wc) ** 2 * 2) * fall
            halo += np.exp(-((xs - px) / wh) ** 2) * fall
        u = np.clip((ys - y0) / Ln, 0, None)
        breaks = self.road_rows[y0:y1, None]                           # the road's own seams cut it
        tex = self.road_tex[y0:y1, x0:x1, 0]
        speck = np.clip((tex - 0.85) * 2.5, 0, 1.4)
        frag = smooth(0.45, 1.05, u)                                    # solid near the light, specks further down
        brk = breaks * ((1 - frag) + frag * speck)
        add = (core[..., None] * np.float32([100, 165, 225]) + halo[..., None] * np.float32([30, 80, 170]) * 0.6) * brk[..., None]
        bleed = (0.1 + 0.45 * smooth(0.2, 1.2, u))[..., None]
        lum = add.mean(axis=2, keepdims=True)
        add = add * (1 - bleed) + lum * self.road_tint[y0:y1, x0:x1] * bleed
        canvas[y0:y1, x0:x1] += add * strength

    def _place(self, canvas, rgba, fx, fy):
        ix, iy = int(math.floor(fx)), int(math.floor(fy))
        M = np.float32([[1, 0, fx - ix], [0, 1, fy - iy]])
        rgba = cv2.warpAffine(rgba, M, (rgba.shape[1] + 1, rgba.shape[0] + 1), flags=cv2.INTER_LINEAR)
        over(canvas, rgba, ix, iy)

    def _add(self, canvas, rgb, fx, fy):
        ix, iy = int(round(fx)), int(round(fy))
        H, W = canvas.shape[:2]
        h, w = rgb.shape[:2]
        cx0, cy0, cx1, cy1 = max(ix, 0), max(iy, 0), min(ix + w, W), min(iy + h, H)
        if cx1 > cx0 and cy1 > cy0:
            canvas[cy0:cy1, cx0:cx1] += rgb[cy0 - iy: cy1 - iy, cx0 - ix: cx1 - ix]

    # -------------------------------------------- textured box, for the close pass
    def model_layer(self, z, x, mirror=False):
        """Premultiplied RGBA layer (H, W, 4) of the tram at front distance z (or its mirror image)."""
        W, H = self.W, self.H
        lay = np.zeros((H, W, 4), np.float32)
        sgn = -1 if mirror else 1
        zn = 0.6
        psi = math.atan((VPF[0] - U0) / F) * smooth(22, 46, z)   # far: heading to the far track's vanishing point
        hx_, hz_ = math.sin(psi), math.cos(psi)                     # along the tram, toward its rear
        lx_, lz_ = hz_, -hx_                                        # across, to its right

        def P(sx, y, s_):
            return proj(x + sx * TW / 2 * lx_ + s_ * hx_, sgn * y, z + sx * TW / 2 * lz_ + s_ * hz_)
        # side, clipped to z >= zn
        s0 = max(0.0, (zn - (z - TW / 2 * lz_)) / hz_)
        if s0 < LEN:
            sh, sw = self.side_sz
            u0, u1 = s0 / LEN * sw, sw
            q = [P(-1, YT, s0), P(-1, YT, LEN), P(-1, 0, LEN), P(-1, 0, s0)]
            src = [(u0, 0), (u1, 0), (u1, sh), (u0, sh)]
            near_h = abs(q[3][1] - q[0][1])
            r = warp_quad(self.side_pyr, src, q, W, H, sh / max(near_h, 1) * 0.5 + (sh / max(abs(q[2][1] - q[1][1]), 1)) * 0.5)
            if r:
                self._comp(lay, *r)
        # front
        if z > zn:
            fh, fw = self.front_sz
            mpp = Y_FACE_TOP / self.face_px          # metres per texture px
            ytop = Y_FACE_TOP + FRONT_TOP * mpp
            ybot = -FRONT_BOT * mpp
            q = [P(-1, ytop, 0), P(1, ytop, 0), P(1, ybot, 0), P(-1, ybot, 0)]
            src = [(0, 0), (fw, 0), (fw, fh), (0, fh)]
            r = warp_quad(self.front_pyr, src, q, W, H, fh / max(abs(q[3][1] - q[0][1]), 1))
            if r:
                self._comp(lay, *r)
            # pantograph: a dark diamond on the roof, up to the contact wire
            if not mirror:
                zp = z + 4.5
                if zp > zn:
                    pts = [(x - 0.9, YT + 0.15), (x, 5.6), (x + 0.9, YT + 0.15)]
                    head = [(x - 0.8, 6.95), (x + 0.8, 6.95)]
                    th = max(1, int(round(0.05 * F * RS / zp)))
                    col = (0.16 * 255, 0.12 * 255, 0.18 * 255, 255)
                    P = [tuple(np.round(proj(px, py, zp)).astype(int)) for px, py in pts]
                    Q = [tuple(np.round(proj(px, py, zp)).astype(int)) for px, py in head]
                    for a_, b_ in ((P[0], P[1]), (P[2], P[1]), (P[1], (int((Q[0][0] + Q[1][0]) / 2), Q[0][1])), (Q[0], Q[1])):
                        cv2.line(lay, a_, b_, col, th, cv2.LINE_AA)
        return lay

    def _comp(self, lay, patch, x0, y0):
        h, w = patch.shape[:2]
        reg = lay[y0:y0 + h, x0:x0 + w]
        a = patch[..., 3:4] / 255.0
        reg[..., :3] = reg[..., :3] * (1 - a) + patch[..., :3]
        reg[..., 3:] = reg[..., 3:] * (1 - a) + patch[..., 3:]

    def haze_grade(self, rgb, z):
        """Both textures come from the still's tram at 67 m; closer, it loses a little of that haze."""
        k = 0.18 * smooth(50, 10, z)
        return rgb + (rgb - HAZE * 255) * k

    GLINTS = [(4.0, (190, 120, 255)), (11.0, (255, 225, 140)), (19.0, (170, 110, 250)), (27.0, (160, 205, 255)),
              (36.0, (200, 130, 255)), (47.0, (255, 220, 150))]

    def glints(self, canvas, z, x, a):
        """Street lights and neon mirrored in the glossy side: fixed in the street, so they slide along the tram."""
        xl = x - TW / 2
        for zh, col in self.GLINTS:
            s_ = zh - z
            if not (0.2 < s_ < LEN) or zh < 0.8:
                continue
            p0, p1 = proj(xl, YT, zh), proj(xl, 0.5, zh)
            w = max(1.5, 0.55 * F * RS / zh)
            x0, x1 = int(p0[0] - 3 * w), int(p0[0] + 3 * w) + 1
            y0, y1 = int(p0[1]), int(p1[1])
            x0c, x1c, y0c, y1c = max(x0, 0), min(x1, self.W), max(y0, 0), min(y1, self.H)
            if x1c <= x0c or y1c <= y0c:
                continue
            xs = np.arange(x0c, x1c, dtype=np.float32)
            g = np.exp(-((xs - p0[0]) / w) ** 2)[None, :]
            ys = np.arange(y0c, y1c, dtype=np.float32)
            gy = (0.55 + 0.45 * np.sin((ys - y0) / max(y1 - y0, 1) * math.pi))[:, None]
            m = (g * gy * a[y0c:y1c, x0c:x1c] * 0.55)[..., None]
            canvas[y0c:y1c, x0c:x1c] += m * np.float32(col)

    # -------------------------------------------- light from the tram
    def headlights(self, canvas, z, x, strength=1.0):
        if z <= 0.8:
            return
        for hx in (x - TW / 2 + 0.27 * TW, x - TW / 2 + 0.79 * TW):
            p = proj(hx, 1.25, z)
            near = smooth(46, 12, z)
            r = (0.22 + 0.3 * near) * F * RS / z
            self._glow(canvas, p, r * 1.5, np.array([150, 205, 255], np.float32) * (0.25 + 0.3 * near) * strength)
            self._glow(canvas, p, r * 0.45, np.array([215, 240, 255], np.float32) * (0.6 + 0.4 * near) * strength)
            if self.reflect != 'old':
                continue
            # (the first version's reflection streak, straight down from the mirror point)
            pm = proj(hx, -1.25, z)
            L = min(self.H - pm[1], (110 + 2600 / max(z, 2)) * RS)
            w = max(2.0, 0.32 * F * RS / z)
            self._streak(canvas, pm, w, L, np.array([120, 175, 255], np.float32) * 0.55 * strength)
        if self.reflect != 'old':
            return
        # (the first version's warm pool of light on the road ahead)
        c = proj(x, 0, max(z - 4, 0.9))
        rx, ry = 1.9 * F * RS / max(z - 4, 0.9), 0.9 * F * RS * EYE / max(z - 4, 0.9) ** 1.6
        self._glow(canvas, c, rx, np.array([90, 140, 210], np.float32) * 0.18 * strength * smooth(46, 20, z), sy=max(ry / rx, 0.12))

    def _glow(self, canvas, p, r, col, sy=1.0):
        r = max(r, 1.0)
        R = int(r * 3) + 2
        x0, y0 = int(p[0]) - R, int(p[1]) - int(R * sy) - 2
        ys, xs = np.mgrid[0:2 * int(R * sy) + 4, 0:2 * R + 1].astype(np.float32)
        d2 = ((xs + x0 - p[0]) / r) ** 2 + ((ys + y0 - p[1]) / (r * sy)) ** 2
        g = np.exp(-d2 * 0.5)[..., None] * col
        self._add(canvas, g, x0, y0)

    def _streak(self, canvas, p, w, L, col):
        if L <= 2:
            return
        Lh = int(L)
        Wd = int(w * 3) + 2
        ys, xs = np.mgrid[0:Lh, -Wd:Wd + 1].astype(np.float32)
        fall = np.exp(-ys / (L * 0.45))
        # broken by ripples, like the painted ones
        bands = 0.55 + 0.45 * np.sin(ys / (3.0 * RS) + np.sin(ys / 17.0) * 2.0) ** 2
        g = np.exp(-(xs / w) ** 2 * 1.4) * fall * bands
        self._add(canvas, g[..., None] * col, p[0] - Wd, p[1])

    # -------------------------------------------- rain, ripples, steam, signs
    def setup_fx(self):
        rng = self.rng
        W, H = self.W, self.H
        n = 340
        self.rain = dict(x=rng.uniform(-60, W + 60, n), ph=rng.uniform(0, 1, n), k=rng.integers(14, 26, n),
                         ln=rng.uniform(14, 34, n) * RS, a=rng.uniform(0.04, 0.12, n))
        m = 70
        self.rip = dict(t=rng.uniform(0, T, m), X=rng.uniform(-9, 9, m), Z=rng.uniform(3.5, 30, m))
        # steam: tileable noise scrolled upward through soft plume masks over the painted plumes
        nz = np.zeros((512, 512), np.float32)
        for oc, s in ((1, 24), (0.5, 10), (0.25, 4)):
            r = rng.normal(0, 1, (512, 512)).astype(np.float32)
            r = cv2.GaussianBlur(np.tile(r, (3, 3)), (0, 0), s)[512:1024, 512:1024]
            nz += oc * r / r.std()
        self.noise = np.clip(nz * 0.35 + 0.5, 0, 1)
        # the road's own fine texture (wet asphalt, cracks, lane markings) and colour, for light lying on it
        lum = self.plate.mean(axis=2)
        hp = lum - cv2.GaussianBlur(lum, (0, 0), 3 * RS)
        self.road_tex = np.clip(1 + hp / (2 * hp[int(V0 * RS):].std()), 0.15, 1.9)[..., None].astype(np.float32)
        rr = np.random.default_rng(11).uniform(0, 1, self.H).astype(np.float32)
        rr = cv2.GaussianBlur(rr[:, None], (0, 0), 1.2 * RS)[:, 0]
        self.road_rows = np.clip((rr - rr.min()) / (rr.max() - rr.min()) * 2.0 - 0.1, 0.3, 1.0)   # seams across the road
        self.road_tint = np.clip(cv2.GaussianBlur(self.plate, (0, 0), 4 * RS) / (lum[..., None] + 25), 0.4, 1.8).astype(np.float32)
        self.plumes = []
        for cx, cy, w, h, a in ((55, 560, 70, 190, 0.22), (1055, 488, 30, 60, 0.18), (385, 487, 16, 40, 0.14)):
            ys, xs = np.mgrid[0:H, 0:W].astype(np.float32) / RS
            mask = np.exp(-((xs - cx) / w) ** 2 - ((ys - (cy - h * 0.45)) / h) ** 2)
            self.plumes.append((mask.astype(np.float32), a))
        # signs that flicker: bright saturated pixels inside these boxes
        hsv = cv2.cvtColor(np.clip(self.plate, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV)
        self.signs = []
        for (x0, y0, x1, y1), events in (((78, 362, 218, 412), [(3.1, 0.25, 'buzz'), (13.4, 0.12, 'dip')]),
                                         ((1100, 402, 1182, 446), [(8.2, 0.3, 'buzz'), (16.6, 0.15, 'dip')]),
                                         ((1186, 390, 1264, 424), [(5.0, 0.12, 'dip'), (11.0, 0.35, 'buzz')]),
                                         ((244, 402, 313, 436), [(9.5, 0.2, 'dip')])):
            m = np.zeros((H, W), np.float32)
            sl = (slice(y0 * RS, y1 * RS), slice(x0 * RS, x1 * RS))
            hh = hsv[sl]
            m[sl] = ((hh[..., 2] > 170) & (hh[..., 1] > 60)).astype(np.float32)
            m = cv2.GaussianBlur(m, (0, 0), 2.5)
            self.signs.append((m[..., None], events))

    def sign_factor(self, t, events):
        f = 1.0
        for t0, d, kind in events:
            dt = (t - t0) % T
            if dt < d:
                if kind == 'buzz':
                    f = min(f, 0.45 if int(dt * FPS) % 2 == 0 else 0.9)
                else:
                    f = min(f, 0.55)
        return f

    def fx(self, canvas, t, lights):
        W, H = self.W, self.H
        # signs
        for m, ev in self.signs:
            f = self.sign_factor(t, ev)
            if f < 1:
                canvas *= 1 - m * (1 - f)
        # steam
        for i, (mask, a) in enumerate(self.plumes):
            off = int((t / T) * 512 * 3) % 512        # scrolls up three tiles a loop
            sway = int(12 * math.sin(2 * math.pi * t / T * 2 + i))
            nzt = np.roll(np.roll(self.noise, -off, 0), sway, 1)
            reps = (H // 512 + 1, W // 512 + 1)
            n = np.tile(nzt, reps)[:H, :W]
            al = (mask * np.clip(n * 1.6 - 0.45, 0, 1) * a)[..., None]
            canvas[:] = canvas * (1 - al) + np.array([235, 205, 240], np.float32) * al
        # ripples on the road
        for ti, X, Z in zip(self.rip['t'], self.rip['X'], self.rip['Z']):
            dt = (t - ti) % T
            if dt > 0.55:
                continue
            c = proj(X, 0, Z)
            if not (0 <= c[0] < W and V0 * RS < c[1] < H):
                continue
            r = (0.05 + 0.5 * dt) * F * RS / Z
            ry = r * EYE / Z * 1.6
            al = 0.33 * (1 - dt / 0.55)
            ov = canvas.copy()
            cv2.ellipse(ov, (int(c[0] * 4), int(c[1] * 4)), (max(1, int(r * 4)), max(1, int(ry * 4))), 0, 0, 360,
                        (250, 225, 255), max(1, int(RS * 0.8)), cv2.LINE_AA, 2)
            x0, x1 = int(c[0] - r - 4), int(c[0] + r + 4)
            y0, y1 = int(c[1] - ry - 4), int(c[1] + ry + 4)
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
            canvas[y0:y1, x0:x1] = canvas[y0:y1, x0:x1] * (1 - al) + ov[y0:y1, x0:x1] * al
        # rain: thin slanted streaks, faint, lit up near the tram's headlights
        r = self.rain
        y = ((r['ph'] + r['k'] * t / T) % 1.0) * (H + 200) - 100
        lay = np.zeros((H, W), np.float32)
        lit = np.zeros((H, W), np.float32)
        for xi, yi, li, ai in zip(r['x'], y, r['ln'], r['a']):
            x0, y0 = xi - 0.16 * yi, yi
            p0 = (int(x0 * 4), int(y0 * 4))
            p1 = (int((x0 - 0.16 * li) * 4), int((y0 + li) * 4))
            cv2.line(lay, p0, p1, float(ai), 1, cv2.LINE_AA, 2)
        if lights:
            for (p, rr) in lights:
                self_l = np.zeros((H, W), np.float32)
                cv2.circle(self_l, (int(p[0]), int(p[1])), int(rr), 1.0, -1, cv2.LINE_AA)
                lit = np.maximum(lit, cv2.GaussianBlur(self_l, (0, 0), rr * 0.5 + 1))
        a = (lay * (0.3 + 4.0 * lit))[..., None]   # the page draws its own rain; here mostly the rain lit by the tram
        canvas[:] = canvas * (1 - np.clip(a, 0, 1)) + np.array([255, 232, 236], np.float32) * np.clip(a, 0, 1)

    # -------------------------------------------- one frame
    def tram(self, canvas, z, x, far):
        """Draw one tram at front distance z: the still's own tram while far, the textured box when close."""
        lights = []
        if far or z >= 52:
            self.sprite_layer(z, x, canvas, 1.0, far_vp=far)
            return lights
        w_model = smooth(51, 46, z)
        # motion blur: average a few sub-positions across half a frame when the tram is close
        speed = V_MAX if z < Z0 - 37 else max(0.1, math.sqrt(max(2 * ACC * (Z0 - z), 0)))
        dz = speed / FPS * 0.5
        n = int(np.clip(round(F * RS * dz * TW / max(z, 1) ** 2 / 3), 1, 10))
        if z < 12:
            n = max(n, 6)
        acc_l = None
        acc_r = None
        for i in range(n):
            zi = z + dz * (i / max(n - 1, 1) - 0.5) if n > 1 else z
            l = self.model_layer(zi, x_at(zi))
            rl = self.model_layer(zi, x_at(zi), mirror=True)
            acc_l = l if acc_l is None else acc_l + l
            acc_r = rl if acc_r is None else acc_r + rl
        lay, ref = acc_l / n, acc_r / n
        # grade (on un-premultiplied colour)
        a = lay[..., 3:] / 255.0
        rgb = lay[..., :3] / np.maximum(a, 1e-4)
        rgb = self.haze_grade(rgb, z)
        a = a * w_model
        # reflection: darker, blurred, smeared down, on the road only
        ra = ref[..., 3:] / 255.0
        rrgb = ref[..., :3] / np.maximum(ra, 1e-4)
        rrgb = self.haze_grade(rrgb, z) * 0.78
        ra = ra * 0.7 * w_model
        if self.reflect != 'old':       # the body only: its lamps are drawn by road_light, broken by the road
            rrgb = np.minimum(rrgb, 175)
            ra = ra * np.clip(self.road_tex, 0, 1.2)
        rprem = np.dstack([rrgb * ra, ra])
        k = max(1, int(0.08 * F * RS / max(z, 1)))
        rprem = cv2.GaussianBlur(rprem, (0, 0), sigmaX=1.0 + k * 0.3, sigmaY=1.5 + k)
        horizon = int(V0 * RS)
        rprem[:horizon] = 0
        # the wet road mirrors what is near the wheels best: fade the reflection with distance below them
        yg = (V0 + F * EYE / max(z, 1.0)) * RS
        fall = np.exp(-np.clip(np.arange(self.H, dtype=np.float32) - yg, 0, None) / (F * RS * 1.3 / max(z, 1.0)))
        rprem *= fall[:, None, None]
        if w_model < 1:
            self.sprite_layer(z, x, canvas, 1 - w_model)
        # contact shadow under the body
        sh = np.zeros(canvas.shape[:2], np.float32)
        zs = max(z, 0.7)
        q = [proj(x - TW / 2 - 0.1, 0, zs), proj(x + TW / 2 + 0.1, 0, zs), proj(x + TW / 2 + 0.1, 0, zs + LEN), proj(x - TW / 2 - 0.1, 0, zs + LEN)]
        cv2.fillPoly(sh, [np.round(np.array(q) * 4).astype(np.int32)], 1.0, cv2.LINE_AA, 2)
        sh = cv2.GaussianBlur(sh, (0, 0), 2 + 0.25 * F * RS / max(z, 2))[..., None] * 0.16 * w_model
        canvas *= 1 - sh
        canvas[:] = canvas * (1 - rprem[..., 3:]) + rprem[..., :3]
        if self.reflect == 'painted' and z > 1.2:
            self.road_light(canvas, [proj(hx, 0, z) for hx in (x - TW / 2 + 0.27 * TW, x - TW / 2 + 0.79 * TW)], Z0 / z, w_model)
        canvas[:] = canvas * (1 - a) + rgb * a
        self.glints(canvas, z, x, a[..., 0])
        self.headlights(canvas, z, x, w_model)
        for hx in (x - TW / 2 + 0.27 * TW, x - TW / 2 + 0.79 * TW):
            if z > 0.8:
                lights.append((proj(hx, 1.25, z), 1.6 * F * RS / z))
        return lights

    def frame(self, t):
        t = t % T
        self.t = t
        za = arrive_z(t)
        zd = depart_z(t)
        lights = []
        standing = t < T_DEP or t >= T_ARR1          # the street tram stands where the still shows it
        canvas = self.still.copy() if standing else self.plate.copy()
        trains = via_trains(t)
        if trains:                                   # the bridge first: everything on the street is in front of it
            canvas[self.yb0:self.yb1] = self.viaduct_band(trains)
        if not standing:
            if za is not None:
                self.tram(canvas, za, X0, far=True)
            if zd is not None:
                lights += self.tram(canvas, zd, x_at(zd), far=False)
            # the drawn reflections hand over to the still's painted ones while the tram is (almost) standing
            w = smooth(T_DEP + 0.5, T_DEP, t) + smooth(T_ARR1 - 0.6, T_ARR1, t)
            if w > 0:
                canvas[self.yb1:] = canvas[self.yb1:] * (1 - w) + self.still[self.yb1:] * w
        self.fx(canvas, t, lights)
        out = cv2.resize(np.clip(canvas, 0, 255), (OUT_W, OUT_H), interpolation=cv2.INTER_AREA)
        return out.astype(np.uint8)

    def track(self, t):
        """[u, v, w] of the tram in view (fractions of the frame) for the Easter-egg marker, or None."""
        t = t % T
        zd = depart_z(t)
        for z, far in ((zd, False), (arrive_z(t), True)):
            if z is None:
                continue
            if far:
                s = Z0 / z
                bu = VPF[0] + (786.7 - VPF[0]) * s
                bv = VPF[1] + (491.4 - VPF[1]) * s
                w = 31.4 * s * 1.6
                return [bu - w * 0.15, bv - 26 * s, w]
            x = x_at(z)
            xl = x - TW / 2
            s0 = max(0.0, 0.6 - z)
            us = [U0 + F * xl / (z + s0), U0 + F * xl / (z + LEN)]
            if z > 0.6:
                us.append(U0 + F * (x + TW / 2) / z)
            u0, u1 = max(min(us), 0), min(max(us), OUT_W)
            if u1 - u0 < 6:
                continue
            uc = (u0 + u1) / 2
            zc = F * xl / max(uc - U0, 1)
            vm = V0 + F * (EYE - 2.2) / max(zc, 0.8)
            return [uc, min(max(vm, 260), 600), u1 - u0]
        return None


def print_track(st):
    """The marker's track in the played file's time (film_assets.py starts it TAIL s in), every 0.25 s:
    [t, u, v, w] in fractions of the frame; w 0 = the tram stands (or no tram is in view): the marker rests."""
    rest = st.track(0)
    tr = []
    for i in range(int(T * 4) + 1):
        tv = i / 4
        t = (tv + TAIL) % T
        r = st.track(t) if T_DEP <= t < T_ARR1 else None
        if r and abs(r[0] - rest[0]) < 6 and abs(r[2] - rest[2]) < 6:
            r = None                     # still (almost) where it stands: rest, don't ride
        tr.append(f"[{tv:g}, {r[0] / OUT_W:.3f}, {r[1] / OUT_H:.3f}, {r[2] / OUT_W:.3f}]" if r else f"[{tv:g}, 0, 0, 0]")
    print("const TRAM = [" + ", ".join(tr) + "];")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", default=str(ROOT / "ai" / "clips" / "idle-street-loop.mp4"))
    ap.add_argument("--frames", help="also write every frame as PNG into this directory")
    ap.add_argument("--sheet", help="write a contact sheet of the loop (every 0.5 s)")
    ap.add_argument("--only", type=float, nargs="*", help="render just these times (s) to PNGs, no video")
    ap.add_argument("--crf", type=int, default=16)
    ap.add_argument("--reflect", choices=("painted", "none", "old"), default="painted",
                    help="the close tram's headlights on the road: the still's painted streaks (default), none, "
                         "or the first version's streaks and light pool")
    ap.add_argument("--track", action="store_true", help="only print the marker's track")
    a = ap.parse_args()
    st = Street(a)
    if a.track:
        print_track(st)
        return
    if a.only:
        d = pathlib.Path(a.frames or ".")
        d.mkdir(parents=True, exist_ok=True)
        for t in a.only:
            cv2.imwrite(str(d / f"t{t:05.2f}.png"), st.frame(t))
        return
    ff = find_ffmpeg()
    n = int(round((T + TAIL) * FPS))
    enc = subprocess.Popen([ff, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{OUT_W}x{OUT_H}",
                            "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf),
                            "-pix_fmt", "yuv420p", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
    sheet = []
    fdir = pathlib.Path(a.frames) if a.frames else None
    if fdir:
        fdir.mkdir(parents=True, exist_ok=True)
    for i in range(n):
        t = i / FPS
        img = st.frame(t)
        enc.stdin.write(img.tobytes())
        if fdir:
            cv2.imwrite(str(fdir / f"{i:04d}.png"), img)
        if a.sheet and i % (FPS // 2) == 0 and t < T:
            sm = cv2.resize(img, (320, 180), interpolation=cv2.INTER_AREA)
            cv2.putText(sm, f"{t:4.1f}s", (6, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
            sheet.append(sm)
        if i % 48 == 0:
            print(f"  {t:5.2f} s", file=sys.stderr)
    enc.stdin.close()
    enc.wait()
    if a.sheet:
        cols = 8
        while len(sheet) % cols:
            sheet.append(np.zeros_like(sheet[0]))
        rows = [np.hstack(sheet[r:r + cols]) for r in range(0, len(sheet), cols)]
        cv2.imwrite(a.sheet, np.vstack(rows))
    print_track(st)

if __name__ == "__main__":
    main()
