#!/usr/bin/env bash
# Fallback to Cloudflare Pages: build Vibe City and rsync dist/ to your own server (nginx or Caddy,
# see deploy/nginx/vibecity.run.conf and deploy/Caddyfile).
#
#   VIBECITY_HOST=<droplet address> VIBECITY_USER=<ssh user> deploy/deploy.sh
#
# Environment (nothing about the server is stored in this public repo):
#   VIBECITY_HOST   required  host name or IP of the droplet (or a Host alias from ~/.ssh/config)
#   VIBECITY_USER   optional  SSH user; default: your ~/.ssh/config or local user name
#   VIBECITY_PATH   optional  web root on the droplet; default /var/www/vibecity.run (must match the server config)
#   VIBECITY_PORT   optional  SSH port; default 22
#   SKIP_BUILD=1    optional  upload the dist/ that is already there
#   DRY_RUN=1       optional  show what rsync would change, upload nothing
#
# SSH uses your own key / agent. The user must be able to write to VIBECITY_PATH.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${VIBECITY_HOST:?set VIBECITY_HOST to the droplet host name or IP}"
DEST_PATH="${VIBECITY_PATH:-/var/www/vibecity.run}"
DEST="${VIBECITY_USER:+$VIBECITY_USER@}$VIBECITY_HOST:$DEST_PATH"
PY="${PYTHON:-tools/.venv/bin/python}"
[ -x "$PY" ] || PY=python3

if [ "${SKIP_BUILD:-}" != 1 ]; then
  "$PY" tools/film_assets.py
  node build.js
fi
"$PY" tools/site_check.py

ssh_cmd="ssh -p ${VIBECITY_PORT:-22}"
opts=(-az --human-readable --itemize-changes -e "$ssh_cmd")
[ "${DRY_RUN:-}" = 1 ] && opts+=(--dry-run)

# Media first, then the pages and manifest, so a visitor never gets a page that names a file not yet uploaded.
# --delete only removes files that are no longer in dist/.
rsync "${opts[@]}" --delete --delay-updates dist/film/ "$DEST/film/"
rsync "${opts[@]}" --delete --delay-updates --exclude film/ --exclude _bundle_check.js --exclude _headers dist/ "$DEST/"

echo "deployed to $DEST (SITE.url: $(grep -o "url: '[^']*'" src/js/01-config.js | head -1))"
