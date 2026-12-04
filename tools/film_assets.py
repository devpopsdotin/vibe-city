"""Turn ai/clips and ai/keyframes into the web assets the footage player loads.

    python3 tools/film_assets.py [--out dist/film] [--crf 23] [--force]

Clips  -> <out>/clips/<name>.mp4   all-intra H.264 (every frame a keyframe), no audio,
                                   faststart. Any frame decodes on its own, so a scroll
                                   seek never waits for a GOP to decode (see README).
Stills -> <out>/stills/<name>.webp     1920 px wide, for the dwell at each stop
          <out>/stills/<name>-lo.webp  960 px wide, loaded first so the page paints fast
Audio  -> <out>/audio/<name>.m4a      AAC, loudness-normalised (music -20 LUFS, rain -26 LUFS),
          <out>/audio/<name>.mp3      trimmed of fade-outs and made into seamless loops (the tail
                                      crossfades into the head); mp3 is the decode fallback
Share  -> <out>/share.jpg              1200x630 card for og:image / twitter:image (SITE.image), from 00-sky
Also writes <out>/manifest.json (frame counts, fps, sizes, loop lengths) that the player reads.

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


# ---------- audio ----------
# name prefix → (integrated LUFS, true peak dBTP, LRA target, loop crossfade s, bitrate)
AUDIO_KIND = {
    "music": (-20.0, -2.0, 5.0, 4.0, "112k"),
    "rain": (-26.0, -3.0, 5.0, 3.0, "64k"),
    "wind": (-30.0, -4.0, 5.0, 3.0, "64k"),  # the sky bed sits under the street rain
}
# Extra filtering before normalising. The sky bed is band-limited (gentle 12 dB/oct high-pass at 80 Hz and
# low-pass at 4.5 kHz): wind needs neither the sub rumble nor the hiss, and it narrows what can read as
# voices.
AUDIO_FILTER = {
    "wind": "highpass=f=80,lowpass=f=4500",
}


def rms_profile(ff, path, win=0.5):
    """RMS level (dBFS) per `win` seconds, and the duration."""
    r = subprocess.run([ff, "-hide_banner", "-i", str(path), "-af",
                        f"aresample=44100,asetnsamples=n={int(44100 * win)},astats=metadata=1:reset=1,"
                        "ametadata=print:key=lavfi.astats.Overall.RMS_level", "-f", "null", "-"],
                       capture_output=True, text=True)
    lv = []
    for x in re.findall(r"RMS_level=(-?[0-9.]+|-inf)", r.stderr):
        lv.append(-120.0 if x == "-inf" else float(x))
    dur = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    d = int(dur.group(1)) * 3600 + int(dur.group(2)) * 60 + float(dur.group(3)) if dur else len(lv) * win
    return lv, d


def loudness(ff, path, pre=""):
    """EBU R128 measurement via loudnorm's first pass."""
    af = (pre + "," if pre else "") + "loudnorm=print_format=json"
    r = subprocess.run([ff, "-hide_banner", "-i", str(path), "-af", af, "-f", "null", "-"], capture_output=True, text=True)
    return json.loads(r.stderr[r.stderr.rindex("{"):r.stderr.rindex("}") + 1])


def build_audio(ff, src, out_dir, force):
    kind = next((k for k in AUDIO_KIND if src.stem.startswith(k)), "rain")
    lufs, tp, lra, xf, br = AUDIO_KIND[kind]
    m4a, mp3 = out_dir / f"{src.stem}.m4a", out_dir / f"{src.stem}.mp3"
    lv, dur = rms_profile(ff, src)
    med = sorted(lv)[len(lv) // 2]
    win = 0.5
    # Music tracks end on a fade-out (DevPops, Sergiu Popa) or a dropped last frame: cut where the
    # level falls more than 6 dB under the median, so the loop doesn't dip every time round.
    start, end = 0.0, dur - 0.1
    if kind == "music":
        keep = [i for i, v in enumerate(lv) if v >= med - 6]
        start = keep[0] * win
        end = min(end, (keep[-1] + 1) * win)
    if stale(src, m4a, force) or stale(src, mp3, force):
        trim = f"atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS"
        trim += "".join("," + AUDIO_FILTER[k] for k in (kind, src.stem) if k in AUDIO_FILTER)
        m = loudness(ff, src, trim)
        norm = (f"loudnorm=I={lufs}:TP={tp}:LRA={lra}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
                f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
        # Seamless loop: play from xf to the end, then crossfade (equal power) the last xf seconds into
        # the first xf seconds. The result ends exactly where it begins.
        nwav, wav = out_dir / f"{src.stem}.norm.wav", out_dir / f"{src.stem}.loop.wav"
        print("audio", src.name, f"→ {lufs:g} LUFS loop, trim {start:.1f}–{end:.1f} s")
        run(ff, ["-i", str(src), "-af", f"{trim},{norm},aresample=44100", "-c:a", "pcm_s24le", str(nwav)])
        graph = (f"[0]atrim=start={xf},asetpts=PTS-STARTPTS[a];[1]atrim=end={xf},asetpts=PTS-STARTPTS[b];"
                 f"[a][b]acrossfade=d={xf}:c1=qsin:c2=qsin")
        run(ff, ["-i", str(nwav), "-i", str(nwav), "-filter_complex", graph, "-c:a", "pcm_s16le", str(wav)])
        nwav.unlink()
        # AAC and MP3 add encoder delay and end padding that decoders don't always remove, which would
        # click at the loop point. So the file carries the loop plus the first LOOP_PAD s of it again,
        # and the player finds the exact loop by matching that repeat (see start() in 08-audio.js).
        pwav = out_dir / f"{src.stem}.pad.wav"
        run(ff, ["-i", str(wav), "-i", str(wav), "-filter_complex",
                 f"[1]atrim=end={LOOP_PAD},asetpts=PTS-STARTPTS[p];[0][p]concat=n=2:v=0:a=1", "-c:a", "pcm_s16le", str(pwav)])
        (out_dir / f"{src.stem}.samples").write_text(str(wav_samples(wav)))
        wav.unlink()
        run(ff, ["-i", str(pwav), "-c:a", "aac", "-b:a", br, "-movflags", "+faststart", str(m4a)])
        run(ff, ["-i", str(pwav), "-c:a", "libmp3lame", "-b:a", br, str(mp3)])
        pwav.unlink()
    samples = int((out_dir / f"{src.stem}.samples").read_text())
    loop = samples / 44100
    meas = loudness(ff, m4a)
    return {"kind": kind, "loop": round(loop, 6), "samples": samples, "pad": LOOP_PAD, "trim": [round(start, 2), round(end, 2)],
            "join": join_ratio(ff, m4a, samples),
            "lufs": float(meas["input_i"]), "tp": float(meas["input_tp"]), "lra": float(meas["input_lra"]),
            "bytes": m4a.stat().st_size, "mp3_bytes": mp3.stat().st_size, "src_bytes": src.stat().st_size,
            "src_lufs": float(loudness(ff, src)["input_i"])}


LOOP_PAD = 0.5


def wav_samples(path):
    import wave
    with wave.open(str(path)) as w:
        return w.getnframes()


def decode_mono(ff, path):
    import struct
    raw = subprocess.run([ff, "-v", "error", "-i", str(path), "-ac", "1", "-ar", "44100", "-f", "s16le", "-"],
                         capture_output=True).stdout
    return struct.unpack(f"<{len(raw) // 2}h", raw)


def join_ratio(ff, path, loop_n):
    """Find the loop the way the player does, then compare the step across the join with the
    file's own 99th-percentile sample step (≤ 1 means the join is as smooth as the music)."""
    x = decode_mono(ff, path)
    best, lead = None, 0
    for k in range(0, min(4096, len(x) - loop_n - 256)):
        e = sum(abs(x[k + i] - x[k + loop_n + i]) for i in range(0, 256, 4))
        if best is None or e < best:
            best, lead = e, k
    steps = sorted(abs(x[i + 1] - x[i]) for i in range(0, len(x) - 1, 97))
    p99 = steps[int(len(steps) * 0.99)] or 1
    return round(abs(x[lead] - x[lead + loop_n - 1]) / p99, 2)


def probe_duration(ff, path):
    r = subprocess.run([ff, "-hide_banner", "-i", str(path)], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def stale(src, dst, force):
    return force or not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime


# Seconds of each idle loop's end that dissolve into its start. The street loop (tools/street_tram.py) is
# rendered seamless with its first 0.5 s repeated at the end, so its dissolve blends identical frames.
LOOP_XF = {"idle-street-loop": 0.5}
# Keyframe interval (frames) per idle loop. Loops are only ever played forward and resume where they paused,
# never seeked, so a long GOP costs nothing: the street loop's 8 s GOP makes it 1.7 MB instead of 4.4 MB.
LOOP_GOP = {"idle-street-loop": 192}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--clips", default=str(ROOT / "ai" / "clips"))
    ap.add_argument("--keyframes", default=str(ROOT / "ai" / "keyframes"))
    ap.add_argument("--audio", default=str(ROOT / "ai" / "audio"))
    ap.add_argument("--out", default=str(ROOT / "dist" / "film"))
    ap.add_argument("--crf", type=int, default=23, help="x264 quality for the clips (lower = bigger, sharper)")
    ap.add_argument("--still-q", type=int, default=80, help="WebP quality for the 1920 px stills")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    ff = find_ffmpeg()
    out = pathlib.Path(a.out)
    (out / "clips").mkdir(parents=True, exist_ok=True)
    (out / "stills").mkdir(parents=True, exist_ok=True)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    man = {"clips": {}, "stills": {}, "audio": {}}

    for src in sorted(pathlib.Path(a.clips).glob("*.mp4")):
        dst = out / "clips" / src.name
        if src.stem.startswith("idle-"):
            # Idle loops are played, not scrubbed: normal GOP (2 s), much smaller than all-intra.
            if stale(src, dst, a.force):
                # Seamless loop: play from XF on, then dissolve the last XF seconds into the first XF,
                # so the file ends on the frame it starts with.
                d, xf = probe_duration(ff, src), LOOP_XF.get(src.stem, 0.75)
                graph = (f"[0:v]trim=start={xf},setpts=PTS-STARTPTS,settb=AVTB,fps=24[a];[1:v]trim=end={xf},setpts=PTS-STARTPTS,settb=AVTB,fps=24[b];"
                         f"[a][b]xfade=transition=fade:duration={xf}:offset={d - 2 * xf:.3f}")
                print("idle ", src.name, "→ H.264 loop")
                run(ff, ["-i", str(src), "-i", str(src), "-filter_complex", graph, "-an", "-c:v", "libx264", "-preset", "slow",
                         "-crf", str(a.crf), "-g", str(LOOP_GOP.get(src.stem, 48)), "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.0",
                         "-movflags", "+faststart", str(dst)])
        elif stale(src, dst, a.force):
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

    # Share card for og:image / twitter:image (SITE.image): the opening keyframe, cropped to 1200x630.
    share_src, share = pathlib.Path(a.keyframes) / "00-sky.png", out / "share.jpg"
    if share_src.exists() and stale(share_src, share, a.force):
        print("share", share.name)
        run(ff, ["-i", str(share_src), "-vf", "scale=1200:630:force_original_aspect_ratio=increase:flags=lanczos,crop=1200:630",
                 "-q:v", "3", str(share)])

    for src in sorted(pathlib.Path(a.audio).glob("*.mp3")):
        man["audio"][src.stem] = build_audio(ff, src, out / "audio", a.force)

    (out / "manifest.json").write_text(json.dumps(man, indent=1))
    mb = lambda n: f"{n / 1e6:.1f} MB"
    print("\nclips:")
    for k, v in man["clips"].items():
        print(f"  {k:28s} {v['frames']} frames @ {v['fps']:g} fps {v['w']}x{v['h']}  {mb(v['bytes'])}  (source {mb(v['src_bytes'])})")
    print("stills:")
    for k, v in man["stills"].items():
        print(f"  {k:28s} {v['w']}x{v['h']}  {mb(v['bytes'])} + lo {mb(v['lo_bytes'])}  (source {mb(v['src_bytes'])})")
    print("audio:")
    for k, v in man["audio"].items():
        print(f"  {k:28s} {v['loop']:5.1f} s loop  {v['src_lufs']:6.1f} → {v['lufs']:6.1f} LUFS  TP {v['tp']:5.1f}  LRA {v['lra']:4.1f}"
              f"  join {v['join']}  {mb(v['bytes'])} m4a / {mb(v['mp3_bytes'])} mp3  (source {mb(v['src_bytes'])})")
    ta = sum(v["bytes"] for v in man["audio"].values())
    print(f"audio total (m4a): {mb(ta)}")
    tc = sum(v["bytes"] for v in man["clips"].values())
    ts = sum(v["bytes"] + v["lo_bytes"] for v in man["stills"].values())
    print(f"total: clips {mb(tc)}, stills {mb(ts)}, all {mb(tc + ts)} → {out}")


if __name__ == "__main__":
    main()
