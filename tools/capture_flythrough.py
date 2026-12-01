"""Record the guided flight through the Three.js city (?mode=3d) as source footage for AI restyling.

    python3 tools/capture_flythrough.py <outdir> [--fps 24] [--size 1280x720] [--crf 16] [--only N]

One continuous, deterministic flight along the 3D mode's guided camera path (KEYS in 01-config.js):
from the sky (950 m) through the smog to street level, then along Bulevardul Vibe past DevPops,
Agile State, Knights Quest, the Sergiu Popa tower and the reserved lot, holding briefly at each stop
(facing its entrance). The page runs in capture mode (?mode=3d&capture=1): no render loop, every
frame is rendered on a fixed timestep with __vc.renderAt(p, t), with no rain streaks, glitch,
chromatic aberration, screentone, scanlines, grain or vignette (bloom, signs, lights and holograms
stay), and Math.random is seeded, so two runs give the same frames.

Timing: inside each leg the playhead moves at an even speed along the path (half position, half
rotation, by arc length), eased in and out, so the camera starts and stops gently at every stop.

Output (<outdir>):
  NN-<from>-to-<to>.mp4   one per leg, H.264 yuv420p CRF 16, at most 12 s (the restyle model edits
                          up to 15 s per call); neighbours overlap by OVERLAP s, inside the hold
  NN-<from>-to-<to>.png   the exact first frame of that segment
  segments.json           per segment: file, start/end time on the flight, start/end playhead p,
                          from/to stop, frames
  contact.jpg             first and last frame of every segment
"""
import argparse, base64, json, math, pathlib, subprocess, sys, time
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shoot import route, serve, launch
from playwright.sync_api import sync_playwright

LEGS = [  # stop → stop, travel seconds (each leg's file adds its holds and overlaps)
    ("sky", "smog", 10.0),
    ("smog", "street", 10.0),
    ("street", "devpops", 10.0),
    ("devpops", "agilestate", 8.5),
    ("agilestate", "knights", 8.5),
    ("knights", "sergiu", 8.5),
    ("sergiu", "lot", 8.5),
]
HOLD = 1.0      # s the camera rests at each stop between legs (the cut sits in its middle)
HOLD_END = 0.5  # s at the very start (sky) and the very end (lot)
OVERLAP = 0.5   # s shared by neighbouring segments, centred on the cut
MAX_SEG = 12.0

SEED_JS = """(() => { let s = 0x9e3779b9; Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; window.__vcTest = true; })();"""


def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def leg_mapping(page, p0, p1, n=2000):
    """Normalised arc length (half position, half rotation) along the path from p0 to p1."""
    ps = [p0 + (p1 - p0) * i / n for i in range(n + 1)]
    poses = page.evaluate("(ps) => ps.map((p) => window.__vc.pose(p))", ps)
    dpos, dang = [0.0], [0.0]
    for a, b in zip(poses, poses[1:]):
        dpos.append(dpos[-1] + math.dist(a[:3], b[:3]))
        dang.append(dang[-1] + sum(abs(x - y) for x, y in zip(a[3:], b[3:])))
    tp, ta = dpos[-1] or 1, dang[-1] or 1
    wp = 0.5 if dpos[-1] > 1e-6 else 0.0
    wa = 1.0 - wp if dang[-1] > 1e-6 else 0.0
    if wp + wa == 0: wp = 1.0
    s = [(wp * dp / tp + wa * da / ta) / (wp + wa) for dp, da in zip(dpos, dang)]
    return ps, s


def p_at(ps, s, u):
    """Playhead where normalised arc length reaches u (0..1)."""
    lo, hi = 0, len(s) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if s[mid] < u: lo = mid
        else: hi = mid
    k = 0 if s[hi] == s[lo] else (u - s[lo]) / (s[hi] - s[lo])
    return ps[lo] + (ps[hi] - ps[lo]) * k


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("out")
    ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--size", default="1280x720")
    ap.add_argument("--crf", type=int, default=16)
    ap.add_argument("--only", type=int, help="render only segment N (1-based), for quick checks")
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    W, H = map(int, a.size.split("x"))
    fps, ff = a.fps, ffmpeg()

    with sync_playwright() as pw:
        b = launch(pw)
        page = b.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        logs = []
        route(page, logs)
        page.add_init_script(SEED_JS)
        page.goto(serve() + "?mode=3d&capture=1")
        # (typeof: wait_for_function would call a function-valued expression)
        page.wait_for_function("window.__vc && window.__vc.mode === '3d' && typeof window.__vc.renderAt === 'function'", timeout=60000)
        page.add_style_tag(content="body > :not(#city) { display: none !important; } html, body { overflow: hidden !important; }")
        page.evaluate("document.fonts.ready")
        stops = page.evaluate("window.__vc.stops()")

        # ---- the flight: holds at stops, eased legs in between, all on one clock ----
        timeline = []  # (t0, t1, kind, data)
        t = 0.0
        cuts = []
        for i, (fr, to, dur) in enumerate(LEGS):
            hold = HOLD_END if i == 0 else HOLD / 2
            timeline.append((t, t + hold, "hold", stops[fr])); t += hold
            ps, s = leg_mapping(page, stops[fr], stops[to])
            timeline.append((t, t + dur, "leg", (ps, s))); t += dur
            hold = HOLD_END if i == len(LEGS) - 1 else HOLD / 2
            timeline.append((t, t + hold, "hold", stops[to])); t += hold
            cuts.append(t)
        total = t

        def p_of(time_s):
            for t0, t1, kind, d in timeline:
                if time_s <= t1 + 1e-9:
                    if kind == "hold": return d
                    u = (time_s - t0) / (t1 - t0)
                    return p_at(d[0], d[1], 0.5 - 0.5 * math.cos(math.pi * u))
            return timeline[-1][3]

        segs = []
        start = 0.0
        for i, (fr, to, _) in enumerate(LEGS):
            end = total if i == len(LEGS) - 1 else cuts[i] + OVERLAP / 2
            f0, f1 = round(start * fps), round(end * fps)  # frames [f0, f1)
            name = f"{i + 1:02d}-{fr}-to-{to}"
            segs.append({"file": name + ".mp4", "still": name + ".png", "from": fr, "to": to, "ends_on": to,
                         "frame_start": f0, "frame_end": f1, "frames": f1 - f0,
                         "t_start": round(f0 / fps, 4), "t_end": round(f1 / fps, 4), "seconds": round((f1 - f0) / fps, 3),
                         "p_start": round(p_of(f0 / fps), 5), "p_end": round(p_of((f1 - 1) / fps), 5)})
            assert (f1 - f0) / fps <= MAX_SEG + 1e-9, f"{name} is {(f1 - f0) / fps:.2f} s"
            start = cuts[i] - OVERLAP / 2
        n_frames = round(total * fps)
        wanted = [s for i, s in enumerate(segs) if a.only in (None, i + 1)]
        last_frame = max(s["frame_end"] for s in wanted)

        # warm up: textures repaint once the web fonts arrive and some materials only appear after the
        # first frames, so re-render frame 0 (dt = 0, the clock stays at 0) until two renders in a row are
        # identical and at least 2 s have passed
        import hashlib
        snap = "() => { window.__vc.renderAt(0, 0); return document.getElementById('city').toDataURL('image/png'); }"
        prev, t0 = None, time.time()
        while True:
            page.wait_for_timeout(500)
            h = hashlib.sha1(page.evaluate(snap).encode()).hexdigest()
            if h == prev and time.time() - t0 > 2: break
            prev = h
            if time.time() - t0 > 60: sys.exit("frame 0 never settled")
        print(f"warm-up settled after {time.time() - t0:.1f} s", flush=True)
        procs = {}
        t_start = time.time()
        grab = "([p, t]) => { window.__vc.renderAt(p, t); return document.getElementById('city').toDataURL('image/png'); }"
        for f in range(last_frame):
            live = [s for s in wanted if s["frame_start"] <= f < s["frame_end"]]
            if not live and a.only:
                page.evaluate("([p, t]) => window.__vc.renderAt(p, t)", [p_of(f / fps), f / fps])  # keep the clock exact
                continue
            png = base64.b64decode(page.evaluate(grab, [p_of(f / fps), f / fps]).split(",", 1)[1])
            for s in live:
                if f == s["frame_start"]:
                    (out / s["still"]).write_bytes(png)
                    procs[s["file"]] = subprocess.Popen(
                        [ff, "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(fps), "-c:v", "png", "-i", "-",
                         "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf), "-pix_fmt", "yuv420p",
                         "-profile:v", "high", "-movflags", "+faststart", "-an", str(out / s["file"])],
                        stdin=subprocess.PIPE)
                procs[s["file"]].stdin.write(png)
                if f == s["frame_end"] - 1:
                    procs[s["file"]].stdin.close(); procs[s["file"]].wait()
                    print(f"  {s['file']}: {s['frames']} frames, {s['seconds']} s, p {s['p_start']} → {s['p_end']}", flush=True)
            if f % 120 == 0:
                el = time.time() - t_start
                print(f"frame {f}/{last_frame}  {el:.0f} s elapsed, {el / max(1, f + 1) * 1000:.0f} ms/frame", flush=True)
        errs = [l for l in logs if "error" in l.lower()]
        b.close()

    meta = {"fps": fps, "size": [W, H], "crf": a.crf, "total_seconds": round(n_frames / fps, 3), "frames": n_frames,
            "overlap_seconds": OVERLAP, "hold_seconds": HOLD, "stops_p": stops,
            "playhead": "3D-mode scroll progress p (0 = sky, 1 = end of the boulevard); window.__vc.stops() in ?mode=3d",
            "segments": segs}
    (out / "segments.json").write_text(json.dumps(meta, indent=2))

    # contact sheet: first | last frame of every segment, one row each
    rows = []
    for s in wanted:
        lastpng = out / (pathlib.Path(s["file"]).stem + "-last.png")
        subprocess.run([ff, "-v", "error", "-y", "-sseof", "-0.1", "-i", str(out / s["file"]), "-frames:v", "1", str(lastpng)], check=True)
        rows.append((out / s["still"], lastpng, s))
    inputs, filt = [], []
    for i, (fa, fb, s) in enumerate(rows):
        inputs += ["-i", str(fa), "-i", str(fb)]
        for j, lab in ((0, f"{s['file'][:-4]}  start  t={s['t_start']}s p={s['p_start']}"), (1, f"end  t={s['t_end']}s p={s['p_end']}  ({s['seconds']} s)")):
            filt.append(f"[{2 * i + j}]scale=480:270[s{i}{j}]")
        filt.append(f"[s{i}0][s{i}1]hstack[r{i}]")
    filt.append("".join(f"[r{i}]" for i in range(len(rows))) + f"vstack=inputs={len(rows)}" if len(rows) > 1 else "[r0]null")
    subprocess.run([ff, "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filt), "-q:v", "3", str(out / "contact.jpg")], check=True)
    for _, lastpng, _ in rows: lastpng.unlink()
    print(f"total {n_frames / fps:.2f} s, {len(segs)} segments → {out}")
    if errs:
        print("console errors:", len(errs)); [print("  ", e[:200]) for e in errs[:5]]


if __name__ == "__main__":
    main()
