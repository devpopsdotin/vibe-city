#!/usr/bin/env bash
# Free local upscale of the 854x480 footage drafts to the 1280x720 sources in ai/clips/ (see ai/README.md).
#   tools/upscale_clips.sh <realesrgan-ncnn-vulkan dir> <clip.mp4>... (writes ai/clips/<name>.mp4)
# The ncnn-vulkan build of Real-ESRGAN (github.com/xinntao/Real-ESRGAN, release v0.2.5.0, macOS/Linux/Windows zip)
# ships the realesr-animevideov3 models. ffmpeg comes from the imageio-ffmpeg wheel (tools/.venv).
set -euo pipefail
ESR="$1"; shift
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FF="$("$ROOT/tools/.venv/bin/python" -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
for src in "$@"; do
  name="$(basename "$src" .mp4)"
  mkdir -p "$TMP/$name/in" "$TMP/$name/out"
  "$FF" -v error -i "$src" -vsync 0 "$TMP/$name/in/%04d.png"
  "$ESR/realesrgan-ncnn-vulkan" -i "$TMP/$name/in" -o "$TMP/$name/out" -n realesr-animevideov3 -s 2 -m "$ESR/models" -f png >/dev/null
  "$FF" -v error -framerate 24 -i "$TMP/$name/out/%04d.png" -vf "scale=1280:720:flags=lanczos,format=yuv420p" \
    -c:v libx264 -crf 18 -preset slow -movflags +faststart -y "$ROOT/ai/clips/$name.mp4"
  echo "upscaled $name"
done
