#!/usr/bin/env bash
# Cloudflare Pages build command (Settings → Build: "bash deploy/cloudflare-pages-build.sh", output "dist").
# Also works locally before `npx wrangler pages deploy dist`. ai/ (source clips, keyframes, audio) is in
# the repo; this turns it into dist/film/ with ffmpeg from the imageio-ffmpeg wheel, then builds the page.
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3}"
"$PY" -m pip install --quiet imageio-ffmpeg
"$PY" tools/film_assets.py
node build.js
"$PY" tools/site_check.py
rm -f dist/_bundle_check.js
echo "dist: $(find dist -type f | wc -l | tr -d ' ') files, $(du -sh dist | cut -f1)"
