#!/usr/bin/env bash
# Old name, kept so a dashboard set up with it keeps building: use deploy/cloudflare-build.sh.
exec bash "$(dirname "$0")/cloudflare-build.sh" "$@"
