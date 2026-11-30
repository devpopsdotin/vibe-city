"""Turn ai/clips and ai/keyframes into the web assets the footage player loads.

    python3 tools/film_assets.py [--out dist/film] [--crf 23] [--force]

Clips  -> <out>/clips/<name>.mp4   all-intra H.264 (every frame a keyframe), no audio,
                                   faststart. Any frame decodes on its own, so a scroll
                                   seek never waits for a GOP to decode (see README).
Stills -> <out>/stills/<name>.webp     1920 px wide, for the dwell at each stop
          <out>/stills/<name>-lo.webp  960 px wide, loaded first so the page paints fast
Also writes <out>/manifest.json (frame counts, fps, sizes) that the player reads.

ffmpeg comes from $FFMPEG, then the imageio-ffmpeg wheel, then PATH:
    python3 -m venv tools/.venv && tools/.venv/bin/pip install imageio-ffmpeg
Unchanged inputs are skipped unless --force.
"""
import argparse
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def find_ffmpeg():
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        pass
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    sys.exit("ffmpeg not found: set FFMPEG, `pip install imageio-ffmpeg`, or `brew install ffmpeg`")


def run(ff, args):
    r = subprocess.run([ff, "-hide_banner", "-v", "error", "-y", *args], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"ffmpeg failed: {' '.join(args)}\n{r.stderr}")


def probe(ff, path):
    """Frame count, fps and size, by decoding the whole file (ffmpeg only, no ffprobe needed)."""
    r = subprocess.run([ff, "-hide_banner", "-i", str(path), "-map", "0:v:0", "-c", "copy", "-f", "null", "-"],
                       capture_output=True, text=True)
    err = r.stderr
    frames = [int(x) for x in re.findall(r"frame=\s*(\d+)", err)]
    fps = re.search(r"(\d+(?:\.\d+)?) fps", err)
    size = re.search(r"Video: .*?(\d{2,5})x(\d{2,5})", err)
    return {
        "frames": frames[-1] if frames else None,
        "fps": float(fps.group(1)) if fps else 24.0,
        "w": int(size.group(1)) if size else None,
        "h": int(size.group(2)) if size else None,
    }


def stale(src, dst, force):
    return force or not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--clips", default=str(ROOT / "ai" / "clips"))
    ap.add_argument("--keyframes", default=str(ROOT / "ai" / "keyframes"))
    ap.add_argument("--out", default=str(ROOT / "dist" / "film"))
    ap.add_argument("--crf", type=int, default=23, help="x264 quality for the clips (lower = bigger, sharper)")
    ap.add_argument("--still-q", type=int, default=80, help="WebP quality for the 1920 px stills")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    ff = find_ffmpeg()
    out = pathlib.Path(a.out)
    (out / "clips").mkdir(parents=True, exist_ok=True)
    (out / "stills").mkdir(parents=True, exist_ok=True)
    man = {"clips": {}, "stills": {}}

    for src in sorted(pathlib.Path(a.clips).glob("*.mp4")):
        dst = out / "clips" / src.name
        if stale(src, dst, a.force):
            print("clip ", src.name, "→ all-intra H.264")
            run(ff, ["-i", str(src), "-map", "0:v:0", "-an", "-c:v", "libx264", "-preset", "slow",
                     "-crf", str(a.crf), "-g", "1", "-keyint_min", "1", "-bf", "0",
                     "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0",
                     "-movflags", "+faststart", str(dst)])
        info = probe(ff, dst)
        info["bytes"] = dst.stat().st_size
        info["src_bytes"] = src.stat().st_size
        man["clips"][src.stem] = info

    for src in sorted(pathlib.Path(a.keyframes).glob("*.png")):
        for suffix, width, q in (("", 1920, a.still_q), ("-lo", 960, 70)):
            dst = out / "stills" / f"{src.stem}{suffix}.webp"
            if stale(src, dst, a.force):
                print("still", dst.name)
                run(ff, ["-i", str(src), "-vf", f"scale={width}:-2:flags=lanczos", "-c:v", "libwebp",
                         "-quality", str(q), "-compression_level", "6", str(dst)])
        hi, lo = out / "stills" / f"{src.stem}.webp", out / "stills" / f"{src.stem}-lo.webp"
        info = probe(ff, hi)
        man["stills"][src.stem] = {"w": info["w"], "h": info["h"], "bytes": hi.stat().st_size,
                                   "lo_bytes": lo.stat().st_size, "src_bytes": src.stat().st_size}

    (out / "manifest.json").write_text(json.dumps(man, indent=1))
    mb = lambda n: f"{n / 1e6:.1f} MB"
    print("\nclips:")
    for k, v in man["clips"].items():
        print(f"  {k:28s} {v['frames']} frames @ {v['fps']:g} fps {v['w']}x{v['h']}  {mb(v['bytes'])}  (source {mb(v['src_bytes'])})")
    print("stills:")
    for k, v in man["stills"].items():
        print(f"  {k:28s} {v['w']}x{v['h']}  {mb(v['bytes'])} + lo {mb(v['lo_bytes'])}  (source {mb(v['src_bytes'])})")
    tc = sum(v["bytes"] for v in man["clips"].values())
    ts = sum(v["bytes"] + v["lo_bytes"] for v in man["stills"].values())
    print(f"total: clips {mb(tc)}, stills {mb(ts)}, all {mb(tc + ts)} → {out}")


if __name__ == "__main__":
    main()
